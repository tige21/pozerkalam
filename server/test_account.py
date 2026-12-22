#!/usr/bin/env python3
"""Тесты сервиса аккаунтов: python3 -m unittest server/test_account.py (из корня репозитория).

Без сети и зависимостей: VK ID и Яндекс ID заменяет локальная заглушка, которая отвечает их
контрактом и проверяет то, что проверил бы настоящий провайдер — PKCE-verifier против
challenge из адреса авторизации и секрет клиента Яндекса.
"""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
import logging
import os
import sqlite3
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from contextlib import redirect_stderr, redirect_stdout
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import account  # noqa: E402


class Everyone(set):
    """Список тестовых плательщиков, в котором есть любой аккаунт: большинству тестов оплаты он не мешает."""

    def __contains__(self, x):
        return True


def b64u(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b'=').decode()


class FakeProviders:
    """Заглушка id.vk.ru, oauth.yandex.ru и login.yandex.ru на одном порту."""

    def __init__(self):
        self.challenges = set()
        self.calls = []
        self.vk_extra = {}
        self.ya_extra = {}
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def reply(self, status, obj):
                body = json.dumps(obj).encode()
                self.send_response(status)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                n = int(self.headers.get('Content-Length') or 0)
                form = dict(urllib.parse.parse_qsl(self.rfile.read(n).decode()))
                fake.calls.append((self.path, form))
                if self.path == '/oauth2/auth':
                    ch = b64u(hashlib.sha256(form.get('code_verifier', '').encode()).digest())
                    if form.get('code') != 'vk-ok' or ch not in fake.challenges or not form.get('device_id'):
                        return self.reply(400, {'error': 'invalid_grant'})
                    return self.reply(200, {'access_token': 'vk-at', 'user_id': 12345})
                if self.path == '/oauth2/user_info':
                    if form.get('access_token') != 'vk-at':
                        return self.reply(401, {'error': 'invalid_token'})
                    return self.reply(200, {'user': dict({'user_id': 12345, 'first_name': 'Егор', 'last_name': 'Тестов'},
                                                         **fake.vk_extra)})
                if self.path == '/token':
                    if form.get('client_secret') != 'ya-secret':
                        return self.reply(400, {'error': 'invalid_client'})
                    if form.get('code') != 'ya-ok':
                        return self.reply(400, {'error': 'invalid_grant'})
                    return self.reply(200, {'access_token': 'ya-at'})
                self.reply(404, {'error': 'nope'})

            def do_GET(self):
                fake.calls.append((self.path, {}))
                if self.path.startswith('/info'):
                    if self.headers.get('Authorization') != 'OAuth ya-at':
                        return self.reply(401, {'error': 'invalid_token'})
                    return self.reply(200, dict({'id': '777', 'first_name': 'Аня', 'login': 'anya'}, **fake.ya_extra))
                self.reply(404, {'error': 'nope'})

        self.srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
        self.srv.daemon_threads = True
        self.base = 'http://127.0.0.1:%d' % self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()


class FakeRobokassa:
    """Заглушка OpStateExt: отвечает XML с заданным кодом состояния и запоминает запросы."""

    def __init__(self):
        self.state, self.result, self.calls = 100, 0, []
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                fake.calls.append(dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(self.path).query)))
                body = ('<?xml version="1.0" encoding="utf-8"?><OperationStateResponse '
                        'xmlns="http://merchant.roboxchange.com/WebService/"><Result><Code>%d</Code></Result>'
                        '<State><Code>%d</Code></State></OperationStateResponse>' % (fake.result, fake.state)).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'text/xml')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        self.srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
        self.srv.daemon_threads = True
        self.base = 'http://127.0.0.1:%d' % self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


OPENER = urllib.request.build_opener(NoRedirect, urllib.request.ProxyHandler({}))


class AccountTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fake = FakeProviders()
        cls.rk = FakeRobokassa()
        cls.log = io.StringIO()
        h = logging.StreamHandler(cls.log)
        h.setLevel(logging.DEBUG)
        account.log.addHandler(h)
        account.log.setLevel(logging.DEBUG)
        account.log.propagate = False

    def setUp(self):
        self.fake.vk_extra, self.fake.ya_extra = {}, {}
        self.tmp = tempfile.TemporaryDirectory()
        env = {'ACCT_DB': os.path.join(self.tmp.name, 'a.db'), 'JWT_SECRET': 's' * 40,
               'VK_CLIENT_ID': 'vk-app', 'YANDEX_CLIENT_ID': 'ya-app', 'YANDEX_CLIENT_SECRET': 'ya-secret',
               'VK_BASE': self.fake.base, 'YA_OAUTH_BASE': self.fake.base, 'YA_LOGIN_BASE': self.fake.base,
               'OAUTH_CALLBACK_URL': 'https://pozerkalam.space/api/v1/auth/callback',
               'PLAY_URL': 'https://pozerkalam.space/play/', 'PROVIDER_TIMEOUT': '3',
               'ROBOKASSA_MERCHANT_LOGIN': 'pozerkalam', 'ROBOKASSA_IS_TEST': 'true',
               'ROBOKASSA_TEST_PASSWORD_1': 'tp1-secret', 'ROBOKASSA_TEST_PASSWORD_2': 'tp2-secret',
               'ROBOKASSA_PASSWORD_1': 'lp1-secret', 'ROBOKASSA_PASSWORD_2': 'lp2-secret',
               'ROBOKASSA_SERVICE_URL': self.rk.base, 'PAY_CREATE_MODE': 'public'}
        self.env = env
        self.rk.state, self.rk.result = 100, 0
        self.rk.calls.clear()
        self.app = account.App(account.Config(env))
        self.app.cfg.pay_test_accounts = Everyone()
        self.srv = account.make_server(self.app, port=0)
        self.base = 'http://127.0.0.1:%d' % self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.ip = 0

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()
        self.app.store.release()
        self.tmp.cleanup()

    def call(self, method, path, body=None, token=None, ip='10.0.0.1'):
        data = json.dumps(body).encode() if body is not None else None
        h = {'X-Real-IP': ip}
        if data is not None:
            h['Content-Type'] = 'application/json'
        if token:
            h['Authorization'] = 'Bearer ' + token
        req = urllib.request.Request(self.base + path, data=data, headers=h, method=method)
        try:
            with OPENER.open(req, timeout=5) as r:
                raw = r.read().decode()
                return r.status, (json.loads(raw) if 'json' in r.headers.get('Content-Type', '') else raw), r.headers
        except urllib.error.HTTPError as e:
            with e:
                raw = e.read().decode()
            try:
                return e.code, json.loads(raw), e.headers
            except json.JSONDecodeError:
                return e.code, raw, e.headers

    def nonce(self):
        return b64u(os.urandom(32))

    def start(self, provider='vk', mode='redirect', nonce=None):
        nonce = nonce or self.nonce()
        st, body, _ = self.call('POST', '/auth/start', {'provider': provider, 'mode': mode, 'nonce': nonce})
        self.assertEqual(st, 200, body)
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(body['authUrl']).query))
        if 'code_challenge' in q:
            self.fake.challenges.add(q['code_challenge'])
        return body['sid'], q, nonce

    def callback(self, q, **params):
        p = {'state': q['state']}
        p.update(params)
        return self.call('GET', '/auth/callback?' + urllib.parse.urlencode(p))

    def login(self, provider='vk'):
        sid, q, nonce = self.start(provider, 'poll')
        code = {'vk': {'code': 'vk-ok', 'device_id': 'dev1'}, 'yandex': {'code': 'ya-ok'}}[provider]
        self.callback(q, **code)
        st, body, _ = self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})
        self.assertEqual((st, body['status']), (200, 'ok'), body)
        return body

    def test_vk_redirect_flow(self):
        sid, q, nonce = self.start('vk', 'redirect')
        self.assertEqual((q['client_id'], q['code_challenge_method'], q['redirect_uri']),
                         ('vk-app', 'S256', 'https://pozerkalam.space/api/v1/auth/callback'))
        st, _, h = self.callback(q, code='vk-ok', device_id='dev1')
        self.assertEqual(st, 302)
        self.assertEqual(h['Location'], 'https://pozerkalam.space/play/#auth=' + sid)
        st, body, _ = self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})
        self.assertEqual(body['status'], 'ok')
        self.assertEqual(body['account']['name'], 'Егор Т.')
        self.assertEqual(body['account']['providers'], ['vk'])
        self.assertTrue(body['is_new'])
        st, me, _ = self.call('GET', '/me', token=body['access'])
        self.assertEqual((st, me['account']['id']), (200, body['account']['id']))
        st, again, _ = self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})
        self.assertEqual(st, 404, 'токены выдаются ровно один раз')

    def test_yandex_poll_flow_and_same_account(self):
        sid, q, nonce = self.start('yandex', 'poll')
        # без scope токен получает права из настроек приложения: галочка «портрет» в кабинете Яндекса
        # включает аватарку, а явный login:avatar без неё мог бы сломать вход
        self.assertNotIn('scope', q)
        st, body, _ = self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})
        self.assertEqual(body, {'status': 'pending'})
        st, page, _ = self.callback(q, code='ya-ok')
        self.assertEqual(st, 200)
        self.assertIn('Вход выполнен', page)
        self.assertNotIn('<script', page)
        st, first, _ = self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})
        self.assertEqual((first['status'], first['account']['name'], first['provider']), ('ok', 'Аня', 'yandex'))
        second = self.login('yandex')
        self.assertFalse(second['is_new'])
        self.assertEqual(second['account']['id'], first['account']['id'])

    VK_AVATAR = 'https://sun9-21.userapi.com/s/v1/ig2/AbC_1.jpg?size=200x200&quality=95&crop=0,0,200,200&ava=1'

    def test_vk_avatar_stored_and_returned(self):
        self.fake.vk_extra = {'avatar': self.VK_AVATAR}
        body = self.login('vk')
        self.assertEqual(body['account']['avatar'], self.VK_AVATAR)
        st, me, _ = self.call('GET', '/me', token=body['access'])
        self.assertEqual(me['account']['avatar'], self.VK_AVATAR)
        st, fresh, _ = self.call('POST', '/auth/refresh', {'refresh': body['refresh']})
        self.assertEqual(fresh['account']['avatar'], self.VK_AVATAR)

    def test_avatar_from_foreign_host_is_dropped(self):
        for bad in ('https://evil.example/a.jpg', 'http://sun9-21.userapi.com/a.jpg',
                    'https://userapi.com.evil.ru/a.jpg', 'https://vk.com/images/camera_200.png',
                    'javascript:alert(1)', 'https://sun9-21.userapi.com/a".jpg', 'x' * 10,
                    'https://sun9-21.userapi.com:443/a.jpg', 'https://avatars.yandex.net',
                    'https://avatars.yandex.net.evil.ru/a', 'https://u@sun9-21.userapi.com/a.jpg',
                    'https://sun9-21.userapi.com:abc/a.jpg', 'https://sun9-21.userapi.com:99999/a.jpg'):
            self.fake.vk_extra = {'avatar': bad}
            self.app.rate = account.Rate()  # десяток входов подряд с одного адреса упёрся бы в лимит start
            self.assertIsNone(self.login('vk')['account']['avatar'], bad)
        self.fake.vk_extra = {'avatar': 'https://pp.vkuserphoto.ru/c1/a.jpg'}
        self.assertEqual(self.login('vk')['account']['avatar'], 'https://pp.vkuserphoto.ru/c1/a.jpg')

    def test_yandex_avatar_from_portrait_id(self):
        self.fake.ya_extra = {'default_avatar_id': '1234/AbC-5', 'is_avatar_empty': False}
        self.assertEqual(self.login('yandex')['account']['avatar'],
                         'https://avatars.yandex.net/get-yapic/1234/AbC-5/islands-200')
        self.fake.ya_extra = {'default_avatar_id': '0/0-0', 'is_avatar_empty': True}
        self.assertIsNone(self.login('yandex')['account']['avatar'], 'заглушка Яндекса — не фото')
        self.fake.ya_extra = {'default_avatar_id': '../../x?y', 'is_avatar_empty': False}
        self.assertIsNone(self.login('yandex')['account']['avatar'], 'чужие символы в id портрета')

    def test_relogin_without_avatar_clears_it(self):
        self.fake.vk_extra = {'avatar': self.VK_AVATAR}
        first = self.login('vk')
        self.assertEqual(first['account']['avatar'], self.VK_AVATAR)
        self.fake.vk_extra = {}
        second = self.login('vk')
        self.assertEqual(second['account']['id'], first['account']['id'])
        self.assertIsNone(second['account']['avatar'], 'фото убрали у провайдера — не держим старую ссылку')

    def test_old_db_gets_avatar_column_and_keeps_accounts(self):
        path = os.path.join(self.tmp.name, 'old.db')
        import sqlite3
        c = sqlite3.connect(path, isolation_level=None)
        c.executescript(account.MIGRATIONS[0])
        c.execute('CREATE TABLE schema_version(v INTEGER NOT NULL)')
        c.execute('INSERT INTO schema_version(v) VALUES (1)')
        c.execute("INSERT INTO accounts(id, name, created_at, last_seen_at) VALUES ('a1', 'Старый', 1, 1)")
        c.close()
        store = account.Store(path)
        row = store.conn().execute('SELECT name, avatar FROM accounts WHERE id=?', ('a1',)).fetchone()
        self.assertEqual((row['name'], row['avatar']), ('Старый', None))
        store.release()

    def test_wrong_nonce_is_forbidden(self):
        sid, q, nonce = self.start('vk', 'redirect')
        self.callback(q, code='vk-ok', device_id='d')
        st, _, _ = self.call('POST', '/auth/claim', {'sid': sid, 'nonce': self.nonce()})
        self.assertEqual(st, 403)
        st, body, _ = self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})
        self.assertEqual(body['status'], 'ok', 'чужой nonce не сжигает вход хозяина')

    def test_callback_replay_is_noop(self):
        sid, q, nonce = self.start('vk', 'poll')
        self.callback(q, code='vk-ok', device_id='d')
        n_calls = len(self.fake.calls)
        st, page, _ = self.callback(q, code='vk-ok', device_id='d')
        self.assertEqual(st, 200)
        self.assertEqual(len(self.fake.calls), n_calls, 'повторный callback не ходит к провайдеру')
        c = self.app.store.conn()
        self.assertEqual(c.execute('SELECT COUNT(*) FROM accounts').fetchone()[0], 1)

    def test_denied_and_provider_errors(self):
        sid, q, nonce = self.start('yandex', 'poll')
        self.callback(q, error='access_denied')
        self.assertEqual(self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})[1],
                         {'status': 'failed', 'reason': 'denied'})
        sid, q, nonce = self.start('vk', 'poll')
        st, page, _ = self.callback(q, code='vk-bad', device_id='d')
        self.assertIn('Вход не удался', page)
        self.assertEqual(self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})[1]['reason'], 'provider')
        sid, q, nonce = self.start('vk', 'poll')
        self.callback(q, code='vk-ok')
        self.assertEqual(self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})[1]['reason'], 'nodevice')
        self.assertEqual(self.call('GET', '/health')[1]['ok'], True)

    def test_yandex_bad_secret_fails_cleanly(self):
        self.app.cfg.ya_secret = 'wrong'
        sid, q, nonce = self.start('yandex', 'redirect')
        st, _, h = self.callback(q, code='ya-ok')
        self.assertEqual(st, 302)
        self.assertEqual(self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})[1]['reason'], 'provider')

    def test_stale_and_expired(self):
        st, page, _ = self.call('GET', '/auth/callback?state=nope&code=x')
        self.assertEqual(st, 400)
        self.assertIn('устарела', page)
        sid, q, nonce = self.start('vk', 'poll')
        self.app.cfg.pending_ttl = -1
        self.assertEqual(self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})[0], 410)

    def test_start_validation(self):
        for body in ({'provider': 'google', 'mode': 'poll', 'nonce': self.nonce()},
                     {'provider': 'vk', 'mode': 'popup', 'nonce': self.nonce()},
                     {'provider': 'vk', 'mode': 'poll', 'nonce': 'short'}):
            self.assertEqual(self.call('POST', '/auth/start', body)[0], 400, body)
        self.app.cfg.vk_id = ''
        self.assertEqual(self.call('POST', '/auth/start', {'provider': 'vk', 'mode': 'poll', 'nonce': self.nonce()})[1],
                         {'error': 'provider'})

    def test_rate_limit_on_start(self):
        codes = [self.call('POST', '/auth/start', {'provider': 'vk', 'mode': 'poll', 'nonce': self.nonce()},
                           ip='10.9.9.9')[0] for _ in range(11)]
        self.assertEqual(codes[:10], [200] * 10)
        self.assertEqual(codes[10], 429)
        self.assertEqual(self.call('POST', '/auth/start', {'provider': 'vk', 'mode': 'poll', 'nonce': self.nonce()},
                                   ip='10.9.9.8')[0], 200, 'лимит считается по X-Real-IP, а не на всех')

    def test_refresh_rotation_and_reuse(self):
        s = self.login()
        st, r2, _ = self.call('POST', '/auth/refresh', {'refresh': s['refresh']})
        self.assertEqual(st, 200)
        self.assertNotEqual(r2['refresh'], s['refresh'])
        self.assertEqual(self.call('POST', '/auth/refresh', {'refresh': s['refresh']})[0], 409, 'гонка вкладок')
        c = self.app.store.conn()
        c.execute('UPDATE sessions SET rotated_at=rotated_at-120 WHERE rotated_at IS NOT NULL')
        self.assertEqual(self.call('POST', '/auth/refresh', {'refresh': s['refresh']})[1], {'error': 'reuse'})
        self.assertEqual(self.call('POST', '/auth/refresh', {'refresh': r2['refresh']})[0], 401,
                         'повтор старого refresh отзывает всю семью')

    def test_refresh_keeps_absolute_expiry(self):
        s = self.login()
        c = self.app.store.conn()
        exp0 = c.execute('SELECT expires_at FROM sessions').fetchone()[0]
        r2 = self.call('POST', '/auth/refresh', {'refresh': s['refresh']})[1]
        exp1 = c.execute('SELECT expires_at FROM sessions WHERE rotated_at IS NULL').fetchone()[0]
        self.assertEqual(exp0, exp1)
        c.execute('UPDATE sessions SET expires_at=1')
        self.assertEqual(self.call('POST', '/auth/refresh', {'refresh': r2['refresh']})[1], {'error': 'expired'})

    def test_logout(self):
        s = self.login()
        self.assertEqual(self.call('POST', '/auth/logout', {'refresh': s['refresh']})[0], 200)
        self.assertEqual(self.call('POST', '/auth/refresh', {'refresh': s['refresh']})[0], 401)

    def test_bearer_rejects_tampered_and_expired(self):
        s = self.login()
        head, body, sig = s['access'].split('.')
        forged = b64u(json.dumps({'sub': 'someone', 'iat': 0, 'exp': 2 ** 40, 'v': 1}).encode())
        self.assertEqual(self.call('GET', '/me', token=head + '.' + forged + '.' + sig)[0], 401)
        self.app.cfg.access_ttl = -1
        self.assertEqual(self.call('GET', '/me', token=account.jwt_encode(self.app.cfg, s['account']['id']))[0], 401)
        self.assertEqual(self.call('GET', '/me')[0], 401)

    def test_short_secret_refuses_to_start(self):
        with self.assertRaises(SystemExit):
            account.App(account.Config({'ACCT_DB': os.path.join(self.tmp.name, 'b.db'), 'JWT_SECRET': 'short'}))

    def test_api_prefix_is_accepted(self):
        self.assertEqual(self.call('GET', '/api/v1/health')[1]['vk'], True)

    def test_progress_sync_merges_and_is_idempotent(self):
        s = self.login()
        tok = s['access']
        phone = {'1 · Параллельная': {'n': 3, 'clean': 1, 'best': 40.2, 'bestHits': 1}}
        pc = {'1 · Параллельная': {'n': 2, 'clean': 2, 'best': 35.0, 'bestHits': 2},
              '14 · Габарит спереди': {'n': 1, 'clean': 0, 'best': 9.0, 'bestErr': 12}}
        self.assertEqual(self.call('PUT', '/progress', {'data': phone}, tok)[1]['rev'], 1)
        st, out, _ = self.call('PUT', '/progress', {'data': pc}, tok)
        self.assertEqual(out['data']['1 · Параллельная'], {'n': 3, 'clean': 2, 'best': 35.0, 'bestHits': 1})
        self.assertEqual(out['data']['14 · Габарит спереди']['bestErr'], 12)
        again = self.call('PUT', '/progress', {'data': pc}, tok)[1]
        self.assertEqual(again['data'], out['data'])
        self.assertEqual(again['rev'], 3)
        self.assertEqual(self.call('GET', '/progress', token=tok)[1]['data'], out['data'])

    def test_parking_returns_survive_legacy_put(self):
        tok = self.login()['access']
        key = '__novice_returns_v1'
        old = {key: {'l2': 1}, '9 · Гараж': {'n': 2, 'best': 23.5}}
        name = '1 · Параллельная парковка справа'
        previous = {key: {'l9': 1}, name: {'n': 1, 'clean': 1, 'best': 31.4, 'bestHits': 0}}
        new = {key: {'l1': 2}}
        for data in (old, previous, new, new, {key: {'l1': 1}}, previous, old):
            status, response, _ = self.call('PUT', '/progress', {'data': data}, tok)
            self.assertEqual(status, 200)
        self.assertEqual(response['data'][key], {'l2': 1, 'l9': 1, 'l1': 2})
        self.assertEqual(response['data'][name], previous[name])
        self.assertEqual(response['data']['9 · Гараж'], old['9 · Гараж'])

    def test_progress_validation(self):
        tok = self.login()['access']
        self.assertEqual(self.call('PUT', '/progress', {'data': [1, 2]}, tok)[0], 400)
        many = {('L%d' % i): {'n': 1} for i in range(account.MAX_LEVELS + 1)}
        self.assertEqual(self.call('PUT', '/progress', {'data': many}, tok)[0], 400)
        self.assertEqual(self.call('PUT', '/progress', {'data': {'x': {'n': 1}}})[0], 401)

    def test_merge_rules(self):
        m = account.merge
        a = {'L': {'n': 4, 'clean': 0, 'best': 50.5, 'bestErr': None,
                   'real': {'n': 2, 'passed': 1, 'routes': [1, 0, 0], 'bestScore': 3}}}
        b = {'L': {'n': 1, 'clean': 1, 'best': 60.0, 'bestErr': 8, 'passed': 1,
                   'real': {'n': 5, 'passed': 0, 'routes': [0, 2], 'bestScore': 5}},
             'junk': 5, 'arr': [1]}
        ab = m(a, b)
        self.assertEqual(ab, {'L': {'n': 4, 'clean': 1, 'best': 50.5, 'bestErr': 8, 'passed': 1,
                                    'real': {'n': 5, 'passed': 1, 'routes': [1, 2, 0], 'bestScore': 3}}})
        self.assertEqual(m(a, ab), ab, 'идемпотентно')
        self.assertEqual(m(b, a), ab, 'порядок устройств не важен')
        self.assertEqual(m('мусор', a), m({}, a))
        self.assertEqual(m({'L': {'best': True}}, {'L': {'best': 7}}), {'L': {'best': 7}})

    def test_delete_account(self):
        s = self.login()
        acc = s['account']['id']
        self.call('PUT', '/progress', {'data': {'L': {'n': 1}}}, s['access'])
        c = self.app.store.conn()
        c.execute("INSERT INTO entitlements VALUES (?, 'course', 'robokassa', 'ord-1', 1, NULL, NULL)", (acc,))
        account.cli_grant(self.app, argparse.Namespace(account=acc, product='pilot', days=0, ref=''))
        self.assertEqual(self.call('DELETE', '/me', token=s['access'])[0], 200)
        self.assertEqual(self.call('GET', '/me', token=s['access'])[0], 401)
        one = lambda sql, *p: c.execute(sql, p).fetchone()[0]
        self.assertEqual(one('SELECT COUNT(*) FROM identities'), 0)
        self.assertEqual(one('SELECT COUNT(*) FROM progress'), 0)
        self.assertEqual(one('SELECT COUNT(*) FROM sessions'), 0)
        self.assertEqual(one("SELECT COUNT(*) FROM entitlements WHERE account_id LIKE 'deleted:%' AND product='course'"), 1)
        self.assertEqual(one("SELECT COUNT(*) FROM entitlements WHERE product='pilot'"), 0)
        self.assertTrue(self.login()['is_new'], 'после удаления тот же VK — новый аккаунт')

    def test_entitlements_in_me(self):
        s = self.login()
        acc, tok = s['account']['id'], s['access']
        account.cli_grant(self.app, argparse.Namespace(account=acc, product='course', days=0, ref=''))
        account.cli_grant(self.app, argparse.Namespace(account=acc, product='trial', days=7, ref='t'))
        ent = {e['product']: e['expires_at'] for e in self.call('GET', '/me', token=tok)[1]['entitlements']}
        self.assertIsNone(ent['course'])
        self.assertGreater(ent['trial'], time.time() + 6 * 86400)
        account.cli_revoke(self.app, argparse.Namespace(account=acc, product='course'))
        c = self.app.store.conn()
        c.execute("UPDATE entitlements SET expires_at=? WHERE product='trial'", (int(time.time()) - 5,))
        self.assertEqual(self.call('GET', '/me', token=tok)[1]['entitlements'], [])

    def test_no_secrets_in_log(self):
        self.log.truncate(0)
        self.log.seek(0)
        sid, q, nonce = self.start('vk', 'redirect')
        self.callback(q, code='vk-ok', device_id='dev1')
        s = self.call('POST', '/auth/claim', {'sid': sid, 'nonce': nonce})[1]
        r2 = self.call('POST', '/auth/refresh', {'refresh': s['refresh']})[1]
        text = self.log.getvalue()
        self.assertIn('auth claim', text)
        for secret in (nonce, sid, q['state'], 'vk-ok', s['refresh'], s['access'], r2['refresh'], 'ya-secret', 'vk-at'):
            self.assertNotIn(secret, text)

    def test_old_db_gets_payment_tables_and_keeps_data(self):
        path = os.path.join(self.tmp.name, 'old2.db')
        import sqlite3
        c = sqlite3.connect(path, isolation_level=None)
        c.executescript(account.MIGRATIONS[0] + ';' + account.MIGRATIONS[1])
        c.execute('CREATE TABLE schema_version(v INTEGER NOT NULL)')
        c.execute('INSERT INTO schema_version(v) VALUES (2)')
        c.execute("INSERT INTO accounts(id, name, created_at, last_seen_at) VALUES ('a1', 'Старый', 1, 1)")
        c.execute("INSERT INTO entitlements VALUES ('a1', 'course', 'manual', '', 1, NULL, NULL)")
        c.close()
        store = account.Store(path)
        q = store.conn()
        self.assertEqual(q.execute('SELECT name FROM accounts').fetchone()[0], 'Старый')
        self.assertEqual(q.execute('SELECT COUNT(*) FROM entitlements').fetchone()[0], 1)
        for t in ('payments', 'promo', 'promo_redemptions'):
            self.assertEqual(q.execute('SELECT COUNT(*) FROM ' + t).fetchone()[0], 0)
        self.assertEqual(q.execute('SELECT v FROM schema_version').fetchone()[0], len(account.MIGRATIONS))
        store.release()

    # ---- оплата ----

    def go_live(self):
        cfg = self.app.cfg
        cfg.pay_test, cfg.rk_pass1, cfg.rk_pass2 = False, 'lp1-secret', 'lp2-secret'

    def create(self, tok):
        st, body, _ = self.call('POST', '/pay/create', {'product': 'premium'}, tok)
        self.assertEqual(st, 200, body)
        return body

    def notify(self, inv, out_sum='149.00', secret='tp2-secret', extra=None, sign_sum=None, method='POST',
               shp=None, sig=None):
        shp = {'Shp_product': 'premium'} if shp is None else shp
        params = {'OutSum': out_sum, 'InvId': str(inv)}
        params.update(shp)
        params.update(extra or {})
        base = ':'.join([sign_sum or out_sum, str(inv), secret] + ['%s=%s' % (k, shp[k]) for k in sorted(shp)])
        params['SignatureValue'] = sig or hashlib.sha256(base.encode()).hexdigest().upper()
        body = urllib.parse.urlencode(params)
        url = self.base + '/pay/robokassa/result'
        if method == 'GET':
            req = urllib.request.Request(url + '?' + body, method='GET')
        else:
            req = urllib.request.Request(url, data=body.encode(), method='POST', headers={
                'Content-Type': 'application/x-www-form-urlencoded', 'X-Real-IP': '10.5.5.5'})
        try:
            with OPENER.open(req, timeout=5) as r:
                return r.status, r.read().decode(), r.headers
        except urllib.error.HTTPError as e:
            with e:
                return e.code, e.read().decode(), e.headers

    def premium(self, tok):
        return [e for e in self.call('GET', '/me', token=tok)[1]['entitlements'] if e['product'] == 'premium']

    def test_pay_url_signature_is_recomputed_independently(self):
        tok = self.login()['access']
        body = self.create(tok)
        self.assertTrue(body['test'])
        u = urllib.parse.urlsplit(body['url'])
        self.assertEqual(u.scheme + '://' + u.netloc + u.path, 'https://auth.robokassa.ru/Merchant/Index.aspx')
        q = dict(urllib.parse.parse_qsl(u.query))
        receipt_once = q['Receipt']
        raw = urllib.parse.unquote_plus(receipt_once)
        self.assertEqual(q['MerchantLogin'], 'pozerkalam')
        self.assertEqual((q['OutSum'], q['InvId'], q['IsTest'], q['Shp_product']), ('149.00', str(body['inv']), '1', 'premium'))
        self.assertEqual((q['SuccessUrl2'], q['FailUrl2']), ('https://pozerkalam.space/play/',) * 2)
        self.assertEqual((q['SuccessUrl2Method'], q['FailUrl2Method']), ('GET', 'GET'))
        self.assertLessEqual(len(q['Description']), 100)
        self.assertIn('"sum":149.00,', raw)
        self.assertNotIn('": ', raw)
        self.assertNotIn(', "', raw)
        self.assertIn('Премиум «По зеркалам»', raw, 'кириллица не экранируется')
        item = json.loads(raw)['items'][0]
        self.assertEqual((item['tax'], item['payment_object'], item['payment_method'], item['quantity']),
                         ('none', 'service', 'full_payment', 1))
        self.assertEqual(receipt_once, urllib.parse.quote_plus(raw, safe=''))
        base = ':'.join(['pozerkalam', '149.00', str(body['inv']), receipt_once, 'https://pozerkalam.space/play/', 'GET',
                         'https://pozerkalam.space/play/', 'GET', 'tp1-secret', 'Shp_product=premium'])
        self.assertEqual(q['SignatureValue'], hashlib.sha256(base.encode()).hexdigest())
        row = self.app.store.conn().execute('SELECT * FROM payments WHERE inv_id=?', (body['inv'],)).fetchone()
        self.assertEqual((row['account_id'], row['amount'], row['status'], row['test']),
                         (self.call('GET', '/me', token=tok)[1]['account']['id'], 14900, 'pending', 1))

    def test_pay_url_live_mode_has_no_istest_and_uses_live_password(self):
        tok = self.login()['access']
        self.go_live()
        body = self.create(tok)
        self.assertFalse(body['test'])
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(body['url']).query))
        self.assertNotIn('IsTest', q)
        base = ':'.join(['pozerkalam', '149.00', str(body['inv']), q['Receipt'], 'https://pozerkalam.space/play/', 'GET',
                         'https://pozerkalam.space/play/', 'GET', 'lp1-secret', 'Shp_product=premium'])
        self.assertEqual(q['SignatureValue'], hashlib.sha256(base.encode()).hexdigest())

    def test_pay_url_play_url_query_is_stripped(self):
        tok = self.login()['access']
        self.app.cfg.play_url = 'https://pozerkalam.space/play/?x=1'
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(self.create(tok)['url']).query))
        self.assertEqual(q['SuccessUrl2'], 'https://pozerkalam.space/play/')

    def test_live_invoice_access_modes(self):
        self.go_live()
        owner, other = self.login('vk'), self.login('yandex')
        owner_id, tok = owner['account']['id'], owner['access']
        other_tok = other['access']
        self.app.cfg = account.Config({**self.env, 'ROBOKASSA_IS_TEST': 'false',
                                       'PAY_CREATE_MODE': 'owner', 'PAY_OWNER_ACCOUNTS': owner_id})
        path = '/pay/create?paytest=1'
        product = {'product': 'premium'}
        self.assertEqual(self.call('POST', path, product)[:2], (401, {'error': 'auth'}))
        self.assertEqual(self.call('POST', path, product, other_tok)[:2], (403, {'error': 'pay-owner-only'}))
        self.assertEqual(self.app.store.conn().execute('SELECT COUNT(*) FROM payments').fetchone()[0], 0)
        self.assertEqual(self.call('GET', '/me', token=other_tok)[1]['account']['payment_access'], 'closed')
        self.assertEqual(self.call('GET', '/me', token=tok)[1]['account']['payment_access'], 'owner')
        refresh = self.call('POST', '/auth/refresh', {'refresh': owner['refresh']})[1]
        self.assertEqual(refresh['account']['payment_access'], 'owner')
        invoice = self.create(tok)
        self.assertFalse(invoice['test'])
        inv = invoice['inv']
        self.app.cfg.pay_create_mode = 'closed'
        self.assertEqual(self.call('POST', path, product, tok)[:2], (503, {'error': 'pay-off'}))
        self.assertEqual(self.call('GET', '/pay/status?inv=%d' % inv, token=tok)[:2], (200, {'status': 'pending'}))
        self.assertEqual(self.notify(inv, secret='lp2-secret')[:2], (200, 'OK%d' % inv))
        self.assertEqual(self.notify(inv, secret='lp2-secret')[:2], (200, 'OK%d' % inv))
        self.assertEqual(self.call('GET', '/pay/status?inv=%d' % inv, token=tok)[:2], (200, {'status': 'paid'}))
        self.assertEqual(len(self.premium(tok)), 1)
        self.assertEqual(self.call('GET', '/me', token=tok)[1]['account']['payment_access'], 'closed')
        self.app.cfg.pay_create_mode = 'public'
        self.assertEqual(self.call('GET', '/me', token=other_tok)[1]['account']['payment_access'], 'public')
        self.assertFalse(self.create(other_tok)['test'])

    def test_invoice_creation_defaults_closed(self):
        tok = self.login()['access']
        base_env = {**self.env, 'ROBOKASSA_IS_TEST': 'false'}
        base_env.pop('PAY_CREATE_MODE', None)
        for setting in ({}, {'PAY_CREATE_MODE': ''}, {'PAY_CREATE_MODE': 'typo'}, {'PAY_CREATE_MODE': 'owner'}):
            with self.subTest(setting=setting):
                self.app.cfg = account.Config({**base_env, **setting})
                self.assertTrue(self.app.cfg.pay_on)
                self.assertEqual(self.app.cfg.pay_create_mode, 'closed')
                self.assertEqual(self.call('POST', '/pay/create', {'product': 'premium'}, tok)[:2],
                                 (503, {'error': 'pay-off'}))

    def test_pay_create_guards(self):
        self.assertEqual(self.call('POST', '/pay/create', {'product': 'premium'})[:2], (401, {'error': 'auth'}))
        tok = self.login()['access']
        for bad in ({'product': 'course'}, {}, {'product': 5}):
            self.assertEqual(self.call('POST', '/pay/create', bad, tok)[:2], (400, {'error': 'product'}), bad)
        self.app.cfg.rk_pass2 = ''
        self.assertEqual(self.call('POST', '/pay/create', {'product': 'premium'}, tok)[:2], (503, {'error': 'pay-off'}))
        self.assertEqual(self.call('GET', '/health')[1]['pay'], False)
        self.app.cfg.rk_pass2 = 'tp2-secret'
        h = self.call('GET', '/health')[1]
        self.assertEqual((h['pay'], h['pay_test']), (True, True))
        self.assertNotIn('secret', json.dumps(h))
        acc = self.call('GET', '/me', token=tok)[1]['account']['id']
        account.cli_grant(self.app, argparse.Namespace(account=acc, product='premium', days=0, ref='t'))
        self.assertEqual(self.call('POST', '/pay/create', {'product': 'premium'}, tok)[:2], (409, {'error': 'owned'}))
        self.assertEqual(self.app.store.conn().execute('SELECT COUNT(*) FROM payments').fetchone()[0], 0)

    def test_parallel_pay_create_reuses_one_invoice(self):
        tok = self.login()['access']
        ready = threading.Barrier(2, timeout=3)
        original_tx = self.app.store.tx

        def synchronized_tx():
            ready.wait()
            return original_tx()

        self.app.store.tx = synchronized_tx
        try:
            with ThreadPoolExecutor(max_workers=2) as pool:
                requests = [pool.submit(self.create, tok) for _ in range(2)]
                first, second = [request.result() for request in requests]
        finally:
            self.app.store.tx = original_tx
        self.assertEqual(first['inv'], second['inv'])
        self.assertEqual(first['url'], second['url'])
        rows = self.app.store.conn().execute('SELECT inv_id, status FROM payments').fetchall()
        self.assertEqual([tuple(row) for row in rows], [(first['inv'], 'pending')])

    def test_pay_create_reuses_original_amount(self):
        tok = self.login()['access']
        first = self.create(tok)
        self.app.cfg.premium_price += 100
        self.assertEqual(self.create(tok), first)

    def test_pay_create_retries_taken_inv_id(self):
        tok = self.login()['access']
        first = self.create(tok)['inv']
        # старый счёт не переиспользуется — новый номер обязан обойти занятый
        self.app.store.conn().execute('UPDATE payments SET created_at=created_at-3600')
        picks = iter([first, first, first + 1 if first < 2 ** 31 - 1 else 1])
        orig = account.secrets.randbelow
        account.secrets.randbelow = lambda n: next(picks) - 1
        try:
            second = self.create(tok)['inv']
        finally:
            account.secrets.randbelow = orig
        self.assertNotEqual(first, second)

    def test_result_grants_premium_and_is_idempotent(self):
        s = self.login()
        tok = s['access']
        inv = self.create(tok)['inv']
        self.assertEqual(self.call('GET', '/pay/status?inv=%d' % inv, token=tok)[1], {'status': 'pending'})
        st, text, h = self.notify(inv)
        self.assertEqual((st, text), (200, 'OK%d' % inv))
        self.assertIn('text/plain', h['Content-Type'])
        self.assertEqual(self.premium(tok), [{'product': 'premium', 'expires_at': None}])
        self.assertEqual(self.call('GET', '/pay/status?inv=%d' % inv, token=tok)[1], {'status': 'paid'})
        self.assertEqual(self.notify(inv, method='GET')[:2], (200, 'OK%d' % inv))
        self.assertEqual(self.notify(inv, out_sum='1.00')[:2], (200, 'OK%d' % inv), 'повтор по оплаченному — OK без разбора')
        c = self.app.store.conn()
        rows = c.execute("SELECT source, ref FROM entitlements WHERE product='premium'").fetchall()
        self.assertEqual([(r['source'], r['ref']) for r in rows], [('robokassa', 'inv:%d' % inv)])
        p = c.execute('SELECT status, out_sum, paid_at FROM payments WHERE inv_id=?', (inv,)).fetchone()
        self.assertEqual((p['status'], p['out_sum']), ('paid', '149.00'))
        self.assertIsNotNone(p['paid_at'])
        self.assertEqual(self.call('POST', '/pay/create', {'product': 'premium'}, tok)[:2], (409, {'error': 'owned'}))

    def test_pay_status_is_private(self):
        a, b = self.login('vk')['access'], self.login('yandex')['access']
        inv = self.create(a)['inv']
        self.assertEqual(self.call('GET', '/pay/status?inv=%d' % inv, token=b)[0], 404)
        self.assertEqual(self.call('GET', '/pay/status?inv=x', token=a)[0], 404)
        self.assertEqual(self.call('GET', '/pay/status?inv=%d' % inv)[0], 401)

    def test_result_accepts_long_sum_and_lowercase_key(self):
        tok = self.login()['access']
        inv = self.create(tok)['inv']
        self.assertEqual(self.notify(inv, out_sum='149.000000')[:2], (200, 'OK%d' % inv))
        self.assertEqual(len(self.premium(tok)), 1)
        inv2 = self.create(self.login('yandex')['access'])['inv']
        base = hashlib.sha256(('149.00:%d:tp2-secret:Shp_product=premium' % inv2).encode()).hexdigest()
        q = urllib.parse.urlencode({'outsum': '149.00', 'invid': inv2, 'signaturevalue': base, 'Shp_product': 'premium'})
        self.assertEqual(self.call('GET', '/pay/robokassa/result?' + q)[:2], (200, 'OK%d' % inv2))

    def test_result_rejects_bad_signature_sum_and_foreign_shp(self):
        tok = self.login()['access']
        inv = self.create(tok)['inv']
        for kw in ({'secret': 'wrong'}, {'sig': 'abc'}, {'sign_sum': '1.00'}, {'shp': {'Shp_product': 'course'}, 'sig': 'x'}):
            st, text, _ = self.notify(inv, **kw)
            self.assertEqual((st, text), (400, 'bad sign'), kw)
        self.assertEqual(self.premium(tok), [])
        self.assertIn('подпись не сошлась', self.log.getvalue())
        st, text, _ = self.notify(inv, out_sum='1.00')
        self.assertEqual((st, text), (400, 'bad sum'))
        st, text, _ = self.notify(inv, out_sum='abc')
        self.assertEqual(st, 400)
        self.assertEqual(self.premium(tok), [])
        self.assertEqual(self.call('POST', '/pay/robokassa/result')[0], 400)
        self.assertEqual(self.app.store.conn().execute("SELECT status FROM payments").fetchone()[0], 'pending')

    def test_result_unknown_inv_is_ok_without_grant(self):
        tok = self.login()['access']
        st, text, _ = self.notify(123456)
        self.assertEqual((st, text), (200, 'OK123456'))
        self.assertEqual(self.premium(tok), [])
        self.assertIn('неизвестный InvId', self.log.getvalue())

    def test_result_pay_off_answers_503(self):
        self.app.cfg.rk_login = ''
        self.assertEqual(self.notify(5)[0], 503)

    def test_live_mode_rejects_istest_notification(self):
        tok = self.login()['access']
        self.go_live()
        inv = self.create(tok)['inv']
        st, text, _ = self.notify(inv, secret='lp2-secret', extra={'IsTest': '1'})
        self.assertEqual(st, 400)
        self.assertEqual(self.premium(tok), [])
        self.assertEqual(self.rk.calls, [])

    def test_live_mode_rereads_operation_state(self):
        tok = self.login()['access']
        self.go_live()
        self.app.cfg.rk_service_url = self.rk.base
        inv = self.create(tok)['inv']
        self.rk.state = 50
        self.assertEqual(self.notify(inv, secret='lp2-secret')[:2], (503, 'retry later'),
                         'не финальное — не OK, иначе Robokassa перестанет слать уведомления')
        self.assertEqual(self.premium(tok), [], 'состояние не финальное — не выдаём')
        self.rk.state = 100
        self.assertEqual(self.notify(inv, secret='lp2-secret')[:2], (200, 'OK%d' % inv))
        self.assertEqual(len(self.premium(tok)), 1)
        call = self.rk.calls[-1]
        want = hashlib.sha256(('pozerkalam:%d:lp2-secret' % inv).encode()).hexdigest()
        self.assertEqual((call['MerchantLogin'], call['InvoiceID'], call['Signature']), ('pozerkalam', str(inv), want))

    def test_live_mode_canceled_and_unreachable_state(self):
        tok = self.login()['access']
        self.go_live()
        inv = self.create(tok)['inv']
        self.rk.state = 10
        self.assertEqual(self.notify(inv, secret='lp2-secret')[:2], (200, 'OK%d' % inv))
        self.assertEqual(self.premium(tok), [])
        self.assertEqual(self.app.store.conn().execute('SELECT status FROM payments').fetchone()[0], 'canceled')
        self.rk.state = 100
        self.app.cfg.rk_service_url = 'http://127.0.0.1:1'
        self.assertEqual(self.notify(inv, secret='lp2-secret')[0], 500, 'Robokassa повторит позже')
        self.assertEqual(self.premium(tok), [])
        self.app.cfg.rk_service_url = self.rk.base
        self.rk.result = 3
        self.assertEqual(self.notify(inv, secret='lp2-secret')[0], 500)
        self.assertEqual(self.premium(tok), [])

    def test_test_payment_does_not_grant_after_switch_to_live(self):
        tok = self.login()['access']
        inv = self.create(tok)['inv']
        self.go_live()
        self.assertEqual(self.notify(inv, secret='lp2-secret')[0], 400)
        self.assertEqual(self.premium(tok), [])

    def test_live_mode_is_default(self):
        env = dict(self.env)
        env.pop('ROBOKASSA_IS_TEST')
        cfg = account.Config(env)
        self.assertFalse(cfg.pay_test)
        self.assertEqual((cfg.rk_pass1, cfg.rk_pass2), ('lp1-secret', 'lp2-secret'))

    def test_test_mode_pays_only_for_listed_accounts(self):
        s = self.login()
        tok, acc = s['access'], s['account']['id']
        self.app.cfg.pay_test_accounts = set()
        self.assertEqual(self.call('POST', '/pay/create', {'product': 'premium'}, tok)[:2], (503, {'error': 'pay-test-only'}))
        self.app.cfg.pay_test_accounts = {acc}
        self.assertEqual(self.call('POST', '/pay/create', {'product': 'premium'}, tok)[0], 200)
        self.go_live()
        self.app.cfg.pay_test_accounts = set()
        self.assertEqual(self.call('POST', '/pay/create', {'product': 'premium'}, tok)[0], 200, 'в бою список не нужен')

    def test_pending_invoice_is_reused(self):
        tok = self.login()['access']
        first = self.create(tok)
        again = self.create(tok)
        self.assertEqual(again['inv'], first['inv'], 'свежий неоплаченный счёт отдаётся снова')
        self.assertEqual(self.app.store.conn().execute('SELECT COUNT(*) FROM payments').fetchone()[0], 1)
        self.app.store.conn().execute('UPDATE payments SET created_at=created_at-3600')
        self.assertNotEqual(self.create(tok)['inv'], first['inv'], 'старый счёт не переиспользуется')

    def test_test_mode_premium_is_void_in_live_mode(self):
        tok = self.login()['access']
        inv = self.create(tok)['inv']
        self.assertEqual(self.notify(inv)[:2], (200, 'OK%d' % inv))
        self.assertEqual(self.premium(tok), [{'product': 'premium', 'expires_at': None}])
        self.go_live()
        self.assertEqual(self.premium(tok), [], 'премиум из тестового платежа на бою не действует')
        st, body, _ = self.call('POST', '/pay/create', {'product': 'premium'}, tok)
        self.assertEqual(st, 200, 'купить по-настоящему можно: тестовая покупка не считается')

    def test_delete_account_keeps_payment_anonymous(self):
        s = self.login()
        inv = self.create(s['access'])['inv']
        self.notify(inv)
        self.call('DELETE', '/me', token=s['access'])
        row = self.app.store.conn().execute('SELECT account_id, status FROM payments WHERE inv_id=?', (inv,)).fetchone()
        self.assertTrue(row['account_id'].startswith('deleted:'))
        self.assertEqual(row['status'], 'paid')

    # ---- промокоды ----

    def promo_add(self, code, **kw):
        a = dict(code=code, max=1, until='', tag='', product='premium', promo_cmd='add')
        a.update(kw)
        account.cli_promo(self.app, argparse.Namespace(**a))

    def redeem(self, tok, code, ip='10.0.0.1'):
        return self.call('POST', '/promo/redeem', {'code': code}, tok, ip=ip)

    def test_premium_bundle_checks_active_live_entitlement(self):
        self.go_live()
        signed = self.login()
        tok, acc = signed['access'], signed['account']['id']
        build = '2' * 16
        path = '/api/v1/premium/levels/' + build
        self.app.cfg.premium_bundle_dir = self.tmp.name
        content = 'installPremiumLevels([], {});\n'
        with open(os.path.join(self.tmp.name, build + '.js'), 'w', encoding='utf-8') as f:
            f.write(content)
        self.assertEqual(self.call('GET', path)[:2], (401, {'error': 'auth'}))
        self.assertEqual(self.call('GET', path, token=tok)[:2], (403, {'error': 'premium-required'}))

        self.app.cfg.pay_create_mode = 'closed'
        account.cli_grant(self.app, argparse.Namespace(account=acc, product='premium', days=0, ref='protected'))
        st, body, headers = self.call('GET', path, token=tok)
        self.assertEqual((st, body, headers.get('Cache-Control')), (200, {'script': content}, 'no-store'))
        self.assertEqual(self.call('GET', path + '.js', token=tok)[0], 404)
        self.assertEqual(self.call('GET', '/api/v1/premium/levels/' + '3' * 16, token=tok)[0], 404)
        self.app.store.conn().execute("UPDATE entitlements SET expires_at=? WHERE account_id=?", (account.now(), acc))
        self.assertEqual(self.call('GET', path, token=tok)[0], 403)
        account.cli_grant(self.app, argparse.Namespace(account=acc, product='premium', days=0, ref='protected'))
        account.cli_revoke(self.app, argparse.Namespace(account=acc, product='premium'))
        self.assertEqual(self.call('GET', path, token=tok)[0], 403)

    def test_premium_bundle_denies_test_only_grant_in_live_mode(self):
        self.app.cfg.premium_bundle_dir = self.tmp.name
        tok = self.login()['access']
        inv = self.create(tok)['inv']
        self.assertEqual(self.notify(inv)[:2], (200, 'OK%d' % inv))
        build = '2' * 16
        with open(os.path.join(self.tmp.name, build + '.js'), 'w', encoding='utf-8') as f:
            f.write('installPremiumLevels([], {});')
        path = '/api/v1/premium/levels/' + build
        self.assertEqual(self.call('GET', path, token=tok)[0], 200)
        self.go_live()
        self.assertEqual(self.call('GET', path, token=tok)[0], 403)

    def test_grandfather_rejects_forged_progress_and_captures_once(self):
        self.go_live()
        vk, ya = self.login('vk'), self.login('yandex')
        a, b = vk['access'], ya['access']
        names = ['11 · Карман', '12 · Разъезд']
        levels = os.path.join(self.tmp.name, 'level-names.json')
        with open(levels, 'w', encoding='utf-8') as f:
            json.dump(names, f)
        approved = os.path.join(self.tmp.name, 'approved-accounts.json')
        args = argparse.Namespace(levels=levels, approved_accounts=None, apply=False, check=False)
        self.assertEqual(self.call('PUT', '/progress', {'data': {names[0]: {'n': 1}}}, a)[0], 200)
        self.assertEqual(self.call('PUT', '/progress', {'data': {
            names[0]: {'n': 0, 'practice': {'n': 1, 'passed': 0}},
            '10 · Тупик': {'n': 1}, '11 · Чужой уровень': {'n': 2},
        }}, b)[0], 200)
        args.check = True
        with self.assertRaisesRegex(SystemExit, 'ещё не зафиксирована'):
            account.cli_grandfather(self.app, args)
        args.check = False
        account.cli_grandfather(self.app, args)
        self.assertEqual(self.premium(a), [])
        args.apply = True
        with self.assertRaisesRegex(SystemExit, '--approved-accounts'):
            account.cli_grandfather(self.app, args)
        self.assertEqual(self.premium(a), [])
        args.approved_accounts = approved
        with open(approved, 'w', encoding='utf-8') as f:
            json.dump([vk['account']['id'], ya['account']['id']], f)
        with self.assertRaisesRegex(SystemExit, 'нет подходящего зачёта'):
            account.cli_grandfather(self.app, args)
        self.assertEqual(self.premium(a), [])
        with open(approved, 'w', encoding='utf-8') as f:
            json.dump([vk['account']['id']], f)
        self.assertEqual(self.call('PUT', '/progress', {'data': {names[0]: {'n': 2}}}, b)[0], 200)
        account.cli_grandfather(self.app, args)
        self.assertEqual(len(self.premium(a)), 1)
        self.assertEqual(self.premium(b), [])
        self.app.cfg.premium_bundle_dir = self.tmp.name
        build = '2' * 16
        with open(os.path.join(self.tmp.name, build + '.js'), 'w', encoding='utf-8') as f:
            f.write('installPremiumLevels([], {});')
        path = '/api/v1/premium/levels/' + build
        self.assertEqual(self.call('GET', path, token=a)[0], 200)
        self.assertEqual(self.call('GET', path, token=b)[:2], (403, {'error': 'premium-required'}))
        with open(approved, 'w', encoding='utf-8') as f:
            json.dump([vk['account']['id'], ya['account']['id']], f)
        account.cli_grandfather(self.app, args)
        self.assertEqual(self.premium(b), [])
        args.apply, args.check = False, True
        account.cli_grandfather(self.app, args)
        c = self.app.store.conn()
        self.assertEqual(c.execute('SELECT grants FROM premium_cutoff').fetchone()[0], 1)
        self.assertEqual(c.execute("SELECT COUNT(*) FROM entitlements WHERE source='grandfather'").fetchone()[0], 1)

    def test_promo_errors(self):
        tok = self.login()['access']
        self.assertEqual(self.call('POST', '/promo/redeem', {'code': 'ABC'})[:2], (401, {'error': 'auth'}))
        for bad in ('', 'ab', 'x' * 33, 'ab c!', None, 5):
            self.assertEqual(self.redeem(tok, bad)[:2], (400, {'error': 'promo-format'}), bad)
        self.assertEqual(self.redeem(tok, 'NOPE')[:2], (404, {'error': 'promo-unknown'}))
        self.promo_add('OFFCODE', max=5)
        account.cli_promo(self.app, argparse.Namespace(promo_cmd='off', code='offcode'))
        self.assertEqual(self.redeem(tok, 'offcode')[:2], (404, {'error': 'promo-unknown'}))
        self.promo_add('OLDCODE', max=5)
        self.app.store.conn().execute("UPDATE promo SET expires_at=? WHERE code='OLDCODE'", (int(time.time()) - 5,))
        self.assertEqual(self.redeem(tok, 'OLDCODE')[:2], (410, {'error': 'promo-expired'}))
        self.assertEqual(self.premium(tok), [])

    def test_promo_success_exhaustion_and_replay(self):
        a, b = self.login('vk')['access'], self.login('yandex')['access']
        self.promo_add('VK2026', max=1, tag='vk')
        st, body, _ = self.redeem(a, ' vk2026 ')
        self.assertEqual((st, body['ok'], body['product'], body['tag']), (200, True, 'premium', 'vk'))
        self.assertEqual(body['entitlements'], [{'product': 'premium', 'expires_at': None}])
        self.assertEqual(self.premium(a), [{'product': 'premium', 'expires_at': None}])
        self.assertEqual(self.redeem(b, 'VK2026')[:2], (410, {'error': 'promo-exhausted'}))
        self.assertEqual(self.premium(b), [])
        again = self.redeem(a, 'VK2026')[1]
        self.assertEqual((again['ok'], again['already']), (True, True))
        c = self.app.store.conn()
        self.assertEqual(c.execute("SELECT uses FROM promo WHERE code='VK2026'").fetchone()[0], 1)
        self.assertEqual(c.execute("SELECT ref, source FROM entitlements WHERE product='premium'").fetchone()[:], ('promo:VK2026', 'promo'))

    def test_promo_already_premium_does_not_consume_use(self):
        s = self.login()
        tok, acc = s['access'], s['account']['id']
        account.cli_grant(self.app, argparse.Namespace(account=acc, product='premium', days=0, ref='x'))
        self.promo_add('SPARE1', max=1)
        body = self.redeem(tok, 'SPARE1')[1]
        self.assertEqual((body['ok'], body['already']), (True, True))
        self.assertEqual(self.app.store.conn().execute("SELECT uses FROM promo").fetchone()[0], 0)
        self.assertEqual(self.app.store.conn().execute('SELECT COUNT(*) FROM promo_redemptions').fetchone()[0], 0)

    def test_promo_same_account_cannot_redeem_other_product_twice(self):
        tok = self.login()['access']
        self.promo_add('TRIAL1', max=5, product='course')
        self.assertEqual(self.redeem(tok, 'TRIAL1')[0], 200)
        self.assertEqual(self.redeem(tok, 'TRIAL1')[1]['already'], True)
        self.assertEqual(self.app.store.conn().execute("SELECT uses FROM promo").fetchone()[0], 1)

    def test_promo_rate_limit_counts_wrong_codes(self):
        tok = self.login()['access']
        codes = [self.redeem(tok, 'BAD%d' % i, ip='10.7.7.7')[0] for i in range(11)]
        self.assertEqual(codes[:10], [404] * 10)
        self.assertEqual(codes[10], 429)
        other = self.login('yandex')['access']
        self.assertEqual(self.redeem(other, 'BAD99', ip='10.7.7.6')[0], 404, 'лимит по адресу')

    def test_promo_rate_limit_per_account_across_ips(self):
        tok = self.login()['access']
        codes = [self.redeem(tok, 'BAD%d' % i, ip='10.8.8.%d' % i)[0] for i in range(11)]
        self.assertEqual(codes[:10], [404] * 10)
        self.assertEqual(codes[10], 429)
        other = self.login('yandex')['access']
        self.assertEqual(self.redeem(other, 'BAD1', ip='10.8.9.1')[0], 404)

    def test_promo_cli(self):
        out = io.StringIO()
        real, sys.stdout = sys.stdout, out
        try:
            self.promo_add('VK2026', max=300, until='2026-12-31', tag='vk')
            with self.assertRaises(SystemExit):
                self.promo_add('vk2026', max=1)
            for bad in ('a', 'bad code'):
                with self.assertRaises(SystemExit):
                    self.promo_add(bad)
            with self.assertRaises(SystemExit):
                self.promo_add('DATE1', until='31.12.2026')
            with self.assertRaises(SystemExit):
                self.promo_add('ZERO1', max=0)
            account.cli_promo(self.app, argparse.Namespace(promo_cmd='list'))
            listing = out.getvalue()
            account.cli_promo(self.app, argparse.Namespace(promo_cmd='off', code='VK2026'))
            account.cli_promo(self.app, argparse.Namespace(promo_cmd='list'))
            account.cli_stats(self.app, argparse.Namespace())
        finally:
            sys.stdout = real
        text = out.getvalue()
        self.assertIn('VK2026', listing)
        self.assertIn('0/300', listing)
        self.assertIn('2026-12-31', listing)
        self.assertIn('активен', listing)
        self.assertIn('выключен', text)

    def test_promo_cli_through_main(self):
        os.environ.update(ACCT_DB=self.env['ACCT_DB'], JWT_SECRET=self.env['JWT_SECRET'])
        try:
            real, sys.stdout = sys.stdout, io.StringIO()
            try:
                account.main(['promo', 'add', 'TG2026', '--max', '3', '--tag', 'tg'])
                account.main(['promo', 'list'])
                shown = sys.stdout.getvalue()
            finally:
                sys.stdout = real
        finally:
            os.environ.pop('ACCT_DB'), os.environ.pop('JWT_SECRET')
        self.assertIn('TG2026', shown)

    def test_sales_after_duplicate_notification_and_account_deletion(self):
        self.go_live()
        tok = self.login()['access']
        inv = self.create(tok)['inv']
        self.assertEqual(self.create(tok)['inv'], inv)
        rules = Path(self.tmp.name) / 'sales.json'
        rules.write_text(json.dumps({'invoices': {inv: 'player'}, 'periods': []}))

        def report():
            out = io.StringIO()
            with mock.patch.dict(os.environ, self.env, clear=True), redirect_stdout(out):
                os.environ['SALES_RULES_FILE'] = str(rules)
                account.main(['sales', '--from', '2020-01-01', '--to', '2099-12-31'])
            return out.getvalue()

        self.assertIn('Продажи игрокам · 0 на 0,00 ₽', report())
        for _ in range(2):
            self.assertEqual(self.notify(inv, secret='lp2-secret')[0], 200)
            self.assertEqual(len(self.premium(tok)), 1)
            result = report()
            self.assertIn('Продажи игрокам · 1 на 149,00 ₽', result)
            self.assertIn('Права игроков · бессрочные 1', result)
        self.assertEqual(self.call('DELETE', '/me', token=tok)[0], 200)
        result = report()
        self.assertIn('Продажи игрокам · 1 на 149,00 ₽', result)
        self.assertIn('Права игроков · бессрочные 1', result)

    def test_stats_counts_payments_and_promo_by_tag(self):
        tok = self.login()['access']
        self.notify(self.create(tok)['inv'])
        self.create(self.login('yandex')['access'])
        self.promo_add('VK2026', max=3, tag='vk')
        self.redeem(self.login('yandex')['access'], 'VK2026')
        real, sys.stdout = sys.stdout, io.StringIO()
        try:
            account.cli_stats(self.app, argparse.Namespace())
            text = sys.stdout.getvalue()
        finally:
            sys.stdout = real
        self.assertIn('платежи paid (тест): 1', text)
        self.assertIn('платежи pending (тест): 1', text)
        self.assertIn('метка vk: 1', text)
        self.assertIn('права premium (promo)', text)
        self.assertNotIn('покупка premium', text)

    def test_no_pay_secrets_in_log(self):
        self.log.truncate(0)
        self.log.seek(0)
        tok = self.login()['access']
        body = self.create(tok)
        self.notify(body['inv'])
        self.notify(body['inv'], secret='wrong')
        self.go_live()
        self.notify(99, secret='lp2-secret')
        text = self.log.getvalue()
        self.assertIn('robokassa result', text)
        for secret in ('tp1-secret', 'tp2-secret', 'lp1-secret', 'lp2-secret', tok, body['url']):
            self.assertNotIn(secret, text)


class SalesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Path(tmp.name) / 'sales ?#.db'
        self.store = account.Store(str(self.db))
        self.addCleanup(self.store.release)
        self.conn = self.store.conn()
        self.env = {'ACCT_DB': str(self.db)}

    def report(self, start='2026-11-21', end='2026-12-20', rybbit=None):
        out = io.StringIO()
        args = ['sales', '--from', start, '--to', end]
        if rybbit is not None:
            args.append('--rybbit-stdin')
        with mock.patch.dict(os.environ, self.env, clear=True), redirect_stdout(out), redirect_stderr(io.StringIO()):
            with mock.patch('sys.stdin', io.StringIO(rybbit or '')):
                account.main(args)
        return out.getvalue()

    def test_reads_wal_snapshot_without_app_or_writes(self):
        statements = []
        connect = sqlite3.connect

        def watch(target, **kwargs):
            self.assertTrue(kwargs['uri'])
            self.assertIn('mode=ro', target)
            conn = connect(target, **kwargs)
            conn.set_trace_callback(statements.append)
            return conn

        with mock.patch.object(account, 'App', side_effect=AssertionError), mock.patch.object(sqlite3, 'connect', watch):
            result = self.report()
            self.assertIn('Боевые оплаты всего — 0 на 0,00 ₽', result)
            self.assertIn('21.11.2026', result)
            self.assertIn('20.12.2026', result)
        self.assertEqual(statements.count('BEGIN'), 1)
        self.assertFalse(any(s.lstrip().split()[0].upper() in {'UPDATE', 'INSERT', 'DELETE', 'CREATE', 'ALTER'}
                             for s in statements))

    def test_rejects_bad_period(self):
        for start, end in [('2026-02-29', '2026-03-01'), ('2026-12-01', '2026-11-30'),
                           ('20261101', '2026-12-01'), ('2026-12-01', '9999-12-31')]:
            with self.subTest(start=start, end=end), self.assertRaises(SystemExit) as exc:
                self.report(start, end)
            self.assertEqual(exc.exception.code, 2)

    def test_rejects_absent_empty_or_incompatible_database(self):
        other = self.db.with_name('absent.db')
        self.env['ACCT_DB'] = str(other)
        for state in ('missing', 'empty', 'old'):
            if state == 'empty':
                other.touch()
            if state == 'old':
                self.conn.execute('UPDATE schema_version SET v=2')
                self.env['ACCT_DB'] = str(self.db)
            with self.subTest(state=state), self.assertRaises(SystemExit) as exc:
                self.report()
            self.assertEqual(exc.exception.code, 1)
            if state == 'missing':
                self.assertFalse(other.exists())
        self.assertEqual(self.conn.execute('SELECT v FROM schema_version').fetchone()[0], 2)

    def invoice(self, inv, created=1796072400, paid=1796072400, *, status='paid', amount=14900,
                user='a' * 32, test=0, product='premium'):
        self.conn.execute('INSERT INTO payments(inv_id, account_id, product, amount, status, test, created_at, paid_at) '
                          'VALUES (?,?,?,?,?,?,?,?)', (inv, user, product, amount, status, test, created, paid))

    def classify(self, invoices, periods=()):
        path = self.db.with_suffix('.json')
        path.write_text(json.dumps({'invoices': invoices, 'periods': periods}), encoding='utf-8')
        self.env['SALES_RULES_FILE'] = str(path)

    def history(self):
        self.invoice(101, 1791752400, 1791752400, test=1)
        self.invoice(102, 1794171600, 1794171600)
        self.invoice(103, 1795208400, None, status='pending', user='deleted:fixture')
        self.invoice(104)
        self.invoice(105, 1796936400, None, status='pending')
        self.classify({102: 'owner', 103: 'technical', 104: 'player', 105: 'player'})

    def test_december_and_all_time(self):
        self.history()
        result = self.report()
        self.assertIn('Продажи игрокам · 1 на 149,00 ₽', result)
        self.assertIn('Игроки · создано 2, ожидают 1', result)
        self.assertIn('Технические · создано 1, ожидают 1', result)
        result = self.report('2026-10-01')
        self.assertIn('Боевые оплаты всего — 2 на 298,00 ₽', result)
        self.assertIn('Продажи игрокам · 1 на 149,00 ₽', result)
        self.assertIn('Владелец · создано 1, ожидают 0, отменено 0, оплат 1 на 149,00 ₽', result)
        self.assertIn('Тесты · создано 1, ожидают 0, отменено 0, оплат 1', result)

    def test_boundaries_stored_amounts_and_two_invoices_per_account(self):
        lo, hi = 1795208400, 1797800400
        self.invoice(1, lo - 60, lo, amount=999)
        self.invoice(2, hi - 1, hi - 1, amount=10101)
        self.invoice(3, hi - 1, hi)
        self.invoice(4, lo - 1, lo - 1)
        self.invoice(5, lo, None, status='canceled')
        self.invoice(6, product='course')
        self.classify({i: 'player' for i in range(1, 7)})
        result = self.report()
        self.assertIn('Продажи игрокам · 2 на 111,00 ₽', result)
        self.assertIn('Игроки · создано 3, ожидают 0, отменено 1', result)
        self.assertIn('Продажи игрокам · 1 на 149,00 ₽', self.report('2026-12-21', '2026-12-21'))

    def test_classification_at_creation_and_explicit_exceptions(self):
        owner = 'a' * 32
        self.env['PAY_OWNER_ACCOUNTS'] = owner
        self.invoice(11, 1795208400)
        self.invoice(12)
        self.invoice(13, user='deleted:fixture')
        self.invoice(14, user='b' * 32)
        self.invoice(15, user='b' * 32, test=1)
        self.invoice(16, 1795208400)
        self.classify({15: 'player', 16: 'player'}, [
            {'from': '2026-11-21', 'to': '2026-11-30', 'accounts': {owner: 'owner'}},
            {'from': '2026-12-01', 'to': '2026-12-20', 'accounts': {'b' * 32: 'technical'}}])
        result = self.report()
        self.assertIn('Боевые оплаты всего — 5 на 745,00 ₽', result)
        self.assertIn('Распознано продаж игрокам · 2 на 298,00 ₽', result)
        for label in ('Технические', 'Владелец', 'Не определено', 'Тесты'):
            self.assertIn(label + ' · создано 1, ожидают 0, отменено 0, оплат 1', result)
        self.assertNotIn(owner, result)
        self.assertNotIn('deleted:', result)

    def test_broken_or_missing_rules_preserve_gross(self):
        self.invoice(123456789)
        period = {'from': '2026-11-01', 'to': '2026-12-31', 'accounts': {}}
        for rules in [None, 'bad', '{"invoices":{"1":"owner","1":"player"},"periods":[]}',
                      '{"invoices":{"1":"typo"},"periods":[]}', '{"invoices":{},"periods":[]}',
                      json.dumps({'invoices': {}, 'periods': [period, period]})]:
            if rules:
                self.classify({})
                Path(self.env['SALES_RULES_FILE']).write_text(rules)
            with self.subTest(rules=rules), self.assertLogs(account.log, 'WARNING') as logs:
                result = self.report()
            self.assertIn('Боевые оплаты всего — 1 на 149,00 ₽', result)
            self.assertIn('Итог по игрокам неполный', result)
            self.assertNotIn('Продажи игрокам · 0', result)
            self.assertNotIn('123456789', result + str(logs.output))

    def test_corrupt_rows_are_not_estimated(self):
        self.invoice(1, paid=None)
        self.invoice(2, amount='broken')
        self.invoice(3, amount=0)
        self.invoice(4, status='mystery')
        self.invoice(5, test=2)
        self.invoice(6)
        self.classify({6: 'player'})
        with self.assertLogs(account.log, 'WARNING'):
            result = self.report()
        self.assertIn('Боевые оплаты всего — 1 на 149,00 ₽', result)
        self.assertIn('Ошибки данных · 5', result)
        self.assertIn('Итог по игрокам неполный', result)

    def grant(self, inv, user='a' * 32, source='robokassa', product='premium', revoked=None, expires=None):
        self.conn.execute('INSERT INTO entitlements VALUES (?, ?, ?, ?, ?, ?, ?)',
                          (user, product, source, f'inv:{inv}', 1796072400, expires, revoked))

    def test_grants_are_diagnostic_only(self):
        for i in range(1, 8):
            self.invoice(i)
        self.classify({i: 'player' for i in range(1, 8)})
        self.grant(1)
        self.grant(2, revoked=1796073000)
        self.grant(3, expires=1)
        self.grant(4, user='b' * 32)
        self.grant(5)
        self.grant(5, user='b' * 32)
        self.grant(6, product='course')
        self.grant(7, source='promo')
        self.grant(8, source='manual')
        self.grant(9, source='grandfather')
        with self.assertLogs(account.log, 'WARNING') as logs:
            result = self.report()
        self.assertIn('Продажи игрокам · 7 на 1043,00 ₽', result)
        for part in ('бессрочные 1', 'отозваны 1', 'истекли 1', 'другой получатель 1',
                     'дубли 1', 'нет выдачи 2'):
            self.assertIn(part, result)
        self.assertNotIn('a' * 32, str(logs.output))
        self.assertEqual(self.conn.execute('SELECT COUNT(*) FROM entitlements').fetchone()[0], 10)

    def test_rights_do_not_create_payments(self):
        self.grant(1, source='promo')
        self.grant(2, source='manual')
        self.grant(3)
        self.invoice(3, status='pending', paid=None)
        self.classify({3: 'player'})
        self.assertIn('Продажи игрокам · 0 на 0,00 ₽', self.report())

    def rybbit(self, **changes):
        return json.dumps({'site': 3, 'date_from': '2026-11-21', 'date_to': '2026-12-20',
                           'paywall_view': 60, 'paywall_users': 18, 'purchase_start': 3, 'start_users': 2,
                           'purchase_restore': 2, 'purchase_ok': 0, **changes})

    def test_return_events_are_independent_of_sales(self):
        self.history()
        self.grant(104)
        self.assertIn('Сверка Rybbit не выполнялась', self.report())
        for signals in (0, 1, 2):
            with self.subTest(signals=signals):
                result = self.report(rybbit=self.rybbit(purchase_ok=signals))
                self.assertIn('Продажи игрокам · 1 на 149,00 ₽', result)
                self.assertIn('Права игроков · бессрочные 1', result)
                self.assertIn('Показы цены · 60 у 18 ID', result)
                self.assertIn('Начали покупку · 3 у 2 ID', result)
                self.assertIn('Попытки восстановления · 2', result)
                self.assertIn(f'purchase_ok · {signals}', result)
                self.assertEqual('Расхождение' in result, signals != 1)
        self.conn.execute("UPDATE payments SET status='pending', paid_at=NULL WHERE inv_id=104")
        result = self.report(rybbit=self.rybbit(purchase_ok=1))
        self.assertIn('Продажи игрокам · 0 на 0,00 ₽', result)
        self.assertIn('Расхождение', result)

    def test_unavailable_analytics_does_not_replace_server_data(self):
        self.history()
        self.grant(104)
        for payload in ['', 'offline', '[]', '{}', self.rybbit(site=2), self.rybbit(site=3.0),
                        self.rybbit(date_from='2026-11-20'), self.rybbit(date_to='2026-12-21'),
                        self.rybbit(purchase_start='3'), self.rybbit(purchase_ok=False),
                        self.rybbit(purchase_restore=-1), self.rybbit(start_users=4),
                        self.rybbit(paywall_users=61), self.rybbit(secret='do-not-log'),
                        '{"site":3,' + self.rybbit()[1:], self.rybbit() + ' ' * 9000]:
            with self.subTest(payload=payload), self.assertLogs(account.log, 'WARNING') as logs:
                result = self.report(rybbit=payload)
                self.assertIn('Продажи игрокам · 1 на 149,00 ₽', result)
                self.assertIn('Сверка Rybbit недоступна', result)
                self.assertNotIn('purchase_ok · 0', result)
                self.assertNotIn('do-not-log', result + str(logs.output))

    def test_paid_date_survives_invalid_creation_date(self):
        self.invoice(1, created='bad')
        self.invoice(2, created=0)
        self.classify({1: 'player'}, [{'from': '2026-01-01', 'to': '2026-12-31', 'accounts': {}}])
        result = self.report()
        self.assertIn('Боевые оплаты всего — 2 на 298,00 ₽', result)
        self.assertIn('Распознано продаж игрокам · 1 на 149,00 ₽', result)
        self.assertIn('Не определено · создано 0, ожидают 0, отменено 0, оплат 1', result)
        self.assertIn('дата создания (2)', result)

    def test_damaged_grant_does_not_hide_payment(self):
        self.invoice(1)
        self.grant(1, expires='bad')
        self.classify({1: 'player'})
        result = self.report()
        self.assertIn('Продажи игрокам · 1 на 149,00 ₽', result)
        self.assertIn('Права игроков · повреждены 1', result)

    def test_test_data_errors_do_not_block_comparison(self):
        self.invoice(1, created=1791752400, paid=None, test=1)
        self.invoice(2)
        self.classify({2: 'player'})
        result = self.report(rybbit=self.rybbit())
        self.assertIn('Ошибки тестовых данных · 1', result)
        self.assertIn('Продажи игрокам · 1 на 149,00 ₽', result)
        self.assertIn('Расхождение · сигналов 0, продаж игрокам 1', result)

    def test_unclassified_sale_is_not_zero_player_revenue(self):
        self.invoice(1)
        result = self.report(rybbit=self.rybbit())
        self.assertIn('Сравнение невозможно', result)
        self.assertNotIn('Игроки · создано 0, ожидают 0, отменено 0, оплат 0', result)

    def test_sales_does_not_parse_service_secrets_or_price(self):
        self.env['PREMIUM_PRICE_KOPECKS'] = 'bad'
        self.invoice(1)
        self.classify({1: 'player'})
        self.assertIn('Продажи игрокам · 1 на 149,00 ₽', self.report())


if __name__ == '__main__':
    unittest.main()
