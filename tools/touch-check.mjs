#!/usr/bin/env node
/* Раскладка тач-полосы на телефонах и настройка «графика: максимум».
   Запуск (playwright-core ставится во временную папку, см. cockpit-shots.mjs):
     PW_DIR=/tmp/pw node tools/touch-check.mjs
     PW_DIR=/tmp/pw URL=https://pozerkalam.space/play/ node tools/touch-check.mjs   # проверить прод
   Вывод: строка на проверку (ok/ПРОВАЛ) и итоговый JSON; код 1, если хоть одна провалена. */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PW_DIR || '/tmp/pw';
const URL_OVERRIDE = process.env.URL || '';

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
const errors = [];
page.on('pageerror', e => { if (!/ServiceWorker/.test(e.message)) errors.push(e.message); });

const url = (URL_OVERRIDE || 'file://' + path.join(ROOT, 'index.html')) + '?nocache=' + Date.now();
await page.goto(url);
await page.evaluate(() => { for (const k of ['trainer_seen', 'trainer_hint', 'trainer_drive']) localStorage.setItem(k, '1');
  localStorage.setItem('trainer_runs', '9'); localStorage.setItem('trainer_touch', '0'); });
await page.goto(url + 'r');
await page.waitForTimeout(500);

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log((ok ? '  ok   ' : 'ПРОВАЛ ') + name + (detail ? ' — ' + detail : '')); };

/* «максимум» отключает регулятор: сниженный уровень качества игрок читает как пропавшие текстуры */
const gfx = await page.evaluate(() => { const before = opt.gfx; opt.gfx = 'max'; qBest = 0; qApply(0); frameGap = 40; qCoolT = 0;
  qTick(2); const held = qLevel; opt.gfx = 'auto'; qCoolT = 0; qTick(2); return { before, held, after: qLevel }; });
check('«графика: максимум» держит уровень качества', gfx.held === 0 && gfx.after > 0, JSON.stringify(gfx));

/* ни одна цель тач-полосы не должна лежать под другой. Стрелки поворотников были полностью
   накрыты кнопками ≡ и ⟲, потому что их смещения считали ряд по четырём буквам передач,
   а плиток в нём шесть */
const sizes = [[568, 320], [667, 375], [740, 360], [844, 390], [932, 430]];
const stopBad=[], mirrorBad=[], shortBad=[], finishBad=[];
for(const [width,height] of [...sizes,[1280,720],[1366,768],[1536,864]]){
  const phone=width<1000;
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:phone?2:1,isMobile:phone,hasTouch:phone});
  await p.goto(url);
  await p.locator('#overlay [data-act="play"]').click();
  await p.addStyleTag({content:'#coach{transition:none}'});
  const r=await p.evaluate(()=>{
    const stop=[],mirror=[],text=fillTextC;
    let pill;
    fillTextC=(t,x,y)=>{
      if(t===level.marks.stop.label) pill=labelBoxes.at(-1);
      text(t,x,y);
    };
    if(MOB){
      updateHUD();render(.016);
      if(pill) stop.push({early:pill});
      selectGear('D');
      for(let f=0;f<120;f++) simTick(1/60);
    }
    for(const scale of MIR_SCALES){
      opt.mirScale=scale;
      updateHUD();render(.016);pill=null;render(.016);
      const rects=mirrorRects(),coach=$('coach').getBoundingClientRect();
      const widgets=[...Object.values(rects),{x:coach.x,y:coach.y,w:coach.width,h:coach.height},
        MOB?{x:8,y:5,w:100,h:100}:{x:W-238,y:H-238,w:222,h:222}];
      if(!pill || widgets.some(r=>pill.x+pill.w/2>r.x && pill.x-pill.w/2<r.x+r.w &&
          pill.y+pill.h>r.y && pill.y<r.y+r.h)) stop.push({scale,pill});
      for(const [kind,r] of Object.entries(rects)){
        const b=mirrorBuf(r,kind);
        b.g.fillStyle='#fff';b.g.fillRect(0,0,b.w,b.h);b.fresh=true;
        renderMirror(r,kind,false,true);
        const d=ctx.getImageData(Math.round((r.x+4)*DPR),Math.round((r.y+4)*DPR),
          Math.floor(30*DPR),Math.floor(10*DPR)).data;
        const lum=[];
        for(let i=1;i<d.length;i+=4) lum.push(d[i]);
        if(!mirrorLabel(kind) || Math.max(...lum)<160 || lum.filter(v=>v<105).length<lum.length*.45)
          mirror.push({scale,kind});
      }
    }
    fillTextC=text;
    return {stop,mirror};
  });
  if(r.stop.length) stopBad.push({width,bad:r.stop});
  if(r.mirror.length) mirrorBad.push({width,bad:r.mirror});
  for(const slot of [8,0]){
    const finish=await p.evaluate(slot=>{
      openLevel(slot,'pick');
      selectGear('R');
      stepCar(1/120);
      game.moved=true;
      const g=level.goal,f=fuv(g.th),depth=slot===8?level.marks.depth:level.marks.kerb03, margin=(g.l-CAR.length)/2;
      const text=fillTextC,panel=panelBG,panels=[],bad=[];
      panelBG=(x,y,w,h)=>{
        panels.push({x,y,w,h});
        panel(x,y,w,h);
      };
      let pill;
      fillTextC=(t,x,y)=>{
        if(t===depth.label) pill=labelBoxes.at(-1);
        text(t,x,y);
      };
      for(const scale of [1,MIR_SCALES.at(-1)]) for(const offset of (slot===8?[margin,0,-margin]:[0,-margin,-.8])){
        opt.mirScale=scale;
        setBody(g.u+f.u*offset,g.v+f.v*offset,g.th);
        game.parked=slot===8?offset<=0:offset===0;
        car.vel=game.parked?0:-.7;
        lastClear=clearances();phaseTick(.5);updateHUD();render(1);layoutHint();
        pill=null;panels.length=0;render(1);
        const widgets=[...panels,...Object.values(mirrorRects())];
        for(const e of document.querySelectorAll('#coach,#bar .cell,#hint,#tgear,.tsteer,.tdrive,#tview')){
          const {x,y,width:w,height:h}=e.getBoundingClientRect();
          if(w && h) widgets.push({x,y,w,h});
        }
        const hidden=(x,y,w=1,h=1)=>x<0 || y<0 || x+w>W || y+h>H ||
          widgets.some(r=>x+w>r.x && x<r.x+r.w && y+h>r.y && y<r.y+r.h);
        const blocked=p=>{
          const q=viewProject({x:-p.u,y:0,z:p.v});
          return !q || hidden(q.x,q.y);
        };
        const c=bodyPos(),miss=[];
        if(!opt.mirrors) miss.push('зеркала');
        if(slot===8){
          if(!pill || hidden(pill.x-pill.w/2,pill.y,pill.w,pill.h)) miss.push('метка');
          else widgets.push({...pill,x:pill.x-pill.w/2});
        }else{
          if(!/цель/i.test(depth.label)) miss.push('цель');
          if(game.parked && pill) miss.push('ориентир под кнопкой финиша');
        }
        if(carHullPts(c.u,c.v,car.th).some(blocked)) miss.push('кузов');
        if(rectPts(g.u,g.v,g.w,g.l,g.th).slice(2).some(blocked) || depth.pts.some(blocked)) miss.push('граница');
        if(miss.length) bad.push({scale,offset,miss});
      }
      opt.mirScale=1;
      panelBG=panel;
      fillTextC=text;
      return bad;
    },slot);
    if(finish.length) finishBad.push({width,slot,finish});
  }
  if(!phone) for(const guided of [false,true]){
    const bad=await p.evaluate(guided=>{
      opt.mirScale=1;
      openLevel(0,'pick');selectGear('D');updateHUD();layoutHint();
      openLevel(8,'pick');
      if(guided) beginLesson('guided','chain');
      selectGear('D');updateHUD();layoutHint();
      const conflicts=[],text=fillTextC;
      let seen=0;
      fillTextC=(t,x,y)=>{
        if(t.includes('дальняя стойка')){
          seen++;
          const b=labelBoxes.at(-1),hint=$('hint').getBoundingClientRect();
          if(b.x-b.w/2<hint.right && b.x+b.w/2>hint.left && b.y<hint.bottom && b.y+b.h>hint.top)
            conflicts.push([b.x,b.y]);
        }
        text(t,x,y);
      };
      for(let f=0;f<360;f++){
        simTick(1/20);
        if(f%4===0){updateHUD();render(.05)}
      }
      fillTextC=text;
      return {seen,conflicts};
    },guided);
    if(!bad.seen || bad.conflicts.length) stopBad.push({width,guided,bad});
  }
  if(phone){
    const hint=await p.evaluate(()=>{
      openLevel(0,'pick');
      const g=level.goal;
      setBody(g.u,g.v,g.th);selectGear('R');car.vel=-.7;
      simTick(1/60);updateHUD();
      const el=$('coach').querySelector('.cm');
      return {text:el.innerText,overflow:el.scrollWidth-el.clientWidth};
    });
    if(!/остановись/i.test(hint.text) || hint.overflow>1) shortBad.push({width,hint});
  }
  await p.close();
}
check('финиш № 4 и № 5 виден целиком (@app-hud-garage-finish, @app-parallel-guide)',!finishBad.length,JSON.stringify(finishBad));
check('стоп-линия № 1 и дальняя стойка № 4 видны рядом с подсказками (@app-first-drive-stop-label)',!stopBad.length,JSON.stringify(stopBad));
check('подписи зеркал на светлом фоне (@app-hud-mirror-label)',!mirrorBad.length,JSON.stringify(mirrorBad));
check('команда остановки в зоне видна целиком (@app-finish-short)',!shortBad.length,JSON.stringify(shortBad));

const layoutBad = [];
for (const [W, H] of sizes) {
  const p2 = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  await p2.goto(url);
  await p2.evaluate(() => { for (const k of ['trainer_seen', 'trainer_hint', 'trainer_drive'])
    localStorage.setItem(k, '1'); });
  await p2.reload(); await p2.waitForTimeout(400);
  const bad = await p2.evaluate(() => {
    doAct('start'); setTouch(true); updateHUD();
    const g = sel => { const e = document.querySelector(sel); if (!e) return null;
      const r = e.getBoundingClientRect();
      if (!r.width || getComputedStyle(e).display === 'none') return null;
      return { x: [r.left, r.right], y: [r.top, r.bottom] }; };
    const parts = { руль: g('.tsteer'), газ: g('.tdrive'), передачи: g('#tgear'),
      пауза: g('#pauseBtn'), заново: g('#trestart'), вид: g('#tview'), карточка: g('#coach'),
      поворотникL: g('#tgear span[data-blink="L"]'), поворотникR: g('#tgear span[data-blink="R"]') };
    /* меряем ПЛОЩАДЬ пересечения: на 932x430 угол карточки задевает кластер газа на 1x8 px
       и ничего не перехватывает, а накрытая кнопка даёт сотни px² */
    const area = (a, c) => { if (!a || !c) return 0;
      const w = Math.min(a.x[1], c.x[1]) - Math.max(a.x[0], c.x[0]);
      const h = Math.min(a.y[1], c.y[1]) - Math.max(a.y[0], c.y[0]);
      return w > 0 && h > 0 ? w * h : 0; };
    const keys = Object.keys(parts), out = [];
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      if (keys[i] === 'передачи' && keys[j].startsWith('поворотник')) continue;  /* стрелки внутри ряда */
      const s = area(parts[keys[i]], parts[keys[j]]);
      if (s > 40) out.push(keys[i] + '×' + keys[j] + ' ' + Math.round(s) + 'px²');
    }
    /* палец должен попадать: ниже 36 px цель считаем непопадаемой */
    for (const k of keys) if (parts[k] && k !== 'карточка' && (parts[k].x[1] - parts[k].x[0]) < 36)
      out.push(k + ' уже 36 px');
    return out;
  });
  if (bad.length) layoutBad.push(`${W}x${H}: ${bad.join(', ')}`);
  await p2.close();
}
check('тач-полоса не перекрывается ни на одном телефоне', layoutBad.length === 0, layoutBad.join(' | '));

/* телефон (владелец, 04.10.2026): плашек панели нет, подсказка — одна строка без плашки, тап раскрывает полный
   текст. Уровень 29 со старта — длинная карточка: строка обязана остаться одной, раскрытие — расти; «почему»
   проверяется, когда оно у карточки есть */
const hud = { tiles: [], line: [], tap: [] };
for (const [W, H] of sizes) {
  const p3 = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await p3.goto(url);
  await p3.evaluate(() => { for (const k of ['trainer_seen', 'trainer_hint', 'trainer_drive']) localStorage.setItem(k, '1'); localStorage.setItem('trainer_runs', '9'); });
  await p3.reload(); await p3.waitForTimeout(400);
  const r = await p3.evaluate(async () => {
    setTouch(true); loadLevel(28); doAct('start'); hideOv(); paused = true; updateHUD();
    const bar = document.getElementById('bar'), c = document.getElementById('coach');
    const shown = [...bar.querySelectorAll('.cell')].filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none').length;
    const cs = getComputedStyle(c), r0 = c.getBoundingClientRect();
    const bg = cs.backgroundColor, closed = { h: r0.height, bg, wrap: cs.whiteSpace, len: c.textContent.length };
    /* тап по чипу цели — он занимает пол-строки, и раскрывать обязан так же, как тап по тексту. Уровень 6 в D:
       у его карточки чип с ячейкой панели — на компьютере тап по нему подсвечивает ячейку, на телефоне ячейки нет */
    loadLevel(5); doAct('start'); hideOv(); paused = true; game.moved = true; car.sel = 'D'; car.gear = 1; phaseTick(0.5); phaseTick(0.5); updateHUD();
    const h0 = c.getBoundingClientRect().height, chip = c.querySelector('.cg'); (chip || c).click(); updateHUD();
    const r1 = c.getBoundingClientRect(), open = { chip: !!chip && !!(coachGoal && coachGoal.m.cell), cls: c.classList.contains('open'), h0, h: r1.height, why: !c.classList.contains('haswhy') || !!c.querySelector('.cwhy') };
    /* «скрыть все панели» гасит и строку подсказки */
    for (let k = 0; k < 4 && !document.body.classList.contains('hud-off'); k++) cycleHud();
    updateHUD();
    closed.hudOff = getComputedStyle(c).display;
    for (let k = 0; k < 4 && document.body.classList.contains('hud-off'); k++) cycleHud();
    return { shown, closed, open };
  });
  if (r.shown) hud.tiles.push(`${W}x${H}: плашек ${r.shown}`);
  const transparent = /rgba\(0, 0, 0, 0\)|transparent/.test(r.closed.bg);
  if (!transparent || r.closed.wrap !== 'nowrap' || r.closed.h > 30 || r.closed.hudOff !== 'none') hud.line.push(`${W}x${H}: ${JSON.stringify(r.closed)}`);
  if (!r.open.chip || !r.open.cls || r.open.h <= r.open.h0 || !r.open.why) hud.tap.push(`${W}x${H}: ${JSON.stringify(r.open)}`);
  await p3.close();
}
check('телефон: плашек панели нет (@app-hud-mobile-no-tiles)', hud.tiles.length === 0, hud.tiles.join(' | '));
check('телефон: подсказка — одна строка без плашки (@app-hud-mobile-hint-line)', hud.line.length === 0, hud.line.join(' | '));
check('телефон: тап раскрывает полный текст подсказки и «почему» (@app-hud-mobile-hint-tap)', hud.tap.length === 0, hud.tap.join(' | '));

/* портрет (#179): ссылка из мессенджера открывается вертикально, и это первый экран тренажёра. Было одно
   «поверни телефон» на чёрном — ни названия, ни что это. Теперь название, строка о тренажёре, просьба повернуть
   и, где браузер умеет полноэкранный режим, кнопка, которая поворачивает экран сама; в альбомной — экрана нет */
const port = [];
const browserHelpBad = [];
for (const [W, H] of sizes) {
  const p4 = await browser.newPage({ viewport: { width: H, height: W }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await p4.goto(url); await p4.waitForTimeout(400);
  const r = await p4.evaluate(() => { setTouch(true);
    const el = document.getElementById('rotate'), cs = getComputedStyle(el), h1 = el.querySelector('h1'), b = document.getElementById('rotFull');
    const vis = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
    const rb = b && b.getBoundingClientRect();
    return { shown: vis(el), cover: cs.position === 'fixed' && +cs.zIndex >= 30, title: h1 ? h1.textContent : '', text: el.textContent.replace(/\s+/g, ' ').length,
      btn: vis(b), inView: !!rb && rb.bottom <= innerHeight && rb.top >= 0 && rb.height >= 40, full: fullAvail() }; });
  const help = await p4.evaluate(() => {
    const box = document.getElementById('rotBrowser'), field = document.getElementById('rotLink'), copy = document.getElementById('rotCopy');
    if (!box || !field || !copy) return { ok: false, reason: 'нет выхода в браузер' };
    copy.scrollIntoView({ block: 'nearest' });
    const r = copy.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { ok: !box.hidden && box.textContent.includes('Threads') && field.value.startsWith('https://pozerkalam.space/play/')
      && (top === copy || copy.contains(top)) && r.top >= 0 && r.bottom <= innerHeight && r.height >= 44
      && document.getElementById('rotate').scrollWidth <= innerWidth, width: innerWidth, bottom: r.bottom };
  });
  if (!help.ok) browserHelpBad.push(`${H}x${W}: ${JSON.stringify(help)}`);
  /* тот же телефон, повёрнутый горизонтально: экрана нет */
  await p4.setViewportSize({ width: W, height: H }); await p4.waitForTimeout(250);
  const land = await p4.evaluate(() => { const el = document.getElementById('rotate'); return getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0; });
  if (!r.shown || !r.cover || r.title !== 'По зеркалам' || r.text < 80 || (r.full && !(r.btn && r.inView)) || land)
    port.push(`${H}x${W}: ${JSON.stringify(Object.assign(r, { land }))}`);
  await p4.close();
}
check('телефон в портрете: название, что это и просьба повернуть, кнопка «Во весь экран» в кадре; в альбомной экрана нет (@app-portrait-start)',
  port.length === 0, port.join(' | '));
check('выход в браузер доступен на пяти портретных размерах (@app-portrait-browser-help)', browserHelpBad.length === 0, browserHelpBad.join(' | '));

const premiumFailures = { price: [], exit: [], promo: [] };
const premiumPage = 'https://trainer.test/play/';
const premiumSource = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
async function phonePremium(engine, name, width, height) {
  const p = await engine.newPage({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const label = name + ' ' + width + '×' + height;
  const report = (group, misses) => {
    if (misses.length) premiumFailures[group].push(label + ': ' + misses.join(', '));
  };
  p.on('pageerror', e => errors.push(label + ': ' + e.message));
  await p.route('**/*', route => route.request().url() === premiumPage
    ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: premiumSource }) : route.abort());
  await p.addInitScript(() => {
    window.AUTH_PROVIDERS = ['vk', 'yandex'];
    window.PREMIUM_WEB = true;
    localStorage.setItem('pz_nudge', '1');
  });
  await p.goto(premiumPage);
  report('price', await p.evaluate(() => {
    const misses = [];
    function fits(el, minHeight = 1) {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height >= minHeight && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1
        && r.bottom <= innerHeight + 1 && el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
        && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }
    window.fitsTouch = fits;
    function price(selector, title) {
      const button = ovCard.querySelector(selector);
      button?.scrollIntoView({ block: 'center' });
      const row = button?.closest('.nextgo') || button;
      const text = row && [row, ...row.querySelectorAll('*')].reverse()
        .find(e => /149\s*₽/.test(e.innerText));
      if (!fits(button, 24) || !fits(text)) misses.push(title);
    }
    for (const i of [10, 32]) {
      menuGo('levels', levelTab(i));
      price('[data-lvl="' + i + '"]', '№ ' + (i + 1));
    }
    menuGo('levels', 'city');
    price('[data-act="practice:22"]', 'практика № 23');
    menuGo('exam');
    price('[data-act="exam-start"]', 'экзамен');
    for (const i of FREE_ORDER.slice(0, -1)) progAdd(LEVELS[i].name, 20, 0);
    openLevel(FREE_ORDER.at(-1), 'pick');
    win();
    for (const act of ['free-list', 'premium-info']) {
      const button = ovCard.querySelector('[data-act="' + act + '"]');
      if (!fits(button, 24) || button.disabled) misses.push('без прокрутки ' + act + ' y=' + Math.round(button?.getBoundingClientRect().bottom || 0));
    }
    price('[data-act="premium-info"],[data-act="next"]', 'итоги');
    menuGo('main');
    price('[data-act="play"]', 'меню');
    return misses;
  }));
  await p.evaluate(() => { menuGo('levels', levelTab(10)); });
  await p.locator('[data-lvl="10"]').tap();
  report('exit', await p.evaluate(() => {
    const misses = [];
    for (const act of ['auth:vk', 'auth:yandex', 'pay-close', 'pay-free', 'promo-open']) {
      const button = ovCard.querySelector('[data-act="' + act + '"]');
      if (!fitsTouch(button, 24) || button.disabled) misses.push(act);
      else if (act === 'pay-close' && button.offsetWidth > 2 * button.offsetHeight) misses.push('крестик занял отдельный ряд');
    }
    const link = ovCard.querySelector('a[href^="mailto:"]');
    const policy = ovCard.querySelector('.legal a');
    if (!link || !policy || getComputedStyle(link).color !== getComputedStyle(policy).color) misses.push('цвет поддержки');
    if (!fitsTouch(link, 24)) misses.push('касание поддержки');
    return misses;
  }));
  await p.locator('[data-act="promo-open"]').tap();
  const field = p.locator('#promoInput');
  await field.waitFor({ state: 'attached' });
  await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
  const focus = await field.evaluate(el => ({ active: el === document.activeElement, visible: fitsTouch(el), y: Math.round(el.getBoundingClientRect().top) }));
  if (!focus.active || !focus.visible) report('promo', ['поле ' + JSON.stringify(focus)]);
  await field.fill('TEST');
  await p.setViewportSize({ width, height: 210 });
  report('promo', await p.evaluate(() => {
    const misses = [];
    for (const selector of ['#promoInput', '[data-act="promo-go"]']) {
      const el = ovCard.querySelector(selector);
      el?.scrollIntoView({ block: 'nearest' });
      if (!fitsTouch(el) || el.disabled) misses.push(selector);
    }
    if (ovCard.querySelector('#promoInput')?.value !== 'TEST') misses.push('введённый код');
    return misses;
  }));
  await p.setViewportSize({ width: height, height: width });
  await p.setViewportSize({ width, height });
  await p.evaluate(() => {
    menuGo('main');
    menuGo('settings', 'premium');
  });
  if (await p.evaluate(() => document.activeElement?.id === 'promoInput')) report('promo', ['лишний фокус в настройках']);
  await p.evaluate(() => {
    acct = { id: 'test', name: 'Ученик', ent: [] };
    acctPaymentAccess = 'public';
    menuGo('levels', levelTab(32));
  });
  await p.locator('[data-lvl="32"]').tap();
  const unavailable = await p.evaluate(() => ['pay-free', 'pay-close', 'pay-buy'].filter(act => {
    const button = ovCard.querySelector('[data-act="' + act + '"]');
    return !fitsTouch(button, 24) || button.disabled;
  }));
  if (unavailable.length) report('exit', ['после входа ' + unavailable.join('/')]);
  else {
    await p.locator('[data-act="pay-free"]').tap();
    const free = p.locator('[data-path]:visible, .lvcard:not(.locked):visible').first();
    const offered = await free.waitFor({ timeout: 3000 }).then(() => true, () => false);
    if (!offered) report('exit', ['нет бесплатных упражнений после выхода']);
    else {
      await free.tap();
      await p.waitForFunction(() => game.li < PAYWALL.from && !game.done && !ovCard.querySelector('.paywall'), null,
        { timeout: 3000 }).catch(() => report('exit', ['не запустился бесплатный заезд']));
    }
  }
  await p.close();
}
async function premiumSizes(engine, name) {
  for (const [w, h] of [[568, 320], [667, 375], [844, 390]]) await phonePremium(engine, name, w, h);
}
await premiumSizes(browser, 'Chromium');
if (process.env.PW_WEBKIT) {
  const { webkit } = createRequire(path.join(process.env.PW_WEBKIT, 'package.json'))('playwright-core');
  const wk = await webkit.launch();
  try { await premiumSizes(wk, 'WebKit'); } finally { await wk.close(); }
}
check('цена видна до нажатия на телефоне (@app-touch-premium-price)', !premiumFailures.price.length, premiumFailures.price.join(' | '));
check('вход, выход и поддержка на коротком экране (@app-touch-premium-exit)', !premiumFailures.exit.length, premiumFailures.exit.join(' | '));
check('поле промокода и активация в пределах экрана (@app-touch-premium-promo)', !premiumFailures.promo.length, premiumFailures.promo.join(' | '));

check('в консоли нет ошибок', errors.length === 0, errors.join(' | '));

const failed = results.filter(r => !r.ok);
console.log(JSON.stringify({ total: results.length, failed: failed.length, names: failed.map(r => r.name) }));
await browser.close();
process.exit(failed.length ? 1 : 0);
