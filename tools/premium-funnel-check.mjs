import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';

const rows = [];
const start = Date.parse('2026-12-01T00:00:00+03:00') / 1000;
const day = 86400;
const end = 2 * day;
const pc = { build: 'v1', mob: 0 };
const mobile = { build: 'v1', mob: 1 };
const first = { prompt: 'menu_first' };
const five = { prompt: 'result_five' };
const ten = { prompt: 'result_ten' };
const pick = { via: 'pick', li: 33 };
const free = { li: 3, replay: 0 };
const win = (milestone, li, free_next = 1) => ({ milestone, li, free_next, demo: 0 });

function visit(session_id, user_id = session_id, site_id = 3) {
  return (offset, event_name, props = {}) =>
    rows.push({ site_id, session_id, user_id, timestamp: start + offset, event_name, props });
}

const a = visit('a', 'both');
a(0, 'app_open', mobile);
a(3, 'level_win', win(1, 7));
a(4, 'premium_menu_open', first);
a(4, 'premium_prompt_view', first);
a(5, 'premium_prompt_dismiss', first);
a(6, 'level_start', { li: 10, replay: 0 });
a(7, 'level_start', { li: 10, replay: 1 });
a(8, 'level_win', win(5, 1));
a(8, 'premium_prompt_view', five);
a(9, 'premium_prompt_click', five);
a(9, 'paywall_view', five);
a(10, 'purchase_start', five);
a(11, 'paywall_close', { ...five, reason: 'free' });
a(12, 'level_start', free);
a(15, 'level_win', win(10, 8, 0));
a(15, 'premium_prompt_view', ten);
a(16, 'level_start', { li: 7, replay: 1 });

const b = visit('b', 'both');
b(1, 'app_open', pc);
b(2, 'level_win', win(1, 7));
b(4, 'level_start', { li: 7, replay: 1 });
b(8, 'paywall_view', pick);
b(9, 'paywall_view', pick);
b(10, 'paywall_close', { ...pick, reason: 'close' });
b(11, 'paywall_view', pick);
b(12, 'paywall_close', pick);
b(12, 'level_start', free);
b(18, 'offer_click');
b(19, 'purchase_start', { via: 'settings' });
b(20, 'purchase_restore', { via: 'settings' });
b(21, 'purchase_ok', { via: 'settings' });
b(end, 'purchase_ok');

const c = visit('c');
c(1, 'app_open', pc);
c(2, 'level_win', win(5, 9));
c(2, 'level_start', free);
c(3, 'paywall_view', pick);
c(3, 'paywall_view', pick);
c(5, 'paywall_close', pick);
c(6, 'level_start', { li: 11 });
c(7, 'level_start', { li: 38, kind: 'custom' });
c(8, 'level_win', { ...win(1, 7), demo: 1 });
c(9, 'level_win', { li: 1 });

const d = visit('d');
d(1, 'app_open', mobile);
d(2, 'level_win', win(1, 2));
d(3, 'level_start', { li: 2, replay: 1 });
d(3, 'level_start', free);
d(4, 'level_win', win(5, 2, 0));
d(5, 'level_start', free);
d(6, 'level_win', win(5, 2));
d(7, 'paywall_close', pick);
visit('e', 'd')(8, 'level_start', free);
visit('no-open')(10, 'purchase_restore');
const mixed = visit('versions');
mixed(2, 'app_open', pc);
mixed(3, 'app_open', { ...pc, build: 'v2' });
mixed(end - 1, 'purchase_restore');
const change = visit('device');
change(1, 'app_open', mobile);
change(2, 'app_open', pc);
change(3, 'paywall_view', { via: 'practice', li: 23 });
change(4, 'paywall_close', { via: 'practice', li: 23, reason: 'esc' });
change(4, 'paywall_view', { via: 'practice', li: 23 });
change(5, 'purchase_start', { via: 'practice', li: 23 });
const tenNew = visit('ten-new');
tenNew(1, 'app_open', pc);
tenNew(2, 'level_win', win(10, 8, 0));
tenNew(3, 'level_start', free);
const tenUnknown = visit('ten-unknown');
tenUnknown(2, 'level_win', win(10, 8, 0));
tenUnknown(3, 'level_start', { li: 3 });
const reopen = visit('reopen');
reopen(1, 'app_open', mobile);
reopen(2, 'premium_prompt_click', ten);
reopen(2, 'paywall_view', ten);
reopen(3, 'paywall_view', ten);
reopen(4, 'premium_prompt_click', ten);
reopen(5, 'paywall_view', ten);
visit('foreign', 'external', 2)(0, 'purchase_ok');
visit('early')(-1, 'purchase_ok');

const sql = readFileSync(new URL('./premium-funnel.sql', import.meta.url), 'utf8')
  .replaceAll('{date_from:String}', "'2026-12-01'").replaceAll('{date_to:String}', "'2026-12-02'");

function localRows() {
  const db = new DatabaseSync(':memory:');
  db.exec("ATTACH ':memory:' AS analytics");
  db.exec('CREATE TABLE analytics.events(site_id INTEGER, session_id TEXT, user_id TEXT, timestamp INTEGER, event_name TEXT, props TEXT)');
  const add = db.prepare('INSERT INTO analytics.events VALUES (?,?,?,?,?,?)');
  for (const e of rows)
    add.run(e.site_id, e.session_id, e.user_id, e.timestamp, e.event_name, JSON.stringify(e.props));

  db.function('toString', x => String(x));
  db.function('concat', (a, b) => a + b);
  db.function('toDateTime', (s, tz) => {
    assert.equal(tz, 'Europe/Moscow');
    return Date.parse(s.replace(' ', 'T') + '+03:00') / 1000;
  });
  db.function('addDays', (t, days) => t + day * days);
  db.function('toUnixTimestamp', s => s);
  db.function('JSONExtractRaw', (p, key) => JSON.stringify(JSON.parse(p)[key]) ?? '');
  db.function('JSONExtractString', (p, key) => {
    const v = JSON.parse(p)[key];
    return typeof v === 'string' ? v : '';
  });
  db.function('JSONExtractInt', (p, key) => Number(JSON.parse(p)[key]) || 0);
  const out = db.prepare(sql.replace(/FORMAT JSONEachRow\s*$/, '')).all();
  db.close();
  return out;
}

function clickhouseRows(python) {
  const result = execFileSync(python, ['-c', `
import json, sys
from chdb import session
case = json.load(sys.stdin)
with session.Session() as db:
    db.query("CREATE DATABASE analytics")
    db.query("CREATE TABLE analytics.events(site_id UInt32, session_id String, user_id String, timestamp DateTime, event_name String, props JSON) ENGINE=Memory")
    db.query("INSERT INTO analytics.events FORMAT JSONEachRow\\n" + "\\n".join(map(json.dumps, case['rows'])))
    print(db.query(case['sql']))
`], { encoding: 'utf8', input: JSON.stringify({ rows, sql }) });
  return result.trim().split('\n').map(s => JSON.parse(s));
}

function check(name, run) {
  run();
  console.log('ok', name);
}

function counts(data, metric, origin = '*', device = '*', build = device === '*' ? '*' : 'v1') {
  const hits = data.filter(x => x.metric === metric && x.origin === origin && x.device === device && x.build === build);
  assert.ok(hits.length <= 1, 'Повтор агрегата ' + [metric, origin, device, build]);
  return ['events', 'sessions', 'users'].map(key => Number(hits[0]?.[key] ?? 0));
}

const data = localRows();
const expect = (expected, ...args) => assert.deepEqual(counts(data, ...args), expected, args.join(' / '));
const one = [1, 1, 1];
const zero = [0, 0, 0];
check('Окно МСК, сборки и устройства (@an-premium-funnel-scope)', () => {
  expect([10, 8, 7], 'app_open');
  expect([3, 3, 3], 'app_open', '*', 'mobile');
  expect([3, 3, 3], 'app_open', '*', 'desktop');
  expect(one, 'purchase_restore', '*', 'unknown', 'unknown');
  expect(one, 'purchase_restore', '*', 'desktop', 'mixed');
  expect(one, 'purchase_start', 'practice', 'mixed');
  expect(one, 'purchase_ok');
  for (const name of ['purchase_start', 'purchase_restore', 'purchase_ok'])
    expect(one, name, 'settings', 'desktop');
  expect(zero, 'offer_click');
  assert.deepEqual(Object.keys(data[0]).sort(), ['build', 'device', 'events', 'metric', 'origin', 'sessions', 'users']);
});
check('Предложения, переходы и покупки (@an-premium-funnel-steps)', () => {
  expect([3, 3, 2], 'milestone', 'menu_first');
  expect(one, 'premium_menu_open', 'menu_first');
  expect(one, 'premium_prompt_dismiss', 'menu_first');
  expect([3, 1, 1], 'premium_prompt_view');
  for (const name of ['premium_prompt_view', 'premium_prompt_click', 'paywall_view', 'purchase_start'])
    expect(one, name, 'result_five');
  expect([5, 2, 2], 'paywall_view', 'pick');
  expect(zero, 'purchase_start', 'pick');
  expect([11, 5, 4], 'paywall_view');
});
check('Продолжение, повтор и отказ (@an-premium-funnel-next)', () => {
  expect([4, 3, 3], 'milestone', 'result_five');
  expect([3, 3, 3], 'eligible', 'result_five');
  expect(one, 'next_free', 'menu_first');
  expect(one, 'next_replay', 'menu_first');
  expect(one, 'next_free', 'result_five');
  expect([4, 3, 3], 'paywall_close', 'pick');
  expect(one, 'close_free', 'result_five');
  expect(one, 'close_esc', 'practice');
  expect(one, 'close_button', 'pick');
  expect(one, 'return_free', 'result_five');
  expect(zero, 'return_free', 'practice');
  expect(one, 'return_free', 'pick');
});
check('Неопределённый порядок и дубли (@an-premium-funnel-order)', () => {
  expect(one, 'next_ambiguous', 'result_five');
  expect(one, 'next_ambiguous', 'menu_first');
  expect(one, 'return_ambiguous', 'pick');
  expect(one, 'repeat_suspect', 'pick');
  expect([2, 1, 1], 'repeat_ambiguous', 'pick');
  expect(one, 'repeat_ambiguous', 'practice');
});
check('Выбор в секунду первого показа (@an-premium-funnel-click)', () => {
  expect([3, 1, 1], 'paywall_view', 'result_ten');
  expect(one, 'repeat_ambiguous', 'result_ten');
  expect(zero, 'repeat_suspect', 'result_ten');
});
check('Признак повтора после десятки (@an-premium-funnel-ten)', () => {
  expect(one, 'next_replay', 'result_ten');
  expect(one, 'next_replay', 'result_ten', 'mobile');
  expect(one, 'next_free', 'result_ten', 'desktop');
  expect(one, 'next_ambiguous', 'result_ten', 'unknown', 'unknown');
});
if (process.env.CHDB_PYTHON) {
  check('Сверка с изолированной таблицей ClickHouse', () => {
    const actual = clickhouseRows(process.env.CHDB_PYTHON);
    const sorted = list => list.map(r => [r.build, r.device, r.origin, r.metric, +r.events, +r.sessions, +r.users]).sort();
    assert.deepEqual(sorted(actual), sorted(data));
  });
}
