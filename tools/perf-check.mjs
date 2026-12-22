#!/usr/bin/env node
/* Гейт кадра на слабом ноутбуке (план laptop-frame-perf). Замер 12.10.2026: в городе проход зеркала стоил
   30–45 % рендера, в салоне с выключенными зеркалами буферы рисовались вхолостую, без видеокарты композитор
   тратил на размытие под панелями четверть кадра, а куб салона перечитывался из WebGL каждый кадр.
   Проверяется поведение, не скорость: скорость — tools/laptop-bench.mjs.
   - зеркала обновляются не чаще одного прохода за кадр, раз в QUALITY[q].mirDiv кадров и не чаще 24 Гц;
   - в салоне с выключенными зеркалами проходов зеркал нет;
   - стоящая машина во дворе не перерисовывает зеркала, тронулась — перерисовывает; в городе — всегда;
   - ни один элемент над канвой не размывает фон (backdrop-filter) — ни в игре, ни на паузе, ни на телефоне;
   - куб салона перерисовывается через WebGL только при повороте головы, иначе берётся из своего холста;
   - без видеокарты игра стартует с q4 и один раз подсказывает включить аппаратное ускорение;
   - событие perf уходит раз за сессию с рендерером WebGL, p50/p95 и временем симуляции;
   - на паузе сцена под оверлеем перерисовывается ≤ 5 раз в секунду, ввод — сразу;
   - регулятор качества после просадки пробует вернуться, на потолке 30 кадров не мылит картинку,
     а загрузку уровня просадкой не считает (#342, #254).

     PW_DIR=/tmp/pw node tools/perf-check.mjs
     FAULT=pathscale|mirrate|mirhidden|mirstatic|backdrop|cubecache|gpunote|perfev|pauserender|ratchet|nogain|scenecool PW_DIR=/tmp/pw node tools/perf-check.mjs   # каждая — красная

   Код 1 — хоть одна проверка не прошла. */
import assert from 'node:assert/strict';
import { summarizeDrive } from './drive-bench.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.ROOT || path.resolve(HERE, '..');
const PW_DIR = process.env.PW_DIR || '/tmp/pw';
const FAULT = process.env.FAULT || null;
let chromium;
try { ({ chromium } = createRequire(path.join(PW_DIR, 'package.json'))('playwright-core')); }
catch { console.error(`playwright-core не найден в ${PW_DIR}`); process.exit(2); }

const url = process.env.URL || 'file://' + path.join(ROOT, 'index.html');
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
async function openGame(p, target=url) {
  if (target.startsWith('file:')) await p.route(/^https?:/, route => route.abort());
  await p.goto(target);
}
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
const errors = [];
page.on('pageerror', (e) => { if (!/ServiceWorker/.test(String(e))) errors.push(String(e).split('\n')[0]); });
await openGame(page, url + (url.includes('?') ? '&' : '?') + 'nocache=' + Date.now());
await page.waitForFunction(() => typeof LEVELS !== 'undefined' && LEVELS.length > 0, null, { timeout: 30000 });
await page.evaluate((fault) => {
  for (const k of ['trainer_seen', 'trainer_drive', 'trainer_hint', 'pz_offer']) try { localStorage.setItem(k, '1'); } catch (e) {}
  localStorage.setItem('trainer_runs', '9');
  doAct('start'); hideOv();
  const P = window.__mp = { center: 0, left: 0, right: 0, frames: 0 };
  const RMI = renderMirrorInto; renderMirrorInto = function (b, rect, kind) { P[kind]++; return RMI.apply(this, arguments); };
  const R = render; render = function (dt) { P.frames++; return R.apply(this, arguments); };
  if (fault === 'mirrate') mirPick = () => MIR_KINDS[mirTurn++ % 3];
  if (fault === 'mirhidden') { const R2 = render; render = function (dt) { R2.apply(this, arguments);
    if (opt.camMode === CAM_FP && !opt.mirrors) { const r = mirrorRects(); for (const k of MIR_KINDS) renderMirror(r[k], k, true, false); } }; }
  if (fault === 'mirstatic') mirStill = () => false;
}, FAULT);

const results = [];
const check = (name, ok, info) => { results.push({ name, ok, info }); console.log((ok ? '  ok   ' : '  FAIL ') + name + (info ? ' — ' + info : '')); };
{
  const expected = { mobile: true, lv: 9, fp: false };
  const sample = { ...expected, hidden: false, loaded: true, errors: [], frames: [
    { t: 20, drawn: true, moved: true }, { t: 170, drawn: true, moved: true },
    { t: 190, drawn: false, moved: true }, { t: 210, drawn: true, moved: false }
  ] };
  const r = summarizeDrive(expected, sample);
  const failures = [];
  for (const change of [{ mobile: false }, { lv: 7 }, { fp: true }, { hidden: true }, { loaded: false },
    { errors: ['pageerror'] }, { frames: sample.frames.map(f => ({ ...f, moved: false })) }]) {
    try { assert.throws(() => summarizeDrive(expected, { ...sample, ...change })); }
    catch { failures.push(change); }
  }
  check('замер поездки: вся задержка, только верная сцена и кадры движения (@render-perf-drive-sample)',
    !failures.length && r.max === 150 && r.over100 === 1 && r.raf === 4 && r.drawn === 3 && r.moving === 2,
    JSON.stringify({ failures, r }));
}
{
  const fresh = async options => {
    const p = await browser.newPage(options);
    await openGame(p);
    await p.waitForFunction(() => cabinBake.state !== 'loading' && mirBake.state !== 'loading' && carModel.imgDone);
    await p.evaluate(() => doAct('play'));
    return p;
  };
  const p = await fresh();
  const early = await p.evaluate(() => {
    const run = (gap, js, n) => {
      for (let i=0; i<n; i++) {
        frameGap=gap; frameCost=js; simCost=0.2;
        qTick(gap/1000);
      }
      return qLevel;
    };
    const reset = q => {
      qApply(q); qBest=q; qSceneChange();
      opt.gfx='auto'; paused=false;
    };
    const r={};
    reset(0); run(60,30,7);
    const raf=window.requestAnimationFrame, draw=render, mirrors=opt.mirrors;
    window.requestAnimationFrame=()=>0;
    try{
      let drawn=0;
      render=dt=>{ drawn++; return draw(dt); };
      opt.mirrors=false;
      camSm=null;
      updateCamera(1/60);
      renderDirty=false;
      yardIdle=false;
      perfLastTs=performance.now();
      frame(perfLastTs+60);
      r.alpha=ctx.getImageData(canvas.width>>1,canvas.height>>1,1,1).data[3];
      r.resized=qLevel;
      r.redrawPending=renderDirty;
      frame(perfLastTs+1000/60);
      r.drawn=drawn;
      r.parked=car.sel==='P' && !game.moved;
    }finally{
      render=draw; opt.mirrors=mirrors;
      window.requestAnimationFrame=raf; perfLastTs=0;
    }
    reset(0); run(60,30,8); qSceneChange(); r.interrupted=qLevel;
    reset(0); r.fast=run(16, 5, 40);
    reset(0); run(100, 92, 1); r.single=run(16, 4, 20);
    reset(0); r.cap=run(33.3, 5, 36);
    reset(0); r.short=run(60, 30, 7);
    reset(0); paused=true; r.paused=run(60, 30, 14);
    reset(0); Object.defineProperty(document,'hidden',{value:true,configurable:true});
    r.hidden=run(60, 30, 14); delete document.hidden;
    reset(0); const ready=carModel.imgDone; carModel.imgDone=false;
    r.loading=run(60, 30, 14);
    const state=carModel.state;
    reset(0); carModel.state='failed'; r.fallback=run(60, 30, 14);
    carModel.state=state; carModel.imgDone=ready;
    reset(0); setGfx('max'); r.max=run(60, 30, 60);
    reset(0); r.weak=run(60, 30, 14); r.noGain=run(60, 30, 80);
    r.resolution=[45,36.1].map(initial=>{
      reset(0);
      frameGap=16;
      const steps=[qLevel];
      for(let ms=0;ms<15000;){
        const reduced=DPR<=.8, gap=reduced ? 1000/60 : initial;
        frameGap+=(gap-frameGap)*.1;
        frameCost=reduced ? 7 : 14;
        qTick(gap/1000);
        if(qLevel!==steps.at(-1)) steps.push(qLevel);
        ms+=gap;
      }
      return {initial,steps,dpr:DPR};
    });
    window.GPU_SOFT_FORCE=true;
    reset(4); r.capSoft=run(33.3, 5, 14);
    reset(4); r.busySoft=run(32, 19, 14); r.limited=run(33.3, 19, 52);
    window.GPU_SOFT_FORCE=false;
    reset(4); r.soft=run(45, 22, 16); r.recovered=run(15, 5, 1800);
    return r;
  });
  await p.addInitScript(() => { localStorage.setItem('trainer_gfx','max'); window.GPU_SOFT_FORCE=true; });
  await p.reload();
  early.saved = await p.evaluate(() => opt.gfx==='max' && qLevel===0);
  check('авто: ранняя проба только после ряда тяжёлых кадров и возврат без выигрыша (@app-perf-drive-start)',
    ['fast','single','cap','interrupted','short','paused','hidden','loading','max','noGain'].every(k => early[k]===0)
      && early.alpha===255 && early.resized===4 && !early.redrawPending && early.capSoft===4 && early.busySoft===6 && early.limited===4
      && early.parked && early.drawn===1
      && early.fallback===4 && early.saved && early.weak===4 && early.soft===6 && early.recovered<early.soft, JSON.stringify(early));
  check('авто: после ранней пробы помогает снижение разрешения (@app-perf-drive-resolution)',
    early.resolution.every(r=>r.steps[1]===4 && r.steps.at(-1)===6 && r.dpr===.8), JSON.stringify(early.resolution));
  await p.close();
  const landscape={width:667,height:390};
  const phone=await fresh({viewport:landscape,isMobile:true,hasTouch:true});
  await phone.setViewportSize({width:390,height:667});
  await phone.waitForFunction(()=>W<H);
  await phone.setViewportSize(landscape);
  await phone.waitForFunction(()=>W>H && yardIdle);
  const rotation=await phone.evaluate(async()=>{
    const raf=window.requestAnimationFrame;
    window.requestAnimationFrame=()=>0;
    await new Promise(resolve=>raf(resolve));
    for(let i=0;i<30 && (!yardIdle || pauseRenderT);i++) frame(perfLastTs+1000/60);
    const alpha=()=>ctx.getImageData(canvas.width>>1,canvas.height>>1,1,1).data[3];
    const before=alpha(), idle=yardIdle && pauseRenderT===0;
    window.dispatchEvent(new Event('orientationchange'));
    await new Promise(resolve=>setTimeout(resolve,300));
    frame(perfLastTs+1000/60);
    return {before,after:alpha(),idle,gear:car.sel,level:levelNumber(game.li)};
  });
  check('после поворота на стоянке первый кадр виден (@render-perf-rotate)',
    rotation.idle && rotation.gear==='P' && rotation.level===1 && rotation.before===255 && rotation.after===255, JSON.stringify(rotation));
  await phone.close();
  const audio=[];
  for (const keyboard of [false,true]) {
    const p=await fresh();
    await p.keyboard.press('Enter');
    const before=await p.evaluate(() => !opt.sound && !AC && !SND && car.sel==='D');
    if (keyboard) await p.keyboard.press('m');
    else await p.evaluate(() => setApply('sound','1'));
    const after=await p.evaluate(() => !!(opt.sound && SND && AC));
    audio.push({keyboard,before,after});
    await p.close();
  }
  check('первая передача без звука не строит звуковой граф, включение работает сразу (@app-perf-drive-audio)',
    audio.every(r => r.before && r.after), JSON.stringify(audio));
}
{
  const p = await browser.newPage();
  await openGame(p);
  const runs = await p.evaluate(() => {
    setVP(0,0,W,H);
    setCam({x:0,y:0,z:0},{x:0,y:0,z:1});
    edgeOn=true; cabinLit=true;
    const points=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>({x,y,z:3}));
    const n={x:0,y:0,z:-1}, n2={x:0,y:1,z:0};
    let shades=0, edges=0, strokes=0;
    const shade=shadeCol, stroke=strokeEdges;
    strokeEdges=f=>{ strokes++; stroke(f); };
    shadeCol=(col,...args)=>{ shades++; if(col===EDGE_COL) edges++; return shade(col,...args); };
    return [0,4,6,8].map(q=>{
      qLevel=q; emNext=15; shades=edges=strokes=0;
      pushFace(points,n,[154,141,108],0,{mat:'leather',n1:n,n2});
      const f=faces.at(-1), flat=f.col2?f.colMid:f.col;
      ctx.fillStyle=flat;
      const expected=ctx.fillStyle;
      ctx.fillStyle='#ff0000';
      flushFaces();
      return {q,shades,edges,strokes,flat,filled:ctx.fillStyle===expected,grad:!!f.col2,grain:!!f.grain};
    });
  });
  await p.close();
  check('плоская грань сохраняет средний цвет, выключенные рёбра не рисуются (@render-perf-face-work)',
    runs[0].strokes===1 && runs[0].grad && runs[0].grain && runs.slice(1).every(r=>!r.strokes && r.filled && r.flat===runs[0].flat),
    JSON.stringify(runs));
}
{
  const p = await browser.newPage();
  await openGame(p);
  const paths = await p.evaluate(fault => {
    const point = (x,y,d=1) => ({x:x*d,y:-y*d,d});
    const box = (x,d=1,z=1) => [point(-x,-10,d),point(20,-10,z),point(20,10,z),point(-x,10,d)];
    const square = box(0), thin = box(-19.5), near = box(20,NEAR/2,NEAR*1.5);
    const saved=ctx, drawn=[], failures=[];
    let began=0, roots=0;
    ctx={beginPath:()=>began++,moveTo:(x,y)=>drawn.push([x,y]),lineTo:(x,y)=>drawn.push([x,y]),closePath(){}};
    setVP(-100,-100,200,200); cam.scale=1;
    const sqrt=Math.sqrt;
    Math.sqrt=x=>{ roots++; return sqrt(x); };
    for (const scale of [0.5,0.8,1,1.25,2]) for (const append of [false,true]) {
      pxScale=fault==='pathscale'?1:scale;
      for (const [poly,x,k] of [[square,0,1],[square.slice().reverse(),0,1],[thin,19.5,10/20.5/1.5],[near,10,1]]) {
        drawn.length=began=0;
        const shift=0.9*k/scale/Math.SQRT2;
        const match = (a,b) => Math.abs(a-b)<1e-8;
        if (!pathCam(poly,append) || began!==+(!append) || drawn.length!==4 ||
          !drawn.every(([u,v],i) => match(u,i===0||i===3?x-shift:20+shift) && match(Math.abs(v),10+shift)))
          failures.push({scale,append,x,k,drawn:[...drawn]});
      }
    }
    drawn.length=0;
    const zero=pathCam([square[0],...square]) && drawn.length===5 && drawn.flat().every(Number.isFinite);
    const empty=!pathCam([square[0],square[0],square[0]]);
    Math.sqrt=sqrt; ctx=saved;
    return { roots, zero, empty, faults:failures.length, first:failures[0] };
  }, FAULT);
  await p.close();
  check('плотность экрана, тонкие, обрезанные и вырожденные грани (@render-perf-face-path)',
    paths.zero && paths.empty && !paths.faults, JSON.stringify(paths));
}
/* проходы зеркал за ms реальных кадров */
const passes = (ms) => page.evaluate((ms) => new Promise((res) => {
  const P = window.__mp; P.center = P.left = P.right = P.frames = 0; const t0 = performance.now();
  setTimeout(() => { const s = (performance.now() - t0) / 1000;
    res({ s: +s.toFixed(2), frames: P.frames, center: P.center, left: P.left, right: P.right, total: P.center + P.left + P.right }); }, ms);
}), ms);
const CITY = await page.evaluate(() => LEVELS.findIndex((l) => l.traffic === 'city'));

/* 1. Частота зеркал */
{
  await page.evaluate((li) => { loadLevel(li); hideOv(); opt.camMode = CAM_CHASE; opt.mirrors = true; qApply(0); qCoolT = 1e9; }, CITY);
  await page.waitForTimeout(600);
  const q0 = await passes(2000);
  await page.evaluate(() => { qApply(4); qCoolT = 1e9; });
  await page.waitForTimeout(400);
  const q4 = await passes(2000);
  await page.evaluate(() => { qApply(0); });
  const hz = (r, k) => r[k] / r.s, perFrame = (r) => r.total / Math.max(1, r.frames);
  const ok0 = perFrame(q0) <= 1.0001 && ['center', 'left', 'right'].every((k) => hz(q0, k) >= 8 && hz(q0, k) <= 26);
  const ok4 = perFrame(q4) <= 1 / 3 + 0.02 && ['center', 'left', 'right'].every((k) => hz(q4, k) >= 2);
  check('зеркала: не больше прохода за кадр, на q0 8–26 Гц на зеркало, на q4 раз в 3 кадра (@render-perf-mirror-rate)', ok0 && ok4,
    JSON.stringify({ q0, q4, perFrame0: +perFrame(q0).toFixed(2), perFrame4: +perFrame(q4).toFixed(2) }));
}

/* 2. Салон с выключенными зеркалами — без проходов */
{
  await page.evaluate(() => { loadLevel(0); hideOv(); if (opt.camMode !== CAM_FP) pressKey('KeyV'); opt.mirrors = false; selectGear('D'); });
  await page.waitForTimeout(300);
  const r = await passes(1000);
  await page.evaluate(() => { opt.mirrors = true; opt.camMode = CAM_CHASE; });
  check('салон с выключенными зеркалами не рисует их буферы (@render-perf-mirror-hidden)', r.total === 0 && r.frames > 10, JSON.stringify(r));
}

/* 3. Стоящая сцена */
{
  await page.evaluate(() => { loadLevel(6); hideOv(); opt.camMode = CAM_CHASE; opt.mirrors = true; qApply(0); qCoolT = 1e9; });
  await page.waitForTimeout(1500);
  const still = await passes(3000);
  await page.evaluate(() => { setBody(car.ru + 0.4, car.rv + 0.4, car.th); });
  const moved = await passes(400);
  await page.evaluate((li) => { loadLevel(li); hideOv(); }, CITY);
  await page.waitForTimeout(600);
  const city = await passes(1000);
  const ok = still.total === 0 && still.frames > 10 && moved.total >= 1 && city.total >= 20;
  check('стоящая машина во дворе не перерисовывает зеркала, сдвиг и город — перерисовывают (@render-perf-mirror-static)', ok,
    JSON.stringify({ still, moved, city }));
}

/* 5. Куб салона: голова неподвижна — GL не рисует, повернулась — рисует */
{
  const r = await page.evaluate((fault) => new Promise((res) => {
    if (!cubeGL.gl || cabinBake.state !== 'ready') { res({ skip: cabinBake.state }); return; }
    if (fault === 'cubecache') cubeKeySame = () => false;
    loadLevel(0); hideOv(); if (opt.camMode !== CAM_FP) pressKey('KeyV'); opt.fpYaw = 0; opt.fpPitch = rad(-2); opt.mirrors = true;
    const gl = cubeGL.gl, D = gl.drawArrays; let n = 0;
    gl.drawArrays = function () { n++; return D.apply(this, arguments); };
    setTimeout(() => { n = 0;
      setTimeout(() => { const still = n; n = 0; opt.fpYaw = rad(20);
        setTimeout(() => { const turned = n; gl.drawArrays = D; opt.fpYaw = 0; opt.camMode = CAM_CHASE; res({ still, turned }); }, 300); }, 1000); }, 400);
  }), FAULT);
  check('куб салона: неподвижная голова — без GL-проходов, поворот головы — перерисовка (@render-perf-cube-cache)',
    r.skip === undefined && r.still === 0 && r.turned >= 1, JSON.stringify(r));
}

/* 4. Над живой канвой ничего не размывает фон: ни HUD, ни оверлей паузы, ни тач-кнопки */
{
  const r = await page.evaluate((fault) => {
    if (fault === 'backdrop') { const st = document.createElement('style'); st.textContent = '.panel{backdrop-filter:blur(6px)}'; document.head.appendChild(st); }
    loadLevel(0); hideOv(); escAct();
    document.body.classList.add('touch');
    const bad = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el), bf = cs.backdropFilter || cs.webkitBackdropFilter;
      if (bf && bf !== 'none') bad.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + el.className) + ' ' + bf);
    }
    document.body.classList.remove('touch'); doAct('resume'); hideOv();
    return { bad: bad.slice(0, 6), n: bad.length, paused };
  }, FAULT);
  check('над канвой нет backdrop-filter — ни в игре, ни на паузе, ни на тач-кнопках (@render-perf-no-backdrop)', r.n === 0, JSON.stringify(r));
}

/* 6. Программный рендер: старт с q4 и одна подсказка, когда игрок уже едет. Автоматизация его не включает
   сама (headless рисует через SwiftShader) — включает GPU_SOFT_FORCE; без него — q0 и без подсказки */
{
  const run = async (force) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
    if (force) await ctx.addInitScript(() => { window.GPU_SOFT_FORCE = true; });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => { if (!/ServiceWorker/.test(String(e))) errors.push(String(e).split('\n')[0]); });
    await openGame(p, url + (url.includes('?') ? '&' : '?') + 'nocache=' + Date.now());
    await p.waitForFunction(() => typeof LEVELS !== 'undefined' && LEVELS.length > 0, null, { timeout: 30000 });
    const boot = await p.evaluate(() => { for (const k of ['trainer_seen', 'trainer_drive', 'trainer_hint', 'pz_offer']) localStorage.setItem(k, '1');
      localStorage.removeItem('pz_gpu_note'); return { q: qLevel, soft: gpuSoft(), desc: SETTINGS.find((s) => s.id === 'gfx').desc() }; });
    await p.evaluate(() => { doAct('start'); hideOv(); loadLevel(0); hideOv(); });
    await p.waitForTimeout(4200);
    const after = await p.evaluate(() => ({ coach: (document.getElementById('coach') || {}).textContent || '', mark: localStorage.getItem('pz_gpu_note') }));
    await ctx.close();
    return { boot, note: /аппаратное ускорение/.test(after.coach), mark: after.mark };
  };
  const soft = await run(FAULT !== 'gpunote'), hard = await run(false);
  const ok = soft.boot.q === 4 && soft.note && soft.mark === '1' && /аппаратное ускорение/.test(soft.boot.desc)
    && hard.boot.q === 0 && !hard.note && !hard.mark;
  check('программный рендер: старт с q4, подсказка про аппаратное ускорение один раз; с видеокартой — нет (@app-perf-gpu-note)', ok, JSON.stringify({ soft, hard }));
}

{
  const result = await page.evaluate(() => {
    loadLevel(8); hideOv();
    const mirrors=opt.mirrors;
    opt.mirrors=false;
    const draw=()=>renderDue(1/60);
    const settle=()=>{ for(let i=0;i<180;i++) draw(); };
    settle();
    const still=Array.from({length:600},draw).filter(Boolean).length;
    const failures=[];
    const wake=(name,change)=>{
      settle();
      if(draw()) draw();
      change();
      if(!draw()) failures.push(name);
    };
    for(const ev of ['pointerdown','pointermove','pointerup','pointercancel','wheel','keydown','keyup','resize','load'])
      wake(ev,()=>window.dispatchEvent(ev.startsWith('key') ? new KeyboardEvent(ev,{code:'Unidentified'}) : new Event(ev)));
    qStartGaps=null;
    const {state,imgDone}=carModel;
    carModel.state='failed'; carModel.imgDone=false;
    settle();
    if(Array.from({length:60},draw).filter(Boolean).length>5) failures.push('запасной кузов');
    Object.assign(carModel,{state,imgDone});
    opt.camMode=CAM_CHASE;
    updateCamera(1/60);
    wake('камера',()=>opt.camYaw+=.4);
    for(let i=0;i<24;i++){
      updateCamera(1/60);
      if(!draw()){ failures.push('камера в P'); break; }
    }
    for(let i=0;i<24;i++){
      car.steer+=.01;
      if(!draw()){ failures.push('руль в P'); break; }
    }
    camSm=null;
    updateCamera(1/60);
    wake('передача',()=>car.sel='R');
    wake('руль',()=>car.steer=.2);
    wake('метки',()=>opt.marks=!opt.marks);
    qApply(1);
    wake('качество при прежнем разрешении',()=>qApply(2));
    wake('свет',()=>car.blink='L');
    const active=()=>Array.from({length:240},draw).every(Boolean);
    const lights=active();
    car.blink=null; car.vel=.01;
    const moving=active();
    car.vel=0;
    opt.mirrors=true;
    for(const k of MIR_KINDS) delete mirBuf[k];
    const dirtyMirrors=active();
    opt.mirrors=false;
    startDemo(); const showing=!!demo && active(); stopDemo();
    loadLevel(29); hideOv(); const city=!!level.city && active();
    opt.mirrors=mirrors;
    return {still,failures,lights,moving,dirtyMirrors,showing,city};
  });
  const {still,failures,...active}=result;
  check('покой двора и пробуждение в ближайшем кадре (@render-perf-yard)',
    still>40 && still<=50 && !failures.length && Object.values(active).every(Boolean),JSON.stringify(result));
}

/* 8. Пауза: сцена под оверлеем перерисовывается ≤ 5 раз в секунду, ввод перерисовывает её сразу */
{
  const r = await page.evaluate((fault) => new Promise((res) => {
    if (fault === 'pauserender') renderDue = () => true;
    loadLevel(0); hideOv(); opt.camMode = CAM_CHASE; escAct();
    const P = window.__mp;
    setTimeout(() => { P.frames = 0;
      setTimeout(() => { const idle = P.frames; P.frames = 0;
        window.dispatchEvent(new PointerEvent('pointerdown'));
        requestAnimationFrame(() => requestAnimationFrame(() => { const poked = P.frames; const was = paused; doAct('resume'); hideOv();
          res({ idle, poked, paused: was }); })); }, 1000); }, 300);
  }), FAULT);
  check('пауза: сцена под оверлеем ≤ 7 перерисовок в секунду, ввод перерисовывает сразу (@app-perf-pause)',
    r.paused && r.idle <= 7 && r.idle >= 3 && r.poked >= 1, JSON.stringify(r));
}

/* 9. Регулятор качества (#342, #254): настоящий qTick на синтетических интервалах кадра — кадры игры его не
   зовут, пока идёт проверка. Прежний храповик держал первую просадку до перезагрузки, а на 30 Гц без нагрузки
   спускал картинку до q8 */
{
  const r = await page.evaluate((fault) => {
    let QT = qTick; qTick = function () {};
    if (fault === 'ratchet') { let gT = 0; QT = (rdt) => { if (opt.gfx === 'max') return; if (qCoolT > 0) { qCoolT -= rdt; return; }
      if (frameGap > 19) { qBadT += rdt; gT = 0; if (qBadT > 0.6 && qLevel < QUALITY.length - 1) { const step = frameGap > 60 ? 3 : frameGap > 35 ? 2 : 1, next = Math.min(QUALITY.length - 1, qLevel + step); qBest = Math.max(qBest, next); qApply(next); } }
      else if (frameGap < 17.5 && frameCost + simCost < 6) { gT += rdt; qBadT = 0; if (gT > 6 && qLevel > qBest) qApply(qLevel - 1); } else { qBadT = 0; gT = 0; } }; }
    if (fault === 'nogain') qDescKeep = () => true;
    if (fault === 'scenecool') qSceneChange = () => {};
    loadLevel(0); hideOv(); paused = false; opt.gfx = 'auto';
    const reset = () => { qApply(0); qBest = 0; qDesc = null; qProbe = null; qProbeHold = Q_PROBE_HOLD0; qProbeT = 0; qNoGainGap = 0; qCoolT = 0; qBadT = 0; };
    const run = (sec, gap, js) => { for (let t = 0; t < sec; t += 0.05) { frameGap = gap; frameCost = js; simCost = 0.2; QT(0.05); } };
    const out = {};
    reset(); run(1.0, 40, 3); out.dropTo = qLevel; run(27, 12, 3); out.recovered = qLevel; out.bestAfter = qBest;
    run(21.3, 12, 3); out.probing = qLevel; run(1.5, 30, 3); out.afterFail = qLevel; out.hold = qProbeHold;
    reset(); run(40, 33.3, 2); out.cap30 = qLevel; out.noGain = +qNoGainGap.toFixed(1);
    reset(); loadLevel(0); hideOv(); run(1.5, 80, 3); out.afterLoad = qLevel;
    qTick = QT; reset();
    return out;
  }, FAULT);
  check('регулятор: после просадки проба вверх через 20 с, неудачная — откат и ожидание вдвое (@app-perf-quality-recover)',
    r.dropTo === 2 && r.recovered === 1 && r.bestAfter === 1 && r.probing === 0 && r.afterFail === 1 && r.hold === 40, JSON.stringify(r));
  check('регулятор: потолок 30 кадров без нагрузки не мылит картинку — спуск без выигрыша возвращается к q0 (@app-perf-quality-nogain)',
    r.cap30 === 0 && r.noGain > 30, JSON.stringify({ cap30: r.cap30, noGain: r.noGain }));
  check('регулятор: после загрузки длинные интервалы без тяжёлой отрисовки не снижают качество (@app-perf-quality-scene)', r.afterLoad === 0, JSON.stringify({ afterLoad: r.afterLoad }));
}

/* 7. Событие perf: одно за сессию после 20 с езды, с рендерером и временем симуляции — без них по аналитике
   не узнать, у кого программный рендер и кто упирается в физику, а не в картинку */
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('pz_debug', 'an'); } catch (e) {} });
  const p = await ctx.newPage(), got = [];
  p.on('console', (m) => { const t = m.text(); if (t.startsWith('[an] perf')) got.push(m.args().length > 1 ? m.args()[1] : null); });
  await openGame(p, url + (url.includes('?') ? '&' : '?') + 'nocache=' + Date.now());
  await p.waitForFunction(() => typeof LEVELS !== 'undefined' && LEVELS.length > 0, null, { timeout: 30000 });
  await p.evaluate((fault) => { for (const k of ['trainer_seen', 'trainer_drive', 'trainer_hint', 'pz_offer']) localStorage.setItem(k, '1');
    if (fault === 'perfev') { const t = track; track = function (n, pr) { if (n === 'perf' && pr) { delete pr.gpu; delete pr.sim; } return t(n, pr); }; }
    doAct('start'); hideOv(); loadLevel(0); hideOv(); }, FAULT);
  await p.waitForTimeout(26000);
  const props = got.length && got[0] ? await got[0].jsonValue() : null;
  await ctx.close();
  const need = ['q', 'qb', 'js', 'sim', 'vw', 'vh', 'gpu', 'soft', 'li', 'sample_v', 'samples', 'insufficient'];
  const miss = props ? need.filter((k) => !(k in props)) : need;
  check('событие perf одно за сессию после 20 с езды, с рендерером, p95 и временем симуляции (@an-perf-sample)',
    got.length === 1 && miss.length === 0 && props.sample_v===2 && props.samples<200 && (props.insufficient ? !('fps' in props) : props.fps>0 && props.p95>=props.p50), JSON.stringify({ n: got.length, miss, props }));
}

if (errors.length) check('страница без исключений', false, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((x) => !x.ok);
console.log(JSON.stringify({ total: results.length, failed: failed.length, fault: FAULT, names: failed.map((x) => x.name) }));
process.exit(failed.length ? 1 : 0);
