import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const round = value => +value.toFixed(2);
const pct = (values, p) => values.length ? round([...values].sort((a,b) => a-b)[Math.ceil(values.length*p)-1]) : null;

export function summarizeDrive(expected, sample) {
  const { frames, errors } = sample;
  for (const key of ['mobile', 'lv', 'fp']) {
    if (expected[key] !== sample[key]) throw Error(key + ': ожидалось ' + expected[key] + ', получено ' + sample[key]);
  }
  if (errors.length || sample.hidden || !sample.loaded || !frames.length)
    throw Error('Замер непригоден: ' + JSON.stringify({ errors, hidden: sample.hidden, loaded: sample.loaded, n: frames.length }));
  const gaps = frames.map(({ t }, i) => t - (i ? frames[i-1].t : 0));
  const ms = frames.at(-1).t;
  const drawn = frames.filter(f => f.drawn).length;
  const moving = frames.filter(f => f.drawn && f.moved).length;
  const travel = gaps.filter((_, i) => frames[i].moved);
  const travelMs = travel.reduce((sum,t) => sum+t,0);
  if (!drawn || (expected.phase === 'idle' ? frames.some(f => f.moved) : !moving))
    throw Error('Неверное движение: ' + JSON.stringify({ phase: expected.phase, drawn, moving }));
  const over50 = gaps.filter(x => x > 50).length, over100 = gaps.filter(x => x > 100).length;
  return { ms: round(ms), raf: frames.length, drawn, moving, fps: round(frames.length*1000/ms),
    drawnFps: round(drawn*1000/ms), movingFps: round(moving*1000/ms),
    travelMs: round(travelMs), travelFps: travelMs ? round(moving*1000/travelMs) : null, travelP95: pct(travel, .95),
    p50: pct(gaps, .5), p95: pct(gaps, .95), max: round(Math.max(...gaps)), over50, over100,
    pct50: round(100*over50/gaps.length), pct100: round(100*over100/gaps.length) };
}

async function measure(browser, file, options) {
  const { mobile, lv, fp, w, h, dpr, cpu, phase, ms, settle, soft, traffic, q, fixed, profile, wait } = options;
  const ctx = await browser.newContext({ viewport: { width:w, height:h }, deviceScaleFactor:dpr, isMobile:mobile, hasTouch:mobile, serviceWorkers:'block' });
  try {
    await ctx.route(/^https?:/, route => route.abort());
    await ctx.addInitScript(soft => { window.GPU_SOFT_FORCE = soft; }, soft);
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.text().startsWith('[crash]')) errors.push(m.text()); });
    const cdp = options.engine==='webkit' ? null : await ctx.newCDPSession(page);
    if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate',{ rate:cpu });
    await page.goto(pathToFileURL(file).href);
    await page.waitForFunction(() => document.readyState==='complete' && cabinBake.state!=='loading' && mirBake.state!=='loading' && carModel.imgDone);
    await page.evaluate(({ lv, fp, q, fixed, profile, traffic, emptyExam }) => {
      if(traffic) opt.traffic=traffic;
      if(emptyExam && LEVELS[lv-1].examRoute) trafKey=()=>'off';
      window.__entry = performance.now();
      if (lv === 7) doAct('play');
      else {
        openLevel(lv-1,'pick');
        if (lv === 9) beginLesson(canGuide() ? 'guided' : 'cues','chain');
        if (paused) hideOv();
      }
      opt.camMode = fp ? CAM_FP : CAM_CHASE;
      if (q !== 'auto') {
        qApply(+q);
        qBest = qWorst = +q;
        qSceneChange();
        if (fixed) qCoolT = 1e9;
      }
      window.__ready = new Promise(resolve => requestAnimationFrame(() => resolve(performance.now()-window.__entry)));
      const costs = window.__costs = { sim:0, render:0, hud:0 };
      if (profile) {
        const timed = (key, fn) => function (...args) {
          const t = performance.now();
          try { return fn.apply(this,args); } finally { costs[key] += performance.now()-t; }
        };
        costs.audio = costs.obstacles = 0;
        emitObstacles = timed('obstacles',emitObstacles);
        emitObstaclesBehind = timed('obstacles',emitObstaclesBehind);
        initAudio = timed('audio',initAudio);
        simTick = timed('sim',simTick);
        render = timed('render',render);
        updateHUD = timed('hud',updateHUD);
      }
    }, options);
    const entryMs = await page.evaluate(() => window.__ready);
    await page.waitForTimeout(settle);
    const gear = async target => mobile ? page.locator('#tgear [data-gear="'+target+'"]').tap() : page.keyboard.press('Enter');
    const hold = async (action, key) => {
      if (!mobile) return page.keyboard.down(key);
      const box = await page.locator('#touchui [data-hold="'+action+'"]').boundingBox();
      await cdp.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}] });
    };
    if (phase === 'brake' || phase === 'arc' || wait) {
      await gear('D');
      if (phase === 'brake') {
        await page.waitForFunction(() => car.vel > .5);
        await page.waitForTimeout(1000);
      } else {
        const cue = pattern => page.locator('#coach .cm').filter({ hasText:pattern }).first().waitFor({ timeout:60000 });
        if (lv === 9) {
          if (!await page.evaluate(() => !!driveGuide)) throw Error('Для этой фазы нужен инструктор на № 9');
          await cue(/Нажми (R|Enter).*назад/);
          if (wait !== 'shift') await gear('R');
        }
        if (wait !== 'shift') await cue(/влево до упора/);
        if (wait === 'center') {
          await hold('left','ArrowLeft');
          await cue(/Отпусти стрелку/);
          if (mobile) await cdp.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
          else await page.keyboard.up('ArrowLeft');
          await cue(/Держи (0|X)/);
        }
        await page.waitForFunction(() => !car.vel);
      }
    }
    await page.evaluate(({ ms, phase }) => {
      const frames = [], costs = window.__costs;
      let hidden = document.hidden;
      document.addEventListener('visibilitychange', () => { hidden ||= document.hidden; });
      const loaded = document.readyState === 'complete' && cabinBake.state !== 'loading' && mirBake.state !== 'loading' && !!carModel.imgDone;
      window.__sample = new Promise((resolve, reject) => {
        const start = event => {
          const began = event ? event.timeStamp : performance.now();
          const queueMs = event ? Math.round((performance.now()-began)*100)/100 : null;
          const startQ = qLevel;
          let u=car.ru, v=car.rv, responseMs=null;
          for (const key in costs) costs[key] = 0;
          function tick() {
            const t = performance.now()-began;
            const moved = u !== car.ru || v !== car.rv;
            u=car.ru; v=car.rv;
            const drawn=facesFrame>0;
            frames.push({ t, drawn, moved });
            if (drawn && responseMs===null && (phase==='start' ? car.sel==='D' : phase==='arc' ? car.steer<0 : phase==='brake' && input.back)) responseMs=t;
            if (t < ms) return requestAnimationFrame(tick);
            resolve({ frames, hidden, loaded, mobile:MOB, lv:game.li+1, fp:opt.camMode===CAM_CHASE?false:opt.camMode===CAM_FP?true:null, startQ, q:qLevel,
              responseMs, queueMs, costs:{...costs}, mode:game.lesson.mode, actors:level.actors.length, mirrors:opt.mirrors,
              body:playerBody, gfx:opt.gfx, renderer:GPU_INFO.renderer, softDetected:gpuSoft(),
              trafficSetting:opt.traffic, trafficKey:trafKey(), flow:trafCount(),
              deviceDpr:devicePixelRatio, dpr:DPR, px:canvas.width+'x'+canvas.height, hits:game.hits });
          }
          requestAnimationFrame(tick);
        };
        if (phase==='idle') start();
        else addEventListener(MOB ? 'pointerdown' : 'keydown', start, {capture:true,once:true});
        setTimeout(() => reject(Error('Нет кадров после команды')),ms+8000);
      });
    }, { ms, phase });
    if (phase === 'start') await gear('D');
    if (phase === 'brake') await hold('back','Space');
    if (phase === 'arc') await hold('left','ArrowLeft');
    const sample = await page.evaluate(() => window.__sample);
    const metrics = summarizeDrive(options,{ ...sample, errors });
    const { frames, costs, ...scene } = sample;
    if (phase !== 'idle' && scene.responseMs===null) throw Error('Нет отклика на команду ' + phase);
    if (profile) for (const key in costs) metrics[key] = round(costs[key]/(key==='audio' ? 1 : frames.length));
    return { ...scene, ...metrics, entryMs:round(entryMs), responseMs:scene.responseMs===null ? null : round(scene.responseMs) };
  } finally { await ctx.close(); }
}

export async function driveBench({ chromium, root, sceneOf }) {
  const env = process.env, mobile = env.MOBILE==='1', gpu=env.GPU!=='0';
  const fixed = env.FORCE_Q !== undefined;
  const levels = (env.FORCE_Q ?? env.START_Q ?? 'auto').split(',');
  const phase = env.PHASE || 'start';
  const engine=env.BROWSER||'chromium', cpu=+(env.CPU||(engine==='webkit'?1:3));
  if(!['chromium','webkit'].includes(engine) || (engine==='webkit' && (!gpu || cpu!==1 || (mobile && !['start','idle'].includes(phase)) || env.WAIT==='center')))
    throw Error('WebKit поддерживает обычную скорость CPU и GPU, на телефоне только старт и ожидание без удержания');
  if(env.TRAFFIC && !['off','calm','normal','dense','heavy'].includes(env.TRAFFIC)) throw Error('Неизвестная плотность потока');
  const options = { engine, emptyExam:env.EMPTY_EXAM==='1', mobile, gpu, cpu, soft:env.SOFT==='1', profile:env.PROFILE==='1', fixed, phase, wait:env.WAIT||'',
    w:+(env.W||(mobile?667:1536)), h:+(env.H||(mobile?375:864)), dpr:+(env.DPR||(mobile?2:1.25)),
    ms:+(env.MS||3300), settle:+(env.SETTLE||500), traffic:env.TRAFFIC||'' };
  const builds = env.BASE ? [['base',path.resolve(env.BASE)]] : [];
  builds.push(['work',path.resolve(env.FILE || path.join(root,'index.html'))]);
  const browser = engine==='webkit'
    ? await createRequire(path.resolve(env.PW_WEBKIT||env.PW_DIR||'/tmp/pw','package.json'))('playwright-core').webkit.launch()
    : await chromium.launch({ executablePath:env.BIN, args:gpu?[]:['--disable-gpu','--disable-gpu-compositing'] });
  try {
    for (const scene of (env.SCENES||'L7c,L9c,L30c').split(',')) {
      const { lv, fp } = sceneOf(scene);
      if (!lv || !['start','arc','brake','idle'].includes(phase) || (phase==='arc' && ![7,9].includes(lv)))
        throw Error('Ожидается L<номер>c или L<номер>f, для дуги выбери № 7 или № 9');
      if (options.wait && (phase!=='idle' || ![7,9].includes(lv) || !['shift','turn','center'].includes(options.wait) || (lv===7 && options.wait==='shift')))
        throw Error('WAIT=turn|center доступно в PHASE=idle на № 7 и 9, WAIT=shift только на № 9');
      for (let pair=1; pair<=+(env.PAIRS||1); pair++) {
        const cases = levels.flatMap(q => builds.map(([build,file]) => ({ q, build, file })));
        for (const { q, build, file } of pair%2 ? cases : cases.reverse()) {
          if (q!=='auto' && !/^[0-8]$/.test(q)) throw Error('Неверная ступень: '+q);
          const result = await measure(browser,file,{...options, lv, fp, q});
          console.log(JSON.stringify({ build, scene, pair, browser:browser.version(), ...options, requestedQ:q, ...result }));
        }
      }
    }
  } finally { await browser.close(); }
}
