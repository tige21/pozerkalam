#!/usr/bin/env node
/* Главное меню, пауза и машина на подиуме — коды app-menu в specs/features/app/menu.feature.
   Запуск (playwright-core ставится во временную папку, см. cockpit-shots.mjs):
     PW_DIR=/tmp/pw node tools/menu-check.mjs
     FAULT=sections|tabs|tabsreach|esc|pausebtn|fit|persist|play|resexit|rowfill|showroom|hud|proflayout PW_DIR=/tmp/pw node tools/menu-check.mjs
   FAULT ломает одно поведение в странице — соответствующая проверка обязана покраснеть, иначе она
   зелёная по построению.
   Вывод: строка на проверку (ok/ПРОВАЛ) и итоговый JSON; код 1, если хоть одна провалена. */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PW_DIR || '/tmp/pw';
const FAULT = process.env.FAULT || '';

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
const url = (process.env.URL || 'file://' + path.join(ROOT, 'index.html')) + '?nocache=' + Date.now();
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log((ok ? '  ok   ' : 'ПРОВАЛ ') + name + (detail && !ok ? ' — ' + detail : '')); };
const errors = [];

/* поломки — подменой функций и стилей уже загруженной страницы, код игры не трогается */
const FAULTS = {
  sections: () => { menuBack = function () { menuGo('main'); }; },
  esc: () => { escAct = function () {}; },
  pausebtn: () => { const s = document.createElement('style'); s.textContent = '#pauseBtn{display:none!important}'; document.head.appendChild(s); },
  fit: () => { const s = document.createElement('style'); s.textContent = '#overlay .mm-item,#overlay .pstack button{padding:40px 18px!important}'; document.head.appendChild(s); },
  persist: () => { setOpt = function (k, v) { opt[k] = !!v; }; setRefs = function (v) { opt.refs = v; }; },
  play: () => { playTarget = function () { return { i: 0, why: 'FAULT' }; }; },
  /* итоги без выхода в главное меню — заголовок, как был до 13.10.2026 */
  resexit: () => { resHead = function (t) { return '<h1>' + t + '</h1>'; }; },
  /* прежние ряды: ходы карточки строкой по своей ширине, сетки с сиротой, кнопки раздела островком слева */
  rowfill: () => { const s = document.createElement('style'); s.textContent = '#overlay .acts{display:block!important}#overlay .acts>button{margin:18px 8px 0 0!important}'
    + '#overlay .winacts{display:flex!important}#overlay .winacts button{width:auto!important}.lvgrid>button{grid-column:auto!important}'
    + '#overlay .pstack button{grid-column:auto!important}#overlay .pstack button:first-child{grid-column:1/-1!important}#overlay .mbody>button{width:auto!important}'
    + '#overlay .mstack{align-items:flex-start!important}#overlay .mstack button{width:auto!important}#overlay .mtabs button{flex:none!important}'
    + 'body:not(.touch) .mtabs{display:flex!important}'; document.head.appendChild(s); },
  showroom: () => { drawShowroom = function () { ctx.fillStyle = '#0e151f'; ctx.fillRect(0, 0, W, H); }; },
  hud: () => { const s = document.createElement('style'); s.textContent = 'body.menu #bar,body.menu #coach{display:flex!important}'; document.head.appendChild(s); },
  tabs: () => { const s = document.createElement('style'); s.textContent = '.lvgrid[hidden]{display:grid!important}'; document.head.appendChild(s); },
  /* прежний ряд вкладок: одна строка без переноса, открытая вкладка не прокручивается в поле зрения */
  tabsreach: () => { const s = document.createElement('style'); s.textContent = '.mtabs{flex-wrap:nowrap!important;overflow-x:auto!important}'; document.head.appendChild(s);
    mtabsSync = function () {}; },
  /* прежняя вёрстка профиля: плитки автосеткой с сиротой, кнопки входа в две колонки с переносом, чип без предела */
  proflayout: () => { const s = document.createElement('style'); s.textContent = '.ptiles{grid-template-columns:repeat(auto-fill,minmax(140px,1fr))!important}'
    + '.ptile{grid-column:auto!important}body.compact #overlay .acctbtns{grid-template-columns:1fr 1fr!important}#overlay .acctbtns button{white-space:normal!important}'
    + '#overlay .mm-chip{max-width:none!important}#overlay .mm-note.policynote{display:block!important}'; document.head.appendChild(s); },
};
if (FAULT && !FAULTS[FAULT]) { console.error('неизвестный FAULT: ' + FAULT); process.exit(2); }

async function open(vp, opts = {}) {
  const p = await browser.newPage({ viewport: vp, deviceScaleFactor: opts.dpr || 1, hasTouch: !!opts.touch, isMobile: !!opts.touch });
  p.on('pageerror', e => { if (!/ServiceWorker/.test(e.message)) errors.push(vp.width + 'x' + vp.height + ': ' + e.message); });
  await p.goto(url);
  await p.evaluate((t) => {
    localStorage.clear();
    for (const k of ['trainer_seen', 'trainer_hint', 'trainer_drive']) localStorage.setItem(k, '1');
    localStorage.setItem('trainer_runs', '9'); localStorage.setItem('trainer_touch', t ? '1' : '0');
  }, !!opts.touch);
  await p.reload(); await p.waitForTimeout(500);
  if (FAULT) await p.evaluate(`(${FAULTS[FAULT].toString()})()`);
  return p;
}
/* исключение внутри блока — провал его требования, а не обрыв прогона: под FAULT страница ведёт себя
   неожиданно, и следующий шаг блока может не найти кнопку */
async function guard(code, fn) {
  const before = results.length;
  try { await fn(); }
  catch (e) { if (results.length === before) check('исключение в проверке (@' + code + ')', false, String(e.message).split('\n')[0]); }
  for (const pg of browser.contexts().flatMap(c => c.pages())) await pg.close().catch(() => {});
}
const state = (p) => p.evaluate(() => ({ scr: menu.scr, from: menu.from, root: menu.root, menuCls: document.body.classList.contains('menu'),
  ov: ovEl.style.display !== 'none', lay: ovEl.className, paused, li: game.li, done: game.done }));

await guard('app-novice-milestone', async () => {
  const page = await open({width:1280,height:720});
  const result = await page.evaluate(() => {
    const totals = {1:0,5:0,10:0,repeat:0};
    for(let mask=0;mask<1024;mask++){
      const before = {};
      for(let j=0;j<10;j++) if(mask & 1<<j) before[LEVELS[levelAt(j+1)].name]={n:1};
      for(let j=0;j<10;j++){
        const li=levelAt(j+1), bit=1<<j, after={...before,[LEVELS[li].name]:{n:1}};
        const expected = mask & bit ? 0 : (mask|bit)===1023 ? 10 :
          (mask&31)!==31 && ((mask|bit)&31)===31 ? 5 : mask===0 ? 1 : 0;
        const actual=courseMilestone(li,before,after);
        if(actual!==expected) return {mask,j,expected,actual};
        if(actual) totals[actual]++;
        if(mask&bit) totals.repeat++;
      }
    }
    return totals;
  });
  check('порядок зачётов и совпадение рубежей (@app-novice-milestone)',
    result[1]===10 && result[5]===155 && result[10]===10 && result.repeat===5120,JSON.stringify(result));
});

await guard('app-novice-real-finish',async()=>{
  const page=await open({width:1280,height:720});
  const result=await page.evaluate(()=>{
    const finish=(n,auto=false)=>{
      openLevel(levelAt(n),'pick');
      if(auto) demo={};
      win();
      return game.milestone;
    };
    const seen=[finish(5,true),finish(5),finish(1),finish(2),finish(3),finish(4),finish(4)];
    localStorage.clear();
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=()=>{throw new Error('full')};
    try{ seen.push(finish(1)); }finally{ Storage.prototype.setItem=write; }
    seen.push(finish(1));
    return seen;
  });
  check('демонстрация, повтор и ошибка сохранения не вызывают предложение (@app-novice-real-finish)',
    result.join() === '0,0,0,0,0,5,0,0,1', JSON.stringify(result));
});

await guard('app-novice-premium-quiet',async()=>{
  const page=await browser.newPage({viewport:{width:1366,height:768},serviceWorkers:'block'});
  await page.route('**/*',r=>r.request().isNavigationRequest()
    ? r.fulfill({contentType:'text/html',path:path.join(ROOT,'index.html')}) : r.abort());
  await page.addInitScript(()=>{ window.AUTH_PROVIDERS=['vk']; window.PREMIUM_WEB=true; });
  await page.goto('https://game.test/play/');
  const state=await page.evaluate(async()=>{
    const info=()=>!!ovCard.querySelector('[data-act="premium-info"]');
    const finish=n=>{ openLevel(levelAt(n),'pick'); win(); };
    const seen=[info()];
    finish(1); seen.push(info()); menuGo('main'); seen.push(info());
    await new Promise(resolve=>requestAnimationFrame(resolve));
    menuGo('settings'); menuGo('main'); seen.push(info());
    for(const n of [2,3,4,5]) finish(n);
    const five=ovCard.querySelector('[data-act="next"]')?.textContent;
    seen.push(info()); finish(5); seen.push(info());
    for(const n of [6,7,8,9,10]) finish(n);
    const ten=ovCard.innerText;
    seen.push(info()); doAct('premium-info');
    return {seen,five,ten};
  });
  await page.goBack({timeout:2000}).catch(()=>{});
  const back=await page.evaluate(()=>location.hostname==='game.test' && game.done && !!ovCard.querySelector('[data-act="again"]'));
  if(back) await page.reload();
  const after=back && await page.evaluate(()=>!ovCard.querySelector('[data-act="premium-info"]') && /Играть бесплатно/.test(ovCard.textContent));
  check('приглашения не повторяются, «Назад» возвращает на финиш (@app-novice-premium-quiet)',
    state.seen.join()==='false,false,true,false,true,false,true' && /Дальше бесплатно/.test(state.five)
    && /10 бесплатных/.test(state.ten) && /Повторить бесплатно/.test(state.ten) && back && after, JSON.stringify({state,back,after}));
});

/* ---------- разделы и «Назад» ---------- */
await guard('app-menu-focus', async () => {
  const issues = [];
  for (const [width,height] of [[1280,720],[844,390],[667,375],[568,320]]) {
    const p = await open({width,height},{touch:width<1000});
    const result = await p.locator('.mm-col > button').evaluateAll(buttons=>{
      const first=buttons.slice(0,4), modes=first.slice(1,3);
      return {
        order:first.map(b=>b.dataset.act).join(),
        labels:modes.map(b=>b.querySelector('span')?.innerText).join(),
        highlighted:modes.every(b=>getComputedStyle(b).background!==getComputedStyle(first[3]).background),
        fit:modes.every(b=>{
          const r=b.getBoundingClientRect();
          return r.top>=0 && r.bottom<=innerHeight && b.scrollWidth<=b.clientWidth+1 &&
            document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===b;
        })
      };
    });
    if (result.order!=='play,menu:pdd,menu:exam,menu:levels' || !result.fit || !result.highlighted ||
        !/^2 бесплатно,готовность 0\s*%$/.test(result.labels)) issues.push([width,result]);
    for (const mode of ['pdd','exam']) {
      await p.locator('.mm-col [data-act="menu:'+mode+'"]').click({timeout:2500});
      if ((await state(p)).scr!==mode) issues.push([width,mode]);
      await p.locator('#overlay [data-act="back"]').click({timeout:2500});
    }
    await p.close();
  }
  check('билеты и экзамен выделены сразу после «Играть» (@app-menu-focus)', !issues.length, JSON.stringify(issues));
});

await guard('app-menu-sections', async () => {
  const p = await open({ width: 1280, height: 720 });
  const bad = [];
  for (const sec of ['levels', 'exam', 'profile', 'settings', 'help']) {
    for (const how of ['back', 'Escape']) {
      await p.evaluate((s) => { const b = document.querySelector('#overlay .mm-col [data-act="menu:' + s + '"]'); if (b) b.click(); }, sec);
      const a = await state(p);
      if (a.scr !== sec || a.lay !== 'lay-panel' || !a.menuCls) bad.push(sec + ': открылся ' + JSON.stringify(a));
      if (how === 'back') await p.evaluate(() => { const b = document.querySelector('#overlay [data-act="back"]'); if (b) b.click(); });
      else await p.keyboard.press('Escape');
      const b = await state(p);
      if (b.scr !== 'main') bad.push(sec + ' ' + how + ' → ' + b.scr);
    }
  }
  await p.evaluate(() => doAct('play'));
  for (const sec of ['settings', 'levels']) {
    await p.keyboard.press('Escape');
    await p.evaluate((s) => { const b = document.querySelector('#overlay [data-act="menu:' + s + '"]'); if (b) b.click(); }, sec);
    await p.keyboard.press('Escape');
    const b = await state(p);
    if (b.scr !== 'pause') bad.push('пауза → ' + sec + ' → Esc → ' + b.scr);
    await p.keyboard.press('Escape');
  }
  /* вкладка «Уровни» показывает на экране только свои карточки — считается по прямоугольникам, а не по атрибуту */
  const tabs = await p.evaluate(() => LEVEL_TABS.map(([k]) => { menuGo('levels', k, 'main');
    const shown = [...document.querySelectorAll('.lvcard')].filter(c => c.getBoundingClientRect().height > 0).length;
    const own = LEVELS.filter((l, i) => levelTab(i) === k).length;
    return { k, shown, own }; }));
  for (const t of tabs) if (t.shown !== t.own) bad.push('вкладка ' + t.k + ': на экране ' + t.shown + ' карточек из ' + t.own);
  await p.evaluate(() => { menuGo('pause'); doAct('resume'); });
  await p.keyboard.press('KeyL');
  const l = await state(p);
  await p.keyboard.press('Escape');
  const g = await state(p);
  if (l.scr !== 'levels' || l.from !== 'game' || g.ov || g.paused) bad.push('L в игре → ' + JSON.stringify(l) + ' → Esc → ' + JSON.stringify(g));
  check('каждый раздел открывается панелью, «Назад» и Esc ведут туда, откуда пришли (@app-menu-sections)', bad.length === 0, bad.join(' | '));
  await p.close();
});

/* ---------- Esc и пауза ---------- */
await guard('app-menu-esc-pause', async () => {
  const p = await open({ width: 1280, height: 720 });
  const bad = [];
  await p.evaluate(() => doAct('play'));
  await p.keyboard.press('Escape');
  const a = await state(p);
  if (a.scr !== 'pause' || !a.paused) bad.push('Esc в уровне → ' + JSON.stringify(a));
  const t0 = await p.evaluate(() => game.t); await p.waitForTimeout(300);
  if ((await p.evaluate(() => game.t)) !== t0) bad.push('на паузе время уровня идёт');
  await p.keyboard.press('Escape');
  const b = await state(p);
  if (b.ov || b.paused) bad.push('второй Esc → ' + JSON.stringify(b));
  await p.evaluate(() => { openLevel(examLevelIdx(), 'pick'); doAct('brief'); });
  await p.keyboard.press('Escape');
  const ex = await p.evaluate(() => ({ scr: menu.scr, abort: !!document.querySelector('#overlay [data-act="exam-abort"]'),
    route: !!document.querySelector('#overlay [data-act="route"]') }));
  if (ex.scr !== 'pause' || !ex.abort || !ex.route) bad.push('экзамен: ' + JSON.stringify(ex));
  await p.evaluate(() => { doAct('exam-abort'); doAct('exam-exit'); doAct('back'); openLevel(0, 'pick'); game.hits = 0; game.t = 9; win(); });
  await p.keyboard.press('Escape');
  const w = await state(p);
  if (!w.done || !w.ov) bad.push('итоги закрылись по Esc: ' + JSON.stringify(w));
  check('Esc в уровне — пауза, повторный — игра; на экзамене «Прервать» и «Маршрут»; итоги Esc не закрывает (@app-menu-esc-pause)',
    bad.length === 0, bad.join(' | '));
  await p.close();
});

/* ---------- телефон: кнопка паузы ---------- */
const phones = [[568, 320], [667, 375], [740, 360], [844, 390], [932, 430]];
await guard('app-menu-pause-touch', async () => {
  const bad = [];
  for (const [w, h] of phones) {
    const p = await open({ width: w, height: h }, { touch: true, dpr: 2 });
    const r = await p.evaluate(() => {
      doAct('play'); document.getElementById('thelp').classList.remove('on'); paused = false; updateHUD();
      const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect();
        return r.width > 0 && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; };
      const btn = box(document.getElementById('pauseBtn'));
      const others = { тормоз_газ: box(document.querySelector('.tdrive')), руль: box(document.querySelector('.tsteer')), передачи: box(document.getElementById('tgear')),
        заново: box(document.getElementById('trestart')), вид: box(document.getElementById('tview')), подсказка: box(document.getElementById('coach')) };
      if (opt.mirrors) for (const [k, m] of Object.entries(mirrorRects())) others['зеркало ' + k] = { l: m.x, t: m.y, r: m.x + m.w, b: m.y + m.h };
      return { btn, others, vw: innerWidth, vh: innerHeight };
    });
    if (!r.btn) { bad.push(`${w}x${h}: кнопки паузы не видно`); await p.close(); continue; }
    const bw = r.btn.r - r.btn.l, bh = r.btn.b - r.btn.t;
    if (bw < 36 || bh < 36) bad.push(`${w}x${h}: кнопка ${Math.round(bw)}×${Math.round(bh)} px`);
    if (r.btn.l < 0 || r.btn.t < 0 || r.btn.r > r.vw || r.btn.b > r.vh) bad.push(`${w}x${h}: кнопка за краем экрана`);
    for (const [k, o] of Object.entries(r.others)) {
      if (!o) continue;
      const ix = Math.min(o.r, r.btn.r) - Math.max(o.l, r.btn.l), iy = Math.min(o.b, r.btn.b) - Math.max(o.t, r.btn.t);
      if (ix > 0 && iy > 0 && ix * iy > 4) bad.push(`${w}x${h}: кнопка паузы на «${k}» ${Math.round(ix * iy)} px²`);
    }
    const c = await p.evaluate(() => { document.getElementById('pauseBtn').click(); return { scr: menu.scr, paused }; });
    if (c.scr !== 'pause' || !c.paused) bad.push(`${w}x${h}: тап → ${JSON.stringify(c)}`);
    await p.close();
  }
  check('телефон: кнопка паузы видна, ≥36 px, ни на что не ложится, тап открывает паузу (@app-menu-pause-touch)', bad.length === 0, bad.join(' | '));
});

/* ---------- профиль: ровная сетка, кнопки входа в строку, чип не растёт ---------- */
/* вход включён списком провайдеров, как после веб-деплоя; API аккаунта замокан — тест не ходит на прод.
   Длинное имя — худший случай для чипа и шапки профиля */
const LONG = 'Константин Константинопольский';
async function openAuth(vp, touch, logged) {
  const p = await browser.newPage({ viewport: vp, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch });
  p.on('pageerror', e => { if (!/ServiceWorker/.test(e.message)) errors.push(vp.width + 'x' + vp.height + ': ' + e.message); });
  const account = { id: 'acc123456789', name: LONG, avatar: null, providers: ['yandex'] };
  await p.route('https://pozerkalam.space/**', r => {
    const u = r.request().url(), tok = { access: 'h.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.s', refresh: 'R1' };
    if (u.endsWith('/auth/refresh')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ account, entitlements: [], ...tok }) });
    if (u.endsWith('/me')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ account, entitlements: [] }) });
    return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await p.addInitScript(([t, lg, acc]) => {
    window.AUTH_PROVIDERS = ['vk', 'yandex'];
    if (sessionStorage.getItem('__s')) return; sessionStorage.setItem('__s', '1');
    localStorage.clear();
    for (const k of ['trainer_seen', 'trainer_hint', 'trainer_drive']) localStorage.setItem(k, '1');
    localStorage.setItem('trainer_runs', '9'); localStorage.setItem('trainer_touch', t ? '1' : '0');
    if (lg) localStorage.setItem('pz_auth', JSON.stringify({ refresh: 'R0', acct: { id: acc.id, name: acc.name, provider: 'yandex', ent: [] } }));
  }, [touch, logged, account]);
  await p.goto(url); await p.waitForTimeout(600);
  if (FAULT) await p.evaluate(`(${FAULTS[FAULT].toString()})()`);
  return p;
}
await guard('app-menu-profile-layout', async () => {
  const bad = [];
  const screens = phones.map(([w, h]) => [w, h, true]).concat([[1280, 720, false], [1440, 900, false]]);
  for (const [w, h, touch] of screens) for (const logged of [false, true]) {
    const p = await openAuth({ width: w, height: h }, touch, logged);
    const r = await p.evaluate((lg) => {
      const out = [], R = (e) => e.getBoundingClientRect();
      /* главное меню меряется первым: уход из профиля гасит строку о политике, и замер после него ничего бы не
         проверял. Чип: длинное имя обрезано, чип не залезает на название игры */
      menuGo('main');
      if (lg) {
        const chip = R(document.querySelector('#overlay .mm-chip')), brand = R(document.querySelector('#overlay .mm-brand')), nm = document.querySelector('#overlay .mm-chip .nm');
        if (chip.width > 280) out.push('чип ' + Math.round(chip.width) + ' px');
        if (chip.left < brand.right + 8) out.push('чип на названии игры');
        if (!(nm.scrollWidth > nm.clientWidth)) out.push('длинное имя не обрезано');
        /* строка о новой политике не выталкивает кнопки главного меню за край; её нет в разметке — замерять нечего */
        if (!document.querySelector('#overlay .policynote')) out.push('нет строки о политике');
        for (const b of document.querySelectorAll('#overlay button')) { const q = R(b);
          if (q.width && (q.bottom > innerHeight + 0.5 || q.right > innerWidth + 0.5)) out.push('«' + b.textContent.trim().slice(0, 16) + '» за краем'); }
      }
      menuGo('profile', null, 'main');
      /* плитки статистики: каждый ряд от левого края сетки до правого — без сироты и дырки рядом */
      const g = document.querySelector('#overlay .ptiles'), tiles = [...g.children].map(R), gr = R(g), rows = {};
      for (const t of tiles) (rows[Math.round(t.top)] = rows[Math.round(t.top)] || []).push(t);
      for (const k in rows) { const row = rows[k], l = Math.min(...row.map(t => t.left)), rr = Math.max(...row.map(t => t.right));
        if (l - gr.left > 1 || gr.right - rr > 1) out.push('ряд плиток ' + Math.round(l - gr.left) + '…' + Math.round(gr.right - rr) + ' px от краёв'); }
      /* кнопки входа: подпись в одну строку */
      for (const b of document.querySelectorAll('#overlay .acctbtns button')) {
        const tn = [...b.querySelectorAll('*')].concat([b]).flatMap(e => [...e.childNodes]).find(n => n.nodeType === 3 && n.textContent.trim().length > 3);
        if (!tn) continue;
        const rg = document.createRange(); rg.selectNodeContents(tn);
        const lines = new Set([...rg.getClientRects()].map(q => Math.round(q.top))).size;
        if (lines > 1) out.push('«' + b.textContent.trim() + '» в ' + lines + ' строки');
      }
      /* шапка профиля: кружок не сплющен длинным именем */
      const av = R(document.querySelector('#overlay .pwho .av'));
      if (Math.abs(av.width - av.height) > 1) out.push('кружок профиля ' + Math.round(av.width) + '×' + Math.round(av.height));
      return out;
    }, logged);
    for (const x of r) bad.push(`${w}x${h}${logged ? ' вход' : ' гость'}: ${x}`);
    await p.close();
  }
  check('профиль ровный: плитки статистики без сироты, кнопки входа в одну строку, кружок не сплющен, длинное имя в чипе обрезано, строка о политике не выталкивает кнопки — 5 телефонов и 2 экрана ПК (@app-menu-profile-layout)',
    bad.length === 0, bad.slice(0, 8).join(' | ') + (bad.length > 8 ? ` … ещё ${bad.length - 8}` : ''));
});

/* ---------- вёрстка: всё помещается ---------- */
await guard('app-menu-fit', async () => {
  const bad = [];
  const screens = phones.map(([w, h]) => [w, h, true]).concat([[1280, 720, false], [1440, 900, false]]);
  for (const [w, h, touch] of screens) {
    const p = await open({ width: w, height: h }, { touch, dpr: touch ? 2 : 1 });
    const r = await p.evaluate(() => {
      const out = [], vw = innerWidth, vh = innerHeight;
      const vis = (b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden' ? r : null; };
      const name = (b) => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 18);
      /* все кнопки экрана — в окне, не мельче 30 px по высоте и не друг на друге */
      const whole = (scr) => {
        const bs = [...document.querySelectorAll('#overlay button')].map(b => [b, vis(b)]).filter(x => x[1]);
        for (const [b, q] of bs) {
          if (q.left < -0.5 || q.top < -0.5 || q.right > vw + 0.5 || q.bottom > vh + 0.5) out.push(scr + ': «' + name(b) + '» за краем');
          if (q.height < 30) out.push(scr + ': «' + name(b) + '» ' + Math.round(q.height) + ' px');
        }
        for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i][1], c = bs[j][1];
          const ix = Math.min(a.right, c.right) - Math.max(a.left, c.left), iy = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
          if (ix > 0 && iy > 0 && ix * iy > 4) out.push(scr + ': «' + name(bs[i][0]) + '» на «' + name(bs[j][0]) + '»');
        }
      };
      whole('главное');
      /* панель раздела листается по высоте, но по ширине ничего не обрезано; вкладки листаются вбок сами */
      for (const sec of ['levels', 'exam', 'profile', 'help']) {
        menuGo(sec, null, 'main');
        const card = ovCard.getBoundingClientRect();
        for (const b of ovCard.querySelectorAll('button')) {
          if (b.closest('.mtabs')) continue;
          const q = vis(b); if (!q) continue;
          if (q.left < card.left - 0.5 || q.right > card.right + 0.5) out.push(sec + ': «' + name(b) + '» шире панели');
        }
        menuGo('main');
      }
      for (const tab of SET_TABS.map(t => t[0])) {
        menuGo('settings', tab, 'main');
        const card = ovCard.getBoundingClientRect();
        for (const b of ovCard.querySelectorAll('.mbody button')) {
          const q = vis(b); if (!q) continue;
          if (q.left < card.left - 0.5 || q.right > card.right + 0.5) out.push('настройки/' + tab + ': «' + name(b) + '» шире панели');
        }
      }
      menuGo('main'); doAct('play'); document.getElementById('thelp').classList.remove('on'); menuGo('pause');
      whole('пауза');
      return out;
    });
    for (const x of r) bad.push(`${w}x${h} ${x}`);
    await p.close();
  }
  check('кнопки главного меню и паузы в окне и не друг на друге, разделы не шире панели — 5 телефонов и 2 экрана ПК (@app-menu-fit)',
    bad.length === 0, bad.slice(0, 8).join(' | ') + (bad.length > 8 ? ` … ещё ${bad.length - 8}` : ''));
});

/* ---------- вкладки достижимы ---------- */
/* на ПК мышью ряд не листается — вкладки обязаны стоять в панели целиком; на таче ряд листается, но открытая
   вкладка обязана быть в поле зрения ряда (на «Свои ★» ряд показывал начало, и открытой вкладки не было) */
await guard('app-menu-tabs-reach', async () => {
  const bad = [];
  const screens = phones.map(([w, h]) => [w, h, true]).concat([[1280, 720, false], [1440, 900, false]]);
  for (const [w, h, touch] of screens) {
    const p = await open({ width: w, height: h }, { touch, dpr: touch ? 2 : 1 });
    const r = await p.evaluate((touch) => {
      const out = [];
      const secs = [['levels', LEVEL_TABS.map(t => t[0])], ['settings', SET_TABS.map(t => t[0])], ['help', HELP_TABS.map(t => t[0])]];
      for (const [sec, tabs] of secs) for (const tab of tabs) {
        menuGo(sec, tab, 'main');
        const row = ovCard.querySelector('.mtabs'), rr = row.getBoundingClientRect(), card = ovCard.getBoundingClientRect();
        const box = touch ? rr : card;
        const list = touch ? [row.querySelector('.on')] : [...row.querySelectorAll('button')];
        for (const b of list) {
          const q = b.getBoundingClientRect();
          if (q.left < box.left - 0.5 || q.right > box.right + 0.5) out.push(sec + '/' + tab + ': «' + b.textContent.trim() + '» за краем ' + (touch ? 'ряда' : 'панели'));
        }
      }
      menuGo('main');
      return out;
    }, touch);
    for (const x of r) bad.push(`${w}x${h} ${x}`);
    await p.close();
  }
  check('вкладки разделов достижимы: на ПК все в панели, на таче открытая — в поле зрения ряда — 5 телефонов и 2 экрана ПК (@app-menu-tabs-reach)',
    bad.length === 0, bad.slice(0, 6).join(' | ') + (bad.length > 6 ? ` … ещё ${bad.length - 6}` : ''));
});

/* ---------- с итогов — в главное меню ---------- */
/* итоги, провал и протоколы держат game.done: Esc их не закрывает, «Выбрать уровень» ведёт только в список.
   Выход в главное меню — стрелка у заголовка; после него «Играть» обязан начать уровень заново, а не вернуть
   на замороженный итог */
const RESULT_SCREENS = [
  ['итог урока', `openLevel(6,'pick'); game.t = 23.4; win()`],
  ['итог дрилла', `openLevel(13,'pick'); game.t = 11; win()`],
  ['итог городского урока', `openLevel(22,'pick'); game.t = 48; win()`],
  ['провал урока', `openLevel(22,'pick'); failAttempt('redlight', PENALTIES.redlight.txt)`],
  ['экзамен не сдан', `setExamMode('real'); openLevel(examLevelIdx(),'pick'); doAct('brief'); exam.score = 11; examFail(PENALTIES.yield.txt)`],
  ['экзамен сдан', `setExamMode('real'); openLevel(examLevelIdx(),'pick'); doAct('brief'); exam.score = 3; game.t = 214; examPass()`],
  ['итог практики', `openLevel(22,'pick','practice'); doAct('brief'); exam.score = 3; practiceEnd(true)`],
];
await guard('app-menu-result-exit', async () => {
  const bad = [];
  for (const [w, h, touch] of [[1280, 720, false], [844, 390, true], [568, 320, true]]) {
    const p = await open({ width: w, height: h }, { touch, dpr: touch ? 2 : 1 });
    for (const [name, setup] of RESULT_SCREENS) {
      await p.evaluate(setup);
      await p.waitForTimeout(150);
      const b = await p.evaluate(() => {
        const el = ovCard.querySelector('[data-act="mainmenu"]');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height,
          inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, done: game.done };
      });
      if (!b) { bad.push(`${w}x${h} ${name}: нет кнопки в главное меню`); continue; }
      if (!b.done) bad.push(`${w}x${h} ${name}: экран собран не из итога (game.done=false)`);
      if (!b.inView) bad.push(`${w}x${h} ${name}: кнопка за краем экрана`);
      if (Math.min(b.w, b.h) < 36) bad.push(`${w}x${h} ${name}: кнопка ${b.w.toFixed(0)}×${b.h.toFixed(0)} px — мельче 36`);
      if (b.inView) {
        await p.mouse.click(b.x, b.y);
        const after = await p.evaluate(() => {
          const inMain = menu.root === 'main' && menu.scr === 'main' && document.body.classList.contains('menu');
          doAct('play');
          return { inMain, done: game.done };
        });
        if (!after.inMain) bad.push(`${w}x${h} ${name}: нажатие не привело в главное меню`);
        if (after.done) bad.push(`${w}x${h} ${name}: «Играть» после выхода вернуло на замороженный итог`);
      }
      await p.evaluate(() => { setExamMode('train'); hideOv(); });
    }
    await p.close();
  }
  check('с итогов, провала и протоколов экзамена и практики стрелка ведёт в главное меню, «Играть» начинает заново — ПК и 2 телефона (@app-menu-result-exit)',
    bad.length === 0, bad.slice(0, 6).join(' | ') + (bad.length > 6 ? ` … ещё ${bad.length - 6}` : ''));
});

/* ---------- ряды кнопок до края ---------- */
/* владелец 15.10.2026: «кнопки не всё место занимают, остаётся много свободного пространства». Ряд из одних
   кнопок — ходы карточки, сетка уровней, пауза, вкладки, кнопки раздела — доходит до края своего блока: прижатые
   влево ходы оставляли справа до 400 px, сирота в сетке — дыру в полпанели. Ряды с заголовком, подписью или
   ссылкой — вёрстка с умыслом, их не меряем */
const FILL_SCREENS = RESULT_SCREENS.concat([
  ['бриф экзамена', `openLevel(examLevelIdx(),'pick')`],
  ['бриф практики', `openLevel(22,'pick','practice')`],
  ['прервать экзамен?', `openLevel(examLevelIdx(),'pick'); doAct('brief'); showOv(examAbortHTML())`],
  ['задание уровня', `openLevel(0,'pick'); showTask()`],
  ['отзыв', `openFeedback('start')`],
  ['пауза урока', `openLevel(1,'pick'); menuGo('pause')`],
  ['пауза экзамена', `openLevel(examLevelIdx(),'pick'); doAct('brief'); menuGo('pause')`],
  ['раздел «Экзамен»', `menuGo('exam',null,'main')`],
  ['уровни: двор', `menuGo('levels','yard','main')`],
  ['уровни: площадка', `menuGo('levels','pad','main')`],
  ['уровни: город', `menuGo('levels','city','main')`],
  ['уровни: свои', `menuGo('levels','own','main')`],
  ['настройки: зеркала', `menuGo('settings','mirrors','main')`],
  ['помощь', `menuGo('help','ctrl','main')`],
]);
await guard('app-menu-rows-fill', async () => {
  const bad = [];
  for (const [w, h, touch] of [[1280, 720, false], [1440, 900, false], [844, 390, true], [568, 320, true]]) {
    const p = await open({ width: w, height: h }, { touch, dpr: touch ? 2 : 1 });
    for (const [name, setup] of FILL_SCREENS) {
      await p.evaluate(setup);
      await p.waitForTimeout(80);
      const r = await p.evaluate(() => {
        const out = [], BTN = 'button:not(.linkbtn):not(.minibtn)';
        const vis = (el) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden') return null;
          const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };
        const parents = new Set([...ovCard.querySelectorAll(BTN)].filter(vis).map(b => b.parentElement));
        for (const P of parents) {
          const ps = getComputedStyle(P), pr = P.getBoundingClientRect();
          if (/inline/.test(ps.display)) continue;
          const L = pr.left + parseFloat(ps.borderLeftWidth) + parseFloat(ps.paddingLeft), R = pr.right - parseFloat(ps.borderRightWidth) - parseFloat(ps.paddingRight);
          const kids = [...P.children].map(el => ({ el, r: vis(el) })).filter(k => k.r && !/absolute|fixed/.test(getComputedStyle(k.el).position));
          const rows = [];
          for (const k of kids.sort((a, b) => a.r.top - b.r.top)) {
            const row = rows.find(rw => k.r.top < rw.bot - 4 && k.r.bottom > rw.top + 4);
            if (row) { row.k.push(k); row.bot = Math.max(row.bot, k.r.bottom); } else rows.push({ top: k.r.top, bot: k.r.bottom, k: [k] });
          }
          for (const rw of rows) {
            if (!rw.k.every(k => k.el.matches(BTN) || k.el.querySelector(BTN))) continue;
            const lo = Math.min(...rw.k.map(k => k.r.left)), hi = Math.max(...rw.k.map(k => k.r.right));
            const free = (lo - L) + (R - hi);
            if (free > 24) out.push((P.className || P.id || P.tagName).toString().split(' ')[0] + ' «' + rw.k[0].el.textContent.trim().slice(0, 16) + '…» пусто ' + Math.round(free) + ' px');
          }
        }
        return out;
      });
      for (const x of r) bad.push(`${w}x${h} ${name}: ${x}`);
      await p.evaluate(() => { setExamMode('train'); hideOv(); });
    }
    await p.close();
  }
  check('ряды кнопок доходят до края блока: ходы итогов, брифов и паузы, сетки уровней, вкладки, кнопки разделов — 2 экрана ПК и 2 телефона (@app-menu-rows-fill)',
    bad.length === 0, bad.slice(0, 8).join(' | ') + (bad.length > 8 ? ` … ещё ${bad.length - 8}` : ''));
});

/* ---------- настройки переживают перезагрузку ---------- */
await guard('app-menu-settings-persist', async () => {
  const p = await open({ width: 1280, height: 720 });
  const want = await p.evaluate(() => {
    const out = {};
    for (const s of SETTINGS) {
      if (s.id === 'full' || (s.show && !s.show())) continue;
      menuGo('settings', s.tab, 'main');
      const v = s.get();
      let ix;
      if (s.kind === 'switch') ix = v ? 0 : 1;
      else { const i = s.vals.findIndex(x => x[0] === v); ix = (i + 1) % s.vals.length; }
      const b = ovCard.querySelector('[data-act="set:' + s.id + ':' + ix + '"]');
      if (!b) { out[s.id] = { missing: true }; continue; }
      b.click();
      const exp = s.kind === 'switch' ? ix === 1 : s.vals[ix][0];
      out[s.id] = { exp, now: SETTINGS.find(x => x.id === s.id).get() };
    }
    return out;
  });
  await p.reload(); await p.waitForTimeout(500);
  const got = await p.evaluate(() => Object.fromEntries(SETTINGS.map(s => [s.id, s.get()])));
  const bad = [];
  for (const [id, w] of Object.entries(want)) {
    if (w.missing) { bad.push(id + ': нет кнопки в разделе'); continue; }
    if (w.now !== w.exp) bad.push(id + ': сразу ' + JSON.stringify(w.now) + ' вместо ' + JSON.stringify(w.exp));
    if (got[id] !== w.exp) bad.push(id + ': после перезагрузки ' + JSON.stringify(got[id]) + ' вместо ' + JSON.stringify(w.exp));
  }
  check('каждая настройка действует сразу и переживает перезагрузку (@app-menu-settings-persist)', bad.length === 0, bad.join(' | '));
  await p.close();
});

/* ---------- «Играть» ---------- */
await guard('app-menu-play-target', async () => {
  const p = await open({ width: 1280, height: 720 });
  const r = await p.evaluate(() => {
    const prog = (names) => localStorage.setItem('trainer_progress', JSON.stringify(Object.fromEntries(names.map(n => [n, { n: 1, clean: 1, best: 10 }]))));
    const out = {};
    const P = noviceIdx();
    localStorage.removeItem('trainer_last'); localStorage.removeItem('trainer_progress'); out.fresh = playTarget().i;
    out.tab = (menuGo('levels'), document.querySelector('#overlay .pathlist:not([hidden])') ? 'start' : 'другая');
    localStorage.setItem('trainer_last', LEVELS[4].name); out.unpassed = playTarget().i;
    prog([LEVELS[4].name]); out.passed = playTarget().i;
    prog([LEVELS[4].name, LEVELS[5].name, LEVELS[7].name]); out.skip = playTarget().i;
    localStorage.setItem('trainer_last', 'нет такого уровня'); out.gone = playTarget().i;
    /* путь новичка: пройден первый шаг — «Играть» и «Следующий» ведут на второй; путь пройден — дальше по номерам */
    localStorage.setItem('trainer_last', LEVELS[P[0]].name); prog([LEVELS[P[0]].name]);
    out.path2 = playTarget().i; out.next2 = nextLevel(P[0]);
    prog(P.map((i) => LEVELS[i].name)); out.after = nextLevel(P[P.length - 1]);
    out.tabDone = (menuGo('levels'), document.querySelector('#overlay .pathlist:not([hidden])') ? 'start' : 'другая');
    localStorage.setItem('trainer_last', LEVELS[4].name); prog([LEVELS[4].name]);
    menuGo('main'); out.label = document.querySelector('#overlay .mm-play span').textContent;
    doAct('play'); out.opened = game.li; out.saved = localStorage.getItem('trainer_last');
    out.savedName = LEVELS[5].name; out.P = P;
    out.firstFree = LEVELS.findIndex((l, i) => !P.includes(i) && !l.custom);
    return out;
  });
  const P = r.P || [];
  const ok = P.length === 5 && r.fresh === P[0] && r.tab === 'start' && r.unpassed === 4 && r.passed === 5 && r.skip === 6 && r.gone === P[0]
    && r.path2 === P[1] && r.next2 === P[1] && r.after === r.firstFree && r.tabDone === 'другая'
    && r.label === '9 · Выезд из плотного ряда' && r.opened === 5 && r.saved === r.savedName;
  check('«Играть»: новичок — путь новичка (первый шаг, вкладка «С чего начать», «Следующий» по пути), непройденный — снова он, после пройденного — первый непройденный (@app-menu-play-target)', ok, JSON.stringify(r));
  await p.close();
});

await guard('app-menu-level-numbers', async () => {
  const p = await open({ width: 1280, height: 720 });
  const errors = await p.evaluate(() => {
    const titles = ['Заезд в карман под 45°', 'Выезд из тупика задним ходом',
      'Задним ходом в перпендикулярный карман', 'Косой гараж во дворе', 'Параллельная парковка справа',
      'Разворот в три приёма', 'Змейка в узком проезде', 'Заезд в гараж со двора',
      'Выезд из плотного ряда', 'Параллельная парковка слева', 'Карман вплотную между двумя'];
    const errors = [];
    function expect(selector, n, suffix = '') {
      const shown = document.querySelector(selector)?.textContent;
      if (shown !== n + ' · ' + titles[n-1] + suffix) errors.push([selector, n, shown]);
    }
    expect('.mm-play span', 1);
    menuGo('levels', 'yard');
    const cards = [...document.querySelectorAll('.lvgrid[data-tab="yard"] .lvcard')];
    if (!cards[0].classList.contains('on')) errors.push(['выделена не первая карточка']);
    titles.forEach((title, i) => {
      const card = cards[i];
      if (parseInt(card.querySelector('.n').textContent) !== i+1 || card.querySelector('.t').textContent !== title)
        errors.push(['карточка', i+1, card.innerText]);
    });
    for (let n = 1; n <= 9; n++) {
      menuGo('main');
      menuGo('levels', 'yard');
      window.dispatchEvent(new KeyboardEvent('keydown', {code: 'Digit' + n}));
      if (menu.scr) errors.push(['не открылся уровень с клавиши', n]);
      expect('#lvlName', n);
      if (!$('lvlIdx').textContent.startsWith('уровень ' + n + ' /')) errors.push(['счётчик', n]);
    }
    menuGo('main');
    localStorage.removeItem('trainer_last');
    doAct('play');
    menuGo('pause');
    expect('#overlay h1', 1);
    doAct('task');
    expect('#overlay h1', 1);
    doAct('resume');
    for (let n = 1; n <= 10; n++) {
      expect('#lvlName', n);
      if (fbCtx().level !== $('lvlName').textContent) errors.push(['номер в отзыве', n]);
      if (n === 10) {
        doAct('task');
        const task = document.querySelector('#overlay').textContent;
        if (/уровню 1\b/i.test(task)) errors.push(['устаревшая ссылка на первый карман']);
        doAct('resume');
      }
      win();
      expect('#overlay h1', n, ' — зачёт');
      expect('.nextname', n+1);
      if (n < 10) doAct('next');
    }
    return errors;
  });
  check('На экране и на клавиатуре парковки идут с 1 по 10 (@app-menu-level-numbers)', !errors.length, JSON.stringify(errors));
});

await guard('app-menu-level-resume', async () => {
  const p = await open({ width: 844, height: 390, touch: true });
  await p.evaluate(() => {
    localStorage.setItem('trainer_progress', JSON.stringify({'7 · Заезд в карман под 45°': {n: 2, clean: 1, best: 23}}));
    localStorage.setItem('trainer_last', '9 · Косой гараж во дворе');
  });
  await p.reload();
  const r = await p.evaluate(() => {
    const play = document.querySelector('.mm-play span').textContent;
    menuGo('levels', 'yard');
    const card = document.querySelector('.lvgrid[data-tab="yard"] .lvcard');
    const passed = card.classList.contains('pass') && card.querySelector('.d').textContent.includes('23');
    const selected = document.querySelector('.lvgrid[data-tab="yard"] .lvcard.on .n')?.textContent;
    doAct('play');
    const opened = $('lvlName').textContent;
    win();
    const next = document.querySelector('.nextname').textContent;
    const saved = JSON.parse(localStorage.getItem('trainer_progress'));
    return {play, passed, selected, opened, next, wins: saved['9 · Косой гараж во дворе']?.n};
  });
  check('После обновления сохранены рекорд и последний заезд (@app-menu-level-resume)',
    r.play === '4 · Косой гараж во дворе' && r.opened === r.play && r.selected === '4' && r.passed && r.wins === 1 &&
    r.next === '5 · Параллельная парковка справа', JSON.stringify(r));
});

await guard('app-menu-level-fit', async () => {
  const p = await open({ width: 568, height: 320 }, { touch: true });
  const errors = await p.evaluate(() => {
    const errors = [];
    for (const l of LEVELS.slice(0, 10)) {
      localStorage.setItem('trainer_last', l.name);
      menuGo('main');
      const label = document.querySelector('.mm-play span');
      const link = document.querySelector('.mm-foot button');
      if (label.scrollWidth > label.clientWidth + 1 || label.scrollHeight > label.clientHeight + 1 ||
          link.getBoundingClientRect().bottom > innerHeight + 1) errors.push(label.textContent);
    }
    return errors;
  });
  check('Название на кнопке «Играть» помещается на 568×320 (@app-menu-level-fit)', !errors.length, JSON.stringify(errors));
});

/* ---------- машина на подиуме ---------- */
await guard('app-menu-showroom', async () => {
  const p = await open({ width: 1280, height: 720 });
  const warns = [];
  p.on('console', m => { if (m.type() === 'warning' && /\[menu\]/.test(m.text())) warns.push(m.text()); });
  const Y0 = -0.66;
  const probe = (fix) => p.evaluate((y) => {
    if (y !== null) { showroom.yaw = y; showroom.vel = 0; showroom.holdT = 99; }
    render(0.016);
    showroomVP(); const s = toScreen(toCam({ x: 0, y: 0.75, z: 0 })); setVP(0, 0, W, H);
    const k = canvas.width / W, g = canvas.getContext('2d');
    const x0 = Math.round((s.x - 70) * k), y0 = Math.round((s.y - 40) * k), w = Math.round(140 * k), h = Math.round(80 * k);
    const d = g.getImageData(x0, y0, w, h).data;
    let bright = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; if (l > 120) bright++; sum += l; }
    return { bright: bright / (d.length / 4), sum, sx: s.x, sy: s.y, yaw: showroom.yaw };
  }, fix);
  const bad = [];
  const a = await probe(Y0);
  if (a.bright < 0.08) bad.push('в центре подиума нет машины: светлых пикселей ' + (a.bright * 100).toFixed(1) + '%');
  /* тяга по свободному месту справа от колонки меню */
  await p.mouse.move(a.sx + 40, a.sy + 150); await p.mouse.down(); await p.mouse.move(a.sx + 200, a.sy + 150, { steps: 10 }); await p.mouse.up();
  await p.evaluate(() => { showroom.vel = 0; showroom.holdT = 99; });
  const b = await probe(null);
  if (Math.abs(b.yaw - a.yaw) < 0.3 || Math.abs(b.sum - a.sum) / a.sum < 0.03)
    bad.push('тяга не повернула машину: курс ' + a.yaw.toFixed(2) + ' → ' + b.yaw.toFixed(2));
  const fb = await p.evaluate(() => { carModel._st = carModel.state; carModel.state = 'fail'; showroom.warned = false;
    render(0.016); render(0.016); return true; });
  const c = await probe(Y0);
  await p.evaluate(() => { carModel.state = carModel._st; });
  if (!fb || c.bright < 0.05) bad.push('без модели кузова машины не видно');
  if (warns.length !== 1) bad.push('предупреждений без модели: ' + warns.length);
  /* бюджет кадра — телефон с замедлением CPU в 4 раза */
  const ph = await open({ width: 844, height: 390 }, { touch: true, dpr: 2 });
  const cdp = await ph.context().newCDPSession(ph);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const ms = await ph.evaluate(async () => {
    const t = [];
    for (let i = 0; i < 40; i++) { await new Promise(r => requestAnimationFrame(r)); const t0 = performance.now(); render(0.016); t.push(performance.now() - t0); }
    t.sort((x, y) => x - y); return t[20];
  });
  if (ms > 3) bad.push('кадр витрины ' + ms.toFixed(2) + ' мс при CPU×4');
  await ph.close();
  check('машина на подиуме видна, крутится тягой, без модели — прежний кузов и одно предупреждение, кадр < 3 мс (@app-menu-showroom)',
    bad.length === 0, bad.join(' | ') || `кадр ${ms.toFixed(2)} мс`);
  console.log('         витрина: кадр ' + ms.toFixed(2) + ' мс при CPU×4, светлых пикселей ' + (a.bright * 100).toFixed(0) + '%');
  await p.close();
});

/* ---------- за меню нет игры ---------- */
await guard('app-menu-no-hud', async () => {
  const bad = [];
  for (const touch of [false, true]) {
    const p = await open(touch ? { width: 844, height: 390 } : { width: 1280, height: 720 }, { touch, dpr: touch ? 2 : 1 });
    const r = await p.evaluate(async () => {
      const shown = ['bar', 'coach', 'topleft', 'topright', 'touchui', 'hint'].filter(id => {
        const e = document.getElementById(id); return e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; });
      const t0 = game.t; await new Promise(r => setTimeout(r, 300));
      return { shown, ran: game.t !== t0, paused };
    });
    if (r.shown.length) bad.push((touch ? 'телефон' : 'ПК') + ': видно ' + r.shown.join(', '));
    if (r.ran || !r.paused) bad.push((touch ? 'телефон' : 'ПК') + ': время уровня идёт');
    await p.close();
  }
  check('за главным меню HUD, подсказка и тач-кнопки скрыты, время уровня стоит (@app-menu-no-hud)', bad.length === 0, bad.join(' | '));
});

await guard('app-menu-player-vehicle', async () => {
  const bad = [];
  for (const vp of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
    const p = await open(vp, { touch: vp.width === 844 });
    await p.waitForFunction(() => carModel.state === 'ready');
    const geometry = await p.evaluate(() => JSON.stringify({ car: CAR, hull: CAR_HULL }));
    await p.evaluate(() => menuGo('settings', 'vehicle', 'main'));
    await p.locator('[data-act="set:vehicle:1"]').click();
    const selected = await p.evaluate(() => {
      menuGo('main');
      const calls = [], original = emitCarMesh;
      emitCarMesh = (...args) => { if (args[5]?.own) calls.push(args[6]?.body); return original(...args); };
      try { drawShowroom(0); } finally { emitCarMesh = original; }
      loadLevel(0);
      return { saved: localStorage.getItem('trainer_player_body'), body: playerBody, shown: calls.includes('muscle') };
    });
    if (selected.saved !== 'muscle' || selected.body !== 'muscle' || !selected.shown)
      bad.push(JSON.stringify({ viewport: vp, selected }));
    await p.reload();
    await p.waitForFunction(() => carModel.state === 'ready');
    const restored = await p.evaluate(() => { loadLevel(0); return playerBody; });
    if (restored !== 'muscle') bad.push(vp.width + ': выбор потерян после перезагрузки');
    await p.evaluate(() => menuGo('settings', 'vehicle', 'pause'));
    await p.locator('[data-act="set:vehicle:0"]').click();
    const changed = await p.evaluate(() => {
      const during = playerBody;
      restart();
      return { during, after: playerBody, geometry: JSON.stringify({ car: CAR, hull: CAR_HULL }) };
    });
    if (changed.during !== 'muscle' || changed.after !== 'sedan' || changed.geometry !== geometry)
      bad.push(JSON.stringify({ viewport: vp, changed }));
    await p.evaluate(() => menuGo('settings', 'vehicle', 'main'));
    await p.locator('[data-act="set:vehicle:1"]').click();
    const fallback = await p.evaluate(() => {
      carModel.state = 'error';
      restart();
      menuGo('settings', 'vehicle', 'main');
      return { body: playerBody, saved: localStorage.getItem('trainer_player_body'),
        shown: ovCard.textContent.includes('Сейчас доступен седан.'),
        choice: !!ovCard.querySelector('[data-act="set:vehicle:1"]') };
    });
    if (fallback.body !== 'sedan' || fallback.saved !== 'muscle' || !fallback.shown || fallback.choice)
      bad.push(JSON.stringify({ viewport: vp, fallback }));
    await p.close();
  }
  check('кузов сохраняется, виден в меню, меняется в следующем заезде и переживает отказ модели (@app-menu-player-vehicle)',
    bad.length === 0, bad.join(' | '));
});

await guard('app-novice-returning',async()=>{
  const bad=[];
  for(const [width,height] of [[568,320],[667,375],[1280,720]]){
    const touch=width<1000;
    const p=await open({width,height},{touch});
    await p.evaluate(()=>openLevel(9,'pick'));
    await p.reload();
    await p.locator('#overlay [data-act="play"]').click();
    for(const n of [10,2,9,1]){
      if(n!==10) await p.evaluate(n=>openLevel(n-1,'pick'),n);
      const state=await p.evaluate(()=>{
        updateHUD();
        const el=$('coach').querySelector('[data-guide]'),r=el?.getBoundingClientRect(),cmd=$('coach').querySelector('.cm');
        return {n:game.li+1,mode:game.lesson.mode,gear:car.sel,cmd:cmd.innerText,ok:!!r && r.height>=34 &&
          el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) && cmd.scrollWidth<=cmd.clientWidth+1 &&
          [...$('hint').children].every(row=>row.scrollWidth<=row.clientWidth+1)};
      });
      if(state.n!==n || state.mode!=='manual' || state.gear!=='P' || !state.ok ||
          !state.cmd.includes(touch?(n===10?'R':'D'):'Enter')){bad.push({width,n,state});continue}
      const choice=p.locator('#coach [data-guide]');
      if(touch) await choice.tap(); else await choice.click();
      if(!await p.evaluate(()=>game.lesson.mode==='guided' && !car.vel && car.sel==='P')) bad.push({width,n,choice:false});
      await p.locator('#coach .drive-skip').click();
      if(!await p.evaluate(()=>!driveGuide && !$('coach').querySelector('[data-guide]'))) bad.push({width,n,skip:false});
    }
    await p.close();
  }
  check('помощь до движения после перезагрузки и ручного выбора (@app-novice-returning)',!bad.length,JSON.stringify(bad));
});

await guard('app-novice-restart-key',async()=>{
  const bad=[];
  for(const touch of [false,true]){
    const p=await open(touch?{width:568,height:320}:{width:1280,height:720},{touch});
    const state=await p.evaluate(()=>{
      openLevel(9,'pick'); doAct('pause'); doAct('guide'); selectGear('R');
      for(let i=0;i<1200&&!canRestore();i++) simTick(1/60);
      doAct('pause');
      const btn=act=>ovCard.querySelector('[data-act="'+act+'"]');
      const back=btn('restore'),reset=btn('restart');
      return {text:reset?.innerText,back:back?.innerText,
        distinct:!!back && getComputedStyle(back).backgroundColor!==getComputedStyle(reset).backgroundColor};
    });
    if(!state.distinct || state.back!=='С последнего шага' || state.text!==(touch?'Заново':'Заново (R)')) bad.push({touch,state});
    if(touch){
      await p.locator('#overlay [data-act="restart"]').tap();
      await p.locator('#tgear [data-gear="R"]').tap();
    }else await p.keyboard.press('r');
    if(!await p.evaluate(touch=>!paused && !canRestore() && !game.restores && car.sel===(touch?'R':'P'),touch)) bad.push({touch,action:false});
    await p.close();
  }
  check('отличимые возврат и повтор, R на ПК и телефоне (@app-novice-restart-key)',!bad.length,JSON.stringify(bad));
});

await guard('app-novice-fade',async()=>{
  const p=await open({width:568,height:320},{touch:true});
  const r=await p.evaluate(()=>{
    const next=()=>{game.done=true;setDriveGuide('');doAct('next')};
    const states=[];
    openLevel(6,'pick');
    states.push(!driveGuide);
    beginLesson('guided','first');
    for(let i=0;i<3;i++){next();states.push([game.li+1,game.lesson.mode])}
    updateHUD();
    states.push(!!document.querySelector('.drive-cue[data-gear=D]'));
    next();selectGear('D');holdInput('fwd');
    for(let k=0;k<60;k++)simTick(1/60);
    updateHUD();
    states.push([game.li+1,game.lesson.mode,driveGuide==='roll',car.vel>0 && car.vel<=CAR.creep,!document.querySelector('.shift-cue,.drive-cue')]);
    openLevel(8,'pick');states.push(!driveGuide && canGuide());
    return states;
  });
  const expected=[true,[10,'guided'],[2,'slow'],[9,'guided'],true,[1,'guided',true,true,true],true];
  check('инструктор в гараже и на параллельной парковке (@app-novice-fade)',JSON.stringify(r)===JSON.stringify(expected),JSON.stringify(r));
});

await guard('app-novice-complete',async()=>{
  const p=await open({width:568,height:320},{touch:true});
  const result=await p.evaluate(()=>{
    const finish=()=>{
      openLevel(0,'pick');
      game.t=30;
      win();
      return /Поздравляю! Все 5 заездов пройдены/.test(ovCard.innerText);
    };
    const early=finish();
    localStorage.removeItem(PROG_KEY);
    for(const i of [6,9,1,8]) progAdd(LEVELS[i].name,30,0);
    const complete=finish();
    doAct('next');
    return {early,complete,next:levelNumber(game.li)};
  });
  check('поздравление после всех пяти заездов (@app-novice-complete)',!result.early&&result.complete&&result.next===6,JSON.stringify(result));
});

await guard('app-novice-record',async()=>{
  const p=await open({width:667,height:375},{touch:true});
  const result=await p.evaluate(()=>{
    const name=LEVELS[6].name, prev={n:3,clean:2,best:31.4,bestHits:0};
    const run=old=>{
      localStorage.setItem(PROG_KEY,JSON.stringify(old?{[name]:prev}:{}));
      openLevel(6,'pick');
      game.restores=2;game.t=12;win();
      const helped=progOf(name), stats=profStats(), text=ovCard.innerText;
      const ok=progPassed(name) && nextLevel(6)===9 && stats.passed===1 &&
        /Пройдено с помощью/.test(text) && !/твой рекорд/.test(text) && !/NaN|undefined/.test(progLine(name)) &&
        (old?helped.n===4 && helped.clean===2 && helped.best===31.4 && helped.bestHits===0:
          helped.n===1 && !helped.clean && !Number.isFinite(helped.best) && !/лучшее/.test(text+progLine(name)));
      doAct('again');game.t=28;win();
      const after=progOf(name);
      return ok && after.n===(old?5:2) && after.clean===(old?3:1) && after.best===28 &&
        progAll()[name].n===(old?4:1) && progAll().__novice_returns_v1.l7===1;
    };
    const checks=[];
    openLevel(8,'pick');game.restores=2;win();
    checks.push(progOf(level.def.name)?.n===1 && profStats().passed===1 && nextLevel(8)===0);
    localStorage.removeItem(PROG_KEY);progAll();
    return [...checks,run(false),run(true)];
  });
  await p.reload();
  const after=await p.evaluate(()=>[progOf(LEVELS[6].name).n,playTarget().i]);
  check('подсчёт зачётов и рекордов после возврата (@app-novice-record)',result.every(Boolean)&&after[0]===5&&after[1]===9,JSON.stringify({result,after}));
});

check('в консоли нет ошибок', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter(r => !r.ok);
console.log(JSON.stringify({ total: results.length, failed: failed.length, fault: FAULT || null, names: failed.map(r => r.name) }));
await browser.close();
process.exit(failed.length ? 1 : 0);
