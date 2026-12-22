#!/usr/bin/env node
/* Гейт устойчивости кадра: ломает игру изнутри (бросает исключение в HUD, в рендере, в таймере)
   и проверяет, что цикл живёт, консоль получает одну запись, а крэш-отчёт уходит в приёмник
   отзывов ровно один раз за сессию и молчит под headless. Плюс мусор в trainer_progress и
   пустой doAct — то, что раньше роняло win() и кнопки.
   Запуск (playwright-core во временной папке, см. cockpit-shots.mjs):
     PW_DIR=/tmp/pw node tools/crash-check.mjs
   Вывод: строка на проверку (ok/ПРОВАЛ) и итоговый JSON; код 1, если хоть одна провалена. */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PW_DIR || '/tmp/pw';
const FB_URL = 'https://pozerkalam.space/api/feedback';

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

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], reports = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.route(FB_URL, async route => {
  try { reports.push(JSON.parse(route.request().postData() || '{}')); } catch { reports.push({ bad: true }); }
  await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
});

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log((ok ? '  ok   ' : 'ПРОВАЛ ') + name + (detail ? ' — ' + detail : '')); };

const url = 'file://' + path.join(ROOT, 'index.html') + '?nocache=' + Date.now();
await page.goto(url);
await page.evaluate(() => { for (const k of ['trainer_seen', 'trainer_hint', 'trainer_drive']) localStorage.setItem(k, '1');
  localStorage.setItem('trainer_runs', '9'); localStorage.setItem('trainer_touch', '0'); });
await page.goto(url + 'r');
await page.waitForTimeout(400);
await page.evaluate(() => { doAct('start'); loadLevel(0); selectGear('D'); });
await page.waitForTimeout(300);

/* 1. исключение в HUD: мир идёт, консоль — одна запись, тост на карточке */
const before = await page.evaluate(() => ({ t: game.t, n: Object.keys(crashN).length }));
await page.evaluate(() => { window.CRASH_REPORT_FORCE = true; window.__setClear = setClear; setClear = () => { throw new Error('boom-hud'); }; });
await page.waitForTimeout(1000);
const afterHud = await page.evaluate(() => ({ t: game.t, faces: facesFrame, hits: crashN.hud || 0, sent: crashSent,
  coach: (document.getElementById('coach') || { textContent: '' }).textContent }));
const crashErrs = errors.filter(e => e.includes('[crash]'));
check('исключение в HUD не останавливает кадр, консоль получает одну запись (@app-crash-hud-survives)',
  afterHud.t > before.t + 0.5 && afterHud.faces > 0 && afterHud.hits > 30 && crashErrs.length === 1 && /перезапусти уровень/.test(afterHud.coach),
  JSON.stringify({ dt: +(afterHud.t - before.t).toFixed(2), faces: afterHud.faces, hits: afterHud.hits, errs: crashErrs.length, toast: /перезапусти/.test(afterHud.coach) }));

/* 2. отчёт ушёл один раз с контекстом; второе место отчёт не шлёт */
await page.waitForTimeout(200);
const r0 = reports[0] || {};
await page.evaluate(() => { const orig = render; render = () => { throw new Error('boom-render'); }; setTimeout(() => { render = orig; }, 300); });
await page.waitForTimeout(600);
const afterRender = await page.evaluate(() => ({ renderHits: crashN.render || 0, t: game.t }));
check('крэш-отчёт уходит один раз за сессию: kind bug, текст [crash] hud, ctx с build и уровнем (@app-crash-report-once)',
  reports.length === 1 && r0.kind === 'bug' && /^\[crash\] hud: boom-hud/.test(r0.text || '') && r0.ctx && r0.ctx.build && r0.ctx.level && afterRender.renderHits > 5,
  JSON.stringify({ reports: reports.length, kind: r0.kind, text: (r0.text || '').split('\n')[0], build: r0.ctx && r0.ctx.build, level: r0.ctx && r0.ctx.level, renderHits: afterRender.renderHits }));

/* 3. необработанная ошибка вне кадра — отчёт с where=window */
await page.evaluate(() => { crashSent = false; setTimeout(() => { throw new Error('boom-async'); }, 0); });
await page.waitForTimeout(400);
const r1 = reports[1] || {};
check('window.onerror шлёт отчёт с местом window (@app-crash-window-error)',
  reports.length === 2 && /^\[crash\] window: boom-async/.test(r1.text || ''), JSON.stringify({ reports: reports.length, text: (r1.text || '').split('\n')[0] }));

/* 3а. полноэкранный режим на компьютере: Chrome отклоняет screen.orientation.lock() всегда, и отказ
   уходил владельцу как «[crash] promise» (три ложных отчёта 07–10.10, доска #298), сжигая единственный
   отчёт сессии — настоящий крэш после этого уже не приходил */
await page.evaluate(() => {
  crashSent = false; window.__lockCalls = 0;
  window.__rfs = document.documentElement.requestFullscreen;
  document.documentElement.requestFullscreen = () => Promise.resolve();
  Object.defineProperty(screen.orientation, 'lock', { configurable: true, writable: true, value: () => {
    window.__lockCalls++;
    return Promise.reject(new DOMException('screen.orientation.lock() is not available on this device.', 'NotSupportedError'));
  } });
  toggleFull();
});
await page.waitForTimeout(400);
const nLock = reports.length;
const lock = await page.evaluate(() => ({ calls: window.__lockCalls, sent: crashSent }));
await page.evaluate(() => { setTimeout(() => { throw new Error('boom-after-lock'); }, 0); });
await page.waitForTimeout(400);
const rLock = reports[nLock] || {};
check('отказ screen.orientation.lock() в полноэкранном режиме не шлёт отчёт и не сжигает его (@app-crash-fullscreen-lock)',
  lock.calls === 1 && nLock === 2 && !lock.sent && reports.length === 3 && /^\[crash\] window: boom-after-lock/.test(rLock.text || ''),
  JSON.stringify({ lockCalls: lock.calls, reportsAfterLock: nLock - 2, burned: lock.sent, next: (rLock.text || '').split('\n')[0] }));
await page.evaluate(() => { document.documentElement.requestFullscreen = window.__rfs; delete screen.orientation.lock; });

/* 4. без обхода под headless отчёт молчит, кадр всё равно жив */
await page.evaluate(() => { crashSent = false; delete crashN.hud; window.CRASH_REPORT_FORCE = false; setClear = window.__setClear; });
const n0 = reports.length;
await page.evaluate(() => { setClear = () => { throw new Error('boom-silent'); }; });
await page.waitForTimeout(500);
const silent = await page.evaluate(() => ({ hits: crashN.hud || 0, sent: crashSent, webdriver: navigator.webdriver, t: game.t }));
check('под headless (navigator.webdriver) отчёт не уходит, кадр живёт (@app-crash-headless-silent)',
  reports.length === n0 && !silent.sent && silent.hits > 10 && silent.webdriver === true, JSON.stringify(silent));

/* 5. мусор в trainer_progress не роняет прогресс и победу */
await page.evaluate(() => { setClear = window.__setClear; });
const prog = await page.evaluate(() => {
  const out = {};
  localStorage.setItem('trainer_progress', '[1,2]'); progMigrated = true;
  out.arr = JSON.stringify(progAll());
  localStorage.setItem('trainer_progress', '{"x":5,"y":{"n":"3","clean":null},"z":null}');
  out.obj = JSON.stringify(progAll());
  try { progAdd('t', 10, 0); out.add = JSON.stringify(progOf('t')); } catch (e) { out.addErr = e.message; }
  try { game.done = false; win(); out.won = game.done && !!document.querySelector('.ov, #ov, [data-act="next"]'); } catch (e) { out.winErr = e.message; }
  return out;
});
check('мусор в trainer_progress вычищается, progAdd и win() не бросают (@app-progress-garbage)',
  prog.arr === '{}' && /"y":\{"n":3,"clean":0\}/.test(prog.obj) && !/"x"|"z"/.test(prog.obj) && prog.add && !prog.addErr && prog.won && !prog.winErr, JSON.stringify(prog));

/* 6. пустое действие */
const empty = await page.evaluate(() => { try { doAct(); doAct(''); doAct(null); return 'ok'; } catch (e) { return e.message; } });
check('doAct без действия не бросает (@app-doact-empty)', empty === 'ok', empty);

/* 7. скрипт игры не запустился (CSP срезал его посреди выкатки, обрыв сети) — игрок видит не пустую
   карточку, а что делать. CSP script-src 'none' воспроизводит то, что делает браузер при чужом хэше */
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p2 = await ctx.newPage();
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  await ctx.route('**/*', r => r.request().url().split('#')[0] === 'https://pozerkalam.space/play/'
    ? r.fulfill({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "script-src 'none'" }, body: html })
    : r.fulfill({ status: 404, body: '' }));
  await p2.goto('https://pozerkalam.space/play/#auth=x');
  await p2.waitForTimeout(400);
  const b = await p2.evaluate(() => ({ ov: getComputedStyle(document.getElementById('overlay')).display,
    text: document.getElementById('ovCard').textContent.trim(), ran: typeof window.loadLevel }));
  check('скрипт не запустился — в карточке «обнови страницу», а не пустота (@app-boot-blocked-hint)',
    b.ran === 'undefined' && b.ov !== 'none' && /обнови страницу/.test(b.text), JSON.stringify(b));
  const ok = await page.evaluate(() => document.getElementById('ovCard').textContent);
  check('при обычной загрузке подсказки о сбое на экране нет (@app-boot-blocked-hint)', !/обнови страницу/.test(ok), ok.slice(0, 60));
  await ctx.close();
}

const recovery=await page.evaluate(()=>{
  const name=LEVELS[6].name;
  for(const l7 of [0,-1,'1',.5,true,{},1e30]){
    localStorage.setItem(PROG_KEY,JSON.stringify({__novice_returns_v1:{l7,l9:l7}}));
    if(progPassed(name) || progAll().__novice_returns_v1) return 'некорректный счётчик';
  }
  for(const [count,len] of [[200,1],[190,370]]){
    const raw=JSON.stringify(Object.fromEntries(Array.from({length:count},(_,i)=>['a'+i,{label:'a'.repeat(len)}])));
    localStorage.setItem(PROG_KEY,raw);
    loadLevel(6);game.restores=1;win();
    if(localStorage.getItem(PROG_KEY)!==raw || !/не сохрани/i.test(ovCard.innerText)) return 'переполнение '+count;
  }
  return 'ok';
});
check('защита от ложных зачётов и переполнения (@app-novice-storage)',recovery==='ok',recovery);

{
  const p = await browser.newPage({ viewport: { width:1280, height:720 } });
  const faults = [];
  p.on('pageerror', e => faults.push(e.stack?.split('\n').slice(0,2).join(' ') || e.message));
  p.on('console', m => { if (m.type()==='error' && m.text().includes('[crash]')) faults.push(m.text()); });
  await p.route(/^https?:/, r => r.abort());
  p.setDefaultTimeout(3000);
  for (const [li,mode,retry] of [[1,'manual'],[1,'guided'],[1,'guided',true],[6,'manual']]) for (const play of [false,true]) {
    const at = faults.length;
    await p.goto(url);
    await p.evaluate(({li,mode})=>{
      openLevel(li,'pick');
      if(mode==='guided'){ doAct('pause'); doAct('guide'); }
    },{li,mode});
    if(retry) await p.keyboard.press('r');
    const setup = await p.evaluate(()=>({mode:game.lesson.mode, line:level.marks.stop?.pts[0].u, number:levelNumber(game.li)}));
    await p.keyboard.press('k');
    const editing = await p.locator('#edpal [data-act="play"]').isVisible();
    if(play && editing){
      await p.locator('#edpal [data-act="play"]').click();
      const afterPlay = faults.length;
      await p.keyboard.press('Enter');
      const started = await p.evaluate(()=>car.sel==='D' && !$('edpal').contains(document.activeElement));
      check('старт на черновике после № '+setup.number+' (@app-crash-draft-enter)',
        started && faults.length===afterPlay, JSON.stringify({started,errors:faults.slice(afterPlay)}));
    }else await p.keyboard.press('k');
    const exit = await p.evaluate(play=>!editor && !driveGuide && (play
      ? !paused && level.def.custom && level.def.slot===-1
      : paused && menu.scr==='levels' && menu.tab==='own'),play);
    const levels = [];
    if(exit) for(const i of [6,1]){
      await p.evaluate(i=>openLevel(i,'pick'),i);
      await p.keyboard.press('Enter');
      levels.push(await p.evaluate(i=>game.li===i && !paused && car.sel==='D' &&
        (i!==1 || level.marks.stop.pts[0].u===4.7 && level.marks.ghost.u===4.9),i));
    }
    check('выход из редактора после № '+setup.number+' · '+mode+(retry?' после R':'')+' · '+(play?'пробовать':'K')+' (@app-crash-bay-editor)',
      setup.mode===mode && (li!==1 || setup.line===(mode==='guided'?5.13:4.7)) &&
      editing && exit && levels.every(Boolean) && faults.length===at,
      JSON.stringify({setup,editing,exit,levels,errors:faults.slice(at)}));
  }
  await p.close();
}

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(JSON.stringify({ total: results.length, failed: failed.length, names: failed.map(f => f.name) }));
process.exit(failed.length ? 1 : 0);
