import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.test_account import AccountTest


def run():
    AccountTest.setUpClass()
    test = AccountTest()
    test.setUp()
    try:
        bundle_dir, build, mode = sys.argv[1:]
        cfg = test.app.cfg
        cfg.premium_bundle_dir = bundle_dir
        cfg.rk_pay_url = 'https://checkout.invalid/'
        if mode == 'verify':
            test.go_live()
            test.assertEqual(cfg.rk_service_url, test.rk.base)
        path = '/api/v1/premium/levels/' + build
        test.assertEqual(test.call('GET', path)[0], 401)
        buyer = test.login()
        test.assertEqual(test.call('GET', path, token=buyer['access'])[0], 403)
        print(json.dumps({'base': test.base, 'session': buyer}))
        for raw in sys.stdin:
            command = json.loads(raw)
            if 'invoice' in command:
                inv = int(command['invoice'])
                test.assertEqual(test.call('GET', path, token=buyer['access'])[0], 403)
                if not cfg.pay_test:
                    test.rk.state = 50
                    test.assertEqual(test.notify(inv, secret=cfg.rk_pass2)[0], 503)
                    test.assertEqual(test.call('GET', path, token=buyer['access'])[0], 403)
                    test.rk.state = 100
                for _ in range(2):
                    test.assertEqual(test.notify(inv, secret=cfg.rk_pass2)[:2], (200, 'OK%d' % inv))
                test.assertEqual(test.premium(buyer['access']), [{'product': 'premium', 'expires_at': None}])
                grants = test.app.store.conn().execute(
                    'SELECT COUNT(*) FROM entitlements WHERE account_id=? AND ref=?',
                    (buyer['account']['id'], 'inv:%d' % inv)).fetchone()
                test.assertEqual(grants[0], 1)
                print(json.dumps({'paid': True}))
            else:
                if command.get('forecast'):
                    test.fake.ya_extra = {'id': '781'}
                buyer = test.login(command['provider'])
                status, _, headers = test.call('GET', path, token=buyer['access'])
                test.assertEqual(status, 200 if command['provider'] == 'vk' else 403)
                if status == 200:
                    test.assertEqual(headers.get('Cache-Control'), 'no-store')
                print(json.dumps({'session': buyer}))
    finally:
        test.tearDown()


if __name__ == '__main__':
    run()
