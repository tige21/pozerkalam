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

const topic=visit('topic');
for(const [i,name] of ['pdd_open','pdd_attempt','pdd_answer','pdd_complete','pdd_practice','paywall_close','pdd_return'].entries())
  topic(i+1,name,{via:'pdd',entry:'result',reason:'free',returning:1,independent:1,answer:'right',access:0});
topic(17,'pdd_choice',{via:'pdd',id:'b32q20',correct:true});
topic(18,'pdd_skip',{via:'pdd',id:'b38q13',answered:false});
topic(12,'pdd_ticket',{via:'pdd',answer:'yield'});
topic(13,'pdd_preview',{via:'pdd',outcome:'complete'});
topic(14,'pdd_preview',{via:'pdd',outcome:'skipped'});
for(const stage of ['a','b']){
  topic(15,'pdd_drive_open',{via:'pdd',stage});
  topic(16,'pdd_drive_start',{via:'pdd',stage,pedal:stage==='a'?'brake':'gas'});
}
topic(10,'pdd_practice',{via:'pdd',entry:'card',access:1});
topic(11,'level_start',{li:31,via:'purchase',pdd_source:'result'});

const sql = readFileSync(new URL('./premium-funnel.sql', import.meta.url), 'utf8')
  .replaceAll('{date_from:String}', "'2026-12-01'").replaceAll('{date_to:String}', "'2026-12-02'");

function localRows(now = start + end) {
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
  db.function('now', () => now);
  db.function('toStartOfDay', (s, tz) => {
    assert.equal(tz,'Europe/Moscow');
    return start + day * Math.floor((s - start) / day);
  });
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
`], { encoding: 'utf8', input: JSON.stringify({ rows, sql:sql.replaceAll('now()', "toDateTime('2026-12-03 00:00:00', 'Europe/Moscow')") }) });
  return result.trim().split('\n').map(s => JSON.parse(s));
}

function check(name, run) {
  try {
    run();
    console.log('INFO',name);
  } catch(e) {
    console.error('ERROR',name);
    throw e;
  }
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
check('Источник темы и самостоятельная проверка (@an-pdd-funnel)',()=>{
  for(const name of ['pdd_open','pdd_attempt','pdd_answer','pdd_complete','pdd_return','pdd_card','pdd_result','pdd_independent_right','pdd_start','pdd_result_locked','pdd_complete_locked'])
    expect(one,name,'pdd');
  for(const name of ['pdd_choice','pdd_skip','pdd_ticket','pdd_preview_complete','pdd_preview_skipped','pdd_open_a','pdd_start_a','pdd_brake_first'])
    expect(one,name,'pdd');
  for(const name of ['pdd_drive_open','pdd_drive_start','pdd_preview']) expect([2,1,1],name,'pdd');
  expect([2,1,1],'pdd_practice','pdd');
  expect(zero,'pdd_practice','other');
  expect(zero,'return_free','pdd');
});
const series = { via: 'pdd', topic: 'series', trial: 'priority', offer: 'ticket' };
const drive = { ...series, id: 'yard', mode: 'drive' };
const theory = { ...series, trial: 'classic', id: 'b32q20', mode: 'theory' };
const trial = visit('trial', 'student');
trial(0, 'app_open', mobile);
trial(1, 'pdd_open', { ...series, returning: 0, access: 0 });
trial(2, 'pdd_view', drive);
trial(3, 'pdd_choice', { ...drive, first: 1, correct: 0 });
trial(4, 'pdd_choice', { ...drive, first: 0, correct: 1 });
const lesson = { ...series, stage: 'series', id: drive.id };
trial(5, 'pdd_drive_open', lesson);
trial(6, 'pdd_drive_start', lesson);
trial(7, 'pdd_attempt', { ...lesson, repeat: 0, solo: 1, outcome: 'route' });
trial(8, 'pdd_attempt', { ...lesson, repeat: 1, solo: 0, outcome: 'safe' });
trial(9, 'pdd_attempt', { ...lesson, repeat: 1, solo: 1, outcome: 'safe' });
const locked = { ...series, id: 'b38q13', mode: 'drive' };
for (const [i, name] of ['pdd_locked', 'paywall_view', 'purchase_start', 'purchase_ok'].entries())
  trial(10 + i, name, locked);
trial(14, 'pdd_drive_start', { ...locked, stage:'series' });
const again = visit('again', 'student');
again(day, 'pdd_open', { ...series, offer:'generic', returning: 1, access: 0 });
again(day + 1, 'purchase_restore', locked);
again(day + 2, 'pdd_view', drive);
const otherTrial = visit('classic');
otherTrial(0, 'pdd_view', theory);
otherTrial(1, 'pdd_choice', { ...theory, first: 1, correct: 1 });
otherTrial(2, 'pdd_skip', theory);
otherTrial(3, 'pdd_view', { ...drive, trial: 'unknown' });
otherTrial(4, 'pdd_ticket', { via: 'pdd', answer: 'yield' });
otherTrial(5, 'paywall_view', theory);
otherTrial(6, 'paywall_view', { ...theory, id: 'b17q20' });
otherTrial(7, 'paywall_view', { ...theory, id: 'b17q20' });
for (const outcome of ['safe', 'rail', 'zone']) {
  const special = visit(outcome);
  for (const repeat of [0, 1])
    special(8 + repeat, 'pdd_attempt', { ...lesson, id: outcome, trial: 'classic', repeat, solo: 1, outcome });
}
const withSeries = localRows();
check('Первая попытка, самостоятельный повтор и оплата конкретного билета', () => {
  const match = (expected, metric, segment, ...rest) =>
    assert.deepEqual(counts(withSeries, metric, 'pdd/' + segment, ...rest), expected, metric + ' ' + segment);
  match([2, 2, 1], 'pdd_open', 'priority');
  match(one, 'pdd_reopen', 'priority');
  match(one, 'pdd_first_free', 'priority/ticket');
  match(one, 'pdd_first_paid', 'priority/ticket');
  match(one, 'pdd_reopen', 'priority/generic');
  match(zero, 'pdd_first_free', 'priority/generic');
  match(zero, 'pdd_first_paid', 'priority/generic');
  match([2, 2, 1], 'pdd_view', 'priority/yard');
  match(one, 'pdd_view', 'priority/drive', 'mobile');
  match(one, 'pdd_choice_first', 'priority/yard');
  match(zero, 'pdd_choice_first_right', 'priority');
  match(one, 'pdd_choice_first_right', 'classic/theory');
  match(one, 'pdd_skip', 'classic/b32q20');
  match(zero, 'pdd_drive_open', 'classic');
  for (const metric of ['pdd_drive_open', 'pdd_drive_start', 'pdd_attempt_first', 'pdd_solo_repeat', 'pdd_solo_repeat_safe'])
    match(metric==='pdd_drive_start'?[2,1,1]:one, metric, 'priority/drive');
  match(zero, 'pdd_attempt_first_safe', 'priority/yard');
  match([3, 3, 3], 'pdd_attempt_first_safe', 'classic/drive');
  match([3, 3, 3], 'pdd_solo_repeat_safe', 'classic/drive');
  match([3, 1, 1], 'pdd_attempt', 'priority/yard');
  for (const metric of ['pdd_locked', 'paywall_view', 'purchase_start', 'purchase_ok', 'purchase_restore']) {
    match(one, metric, 'priority/b38q13');
    match(one, metric, 'priority/drive');
    match(zero, metric, 'priority/yard');
  }
  match([2, 2, 2], 'pdd_ticket', 'bonus');
  match(one, 'pdd_complete', 'bonus');
  match(zero, 'pdd_ticket', 'priority');
  match(zero, 'pdd_view', 'unknown');
  match(one, 'repeat_suspect', 'classic/theory');
  assert.deepEqual(counts(withSeries, 'purchase_ok'), [2, 2, 2]);
  assert.deepEqual(counts(withSeries, 'pdd_open', 'pdd'), [3, 3, 2]);
});
check('Педаль в купленном билете после первой пробы (@an-pdd-first-paid-drive)', () => {
  const size=rows.length;
  for(const name of ['другой билет','одновременно','другой сеанс','восстановление','другой вариант','без педали']){
    const step=visit(name);
    step(1,'pdd_open',{...series,returning:0,access:0});
    step(2,name==='восстановление'?'purchase_restore':'purchase_ok',locked);
    const drive=name==='другой сеанс'?visit('после',name):step;
    drive(name==='одновременно'?2:3,name==='без педали'?'pdd_drive_open':'pdd_drive_start',
      {...locked,stage:'series',offer:name==='другой вариант'?'generic':'ticket',id:name==='другой билет'?'b12q15':locked.id});
  }
  assert.deepEqual(counts(localRows(),'pdd_first_paid_drive','pdd/priority/ticket'),one);
  rows.length=size;
});
const finish={...locked,launch:'landing',source:'results',summary:'clean',drives:2,forecast:1};
const logged=visit('offer');
logged(1,'app_open',mobile);
logged(2,'pdd_open',{...series,launch:'landing',access:0,returning:0});
logged(3,'pdd_drive_start',{...lesson,launch:'landing',id:'b11q15'});
logged(4,'pdd_attempt',{...lesson,launch:'landing',id:'b11q15',outcome:'safe',repeat:1,solo:0});
logged(5,'pdd_attempt',{...lesson,launch:'landing',id:'b11q15',outcome:'safe',repeat:1,solo:1,corrected:1});
logged(6,'pdd_attempt',{...lesson,launch:'landing',id:'b12q15',outcome:'cut',repeat:1,solo:1});
logged(7,'pdd_results',{...finish,forecast:0});
logged(7,'pdd_offer_view',{...finish,forecast:0});
visit('isolated')(1,'pdd_drive_start',{...lesson,id:'b12q15',launch:'landing'});
for(const [i,name] of ['pdd_forecast','pdd_locked','paywall_view','auth_start','auth_ok','purchase_start','purchase_ok'].entries())
  logged(8+i,name,finish);
logged(20,'pdd_drive_start',{...finish,stage:'series'});
for(const summary of ['skips','mistakes','mixed']){
  const ref={...finish,summary,forecast:0,drives:summary==='skips'?0:1};
  logged(21,'pdd_results',ref);
  logged(22,'pdd_locked',ref);
  logged(23,'paywall_close',ref);
  logged(24,'pdd_return',ref);
}
logged(26,'pdd_locked',{...locked,source:'catalog'});
logged(27,'purchase_restore',{...locked,source:'catalog'});
logged(28,'pdd_locked',{...locked,source:'bogus'});

const tomorrow=visit('next-drive','offer');
tomorrow(day,'app_open',mobile);
tomorrow(day+1,'pdd_drive_start',{...lesson,id:'b37q8'});
for(const kind of ['same','free','theory','restore','outside','different','no-user','late','build']){
  const user=kind==='no-user'?'':kind;
  const buy=visit(kind,user);
  buy(0,'app_open',pc);
  buy(kind==='late'?day:day-1,kind==='restore'?'purchase_restore':'purchase_ok',{...locked,source:'catalog'});
  const next=visit(kind+'-next',kind==='different'?'another':user);
  next(day,'app_open',kind==='build'?{...pc,build:'v2'}:pc);
  next(kind==='outside'?end:day+2,kind==='theory'?'pdd_view':'pdd_drive_start',
    {...lesson,id:kind==='free'?'b12q15':kind==='same'?locked.id:'b37q8'});
}
const report=localRows();
check('Вход, итоги, прогноз и исправление ошибки (@an-premium-funnel-pdd)',()=>{
  const expect=(expected,metric,suffix)=>assert.deepEqual(counts(report,metric,'pdd/priority/'+suffix),expected,metric+' '+suffix);
  for(const name of ['pdd_open','pdd_trial_pedal','pdd_pair_passed','pdd_helped_repeat_safe','pdd_corrected','pdd_repeat_error'])
    expect(one,name,'landing');
  for(const name of ['pdd_offer_view','pdd_forecast','pdd_locked','paywall_view','auth_start','auth_ok','purchase_start','purchase_ok','pdd_first_paid_drive'])
    expect(one,name,'results/clean');
  for(const summary of ['skips','mistakes','mixed']){
    expect(one,'pdd_locked','results/'+summary);
    expect(one,'pdd_return','results/'+summary);
    expect(zero,'pdd_pair_passed','results/'+summary);
    expect(zero,'pdd_offer_view','results/'+summary);
  }
  expect(one,'pdd_locked','catalog');
  expect([2,2,2],'purchase_restore','catalog');
  expect([2,2,2],'pdd_locked','unknown');
  expect([4,1,1],'pdd_locked','results');
  expect(one,'purchase_ok','results/forecast');
  expect([3,1,1],'paywall_close','results/no_forecast');
  expect(zero,'pdd_first_paid_drive','catalog');
  assert.deepEqual(counts(report,'pdd_locked','pdd/priority/b38q13'),[7,2,2]);
});
check('Новый платный заезд на следующий день МСК (@an-premium-funnel-return)',()=>{
  const incomplete=localRows(start+end-1);
  assert.deepEqual(counts(incomplete,'pdd_next_day_eligible'),zero);
  assert.deepEqual(counts(incomplete,'pdd_next_day_other'),zero);
  assert.deepEqual(counts(report,'pdd_next_day_eligible','pdd/priority/catalog'),[6,6,6]);
  assert.deepEqual(counts(report,'pdd_next_day_other','pdd/priority/catalog'),zero);
  assert.deepEqual(counts(report,'pdd_next_day_eligible','pdd/priority/results'),one);
  assert.deepEqual(counts(report,'pdd_next_day_other','pdd/priority/results'),one);
});
if (process.env.CHDB_PYTHON) {
  check('Сверка с изолированной таблицей ClickHouse', () => {
    const actual = clickhouseRows(process.env.CHDB_PYTHON);
    const sorted = list => list.map(r => [r.build, r.device, r.origin, r.metric, +r.events, +r.sessions, +r.users]).sort();
    assert.deepEqual(sorted(actual), sorted(report));
  });
}
