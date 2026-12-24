#!/usr/bin/env node
/* Гейт аккаунта, аналитики и пейволла. Игра отдаётся с https://pozerkalam.space/play/ через
   page.route — с теми же вставками, что делает deploy-pozerkalam.sh (тег /rb/script.js,
   window.AUTH_PROVIDERS), а Rybbit и API аккаунта замоканы: проверяется поведение страницы,
   не сервер (его гоняет server/test_account.py).
   Запуск (playwright-core во временной папке, см. cockpit-shots.mjs):
     PW_DIR=/tmp/pw node tools/account-check.mjs
   Вывод: строка на проверку (ok/ПРОВАЛ) и итоговый JSON; код 1, если хоть одна провалена.
   Предложение курса выключено в игре (OFFER.on=false), его проверки включают его window.OFFER_FORCE.
   FAULT=offer глушит его и с флагом — краснеют @acct-offer-once/-free/-skip и @an-offer-events;
   FAULT=offeroff показывает его без флага — @acct-offer-off; FAULT=offersite — на любой площадке —
   @acct-offer-site-only; FAULT=offerbuyer — и купившему — @acct-offer-not-buyer. FAULT=avatar — фото не рисуется —
   @acct-avatar-shown; FAULT=avfail — битое фото не убирается — @acct-avatar-fallback; FAULT=policy — строки об
   обновлении политики нет — @acct-policy-note; FAULT=consent — нет согласия в форме отзывов — @acct-feedback-consent; FAULT=premiumsite — замок вне сайта —
   @acct-premium-site-only; FAULT=premiumlogin — гость с покупкой — @acct-premium-login-first; FAULT=promo — промокод не
   применяется — @acct-promo-redeem. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PW_DIR || '/tmp/pw';
const ORIGIN = 'https://pozerkalam.space';
const PAGE = ORIGIN + '/play/';

let chromium;
try { ({ chromium } = createRequire(path.join(PW_DIR, 'package.json'))('playwright-core')); }
catch { console.error(`playwright-core не найден в ${PW_DIR}`); process.exit(2); }

function findChrome() {
  if (process.env.PW_CHROME) return process.env.PW_CHROME;
  const cache = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
  for (const d of fs.readdirSync(cache).filter(x => x.startsWith('chromium_headless_shell-')).sort().reverse())
    for (const sub of fs.readdirSync(path.join(cache, d))) {
      const bin = path.join(cache, d, sub, 'chrome-headless-shell');
      if (fs.existsSync(bin)) return bin;
    }
  console.error('Chromium не найден'); process.exit(2);
}

const FAULT = process.env.FAULT || '';
const SRC0 = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
/* поломки предложения курса: каждая обязана покрасить свою проверку, иначе та зелёная по построению */
const FAULTS = {
  offer: ["  if(!OFFER.on && !window.OFFER_FORCE) return 'выключено';\n", "  return 'выключено';\n"],
  offeroff: ["  if(!OFFER.on && !window.OFFER_FORCE) return 'выключено';\n", ''],
  offersite: ["  if(pl!=='web' && pl!=='pwa') return 'площадка '+pl;\n  if(anFramed()) return 'во фрейме';\n", ''],
  offerbuyer: ["  if(entitled(PAYWALL.product)) return 'курс уже куплен';\n", ''],
  avatar: ["const src = acct && avOk(acct.avatar) && !AV_FAIL.has(acct.avatar) ? acct.avatar : '';", "const src = '';"],
  avfail: ["AV_FAIL.add(t.getAttribute('src')); t.remove();", ''],
  policy: ["return !!acct && localStorage.getItem('pz_policy')!==POLICY_REV;", 'return false;'],
};
const SRC = FAULTS[FAULT] ? SRC0.replace(FAULTS[FAULT][0], FAULTS[FAULT][1]) : SRC0;
if (FAULTS[FAULT] && SRC === SRC0) { console.error(`FAULT=${FAULT}: заменяемая строка не найдена в index.html`); process.exit(2); }

/* те же вставки, что делает деплой; rybbit — тег как в деплое, auth — список провайдеров */
function pageHtml({ rybbit = true, auth = null, premium = false, protectedBuild = null } = {}) {
  let head = '<script>window.BUILD="test"</script>';
  if (protectedBuild) head += '<script>window.PREMIUM_WEB=true</script>';
  if (premium) head += '<script>window.PREMIUM_FORCE=true</script>';
  if (auth) head += '<script>window.AUTH_PROVIDERS=' + JSON.stringify(auth) + '</script>';
  if (rybbit) head += '<script defer src="/rb/script.js" data-site-id="9"></script>';
  return (protectedBuild?.html || SRC).replace('</head>', head + '</head>');
}

/* мок трекера: тот же интерфейс, что у настоящего window.rybbit; вызовы — в window.__rb */
const RYBBIT_MOCK = `window.__rb=window.__rb||[];
window.rybbit={event:function(n,p){window.__rb.push(['event',n,p||{}])},
  identify:function(id){window.__rb.push(['identify',id])},
  clearIdentity:function(){window.__rb.push(['clear'])}};`;

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log((ok ? '  ok   ' : 'ПРОВАЛ ') + name + (detail ? ' — ' + detail : '')); };

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });

/* одна страница = один сценарий: свои вставки, свой мок API, своя задержка скрипта трекера */
async function openGame({ rybbit = true, auth = null, rbDelay = 0, api = null, storage = {}, files = {}, premium = false, protectedBuild = null,
  viewport = { width: 1280, height: 720 }, touch = false, search = '', init = null } = {}) {
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [], apiCalls = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await ctx.route('**/*', async route => {
    const url = route.request().url();
    if (url.split('#')[0].split('?')[0] === PAGE) {
      const body = pageHtml({ rybbit, auth, premium, protectedBuild });
      const headers = {};
      if (protectedBuild) {
        const scripts = [...body.matchAll(/<script(?![^>]*\bsrc=)[^>]*>(.*?)<\/script>/gs)].map(m => m[1]);
        scripts.push(protectedBuild.script);
        const hashes = scripts.map(code => "'sha256-" + createHash('sha256').update(code).digest('base64') + "'");
        headers['Content-Security-Policy'] = "script-src 'self' " + hashes.join(' ');
      }
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body, headers });
    }
    if (url === ORIGIN + '/rb/script.js') {
      if (rbDelay) await new Promise(r => setTimeout(r, rbDelay));
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: RYBBIT_MOCK });
    }
    if (url.startsWith(ORIGIN + '/api/v1/')) {
      const req = route.request();
      let body = null; try { body = JSON.parse(req.postData() || 'null'); } catch { body = req.postData(); }
      const call = { method: req.method(), path: url.slice((ORIGIN + '/api/v1').length), body, auth: req.headers()['authorization'] || '' };
      apiCalls.push(call);
      const res = api ? await api(call) : { status: 404, json: { error: 'not-mocked' } };
      if (res.offline) return route.abort('internetdisconnected');
      return route.fulfill({ status: res.status || 200, contentType: 'application/json', body: JSON.stringify(res.json || {}) });
    }
    if (files[url]) return route.fulfill(files[url]);
    /* на проде /sw.js есть; на 404 Chrome пишет в консоль «bad HTTP response code… fetching the script», и каждая
       проверка «консоль чиста» краснела от окружения, а не от игры (#294). Пустой SW без fetch ничего не перехватывает */
    if (url === ORIGIN + '/sw.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    /* всё остальное — SW, иконки, внешние адреса — в тесте не нужно */
    return route.fulfill({ status: 404, body: '' });
  });
  await page.addInitScript((st) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    for (const k of ['trainer_seen', 'trainer_hint', 'trainer_drive']) localStorage.setItem(k, '1');
    localStorage.setItem('trainer_runs', '9'); localStorage.setItem('trainer_touch', '0');
    for (const k in st) localStorage.setItem(k, st[k]);
  }, storage);
  if (init) await page.addInitScript(init);
  await page.goto(PAGE + search);
  await page.waitForTimeout(300);
  return { ctx, page, errors, apiCalls };
}
const rbEvents = (page, name) => page.evaluate(n => (window.__rb || []).filter(e => e[0] === 'event' && (!n || e[1] === n)).map(e => e[2]), name);

{
  const { ctx, page } = await openGame({ viewport: { width: 390, height: 844 }, touch: true, rbDelay: 1500,
    init: () => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: value => new Promise(resolve => { window.__copied = value; window.__finishCopy = resolve; })
    } }) });
  await page.waitForTimeout(1300);
  const helpExists = await page.locator('#rotCopy').count() === 1;
  check('ссылка копируется с подтверждением после ответа буфера (@app-portrait-copy-link)', helpExists, 'кнопка копирования');
  if (helpExists) {
    await page.evaluate(() => { resize(); resize(); resize(); });
    const first = await page.evaluate(() => window.__rb.filter(e => e[0] === 'event').map(e => e[1]));
    await page.getByRole('button', { name: 'Скопировать ссылку', exact: true }).click();
    const pending = await page.locator('#rotStatus').innerText();
    await page.evaluate(() => window.__finishCopy());
    await page.waitForFunction(() => document.getElementById('rotStatus').textContent.includes('Ссылка скопирована'));
    const copy = await page.evaluate(() => ({ text: window.__copied, status: document.getElementById('rotStatus').textContent }));
    check('ссылка копируется с подтверждением после ответа буфера (@app-portrait-copy-link)',
      copy.text === PAGE + '?browser_handoff=rotate' && !pending.includes('Ссылка скопирована') && copy.status.includes('браузер'), JSON.stringify(copy));

    await page.evaluate(() => history.replaceState(null, '', '?utm_source=threads&utm_medium=social&utm_campaign=first&utm_content=post&utm_term=parking&code=secret&state=private&access_token=token&SignatureValue=signature&InvId=123#auth=secret'));
    const safe = await page.evaluate(() => rotateUrl());
    check('публичная ссылка сохраняет только метки кампании (@app-portrait-link-safe)',
      safe === PAGE + '?utm_source=threads&utm_medium=social&utm_campaign=first&utm_content=post&utm_term=parking&browser_handoff=rotate', safe);

    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForFunction(() => !document.body.classList.contains('portrait'));
    await page.evaluate(() => { resize(); resize(); });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.body.classList.contains('portrait'));
    const views = await rbEvents(page, 'rotate_view'), exits = await rbEvents(page, 'rotate_exit');
    await page.evaluate(() => setTouch(false));
    const touchExits = await rbEvents(page, 'rotate_exit');
    check('показ и выход экрана поворота идут после запуска без дублей resize (@an-portrait-view-exit)',
      first[0] === 'app_open' && first.filter(n => n === 'rotate_view').length === 1
      && views.length === 2 && exits.length === 1 && exits[0].reason === 'landscape' && exits[0].seconds >= 0
      && touchExits.length === 2 && touchExits[1].reason === 'touch_off', JSON.stringify({ first, views, exits: touchExits }));
    const copies = await rbEvents(page, 'rotate_copy');
    check('копирование сообщает результат, но не открытие внешнего браузера (@an-portrait-copy-event)',
      copies.length === 1 && copies[0].result === 'success' && !('url' in copies[0]) && (await rbEvents(page, 'browser_open')).length === 0,
      JSON.stringify(copies));
  }
  await ctx.close();
}

for (const mode of ['denied', 'missing', 'throws']) {
  const { ctx, page, errors } = await openGame({ viewport: { width: 390, height: 844 }, touch: true });
  const exists = await page.locator('#rotCopy').count() === 1;
  if (exists) {
    await page.evaluate(mode => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: mode === 'missing' ? undefined : {
      writeText: () => { if (mode === 'throws') throw new Error('clipboard unavailable'); return Promise.reject(new DOMException('denied', 'NotAllowedError')); }
    } }), mode);
    await page.locator('#rotCopy').click();
    const state = await page.evaluate(() => {
      const field = document.getElementById('rotLink');
      return { status: document.getElementById('rotStatus').textContent, focused: document.activeElement === field,
        allSelected: field.selectionStart === 0 && field.selectionEnd === field.value.length,
        callout: getComputedStyle(field).webkitTouchCallout, readonly: field.readOnly };
    });
    check('отказ буфера оставляет ссылку для ручного копирования (@app-portrait-copy-manual)',
      state.focused && state.allSelected && state.readonly && state.status.includes('вручную') && !state.status.includes('Ссылка скопирована')
      && state.callout !== 'none' && errors.length === 0, mode + ': ' + JSON.stringify(state));
    const events = await rbEvents(page, 'rotate_copy');
    check('копирование сообщает результат, но не открытие внешнего браузера (@an-portrait-copy-event)',
      events.length === 1 && events[0].result === 'manual', mode + ': ' + JSON.stringify(events));
  } else check('отказ буфера оставляет ссылку для ручного копирования (@app-portrait-copy-manual)', false, mode + ': нет кнопки');
  await ctx.close();
}

{
  const { ctx, page } = await openGame({ search: '?utm_source=threads&browser_handoff=rotate' });
  await page.evaluate(() => doAct('play'));
  const opens = await rbEvents(page, 'app_open'), starts = await rbEvents(page, 'level_start');
  await page.goto(PAGE + '?browser_handoff=untrusted');
  await page.waitForFunction(() => window.__rb?.some(e => e[1] === 'app_open'));
  const unknown = await rbEvents(page, 'app_open');
  check('переход по скопированной ссылке виден при открытии и старте (@an-browser-handoff)',
    opens[0].browser_handoff === 'rotate' && opens[0].utm_source === 'threads' && starts[0]?.browser_handoff === 'rotate'
    && !('browser_handoff' in unknown[0]), JSON.stringify({ opens, starts, unknown }));
  await ctx.close();
}

{
  const { ctx, page } = await openGame({ rybbit: false, viewport: { width: 390, height: 844 }, touch: true });
  await page.setViewportSize({ width: 844, height: 390 });
  const quiet = await page.evaluate(() => { resize(); return AN_BUF.length === 0 && !window.__rb; });
  check('показ и выход экрана поворота идут после запуска без дублей resize (@an-portrait-view-exit)', quiet, 'без тега трекера');
  await ctx.close();
}

{
  const { ctx, page } = await openGame({ viewport: { width: 390, height: 844 }, touch: true });
  const platforms = await page.evaluate(() => {
    const visible = () => { applyTouchMode(); const el = document.getElementById('rotBrowser'); return !!el && !el.hidden; };
    const out = { web: visible() };
    window.BUILD = 'ya-test'; out.ya = visible(); window.BUILD = 'test';
    history.replaceState(null, '', '?vk_app_id=1'); out.vk = visible();
    history.replaceState(null, '', '?tgWebAppData=test'); out.tg = visible();
    history.replaceState(null, '', '/play/');
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }); out.pwa = visible();
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: false });
    return out;
  });
  await page.evaluate(() => { const frame = document.createElement('iframe'); frame.src = '/play/'; document.body.append(frame); });
  const child = await page.waitForSelector('iframe');
  const frame = await child.contentFrame();
  await frame.waitForFunction(() => typeof applyTouchMode === 'function');
  platforms.frame = await frame.evaluate(() => { applyTouchMode(); const el = document.getElementById('rotBrowser'); return !!el && !el.hidden; });
  check('помощь внешнего браузера доступна только обычному сайту (@app-portrait-help-web-only)',
    platforms.web && ['ya', 'vk', 'tg', 'pwa', 'frame'].every(k => !platforms[k]), JSON.stringify(platforms));
  await ctx.close();
}

{
  const { ctx, page, errors } = await openGame({ rbDelay: 1500 });
  await page.waitForTimeout(1900);
  const opens = await rbEvents(page, 'app_open');
  check('app_open уходит один раз, дожидаясь загрузки трекера, с площадкой и устройством (@an-app-open)',
    opens.length === 1 && opens[0].platform === 'web' && opens[0].mob === 0 && opens[0].runs === 9 && opens[0].build === 'test',
    JSON.stringify(opens));

  const startsBoot = (await rbEvents(page, 'level_start')).length;
  await page.evaluate(() => { doAct('start'); });
  const s1 = await rbEvents(page, 'level_start');
  await page.evaluate(() => { cycleTraffic(); setExamMode(examTrain() ? 'real' : 'train'); setExamMode(examTrain() ? 'real' : 'train'); });
  const s2 = await rbEvents(page, 'level_start');
  await page.evaluate(() => { showLevelPick(); document.querySelector('.lvcard[data-lvl="4"]').click(); });
  const s3 = await rbEvents(page, 'level_start');
  await page.evaluate(() => { pressKey('Digit3'); });
  const s4 = await rbEvents(page, 'level_start');
  check('level_start шлёт игрок, а не загрузка: старт страницы, смена потока и режима экзамена молчат (@an-level-start-once)',
    startsBoot === 0 && s1.length === 1 && s1[0].li === 1 && s1[0].via === 'start' && s2.length === 1
      && s3.length === 2 && s3[1].li === 5 && s3[1].via === 'pick' && s4.length === 3 && s4[2].li === 2 && s4[2].via === 'digit',
    JSON.stringify({ boot: startsBoot, start: s1, after: s2.length, pick: s3[1], digit: s4[2] }));

  await page.evaluate(() => { game.hits = 0; game.t = 31.26; win(); });
  const wins = await rbEvents(page, 'level_win');
  check('победа уходит с номером уровня, временем и чистотой (@an-level-win)',
    wins.length === 1 && wins[0].li === 2 && wins[0].t === 31.3 && wins[0].clean === 1 && wins[0].kind === 'yard' && !('err_cm' in wins[0]),
    JSON.stringify(wins));

  check('консоль чиста', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

{
  const { ctx, page, errors } = await openGame({ rybbit: false });
  await page.evaluate(() => { doAct('start'); showLevelPick(); document.querySelector('.lvcard[data-lvl="3"]').click(); });
  const st = await page.evaluate(() => ({ rb: typeof window.rybbit, buf: AN_BUF.length, rbOn: AN_RB }));
  check('без тега Rybbit события никуда не копятся и не уходят (@an-off-without-tag)',
    st.rb === 'undefined' && st.buf === 0 && st.rbOn === false && errors.length === 0, JSON.stringify(st));
  await ctx.close();
}

/* мок сервиса: контракт server/account.py; состояние сценария — в объекте st */
function mockApi(st) {
  st.n = st.n || 0;
  const tokens = () => { st.n++; return { access: 'h.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.s' + st.n, refresh: 'R' + st.n }; };
  const account = () => ({ id: st.accountId || 'acc123456789', name: 'Егор Т.', avatar: st.avatar || null, providers: ['vk'],
    payment_access: st.paymentAccess || 'closed' });
  return async (c) => {
    if (c.path === '/auth/start') {
      st.nonce = c.body.nonce; st.mode = c.body.mode;
      return { json: { authUrl: 'https://id.vk.ru/authorize?state=x', sid: 'SID_' + 'a'.repeat(30) } };
    }
    if (c.path === '/auth/claim') {
      if (st.nonce && c.body.nonce !== st.nonce) return { status: 403, json: { status: 'forbidden' } };
      if (st.pending > 0) { st.pending--; return { json: { status: 'pending' } }; }
      if (st.fail) return { json: { status: 'failed', reason: st.fail } };
      return { json: Object.assign({ status: 'ok', provider: 'vk', is_new: true, account: account(), entitlements: st.ent || [] }, tokens()) };
    }
    if (c.path === '/auth/refresh') {
      if (st.refreshDead) return { status: 401, json: { error: 'invalid' } };
      return { json: Object.assign({ account: account(), entitlements: st.ent || [] }, tokens()) };
    }
    if (c.path === '/me' && c.method === 'GET') {
      if (st.me401 > 0) { st.me401--; return { status: 401, json: { error: 'auth' } }; }
      return { json: { account: account(), entitlements: st.ent || [] } };
    }
    if (c.path === '/me' && c.method === 'DELETE') return { json: { ok: true } };
    if (c.path === '/auth/logout') return { json: { ok: true } };
    if (c.path === '/pay/create' && c.method === 'POST') {
      st.creates = (st.creates || 0) + 1;
      if (st.createDelay) await new Promise(resolve => setTimeout(resolve, st.createDelay));
      if (st.createError === 'offline') return { offline: true };
      if (st.createError) return { status: st.createError, json: { error: 'unavailable' } };
      if ((st.ent || []).some((e) => e.product === 'premium')) return { status: 409, json: { error: 'owned' } };
      return { json: { url: 'https://auth.robokassa.ru/Merchant/Index.aspx?MerchantLogin=pozerkalam&InvId=777&IsTest=1', inv: 777, test: true } };
    }
    if (c.path === '/premium/levels/test') {
      await st.protectedWait;
      if (!c.auth) return { status: 401, json: { error: 'auth' } };
      if (!(st.ent || []).some(e => e.product === 'premium')) return { status: 403, json: { error: 'premium-required' } };
      return { json: { script: st.protectedScript } };
    }
    if (c.path.startsWith('/pay/status')) return { json: { status: st.paid ? 'paid' : 'pending' } };
    if (c.path === '/promo/redeem' && c.method === 'POST') {
      st.redeems = (st.redeems || []).concat([c.body && c.body.code]);
      const r = (st.promo || {})[c.body && c.body.code];
      if (!r) return { status: 404, json: { error: 'promo-unknown' } };
      if (r.status) return { status: r.status, json: { error: r.error } };
      st.ent = [{ product: 'premium', expires_at: null }];
      return { json: { ok: true, product: 'premium', tag: r.tag || '', entitlements: st.ent } };
    }
    if (c.path === '/progress' && c.method === 'PUT') {
      st.puts = (st.puts || 0) + 1;
      return { json: { data: Object.assign({}, st.server || {}, c.body.data), rev: st.puts } };
    }
    return { status: 404, json: { error: 'not-mocked' } };
  };
}
const LOGGED = { pz_auth: JSON.stringify({ refresh: 'R0', acct: { id: 'acc123456789', name: 'Егор Т.', provider: 'vk', ent: [] } }) };
const realErrors = (errs) => errs.filter(e => !/Failed to load resource/.test(e));
const ovText = (page) => page.evaluate(() => document.getElementById('overlay').textContent);

{
  const { ctx, page, apiCalls } = await openGame({ rybbit: false });
  await page.evaluate(() => doAct('start'));
  await page.waitForTimeout(200);
  /* вход живёт в профиле и в чипе главного меню: без провайдеров нет ни кнопок там, ни «войти» на чипе */
  const st = await page.evaluate(() => {
    const btns = document.querySelectorAll('.acctbtns').length;
    menuGo('profile'); const prof = document.querySelectorAll('#overlay .acctbtns, #overlay [data-act="auth-logout"]').length;
    menuGo('main'); const chip = /войти/.test(document.querySelector('#overlay .mm-chip').textContent);
    return { btns, on: AUTH_ON, menu: prof > 0 || chip }; });
  check('без AUTH_PROVIDERS нет кнопок входа и ни одного запроса к API (@acct-off-by-default)',
    st.btns === 0 && !st.on && !st.menu && apiCalls.length === 0, JSON.stringify({ ...st, api: apiCalls.length }));
  await ctx.close();
}

{
  const { ctx, page, errors } = await openGame({ auth: ['yandex', 'vk', 'google'] });
  const r = await page.evaluate(() => {
    const chip = /войти/.test(document.querySelector('#overlay .mm-chip').textContent);
    menuGo('profile');
    const b = [...document.querySelectorAll('#overlay .acctbtns button')].map(x => x.textContent);
    const a = document.querySelector('#overlay .legal a');
    return { b, href: a && a.getAttribute('href'), chip };
  });
  check('кнопки входа в профиле: VK ID → Яндекс ID, ссылка на политику; на чипе главного меню «войти» (@acct-buttons-order)',
    JSON.stringify(r.b) === JSON.stringify(['Войти через VK ID', 'Войти через Яндекс ID']) && r.href === '/privacy/' && r.chip,
    JSON.stringify(r));
  const brand = await page.evaluate(() => [...document.querySelectorAll('#overlay .acctbtns button')].map(b => {
    const cs = getComputedStyle(b), r = b.getBoundingClientRect();
    return { cls: b.className, bg: cs.backgroundColor, color: cs.color, h: Math.round(r.height), logo: !!b.querySelector('svg path') };
  }));
  check('кнопки входа фирменные, как в spark: VK ID синяя с логотипом, Яндекс ID чёрная с логотипом, высота 48 (@acct-buttons-brand)',
    brand.length === 2 && brand[0].cls === 'oauth oauth-vk' && brand[0].bg === 'rgb(0, 119, 255)' && brand[1].cls === 'oauth oauth-yandex'
      && brand[1].bg === 'rgb(0, 0, 0)' && brand.every(x => x.logo && x.color === 'rgb(255, 255, 255)' && x.h === 48), JSON.stringify(brand));
  check('консоль чиста в профиле со входом', realErrors(errors).length === 0, realErrors(errors).slice(0, 2).join(' | '));
  await ctx.close();
}

{
  /* сервис отвечает не сразу: второе нажатие в это время не должно начинать второй вход */
  const st = {};
  const slow = async (c) => { if (c.path === '/auth/start') await new Promise(r => setTimeout(r, 600)); return mockApi(st)(c); };
  const { ctx, page, apiCalls } = await openGame({ auth: ['vk', 'yandex'], api: slow });
  await page.evaluate(() => { window.__nav = []; });
  await page.route('https://id.vk.ru/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'vk' }));
  const r = await page.evaluate(() => {
    menuGo('profile');
    const vk = document.querySelector('#overlay [data-act="auth:vk"]'), ya = document.querySelector('#overlay [data-act="auth:yandex"]');
    vk.click(); vk.click(); ya.click();
    return { busy: vk.classList.contains('busy'), vkDis: vk.disabled, yaDis: ya.disabled, spinner: getComputedStyle(vk, '::before').content !== 'none' };
  });
  await page.waitForTimeout(1200);
  const starts = apiCalls.filter(c => c.path === '/auth/start');
  check('пока сервис отвечает, кнопки заблокированы, на нажатой — индикатор, вход начат один раз (@acct-start-once)',
    r.busy && r.vkDis && r.yaDis && r.spinner && starts.length === 1 && starts[0].body.provider === 'vk', JSON.stringify({ ...r, starts: starts.length }));
  await ctx.close();
}

{
  const st = {};
  const guest = JSON.stringify({ '1 · Гостевой': { n: 2, clean: 1, best: 40, bestHits: 0 }, __novice_returns_v1:{l10:1} });
  const nonce = 'N'.repeat(43);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const apiCalls = [];
  await ctx.route('**/*', async route => {
    const url = route.request().url();
    if (url.split('#')[0] === PAGE) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pageHtml({ auth: ['vk', 'yandex'] }) });
    if (url === ORIGIN + '/rb/script.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: RYBBIT_MOCK });
    if (url.startsWith(ORIGIN + '/api/v1/')) {
      const req = route.request(); const call = { method: req.method(), path: url.slice((ORIGIN + '/api/v1').length), body: JSON.parse(req.postData() || 'null') };
      apiCalls.push(call); const res = await mockApi(st)(call);
      return route.fulfill({ status: res.status || 200, contentType: 'application/json', body: JSON.stringify(res.json || {}) });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  await page.addInitScript(([g, n]) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    for (const k of ['trainer_seen', 'trainer_hint', 'trainer_drive']) localStorage.setItem(k, '1');
    localStorage.setItem('trainer_runs', '9'); localStorage.setItem('trainer_touch', '0');
    localStorage.setItem('trainer_progress', g);
    sessionStorage.setItem('pz_nonce', n); sessionStorage.setItem('pz_ret', JSON.stringify({ li: 4 }));
  }, [guest, nonce]);
  st.nonce = nonce;
  await page.goto(PAGE + '#auth=SID_' + 'a'.repeat(30));
  await page.waitForTimeout(1200);
  const r = await page.evaluate(() => ({ hash: location.hash, acct: acct && acct.name, li: game.li, ov: document.getElementById('overlay').textContent,
    stored: !!localStorage.getItem('pz_auth'), prog: JSON.parse(localStorage.getItem('trainer_progress') || '{}'),
    rb: (window.__rb || []).filter(e => e[0] === 'identify').map(e => e[1]),
    leak: Object.keys(localStorage).filter(k => k.indexOf('trainer_') === 0 && /R\d/.test(localStorage.getItem(k) || '') && (localStorage.getItem(k) || '').includes('"refresh"')) }));
  const claim = apiCalls.find(c => c.path === '/auth/claim'), put = apiCalls.find(c => c.path === '/progress');
  check('возврат с редиректа: claim с nonce, hash убран, аккаунт на экране, уровень восстановлен (@acct-redirect-return)',
    claim && claim.body.nonce === nonce && r.hash === '' && r.acct === 'Егор Т.' && r.li === 4 && /Егор Т\./.test(r.ov) && r.stored,
    JSON.stringify({ claim: !!claim, hash: r.hash, acct: r.acct, li: r.li }));
  check('гостевой прогресс уходит первым PUT после входа (@acct-guest-merge)',
    put && put.body.data['1 · Гостевой'] && put.body.data['1 · Гостевой'].clean === 1 && r.prog['1 · Гостевой'] &&
      put.body.data.__novice_returns_v1?.l10===1 && r.prog.__novice_returns_v1?.l10===1, JSON.stringify(put && put.body));
  check('после входа identify в аналитике, токен не лежит в ключах trainer_* (@acct-identify, @acct-no-trainer-keys)',
    r.rb.length === 1 && r.rb[0] === 'acc123456789' && r.leak.length === 0, JSON.stringify({ identify: r.rb, leak: r.leak }));
  await ctx.close();
}

{
  /* iframe площадки: редирект невозможен — вход во вкладке и опрос сервера */
  const st = { pending: 2 };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  const apiCalls = [];
  await ctx.route('**/*', async route => {
    const url = route.request().url();
    if (url === 'https://vk.test/app') return route.fulfill({ status: 200, contentType: 'text/html', body: '<iframe src="' + PAGE + '?vk_app_id=1" style="width:1200px;height:700px;border:0"></iframe>' });
    if (url.split('#')[0].split('?')[0] === PAGE) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pageHtml({ auth: ['vk', 'yandex'] }) });
    if (url === ORIGIN + '/rb/script.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: RYBBIT_MOCK });
    if (url.startsWith(ORIGIN + '/api/v1/')) {
      const req = route.request(); const call = { method: req.method(), path: url.slice((ORIGIN + '/api/v1').length), body: JSON.parse(req.postData() || 'null') };
      apiCalls.push(call); const res = await mockApi(st)(call);
      return route.fulfill({ status: res.status || 200, contentType: 'application/json', body: JSON.stringify(res.json || {}) });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  const page = await ctx.newPage();
  await page.goto('https://vk.test/app');
  await page.waitForTimeout(500);
  const frame = page.frames().find(f => f.url().startsWith(PAGE));
  await frame.evaluate(() => { for (const k of ['trainer_seen', 'trainer_hint', 'trainer_drive']) localStorage.setItem(k, '1'); });
  const popupP = ctx.waitForEvent('page', { timeout: 3000 }).catch(() => null);
  await frame.evaluate(() => menuGo('profile'));
  await frame.click('#overlay [data-act="auth:vk"]');
  const popup = await popupP;
  await frame.waitForTimeout(300);
  const waiting = await frame.evaluate(() => document.getElementById('overlay').textContent);
  await frame.waitForTimeout(4800);
  const r = await frame.evaluate(() => ({ acct: acct && acct.name, wait: !!authWait, ov: document.getElementById('overlay').textContent }));
  const claims = apiCalls.filter(c => c.path === '/auth/claim').length;
  check('в iframe вход идёт во вкладке: режим poll, опрос до ok, вкладка закрыта (@acct-poll-flow)',
    st.mode === 'poll' && !!popup && /Подтверди вход в новой вкладке/.test(waiting) && claims === 3 && r.acct === 'Егор Т.' && !r.wait && /Егор Т\./.test(r.ov) && popup.isClosed(),
    JSON.stringify({ mode: st.mode, popup: !!popup, claims, acct: r.acct, closed: popup && popup.isClosed() }));
  await ctx.close();
}

{
  const st = { me401: 1 };
  const { ctx, page, apiCalls } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: LOGGED });
  await page.waitForTimeout(800);
  const seq = apiCalls.filter(c => c.path === '/auth/refresh' || c.path === '/me').map(c => c.path + (c.auth ? '(' + c.auth.slice(-3) + ')' : ''));
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('pz_auth')).refresh);
  check('access нет — refresh; 401 на запросе — ещё refresh и повтор (@acct-refresh-on-401)',
    seq.join(',') === '/auth/refresh,/me(.s1),/auth/refresh,/me(.s2)' && stored === 'R2', seq.join(',') + ' · refresh=' + stored);
  await ctx.close();
}

/* фото профиля — ссылка на CDN провайдера: стоит кружком в чипе главного меню и в профиле, поверх буквы; не
   загрузилось — картинки нет, видна буква, и на перерисовке меню битая ссылка не возвращается */
const AV_OK = 'https://sun9-21.userapi.com/s/v1/ig2/test.jpg?size=200x200', AV_BAD = 'https://sun9-21.userapi.com/s/v1/ig2/gone.jpg';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4YWODFTEMLQkAZZlQAVIPr1MAAAAASUVORK5CYII=', 'base64');
async function avatarState(page) {
  return page.evaluate(() => {
    const one = (sel) => { const av = document.querySelector(sel); if (!av) return null; const img = av.querySelector('img'), a = av.getBoundingClientRect();
      const r = img && img.getBoundingClientRect();
      return { img: img ? img.getAttribute('src') : null, loaded: !!(img && img.complete && img.naturalWidth > 0), ref: img && img.getAttribute('referrerpolicy'),
        covers: !!(img && Math.abs(r.width - a.width) < 1 && Math.abs(r.left - a.left) < 1), letter: av.textContent.trim() }; };
    menuGo('main'); const chip = one('#overlay .mm-chip .av');
    menuGo('profile'); const prof = one('#overlay .pwho .av');
    return { chip, prof, stored: (JSON.parse(localStorage.getItem('pz_auth') || '{}').acct || {}).avatar || null };
  });
}
{
  const st = { avatar: AV_OK };
  const { ctx, page, errors } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: LOGGED,
    files: { [AV_OK]: { status: 200, contentType: 'image/png', body: PNG } } });
  await page.waitForTimeout(900);
  const r = await avatarState(page);
  const good = (x) => x && x.img === AV_OK && x.loaded && x.ref === 'no-referrer' && x.covers;
  check('фото профиля после входа — в чипе главного меню и в профиле, поверх буквы, без referrer (@acct-avatar-shown)',
    good(r.chip) && good(r.prof) && r.stored === AV_OK, JSON.stringify(r));
  check('консоль чиста с фото профиля', realErrors(errors).length === 0, realErrors(errors).slice(0, 2).join(' | '));
  await ctx.close();
}
/* политика обещает сказать в тренажёре о новом составе данных: вошедший видит строку со ссылкой на политику в главном
   меню и в профиле; после открытия профиля строка уходит; гостю её нет — его данные не менялись */
{
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi({ avatar: AV_OK }), storage: LOGGED });
  await page.waitForTimeout(700);
  const r = await page.evaluate(() => {
    const note = () => { const p = document.querySelector('#overlay .policynote'); return p ? { t: p.textContent, href: (p.querySelector('a') || {}).getAttribute && p.querySelector('a').getAttribute('href') } : null; };
    menuGo('main'); const main1 = note();
    menuGo('profile'); const prof = note();
    acctRerender(); const prof2 = note();
    menuGo('main'); const main2 = note();
    return { main1, prof, prof2, main2, key: localStorage.getItem('pz_policy') };
  });
  await ctx.close();
  /* гость строки не видит; только что вошедший тоже — вход по ссылке под кнопками и есть согласие с редакцией */
  const g = await openGame({ auth: ['vk', 'yandex'], api: mockApi({}) });
  const guest = await g.page.evaluate(() => {
    menuGo('main'); const a = !!document.querySelector('#overlay .policynote'); menuGo('profile'); const before = a || !!document.querySelector('#overlay .policynote');
    authClaimed('vk', { status: 200, json: { status: 'ok', provider: 'vk', account: { id: 'acc1', name: 'Егор Т.', providers: ['vk'] }, access: 'h.e30.s', refresh: 'R9' } });
    menuGo('main'); return { before, after: !!document.querySelector('#overlay .policynote'), logged: !!acct };
  });
  await g.ctx.close();
  check('обновление политики: вошедший видит строку со ссылкой в меню и профиле, перерисовка профиля её не стирает, уход из профиля гасит; гостю и только что вошедшему её нет (@acct-policy-note)',
    r.main1 && /VK ID/.test(r.main1.t) && r.main1.href === '/privacy/' && r.prof && r.prof2 && !r.main2 && r.key === '2026-10-07'
      && !guest.before && guest.logged && !guest.after, JSON.stringify({ ...r, guest }));
}
{
  const st = { avatar: AV_BAD };
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: LOGGED });
  await page.waitForTimeout(900);
  const a = await avatarState(page);
  await page.waitForTimeout(300);
  const b = await avatarState(page);
  const letter = (x) => x && x.img === null && x.letter === 'Е';
  check('фото не загрузилось — в кружке буква, и перерисовка меню битую ссылку не возвращает (@acct-avatar-fallback)',
    letter(a.chip) && letter(a.prof) && letter(b.chip) && letter(b.prof), JSON.stringify({ a, b }));
  await ctx.close();
}

{
  const st = { refreshDead: true };
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: LOGGED });
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => { menuGo('profile'); return { acct: !!acct, stored: !!localStorage.getItem('pz_auth'), btns: document.querySelectorAll('#overlay .acctbtns button').length, note: (document.querySelector('#overlay .acctnote') || {}).textContent }; });
  check('отвергнутый refresh — выход с объяснением, кнопки входа вернулись (@acct-session-expired)',
    !r.acct && !r.stored && r.btns === 2 && /Сессия истекла/.test(r.note || ''), JSON.stringify(r));
  await ctx.close();
}

{
  const st = {};
  const prog = JSON.stringify({ '2 · Местный': { n: 1, clean: 1, best: 20, bestHits: 0 } });
  const { ctx, page, apiCalls } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: Object.assign({ trainer_progress: prog }, LOGGED) });
  await page.waitForTimeout(800);
  const putsBoot = apiCalls.filter(c => c.path === '/progress').length;
  st.server = { '9 · С другого устройства': { n: 3, clean: 2, best: 50, bestHits: 0 } };
  await page.evaluate(() => { doAct('start'); game.hits = 0; game.t = 12; win(); });
  await page.waitForTimeout(3000);
  const putsMid = apiCalls.filter(c => c.path === '/progress').length;
  await page.waitForTimeout(2600);
  const puts = apiCalls.filter(c => c.path === '/progress');
  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('trainer_progress')));
  check('победа: один отложенный PUT через 5 с, итог сервера лёг в localStorage (@acct-sync-after-win)',
    putsBoot === 1 && putsMid === 1 && puts.length === 2 && !!local['9 · С другого устройства'] && !!local['2 · Местный'] && Object.keys(local).length === 3,
    JSON.stringify({ boot: putsBoot, mid: putsMid, total: puts.length, keys: Object.keys(local) }));

  await page.evaluate(() => { hideOv(); menuGo('profile'); });
  await page.evaluate(() => document.querySelector('#overlay [data-act="auth-logout"]').click());
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => ({ acct: !!acct, stored: !!localStorage.getItem('pz_auth'), prog: Object.keys(JSON.parse(localStorage.getItem('trainer_progress'))).length,
    clear: (window.__rb || []).some(e => e[0] === 'clear'), note: (document.querySelector('#overlay .acctnote') || {}).textContent }));
  const lo = apiCalls.find(c => c.path === '/auth/logout');
  check('выход: токены стёрты, прогресс на устройстве остался, сессия отозвана на сервере (@acct-logout-keeps-progress)',
    !r.acct && !r.stored && r.prog >= 3 && r.clear && lo && /^R\d+$/.test(lo.body.refresh) && /Выход выполнен/.test(r.note || ''), JSON.stringify({ ...r, logout: lo && lo.body }));
  await ctx.close();
}

{
  const st = {};
  const { ctx, page, apiCalls } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: LOGGED });
  await page.waitForTimeout(600);
  await page.evaluate(() => { menuGo('profile'); document.querySelector('#overlay [data-act="auth-delete"]').click(); });
  const ask = await ovText(page);
  await page.evaluate(() => document.querySelector('#overlay [data-act="auth-delete-yes"]').click());
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => ({ acct: !!acct, stored: !!localStorage.getItem('pz_auth'), note: (document.querySelector('#overlay .acctnote') || {}).textContent }));
  check('удаление аккаунта: подтверждение, DELETE /me, на экране итог (@acct-delete)',
    /Удалить аккаунт\?/.test(ask) && apiCalls.some(c => c.path === '/me' && c.method === 'DELETE') && !r.acct && !r.stored && /Аккаунт удалён/.test(r.note || ''), JSON.stringify(r));
  await ctx.close();
}

{
  const st = { fail: 'denied' };
  const nonce = 'M'.repeat(43);
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: {} });
  await page.evaluate((n) => { sessionStorage.setItem('pz_nonce', n); }, nonce);
  st.nonce = nonce;
  await page.goto(PAGE + '?r=1#auth=SID_' + 'b'.repeat(30));
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => ({ acct: !!acct, note: (document.querySelector('#overlay .acctnote') || {}).textContent }));
  check('отказ провайдера: «Вход отменён.», аккаунта нет (@acct-fail-denied)', !r.acct && r.note === 'Вход отменён.', JSON.stringify(r));
  await ctx.close();
}

{
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi({}) });
  const first = await page.evaluate(() => { doAct('start'); game.hits = 0; game.t = 9; win(); return document.querySelectorAll('#overlay .acctbtns').length; });
  const second = await page.evaluate(() => { doAct('again'); game.hits = 0; game.t = 9; win(); return document.querySelectorAll('#overlay .acctbtns').length; });
  check('после первой победы гостя — одно предложение войти, дальше не повторяется (@acct-win-nudge-once)', first === 1 && second === 0, JSON.stringify({ first, second }));
  await ctx.close();
}

{
  const { ctx, page, errors } = await openGame({ auth: ['vk', 'yandex'], api: mockApi({}) });
  const r = await page.evaluate(() => {
    window.PAYWALL_FORCE = [19];
    doAct('start'); showLevelPick();
    const card = document.querySelector('.lvcard[data-lvl="19"]');
    const lock = { cls: card.classList.contains('locked'), n: !!card.querySelector('.n .lk[aria-label]'), d: card.querySelector('.d').textContent };
    card.click();
    const ov = document.getElementById('overlay');
    return { lock, li: game.li, shown: ov.style.display !== 'none', h1: (ov.querySelector('h1') || {}).textContent,
      login: [...ov.querySelectorAll('.acctbtns button')].length, buy: !!ov.querySelector('[data-act="pay-buy"]'),
      back: !!ov.querySelector('[data-act="pay-free"]'), restore: !!ov.querySelector('[data-act="pay-restore"]') };
  });
  const pv = await rbEvents(page, 'paywall_view');
  check('закрытый уровень: замок на карточке, пейволл гостю с входом, без «Купить» до провайдера (@acct-paywall-screen)',
    r.lock.cls && r.lock.n && /Премиум/.test(r.lock.d) && r.li !== 19 && r.shown && r.h1 === 'Эстакада: трогание в горку'
      && r.login === 2 && !r.buy && r.back && !r.restore && pv.length === 1 && pv[0].li === 20 && pv[0].via === 'pick',
    JSON.stringify({ ...r, pv }));
  check('консоль чиста на пейволле', realErrors(errors).length === 0, realErrors(errors).slice(0, 2).join(' | '));
  await ctx.close();
}

{
  const st = {};
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: LOGGED });
  await page.waitForTimeout(600);
  await page.evaluate(() => { window.PAYWALL_FORCE = [19]; doAct('start'); openLevel(19, 'pick'); });
  const before = await page.evaluate(() => ({ li: game.li, restore: !!document.querySelector('#overlay [data-act="pay-restore"]') }));
  st.ent = [{ product: 'premium', expires_at: null }];
  await page.evaluate(() => document.querySelector('#overlay [data-act="pay-restore"]').click());
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => ({ li: game.li, ov: document.getElementById('overlay').style.display, ent: acct.ent.length }));
  check('«Восстановить покупку»: /me с премиумом открывает закрытый уровень (@acct-paywall-restore)',
    before.li !== 19 && before.restore && after.li === 19 && after.ov === 'none' && after.ent === 1, JSON.stringify({ before, after }));
  const buyer = await page.evaluate(() => { delete window.PAYWALL_FORCE; window.OFFER_FORCE = true; openLevel(20, 'pick');
    return { li: game.li, offer: !!document.querySelector('#overlay .offer') }; });
  const views = await rbEvents(page, 'offer_view');
  check('у кого курс уже есть, тот предложения не видит — ни после восстановления, ни на следующем уровне (@acct-offer-not-buyer)',
    after.li === 19 && buyer.li === 20 && !buyer.offer && views.length === 0, JSON.stringify({ buyer, views }));
  await ctx.close();
}

{
  /* предложение курса уже показано: иначе на первом входе в экзамен вместо брифа стоит оно */
  const { ctx, page } = await openGame({ rybbit: false, storage: { pz_offer: '1' } });
  const r = await page.evaluate(() => {
    doAct('start'); showLevelPick();
    const i = LEVELS.findIndex(l => l.examRoute);
    document.querySelector('.lvcard[data-lvl="' + i + '"]').click();
    const ov = document.getElementById('overlay');
    return { i, shown: getComputedStyle(ov).display !== 'none', brief: /Экзаменационный маршрут/.test(ov.textContent) };
  });
  check('экзамен с карточки выбора открывается с брифом маршрута (@exam-brief-on-pick)',
    r.shown && r.brief, JSON.stringify(r));
  await ctx.close();
}

/* предложение курса — фальшивая дверь (#280): спрашивает, считает ответ, ничего не закрывает */
const offerState = (page) => page.evaluate(() => {
  const ov = document.getElementById('overlay');
  return { li: game.li, shown: ov.style.display !== 'none', offer: !!ov.querySelector('.offer'), text: ov.textContent,
    take: !!ov.querySelector('[data-act="offer-take"]'), skip: !!ov.querySelector('[data-act="offer-skip"]'),
    go: !!ov.querySelector('[data-act="offer-go"]'), key: localStorage.getItem('pz_offer') };
});
/* без кнопки клик ничего не делает: при FAULT=offer гейт обязан сказать «ПРОВАЛ», а не упасть */
const clickAct = (target, act) => target.evaluate(a => { const b = document.querySelector('#overlay [data-act="' + a + '"]'); if (b) b.click(); return !!b; }, act);
let offerViewA = [], offerClickA = [];
{
  const { ctx, page, errors, apiCalls } = await openGame({ auth: ['vk', 'yandex'], api: mockApi({}) });
  await page.evaluate(() => { window.OFFER_FORCE = true; doAct('start'); showLevelPick(); document.querySelector('.lvcard[data-lvl="19"]').click(); });
  const first = await offerState(page);
  await clickAct(page, 'offer-take');
  const thanks = await offerState(page);
  await clickAct(page, 'offer-go');
  const went = await offerState(page);
  await page.evaluate(() => openLevel(20, 'pick'));
  const second = await offerState(page);
  offerViewA = await rbEvents(page, 'offer_view');
  offerClickA = await rbEvents(page, 'offer_click');
  const locks = await page.evaluate(() => ({ payOn: PAY_ON, locked: LEVELS.filter((_, i) => levelLocked(i)).length }));
  check('первый вход в уровни 20–32 — предложение «Площадка, город и экзамен — 249 ₽ навсегда», на автомате; второй вход — без него (@acct-offer-once)',
    first.shown && first.offer && /Площадка, город и экзамен — 249 ₽ навсегда/.test(first.text) && /на автомате/.test(first.text)
      && first.take && first.skip && first.li !== 19 && first.key === '1' && second.li === 20 && !second.shown && offerViewA.length === 1,
    JSON.stringify({ first: { li: first.li, offer: first.offer, key: first.key }, second: { li: second.li, shown: second.shown }, views: offerViewA.length }));
  check('«Беру за 249 ₽»: оплату не подключили, списаний нет, замков нет, «Поехали» открывает уровень (@acct-offer-free)',
    thanks.offer && /Оплату ещё не подключили/.test(thanks.text) && /Списаний не будет/.test(thanks.text) && thanks.go && thanks.li !== 19
      && went.li === 19 && !went.shown && !locks.payOn && locks.locked === 0 && apiCalls.every(c => !/pay|purchase|order/i.test(c.path)),
    JSON.stringify({ thanks: { offer: thanks.offer, go: thanks.go }, went: { li: went.li, shown: went.shown }, locks, api: apiCalls.map(c => c.path) }));
  check('консоль чиста на предложении курса', realErrors(errors).length === 0, realErrors(errors).slice(0, 2).join(' | '));
  await ctx.close();
}

{
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi({}) });
  await page.evaluate(() => { window.OFFER_FORCE = true; doAct('start'); openLevel(19, 'pick'); });
  const shown = await offerState(page);
  await clickAct(page, 'offer-skip');
  const after = await offerState(page);
  const skips = await rbEvents(page, 'offer_skip');
  check('«Пока бесплатно» сразу открывает уровень (@acct-offer-skip)',
    shown.offer && after.li === 19 && !after.shown, JSON.stringify({ shown: shown.offer, li: after.li, ov: after.shown }));
  const ok = (e) => e && e.li === 20 && e.via === 'pick' && e.price === 249;
  check('ответ на предложение уходит в аналитику: offer_view, offer_click, offer_skip с уровнем 20, «pick» и ценой 249 (@an-offer-events)',
    offerViewA.length === 1 && ok(offerViewA[0]) && offerClickA.length === 1 && ok(offerClickA[0]) && skips.length === 1 && ok(skips[0]),
    JSON.stringify({ view: offerViewA, click: offerClickA, skip: skips }));
  await ctx.close();
}

{
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi({}) });
  await page.evaluate(() => { window.PAYWALL_FORCE = [19]; window.OFFER_FORCE = true; doAct('start'); openLevel(19, 'pick'); });
  const r = await page.evaluate(() => ({ paywall: !!document.querySelector('#overlay .paywall'), offer: !!document.querySelector('#overlay .offer'),
    key: localStorage.getItem('pz_offer'), li: game.li }));
  const views = await rbEvents(page, 'offer_view');
  check('на закрытом уровне — пейволл, предложения нет (@acct-offer-paywall-first)',
    r.paywall && !r.offer && r.key === null && r.li !== 19 && views.length === 0, JSON.stringify({ ...r, views: views.length }));
  await ctx.close();
}

{
  /* выключенное предложение (как сейчас на проде): без тестового флага его нет нигде */
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi({}) });
  const r = await page.evaluate(() => { doAct('start'); openLevel(19, 'pick');
    const ov = document.getElementById('overlay');
    return { on: OFFER.on, li: game.li, offer: ov.style.display !== 'none' && !!ov.querySelector('.offer'), key: localStorage.getItem('pz_offer') }; });
  const views = await rbEvents(page, 'offer_view');
  check('выключенное предложение не показывается: уровень 20 открыт сразу, событий нет (@acct-offer-off)',
    r.li === 19 && !r.offer && r.key === null && views.length === 0, JSON.stringify({ ...r, views: views.length }));
  await ctx.close();
}

{
  /* та же страница на четырёх площадках: на сайте предложение было бы (проверено выше), здесь — нет */
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi({}) });
  const probe = (target) => target.evaluate(() => { localStorage.removeItem('pz_offer'); window.OFFER_FORCE = true; doAct('start'); openLevel(19, 'pick');
    return { li: game.li, offer: !!document.querySelector('#overlay .offer') }; });
  const res = {};
  res.ya = await page.evaluate(() => { window.BUILD = 'ya-test'; return true; }).then(() => probe(page));
  await page.goto(PAGE + '?vk_app_id=1&vk_platform=mobile_web'); await page.waitForTimeout(300);
  res.vk = await probe(page);
  await page.goto(PAGE + '?r=tg#tgWebAppData=x'); await page.waitForTimeout(300);
  res.tg = await probe(page);
  await page.route('https://frame.test/', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<iframe src="' + PAGE + '?r=frame" style="width:1200px;height:700px;border:0"></iframe>' }));
  await page.goto('https://frame.test/'); await page.waitForTimeout(500);
  const frame = page.frames().find(f => f.url().startsWith(PAGE));
  res.frame = frame ? await probe(frame) : null;
  const views = (await rbEvents(page, 'offer_view')).length;
  check('в Яндекс Играх, VK, Telegram и во фрейме предложения нет, уровень открывается сразу (@acct-offer-site-only)',
    ['ya', 'vk', 'tg', 'frame'].every(k => res[k] && res[k].li === 19 && !res[k].offer) && views === 0, JSON.stringify({ ...res, views }));
  await ctx.close();
}

/* согласие на обработку у формы отзывов (#180): контакт — персональные данные, согласие названо у кнопки
   «Отправить» со ссылкой на политику; в Яндекс Играх ссылки наружу запрещены — там политика без ссылки */
{
  const { ctx, page } = await openGame({});
  const r = await page.evaluate((fault) => {
    const probe = () => { openFeedback('game'); const n = document.querySelector('#overlay .fbnote'), b = document.getElementById('fbSend');
      const a = n && n.querySelector('a');
      return { text: n ? n.textContent : '', href: a ? a.getAttribute('href') : null, before: !!n && !!b && n.compareDocumentPosition(b) === Node.DOCUMENT_POSITION_FOLLOWING }; };
    if (fault === 'consent') { const f = window.fbHTML; window.fbHTML = () => f().replace(/<p class="fbnote">[\s\S]*?<\/p>/, ''); }
    const site = probe(); fbClose();
    window.YaGames = {}; const ya = probe(); fbClose(); delete window.YaGames;
    return { site, ya };
  }, FAULT);
  await ctx.close();
  check('форма отзывов: согласие на обработку у кнопки «Отправить», на сайте — со ссылкой на политику, в Яндекс Играх — без ссылки наружу (@acct-feedback-consent)',
    /соглашаешься/.test(r.site.text) && /\/privacy\/$/.test(r.site.href || '') && r.site.before && /соглашаешься/.test(r.ya.text) && r.ya.href === null,
    JSON.stringify(r));
}

/* ---------- Премиум за 149 ₽ (#335) ---------- */
/* замок: уровни 1–10 бесплатны, 11–33 закрыты; только сайт — в ЯИ, VK, Telegram и во фрейме замка нет */
{
  const { ctx, page, errors } = await openGame({ auth: ['vk', 'yandex'], api: mockApi({}), premium: true });
  const r = await page.evaluate((fault) => {
    if (fault === 'premiumsite') window.paySite = () => true;
    doAct('start'); showLevelPick();
    /* у непройденной открытой карточки строки .d нет: под названием только прогресс или замок */
    const card = (i) => { const c = document.querySelector('.lvcard[data-lvl="' + i + '"]'), d = c.querySelector('.d');
      return { lock: c.classList.contains('locked'), d: d ? d.textContent : '' }; };
    const out = { l10: card(9), l11: card(10), l32: card(31), l33: card(32), path: noviceIdx().every((i) => !levelLocked(i)) };
    openLevel(10, 'pick'); const ov = document.getElementById('overlay');
    out.pay = { shown: !!ov.querySelector('.paywall'), price: /149 ₽ навсегда/.test(ov.textContent), login: ov.querySelectorAll('.acctbtns button').length,
      buy: !!ov.querySelector('[data-act="pay-buy"]'), promo: !!ov.querySelector('[data-act="promo-open"]'), li: game.li };
    menuGo('settings'); out.tab = [...document.querySelectorAll('#overlay [data-act^="tab:"]')].some((b) => b.dataset.act === 'tab:premium');
    menuGo('exam'); out.ceiling = /в Премиуме/.test(document.getElementById('overlay').textContent);
    const fr = window.anFramed, b0 = window.BUILD;
    window.BUILD = 'ya-0123456789abcdef'; out.ya = levelLocked(10); window.BUILD = b0;
    window.anFramed = () => true; out.frame = levelLocked(10); window.anFramed = fr;
    /* метка VK в адресе — не площадка: её дописывает кто угодно (ревью 12.10.2026) */
    history.replaceState(null, '', location.pathname + '?vk_platform=desktop_web'); out.vkParam = levelLocked(10); history.replaceState(null, '', location.pathname);
    return out;
  }, FAULT);
  check('Премиум: уровни 1–10 открыты, 11–33 закрыты с ценой, путь новичка свободен; пейволл гостю — цена и вход, без «Купить»; вкладка и потолок готовности (@acct-premium-lock)',
    !r.l10.lock && [r.l11, r.l32, r.l33].every(c => c.lock && /Премиум · 149 ₽/.test(c.d)) && r.path && r.pay.shown && r.pay.price && r.pay.login === 2 && !r.pay.buy && r.pay.promo
      && r.pay.li !== 10 && r.tab && r.ceiling, JSON.stringify(r));
  check('Премиум только на сайте: в сборке Яндекс Игр и во фрейме замка нет, метка VK в адресе его не снимает (@acct-premium-site-only)',
    !r.ya && !r.frame && r.vkParam, JSON.stringify({ ya: r.ya, frame: r.frame, vkParam: r.vkParam }));
  check('консоль чиста на Премиуме', realErrors(errors).length === 0, realErrors(errors).slice(0, 2).join(' | '));
  await ctx.close();
}
{
  const guest = await openGame({ auth: ['vk', 'yandex'], api: mockApi({}) });
  await guest.page.goto(PAGE + '?paytest=1');
  const guestOpen = await guest.page.evaluate(() => premiumOn());
  await guest.ctx.close();

  const st = { paymentAccess: 'closed' };
  const { ctx, page, apiCalls } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: LOGGED });
  await page.goto(PAGE + '?paytest=1');
  await page.evaluate(() => authMe());
  const ordinary = await page.evaluate(async () => {
    menuGo('settings', 'premium');
    const tab = !!document.querySelector('#overlay [data-act="tab:premium"]');
    await payStart('premium');
    return { tab, buy: !!document.querySelector('#overlay [data-act="pay-buy"]') };
  });
  const denied = !apiCalls.some(c => c.path === '/pay/create');
  st.paymentAccess = 'owner';
  await page.goto(PAGE);
  await page.evaluate(() => authMe());
  const ownerBuy = await page.evaluate(() => {
    localStorage.setItem('pz_grand', '1');
    menuGo('settings', 'premium');
    return !!document.querySelector('#overlay [data-act="pay-buy"]');
  });
  check('при закрытых продажах paytest не открывает оплату, у владельца доступна пробная покупка (@acct-premium-owner-preview)',
    !guestOpen && !ordinary.tab && !ordinary.buy && denied && ownerBuy,
    JSON.stringify({ guestOpen, ...ordinary, denied, ownerBuy }));
  await ctx.close();
}

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pz-premium-check-'));
  let protectedBuild;
  try {
    const html = path.join(dir, 'public.html'), script = path.join(dir, 'levels.js'), names = path.join(dir, 'names.json');
    execFileSync('python3', [path.join(ROOT, 'tools/premium-web-build.py'), path.join(ROOT, 'index.html'), html, script, names]);
    protectedBuild = { html: fs.readFileSync(html, 'utf8'), script: fs.readFileSync(script, 'utf8') };
  } finally {
    for (const file of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, file));
    fs.rmdirSync(dir);
  }
  const auth = ['vk', 'yandex'];
  async function checkSeriesEvent(page,name,id){
    const events=await rbEvents(page,name);
    check('событие по выбранному вопросу (@app-pdd-topic-pay)',events.length===1 && events[0].via==='pdd' &&
      events[0].topic==='series' && events[0].trial==='priority' && events[0].id===id && events[0].mode==='drive',
      JSON.stringify({name,id,events}));
  }
  for(const flow of ['direct','purchase','cancel','late','guest-cancel']){
    const st={paymentAccess:'public',protectedScript:protectedBuild.script,ent:['direct','late'].includes(flow)?[{product:'premium'}]:[]};
    let release;
    if(flow==='late')st.protectedWait=new Promise(resolve=>{release=resolve;});
    const guest=flow==='guest-cancel';
    const {ctx,page,apiCalls,errors}=await openGame({auth,protectedBuild,api:mockApi(st),storage:guest?{}:LOGGED});
    try{
      const loads=()=>apiCalls.filter(c=>c.path==='/premium/levels/test').length;
      const tap=a=>page.locator('#overlay [data-act="'+a+'"]').click({timeout:4000});
      if(!guest)await page.waitForFunction(()=>!!acct && !syncBusy && !!acctAccess);
      await tap('menu:pdd');
      if(guest)await tap('pdd:skip');
      await page.locator('.pdd-nav details:has([data-act="pdd:jump:scooter"]) summary').click();
      await tap('pdd:jump:scooter');
      if(guest){
        await tap('auth:vk');await page.waitForURL(/id\.vk\.ru/);
        await page.goto(PAGE+'#auth=SID_'+'a'.repeat(30));
        await page.waitForFunction(()=>!!acct && payScreen?.intent.qid==='scooter');
        await tap('pay-close');
        check('после входа и отмены остались пропуск и выбранный билет (@app-pdd-topic-pay)',!loads()&&await page.evaluate(()=>
          pddCurrent()?.id==='b12q15'&&pddProgress().skipped?.includes('b11q15')&&!pddProgress().passed?.length));
        continue;
      }
      if(flow==='late'){
        if(!await page.locator('[data-act="pdd:jump:b12q15"]').isVisible())await page.locator('.pdd-nav details:has([data-act="pdd:jump:b12q15"]) summary').click();
        await tap('pdd:jump:b12q15');
        release();await page.waitForTimeout(300);
        check('текущий выбор важнее запоздалой загрузки (@app-pdd-topic-pay)',loads()===1&&await page.evaluate(()=>pddCurrent().id==='b12q15'&&!pddPack));
        continue;
      }
      if(flow==='cancel'||flow==='purchase'){
        await checkSeriesEvent(page,'pdd_locked','scooter');
        await checkSeriesEvent(page,'paywall_view','scooter');
        check('закрытый билет до оплаты (@app-pdd-topic-pay)',!loads()&&!st.creates&&await page.evaluate(()=>!pddPack && payScreen?.intent.qid==='scooter'));
        if(flow==='cancel'){
          await tap('pay-close');
          await checkSeriesEvent(page,'paywall_close','scooter');
          check('отмена возвращает на вопрос (@app-pdd-topic-pay)',await page.evaluate(()=>!pddPack&&!payScreen&&pddCurrent().id==='b11q15'));
          continue;
        }
        await Promise.all([page.waitForURL(/auth\.robokassa\.ru/),tap('pay-buy')]);
        st.paid=true;st.ent=[{product:'premium'}];
        await page.goto(PAGE+'?InvId=777');
      }
      await page.waitForFunction(()=>pddCurrent()?.id==='scooter' && !!ovCard.querySelector('.series canvas'),null,{timeout:5500});
      if(flow==='purchase')await checkSeriesEvent(page,'purchase_ok','scooter');
      check('точный вопрос и право (@app-pdd-topic-pay)',loads()===1 && (st.creates||0)===+(flow==='purchase') &&
        await page.evaluate(()=>pddPaid()&&!payScreen&&!pddProgress().passed?.length),flow);
      await page.reload();await page.waitForFunction(()=>!!acct&&!syncBusy&&!!acctAccess);
      await tap('menu:pdd');
      await page.waitForFunction(()=>pddCurrent()?.id==='scooter',null,{timeout:5500});
      check('продолжение платного вопроса (@app-pdd-topic-pay)',!realErrors(errors).length && loads()===2,flow);
      if(flow==='direct'){
        await page.setViewportSize({width:568,height:320});
        const overflow=await page.evaluate(()=>{
          const bad=[],before=JSON.stringify(pddProgress());
          for(const q of pddItems()){
            pddGo(q.id);
            for(const step of ['question','solution']){
              if(step==='solution')doAct('pdd:select:'+((q.answer+1)%q.answers.length));
              for(const el of ovCard.querySelectorAll('.choices button,.paper h2,.pdd-mark,.paper p,[data-act="pdd:wheel"],[data-act="pdd:skip"]')){
                const b=el.getBoundingClientRect();
                if(b.bottom>innerHeight || b.right>innerWidth || b.x<0 || b.y<0)bad.push(q.id+' '+step);
              }
            }
          }
          localStorage.setItem(pddKey(),before);
          pddBook=null;
          pddGo('scooter');
          return bad;
        });
        check('билеты и разбор помещаются на узком экране (@app-pdd-feedback)',!overflow.length,JSON.stringify(overflow));
        await page.setViewportSize({width:1280,height:720});
        if(!await page.locator('[data-act="pdd:jump:green"]').isVisible())await page.locator('.pdd-nav details:has([data-act="pdd:jump:green"]) summary').click();
        await tap('pdd:jump:green');await tap('pdd:skip');
        await page.reload();await page.waitForFunction(()=>!!acct&&!syncBusy&&!!acctAccess);
        await tap('menu:pdd');
        check('после последнего пропуска сохранились итоги всей серии (@app-pdd-topic-pay)',
          /0 из 100/.test(await ovText(page))&&await page.evaluate(()=>pddProgress().skipped.includes('green')));
        if(await page.locator('[data-act="pdd:resume"]').isVisible()){
          await tap('pdd:resume');
          check('возврат к первому непройденному вопросу (@app-pdd-topic-pay)',await page.evaluate(()=>pddCurrent()?.id==='b11q15'));
        }
      }
    }finally{release?.();await ctx.close();}
  }
  for(const flow of ['guest-cancel','login-buy','owner-cursor','expired','switched','restore','invalid','catalog']){
    const guest=['guest-cancel','login-buy','owner-cursor'].includes(flow);
    const st={paymentAccess:'public',protectedScript:protectedBuild.script};
    const user='pz_pdd_1_user_acc123456789';
    const done={version:1,first:{},last:{},passed:['b11q15','b12q15'],answers:{b11q15:1,b12q15:1},cursor:'end',total:2};
    const storage={...(guest?{}:LOGGED),[guest?'pz_pdd_1_guest':user]:JSON.stringify(done)};
    if(flow==='guest-cancel')storage[user]=JSON.stringify({...done,cursor:'b12q15',passed:['b11q15']});
    if(flow==='owner-cursor')storage[user]=JSON.stringify({...done,cursor:'b32q20',total:100});
    const {ctx,page,apiCalls,errors}=await openGame({auth,protectedBuild,api:mockApi(st),storage});
    try{
      const loads=()=>apiCalls.filter(c=>c.path==='/premium/levels/test').length;
      const tap=a=>page.locator('#overlay [data-act="'+a+'"]').click({timeout:4000});
      const wait=fn=>page.waitForFunction(fn,null,{timeout:5500});
      const login=async()=>{
        await tap('auth:vk');await page.waitForURL(/id\.vk\.ru/);
        await page.goto(PAGE+'#auth=SID_'+'a'.repeat(30));
        await wait(()=>!!acct && !authWait && !syncBusy);
      };
      if(!guest)await wait(()=>!!acct && !syncBusy && !!acctAccess);
      await tap('menu:pdd');
      await tap('pdd:guess:first');
      const warnings=[];
      if(flow==='invalid')page.on('console',message=>{
        if(message.type()==='warning'&&message.text().startsWith('[pdd]'))warnings.push(message.text());
      });
      if(flow==='catalog'){
        await page.locator('.pdd-nav details:has([data-act="pdd:jump:b32q20"]) summary').click();
        await tap('pdd:jump:b32q20');
      }else await tap('pdd:more');
      if(guest){
        if(flow==='owner-cursor')st.ent=[{product:'premium'}];
        await login();
        if(flow==='guest-cancel'){
          await tap('pay-close');
          check('отмена после входа сохраняет прогноз (@acct-pdd-forecast)',!loads()&&!st.creates&&await page.evaluate(()=>
            !payScreen&&!pddPaid()&&!pddCurrent()&&pddProgress().guess==='first'&&!!ovCard.querySelector('[aria-pressed=true]')));
          continue;
        }
      }
      if(flow==='restore'){
        st.ent=[{product:'premium'}];
        await tap('pay-restore');
      }else if(flow!=='owner-cursor'){
        await Promise.all([page.waitForURL(/auth\.robokassa\.ru/),page.evaluate(()=>{doAct('pay-buy');doAct('pay-buy');})]);
        st.paid=true;
        st.refreshDead=['expired','switched'].includes(flow);
        if(!st.refreshDead)st.ent=[{product:'premium'}];
        if(flow==='invalid')await page.addInitScript(()=>{
          const ret=JSON.parse(sessionStorage.getItem('pz_pay'));
          if(ret){
            ret.guess='invalid';
            sessionStorage.setItem('pz_pay',JSON.stringify(ret));
            localStorage.removeItem('pz_pdd_1_user_acc123456789');
          }
        });
        await page.goto(PAGE+'?InvId=777');
        if(st.refreshDead){
          await wait(()=>!acct&&!!payScreen?.pending);
          st.refreshDead=false;
          if(flow==='switched')st.accountId='other';
          else st.ent=[{product:'premium'}];
          await login();
          if(flow==='switched'){
            check('чужой вход не продолжает заказ (@acct-pdd-forecast-owner)',!loads()&&st.creates===1&&await page.evaluate(()=>
              !payScreen&&!pddPaid()&&!pddProgress().guess&&!pddProgress().passed?.length));
            continue;
          }
        }
      }
      await wait(()=>pddPaid()&&!!pddCurrent());
      const theory=['catalog','owner-cursor'].includes(flow);
      const guess=!theory&&flow!=='invalid';
      if(flow==='invalid')check('некорректный прогноз отклонён один раз (@acct-pdd-forecast-owner)',
        warnings.length===1&&warnings[0]==='[pdd] не удалось восстановить прогноз');
      if(flow==='login-buy'||flow==='restore'){
        const success=await rbEvents(page,'purchase_ok');
        const events=flow==='restore'?await rbEvents(page,'purchase_restore'):success;
        const p=events[0];
        check('оплата и восстановление различаются и не содержат ответ (@acct-pdd-forecast-resume)',
          success.length===+(flow==='login-buy')&&events.length===1&&p.source==='results'&&
          p.summary==='clean'&&p.forecast===1&&!('guess' in p),flow);
      }
      check('после входа восстановлен выбранный билет (@acct-pdd-forecast-owner)',loads()===1&&!realErrors(errors).length&&
        (st.creates||0)===+!['restore','owner-cursor'].includes(flow)&&await page.evaluate(({theory,guess})=>
          pddCurrent().id===(theory?'b32q20':'b38q13')&&!pdd&&!payScreen&&pddProgress().answers?.b38q13==null&&
          !!ovCard.querySelector('[data-act="pdd:confirm"]')===guess&&
          !!ovCard.querySelector('[data-act="pdd:guess:first"][aria-pressed=true]')===guess,{theory,guess}),flow);
    }finally{await ctx.close();}
  }
  for(const flow of ['guest','owner','buy','restore','denied','login']){
    const guest=['guest','login'].includes(flow);
    const st={paymentAccess:'public',protectedScript:protectedBuild.script,
      ent:['owner','denied'].includes(flow)?[{product:'premium'}]:[]};
    const key='pz_pdd_1_'+(guest?'guest':'user_acc123456789');
    const storage={...(guest?{}:LOGGED),[key]:JSON.stringify({version:1,first:{},last:{},passed:['b11q15','b12q15']})};
    const {ctx,page,apiCalls,errors}=await openGame({auth,protectedBuild,api:mockApi(st),storage});
    try{
      const loads=()=>apiCalls.filter(c=>c.path==='/premium/levels/test').length;
      const tap=a=>page.locator('#overlay [data-act="'+a+'"]').click({timeout:4000});
      const wait=fn=>page.waitForFunction(fn,null,{timeout:5500});
      if(!guest)await wait(()=>!!acct && !syncBusy && !!acctAccess);
      if(flow==='denied')st.ent=[];
      await tap('menu:pdd');
      if(!['owner','denied'].includes(flow)){
        check('цена после пары (@app-pdd-series-access)',!loads()&&!st.creates&&/149 ₽/.test(await ovText(page)),flow);
        await tap('pdd:more');
        await wait(()=>payScreen?.intent.topic==='series');
        await checkSeriesEvent(page,'paywall_view','b38q13');
        const offer=await page.locator('.paywall').innerText();
        check('цена и выбранный следующий вопрос (@app-pdd-series-access)',await page.evaluate(()=>payScreen.intent.qid==='b38q13') &&
          /38\D+13/.test(offer)&&/149 ₽ навсегда/.test(offer)&&/98\s+вопрос/.test(offer)&&/85\s+заезд/.test(offer)&&/13\s+разбор/.test(offer)&&!/Уровни 11/.test(offer),offer);
        if(flow==='guest'){
          await tap('pay-close');
          check('отмена без доступа (@app-pdd-series-access)',!loads()&&!st.creates&&await page.evaluate(()=>!pddPack&&!payScreen&&!pddCurrent()&&menu.tab==='series'));
          continue;
        }
        if(flow==='buy'){
          await Promise.all([page.waitForURL(/auth\.robokassa\.ru/),tap('pay-buy')]);
          st.paid=true;st.ent=[{product:'premium'}];
          await page.goto(PAGE+'?InvId=777');
        }else if(flow==='restore'){
          st.ent=[{product:'premium'}];
          await tap('pay-restore');
        }else{
          await tap('auth:vk');await page.waitForURL(/id\.vk\.ru/);
          st.ent=[{product:'premium'}];
          await page.goto(PAGE+'#auth=SID_'+'a'.repeat(30));
        }
      }
      if(flow==='denied'){
        await wait(()=>!!payScreen);
        await tap('pay-close');
        check('отзыв права (@app-pdd-series-access)',loads()===1&&await page.evaluate(()=>!pddPaid()&&!pddCurrent()&&!pddPack));
        continue;
      }
      await wait(()=>pddCurrent()?.id==='b38q13' && !!ovCard.querySelector('.series canvas'));
      if(flow==='buy'||flow==='restore')await checkSeriesEvent(page,flow==='buy'?'purchase_ok':'purchase_restore','b38q13');
      check('покупка продолжает билеты (@app-pdd-series-access)',loads()===1 && (st.creates||0)===+(flow==='buy') &&
        await page.evaluate(()=>menu.tab==='series'&&!level.practice && !payScreen && pddPaid() && pddPack.version===4 && typeof pddPack.course==='function' && typeof pddPack.route==='function'),flow);
      if(flow!=='owner')continue;
      const completed=await page.evaluate(()=>{
        const ids=[];
        for(const q of [...pddPack.items.filter(q=>q.scene&&q.scene.kind!=='route'),...pddPack.extras]){
          pddGo(q.id);
          if(pddCurrent()!==q || !ovCard.querySelector('.series canvas'))throw Error('Карточка '+q.id);
          doAct('pdd:select:'+q.answer);
          doAct('pdd:wheel');
          if(paused || pdd?.lesson!==q || opt.camMode!==CAM_FP || pdd.preview)throw Error('Салон '+q.id);
          const kind=q.scene.kind;
          if(kind==='yard'&&(level.actors.length!==3||!level.actors.some(o=>o.riding)))throw Error('Во дворе пропал участник');
          if(['gate','rail','give','nearZebra','dropRail','stop','ped','scooter','red','yard','curb'].includes(q.id)){
            for(let i=0;i<800&&!paused;i++){input.fwd=true;input.back=false;simTick(1/60);}
            const expected={yard:'early',curb:'late',gate:'close',rail:'close',give:'line',nearZebra:'close',dropRail:'late',stop:'missed',ped:'ped',scooter:'ped',red:'red'};
            if(pdd.result!==expected[q.id]||ovCard.querySelector('[data-act="pdd:advance"]'))throw Error(q.id+' ошибка '+pdd.result);
            doAct('pdd:retry');
          }
          if(kind==='rail' && !level.rend.some(o=>o.kind==='pddRail'&&o.gate===(q.id==='gate')))throw Error('Переезд');
          if(q.id==='scooter' && !level.actors[0]?.scooter)throw Error('Нет самоката');
          if(kind==='cross' && level.actors[0].kind!==(q.scene.vehicle||'truck'))throw Error('Транспорт '+q.id);
          for(let i=0;i<2000&&!paused;i++){
            const d=pdd.engine.left();
            input.back=kind==='cross'?level.city.crossing.yield&&!pddClear():
              kind==='rail'?d<=18:kind==='yard'?d<=11&&!pdd.ready:kind==='give'?d<=10&&!pdd.ready:
              kind==='nearZebra'?d<=18:(kind==='curb'||kind==='dropRail')?d<=9.5:kind==='stop'?d<=9.5&&!pdd.stopped:
              (kind==='red'||kind==='ped') && game.t<10;
            input.fwd=!input.back;
            simTick(1/60);
          }
          if(!ovCard.querySelector('[data-act="pdd:advance"]'))throw Error(q.id+' '+pdd.result+' '+pdd.engine.left());
          doAct('pdd:advance');
          ids.push(q.id);
        }
        return ids;
      });
      check('переезды, остановки и дополнительные заезды (@app-pdd-series-access)',completed.length===13 && ['gate','rail','nearZebra','dropRail','yard','curb'].every(id=>completed.includes(id)) && !realErrors(errors).length && loads()===1 &&
        await page.evaluate(()=>!pddCurrent() && !pdd && !payScreen),JSON.stringify({completed,errors:realErrors(errors)}));
    }finally{await ctx.close();}
  }
  async function pddJourney(flow){
    const guest=['guest','login','popup'].includes(flow);
    const st={paymentAccess:flow==='closed'?'closed':'public', protectedScript:protectedBuild.script};
    let release;
    if(flow==='late') st.protectedWait=new Promise(resolve=>{ release=resolve; });
    if(['owner','late','denied','popup'].includes(flow)) st.ent=[{product:'premium'}];
    if(flow==='promo') st.promo={LOCAL:{tag:'test'}};
    const mock=mockApi(st);
    const api=async call=>{
      if(flow==='refused' && call.path==='/premium/levels/test') return {status:403,json:{}};
      if(flow==='offline' && call.path==='/pay/create') return {offline:true};
      return mock(call);
    };
    const init=flow==='popup'?()=>Object.defineProperty(navigator,'standalone',{value:true}):null;
    const {ctx,page,apiCalls,errors}=await openGame({auth,protectedBuild,api,init,storage:guest?{}:LOGGED});
    try{
      const loads=()=>apiCalls.filter(c=>c.path==='/premium/levels/test').length;
      const button=a=>page.locator('#overlay [data-act="'+a+'"]');
      const tap=a=>button(a).click({timeout:5000});
      const wait=fn=>page.waitForFunction(fn,null,{timeout:6500});
      if(flow==='frame'){
        const host=await ctx.newPage();
        await host.setContent('<iframe src="'+PAGE+'"></iframe>');
        const frame=host.frameLocator('iframe');
        await frame.locator('[data-act="menu:pdd"]').click();
        const free=frame.locator('[data-act="pdd:select:0"]');
        check('в рамке тема доступна без кассы (@acct-pdd-denied)',await free.isVisible()
          && !(await frame.locator('[data-act="pdd:practice"]').count()) && !loads() && !st.creates);
        return;
      }
      if(!guest) await wait(()=>!!acct && !syncBusy && !!acctAccess);
      await tap('menu:pdd'); await tap('pdd:priority');
      const before=async()=>!await button('pdd:practice').count() && !/₽|Премиум|№ 31/.test(await ovText(page)) &&
        !loads() && !st.creates && await page.evaluate(()=>!payScreen && !level.practice);
      if(flow==='legacy' || flow==='oldpaid'){
        if(flow==='oldpaid'){ st.paid=true; st.ent=[{product:'premium'}]; }
        await page.evaluate(()=>sessionStorage.setItem('pz_pay',JSON.stringify({owner:acct.id,inv:777,via:'pdd',mode:'practice',li:levelAt(31),topic:'card'})));
        await page.goto(PAGE+'?InvId=777');
        if(flow==='legacy'){
          await wait(()=>!!payScreen?.pending);
          await tap('pay-close');
          check('старый возврат на бесплатный билет (@acct-pdd-legacy)',await before() &&
            await page.evaluate(()=>document.activeElement?.dataset.act==='pdd:pick:first'));
        }else{
          await wait(()=>game.li===30 && !!level.practice);
          check('подтверждённая покупка из старой карточки (@acct-pdd-legacy)',loads()===1 && !st.creates && await page.evaluate(()=>paused && !game.moved));
        }
        return;
      }
      await page.evaluate(()=>doAct('pdd:practice'));
      check('до ответа нет предложения (@acct-pdd-result-only)',await before(),flow);
      await tap('pdd:pick:yield');
      if(flow==='events'){
        await page.evaluate(()=>{for(let n=0;n<900 && !paused;n++) simTick(1/60);});
        await tap('pdd:replay');
        await page.evaluate(()=>{game.t=13; simTick(1/60);});
        await tap('pdd:solo');
        const events=name=>rbEvents(page,'pdd_'+name);
        const shown=await events('preview');
        check('показ и отказ без попыток (@an-pdd-drive)',(await events('ticket')).length===1 &&
          shown.map(e=>e.outcome).join()==='complete,fallback' && (await events('drive_open')).length===1 &&
          !(await events('drive_start')).length && !(await events('attempt')).length,JSON.stringify(shown));
        await page.keyboard.down('KeyS');
        await page.evaluate(()=>{for(let n=0;n<480;n++) simTick(1/60);});
        await page.keyboard.up('KeyS');
        const starts=await events('drive_start');
        check('первый тормоз без газа (@an-pdd-drive)',starts.length===1 && starts[0].stage==='a' && starts[0].pedal==='brake'
          && !(await events('attempt')).length,JSON.stringify(starts));
        return;
      }
      await page.locator('#pddDrive').click();
      const drive=()=>page.evaluate(()=>{
        input.fwd=true;
        for(let n=0;n<480 && !paused;n++) simTick(1/60);
      });
      await drive();
      await tap('pdd:b'); await drive();
      await tap('pdd:q');
      check('до проверки нет предложения (@acct-pdd-result-only)',await before(),flow);
      await tap('pdd:answer:right');
      if(flow==='restart'){
        await tap('pdd:again');
        await page.evaluate(()=>{menu.tab='result';doAct('pdd:practice'); openLevel(levelAt(31),'pdd','practice');});
        check('прошлый итог не открывает заезд (@acct-pdd-result-only)',await before());
        return;
      }
      if(flow==='free'){
        await page.evaluate(()=>{menuGo('pdd','result','main');resize();});
        const signals=await page.evaluate(()=>window.__rb.filter(e=>e[0]==='event').map(e=>e[1]));
        const count=name=>signals.filter(n=>n===name).length;
        const shown=await rbEvents(page,'pdd_preview');
        const inputs=await rbEvents(page,'pdd_drive_start');
        check('пропуск и два проезда (@an-pdd-drive)',count('pdd_ticket')===1 && shown.length===1 && shown[0].outcome==='skipped' &&
          count('pdd_drive_open')===2 && inputs.map(e=>e.stage+e.pedal).join()==='agas,bgas',JSON.stringify({shown,inputs}));
        check('тема не даёт побед и стартов (@an-pdd-trial)',count('pdd_open')===1 && count('pdd_attempt')===2
          && count('pdd_answer')===1 && count('pdd_complete')===1 && !count('level_win') && !count('level_start') && !count('purchase_ok'),JSON.stringify(signals));
      }
      if(process.env.PDD_SHOTS && ['guest','free'].includes(flow))
        await page.screenshot({path:path.join(process.env.PDD_SHOTS,'site-'+flow+'.png')});
      const link=button('pdd:practice');
      const available=await link.isVisible(), price=available && /149\s*₽/.test(await link.innerText());
      if(flow==='closed'){
        await page.evaluate(()=>openLevel(levelAt(31),'pdd','practice'));
        check('продажа выключена (@acct-pdd-denied)',!price && !loads() && !st.creates && await button('pdd:a').isVisible());
        return;
      }
      if(!available) throw Error('Нет кнопки практики № 31, '+flow);
      if(flow==='owner') check('название заезда (@acct-pdd-result-only)',(await link.innerText()).includes('Открыть заезд № 31'));
      if(flow==='denied') st.ent=[];
      await tap('pdd:practice');
      if(flow==='lost'){
        await page.evaluate(()=>{localStorage.removeItem(pddKey()); pddBook=null;});
        await tap('pay-free');
        check('потерянный итог (@acct-pdd-legacy)',await before() && await button('pdd:pick:first').isVisible());
        return;
      }
      if(['free','guest','owner'].includes(flow)){
        const visits=await rbEvents(page,'pdd_practice');
        check('переход к практике (@an-pdd-entry)',visits.length===1 && visits[0].entry==='result'
          && visits[0].access===+(flow==='owner') && visits[0].via==='pdd',JSON.stringify(visits));
      }
      if(flow==='late'){
        await tap('pdd:a'); release(); await page.waitForTimeout(500);
        check('поздняя загрузка не прерывает повтор (@acct-pdd-stale)',loads()===1 && await page.evaluate(()=>pdd?.stage==='a' && !paused && !level.practice));
        return;
      }
      if(flow==='denied'){
        await wait(()=>!!payScreen);
        await tap('pay-free');
        check('отзыв права возвращает тему (@acct-pdd-denied)',loads()===1 && await page.evaluate(()=>!level.practice && menu.scr==='pdd'));
        return;
      }
      if(flow==='guest'){
        check('цена до входа, нет запроса практики (@acct-pdd-guest)',price && !loads() && !st.creates &&
          await page.evaluate(()=>!acct && payScreen?.intent.li===30 && payScreen.intent.mode==='practice' && !ovCard.querySelector('[data-act="pay-buy"]')));
      }
      if(flow==='login'){
        await page.evaluate(()=>localStorage.setItem('pz_pdd_1_user_acc123456789',JSON.stringify({version:1,first:{a:'safe'},last:{a:'safe'}})));
        await tap('auth:vk'); await page.waitForURL(/id\.vk\.ru/);
        await page.goto(PAGE+'#auth=SID_'+'a'.repeat(30));
        await wait(()=>!!acct && !!payScreen);
      }
      if(flow==='offline'){
        await tap('pay-buy');
        await wait(()=>!!payScreen && !payAction);
        await tap('pay-free');
        check('при сбое сети можно повторить бесплатно (@acct-pdd-back)',!loads() && !st.creates
          && await button('pdd:a').isVisible() && !(await rbEvents(page,'purchase_ok')).length);
        return;
      }
      if(flow==='popup') await tap('auth:vk');
      if(flow==='promo'){
        await tap('promo-open');
        await page.locator('#promoInput').fill('LOCAL');
        await tap('promo-go');
      }
      if(flow==='switch'){
        await page.evaluate(()=>authDrop('','changed'));
        await tap('pay-close');
        check('после выхода нет чужой цели (@acct-pdd-return)',!loads() && await page.evaluate(()=>!acct && menu.scr!=='pdd' && !payScreen));
        return;
      }
      if(flow==='tamper'){
        st.paid=true; st.ent=[{product:'premium'}];
        await page.evaluate(()=>sessionStorage.setItem('pz_pay',JSON.stringify({owner:acct.id,inv:777,via:'pdd',mode:'practice',li:22})));
        await page.goto(PAGE+'?InvId=777');
        await wait(()=>!!acct && !syncBusy && !!acctAccess);
        check('подменённый маршрут не загружается (@acct-pdd-return)',!loads() && await page.evaluate(()=>!level.practice && !payScreen));
        return;
      }
      if(flow==='refused'){
        st.ent=[{product:'premium'}];
        await tap('pay-restore');
        await wait(()=>!!payScreen && !payAction);
        await page.waitForTimeout(300);
        await tap('pay-free');
        check('отказ после восстановления возвращает к теме (@acct-pdd-denied)',loads()===1 && await page.evaluate(()=>menu.scr==='pdd' && !level.practice));
        return;
      }
      if(flow==='buy'||flow==='cancel'){
        await Promise.all([page.waitForURL(/auth\.robokassa\.ru/),page.evaluate(()=>{doAct('pay-buy');doAct('pay-buy');})]);
        if(flow==='buy'){ st.paid=true; st.ent=[{product:'premium'}]; }
        await page.goto(PAGE+'?InvId=777');
        if(flow==='cancel') await wait(()=>!!payScreen?.pending);
      }
      if(flow==='restore'){ st.ent=[{product:'premium'}]; await tap('pay-restore'); }
      if(['owner','restore','buy','popup','promo'].includes(flow)){
        await wait(()=>game.li===30 && !!level.practice);
        const brief=await page.evaluate(()=>paused && !game.moved && ovCard.querySelectorAll('[data-act="brief"]').length===1);
        if(process.env.PDD_SHOTS && flow==='buy')
          await page.screenshot({path:path.join(process.env.PDD_SHOTS,'paid-brief.png')});
        await tap('brief');
        const ok=brief && loads()===1 && !realErrors(errors).length && await page.evaluate(()=>!paused && game.li===30 && !!level.practice);
        const starts=(await rbEvents(page,'level_start')).filter(e=>e.li===31);
        const paid=await rbEvents(page,'purchase_ok');
        const via={owner:'pdd',buy:'purchase',restore:'restore',promo:'promo',popup:'login'}[flow];
        check('источник практики и подтверждение покупки (@an-pdd-paid)',starts.length===1 && starts[0].via===via
          && starts[0].pdd_source==='result' && paid.length===+(flow==='buy') && (!paid.length || paid[0].via==='pdd'),JSON.stringify({flow,starts,paid}));
        if(flow==='buy') check('один счёт, один бриф (@acct-pdd-buy)',ok && st.creates===1);
        else check('практика без покупки (@acct-pdd-owner)',ok && !st.creates,flow);
        return;
      }
      if(flow==='guest') await page.keyboard.press('Escape');
      else if(flow==='back') await page.goBack();
      else await tap(flow==='free'?'pay-free':'pay-close');
      await wait(()=>!payScreen && menu.scr==='pdd');
      const state=await page.evaluate(()=>({focus:document.activeElement?.dataset.act,result:menu.tab==='result',practice:!!level.practice}));
      const ok=!state.practice && !loads() && state.result && state.focus==='pdd:practice';
      if(flow==='login'){
        const personal=await page.evaluate(()=>JSON.parse(localStorage.getItem(pddKey())));
        check('при входе сохраняется прежний успех аккаунта (@acct-pdd-return)',personal.first.a==='safe' && personal.last.a==='safe');
      }
      const returns=await rbEvents(page,'pdd_return');
      check('единственный возврат (@an-pdd-entry)',returns.length===1 && returns[0].entry==='result'
        && !(await rbEvents(page,'purchase_ok')).length,JSON.stringify(returns));
      if(flow==='free'){
        if(process.env.PDD_SHOTS) await page.screenshot({path:path.join(process.env.PDD_SHOTS,'back-focus.png')});
        await page.evaluate(()=>{doAct('pdd:q');doAct('pdd:answer:right');});
        const repeated=await rbEvents(page,'pdd_complete');
        await page.evaluate(()=>{menuGo('main');doAct('menu:pdd');doAct('pdd:priority');doAct('pdd:q');doAct('pdd:answer:right');});
        const immediate=await rbEvents(page,'pdd_answer');
        check('возврат через меню после подсказки не считается самостоятельным (@an-pdd-trial)',
          immediate.length===3 && !immediate[2].independent && !immediate[2].returning,JSON.stringify(immediate));
        await page.reload(); await tap('menu:pdd'); await tap('pdd:priority');
        await page.evaluate(()=>{doAct('pdd:q');doAct('pdd:answer:right');});
        const answers=await rbEvents(page,'pdd_answer');
        check('проверка при повторном визите (@an-pdd-trial)',repeated.length===1 && answers.length===1
          && answers[0].returning===1 && answers[0].independent===1 && answers[0].answer==='right',JSON.stringify(answers));
      }
      if(flow==='login'||flow==='cancel') check('возврат после перенаправления (@acct-pdd-return)',ok,JSON.stringify({flow,state}));
      else check('отказ возвращает прежний экран (@acct-pdd-back)',ok,JSON.stringify({flow,state}));
    }finally{ release?.(); await ctx.close(); }
  }
  for(const flow of ['guest','free','back','login','buy','cancel','owner','restore','late','denied','closed','popup','switch','tamper','refused','promo','offline','frame','restart','legacy','oldpaid','lost','events']) await pddJourney(flow);
  {
    const { ctx, page, apiCalls, errors } = await openGame({ auth, protectedBuild, api: mockApi({}) });
    await page.locator('[data-act="play"]').click();
    const route = [];
    let resumed = null;
    for (let step = 0; step < 16; step++) {
      const before = await page.evaluate(() => ({ li: game.li, wall: !!ovCard.querySelector('.paywall') }));
      if (before.wall) break;
      route.push(before.li);
      await page.evaluate(() => { game.hits = 0; game.t = 20; win(); });
      const next = page.locator(step === 9 ? '#overlay [data-act="premium-info"]' : '#overlay [data-act="next"]');
      if (!await next.isVisible()) break;
      await next.click();
      if (step === 3) {
        const li = await page.evaluate(() => game.li);
        await page.reload();
        await page.locator('[data-act="play"]').click();
        resumed = { before: li, after: await page.evaluate(() => game.li) };
      }
    }
    const finish = await page.evaluate(() => ({ wall: !!ovCard.querySelector('.paywall'), target: paywallLi,
      passed: LEVELS.slice(0, 10).filter(l => progPassed(l.name)).length }));
    const expected = [6, 9, 1, 8, 0, 2, 3, 4, 5, 7];
    check('после десяти зачётов общее предложение открывается только по выбору игрока (@acct-free-course-once)',
      JSON.stringify(route) === JSON.stringify(expected) && new Set(route).size === 10 && finish.passed === 10
        && finish.wall && (finish.target == null || finish.target < 0) && !apiCalls.some(c => c.path.startsWith('/premium/'))
        && !realErrors(errors).length,
      JSON.stringify({ route: route.map(i => i + 1), finish, errors: realErrors(errors) }));
    await page.evaluate(() => localStorage.setItem('trainer_last', LEVELS[7].name));
    await page.reload();
    await page.locator('[data-act="play"]').click();
    const returned = await page.evaluate(() => ({ wall: !!ovCard.querySelector('.paywall'), target: paywallLi }));
    check('перезагрузка продолжает непройденное, после десяти зачётов «Играть» ведёт к Премиуму (@acct-free-course-resume)',
      resumed?.before === 0 && resumed.after === 0 && returned.wall && returned.target === 10,
      JSON.stringify({ resumed, returned }));
    await page.keyboard.press('Escape');
    await page.evaluate(() => localStorage.removeItem('trainer_last'));
    await page.reload();
    await page.locator('[data-act="play"]').click();
    const afterDecline = await page.evaluate(() => menu.scr === 'levels' && !ovCard.querySelector('.paywall'));
    if (afterDecline) {
      await page.evaluate(() => doAct('tab:' + levelTab(10)));
      await page.locator('.lvcard[data-lvl="10"]').click();
    }
    const noLast = await page.evaluate(() => ({ wall: !!ovCard.querySelector('.paywall'), target: paywallLi }));
    check('после отказа доступны бесплатные заезды и осознанный выбор № 11 (@acct-free-course-synced)',
      afterDecline && noLast.wall && noLast.target === 10, JSON.stringify({ afterDecline, noLast }));
    await page.evaluate(() => menuGo('levels', levelTab(6)));
    await page.locator('.lvcard[data-lvl="6"]').click();
    const picked = await page.evaluate(() => ({ li: game.li, passed: progPassed(LEVELS[6].name), wall: !!ovCard.querySelector('.paywall') }));
    await page.evaluate(() => { game.hits = 0; game.t = 20; win(); });
    await page.locator('#overlay [data-act="again"]').click();
    const retried = await page.evaluate(() => ({ li: game.li, done: game.done, wall: !!ovCard.querySelector('.paywall') }));
    check('пройденный бесплатный уровень можно выбрать вручную и повторить через «Заново» (@acct-free-course-repeat)',
      picked.li === 6 && picked.passed && !picked.wall && retried.li === 6 && !retried.done && !retried.wall,
      JSON.stringify({ picked, retried }));
    await ctx.close();
  }
  {
    const st = { paymentAccess: 'public', ent: [{ product: 'premium' }], protectedScript: protectedBuild.script };
    const { ctx, page, apiCalls } = await openGame({ auth, protectedBuild, api: mockApi(st), storage: LOGGED });
    await page.waitForFunction(() => entitled('premium'));
    await page.evaluate(() => {
      localStorage.setItem('trainer_progress', JSON.stringify(Object.fromEntries(LEVELS.slice(0, 10)
        .filter((l, i) => i !== 7).map(l => [l.name, { n: 1, passed: 1, clean: 1, best: 20 }]))));
      openLevel(7, 'pick'); game.hits = 0; game.t = 20; win();
    });
    await page.locator('#overlay [data-act="next"]').click();
    await page.waitForFunction(() => game.li !== 7, null, { timeout: 10_000 }).catch(() => {});
    const paidNext = await page.evaluate(() => ({ li: game.li, wall: !!ovCard.querySelector('.paywall'),
      build: typeof LEVELS[10].build }));
    check('Премиум после десятого бесплатного зачёта запускает уровень 11 с сервера (@acct-free-course-premium)',
      paidNext.li === 10 && !paidNext.wall && paidNext.build === 'function'
        && apiCalls.filter(c => c.path === '/premium/levels/test').length === 1
        && (await rbEvents(page, 'premium_prompt_view')).length === 0,
      JSON.stringify({ ...paidNext, privateRequests: apiCalls.filter(c => c.path.startsWith('/premium/')).length }));
    await page.evaluate(() => openLevel(26, 'practice', 'practice'));
    await page.waitForFunction(() => game.li === 26 && level.practice);
    await page.evaluate(() => {
      localStorage.setItem('trainer_progress', JSON.stringify(Object.fromEntries(LEVELS.filter(l => !l.custom)
        .map(l => [l.name, { n: 1, passed: 1, clean: 1, best: 20 }]))));
      showOv(practiceResultHTML(true));
    });
    await page.locator('#overlay [data-act="next"]').click();
    await page.waitForFunction(() => game.li !== 26, null, { timeout: 10_000 }).catch(() => {});
    const practiceNext = await page.evaluate(() => ({ li: game.li, practice: !!level.practice }));
    check('практика переходит к следующему уроку даже при зачтённой учёбе (@acct-practice-next-order)',
      practiceNext.li === 27 && practiceNext.practice, JSON.stringify(practiceNext));
    await page.evaluate(() => {
      LEVELS.push(Object.assign({}, LEVELS[0], { custom: true, name: 'Проверка пользовательского уровня' }));
      openLevel(LEVELS.length - 1, 'pick'); game.hits = 0; game.t = 20; win();
    });
    await page.locator('#overlay [data-act="next"]').click();
    const customNext = await page.evaluate(() => ({ name: $('lvlName').textContent, wall: !!ovCard.querySelector('.paywall') }));
    check('после последнего пользовательского уровня сохраняется переход к первому (@acct-custom-next-order)',
      customNext.name === '1 · Заезд в карман под 45°' && !customNext.wall, JSON.stringify(customNext));
    await ctx.close();
  }
  {
    const st = { paymentAccess: 'public', protectedScript: protectedBuild.script };
    const mock = mockApi(st);
    let statusSeen = false, fail = true;
    const api = async call => {
      if (call.path.startsWith('/pay/status')) statusSeen = true;
      if (statusSeen && call.path === '/me' && fail) return { offline: true };
      return mock(call);
    };
    const { ctx, page, apiCalls } = await premiumGame(st, { protectedBuild, api });
    await practiceOffer(page);
    await Promise.all([page.waitForURL(/auth\.robokassa\.ru/), page.locator('[data-act="pay-buy"]').click()]);
    st.ent = [{ product: 'premium' }];
    st.paid = true;
    await page.goto(PAGE + '?InvId=777');
    await page.waitForFunction(() => payScreen?.pending && !payAction);
    const retry = page.locator('[data-act="pay-restore"]');
    const ready = await retry.isVisible() && await retry.isEnabled()
      && !await page.locator('[data-act="pay-buy"],[data-act="promo-open"]').count();
    const before = (await rbEvents(page, 'purchase_ok')).length;
    if (ready) {
      await retry.click();
      await page.waitForFunction(() => !payAction);
      fail = false;
      await retry.click();
      await page.waitForFunction(() => level.practice && game.li === 22);
    }
    const receipts = await rbEvents(page, 'purchase_ok');
    check('после обрыва связи можно подтвердить тот же счёт и открыть практику (@acct-premium-paid-retry)',
      ready && !before && receipts.length === 1 && receipts[0].via === 'practice' && receipts[0].li === 23
        && st.creates === 1 && apiCalls.filter(c => c.path === '/premium/levels/test').length === 1,
      JSON.stringify({ ready, before, receipts, creates: st.creates }));
    await ctx.close();
  }
  for (const mode of ['pwa', 'redirect', 'waiting', 'other', 'early', 'early-other']) {
    const early = mode.startsWith('early');
    const other = mode.endsWith('other');
    const st = { paymentAccess: 'public', paid: true, protectedScript: protectedBuild.script };
    const mock = mockApi(st);
    let returned = false, offline = true;
    const api = call => {
      if (call.path.startsWith('/pay/status')) returned = true;
      if (returned && call.path === '/me' && offline) return { offline: true };
      return mock(call);
    };
    const { ctx, page, apiCalls } = await premiumGame(st, { protectedBuild, api,
      init: mode === 'pwa' ? () => Object.defineProperty(navigator, 'standalone', { value: true }) : null });
    await practiceOffer(page);
    await Promise.all([page.waitForURL(/auth\.robokassa\.ru/), page.locator('[data-act="pay-buy"]').click()]);
    st.refreshDead = early;
    await page.goto(PAGE + '?InvId=777');
    if (!early) {
      await page.waitForFunction(() => payScreen?.pending && !payAction);
      st.refreshDead = true;
      await page.evaluate(() => { acctAccessExp = 0; });
      await page.locator('[data-act="pay-restore"]').click();
    }
    await page.waitForFunction(() => !acct);
    offline = false;
    st.refreshDead = false;
    if (mode !== 'waiting') st.ent = [{ product: 'premium' }];
    if (other) st.accountId = 'other';
    if (!await page.locator('.paywall [data-act="auth:vk"]').isVisible()) {
      check('при истечении входа на возврате из кассы можно продолжить проверку (@acct-premium-paid-reauth)',
        false, JSON.stringify({ mode, returned }));
      await ctx.close();
      continue;
    }
    await page.locator('[data-act="auth:vk"]').click();
    if (mode !== 'pwa') {
      await page.waitForURL(/id\.vk\.ru/);
      await page.goto(PAGE + '#auth=SID_' + 'a'.repeat(30));
    }
    await page.waitForFunction(() => !!acct && !authWait && !syncBusy && !payAction);
    const opened = !other && mode !== 'waiting';
    if (opened) await page.waitForFunction(() => game.li === 22, null, { timeout: 1800 }).catch(() => {});
    const state = await page.evaluate(() => ({ practice: !!level.practice && game.li === 22,
      buy: !!ovCard.querySelector('[data-act="pay-buy"]'), retry: !!ovCard.querySelector('[data-act="pay-restore"]') }));
    const receipts = await rbEvents(page, 'purchase_ok');
    const statuses = apiCalls.filter(c => c.path === '/pay/status?inv=777').length;
    check('после нового входа проверяется прежний счёт только его владельца (@acct-premium-paid-reauth)',
      !state.buy && state.practice === opened && state.retry === (mode === 'waiting') && st.creates === 1
        && statuses === Number(!early) + Number(!other) && receipts.length === +opened
        && (!opened || (receipts[0].via === 'practice' && receipts[0].li === 23)),
      JSON.stringify({ mode, state, statuses, receipts }));
    await ctx.close();
  }
  for (const during of [false, true]) {
    const st = { paymentAccess: 'public', ent: [{ product: 'premium' }], protectedScript: protectedBuild.script };
    const delayed = delayedAccount(st);
    const { ctx, page, apiCalls } = await premiumGame(st, { protectedBuild, api: delayed.api });
    const other = await ctx.newPage();
    await other.goto(PAGE);
    await other.waitForFunction(() => premiumHas() && !syncBusy);
    await page.evaluate(() => menuGo('levels', 'city'));
    const practice = page.locator('[data-act="practice:22"]').first();
    const gate = during && delayed.pause('/premium/levels/test');
    if (during) {
      await practice.click();
      await gate.requested;
    }
    await other.evaluate(() => authLogout());
    if (during) {
      st.accountId = 'other';
      await other.evaluate(async () => authClaimed('vk', await apiRaw('/auth/claim', 'POST', {})));
      await other.waitForFunction(() => acct?.id === 'other' && !syncBusy);
      gate.release();
    } else await practice.click();
    await page.waitForFunction(() => !acct, null, { timeout: 1500 }).catch(() => {});
    const result = await page.evaluate(() => ({
      user: authRead()?.acct.id || null, locked: levelLocked(22), message: ovCard.innerText.includes('Аккаунт изменился'),
      launched: game.li === 22
    }));
    const loads = apiCalls.filter(c => c.path === '/premium/levels/test').length;
    check('смена профиля обновляет экран до загрузки и во время неё (@acct-premium-stale-lesson)',
      result.user === (during ? 'other' : null) && result.locked && result.message && !result.launched && loads === +during,
      JSON.stringify({ during, loads, result }));
    await ctx.close();
  }
  for (const pwa of [true, false]) for (const same of [true, false]) {
    const st = { paymentAccess: 'public', protectedScript: protectedBuild.script };
    const { ctx, page, apiCalls } = await premiumGame(st, { protectedBuild,
      init: pwa ? () => Object.defineProperty(navigator, 'standalone', { value: true }) : null });
    await practiceOffer(page);
    await page.evaluate(() => { acctAccessExp = 0; });
    st.refreshDead = true;
    await page.locator('[data-act="pay-restore"]').click();
    await page.waitForFunction(() => !acct);
    st.refreshDead = false;
    st.ent = [{ product: 'premium' }];
    if (!same) st.accountId = 'other';
    await page.locator('[data-act="auth:vk"]').click();
    if (!pwa) {
      await page.waitForURL(/id\.vk\.ru/);
      await page.goto(PAGE + '#auth=SID_' + 'a'.repeat(30));
    }
    await page.waitForFunction(() => premiumHas() && !authWait && !syncBusy);
    if (same) await page.waitForFunction(() => game.li === 22, null, { timeout: 1600 }).catch(() => {});
    const state = await page.evaluate(() => ({ practice: !!level.practice && game.li === 22, wall: !!payScreen }));
    const starts = (await rbEvents(page, 'level_start')).filter(e => e.li === 23).length;
    const loads = apiCalls.filter(c => c.path === '/premium/levels/test').length;
    check('после истечения входа практика возвращается только владельцу (@acct-premium-expired-intent)',
      state.practice === same && !state.wall && starts === +same && loads === +same && !st.creates,
      JSON.stringify({ same, pwa, state, starts, loads }));
    await ctx.close();
  }
  for (const count of [1, 5, 10]) {
    const { ctx, page } = await openGame({ auth, protectedBuild, api: mockApi({}) });
    await finishFree(page, count);
    if (count === 1) await page.evaluate(() => menuGo('main'));
    await page.locator('[data-act="premium-info"]').waitFor();
    const other = await ctx.newPage();
    await other.goto(PAGE);
    await practiceOffer(other);
    await other.locator('[data-act="pay-close"]').click();
    await page.bringToFront();
    const removed = await page.locator('[data-act="premium-info"]').waitFor({ state: 'detached', timeout: 1200 })
      .then(() => true, () => false);
    const events = await premiumEvents(page);
    const next = count === 1 ? 'play' : count === 5 ? 'next' : 'free-list';
    await page.locator('[data-act="' + next + '"]').click();
    const free = await page.evaluate(n => !payScreen && (n === 10 ? menu.scr === 'levels' : levelNumber(game.li) === n + 1), count);
    check('отказ в соседней вкладке убирает приглашение, бесплатная игра продолжается (@acct-premium-dismiss-tab)',
      removed && free && events.length === 1 && events[0].name === 'premium_prompt_view',
      JSON.stringify({ count, removed, free, events }));
    await ctx.close();
  }
  const guest = await openGame({ auth, protectedBuild, api: mockApi({}), storage: { pz_grand: '1' } });
  const guestState = await guest.page.evaluate(() => {
    loadLevel(10);
    openLevel(10, 'pick');
    return { li: game.li, locked: levelLocked(10), stub: LEVELS[10].premiumStub, demo: !!DEMOS[10] };
  });
  const guestRequests = guest.apiCalls.filter(c => c.path.startsWith('/premium/')).length;
  const guestPurchase = await guest.page.evaluate(() => ({
    lead: document.querySelector('#overlay .acctlead')?.textContent,
    login: document.querySelectorAll('#overlay .acctbtns button').length,
    buy: !!document.querySelector('#overlay [data-act="pay-buy"]')
  }));
  check('гость защищённой сборки видит приглашение войти для покупки (@acct-premium-protected-guest-copy)',
    /Чтобы купить, войди/.test(guestPurchase.lead) && guestPurchase.login === 2 && !guestPurchase.buy,
    JSON.stringify(guestPurchase));
  await guest.ctx.close();
  const st = { ent: [{ product: 'premium' }], protectedScript: protectedBuild.script };
  const { ctx, page, apiCalls, errors } = await openGame({ auth, protectedBuild, api: mockApi(st), storage: LOGGED });
  await page.waitForFunction(() => entitled('premium'));
  let release;
  st.protectedWait = new Promise(resolve => { release = resolve; });
  await page.evaluate(() => {
    const open = openPremiumLevel;
    openPremiumLevel = (...args) => { window.pendingPremiumOpen = open(...args); };
    menuGo('main');
    menuGo('levels', levelTab(10));
  });
  const requested = page.waitForRequest(r => r.url().endsWith('/premium/levels/test'));
  await page.locator('.lvcard[data-lvl="10"]').click();
  await requested;
  await page.keyboard.press('Escape');
  release();
  await page.evaluate(() => window.pendingPremiumOpen);
  const afterBack = await page.evaluate(() => ({ screen: menu.scr, li: game.li, stub: LEVELS[10].premiumStub }));
  check('поздний ответ на загрузку платного уровня не возвращает игрока из меню (@acct-premium-cancel-open)',
    afterBack.screen === 'main' && afterBack.li === 0 && afterBack.stub, JSON.stringify(afterBack));
  const requestsAfterBack = apiCalls.length;
  await page.evaluate(() => openLevel(10, 'pick'));
  await page.waitForFunction(() => game.li === 10);
  const paid = await page.evaluate(() => ({ build: typeof LEVELS[10].build, demo: !!DEMOS[10], canBuy: canBuyPremium() }));
  await page.evaluate(() => openLevel(26, 'practice', 'practice'));
  await page.waitForFunction(() => game.li === 26 && level.practice);
  await page.evaluate(() => openLevel(31, 'exam'));
  await page.waitForFunction(() => game.li === 31 && !!exam);
  st.ent = [];
  await page.evaluate(() => openLevel(10, 'pick'));
  await page.waitForFunction(() => game.li === 0 && LEVELS[10].premiumStub && !!document.querySelector('#overlay .paywall'));
  const paidCalls = apiCalls.slice(requestsAfterBack).filter(c => c.path === '/premium/levels/test');
  check('платные уровни отсутствуют в публичном HTML, запуск и отзыв права проходят через API под CSP (@acct-premium-server-content)',
    guestState.li === 0 && guestState.locked && guestState.stub && !guestState.demo && guestRequests === 0
      && paid.build === 'function' && paid.demo && !paid.canBuy && paidCalls.length === 4
      && paidCalls.every(c => /^Bearer /.test(c.auth)) && !errors.some(e => /Content Security Policy|pageerror:/.test(e)),
    JSON.stringify({ guestState, guestRequests, paid, paidCalls: paidCalls.length, errors }));
  const closed = await page.evaluate(async () => {
    await authMe();
    await payStart('premium');
    return { buy: !!document.querySelector('#overlay [data-act="pay-buy"]'), locked: levelLocked(10) };
  });
  check('защищённая сборка сохраняет запрет покупки при закрытых продажах (@acct-premium-protected-closed)',
    closed.locked && !closed.buy && !apiCalls.some(c => c.path === '/pay/create'), JSON.stringify(closed));
  st.paymentAccess = 'public';
  const publicState = await page.evaluate(async () => {
    await authMe();
    menuGo('settings', 'premium');
    const settingsBuy = !!document.querySelector('#overlay [data-act="pay-buy"]');
    openLevel(10, 'pick');
    return { settingsBuy, payOn: PAY_ON, protected: !!window.PREMIUM_WEB, forced: !!window.PREMIUM_FORCE,
      access: acctPaymentAccess, entitled: entitled('premium') };
  });
  const buy = page.locator('#overlay [data-act="pay-buy"]');
  const canBuy = await buy.isVisible() && await page.locator('.paywall').isVisible()
    && await page.evaluate(() => paywallLi === 10);
  let back = null;
  if (canBuy) {
    await Promise.all([page.waitForURL(/auth\.robokassa\.ru/), buy.click()]);
  }
  const creates = apiCalls.filter(c => c.path === '/pay/create');
  const went = /auth\.robokassa\.ru/.test(page.url());
  check('обычный аккаунт в защищённой сборке начинает публичную покупку без тестового флага (@acct-premium-public-checkout)',
    !publicState.payOn && publicState.protected && !publicState.forced && publicState.access === 'public'
      && !publicState.entitled && publicState.settingsBuy && canBuy && went && creates.length === 1
      && creates[0].body.product === 'premium' && /^Bearer /.test(creates[0].auth),
    JSON.stringify({ publicState, canBuy, went, creates: creates.length }));
  const requestsBeforeReturn = apiCalls.length;
  if (went) {
    st.paid = true;
    st.ent = [{ product: 'premium', expires_at: null }];
    await page.goto(PAGE + '?OutSum=149.00&InvId=777&SignatureValue=abc&IsTest=1&Shp_product=premium');
    await page.waitForFunction(() => game.li === 10 && !LEVELS[10].premiumStub, null, { timeout: 5000 });
    back = await page.evaluate(() => ({ li: game.li, entitled: entitled('premium'), search: location.search,
      build: typeof LEVELS[10].build, overlay: document.getElementById('overlay').style.display }));
  }
  const returnedCalls = apiCalls.slice(requestsBeforeReturn);
  const privateCalls = returnedCalls.filter(c => c.path === '/premium/levels/test');
  const purchaseOk = went ? await rbEvents(page, 'purchase_ok') : [];
  check('после оплаты обычный аккаунт получает право и запускает платный уровень под CSP (@acct-premium-public-return)',
    back?.li === 10 && back.entitled && back.search === '' && back.build === 'function' && back.overlay === 'none'
      && privateCalls.length === 1 && /^Bearer /.test(privateCalls[0].auth) && returnedCalls.some(c => c.path === '/me')
      && purchaseOk.length === 1 && !errors.some(e => /Content Security Policy|pageerror:/.test(e)),
    JSON.stringify({ back, privateCalls: privateCalls.length, purchaseOk: purchaseOk.length, errors }));
  await ctx.close();
}

/* покупка: только вошедший; «Купить» → /pay/create → форма Robokassa; возврат с InvId → статус → /me → уровень открыт */
{
  const st = { paymentAccess: 'owner' };
  const { ctx, page, apiCalls } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: LOGGED });
  await page.waitForFunction(() => premiumOn());
  await page.evaluate((fault) => { if (fault === 'premiumlogin') window.__acct = acct; doAct('start'); openLevel(12, 'pick'); }, FAULT);
  const pay = await page.evaluate(() => ({ buy: !!document.querySelector('#overlay [data-act="pay-buy"]'), restore: !!document.querySelector('#overlay [data-act="pay-restore"]') }));
  await Promise.all([page.waitForURL(/auth\.robokassa\.ru/, { timeout: 5000 }).catch(() => null), page.evaluate(() => document.querySelector('#overlay [data-act="pay-buy"]').click())]);
  const went = page.url();
  const create = apiCalls.find((c) => c.path === '/pay/create');
  st.paid = true; st.ent = [{ product: 'premium', expires_at: null }];
  await page.goto(PAGE + '?OutSum=149.00&InvId=777&SignatureValue=abc&IsTest=1&Shp_product=premium');
  await page.waitForTimeout(1500);
  const back = await page.evaluate(() => ({ li: game.li, url: location.search, ov: document.getElementById('overlay').style.display, prem: entitled('premium') }));
  const ok = await rbEvents(page, 'purchase_ok');
  check('покупка: «Купить за 149 ₽» у вошедшего ведёт на форму Robokassa, возврат с InvId открывает уровень, адрес очищен (@acct-premium-buy)',
    pay.buy && pay.restore && /auth\.robokassa\.ru/.test(went) && create && /^Bearer /.test(create.auth) && create.body.product === 'premium'
      && back.prem && back.li === 12 && back.url === '' && ok.length === 1, JSON.stringify({ pay, went: went.slice(0, 60), create: !!create, back, ok: ok.length }));
  await ctx.close();
}
/* без аккаунта купить нельзя: у гостя нет «Купить», а payStart без входа на сервис не ходит */
{
  const st = {};
  const { ctx, page, apiCalls } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), premium: true });
  const r = await page.evaluate(async (fault) => { doAct('start'); openLevel(12, 'pick');
    if (fault === 'premiumlogin') { acct = { id: 'x', name: 'x', provider: 'vk', ent: [] }; acctPaymentAccess = 'public'; }
    await payStart('premium'); return { buy: !!document.querySelector('#overlay [data-act="pay-buy"]'), login: document.querySelectorAll('#overlay .acctbtns button').length }; }, FAULT);
  const creates = apiCalls.filter((c) => c.path === '/pay/create').length;
  check('гость не может купить: «Купить» нет, вход на месте, запроса оплаты нет (@acct-premium-login-first)', !r.buy && r.login === 2 && creates === 0, JSON.stringify({ ...r, creates }));
  await ctx.close();
}
/* промокод: ссылка ?promo= подставляет код и открывает вкладку; гостю — вход; вошедшему — ответ сервера; ошибки — текстом */
{
  const st = { promo: { VK2026: { tag: 'vk' }, OLD: { status: 410, error: 'promo-expired' } } };
  const { ctx, page } = await openGame({ auth: ['vk', 'yandex'], api: mockApi(st), storage: LOGGED, premium: true });
  await page.goto(PAGE + '?promo=vk2026'); await page.waitForTimeout(700);
  const link = await page.evaluate(() => ({ tab: menu.scr === 'settings' && menu.tab === 'premium', val: (document.getElementById('promoInput') || {}).value, url: location.search }));
  await page.evaluate(() => { document.getElementById('promoInput').value = 'old'; doAct('promo-go'); });
  await page.waitForTimeout(400);
  const bad = await page.evaluate(() => document.getElementById('overlay').textContent);
  await page.evaluate((fault) => { if (fault === 'promo') window.promoRedeem = () => {}; document.getElementById('promoInput').value = 'VK2026'; doAct('promo-go'); }, FAULT);
  await page.waitForTimeout(500);
  const good = await page.evaluate(() => ({ text: document.getElementById('overlay').textContent, prem: entitled('premium'), lock: levelLocked(20) }));
  const ev = await rbEvents(page, 'promo_redeem');
  check('промокод: ссылка ?promo= открывает «Премиум» с кодом, ошибка — текстом, верный код открывает премиум, событие с меткой (@acct-promo-redeem)',
    link.tab && link.val === 'VK2026' && link.url === '' && /Срок этого промокода закончился/.test(bad) && good.prem && !good.lock
      && /Премиум активен/.test(good.text) && ev.length === 1 && ev[0].tag === 'vk' && (st.redeems || []).join(',') === 'OLD,VK2026',
    JSON.stringify({ link, bad: /Срок/.test(bad), good: { prem: good.prem, lock: good.lock }, ev, redeems: st.redeems }));
  await ctx.close();
}

{
  const st={};
  const {ctx,page,apiCalls}=await openGame({auth:['vk','yandex'],api:mockApi(st),storage:{...LOGGED,trainer_progress:JSON.stringify({__novice_returns_v1:{l7:1,l9:2}})}});
  await page.waitForTimeout(800);
  const name=await page.evaluate(()=>LEVELS[6].name);
  st.server={[name]:{n:1,clean:1,best:31.4,bestHits:0}};
  const r=await page.evaluate(async name=>{
    await syncNow('test');await syncNow('test');
    return [progPassed(name),progOf(name)?.n,progOf(name)?.best,progOf(name)?.clean,profStats().passed,progOf(LEVELS[8].name)?.n];
  },name);
  const puts=apiCalls.filter(c=>c.path==='/progress');
  const data=puts.at(-1)?.body.data;
  check('обмен не удваивает зачёт после возврата (@acct-novice-sync)',r.join(',')==='true,2,31.4,1,2,2' && data?.__novice_returns_v1?.l9===2 &&
    data?.__novice_returns_v1?.l7===1 && data[name]?.n===1,JSON.stringify(r));
  await ctx.close();
}

async function legacyPage(ctx,legacy){
  const old=await ctx.newPage();
  if(legacy){
    const body=fs.readFileSync(legacy,'utf8').replace('</head>','<script>window.AUTH_PROVIDERS=["vk"]</script></head>');
    await old.route(PAGE,r=>r.fulfill({contentType:'text/html',body}));
  }
  await old.goto(PAGE);
  return old;
}

const returnCases=[
  {li:8,key:'l9',legacy:process.env.DRIVE_LEGACY,code:'@acct-garage-legacy-login'},
  {li:0,key:'l1',legacy:process.env.PARALLEL_LEGACY,code:'@acct-parallel-legacy-login'}
];
for(const {li,key,legacy} of returnCases){
  const {ctx,page,apiCalls}=await openGame({auth:['vk','yandex'],api:mockApi({}),storage:LOGGED});
  await page.waitForFunction(()=>acct && !syncBusy);
  const old=await legacyPage(ctx,legacy);
  await old.waitForFunction(()=>acct && !syncBusy);
  await page.evaluate(li=>{ loadLevel(li); hideOv(); game.restores=1; win(); },li);
  await old.waitForFunction(key=>JSON.parse(localStorage.getItem(PROG_KEY))?.[RETURNS_KEY]?.[key]===1,key);
  const lost=await old.evaluate(({key,real})=>{
    if(real) progAdd(LEVELS[6].name,21,0);
    else {
      const data=JSON.parse(localStorage.getItem(PROG_KEY));
      delete data[RETURNS_KEY];
      localStorage.setItem(PROG_KEY,JSON.stringify(data));
    }
    return !JSON.parse(localStorage.getItem(PROG_KEY))[RETURNS_KEY]?.[key];
  },{key,real:!!legacy});
  if(lost) await page.waitForFunction(key=>!JSON.parse(localStorage.getItem(PROG_KEY))?.[RETURNS_KEY]?.[key],key);
  const local=await page.evaluate(async()=>{
    const owner=acct.id;
    acct.id='other';
    const leaked=!!progOf(level.def.name);
    acct.id=owner;
    const count=progOf(level.def.name)?.returns;
    await syncNow('test');
    return [leaked,count];
  });
  const put=apiCalls.filter(c=>c.path==='/progress').at(-1);
  check('запись из старой вкладки до первого обмена (@acct-novice-sync)',
    lost && !local[0] && local[1]===1 && put?.body.data.__novice_returns_v1?.[key]===1,JSON.stringify({key,lost,local}));
  await ctx.close();
}

for(const {li,key,legacy} of returnCases){
  const st={server:{__novice_returns_v1:{[key]:2}}};
  const {ctx,page,apiCalls}=await openGame({auth:['vk'],api:mockApi(st),storage:LOGGED});
  await page.waitForFunction(()=>acct && !syncBusy);
  const old=await legacyPage(ctx,legacy);
  await old.waitForFunction(()=>acct && !syncBusy);
  await page.evaluate(li=>{ loadLevel(li); hideOv(); game.restores=1; },li);
  await old.evaluate(real=>{
    if(real) progAdd(LEVELS[6].name,21,0);
    else localStorage.setItem(PROG_KEY,'{}');
  },!!legacy);
  await page.waitForFunction(key=>!JSON.parse(localStorage.getItem(PROG_KEY))[RETURNS_KEY]?.[key],key);
  const result=await page.evaluate(async()=>{
    win();
    const count=game.prog?.returns;
    await syncNow('test');
    localStorage.removeItem(PROG_KEY);
    progAll();
    localStorage.setItem(PROG_KEY,'{}');
    return {count,reset:!progOf(level.def.name)};
  });
  const sent=apiCalls.filter(c=>c.path==='/progress').at(-1)?.body.data.__novice_returns_v1?.[key];
  check('подтверждённые зачёты не теряются при записи в старой вкладке (@acct-parking-legacy-count)',
    result.count===3 && sent===3 && result.reset,JSON.stringify({key,sent,...result}));
  await ctx.close();
}

async function legacyReturnLogin({li,key,legacy,code},switchUser,during=false){
  const st={};
  const {ctx,page,apiCalls}=await openGame({auth:['vk'],api:mockApi(st)});
  const old=await legacyPage(ctx,legacy);
  async function login(id){
    st.accountId=id;
    if(legacy){
      await old.evaluate(async()=>{
        if(acct) await authLogout();
        authClaimed('vk',await apiRaw('/auth/claim','POST',{}));
      });
      await old.waitForFunction(id=>acct?.id===id && !syncBusy,id);
    }else{
      await old.evaluate(id=>{
        localStorage.removeItem(AUTH_KEY);
        localStorage.setItem(AUTH_KEY,JSON.stringify({acct:{id},refresh:'stub'}));
        localStorage.setItem(PROG_KEY,'{}');
      },id);
    }
    await page.waitForFunction(({id,key})=>authRead()?.acct.id===id &&
      localStorage.getItem(PROG_KEY)!==null && !JSON.parse(localStorage.getItem(PROG_KEY))[RETURNS_KEY]?.[key],{id,key});
  }
  async function reload(){
    const start=apiCalls.length;
    await page.reload();
    await page.waitForFunction(id=>acct?.id===id && !syncBusy,st.accountId);
    const local=await page.evaluate(({li,key})=>({
      result:progOf(LEVELS[li].name),
      guest:localStorage.getItem('pz_guest_'+key),
      pending:Object.keys(localStorage).filter(k=>k.startsWith('pz_pending_'+key+':'))
    }),{li,key});
    const put=apiCalls.slice(start).find(c=>c.path==='/progress' && c.method==='PUT');
    return {local,sent:put?.body.data.__novice_returns_v1?.[key],hasPut:!!put};
  }
  const name=await page.evaluate(li=>{
    loadLevel(li); hideOv(); game.restores=2;
    return level.def.name;
  },li);
  if(during){
    await login('owner');
    if(switchUser) await login('other');
    await page.evaluate(()=>win());
    await old.evaluate(real=>{
      if(real) progAdd(LEVELS[6].name,21,0);
      else localStorage.setItem(PROG_KEY,'{}');
    },!!legacy);
  }else{
    await page.evaluate(()=>win());
    await old.waitForFunction(key=>JSON.parse(localStorage.getItem(PROG_KEY))?.[RETURNS_KEY]?.[key]===1,key);
    await login('owner');
  }
  if(switchUser){
    if(!during) await login('other');
    const other=await reload();
    check('при смене аккаунта в старой вкладке другой игрок не получает зачёт ('+code+')',
      other.hasPut && !other.sent && !other.local.result, JSON.stringify(other));
    await page.evaluate(async li=>{
      loadLevel(li); hideOv(); game.restores=1; win();
      await syncNow('progress');
    },li);
    const own=apiCalls.filter(c=>c.path==='/progress' && c.method==='PUT').at(-1);
    check('второй игрок подтвердил свой зачёт ('+code+')',
      own?.body.data.__novice_returns_v1?.[key]===1);
    await login('owner');
  }
  st.server={[name]:{n:1,clean:1,best:31.4,bestHits:0}};
  const {sent,local}=await reload();
  const result=local.result;
  check('вход на прежней версии сохраняет гостевой зачёт и рекорд ('+code+')',
    sent===1 && result?.returns===1 && result.n===2 && result.clean===1 && result.best===31.4 && result.bestHits===0 &&
    local.guest===null && local.pending.length===0, JSON.stringify({during,switchUser,sent,local}));
  await ctx.close();
}
for(const test of returnCases){
  await legacyReturnLogin(test,false);
  await legacyReturnLogin(test,true);
  await legacyReturnLogin(test,false,true);
  await legacyReturnLogin(test,true,true);
}

for(const {li,key,legacy} of returnCases){
  for(const mode of ['switch','offline','reset']){
    const st={}, api=mockApi(st);
    let offline=mode!=='switch';
    const {ctx,page,apiCalls}=await openGame({auth:['vk'],api:c=>offline && c.path==='/progress'?{offline:true}:api(c)});
    const old=await legacyPage(ctx,legacy);
    async function login(tab,id){
      st.accountId=id;
      const start=apiCalls.length;
      await tab.evaluate(async()=>authClaimed('vk',await apiRaw('/auth/claim','POST',{})));
      await tab.waitForFunction(id=>acct?.id===id && !syncBusy,id);
      const put=apiCalls.slice(start).find(c=>c.path==='/progress' && c.method==='PUT');
      return {sent:put?.body.data.__novice_returns_v1?.[key],hasPut:!!put};
    }
    await page.evaluate(li=>{ openLevel(li,'pick'); game.restores=1; },li);
    const initial=await login(old,'owner');
    await page.waitForFunction(()=>game.returnOwner==='owner');
    if(offline) await old.evaluate(()=>authLogout());
    const finish=await page.evaluate(key=>{
      const first=localStorage.getItem(PROG_KEY)===null;
      win();
      return {first,count:game.prog?.returns,pending:localStorage.getItem('pz_pending_'+key+':owner')};
    },key);
    if(!offline) await old.evaluate(()=>authLogout());
    await old.close();
    if(mode==='reset') await page.evaluate(()=>localStorage.removeItem(PROG_KEY));
    await page.reload();
    if(mode==='switch'){
      const other=await login(page,'other');
      const leaked=await page.evaluate(({li,key})=>!!progOf(LEVELS[li].name) || !!localStorage.getItem('pz_confirmed_'+key+':other'),{li,key});
      check('после финиша чужой профиль не получает зачёт (@acct-parking-switch-after-win)',
        other.hasPut && !other.sent && !leaked,JSON.stringify({key,finish,other,leaked}));
      await page.evaluate(()=>authLogout());
    }
    offline=false;
    const owner=await login(page,'owner');
    const local=await page.evaluate(({li,key})=>({count:progOf(LEVELS[li].name)?.returns,
      pending:localStorage.getItem('pz_pending_'+key+':owner'),confirmed:localStorage.getItem('pz_confirmed_'+key+':owner')}),{li,key});
    const detail=JSON.stringify({key,finish,owner,local});
    const recovered=finish.count===1 && finish.pending==='1' && owner.sent===1 && local.count===1 && !local.pending && local.confirmed==='1';
    if(mode==='switch') check('первый вошедший получает свой зачёт (@acct-parking-switch-after-win)',recovered,detail);
    else if(mode==='offline') check('первый зачёт переживает отказ обмена (@acct-parking-first-offline)',
      initial.hasPut && finish.first && recovered,detail);
    else check('сброс до первого обмена очищает резерв (@acct-parking-pending-reset)',
      finish.pending==='1' && owner.hasPut && !owner.sent && !local.count && !local.pending && !local.confirmed,detail);
    await ctx.close();
  }
}

for(const resume of [false,true]){
  const {ctx,page}=await openGame({auth:['vk'],api:mockApi({}),storage:LOGGED});
  const click=act=>page.locator('#overlay [data-act="'+act+'"]:visible').first().click();
  await page.waitForFunction(()=>acct && !syncBusy);
  const id=await page.evaluate(()=>{ openLevel(PARALLEL_LEVEL,'pick'); return acct.id; });
  await page.reload();
  await page.waitForFunction(()=>acct && !syncBusy);
  if(resume){
    await click('play');
    await page.evaluate(()=>doAct('mainmenu'));
  }
  await click('menu:profile');
  await click('auth-logout');
  await click('back');
  await click('play');
  const result=await page.evaluate(id=>{
    game.restores=1;
    win();
    return {guest:!acct,li:game.li,count:game.prog?.returns,pending:localStorage.getItem('pz_pending_l1:'+id)};
  },id);
  await page.reload();
  const guest=await page.evaluate(()=>progOf(LEVELS[PARALLEL_LEVEL].name)?.returns);
  const finished=result.guest && result.li===0 && result.count===1;
  const detail=JSON.stringify({result,guest});
  if(resume) check('продолжение сохраняет владельца начатого заезда (@acct-parking-resume-owner)',
    finished && result.pending==='1' && !guest,detail);
  else check('после выхода до старта зачёт остаётся у гостя (@acct-parking-start-guest)',
    finished && !result.pending && guest===1,detail);
  await ctx.close();
}

for(const action of ['play','restart','resume']){
  for(const switched of [false,true]){
    const st={};
    const {ctx,page,apiCalls}=await openGame({auth:['vk'],api:mockApi(st),storage:LOGGED});
    const play=()=>page.locator('#overlay [data-act="play"]').click();
    await page.waitForFunction(()=>acct && !syncBusy);
    const id=await page.evaluate(()=>{ openLevel(PARALLEL_LEVEL,'pick'); return acct.id; });
    await page.reload();
    await page.waitForFunction(()=>acct && !syncBusy);
    if(action!=='play') await play();
    if(action==='resume') await page.evaluate(()=>doAct('mainmenu'));
    const attempt=await page.evaluate(()=>game.attemptId);
    const stale=action==='play' && !switched ? await legacyPage(ctx) : null;
    if(stale) await stale.waitForFunction(()=>acct && !syncBusy);
    const other=await legacyPage(ctx);
    await other.waitForFunction(()=>acct && !syncBusy);
    await other.evaluate(()=>authLogout());
    if(switched){
      st.accountId='other';
      await other.evaluate(async()=>authClaimed('vk',await apiRaw('/auth/claim','POST',{})));
      await other.waitForFunction(()=>acct?.id==='other' && !syncBusy);
    }
    await page.bringToFront();
    await page.waitForFunction(id=>(authRead()?.acct.id || null)===id,switched?'other':null);
    const start=apiCalls.length;
    if(action==='restart') await page.keyboard.press('r');
    else await play();
    const result=await page.evaluate(async id=>{
      const driving=!paused && !game.done && game.li===PARALLEL_LEVEL;
      game.restores=1;
      win();
      await syncNow('test');
      return {driving,attempt:game.attemptId,count:game.prog?.returns,
        previous:localStorage.getItem('pz_pending_l1:'+id),next:localStorage.getItem('pz_pending_l1:other'),
        guest:localStorage.getItem('pz_guest_l1'),stored:authRead()?.acct.id};
    },id);
    if(stale) await stale.evaluate(()=>syncNow('test'));
    const puts=apiCalls.slice(start).filter(c=>c.path==='/progress').length;
    await page.reload();
    await page.waitForFunction(()=>!syncBusy);
    const count=await page.evaluate(()=>progOf(LEVELS[PARALLEL_LEVEL].name)?.returns);
    const finished=result.driving && result.attempt===attempt+(action==='restart'?1:0) &&
      result.count===1 && result.stored===(switched?'other':undefined) && !puts;
    const detail=JSON.stringify({switched,result,puts,count});
    const fresh=finished && !result.previous && count===1 &&
      (switched?result.next==='1' && !result.guest:result.guest==='1' && !result.next);
    if(action==='play') check('первый старт учитывает смену игрока в другой вкладке (@acct-parking-start-other-tab)',fresh,detail);
    else if(action==='restart') check('повтор по R учитывает нового игрока (@acct-parking-restart-other-tab)',fresh,detail);
    else check('продолжение после выхода в другой вкладке сохраняет владельца (@acct-parking-resume-owner)',
      finished && result.previous==='1' && !result.next && !result.guest && !count,detail);
    await ctx.close();
  }
}

async function premiumGame(st, options = {}) {
  const test = await openGame({ auth: ['vk', 'yandex'], premium: true, api: mockApi(st), storage: LOGGED, ...options });
  if (!options.storage) await test.page.waitForFunction(() => canBuyPremium(), null, { timeout: 5000 });
  return test;
}

{
  const { ctx, page } = await premiumGame({ paymentAccess: 'public' });
  const samples = await page.evaluate(() => {
    function pricing() {
      menuGo('settings', 'premium');
      const tab = ovCard.innerText;
      openLevel(32, 'pick');
      return [tab, ovCard.innerText];
    }
    const before = pricing();
    LEVELS.push({ name: '★ Мой двор', custom: true });
    const custom = pricing();
    LEVELS.push({ name: '34 · Новый урок' });
    return [before, custom, pricing()];
  });
  const landing = fs.readFileSync(path.join(ROOT, 'landing/src/pages/index.astro'), 'utf8').replaceAll('&nbsp;', ' ');
  const price = landing.match(/<section\b[^>]*\sid="premium"[^>]*>([\s\S]*?)<\/section>/)?.[1] || '';
  const terms = text => /149\s*₽/.test(text) && /навсегда/i.test(text) && /пробк/i.test(text) && !/11[–-]32/.test(text);
  const versions = samples.map((pair, k) => pair.map(text => terms(text)
    && (k === 2 ? /11[–-]34|24\s+уров/i : /11[–-]33|23\s+уров/i).test(text)));
  check('условия на сайте и в игре учитывают пробку и только штатные уровни (@acct-premium-range)',
    versions.flat().every(Boolean) && terms(price), JSON.stringify({ versions, landing: terms(price) }));
  await ctx.close();
}

for (const [action, source, tab] of [['practice:22', 'levels', 'city'], ['exam-start', 'exam', null]]) {
  const { ctx, page } = await premiumGame({}, { storage: {}, viewport: { width: 844, height: 390 } });
  await page.evaluate(({ source, tab }) => {
    doAct('start'); menuGo('pause'); menuGo(source, tab, 'pause');
  }, { source, tab });
  const button = page.locator('#overlay [data-act="' + action + '"]');
  await button.scrollIntoViewIfNeeded();
  await button.focus();
  const scroll = () => page.evaluate(() => ovCard.querySelector('.mbody').scrollTop);
  const before = await scroll();
  await button.click();
  const close = page.getByRole('button', { name: 'Закрыть', exact: true });
  const exits = await close.isVisible() && await page.locator('[data-act="pay-free"]').isVisible();
  if (exits && source === 'exam') await close.click();
  else await page.keyboard.press('Escape');
  const back = await page.evaluate(() => ({ screen: menu.scr, tab: menu.tab, action: document.activeElement?.dataset.act }));
  const after = back.screen === source ? await scroll() : null;
  await page.keyboard.press('Escape');
  const pause = await page.evaluate(() => menu.scr === 'pause' && paused);
  check('выход возвращает фокус и прокрутку, Esc ведёт обратно в паузу (@acct-premium-return-focus)',
    exits && back.screen === source && (!tab || back.tab === tab) && back.action === action && Math.abs(before - after) <= 1 && pause,
    JSON.stringify({ action, exits, back, before, after, pause }));
  await ctx.close();
}

for (const mode of ['settings', 'practice', 'owned']) {
  const st = { paymentAccess: 'public' };
  const { ctx, page } = await premiumGame(st);
  await page.evaluate(mode => {
    menuGo('levels', 'city');
    doAct('practice:22');
    if (mode === 'settings') { escAct(); menuGo('settings', 'premium'); }
  }, mode);
  const before = (await rbEvents(page, 'level_start')).length;
  st.ent = [{ product: 'premium' }];
  await page.evaluate(async mode => {
    if (mode === 'owned') await payStart('premium');
    else await payRestore();
  }, mode);
  const launches = (await rbEvents(page, 'level_start')).length - before;
  const state = await page.evaluate(() => ({ active: premiumHas(), wrong: /не найдена/.test(ovCard.innerText),
    li: game.li, practice: !!level.practice, screen: menu.scr }));
  check('восстановление и ответ 409 учитывают только последнее намерение (@acct-premium-restore-target)',
    state.active && !state.wrong && (mode === 'settings' ? launches === 0 && state.screen === 'settings'
      : launches === 1 && state.li === 22 && state.practice) && (mode !== 'owned' || st.creates === 1),
    JSON.stringify({ mode, launches, state }));
  await ctx.close();
}

for (const cancel of ['close', 'error', 'profile']) {
  const st = { paymentAccess: 'public', createDelay: 700, createError: cancel === 'error' ? 503 : 0 };
  const { ctx, page } = await premiumGame(st);
  const request = page.waitForRequest(r => r.url().endsWith('/pay/create'));
  const response = page.waitForResponse(r => r.url().endsWith('/pay/create'));
  const busy = await page.evaluate(() => {
    menuGo('levels', 'city'); openLevel(22, 'pick');
    const buy = ovCard.querySelector('[data-act="pay-buy"]');
    buy.click(); buy.click();
    return buy.disabled || !buy.isConnected || buy.getAttribute('aria-busy') === 'true';
  });
  await request;
  const starts = await rbEvents(page, 'purchase_start');
  if (cancel === 'profile') {
    st.accountId = 'different';
    await page.evaluate(async () => {
      await authLogout();
      authClaimed('vk', await apiRaw('/auth/claim', 'POST', {}));
    });
  } else await page.keyboard.press('Escape');
  await response;
  await page.waitForTimeout(200);
  const stayed = page.url() === PAGE && await page.evaluate(cancel => cancel === 'profile'
    ? acct?.id === 'different' : menu.scr === 'levels' && menu.tab === 'city', cancel);
  check('поздний счёт не меняет экран и профиль (@acct-premium-checkout-race)',
    busy && st.creates === 1 && stayed, JSON.stringify({ cancel, busy, requests: st.creates, stayed }));
  check('одно намерение даёт одну попытку без персональных данных (@an-premium-intent)',
    starts.length === 1 && starts[0].product === 'premium' && starts[0].li === 23
      && !/acc123456789|Егор|InvId|token|Bearer/i.test(JSON.stringify(starts)), 'попыток ' + starts.length);
  await ctx.close();
}

{
  const st = { paymentAccess: 'public' };
  const { ctx, page } = await premiumGame(st);
  await page.evaluate(() => { menuGo('levels', 'city'); openLevel(22, 'pick'); });
  for (const [k, error] of ['offline', 503, 403].entries()) {
    st.createError = error;
    await page.evaluate(() => payStart('premium'));
    const controls = await page.evaluate(() => ({
      failed: /связ|недоступ|не получилось|нельзя/i.test(ovCard.innerText),
      exit: !!ovCard.querySelector('[data-act="pay-close"]'),
      retry: !!ovCard.querySelector('[data-act="pay-buy"]:enabled')
    }));
    check('при ошибке создания счёта остаются выход и явный повтор (@acct-premium-retry)',
      st.creates === k + 1 && controls.failed && controls.exit && (error === 403 || controls.retry),
      JSON.stringify({ error, requests: st.creates, controls }));
  }
  await ctx.close();
}


for (const test of ['pending', 'mismatch', 'cancel']) {
  const st = { paymentAccess: 'public' };
  const { ctx, page, apiCalls } = await premiumGame(st, { init: () => {
    if (!location.search.includes('InvId=')) return;
    const schedule = window.setTimeout;
    window.setTimeout = (fn, delay, ...args) => schedule(fn, delay === 2000 ? 5 : delay, ...args);
  } });
  await page.evaluate(() => openLevel(22, 'pick'));
  await Promise.all([page.waitForURL(/auth\.robokassa\.ru/, { timeout: 5000 }), page.locator('[data-act="pay-buy"]').click()]);
  if (test === 'mismatch') {
    st.ent = [{ product: 'premium' }];
    st.paid = true;
  }
  let release;
  if (test === 'cancel') {
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/pay/status?*', async route => {
      await gate;
      return route.fulfill({ json: { status: 'paid' } });
    });
  }
  const statusRequest = test === 'cancel' ? page.waitForRequest(/pay\/status/, { timeout: 5000 }) : null;
  await page.goto(PAGE + '?InvId=' + (test === 'mismatch' ? '778' : '777'));
  if (statusRequest) {
    await statusRequest;
    await page.keyboard.press('Escape');
    st.ent = [{ product: 'premium' }];
    release();
  }
  await page.waitForFunction(() => !/Проверяю оплату/.test(ovCard.innerText), null, { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(250);
  const state = await page.evaluate(() => ({
    li: game.li, search: location.search, restore: !!ovCard.querySelector('[data-act="pay-restore"]'),
    buy: !!ovCard.querySelector('[data-act="pay-buy"]'), exit: !!menu.scr || ovCard.querySelector('[data-act="pay-free"]') !== null
  }));
  const ok = (await rbEvents(page, 'purchase_ok')).length;
  check('просроченный, чужой или отменённый возврат не выдаёт новую покупку (@acct-premium-pending)',
    ok === 0 && state.li !== 22 && state.search === '' && st.creates === 1
      && (test !== 'pending' || (state.restore && !state.buy && state.exit && apiCalls.some(c => c.path === '/pay/status?inv=777'))),
    JSON.stringify({ test, ok, state }));
  await ctx.close();
}

async function finishFree(page, count) {
  await page.evaluate(count => {
    for (const i of FREE_ORDER.slice(0, count)) {
      openLevel(i, 'pick'); game.hits = 0; game.t = 22; win();
    }
  }, count);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function premiumEvents(page) {
  return page.evaluate(() => (window.__rb || [])
    .filter(([type, name]) => type === 'event' && /^(premium_prompt_|paywall_|purchase_)/.test(name))
    .map(([, name, data]) => ({ name, ...data })));
}

function delayedAccount(st) {
  const mock = mockApi(st);
  let hold;
  return {
    pause(path) {
      let release, notify;
      const gate = new Promise(resolve => { release = resolve; });
      const requested = new Promise(resolve => { notify = resolve; });
      hold = { path, gate, notify };
      return { requested, release };
    },
    async api(call) {
      if (call.path !== hold?.path) return mock(call);
      const current = hold;
      hold = null;
      const response = await mock(call);
      current.notify();
      await current.gate;
      return response;
    }
  };
}

async function practiceOffer(page) {
  for (const act of ['menu:levels', 'tab:city', 'practice:22']) {
    await page.locator('#overlay [data-act="' + act + '"]').first().click();
  }
}

for (const first of ['pay-buy', 'pay-restore', 'refresh', 'expired']) {
  const st = { paymentAccess: 'public', promo: { LOCAL: { tag: 'test' } } };
  const delayed = delayedAccount(st);
  const { ctx, page } = await premiumGame(st, delayed);
  await page.evaluate(() => menuGo('settings', 'premium'));
  const other = await ctx.newPage();
  await other.goto(PAGE);
  await other.waitForFunction(() => canBuyPremium() && !syncBusy);
  await other.evaluate(() => menuGo('settings', 'premium'));
  const renewing = first === 'refresh' || first === 'expired';
  st.refreshDead = first === 'expired';
  const gate = delayed.pause(renewing ? '/auth/refresh' : first === 'pay-buy' ? '/pay/create' : '/me');
  await page.evaluate(first => {
    if (first === 'refresh' || first === 'expired') acctAccessExp = 0;
    window.operation = first === 'pay-restore' ? payRestore() : payStart('premium');
  }, first);
  await gate.requested;
  if (renewing) await page.keyboard.press('Escape');
  if (first === 'expired') {
    st.refreshDead = false;
    st.ent = [{ product: 'premium' }];
    await other.evaluate(async () => {
      await authLogout();
      authClaimed('vk', await apiRaw('/auth/claim', 'POST', {}));
    });
  } else if (first !== 'pay-restore') {
    await other.locator('#promoInput').fill('LOCAL');
    await other.locator('[data-act="promo-go"]').click();
  } else {
    st.ent = [{ product: 'premium' }];
    await other.locator('[data-act="pay-restore"]').click();
  }
  await other.waitForFunction(() => premiumHas() && !promoBusy && !payAction);
  const newer = await other.evaluate(() => authRead().refresh);
  gate.release();
  await page.evaluate(() => window.operation).catch(() => {});
  const active = page.url() === PAGE && await page.evaluate(renewing => !levelLocked(22)
    && (renewing ? menu.scr === 'main' : ovCard.innerText.includes('Премиум активен'))
    && !sessionStorage.getItem('pz_pay'), renewing).catch(() => false);
  const saved = await other.evaluate(refresh => authRead()?.refresh === refresh
    && authRead().acct.ent.some(e => e.product === 'premium'), renewing ? 'R' + st.n : newer);
  check('подтверждение в другом окне сохраняет доступ и отменяет старую операцию (@acct-premium-shared-access)',
    active && saved, JSON.stringify({ first, active, saved }));
  await ctx.close();
}

{
  const st = { paymentAccess: 'public', promo: { LOCAL: { status: 401 } } };
  const delayed = delayedAccount(st);
  const { ctx, page, apiCalls } = await premiumGame(st, { ...delayed,
    init: () => Object.defineProperty(navigator, 'standalone', { value: true }) });
  const click = act => page.locator('#overlay [data-act="' + act + '"]:visible').first().click();
  await click('menu:settings');
  await click('tab:premium');
  await page.locator('#promoInput').fill('LOCAL');
  const gate = delayed.pause('/promo/redeem');
  await click('promo-go');
  await gate.requested;
  await page.keyboard.press('Escape');
  await click('menu:profile');
  await click('auth-logout');
  st.accountId = 'second';
  st.promo.LOCAL = { tag: 'test' };
  await click('auth:vk');
  await page.waitForFunction(() => acct?.id === 'second');
  const count = apiCalls.length;
  gate.release();
  await page.waitForFunction(() => !promoBusy);
  const after = apiCalls.slice(count).filter(c => ['/auth/refresh', '/promo/redeem'].includes(c.path)).length;
  check('после смены аккаунта код не отправляется повторно (@acct-promo-retry-account)',
    after === 0 && st.redeems.length === 1 && !st.ent, JSON.stringify({ after, attempts: st.redeems.length }));
  await ctx.close();
}

{
  const st = { paymentAccess: 'public' };
  const delayed = delayedAccount(st);
  const { ctx, page, apiCalls } = await premiumGame(st, { ...delayed, storage: {},
    init: () => Object.defineProperty(navigator, 'standalone', { value: true }) });
  await page.evaluate(() => menuGo('settings', 'premium', 'main'));
  const gate = delayed.pause('/auth/start');
  await page.locator('[data-act="auth:vk"]').click();
  await gate.requested;
  await page.keyboard.press('Escape');
  await practiceOffer(page);
  await page.locator('[data-act="auth:yandex"]').click();
  const started = await page.waitForFunction(() => !!acct, null, { timeout: 3000 }).then(() => true, () => false);
  const response = page.waitForResponse('**/auth/start');
  gate.release();
  await response;
  const starts = apiCalls.filter(c => c.path === '/auth/start').map(c => c.body.provider);
  const claims = apiCalls.filter(c => c.path === '/auth/claim').length;
  check('отменённый вход не задерживает следующий (@acct-login-after-cancel)',
    started && starts.join(',') === 'vk,yandex' && claims === 1, JSON.stringify({ started, starts, claims }));
  await ctx.close();
}

for (const first of ['pay-buy', 'pay-restore', 'promo-go']) {
  const st = { paymentAccess: 'public', promo: { LOCAL: { tag: 'test' } } };
  const delayed = delayedAccount(st);
  const { ctx, page, apiCalls } = await premiumGame(st, delayed);
  await page.evaluate(() => menuGo('settings', 'premium'));
  await page.locator('#promoInput').fill('LOCAL');
  const path = { 'pay-buy': 'pay/create', 'pay-restore': 'me', 'promo-go': 'promo/redeem' }[first];
  const gate = delayed.pause('/' + path);
  const started = apiCalls.length;
  await page.locator('[data-act="' + first + '"]').click();
  await gate.requested;
  const locked = await page.evaluate(() => {
    acctRerender();
    const actions = ['pay-buy', 'pay-restore', 'promo-go'];
    return actions.every(act => ovCard.querySelector('[data-act="' + act + '"]')?.disabled);
  });
  if (first === 'pay-buy') {
    st.ent = [{ product: 'premium' }];
    await page.evaluate(() => authMe());
  }
  gate.release();
  await page.waitForFunction(() => !payAction && !promoBusy, null, { timeout: 2500 }).catch(() => {});
  const stayed = page.url() === PAGE && await page.evaluate(() => !sessionStorage.getItem('pz_pay')
    && (premiumHas() || !!ovCard.querySelector('[data-act="promo-go"]:enabled')));
  const requests = apiCalls.slice(started).filter(c => ['/pay/create', '/promo/redeem'].includes(c.path));
  check('покупка, восстановление и код исключают друг друга (@acct-premium-exclusive)',
    locked && stayed && requests.length === Number(first !== 'pay-restore'), JSON.stringify({ first, locked, stayed }));
  await ctx.close();
}

{
  const st = { paymentAccess: 'public' };
  const delayed = delayedAccount(st);
  const { ctx, page } = await premiumGame(st, delayed);
  await practiceOffer(page);
  const gate = delayed.pause('/me');
  await page.evaluate(() => { window.firstRestore = payRestore(); });
  await gate.requested;
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  st.ent = [{ product: 'premium' }];
  await page.evaluate(async () => { menuGo('settings', 'premium'); await payRestore(); });
  const active = () => page.evaluate(() => !levelLocked(22) && ovCard.innerText.includes('Премиум активен')
    && authRead()?.acct.ent.some(e => e.product === 'premium'));
  const before = await active();
  gate.release();
  await page.evaluate(() => window.firstRestore);
  const after = await active();
  check('поздний ответ не снимает восстановленный доступ (@acct-premium-last-restore)',
    before && after, JSON.stringify({ before, after }));
  await ctx.close();
}

for (const cancel of [true, false]) {
  const st = { paymentAccess: 'public', createError: 503 };
  const delayed = delayedAccount(st);
  const { ctx, page, apiCalls } = await premiumGame(st, delayed);
  await practiceOffer(page);
  if (cancel) await page.evaluate(() => { acctAccessExp = 0; });
  else st.createError = 401;
  const gate = delayed.pause(cancel ? '/auth/refresh' : '/pay/create');
  await page.evaluate(() => { window.buying = payStart('premium'); });
  await gate.requested;
  const before = (await rbEvents(page, 'purchase_start')).length;
  if (cancel) await page.keyboard.press('Escape');
  else st.createError = 503;
  gate.release();
  await page.evaluate(() => window.buying);
  const starts = (await rbEvents(page, 'purchase_start')).length;
  const requests = apiCalls.filter(c => c.path === '/pay/create').length;
  check('начало покупки совпадает с запросом даже при обновлении входа (@an-premium-real-attempt)',
    before === Number(!cancel) && starts === before && requests === (cancel ? 0 : 2),
    JSON.stringify({ cancel, before, starts, requests }));
  await ctx.close();
}

{
  const st = { paymentAccess: 'public' };
  const delayed = delayedAccount(st);
  const { ctx, page } = await premiumGame(st, delayed);
  const gate = delayed.pause('/me');
  await page.goto(PAGE + '?InvId=777&SignatureValue=test');
  await gate.requested;
  await practiceOffer(page);
  const early = await page.evaluate(() => location.search === '' && history.state?.premium === true);
  gate.release();
  await page.waitForFunction(() => canBuyPremium());
  const kept = await page.evaluate(() => history.state?.premium === true && !!payScreen);
  await page.goBack();
  const back = await page.evaluate(() => ({ search: location.search, screen: menu.scr, open: !!payScreen }));
  check('возврат из кассы не меняет историю другого экрана (@acct-premium-return-history)',
    early && kept && !back.open && back.screen === 'levels' && !back.search, JSON.stringify({ early, kept, back }));
  await ctx.close();
}

{
  const { ctx, page } = await premiumGame({ paymentAccess: 'public' });
  await practiceOffer(page);
  await page.locator('[data-act="promo-open"]').click();
  const before = (await rbEvents(page, 'paywall_close')).length;
  await page.locator('[data-act="tab:screen"]').click();
  await page.keyboard.press('Escape');
  const exits = await rbEvents(page, 'paywall_close');
  check('выход через соседнюю вкладку учитывается один раз (@an-premium-tab-close)',
    !before && exits.length === 1 && exits[0].via === 'practice' && exits[0].li === 23 && exits[0].reason === 'close',
    JSON.stringify({ before, exits }));
  await ctx.close();
}

for (const legacy of [true, false]) {
  const st = { paymentAccess: 'public' };
  const { ctx, page } = await premiumGame(st);
  if (legacy) await page.evaluate(() => sessionStorage.setItem('pz_pay', JSON.stringify({ inv: 777, li: 22 })));
  else {
    await page.evaluate(() => menuGo('settings', 'premium'));
    await Promise.all([page.waitForURL(/auth\.robokassa\.ru/), page.locator('[data-act="pay-buy"]').click()]);
  }
  st.ent = [{ product: 'premium' }];
  st.paid = true;
  await page.goto(PAGE + '?InvId=777');
  await page.waitForFunction(() => window.__rb.some(e => e[1] === 'purchase_ok'), null, { timeout: 4000 });
  const paid = await rbEvents(page, 'purchase_ok');
  check('источник покупки различает настройки и старую версию (@an-premium-old-source)',
    paid.length === 1 && (legacy ? paid[0].via === 'other' && paid[0].li === 23
      : paid[0].via === 'settings' && !('li' in paid[0])), JSON.stringify({ legacy, paid }));
  await ctx.close();
}

for (const stage of ['before', 'during']) {
  const st = {paymentAccess:'public',createDelay:700};
  const {ctx,page}=await premiumGame(st);
  await page.evaluate(()=>{ menuGo('levels','city'); openLevel(22,'pick'); });
  if(stage==='before'){
    st.accountId='other';
    await page.evaluate(()=>{
      localStorage.setItem(AUTH_KEY,JSON.stringify({acct:{id:'other'},refresh:'another'}));
      acctAccessExp=0;
    });
    await page.evaluate(()=>payStart('premium'));
  }else{
    const old=await ctx.newPage();
    await old.goto(PAGE);
    await old.waitForFunction(()=>canBuyPremium());
    const req=page.waitForRequest('**/pay/create');
    const response=page.waitForResponse('**/pay/create');
    await page.locator('[data-act="pay-buy"]').click();
    await req;
    st.accountId='other';
    await old.evaluate(async()=>{
      await authLogout();
      authClaimed('vk',await apiRaw('/auth/claim','POST',{}));
    });
    await response;
  }
  await page.waitForTimeout(300);
  const stayed=page.url()===PAGE && await page.evaluate(()=>authRead()?.acct.id==='other'
    && !ovCard.querySelector('[data-act="pay-buy"]:disabled') && !sessionStorage.getItem('pz_pay'));
  check('смена аккаунта в другой вкладке отменяет оплату (@acct-premium-other-tab)',
    stayed && (st.creates||0)===(stage==='before'?0:1), JSON.stringify({stage,stayed,creates:st.creates||0}));
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({paymentAccess:'public'});
  let release;
  const gate=new Promise(resolve=>{ release=resolve; });
  await page.route('**/me',async r=>{
    await gate;
    await r.fulfill({json:{account:{id:'acc123456789',payment_access:'public'},entitlements:[]}});
  });
  const req=page.waitForRequest('**/me');
  await page.goto(PAGE+'?InvId=777');
  await req;
  await page.locator('[data-act="play"]').click();
  release();
  await page.waitForTimeout(350);
  const state=await page.evaluate(()=>({driving:!paused && !menu.scr && game.li===levelAt(1),query:location.search}));
  check('медленная проверка при входе не прерывает заезд (@acct-premium-boot-race)',
    state.driving && !state.query,JSON.stringify(state));
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({paymentAccess:'public'});
  await finishFree(page,10);
  const before=(await rbEvents(page,'level_start')).length;
  for(let n=0;n<4;n++) await page.keyboard.down('r');
  await page.keyboard.up('r');
  const repeated=(await rbEvents(page,'level_start')).slice(before);
  check('повтор десятого заезда клавишей R учитывается один раз (@an-premium-milestones)',
    repeated.length===1 && repeated[0].via==='again' && repeated[0].replay===1,JSON.stringify(repeated));
  await ctx.close();
}

for(const stage of ['before','during']){
  const st={paymentAccess:'public',promo:{LOCAL:{tag:'t'}}};
  const {ctx,page}=await premiumGame(st);
  await page.evaluate(()=>{menuGo('levels','city');doAct('practice:22');doAct('promo-open');});
  const switchUser=()=>page.evaluate(()=>{
    localStorage.setItem(AUTH_KEY,JSON.stringify({acct:{id:'other'},refresh:'another'}));
  });
  if(stage==='before') await switchUser();
  else await page.route('**/promo/redeem',async r=>{ await switchUser(); await r.fallback(); });
  await page.evaluate(()=>promoRedeem('LOCAL'));
  const state=await page.evaluate(()=>({stored:authRead()?.acct.id,practice:!!level.practice,
    premium:premiumHas(),code:sessionStorage.getItem('pz_promo')}));
  check('промокод не возвращает предыдущий аккаунт из другой вкладки (@acct-premium-other-tab)',
    state.stored==='other' && !state.practice && !state.premium && !state.code
      && (st.redeems?.length||0)===(stage==='before'?0:1), JSON.stringify({stage,state,requests:st.redeems?.length||0}));
  await ctx.close();
}

for(const from of ['settings','practice']){
  const {ctx,page}=await premiumGame({paymentAccess:'public'},{storage:{}});
  await page.evaluate(from=>{
    if(from==='settings') menuGo('settings','premium','main');
    else{ menuGo('levels','city'); doAct('practice:22'); doAct('promo-open'); }
  },from);
  let release;
  const gate=new Promise(resolve=>{ release=resolve; });
  await page.route('**/auth/start',async r=>{ await gate; await r.fallback(); });
  const req=page.waitForRequest('**/auth/start');
  await page.locator('[data-act="auth:vk"]').click();
  await req;
  await page.keyboard.press('Escape');
  release();
  await page.waitForTimeout(300);
  const stayed=page.url()===PAGE && await page.evaluate(from=>!authStarting && !authWait
    && (from==='settings'?menu.scr==='main':!!ovCard.querySelector('.paywall')),from);
  check('поздний вход не уводит с выбранного экрана (@acct-premium-boot-race)',stayed,from);
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({paymentAccess:'public'},{storage:{}});
  await page.evaluate(()=>menuGo('levels','city'));
  await page.locator('[data-act="practice:22"]').focus({timeout:2500});
  for(let n=0;n<4;n++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  const events=await premiumEvents(page);
  check('удержание Enter оставляет один экран без отказа (@an-premium-intent)',
    events.length===1 && events[0].name==='paywall_view' && await page.evaluate(()=>promptState()!=='off'), JSON.stringify(events));
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({paymentAccess:'public'},{storage:{}});
  await finishFree(page,5);
  await page.locator('[data-act="premium-info"]').click();
  await Promise.all([page.waitForURL(/id\.vk\.ru/),page.locator('[data-act="auth:vk"]').click()]);
  await page.goto(PAGE+'#auth=SID_'+'a'.repeat(30));
  await page.locator('[data-act="pay-free"]').click();
  const play=page.locator('[data-act="play"]');
  const label=await play.isVisible()?await play.innerText():'';
  if(label) await play.click();
  check('после входа из пятёрки бесплатная игра продолжается с шестого (@an-premium-prompts)',
    /6\s*·/.test(label) && await page.evaluate(()=>!paused && game.li===levelAt(6)),label);
  await ctx.close();
}

for(const from of ['settings','profile','practice']){
  const st={paymentAccess:'public',promo:{LOCAL:{tag:'t'}}};
  const {ctx,page}=await premiumGame(st,{storage:{},search:'?promo=LOCAL'});
  await page.locator('#promoInput').fill('');
  if(from!=='settings'){
    await page.keyboard.press('Escape');
    await page.evaluate(from=>{
      if(from==='profile') menuGo('profile');
      else{menuGo('levels','city');doAct('practice:22');}
    },from);
  }
  await Promise.all([page.waitForURL(/id\.vk\.ru/),page.locator('[data-act="auth:vk"]').click()]);
  await page.goto(PAGE+'#auth=SID_'+'a'.repeat(30));
  await page.waitForFunction(()=>!!acct && !promoBusy);
  check('стёртый промокод не отправляется после входа (@acct-premium-promo-focus)',
    !st.redeems && await page.evaluate(()=>!premiumHas() && !sessionStorage.getItem('pz_promo')),JSON.stringify({from,redeems:st.redeems}));
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({paymentAccess:'public',ent:[{product:'premium'}]});
  await page.route('**/premium/levels/test',async r=>{
    await page.evaluate(()=>localStorage.setItem(AUTH_KEY,JSON.stringify({acct:{id:'other'},refresh:'another'})));
    await r.fulfill({status:403,json:{error:'premium-required'}});
  });
  const result=await page.evaluate(async()=>{
    PREMIUM_META[22]=LEVELS[22];
    await openPremiumLevel(22,'practice','practice',++premiumOpenSeq);
    return {user:authRead()?.acct.id,wall:!!payScreen};
  });
  check('поздний отказ на загрузку не затирает смену аккаунта (@acct-premium-other-tab)',
    result.user==='other' && !result.wall,JSON.stringify(result));
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({paymentAccess:'public',promo:{LOCAL:{tag:'t'}}});
  await page.evaluate(()=>{menuGo('levels','city');doAct('practice:22');doAct('promo-open');});
  let release;
  const gate=new Promise(resolve=>{ release=resolve; });
  await page.route('**/promo/redeem',async r=>{ await gate; await r.fallback(); });
  const req=page.waitForRequest('**/promo/redeem');
  await page.locator('#promoInput').fill('LOCAL');
  await page.locator('[data-act="promo-go"]').click();
  await req;
  await page.keyboard.press('Escape');
  release();
  await page.waitForFunction(()=>!promoBusy);
  const state=await page.evaluate(()=>({practice:!!level.practice,premium:premiumHas(),offer:!!payScreen}));
  check('после выхода из ввода промокода доступ сохраняется без автозапуска (@acct-premium-promo-focus)',
    state.premium && !state.practice && !state.offer,JSON.stringify(state));
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({},{storage:{},touch:true,viewport:{width:667,height:375}});
  await finishFree(page,5);
  await page.locator('[data-act="premium-info"]').tap();
  await page.locator('[data-act="pay-free"]').tap();
  const next=page.locator('[data-act="next"]');
  if(await next.isVisible()) await next.tap();
  check('из предложения после пятёрки виден путь к шестому (@an-premium-prompts)',
    await page.evaluate(()=>!paused && game.li===levelAt(6) && !game.done)
      && (await rbEvents(page,'paywall_close')).at(-1)?.reason==='free');
  await ctx.close();
}

for (const flow of ['practice','owned','late']){
  const st={paymentAccess:'public'};
  const {ctx,page}=await premiumGame(st,{storage:{}});
  await finishFree(page,1);
  await page.evaluate(()=>{menuGo('levels','city');doAct('practice:22');});
  if(flow==='owned'){
    st.ent=[{product:'premium'}];
    await page.locator('[data-act="promo-open"]').click();
  }
  await Promise.all([page.waitForURL(/id\.vk\.ru/),page.locator('[data-act="auth:vk"]').click()]);
  let release;
  if(flow==='late'){
    const gate=new Promise(resolve=>{ release=resolve; });
    await page.route('**/auth/claim',async r=>{ await gate; await r.fallback(); });
  }
  await page.goto(PAGE+'#auth=SID_'+'a'.repeat(30));
  if(release){
    await page.locator('[data-act="play"]').click();
    release();
  }
  await page.waitForFunction(()=>!!acct);
  if(flow==='practice'){
    const prompts=await premiumEvents(page);
    check('возврат к практике после входа не считается посещением меню (@an-premium-prompts)',
      !prompts.length && !(await rbEvents(page,'premium_menu_open')).length,JSON.stringify(prompts));
    st.createError=503;
    await page.evaluate(()=>payStart('premium'));
    const events=await rbEvents(page,'purchase_start');
    check('источник практики сохраняется после входа (@an-premium-intent)',
      events.length===1 && events[0].via==='practice' && events[0].li===23,JSON.stringify(events));
  }else{
    if(flow==='owned' && await page.locator('[data-act="brief"]').isVisible()) await page.locator('[data-act="brief"]').click();
    const after=await page.evaluate(()=>({li:levelNumber(game.li),driving:!paused && !menu.scr,
      practice:!!level.practice,buy:!!ovCard.querySelector('[data-act="pay-buy"]')}));
    check('возврат из входа сохраняет свободный заезд или выбранную практику (@acct-premium-boot-race)',
      after.driving && !after.buy && (release?after.li===2:after.li===23 && after.practice),JSON.stringify({flow,after}));
  }
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({paymentAccess:'public',pending:500},{storage:{},
    init:()=>Object.defineProperty(navigator,'standalone',{value:true})});
  await page.evaluate(()=>{menuGo('levels','city');doAct('practice:22');});
  await page.locator('[data-act="auth:vk"]').click();
  await page.locator('[data-act="auth-cancel"]').click();
  check('после отмены можно снова выбрать вход (@acct-premium-boot-race)',
    await page.locator('.paywall button.oauth:enabled').count()===2);
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({},{storage:{pz_premium_guest:'first'},touch:true,
    viewport:{width:390,height:844},init:()=>localStorage.setItem('trainer_touch','1')});
  const consumed=await page.evaluate(()=>promptState()!=='first');
  const hidden=await premiumEvents(page);
  await page.setViewportSize({width:844,height:390});
  await page.locator('[data-act="premium-info"]').waitFor({state:'visible'});
  await page.waitForTimeout(200);
  const visible=await premiumEvents(page);
  check('поворот телефона не создаёт невидимый показ (@an-premium-prompts)',
    !consumed && !hidden.length && visible.length===1 && visible[0].name==='premium_prompt_view',JSON.stringify({hidden,visible}));
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({paymentAccess:'public'});
  await page.evaluate(()=>{menuGo('levels','city');doAct('practice:22');doAct('promo-open');});
  await page.locator('#promoInput').fill('TEST');
  const draft=await page.evaluate(async()=>{
    $('promoInput').setSelectionRange(1,3);
    await authMe();
    const el=$('promoInput');
    return [el.value,el.selectionStart,el.selectionEnd,el===document.activeElement];
  });
  check('обновление профиля сохраняет черновик промокода (@acct-premium-promo-focus)',
    draft.join()==='TEST,1,3,true',JSON.stringify(draft));
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({paymentAccess:'public'},{storage:{}});
  await page.evaluate(()=>{menuGo('levels','city');doAct('practice:22');});
  await page.reload();
  await page.evaluate(()=>{menuGo('levels','city');doAct('practice:22');});
  await page.goBack();
  const back=await page.evaluate(()=>menu.scr==='levels' && !ovCard.querySelector('.paywall'));
  check('после перезагрузки одного «Назад» достаточно (@acct-premium-return-focus)', back);
  await ctx.close();
}

{
  const {ctx,page}=await premiumGame({paymentAccess:'public'},{storage:{pz_premium_guest:'off'}});
  await finishFree(page,10);
  await page.keyboard.down('n');
  await page.keyboard.press('Escape');
  await page.keyboard.down('n');
  await page.keyboard.up('n');
  check('удержание N не открывает предложение повторно после отказа (@an-premium-intent)',
    (await rbEvents(page,'paywall_view')).length===1 && !await page.locator('.paywall').count());
  await ctx.close();
}

{
  const st={paymentAccess:'public',createDelay:700};
  const {ctx,page}=await premiumGame(st);
  await page.evaluate(()=>{menuGo('levels','city');doAct('practice:22');doAct('promo-open');});
  const sent=page.waitForRequest('**/pay/create');
  const response=page.waitForResponse('**/pay/create');
  await page.locator('[data-act="pay-buy"]').click();
  await sent;
  await page.keyboard.press('Escape');
  await response;
  await page.waitForTimeout(300);
  const stayed=page.url()===PAGE && await page.locator('.paywall [data-act="pay-buy"]:enabled').count()===1;
  check('выход со вкладки промокода отменяет переход к кассе (@acct-premium-checkout-race)',
    stayed && st.creates===1,JSON.stringify({stayed,creates:st.creates}));
  await ctx.close();
}

for (const owned of [true, false]) {
  const st = { paymentAccess: 'public', ent: owned ? [{ product: 'premium' }] : [], promo: { LOCAL: { tag: 't' } } };
  const { ctx, page } = await premiumGame(st, { storage: {}, touch: true, viewport: { width: 844, height: 390 },
    init: () => Object.defineProperty(navigator, 'standalone', { value: true }) });
  await page.evaluate(() => { menuGo('levels', 'city'); doAct('practice:22'); });
  await page.locator('[data-act="promo-open"]').tap();
  if (!owned) await page.locator('#promoInput').fill('LOCAL');
  await page.locator('[data-act="auth:vk"]').tap();
  await page.waitForFunction(() => !!acct && !authWait && !promoBusy);
  const state = await page.evaluate(() => ({ li: levelNumber(game.li), practice: !!level.practice, owned: premiumHas(),
    screen: menu.scr, offer: !!payScreen || !!ovCard.querySelector('[data-act="pay-buy"]') }));
  const starts = (await rbEvents(page, 'level_start')).filter(e => e.li === 23).length;
  const redeemed = st.redeems?.length || 0;
  check('вход во вкладке из формы промокода открывает выбранную практику один раз (@acct-poll-premium-practice)',
    st.mode === 'poll' && state.owned && state.li === 23 && state.practice && !state.screen && !state.offer
      && starts === 1 && redeemed === (owned ? 0 : 1) && !st.creates, JSON.stringify({ owned, state, starts, redeemed }));
  await ctx.close();
}

{
  const st = { paymentAccess: 'public', promo: { LOCAL: { tag: 't' } } };
  const { ctx, page } = await premiumGame(st, { storage: {} });
  await page.evaluate(() => menuGo('settings', 'premium', 'main'));
  await page.locator('#promoInput').fill('LOCAL');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/auth/start', async route => { await gate; await route.fallback(); });
  const pending = page.waitForRequest('**/auth/start');
  await page.locator('[data-act="auth:vk"]').click();
  await pending;
  await page.keyboard.press('Escape');
  release();
  await page.waitForFunction(() => !authStarting);
  await page.evaluate(() => { menuGo('levels', 'city'); doAct('practice:22'); });
  await Promise.all([page.waitForURL(/id\.vk\.ru/), page.locator('[data-act="auth:vk"]').click()]);
  await page.goto(PAGE + '#auth=SID_' + 'a'.repeat(30));
  await page.waitForFunction(() => !!acct && !promoBusy);
  const state = await page.evaluate(() => ({ owned: premiumHas(), mode: payScreen?.intent.mode,
    buy: !!ovCard.querySelector('.paywall [data-act="pay-buy"]') }));
  check('вход из практики после отмены не активирует промокод из настроек (@acct-promo-login-cancel)',
    !st.redeems && !state.owned && state.mode === 'practice' && state.buy, JSON.stringify({ state, redeemed: st.redeems?.length || 0 }));
  await ctx.close();
}

for (const count of [5, 10]) {
  const { ctx, page } = await premiumGame({}, { storage: {} });
  await finishFree(page, count);
  const prompt = count === 5 ? 'result_five' : 'result_ten';
  const info = page.locator('[data-act="premium-info"]');
  const visible = await info.isVisible();
  if (visible) await info.click();
  const wall = await page.locator('.paywall').isVisible();
  await page.keyboard.down('n');
  for (let k = 0; k < 3; k++) await page.keyboard.press('n');
  await page.keyboard.up('n');
  await page.evaluate(() => { acctRerender(); resize(); });
  await page.keyboard.press('Escape');
  const back = await page.evaluate(() => game.done && ovEl.style.display !== 'none' && !!ovCard.querySelector('[data-act="again"]'));
  const focus = await page.evaluate(() => document.activeElement?.dataset.act);
  check('Esc возвращает фокус на бесплатный путь (@acct-premium-return-focus)',
    focus === (count === 5 ? 'next' : 'free-list'), JSON.stringify({count,focus}));
  const events = await premiumEvents(page);
  const expected = ['premium_prompt_view', 'premium_prompt_click', 'paywall_view', 'paywall_close'];
  const selected = events.filter(e => e.name !== 'premium_prompt_view' || e.prompt === prompt);
  check('одно открытие после финиша, N и обновление профиля его не дублируют (@an-premium-intent)',
    visible && wall && back && selected.map(e => e.name).join() === expected.join() && selected[3]?.reason === 'esc'
      && selected.slice(0, 3).every(e => e.prompt === prompt) && !('li' in selected[2]) && !('kind' in selected[2]),
    JSON.stringify({ count, visible, wall, back, selected }));
  if (count === 5 && back && await page.locator('[data-act="next"]').isVisible()) {
    await page.locator('[data-act="next"]').click();
    check('после закрытия предложения продолжается бесплатный курс (@an-premium-prompts)',
      await page.evaluate(() => game.li === levelAt(6) && !game.done && !paused)
        && (await rbEvents(page, 'level_start')).at(-1)?.li === 3);
  }
  await ctx.close();
}

{
  const { ctx, page } = await premiumGame({}, { storage: {} });
  await finishFree(page, 5);
  await page.setViewportSize({ width: 900, height: 520 });
  await page.evaluate(() => { acctRerender(); resize(); });
  await page.locator('[data-act="next"]').click();
  const events = await premiumEvents(page);
  check('продолжение после пятёрки без отказа и без лишнего показа (@an-premium-prompts)',
    events.length === 1 && events[0].name === 'premium_prompt_view' && events[0].prompt === 'result_five'
      && await page.evaluate(() => game.li === levelAt(6) && !game.done), JSON.stringify(events));
  await ctx.close();
}

{
  const st = { paymentAccess: 'public' };
  const { ctx, page } = await premiumGame(st, { storage: {} });
  await finishFree(page, 1);
  await page.evaluate(() => { menuGo('main'); acctRerender(); resize(); });
  const hide = page.locator('[data-act="premium-hide"]');
  if (await hide.isVisible()) await hide.click();
  const events = await premiumEvents(page);
  const opens = await rbEvents(page, 'premium_menu_open');
  check('скрытие из меню учитывается единожды (@an-premium-prompts)',
    events.map(e => e.name).join() === 'premium_prompt_view,premium_prompt_dismiss'
      && events.every(e => e.prompt === 'menu_first') && opens.length === 1 && opens[0].prompt === 'menu_first',
    JSON.stringify({ events, opens }));
  const shown = [];
  for (const id of ['first', 'second']) {
    st.accountId = id;
    await page.evaluate(async () => {
      if (acct) { await authLogout(); localStorage.removeItem(PROG_KEY); }
      authClaimed('vk', await apiRaw('/auth/claim', 'POST', {}));
    });
    await page.waitForFunction(id => acct?.id === id && !syncBusy, id);
    await finishFree(page, 5);
    shown.push(await page.locator('[data-act="premium-info"]').isVisible());
  }
  check('отказ гостя следует за ним после входа и не мешает другому профилю (@acct-premium-profile-hide)',
    !shown[0] && shown[1], JSON.stringify(shown));
  await ctx.close();
}

for (const [width, height] of [[568, 320], [667, 375]]) {
  const st = { paymentAccess: 'public', promo: { VK2026: { tag: 'vk' } } };
  const { ctx, page } = await premiumGame(st, { viewport: { width, height }, touch: true, storage: {} });
  await page.evaluate(() => { setTouch(true); openLevel(22, 'pick'); });
  await page.locator('[data-act="promo-open"]').tap();
  const field = page.locator('#promoInput');
  const visible = await field.evaluate(input => {
    const rect = input.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= innerHeight && document.elementFromPoint(rect.x + 5, rect.y + 5) === input;
  });
  await field.fill('VK2026');
  if (width === 568) await page.locator('[data-act="promo-go"]').tap();
  else await page.keyboard.press('Enter');
  const next = await page.evaluate(() => {
    const bounds = ovCard.querySelector('.mbody').getBoundingClientRect();
    const status = ovCard.querySelector('[role="status"]');
    const buttons = [...ovCard.querySelectorAll('button.oauth')];
    const inside = el => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top >= Math.max(0, bounds.top) - 1 && r.bottom <= Math.min(innerHeight, bounds.bottom) + 1;
    };
    return !!status && /промокод.*после входа/i.test(status.innerText) && buttons.length === 2
      && [status, ...buttons].every(inside);
  });
  check('подсказка и обе кнопки входа видны после активации гостем (@acct-promo-login-visible)',
    next && !st.redeems && !st.creates, JSON.stringify({ width, next }));
  await Promise.all([page.waitForURL(/id\.vk\.ru/, { timeout: 5000 }), page.locator('[data-act="auth:vk"]').tap()]);
  await page.goto(PAGE + '#auth=SID_' + 'a'.repeat(30));
  await page.waitForFunction(() => entitled('premium'), null, { timeout: 5000 }).catch(() => {});
  const tracked = await rbEvents(page);
  check('поле видно без прокрутки, после входа введённый код применяется один раз (@acct-premium-promo-focus)',
    visible && st.redeems?.length === 1 && st.redeems[0] === 'VK2026' && await page.evaluate(() => entitled('premium'))
      && !JSON.stringify(tracked).includes('VK2026') && !st.creates,
    JSON.stringify({ width, visible, count: st.redeems?.length || 0 }));
  await ctx.close();
}


{
  const { ctx, page, errors } = await premiumGame({}, { storage: {}, rybbit: false, init: () => {
    for (const name of ['getItem', 'setItem']) Storage.prototype[name] = () => { throw new DOMException('storage blocked'); };
  } });
  await finishFree(page, 1);
  await page.evaluate(() => menuGo('main'));
  const early = await page.locator('[data-act="premium-info"]').isVisible();
  await page.evaluate(() => { menuGo('levels', 'city'); openLevel(22, 'pick'); });
  const explicit = await page.locator('.paywall').isVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => openLevel(6, 'pick'));
  const free = await page.evaluate(() => game.li === 6 && !paused && !AN_RB && AN_BUF.length === 0);
  check('без хранилища и аналитики работает явный выбор (@an-premium-storage)',
    !early && explicit && free && !realErrors(errors).length, JSON.stringify({ early, explicit, free, errors: realErrors(errors) }));
  await ctx.close();
}

{
  const st = { paymentAccess: 'public' };
  const { ctx, page } = await premiumGame(st, { storage: {} });
  await finishFree(page, 1);
  await page.evaluate(() => menuGo('main'));
  const info = page.locator('[data-act="premium-info"]');
  const prompt = await info.isVisible();
  let resumed = false, paid = false;
  if (prompt) {
    await info.click();
    const before = await premiumEvents(page);
    await Promise.all([page.waitForURL(/id\.vk\.ru/, { timeout: 5000 }), page.locator('[data-act="auth:vk"]').click()]);
    await page.goto(PAGE + '#auth=SID_' + 'a'.repeat(30));
    await page.waitForFunction(() => canBuyPremium(), null, { timeout: 5000 });
    const buy = page.locator('[data-act="pay-buy"]');
    resumed = before.map(e => e.name).join() === 'premium_prompt_view,premium_prompt_click,paywall_view'
      && before.every(e => e.prompt === 'menu_first') && await buy.isVisible() && !st.creates
      && (await premiumEvents(page)).length === 0;
    if (resumed) {
      await Promise.all([page.waitForURL(/auth\.robokassa\.ru/, { timeout: 5000 }), buy.click()]);
      st.ent = [{ product: 'premium' }];
      st.paid = true;
      await page.goto(PAGE + '?InvId=777');
      await page.waitForFunction(() => window.__rb?.some(e => e[1] === 'purchase_ok'), null, { timeout: 5000 }).catch(() => {});
      const events = await premiumEvents(page);
      paid = st.creates === 1 && events.length === 1 && events[0].name === 'purchase_ok'
        && !('li' in events[0]) && !('kind' in events[0]) && (await rbEvents(page, 'level_start')).length === 0
        && await page.evaluate(() => entitled('premium') && menu.scr === 'main');
    }
  }
  check('вход без цели не дублирует показ и покупка не запускает урок (@an-premium-login)',
    prompt && resumed && paid, JSON.stringify({ prompt, resumed, paid }));
  await ctx.close();
}


{
  const { ctx, page } = await premiumGame({}, { storage: {} });
  await finishFree(page, 10);
  await page.evaluate(() => { doAct('again'); game.t = 24; win(); });
  const starts = await rbEvents(page, 'level_start');
  const wins = await rbEvents(page, 'level_win');
  const milestones = wins.map(e => e.milestone || 0);
  const remaining = wins.map(e => e.free_next);
  const repeats = starts.map(e => e.replay);
  check('рубежи и остаток курса не сбрасываются на повторе (@an-premium-milestones)',
    milestones.join() === '1,0,0,0,5,0,0,0,0,10,0' && remaining.join() === '1,1,1,1,1,1,1,1,1,0,0'
      && repeats.join() === '0,0,0,0,0,0,0,0,0,0,1',
    JSON.stringify({ milestones, remaining, repeats }));
  await ctx.close();
}

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(JSON.stringify({ total: results.length, failed: failed.length, names: failed.map(f => f.name) }));
process.exit(failed.length ? 1 : 0);
