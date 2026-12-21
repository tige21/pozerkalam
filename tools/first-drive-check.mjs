import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const { chromium } = createRequire(path.resolve(process.env.PW_DIR || '/tmp/pw', 'package.json'))('playwright-core');
const browser = await chromium.launch({executablePath:process.env.PW_CHROME || undefined});
const url = 'https://game.test/play/';
const html = readFileSync(new URL('../index.html',import.meta.url),'utf8')
  .replace('</head>','<script defer src="/rb/script.js"></script></head>');
const errors = [];
let failures = 0;

async function start(width=844, saved={}, level=null){
  const mobile = width < 1000;
  const page = await browser.newPage({viewport:{width,height:mobile ? (width===568 ? 320 : 390) : 720},
    isMobile:mobile, hasTouch:mobile});
  page.setDefaultTimeout(4000);
  page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/*', r=>{
    if(r.request().url()===url) return r.fulfill({contentType:'text/html',body:html});
    if(r.request().url()==='https://game.test/rb/script.js')
      return r.fulfill({contentType:'application/javascript',body:'window.rybbit={event:(name,props)=>goals.push({name,...props})}'});
    return r.abort();
  });
  await page.addInitScript(data=>{
    Object.entries(data).forEach(([k,v])=>localStorage.setItem(k,v));
    window.goals=[];
  }, saved);
  await page.goto(url);
  if(level===null) await page.locator('[data-act="play"]').click();
  else await page.evaluate(i=>openLevel(i,'pick'),level);
  await page.waitForTimeout(420);
  return page;
}

async function check(name, run){
  try {
    await run();
    console.log('ok',name);
  } catch(e) {
    failures++;
    console.error('ПРОВАЛ',name,e.message.slice(0,320));
  } finally {
    for(const ctx of browser.contexts()) await ctx.close();
  }
}

const skip='#coach .drive-skip';
const gear='#tgear [data-gear="D"]';
await check('старт с помощью (@app-first-drive-start)',async()=>{
  const p=await start();
  assert.deepEqual(await p.evaluate(()=>[game.li,paused,car.sel,!!document.querySelector('#thelp.on')]),[6,false,'P',false]);
  assert.match(await p.locator('#coach').innerText(),/нажми D/i);
  assert.equal(await p.locator(gear+'.drive-cue').count(),1);
  await p.locator(gear).tap();
  await p.waitForFunction(()=>car.sel==='D' && game.moved && !input.back);
});

await check('вернувшийся игрок и другой уровень (@app-first-drive-scope)',async()=>{
  for(const [saved,i] of [[{trainer_runs:'1'},null],[{trainer_seen:'1'},null],[{trainer_last:'7 · Заезд в карман под 45°'},null],
    [{trainer_progress:'{"другой уровень":{"n":1}}'},null],[{pz_auth:'{}'},null],
    [{trainer_sound:'0'},null],[{pz_grand:'0'},null],[{},0]]){
    const p=await start(844,saved,i);
    assert.equal(await p.locator(skip).count(),0);
    assert.equal(await p.evaluate(()=>{ selectGear('D'); return car.sel; }),'P');
    await p.context().close();
  }
});

await check('отказ от помощи (@app-first-drive-skip)',async()=>{
  const p=await start();
  assert.ok(await p.locator(skip).isVisible());
  await p.locator(skip).tap();
  await p.locator(gear).tap();
  assert.equal(await p.evaluate(()=>car.sel),'P');
  await p.keyboard.press('r');
  assert.equal(await p.locator(skip+', .drive-cue').count(),0);
});

async function lesson(width){
  const p=await start(width);
  await p.evaluate(()=>{ window.frame=()=>{}; });
  await p.waitForTimeout(120);
  const mobile=width<1000;
  async function advance(seconds){
    return p.evaluate(s=>{
      for(let i=0;i<Math.round(s*60);i++) simTick(1/60);
      updateHUD();
      return {u:bodyPos().u,angle:deg(car.th),steer:car.steer,v:car.vel,parked:game.parked,done:game.done,
        hits:game.hits,goal:goalPoseOk(),sel:car.sel,coach:$('coach').innerText,brake:!!input.back};
    }, seconds);
  }
  async function hold(action,seconds){
    const button=p.locator('[data-hold="'+action+'"]');
    const key={left:'ArrowLeft',center:'x',back:'Space'}[action];
    if(mobile) await button.dispatchEvent('pointerdown',{pointerId:1});
    else await p.keyboard.down(key);
    const before=await advance(seconds);
    if(mobile) await button.dispatchEvent('pointerup',{pointerId:1});
    else await p.keyboard.up(key);
    return before;
  }
  if(mobile) await p.locator(gear).tap();
  else await p.keyboard.press('Enter');
  return {p,advance,hold};
}

await check('инструктор ждёт поворота и выравнивания (@app-first-drive-turn)',async()=>{
  const {p,advance,hold}=await lesson(844);
  const a=await advance(12);
  assert.ok(Math.abs(a.u+3.1)<0.14 && a.v===0 && a.steer===0 && !a.brake,JSON.stringify(a));
  assert.match(a.coach,/влево/i);
  await p.evaluate(()=>doAct('pause'));
  assert.equal((await advance(2)).u,a.u);
  await p.evaluate(()=>doAct('resume'));
  assert.equal((await advance(1)).u,a.u);
  const partial=await hold('left',0.15);
  assert.ok(partial.steer<0 && partial.v===0);
  await hold('left',2);
  const b=await advance(8);
  assert.ok(Math.abs(b.angle-45)<1 && b.v===0 && b.steer<0 && !b.parked,JSON.stringify(b));
  assert.match(b.coach,/руль|выпрям/i);
  assert.equal((await advance(3)).angle,b.angle);
});

async function driveToFinish(width){
  const {p,advance,hold}=await lesson(width);
  await advance(10);
  await hold('left',1.8);
  await advance(6);
  await hold('center',1);
  let pose;
  for(let i=0;i<100;i++){
    pose=await advance(0.1);
    if(pose.goal) break;
  }
  assert.ok(pose.goal && !pose.parked && !pose.done && pose.v>0,JSON.stringify(pose));
  assert.match(pose.coach,/тормоз/i);
  await advance(0.7);
  await hold('back',0.15);
  const stopped=await advance(1);
  assert.ok(stopped.parked && stopped.goal && !stopped.done && !stopped.brake && stopped.hits===0,JSON.stringify(stopped));
  assert.equal(await p.evaluate(()=>progPassed(level.def.name)),false);
  if(width<1000) await p.locator('#coach .cfin').tap();
  else await p.keyboard.press('y');
  assert.deepEqual(await p.evaluate(()=>[game.done,progOf(level.def.name)?.n,nextLevel(game.li)+1]),[true,1,10]);
  return p;
}

await check('ручная парковка на телефоне и ПК (@app-first-drive-finish)',async()=>{
  for(const w of [568,844,1280]){
    const p=await driveToFinish(w);
    await p.locator('[data-act="next"]').click();
    assert.equal(await p.evaluate(()=>game.li),9);
    assert.equal(await p.locator(skip+', .drive-cue').count(),0);
    await p.context().close();
  }
});

await check('перезапуск и выход из обучения (@app-first-drive-restart)',async()=>{
  const {p,advance}=await lesson(844);
  await advance(10);
  await p.keyboard.press('r');
  assert.equal((await advance(0.2)).sel,'P');
  assert.ok(await p.locator(skip).isVisible());
  await p.evaluate(()=>startDemo());
  await advance(0.2);
  assert.equal(await p.locator(skip+', .drive-cue').count(),0);
  await p.evaluate(()=>openLevel(0,'pick'));
  await advance(0.2);
  assert.equal(await p.locator(skip+', .drive-cue').count(),0);
});

await check('без тормоза зачёта нет (@app-first-drive-brake)',async()=>{
  const {p,advance,hold}=await lesson(844);
  await advance(10);
  await hold('left',2);
  await advance(6);
  await hold('center',1);
  const a=await advance(20);
  assert.ok(!a.parked && !a.done && !a.hits,JSON.stringify(a));
  assert.match(a.coach,/заново/i);
  await p.keyboard.press('y');
  assert.equal(await p.evaluate(()=>progPassed(level.def.name)),false);
  await p.keyboard.press('r');
  assert.equal((await advance(0.1)).sel,'P');
});


const events=(p,name)=>p.evaluate(n=>goals.filter(e=>e.name===n),name);
await check('события учебного заезда (@an-first-drive-steps)',async()=>{
  const p=await driveToFinish(844);
  assert.deepEqual((await events(p,'level_start')).map(e=>[e.li,e.assist]),[[7,1]]);
  assert.deepEqual(await events(p,'first_drive_step'),
    ['move','at_turn','turn','straight','brake','parked'].map(step=>({name:'first_drive_step',li:7,assist:1,step})));
  assert.deepEqual((await events(p,'level_win')).map(e=>[e.li,e.assist,e.demo]),[[7,1,0]]);
  await p.locator('[data-act="next"]').click();
  assert.ok(!('assist' in (await events(p,'level_start')).at(-1)));
});

await check('пауза, повтор и показ (@an-first-drive-retry)',async()=>{
  const {p,advance}=await lesson(844);
  await advance(10);
  await p.evaluate(()=>{doAct('pause');doAct('resume');});
  await advance(1);
  await p.keyboard.press('r');
  await p.locator(gear).tap();
  await advance(2);
  await p.evaluate(()=>startDemo());
  await advance(45);
  assert.deepEqual((await events(p,'level_start')).map(e=>[e.via,e.assist]),[['play',1],['again',1]]);
  assert.deepEqual((await events(p,'first_drive_step')).map(e=>e.step),['move','at_turn','move']);
  const wins=await events(p,'level_win');
  assert.equal(wins.length,1);
  assert.equal(wins[0].demo,1);
  assert.ok(!('assist' in wins[0]));
});

async function learnParking(p){
  await p.addScriptTag({path:fileURLToPath(new URL('../learner.js',import.meta.url))});
  return p.evaluate(()=>{
    const cards=new Map();
    let readCard;
    const timer=window.setInterval;
    window.setInterval=fn=>{readCard=fn; return -1;};
    const stop=learnerStart();
    window.setInterval=timer;
    for(let i=0;i<600&&!game.done;i++){
      updateHUD();
      const label=$('coach').querySelector('.cm'), goal=$('coach').querySelector('.cg');
      if(goal && curPhase?.goal?.metric && !cards.has(label.innerText)){
        cards.set(label.innerText,{text:label.innerText,goal:goal.innerText,overflow:label.scrollWidth-label.clientWidth});
      }
      readCard();
      for(let j=0;j<6;j++) simTick(1/60);
    }
    stop();
    return [...cards.values()];
  });
}

await check('самостоятельная попытка после отказа (@an-first-drive-skip)',async()=>{
  const p=await start();
  await p.locator(skip).tap();
  await learnParking(p);
  const steps=await events(p,'first_drive_step');
  assert.deepEqual(steps.shift(),{name:'first_drive_step',li:7,step:'skip',assist:1});
  assert.deepEqual(steps.map(e=>e.step),['move','at_turn','turn','straight','brake','parked']);
  assert.ok(steps.every(e=>e.assist===0));
  assert.deepEqual((await events(p,'level_win')).map(e=>[e.assist,e.demo]),[[0,0]]);
  await p.reload();
  assert.equal((await events(p,'level_start')).length,0);
  await p.evaluate(()=>openLevel(6,'pick'));
  assert.equal((await events(p,'level_start'))[0].assist,0);
  assert.equal(await p.locator(skip).count(),0);
});


const button=act=>'#overlay [data-act="'+act+'"]';
async function refresh(p,ticks=1){
  return p.evaluate(n=>{
    for(let i=0;i<n;i++) simTick(1/60);
    updateHUD();
    const label=$('coach').querySelector('.cm');
    return {text:label.innerText,gear:car.sel,clipped:label.scrollWidth>label.clientWidth+1};
  },ticks);
}
await check('выбор повтора и аналитика (@app-drive-repeat-choice)',async()=>{
  for(const guided of [true,false]){
    const p=await driveToFinish(568);
    const box=p.locator('#overlay');
    assert.match(await box.innerText(),/Повторить с инструктором/);
    assert.match(await box.innerText(),/Попробовать самому/);
    for(const act of ['again','guided-again','next','pick']){
      const b=await p.locator(button(act)).boundingBox();
      assert.ok(b && b.y>=0 && b.y+b.height<=320 && b.x>=0 && b.x+b.width<=568,act+JSON.stringify(b));
    }
    await p.locator(button(guided?'guided-again':'again')).tap();
    assert.equal((await refresh(p)).gear,'P');
    assert.equal(await p.locator(skip).isVisible(),guided);
    await p.locator(gear).tap();
    assert.equal((await refresh(p)).gear,guided?'D':'P');
    assert.deepEqual((await events(p,'level_start')).map(e=>[e.via,e.assist]),[['play',1],['again',+guided]]);
    assert.equal(await p.evaluate(()=>progOf(level.def.name).n),1);
    await p.context().close();
  }
});

const brake='[data-hold="back"]';
const reverse='#tgear [data-gear="R"]';
async function touchControls(p){
  const cdp=await p.context().newCDPSession(p);
  return async (...selectors)=>{
    const touchPoints=[];
    for(const s of selectors){
      const b=await p.locator(s).boundingBox();
      touchPoints.push({id:touchPoints.length,x:b.x+b.width/2,y:b.y+b.height/2});
    }
    await cdp.send('Input.dispatchTouchEvent',{type:selectors.length?'touchStart':'touchEnd',touchPoints});
  };
}
async function promptFits(p,pattern,ticks=1){
  const s=await refresh(p,ticks);
  assert.match(s.text,pattern);
  assert.equal(s.clipped,false,s.text);
  return s.gear;
}
await check('старт с двумя пальцами (@app-drive-start-touch)',async()=>{
  for(const w of [568,667,844,932]){
    for(const repeat of [true,false]){
      const p=await driveToFinish(w);
      const touch=await touchControls(p);
      const target=repeat?'D':'R', selector=repeat?gear:reverse;
      await p.locator(button(repeat?'again':'next')).tap();
      assert.equal(await promptFits(p,/держи тормоз/i),'P');
      const readStyle=()=>p.locator('#coach .cm').evaluate(el=>{
        const {fontSize,fontWeight,textShadow}=getComputedStyle(el);
        return {fontSize,fontWeight,textShadow};
      });
      const before=await readStyle();
      assert.ok(await p.locator(brake+'.shift-cue').isVisible());
      await p.locator(selector).tap();
      assert.equal(await promptFits(p,/тормоз/i),'P');
      await touch(brake);
      await promptFits(p,new RegExp('вторым пальцем.*'+target,'i'));
      assert.ok(await p.locator(selector+'.shift-cue').isVisible());
      await touch();
      await promptFits(p,/тормоз/i);
      assert.ok(await p.locator(brake+'.shift-cue').isVisible());
      await touch(brake);
      await touch(brake,selector);
      assert.equal(await promptFits(p,/отпусти тормоз/i),target);
      await touch();
      assert.equal(await promptFits(p,repeat?/прямо|карман/i:/назад/i,65),target);
      assert.deepEqual(await readStyle(),before);
      assert.equal(await p.locator('.shift-cue').count(),0);
      assert.ok(await p.evaluate(dir=>dir*car.vel>0,repeat?1:-1));
      if(repeat){
        const turn=await refresh(p,435);
        assert.match(turn.text,/влево/i);
        assert.equal(turn.clipped,false);
        await p.locator('#coach .cm').tap();
        await refresh(p);
        assert.match(await p.locator('#coach.open .cm').innerText(),/полный руль влево/i);
      }
      if(!repeat) assert.ok(await p.evaluate(()=>{
        const c=document.createElement('canvas').getContext('2d');
        c.font='10px ui-sans-serif,system-ui';
        const text=mirrorLabel('center');
        return /смотри/i.test(text) && c.measureText(text).width+12<=mirrorRects().center.w;
      }),'подпись салонного зеркала вышла за край на '+w);
      await p.context().close();
    }
  }
});
await check('команда поворота и ориентир на телефоне (@app-drive-turn-touch)',async()=>{
  for(const w of [568,667,844,932]){
    const p=await driveToFinish(w);
    await p.locator(button('again')).tap();
    const cards=await learnParking(p);
    assert.ok(cards.some(c=>/влево/i.test(c.text) && /20°/.test(c.goal)),JSON.stringify(cards));
    assert.ok(cards.some(c=>/прямо/i.test(c.text) && /м/.test(c.goal)),JSON.stringify(cards));
    assert.ok(cards.every(c=>c.overflow<=1),w+' '+JSON.stringify(cards));
    await p.context().close();
  }
});
await check('пробел и Enter на № 10 (@app-drive-start-keys)',async()=>{
  const p=await driveToFinish(1280);
  await p.keyboard.press('n');
  assert.equal(await promptFits(p,/держи пробел/i),'P');
  const badge=p.locator('#coach .cgear');
  assert.equal(await badge.count(),0,'до включения R выглядит как клавиша повтора');
  assert.match(await p.locator('#coach .cm').innerText(),/назад|задний ход/i);
  await p.keyboard.down('Space');
  await promptFits(p,/дважды.*Enter/i);
  await p.keyboard.press('Enter');
  assert.equal(await promptFits(p,/ещё раз.*Enter/i),'D');
  assert.equal(await badge.count(),0);
  await p.keyboard.press('Enter');
  assert.equal(await promptFits(p,/отпусти (пробел|тормоз)/i),'R');
  assert.equal(await badge.innerText(),'R');
  await p.keyboard.up('Space');
  await promptFits(p,/назад/i,65);
  assert.ok(await p.evaluate(()=>car.vel<0));
});
await check('границы подсказки старта (@app-drive-start-scope)',async()=>{
  const p=await start(568);
  await p.locator(skip).tap();
  const cue=p.locator('.shift-cue');
  for(const [act,count] of [['pause',0],['resume',1],['demo',0],['other',0]]){
    await p.evaluate(a=>a==='other'?openLevel(0,'pick'):a==='demo'?startDemo():doAct(a),act);
    await refresh(p);
    assert.equal(await cue.count(),count,act);
  }
  await p.reload();
  await p.evaluate(()=>openLevel(6,'pick'));
  await refresh(p);
  assert.equal(await cue.count(),0);
});

await check('виден прогресс удержания (@app-drive-wheel-progress)',async()=>{
  const {p,advance,hold}=await lesson(568);
  const bar=()=>p.locator('#coach .cm').evaluate(el=>{
    const css=getComputedStyle(el,'::after');
    return css.content==='none'?null:parseFloat(css.getPropertyValue('--hold'));
  });
  await advance(10);
  await hold('left',0.6);
  const first=await bar();
  assert.ok(first>20 && first<60,'полоса при частичном повороте '+first);
  await hold('left',0.45);
  assert.ok(await bar()>first);
  await hold('left',1);
  await advance(6);
  await hold('center',0.4);
  assert.ok(await bar()>20);
  await hold('center',0.7);
  assert.equal(await bar(),null);
});

await check('направление и пробел на ПК (@app-drive-desktop-prompts)',async()=>{
  const {p,advance,hold}=await lesson(1280);
  assert.match((await advance(10)).coach,/влево/i);
  assert.doesNotMatch(await p.locator('#angVal').innerText(),/вправо/);
  await hold('left',2);
  await advance(6);
  await hold('center',1);
  assert.match((await advance(0.5)).coach,/пробел/i);
  assert.match((await advance(12)).coach,/тормоз.*R/i);
  await p.keyboard.press('r');
  await refresh(p);
  await p.locator(skip).click();
  assert.match(await p.locator('#angVal').innerText(),/вправо/);
});

await browser.close();
assert.deepEqual(errors,[]);
if(failures) process.exitCode=1;
