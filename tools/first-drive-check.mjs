import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const webkit=process.env.DRIVE_WEBKIT==='1';
const pwRoot=(webkit && process.env.PW_WEBKIT) || process.env.PW_DIR || '/tmp/pw';
const pw=createRequire(path.resolve(pwRoot,'package.json'))('playwright-core');
const browser=await (webkit ? pw.webkit.launch() : pw.chromium.launch({executablePath:process.env.PW_CHROME || undefined}));
const url = 'https://game.test/play/';
const html = readFileSync(new URL('../index.html',import.meta.url),'utf8')
  .replace('</head>','<script defer src="/rb/script.js"></script></head>');
const errors = [];
let failures = 0;

async function start(width=844, saved={}, level=null, premium=false){
  const mobile = width < 1000;
  const ctx=await browser.newContext({viewport:{width,height:mobile ? (width===568 ? 320 : width===667 ? 375 : 390) : 720},
    isMobile:mobile, hasTouch:mobile});
  const page=await ctx.newPage();
  page.setDefaultTimeout(4000);
  page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/*', r=>{
    if(r.request().url()===url) return r.fulfill({contentType:'text/html',body:html});
    if(r.request().url()==='https://game.test/rb/script.js')
      return r.fulfill({contentType:'application/javascript',body:'window.rybbit={event:(name,props)=>goals.push({name,...props})}'});
    return r.abort();
  });
  if(premium) await page.addInitScript(()=>{ window.AUTH_PROVIDERS=['vk','yandex']; window.PREMIUM_WEB=true; });
  await page.addInitScript(data=>{
    Object.entries(data).forEach(([k,v])=>localStorage.setItem(k,v));
    window.goals=[];
  }, saved);
  await page.goto(url);
  if(level==='after-ticket'){
    const tap=act=>page.locator('[data-act="'+act+'"]').tap();
    await tap('menu:pdd');
    if(await page.locator('[data-act="pdd:topics"]').isVisible())await tap('pdd:topics');
    await tap('pdd:priority');
    await tap('pdd:pick:yield');
    await page.locator('#pddDrive').tap();
    await page.evaluate(()=>pddPause());
    assert.equal(await page.locator('[data-act="menu:training"]').count(),0);
    await tap('pdd:exit');
    await tap('back');
    level=null;
  }
  if(level===null) await page.locator('[data-act="play"]').click();
  else await page.evaluate(i=>openLevel(i,'pick'),level);
  await page.waitForTimeout(420);
  return page;
}

async function check(name, run){
  if(process.env.DRIVE_CHECK && !new RegExp(process.env.DRIVE_CHECK).test(name)) return;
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
async function skipIntro(p){
  await p.locator('#pauseBtn').tap();
  await p.locator('[data-act="unguided"]').tap();
}
const gear='#tgear [data-gear="D"]';
await check('первый заезд не прерывается предложением (@app-novice-premium-quiet)',async()=>{
  for(const w of [568,1280]){
    const p=await start(w,{},null,true);
    await p.evaluate(()=>{ menuGo('pause'); doAct('resume'); win(); });
    assert.equal(await p.locator('.paywall,[data-prompt]').count(),0);
    assert.equal(await p.locator('.acctslot .acctbtns').count(),1);
    await p.evaluate(()=>menuGo('main'));
    assert.equal(await p.locator('[data-prompt="menu_first"]').count(),1);
    await p.locator('[data-act="premium-hide"]').click();
    assert.equal(await p.locator('[data-prompt]').count(),0);
  }
});

await check('старт с помощью (@app-first-drive-start)',async()=>{
  const lines=await start(568,{trainer_guides:'1',trainer_trails:'1',trainer_refs:'2'});
  assert.deepEqual(await lines.evaluate(()=>{
    let drawn=0;
    const prev=[drawRefs,drawTrails,drawIdealPath,drawGuides];
    drawRefs=drawTrails=drawIdealPath=drawGuides=()=>drawn++;
    render(.016);
    const first=drawn;
    leaveLesson(true);render(.016);
    [drawRefs,drawTrails,drawIdealPath,drawGuides]=prev;
    return [first,drawn>first,opt.refs,opt.guides,opt.trails];
  }),[0,true,2,true,true]);
  await lines.context().close();
  const after=await start(568,{},'after-ticket');
  assert.equal(await after.locator(gear+'.drive-cue').count(),1);
  assert.equal(await after.locator('.tdrive .drive-cue').count(),0);
  await after.context().close();
  const p=await start();
  assert.deepEqual(await p.evaluate(()=>[game.li,paused,car.sel,!!document.querySelector('#thelp.on')]),[6,false,'P',false]);
  assert.match(await p.locator('#coach').innerText(),/нажми D/i);
  assert.equal(await p.locator(gear+'.drive-cue').count(),1);
  await p.locator(gear).tap({position:{x:3,y:3}});
  await p.waitForFunction(()=>car.sel==='D' && game.moved && !input.back);
});

await check('вернувшийся игрок и другой уровень (@app-first-drive-scope)',async()=>{
  for(const [saved,i,guided] of [
    [{trainer_runs:'1'},null,false],[{trainer_drive:'1'},null,false],
    [{trainer_progress:'{"другой уровень":{"n":1}}'},null,false],[{},0,false],
    [{pz_first_visit:'1',pz_pdd_1_guest:'1'},null,true],[{trainer_sound:'0'},null,true],
    [{trainer_last:'7 · Заезд в карман под 45°'},null,true],[{pz_auth:'{}',pz_grand:'0'},6,true]
  ]){
    const p=await start(844,saved,i);
    assert.equal(await p.evaluate(()=>!!driveGuide),guided,JSON.stringify(saved));
    assert.equal(await p.evaluate(()=>{ selectGear('D'); return car.sel; }),'D');
    await p.context().close();
  }
  const p=await start(568);
  await p.reload();
  await p.locator('[data-act="menu:levels"]').tap();
  await p.locator('[data-path="6"]').tap();
  assert.equal(await p.evaluate(()=>driveGuide),'ready');
  await p.reload();
  await p.locator('[data-act="play"]').tap();
  assert.equal(await p.evaluate(()=>driveGuide),'ready');
});

await check('отказ от помощи (@app-first-drive-skip)',async()=>{
  const p=await start();
  assert.equal(await p.locator(skip).count(),0);
  await skipIntro(p);
  await p.locator(gear).tap();
  assert.equal(await p.evaluate(()=>car.sel),'D');
  await p.keyboard.press('r');
  assert.equal(await p.locator(skip+', .drive-cue').count(),0);
  await p.reload();
  await p.locator('[data-act="play"]').tap();
  assert.equal(await p.evaluate(()=>driveGuide),'');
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

await check('инструктор объясняет выбор кнопки (@app-shift-feedback)',async()=>{
  for(const width of [568,844]){
    const p=await stoppedClock(width);
    const tap=async sel=>{await p.locator(sel).tap();await p.evaluate(()=>advance(.04))};
    const expectCue=async (text,cue)=>{
      const feedback=await p.evaluate(()=>{
        const el=$('coach').querySelector('.cm'),r=el.getBoundingClientRect();
        const keys=[...document.querySelectorAll('#touchui .drive-cue')];
        return {text:el.innerText,keys:keys.map(k=>k.dataset.hold||k.dataset.gear),
          fits:r.x>=0 && r.right<=innerWidth && r.y>=0 && r.bottom<=innerHeight &&
            el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1};
      });
      assert.match(feedback.text,text);
      assert.deepEqual(feedback.keys,cue?[cue]:[]);
      assert.ok(feedback.fits,feedback.text);
    };
    for(const [sel,reason] of [
      ['[data-gear=R]',/R.*назад.*вперёд.*нажми D/i],
      ['[data-gear=N]',/N.*нейтрал.*нажми D/i],
      ['[data-gear=P]',/P.*стои.*нажми D/i],
      ['[data-hold=fwd]',/газ.*P.*нажми D/i],
      ['[data-hold=back]',/тормоз.*нажми D/i]
    ]){
      await tap('#touchui '+sel);
      await expectCue(reason,'D');
      assert.deepEqual(await p.evaluate(()=>[car.sel,car.vel,car.steer,car.hand,driveGuide]),['P',0,0,false,'ready']);
    }
    for(const [key,reason] of [['ArrowLeft',/рул.*нажми D/i],['j',/ручник.*нажми D/i],['e',/поворотник.*нажми D/i]]){
      await p.keyboard.press(key);
      await p.evaluate(()=>advance(.04));
      await expectCue(reason,'D');
    }
    await tap(gear);await expectCue(/едем/i,null);
    await p.evaluate(()=>advance(1));
    await tap('[data-hold=right]');await expectCue(/вправо.*прямо/i,null);
    await tap('#pauseBtn');await tap('[data-act="resume"]');
    await tap('[data-hold=left]');await expectCue(/рул.*ГАЗ/i,'fwd');
    await tap('[data-hold=fwd]');await p.evaluate(()=>advance(12));
    await tap('[data-hold=right]');await expectCue(/вправо.*влево.*◀/i,'left');
    await tap('[data-hold=center]');await expectCue(/0.*выпрям.*◀/i,'left');
    await p.keyboard.press('j');await p.evaluate(()=>advance(.04));await expectCue(/ручник.*◀/i,'left');
    await tap('#tgear [data-gear=P]');await expectCue(/инструктор.*держи ◀/i,'left');
    await p.evaluate(()=>{holdInput('left');advance(2);input.left=false;advance(7)});
    await tap('[data-hold=left]');await expectCue(/влево.*прямо.*0/i,'center');
    await p.evaluate(()=>{holdInput('center');advance(1);input.center=false;for(let i=0;i<140 && !goalPoseOk();i++)advance(.1)});
    await tap('[data-hold=fwd]');await expectCue(/газ.*тормоз/i,'back');
    await tap('[data-hold=back]');await p.evaluate(()=>advance(1));
    assert.deepEqual(await p.evaluate(()=>[game.parked,game.hits]),[true,0]);
    await p.context().close();
  }
});

await check('возврат подсказки тормоза после ошибки (@app-shift-feedback)',async()=>{
  const p=await start(568,{trainer_brake_start:'1'});
  const pedal=p.locator('[data-hold="back"]');
  await pedal.dispatchEvent('pointerdown',{pointerId:72});
  await p.locator('#tgear [data-gear=R]').tap();
  assert.match((await refresh(p)).text,/назад.*нажми D/i);
  await pedal.dispatchEvent('pointerup',{pointerId:72});
  assert.match((await refresh(p)).text,/держи тормоз/i);
  assert.equal(await p.locator('[data-hold="back"].drive-cue').count(),1);
  assert.equal(await p.evaluate(()=>car.sel),'P');
});

await check('подсказки без звука (@app-shift-silent)',async()=>{
  for(const w of [568,667,844]){
    const {p,advance,hold}=await lesson(w);
    const command=async(re,control)=>{
      const state=await advance(.03);
      const ui=await p.evaluate(()=>{
        const label=$('coach').querySelector('.cm'),b=label.getBoundingClientRect();
        const keys=[...document.querySelectorAll('#touchui .drive-cue')];
        return [opt.sound,keys.map(k=>k.dataset.hold||k.dataset.gear),
          b.left>=0 && b.right<=innerWidth && b.bottom<=innerHeight && label.scrollWidth<=label.clientWidth+1];
      });
      assert.match(state.coach,re);
      assert.deepEqual(ui,[false,control?[control]:[],true],JSON.stringify({w,ui,state}));
    };
    const corners=await p.evaluate(()=>[...document.querySelectorAll('#tgear [data-gear]')].every(el=>{
      const r=el.getBoundingClientRect();
      return [r.left+3,r.right-3].every(x=>[r.top+3,r.bottom-3].every(y=>document.elementFromPoint(x,y)===el));
    }));
    assert.ok(corners,'недоступные углы селектора '+w);
    await advance(.8);
    await command(/едем/i);
    const park=p.locator('#tgear [data-gear="P"]');
    await park.tap();await command(/остановись/i);
    await p.locator('#pauseBtn').tap();await p.locator('[data-act="resume"]').tap();
    await advance(1);
    await p.locator(gear).tap();await command(/D включена.*газ/i,'fwd');
    await p.locator('[data-hold="fwd"]').tap();await advance(12);
    await command(/влево/i,'left');
    const box=await park.boundingBox();
    await park.tap({position:{x:box.width-3,y:box.height-3}});
    await command(/инструктор.*держи/i,'left');
    await p.locator(gear).tap();await command(/D включена.*держи/i,'left');
    assert.deepEqual(await p.evaluate(()=>[car.sel,car.vel,driveGuide]),['D',0,'turn']);
    const left=p.locator('[data-hold="left"]');
    await left.dispatchEvent('pointerdown',{pointerId:41});
    await advance(.15);
    await left.dispatchEvent('pointercancel',{pointerId:41});
    assert.equal(await p.evaluate(()=>!input.left && !heldControls.size && !car.vel),true);
    await hold('left',.4);await command(/влево/i,'left');
    assert.match((await hold('left',1.45)).coach,/отпусти/i);
    await p.context().close();
  }
});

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

async function parkWithGuide(width){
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
  return {p,advance};
}

async function driveToFinish(width){
  const {p}=await parkWithGuide(width);
  if(width<1000) await p.locator('#coach .cfin').tap();
  else await p.keyboard.press('y');
  assert.deepEqual(await p.evaluate(()=>[game.done,progOf(level.def.name)?.n,nextLevel(game.li)+1]),[true,1,10]);
  return p;
}

await check('ручная парковка на телефоне и ПК (@app-first-drive-finish)',async()=>{
  for(const w of [568,844,1280]){
    const p=await driveToFinish(w);
    await p.locator('[data-act="next"]').click();
    await refresh(p);
    assert.equal(await p.evaluate(()=>game.li),9);
    assert.equal(await p.locator('.drive-cue:not([data-gear=R])').count(),0);
    assert.ok(await p.locator(skip).isVisible());
    await p.context().close();
  }
});

await check('перезапуск и выход из обучения (@app-first-drive-restart)',async()=>{
  const {p,advance}=await lesson(844);
  await advance(10);
  await p.keyboard.press('r');
  assert.equal((await advance(0.2)).sel,'P');
  assert.equal(await p.evaluate(()=>driveGuide),'ready');
  assert.equal(await p.locator(skip).count(),0);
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
  assert.equal(await p.evaluate(()=>localStorage.getItem('trainer_first_lesson')),'complete');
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
  await skipIntro(p);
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
await check('обучение в паузе (@app-first-drive-training)',async()=>{
  for(const w of [568,667,844,1280]){
    const p=await start(w);
    const press=async sel=>w<1000?p.locator(sel).tap():p.locator(sel).click();
    const act=a=>press(button(a));
    const state=()=>p.evaluate(()=>[game.t,game.attemptId,game.li,car.sel,bodyPos(),driveGuide,firstLesson,runsCnt]);
    if(w<1000) await press(gear); else await p.keyboard.press('Enter');
    await p.waitForFunction(()=>game.moved);
    await press('#pauseBtn');
    const before=await state();
    assert.equal(await p.locator('.pstack button').nth(1).innerText(),'Обучение');
    if(w<1000){
      const training=await p.locator(button('menu:training')).boundingBox();
      const resume=await p.locator(button('resume')).boundingBox();
      assert.equal(training.y,resume.y);
      assert.ok(training.x>resume.x);
    }
    await act('menu:training');
    for(const [i,label] of ['D',w<1000?'0':'X',w<1000?'ТОРМОЗ':'пробел','P'].entries()){
      const card=p.locator('#ovCard');
      assert.ok((await card.innerText()).includes(label),await card.innerText());
      const rect=await card.boundingBox();
      assert.ok(rect.x>=0 && rect.x+rect.width<=w && rect.y>=0 && rect.y+rect.height<=p.viewportSize().height);
      if(w<1000){
        const target=p.locator('#touchui .training-cue').first();
        assert.ok(await target.isVisible());
        assert.ok((await target.boundingBox()).y>=rect.y+rect.height);
      }
      if(i<3) await act('tab:'+String(i+1));
    }
    assert.deepEqual(await state(),before);
    await act('back');
    assert.equal(await p.evaluate(()=>menu.scr),'pause');
    await act('resume');
    assert.equal(await p.evaluate(()=>driveGuide),before[5]);
    assert.equal(await p.locator('.training-cue').count(),0);
    await press('#pauseBtn');
    await act('unguided');
    await press('#pauseBtn');
    await act('menu:training');
    assert.equal(await p.locator(button('restart-guide')).innerText(),'Заново с инструктором');
    await act('restart-guide');
    assert.deepEqual(await p.evaluate(()=>[paused,game.li,car.sel,driveGuide,game.moved,game.attemptId]),[false,6,'P','ready',false,before[1]+1]);
    if(w<1000) assert.ok(await p.locator(gear+'.drive-cue').isVisible());
    await p.context().close();
  }
});

await check('паркинг после выхода из урока (@app-first-drive-training)',async()=>{
  const p=await start(568);
  await p.locator(gear).tap();
  await p.waitForFunction(()=>game.moved);
  await skipIntro(p);
  await p.waitForFunction(()=>!car.vel);
  await p.locator('#tgear [data-gear="P"]').tap();
  await refresh(p);
  assert.equal(await p.evaluate(()=>car.sel),'P');
  assert.doesNotMatch(await p.locator('#coach').innerText(),/ГАЗ/i);
  assert.equal(await p.locator('[data-hold="fwd"].drive-cue').count(),0);
  await p.locator(gear).tap();
  await p.waitForFunction(()=>car.sel==='D' && car.vel>0);
});

await check('текущая команда в обучении (@app-first-drive-training)',async()=>{
  const {p,advance,hold}=await lesson(568);
  const confirm=async (stage,target)=>{
    assert.equal(await p.evaluate(()=>driveGuide),stage);
    await p.locator('#pauseBtn').tap();
    const last=await p.locator(button('mainmenu')).boundingBox();
    assert.ok(last.y+last.height<=320,'главное меню за краем паузы на шаге '+stage);
    await p.locator(button('menu:training')).tap();
    assert.equal(await p.locator(target+'.training-cue').count(),1,stage+' '+await p.locator('#ovCard').innerText());
    await p.locator(button('back')).tap();
    await p.locator(button('resume')).tap();
  };
  await advance(12);
  await confirm('turn','[data-hold="left"]');
  await hold('left',2);
  await advance(7);
  await confirm('center','[data-hold="center"]');
  await hold('center',1);
  for(let i=0;i<100;i++) if((await advance(.1)).goal) break;
  await confirm('stop','[data-hold="back"]');
  await p.evaluate(()=>{openLevel(8,'pick');doAct('pause');doAct('guide');selectGear('D')});
  await advance(24);
  await confirm('shift','#tgear [data-gear="R"]');
});

await check('возврат в меню до движения на D (@app-first-drive-training)',async()=>{
  const p=await start(568);
  const result=await p.evaluate(()=>{
    holdInput('back');selectGear('D');
    doAct('pause');doAct('mainmenu');doAct('play');
    const before=[car.sel,driveGuide,game.waitDrive];
    holdInput('fwd');
    for(let i=0;i<60;i++) simTick(1/60);
    return [before,car.vel>0,driveGuide];
  });
  assert.deepEqual(result,[['D','',true],true,'']);
});

await check('границы обучения (@app-first-drive-training)',async()=>{
  const p=await start(568,{trainer_runs:'1'});
  const act=a=>p.locator(button(a)).tap();
  await p.locator('#pauseBtn').tap();
  await act('menu:training');
  await act('guide');
  assert.equal(await p.evaluate(()=>driveGuide),'ready');
  await p.evaluate(()=>{openLevel(9,'pick');setApply('brakeStart','1');menuGo('pause')});
  await act('menu:training');
  assert.match(await p.locator('#ovCard').innerText(),/ТОРМОЗ/);
  assert.equal(await p.locator(button('guide')+','+button('restart-guide')).count(),0);
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(()=>menu.scr),'pause');
  await p.evaluate(()=>{openLevel(examLevelIdx(),'pick');doAct('brief');menuGo('pause')});
  assert.equal(await p.locator(button('menu:training')).count(),0);
});

await check('цель и управление по шагам (@app-drive-first-focus)',async()=>{
  for(const w of [568,667,844]){
    const p=await stoppedClock(w);
    await p.evaluate(()=>advance());
    assert.match(await p.locator('#coach').innerText(),/припарковаться.*слева.*нажми D/i);
    assert.ok(await p.locator('.tsteer').isHidden());
    assert.ok(await p.locator('#thand').isHidden());
    assert.ok(await p.locator('[data-blink=L]').first().isHidden());
    await p.locator(gear).tap();
    await p.evaluate(()=>advance(.1));
    assert.match(await p.locator('#coach').innerText(),/остановлю/i);
    assert.ok(await p.locator('.tsteer').isVisible());
    await p.evaluate(()=>advance(12));
    assert.match(await p.locator('#coach').innerText(),/линии.*влево/i);
    await p.context().close();
  }
});

await check('помощь только при ошибках (@app-drive-feedback-replay)',async()=>{
  for(const w of [568,667,844]){
    const p=await driveToFinish(w);
    const choice=p.locator(button('coach-errors'));
    assert.equal(await choice.count(),1);
    for(const action of ['coach-errors','again','guided-again','pick','next']){
      const r=await p.locator(button(action)).boundingBox();
      assert.ok(r && r.y>=0 && r.y+r.height<=p.viewportSize().height,action+JSON.stringify(r));
    }
    await choice.tap();
    await refresh(p);
    const coach=()=>p.locator('#coach').innerText();
    assert.match(await coach(),/сам.*ошиб/i);
    assert.deepEqual(await p.evaluate(()=>[driveGuide,game.lesson.mode]),['','feedback']);
    const sizes=await p.evaluate(()=>[...document.querySelectorAll('#tgear span[data-gear],.tmid,.tdrive [data-hold]')].map(e=>{
      const r=e.getBoundingClientRect();
      return [e.dataset.gear||e.dataset.hold,r.width,r.height,[r.x+4,r.right-4].every(x=>document.elementFromPoint(x,r.y+r.height/2)===e)];
    }));
    assert.ok(sizes.every(([,w,h,free])=>w>=44 && h>=44 && free),JSON.stringify(sizes));
    await p.locator(gear).tap();
    await refresh(p);
    assert.equal((await coach()).trim(),'');
    await p.locator('[data-hold="right"]').dispatchEvent('pointerdown',{pointerId:45});
    await p.evaluate(()=>{for(let i=0;i<20;i++)simTick(1/60);updateHUD()});
    assert.ok(await p.evaluate(()=>car.vel>0 && car.steer>0));
    assert.match(await coach(),/рано.*0/i);
    assert.ok(await p.locator('[data-hold="center"].shift-cue').isVisible());
    await p.locator('[data-hold="right"]').dispatchEvent('pointerup',{pointerId:45});
    await p.locator('#pauseBtn').tap();
    await p.locator(button('menu:training')).tap();
    assert.match(await p.locator('#ovCard').innerText(),/ошиб/i);
    await p.locator(button('back')).tap();
    await p.locator(button('resume')).tap();
    assert.equal(await p.evaluate(()=>game.lesson.mode),'feedback');
    await p.evaluate(()=>{restart();selectGear('D');setBody(-3.3,-2.8,rad(90));updateHUD()});
    assert.equal((await coach()).trim(),'');
    await p.evaluate(()=>{setBody(-2.95,-2.8,rad(90));updateHUD()});
    assert.match(await coach(),/влево/i);
    assert.ok(await p.locator('[data-hold="left"].shift-cue').isVisible());
    await p.evaluate(()=>{setBody(-2,-2.5,rad(52));car.steer=-CAR.maxSteer;updateHUD()});
    assert.equal((await coach()).trim(),'');
    await p.evaluate(()=>{setBody(-2,-2.5,rad(46));updateHUD()});
    assert.match(await coach(),/выпрям.*0/i);
    const passes=await p.evaluate(()=>[0,9,18,24].map(delay=>{
      restart();
      selectGear('D');
      let turn,straight,stop,reverse=false;
      for(let frame=0;frame<1440 && !game.parked && !game.hits;frame++){
        simTick(1/60);
        updateHUD();
        const text=$('coach').innerText;
        if(text.includes('влево')) turn??=frame;
        if(text.includes('Выпрями')) straight??=frame;
        if(text.includes('ТОРМОЗ')) stop??=frame;
        if(text.includes('на R')) reverse=true;
        input.left=turn!=null && frame>=turn+delay && car.steer>-CAR.maxSteer && straight==null;
        input.center=straight!=null && frame>=straight+delay && !!car.steer;
        input.back=stop!=null && frame>=stop+delay;
      }
      return [delay,game.parked,game.hits,reverse];
    }));
    assert.deepEqual(passes,[[0,true,0,false],[9,true,0,false],[18,true,0,false],[24,true,0,false]]);
    for(const realistic of [true,false]){
      await p.evaluate(v=>{
        restart();driveIntro=false;opt.brakeStart=v;
        input.back=true;selectGear('D');updateHUD();
      },realistic);
      assert.match(await coach(),/отпусти тормоз/i);
    }
    const near=await p.evaluate(()=>{
      game.moved=true;
      const g=level.goal;
      return [.4,-.7].map(offset=>{
        setBody(g.u+offset,g.v+offset,g.th);
        lastClear=clearances();
        selectGear('D'); updateHUD();
        const d=$('coach').innerText;
        selectGear('P'); updateHUD();
        return [d,$('coach').innerText];
      });
    });
    for(const text of near[0]) assert.match(text,/назад/i);
    for(const text of near[1]) assert.match(text,/глубже|вперёд/i);
    await p.evaluate(()=>{openLevel(9,'pick');updateHUD()});
    assert.equal(await p.evaluate(()=>game.lesson.mode),'manual');
    await p.context().close();
  }
});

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
    assert.equal((await refresh(p)).gear,'D');
    assert.deepEqual((await events(p,'level_start')).map(e=>[e.via,e.assist]),[['play',1],['again',+guided]]);
    assert.equal(await p.evaluate(()=>progOf(level.def.name).n),1);
    await p.context().close();
  }
});

const brake='[data-hold="back"]';
const reverse='#tgear [data-gear="R"]';
async function touchControls(p){
  if(webkit){
    const held=new Map();
    return async (...selectors)=>{
      for(const [selector,point] of held){
        if(selectors.includes(selector)) continue;
        await p.locator(selector).dispatchEvent('pointerup',{...point,buttons:0});
        held.delete(selector);
      }
      for(const selector of selectors){
        if(held.has(selector)) continue;
        const el=p.locator(selector), b=await el.boundingBox();
        const point={pointerType:'touch',pointerId:held.size+2,isPrimary:!held.size,
          clientX:b.x+b.width/2,clientY:b.y+b.height/2,buttons:1};
        await el.dispatchEvent('pointerdown',point);
        held.set(selector,point);
      }
    };
  }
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
async function checkWallMirrors(p){
  const result=await p.evaluate(()=>{
    const c=document.createElement('canvas').getContext('2d');
    c.font='10px ui-sans-serif,system-ui';
    const rects=mirrorRects();
    return ['left','right','center'].map(kind=>{
      const text=mirrorLabel(kind);
      return /смотри/i.test(text) ? (c.measureText(text).width+12<=rects[kind].w?'видно':'обрезано') : '';
    });
  });
  assert.deepEqual(result,['видно','видно','']);
}
await check('старт с двумя пальцами (@app-drive-start-touch)',async()=>{
  for(const w of [568,667,844,932]){
    for(const repeat of [true,false]){
      const p=await driveToFinish(w);
      await p.evaluate(()=>setApply('brakeStart','1'));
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
      if(!repeat) await checkWallMirrors(p);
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
await check('пробел и Enter на № 2 (@app-drive-start-keys)',async()=>{
  const p=await driveToFinish(1280);
  await p.evaluate(()=>setApply('brakeStart','1'));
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
  await p.evaluate(()=>setApply('brakeStart','1'));
  await skipIntro(p);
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

const returning={trainer_seen:'1',trainer_hint:'1',trainer_drive:'1',trainer_runs:'3'};
await check('ручник при повторном старте (@app-shift-hand)',async()=>{
  const p=await stoppedClock(568,6,returning);
  const tap=async sel=>{await p.locator(sel).tap();await refresh(p,45)};
  await tap(gear);
  await tap('#thand');
  await tap('#tgear [data-gear="P"]');
  assert.equal(await p.evaluate(()=>car.sel),'P');
  await tap(gear);
  assert.deepEqual(await p.evaluate(()=>[car.sel,Math.abs(car.vel)<=STOP_V,car.hand]),['D',true,true]);
  await visibleCommand(p,/D.*сними ручник/i,'thand');
  await tap('#thand');
  assert.ok(await p.evaluate(()=>car.vel>0 && !car.hand && !document.querySelector('#thand.shift-cue')));
});

await check('старт с одного нажатия на передачу (@app-shift-tap)',async()=>{
  for(const [width,number,target] of [[568,7,'D'],[667,10,'R'],[844,6,'R'],[932,15,'R'],[568,21,'R'],[844,5,'R'],[844,1,'D']]){
    const p=await start(width,returning,number-1);
    const sel=target==='D' ? gear : reverse;
    const hint=target==='D' ? /D.*вперёд/i : /R.*назад/i;
    assert.equal(await promptFits(p,hint),'P');
    assert.equal(await p.locator(sel+'.shift-cue').count(),1);
    await p.locator(sel).tap();
    await p.waitForFunction(g=>car.sel===g && (g==='D'?car.vel>0:car.vel<0) && !input.back,target);
    assert.equal(await p.locator('.shift-cue').count(),0);
    assert.equal(await p.evaluate(()=>!!driveGuide),false);
    await p.context().close();
  }
});

await check('Enter выбирает направление задания (@app-shift-enter)',async()=>{
  const p=await start(1280,returning,6);
  for(const n of [10,7,6,15,21,5,1]){
    await p.evaluate(i=>{openLevel(i,'pick');simTick(1/60);updateHUD();},n-1);
    const back=[5,6,10,15,21].includes(n);
    await promptFits(p,back?/Enter.*назад/i:/Enter.*вперёд/i);
    await p.keyboard.press('Enter');
    assert.equal((await refresh(p,15)).gear,back?'R':'D');
    assert.ok(await p.evaluate(back=>back?car.vel<0:car.vel>0,back));
  }
});

await check('смена направления на скорости запрещена (@app-shift-moving)',async()=>{
  const p=await start(1280,returning,6);
  await p.locator('#gearVal [data-gear="D"]').click();
  assert.equal((await refresh(p,55)).gear,'D');
  assert.ok(await p.evaluate(()=>car.vel>STOP_V));
  await p.keyboard.press('Enter');
  assert.equal((await refresh(p)).gear,'D');
  await p.locator('#gearVal [data-gear="P"]').click();
  assert.equal((await refresh(p)).gear,'D');
  await p.keyboard.down('Space');
  await refresh(p,45);
  await p.keyboard.up('Space');
  await p.keyboard.press('Enter');
  assert.equal((await refresh(p,30)).gear,'R');
  assert.ok(await p.evaluate(()=>car.vel<0));
  await p.keyboard.press('Enter');
  assert.equal((await refresh(p)).gear,'R');
});

async function chooseStart(p,real){
  await p.locator('#pauseBtn').click();
  await p.locator(button('menu:settings')).click();
  assert.ok(await p.locator(button('tab:vehicle')).evaluate(el=>{
    const tab=el.getBoundingClientRect(), row=el.closest('.mtabs').getBoundingClientRect();
    return tab.left>=row.left-1 && tab.right<=row.right+1;
  }),'вкладка «Автомобиль» не видна целиком');
  for(const a of ['tab:vehicle','set:brakeStart:'+Number(real),'back','resume'])
    await p.locator(button(a)).click();
  await refresh(p);
}

await check('выбор и сохранение режима (@app-shift-setting)',async()=>{
  const p=await start(844,{},9);
  await chooseStart(p,true);
  await p.waitForTimeout(300);
  assert.equal(await p.locator('#thelp.on').count(),0);
  await promptFits(p,/тормоз/i);
  const pedal=await touchControls(p);
  await pedal(brake);
  await promptFits(p,/нажми R/i);
  await pedal();
  await p.locator(reverse).tap();
  assert.equal((await refresh(p)).gear,'P');
  await p.reload();
  await p.evaluate(()=>openLevel(9,'pick'));
  await p.locator(reverse).tap();
  assert.equal((await refresh(p)).gear,'P');
  const touch=await touchControls(p);
  await touch(brake);
  await touch(brake,reverse);
  assert.equal((await refresh(p)).gear,'R');
  await touch();
  await chooseStart(p,false);
  await p.reload();
  await p.evaluate(()=>openLevel(9,'pick'));
  await p.locator(reverse).tap();
  assert.equal((await refresh(p)).gear,'R');
});

await check('инструктор учитывает режим (@app-shift-guide)',async()=>{
  const p=await start(568);
  await promptFits(p,/нажми D.*поехать/i);
  await chooseStart(p,true);
  await promptFits(p,/тормоз/i);
  assert.equal(await p.locator(brake+'.drive-cue').count(),1);
  await p.locator(gear).tap();
  assert.equal((await refresh(p)).gear,'P');
  await chooseStart(p,false);
  assert.equal(await p.locator(gear+'.drive-cue').count(),1);
  await p.locator(gear).tap();
  assert.equal((await refresh(p,45)).gear,'D');
  assert.ok(await p.evaluate(()=>game.moved && driveGuide==='roll'));
});

await check('справка и старт без старой инструкции (@app-shift-help)',async()=>{
  const p=await start(1280,{trainer_hint:'1',trainer_seen:'1'},9);
  await promptFits(p,/Enter.*назад/i);
  const help=()=>p.evaluate(()=>[ctrlHTML(),touchCtrlHTML(),menuHelpHTML('how'),...onbSteps().map(s=>s.text)].join(' '));
  assert.doesNotMatch(await help(),/из P.{0,30}тормоз|зажатым тормозом/i);
  assert.match(await p.evaluate(()=>menuHelpHTML('how')),/нажми Enter/i);
  assert.doesNotMatch(await p.evaluate(()=>menuHelpHTML('how')),/нажми [DR]\b/i);
  await p.keyboard.press('Escape');
  await p.keyboard.press('.');
  assert.equal((await refresh(p)).gear,'P');
  await p.locator(button('resume')).click();
  await p.keyboard.down('Space');
  await p.keyboard.press('Enter');
  assert.equal(await promptFits(p,/отпусти/i),'R');
  await p.keyboard.up('Space');
  await refresh(p,40);
  assert.ok(await p.evaluate(()=>car.vel<0));
  await chooseStart(p,true);
  assert.match(await help(),/из P.{0,30}тормоз/i);
  await chooseStart(p,false);
  const load=(page,n)=>page.evaluate(i=>{loadLevel(i);hideOv();simTick(1/60);updateHUD();},n-1);
  await load(p,24);
  await promptFits(p,/левый поворотник.*Q/i);
  await p.keyboard.press('q');
  await promptFits(p,/Enter.*вперёд/i);
  const phone=await start(568,returning,6);
  for(const [n,side] of [[22,'R'],[23,'R'],[24,'L'],[26,'R'],[28,'R'],[29,'L'],[30,'R']]){
    await load(phone,n);
    assert.equal(await promptFits(phone,side==='R'?/правый поворотник/i:/левый поворотник/i),'P');
    await phone.locator('#tgear [data-blink="'+side+'"].shift-cue').tap();
    await promptFits(phone,/D · вперёд/);
    assert.equal(await phone.locator(gear+'.shift-cue').count(),1);
  }
  await load(phone,33);
  await promptFits(phone,/стой/i);
  assert.equal(await phone.locator(gear+'.shift-cue').count(),0);
  const pedal=await touchControls(phone);
  await pedal(brake);
  await pedal(brake,gear);
  assert.equal(await promptFits(phone,/стой/i,30),'D');
  await pedal();
  await load(p,33);
  await p.keyboard.down('Space');
  await p.keyboard.press('Enter');
  assert.equal(await promptFits(p,/стой/i,30),'D');
  await p.keyboard.up('Space');
  await load(p,24);
  await p.keyboard.down('Space');
  await p.keyboard.press('Enter');
  assert.equal(await promptFits(p,/левый поворотник.*Q/i,30),'D');
  await p.keyboard.press('q');
  await promptFits(p,/отпусти пробел/i);
  await p.keyboard.up('Space');
  for(const [n,wrong,hint] of [[10,'D',/назад/i],[7,'R',/вперёд/i],[21,'D',/назад/i]]){
    await load(p,n);
    await p.keyboard.down('Space');
    await p.locator('#gearVal [data-gear="'+wrong+'"]').click();
    assert.equal(await promptFits(p,hint,36),wrong);
    await p.keyboard.press('Enter');
    assert.equal(await promptFits(p,/отпусти пробел/i),wrong==='R'?'D':'R');
    await p.keyboard.up('Space');
  }
  for(const [n,stop,hint] of [[26,-6.1,/пропусти/i],[20,1.45,/затяни ручник/i],[31,-10.3,/левый поворотник/i]]){
    await phone.evaluate(([n,stop])=>{
      loadLevel(n-1);hideOv();simTick(1/60);
      if(n===26) pressKey('KeyE');
      pressKey('Enter');
      for(let i=0;i<2700 && bodyPos().v<stop;i++) simTick(1/60);
      input.back=true;
      for(let j=0;j<40;j++) simTick(1/60);
      pressKey('KeyP');
      input.back=false;
    },[n,stop]);
    assert.equal(await promptFits(phone,hint,40),'P');
    assert.ok(await phone.evaluate(()=>game.moved && game.hits===0));
    if(n===26) assert.equal(await promptFits(phone,/D · вперёд/i,400),'P');
  }
  for(const [n,hint] of [[14,/20 см/],[15,/R.*20 см/],[16,/20 см/],[17,/25 см/],[18,/лини/],[19,/30 см/]]){
    await load(phone,n);
    await promptFits(phone,hint);
  }
});

await check('старт с выбора уровня без перекрытий (@app-shift-direct)',async()=>{
  const p=await start(568,{},9);
  assert.equal(await p.locator('#thelp.on').count(),0);
  assert.equal(await promptFits(p,/R · назад/),'P');
  assert.equal(await p.locator(reverse+'.shift-cue').count(),1);
  await p.locator(reverse).tap();
  await p.waitForFunction(()=>car.sel==='R' && car.vel<0);
  await refresh(p,45);
  await checkWallMirrors(p);
  await p.reload();
  await p.locator(button('play')).tap();
  await p.locator(reverse).tap();
  await promptFits(p,/назад/i,55);
  await p.locator(gear).tap();
  await promptFits(p,/тормоз|останов/i);
  await p.locator('#pauseBtn').tap();
  await p.locator(button('mainmenu')).tap();
  await p.locator(button('menu:help')).tap();
  await p.locator(button('tour')).tap();
  await p.locator(button('back')).tap();
  await p.locator(button('play')).tap();
  await p.locator('#thelp.on').waitFor();
});

await check('возврат в P и защита от повторов (@app-shift-park)',async()=>{
  const p=await start(1280,returning,9);
  await p.keyboard.down('w');
  await refresh(p,20);
  assert.equal(await p.evaluate(()=>car.vel),0);
  await p.keyboard.up('w');
  await p.keyboard.down('Enter');
  await p.keyboard.down('Enter');
  await p.keyboard.up('Enter');
  assert.equal((await refresh(p,50)).gear,'R');
  await p.keyboard.down('Space');
  await refresh(p,45);
  await p.keyboard.press('p');
  await p.keyboard.up('Space');
  assert.equal(await promptFits(p,/Enter.*назад/i,20),'P');
  await p.keyboard.press('Enter');
  assert.equal((await refresh(p,20)).gear,'R');
  for(const n of [1,2,8,9,11]){
    await p.evaluate(i=>{
      loadLevel(i);hideOv();simTick(1/60);
      pressKey('Enter');
      for(let j=0;j<2600 && !curPhase?.act?.includes('Включи R');j++) simTick(1/60);
      input.back=true;
      for(let j=0;j<40;j++) simTick(1/60);
      pressKey('KeyP');
      input.back=false;
    },n-1);
    assert.equal(await promptFits(p,/Enter.*назад/i,35),'P');
    assert.ok(await p.evaluate(()=>game.moved && game.hits===0 && curPhase.act.includes('Включи R')));
    await p.keyboard.press('Enter');
    assert.equal((await refresh(p,10)).gear,'R');
  }
});

await check('старт отдельно от помощи инструктора (@an-shift-mode)',async()=>{
  const p=await start(844);
  const modes=async()=> (await events(p,'level_start')).map(e=>[e.li,e.assist,e.brake_start]);
  assert.deepEqual(await modes(),[[7,1,0]]);
  await skipIntro(p);
  await chooseStart(p,true);
  assert.deepEqual(await modes(),[[7,1,0]]);
  await p.keyboard.press('r');
  assert.deepEqual(await modes(),[[7,1,0],[7,0,1]]);
  await p.evaluate(()=>openLevel(9,'pick'));
  assert.deepEqual(await modes(),[[7,1,0],[7,0,1],[10,undefined,1]]);
});

async function stoppedClock(width=667, index=null, saved={}){
  const p=await start(width,saved,index);
  await p.evaluate(()=>{window.frame=()=>{};});
  await p.waitForTimeout(100);
  await p.evaluate(()=>{
    window.advance=(seconds=0,rate=60)=>{
      for(let i=0;i<Math.round(rate*seconds);i++) simTick(1/rate);
      updateHUD();
    };
    window.inBay=(n=10)=>{
      openLevel(n-1,'pick');
      const g=level.goal;
      setBody(g.u,g.v,g.th);
      selectGear('D');
      advance(0.1);
    };
  });
  return p;
}

await check('удержание после короткого тапа (@app-finish-finger)',async()=>{
  const p=await stoppedClock(667,9);
  await p.evaluate(()=>inBay());
  await p.locator(brake).tap();
  const stopped=await p.evaluate(()=>{
    advance(0.3);
    const early=game.parked;
    advance(0.5);
    const a=bodyPos();
    advance(15);
    return [early,game.parked,car.vel,game.done,bodyPos().u-a.u];
  });
  assert.deepEqual(stopped,[false,true,0,false,0]);
  await p.locator('#coach .cfin').tap();
  await p.keyboard.press('y');
  assert.equal(await p.evaluate(()=>progOf(level.def.name)?.n),1);
  assert.deepEqual(await p.evaluate(()=>{
    inBay();
    const g=level.goal;
    setBody(g.u-(g.l-CAR.length)/2-0.1,g.v,g.th);
    car.vel=CAR.creep;
    const before=goalPoseOk();
    holdInput('back');input.back=false;
    advance(1);
    const caught=game.parked;
    pressKey('KeyP'); advance(0.3);
    setApply('brakeStart','1'); advance(1);
    return [before,caught,game.parked,car.sel];
  }),[false,true,true,'P']);
});

await check('стоянка в P без команды уехать (@app-finish-park)',async()=>{
  for(const width of [667,1280]){
    const p=await stoppedClock(width,9);
    for(const realistic of [false,true]){
      const state=await p.evaluate(realistic=>{
        openLevel(9,'pick'); setApply('brakeStart',realistic?'1':'0');
        holdInput('back'); selectGear('R'); input.back=false; advance(1);
        holdInput('back'); advance(.6); pressKey('KeyP'); input.back=false; advance(.7);
        const outside=game.moved && car.sel==='P' && !game.parked && !game.holdT;
        const g=level.goal;
        setBody(g.u,g.v,g.th);
        let flash=null;
        for(let i=0;i<33;i++){
          advance(i===0?0:1/60);
          const text=$('coach').innerText;
          if(!flash && (/\b(D|Enter|Y)\b|вперёд/i.test(text) || document.querySelector('#coach .cfin,#touchui .shift-cue,#touchui .drive-cue')))
            flash={i,text};
        }
        pressKey('KeyY');
        const early=game.parked || game.done;
        advance(.1);
        const ready=game.parked && !!document.querySelector('#coach .cfin');
        setBody(level.start.u,level.start.v,level.start.th); advance(1/60);
        const gone=!game.parked && !document.querySelector('#coach .cfin');
        setBody(g.u,g.v,g.th); advance(.6); pressKey('KeyY'); pressKey('KeyY');
        const wins=goals.filter(e=>e.name==='level_win').length;
        doAct('again'); advance(.1);
        const reset=!game.parked && !game.done && !game.holdT && car.sel==='P';
        return {outside,flash,early,ready,gone,wins,reset};
      },realistic);
      assert.deepEqual(state,{outside:true,flash:null,early:false,ready:true,gone:true,wins:realistic?2:1,reset:true},
        JSON.stringify({width,realistic,state}));
    }
    await p.context().close();
  }
});

await check('движение после удержания (@app-finish-resume)',async()=>{
  const p=await stoppedClock(1280,9,returning);
  for(const n of [1,2,7,9,10]){
    for(const action of ['gas','gear']){
      assert.deepEqual(await p.evaluate(({n,action})=>{
        inBay(n);
        holdInput('back'); advance(1); input.back=false;
        doAct('pause'); advance(1); doAct('resume'); advance(5);
        const parked=game.parked;
        if(action==='gas') holdInput('fwd'); else selectGear('R');
        advance(0.25); input.fwd=false;
        return [parked,game.parked,action==='gas'?car.vel>0:car.vel<0];
      },{n,action}),[true,false,true],n+' '+action);
    }
  }
});

await check('без торможения и в реалистичном режиме (@app-finish-scope)',async()=>{
  const p=await stoppedClock(667,9);
  assert.deepEqual(await p.evaluate(()=>{
    inBay(); advance(1);
    const pass=car.vel>0 && !game.parked;
    restart(); selectGear('R'); advance(1);
    holdInput('back'); advance(1); input.back=false; advance(1);
    const outside=car.vel<0 && !game.parked;
    inBay(); setApply('brakeStart','1');
    holdInput('back'); advance(1); input.back=false; advance(1);
    return [pass,outside,car.vel>0 && !game.parked];
  }),[true,true,true]);
});

const phoneSizes=[[568,320],[667,375],[740,360],[844,390],[932,430]];
async function visibleCommand(p,expected,cue){
  const res=await p.evaluate(()=>{
    const el=$('coach').querySelector('.cm'), rect=el.getBoundingClientRect();
    const visible=[...$('coach').querySelectorAll('.cm,.cg,.cfin')].every(e=>{
      const r=e.getBoundingClientRect();
      return r.width && r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
        e.scrollWidth<=e.clientWidth+1 && e.scrollHeight<=e.clientHeight+1 &&
        [0.1,0.5,0.9].every(x=>e.contains(document.elementFromPoint(r.left+r.width*x,r.top+r.height/2)));
    });
    return {text:el.innerText,visible,width:[el.scrollWidth,rect.width],cues:[...document.querySelectorAll('.shift-cue,.drive-cue')].map(e=>e.dataset.hold||e.dataset.gear||e.id)};
  });
  assert.ok(res.visible,JSON.stringify(res));
  assert.match(res.text,expected);
  assert.deepEqual(res.cues,cue?[cue]:[]);
}

await check('видны поворот, угол и смена направления (@app-drive-transition)',async()=>{
  for(const [width,height] of phoneSizes){
    const p=await stoppedClock(width,9);
    await p.setViewportSize({width,height});
    await p.locator('#tgear [data-gear=R]').tap();
    await p.evaluate(()=>advance(13.45));
    await visibleCommand(p,/влево.*20°/i,'left');
    await p.screenshot();
    await p.evaluate(()=>{holdInput('left');advance(5.1);input.left=false;advance(0.1)});
    await visibleCommand(p,/руль прямо/i,'center');
    await p.screenshot();
    await p.evaluate(()=>{holdInput('center');advance(1);input.center=false;advance()});
    await visibleCommand(p,/тормоз/i,'back');
    await p.evaluate(()=>{holdInput('back');advance(.5);input.back=false;advance()});
    await visibleCommand(p,/нажми D/i,'D');
    await p.locator(gear).tap();
    assert.equal(await p.evaluate(()=>car.sel),'D');
    await p.context().close();
  }
});

await check('инструктор на следующем уровне (@app-novice-chain)',async()=>{
  const p=await driveToFinish(1280);
  await p.keyboard.press('n');
  assert.match((await refresh(p)).text,/Enter.*назад/i);
  assert.ok(await p.locator(skip).isVisible());
  await p.keyboard.press('Enter');
  await refresh(p,100);
  await p.evaluate(()=>doAct('pause'));
  assert.equal(await p.locator('.drive-cue').count(),0);
  await p.evaluate(()=>doAct('resume'));
  await refresh(p,90);
  assert.ok(await p.evaluate(()=>car.vel===0 && !!driveGuide));
  await p.keyboard.press('r');
  await refresh(p);
  await p.locator(skip).click();
  await p.keyboard.press('r');
  assert.equal(await p.evaluate(()=>driveGuide),'');
  for(const i of [6,9,7,13,16]){
    await p.evaluate(i=>openLevel(i,'pick'),i);
    assert.equal(await p.evaluate(()=>driveGuide),'');
  }
  const q=await driveToFinish(667);
  await q.evaluate(()=>{progAdd(LEVELS[9].name,31,0);doAct('next')});
  assert.equal(await q.evaluate(()=>game.li),1);
  await q.evaluate(()=>{startDemo();stopDemo()});
  assert.equal(await q.evaluate(()=>driveGuide),'');
});

async function driveMatrix(p,n){
  const failed=await p.evaluate(n=>{
    const fail=[];
    for(const hz of [20,30,60]) for(const delay of [.15,.25,.5,.75,1,2,5,15]){
      restartByPlayer();
      const tick=()=>simTick(1/hz);
      const go=t=>{for(let i=0;i<Math.round(t*hz);i++)tick()};
      const wait=stage=>{
        for(let i=0;i<hz*25 && !game.hits && (driveGuide!==stage || (stage!=='stop' && car.vel));i++)tick();
        if(driveGuide!==stage || game.hits) throw Error(stage);
      };
      const hold=(key,t)=>{holdInput(key);go(t);input[key]=false};
      try{
        pressKey('Enter');
        go(1);pressKey('Enter');
        if(car.sel!==(n===10?'R':'D')) throw Error('передача в движении');
        if(n===2){wait('shift');go(delay);pressKey('Enter')}
        wait('turn');
        go(delay);
        hold('left',.3);
        if(car.vel) throw Error('частичный поворот');
        hold('left',1.8);
        wait('center');
        go(15.15-delay);
        hold('center',1.1);
        if(n===10){wait('shift');go(delay);pressKey('Enter')}
        wait('stop');
        if(n===10){
          go(1);
          const pos=bodyPos();
          if(car.vel || !goalPoseOk() || Math.abs(pos.u-level.goal.u)>.1) throw Error('жду в середине зоны');
          go(30);
          finishLevel();
          if(driveGuide!=='stop' || car.vel || !goalPoseOk() || bodyPos().u!==pos.u) throw Error('пропущен тормоз');
        }else go(.35);
        if(game.parked || game.done) throw Error('автофиниш');
        hold('back',.1);go(1);
        if(!game.parked || game.done || game.hits) throw Error('финиш');
      }catch(e){fail.push({n,hz,delay,at:e.message,stage:driveGuide,pose:bodyPos(),th:deg(car.th),hits:game.hits});break}
    }
    return fail;
  },n);
  assert.deepEqual(failed,[],JSON.stringify(failed).slice(0,300));
}
await check('стены в обоих боковых зеркалах (@app-novice-walls)',async()=>{
  for(const w of [568,1280]){
    const p=await stoppedClock(w,9);
    const labels=()=>p.evaluate(()=>level.marks.walls.map(m=>m.label).filter(Boolean));
    const manual=await labels();
    assert.match(manual.join(' '),/зеркал/i);
    await p.evaluate(()=>{beginLesson('guided','chain');selectGear('R');advance(1)});
    await checkWallMirrors(p);
    assert.match(await p.locator('#coach .cm').innerText(),/без газа/i);
    assert.doesNotMatch(await p.evaluate(()=>level.marks.exit.label),/корма|доворот/i);
    await p.evaluate(()=>advance(6));
    assert.match(await p.locator('#coach .cm').innerText(),/стены в зеркалах/i);
    assert.deepEqual(await labels(),[]);
    await p.evaluate(()=>leaveLesson(true));
    assert.deepEqual(await labels(),manual);
    await p.context().close();
  }
});

await check('выезд без гонки со временем (@app-novice-arc, @app-novice-exit)',async()=>{
  const p=await driveToFinish(667);
  await p.locator(button('next')).tap();
  await refresh(p);
  await visibleCommand(p,/R.*назад/,'R');
  await driveMatrix(p,10);
  await refresh(p);
  await visibleCommand(p,/Выехал/);
  assert.ok(await p.evaluate(()=>!['left','right','center'].some(mirrorHot)));
  assert.match(await p.locator('#coach .cfin').innerText(),/Завершить/);
  await p.locator('#coach .cfin').tap();
  await p.locator(button('next')).tap();
  assert.equal(await p.evaluate(()=>game.li),1);
});

await check('выезд из тупика по командам на экране (@app-novice-exit)',async()=>{
  for(const w of [568,844,1280]){
    const p=await stoppedClock(w,9,returning);
    const phone=w<1000;
    const touch=phone && await touchControls(p);
    const command=async(re,cue)=>{
      if(phone) return visibleCommand(p,re,cue);
      const {text,clipped}=await refresh(p,0);
      assert.match(text,re);
      assert.ok(!clipped,text);
    };
    const go=t=>p.evaluate(t=>advance(t),t);
    const hold=async(action,key,t)=>{
      if(phone) await touch('[data-hold='+action+']');
      else await p.keyboard.down(key);
      await go(t);
      if(phone) await touch();
      else await p.keyboard.up(key);
    };
    await p.evaluate(()=>{doAct('pause');doAct('guide');advance()});
    await command(phone?/R.*назад/i:/Enter.*назад/i,'R');
    if(phone){
      await p.locator('[data-hold=fwd]').tap();
      await go(.2);
      await command(/газ.*нажми R/i,'R');
      await p.locator(gear).tap();
      await go(.2);
      await command(/вперёд.*нажми R/i,'R');
      assert.ok(await p.locator(skip).isVisible());
      assert.ok(await p.evaluate(()=>car.sel==='P' && !car.vel));
      await p.locator(reverse).tap();
    }else await p.keyboard.press('Enter');
    await go(1);
    await command(/без газа/i);
    await go(6);
    await command(/зеркал/i);
    await go(15);
    await command(/влево.*до упора/i,'left');
    if(phone){
      await p.locator('[data-hold=right]').tap();
      await go(.1);
      await command(/вправо.*влево/i,'left');
    }
    await hold('left','ArrowLeft',1.8);
    await go(12);
    await command(phone?/держи 0/i:/держи X/i,'center');
    await hold('center','x',1.4);
    await go(.2);
    await command(phone?/D.*вперёд/i:/Enter.*вперёд/i,'D');
    if(phone){
      await p.locator(reverse).tap();
      await go(.2);
      await command(/назад.*нажми D/i,'D');
      await p.locator(gear).tap();
    }else await p.keyboard.press('Enter');
    await go(1);
    await command(/остановлю.*зелён/i);
    await go(40);
    await command(phone?/зоне.*тормоз/i:/зоне.*пробел/i,'back');
    await p.keyboard.press('y');
    assert.ok(await p.evaluate(()=>!game.done && !game.parked && !game.hits && !car.vel && goalPoseOk()));
    await p.evaluate(()=>{doAct('pause');doAct('resume');advance(1)});
    await command(phone?/тормоз/i:/пробел/i,'back');
    await hold('back','Space',.15);
    await go(1);
    await command(/выехал/i);
    if(phone) await p.locator('#coach .cfin').tap();
    else await p.keyboard.press('y');
    assert.ok(await p.evaluate(()=>game.done && !game.hits && progPassed(level.def.name)));
    await p.context().close();
  }
});

await check('инструктор по выбору и потеря фокуса (@app-novice-choice)',async()=>{
  for(const n of [7,10]){
    const p=await stoppedClock(568,n-1,returning);
    await p.evaluate(()=>doAct('pause'));
    assert.equal(await p.locator(button('guide')).count(),1);
    await p.locator(button('guide')).tap();
    await p.evaluate(()=>{pressKey('Enter');advance(1);adsPause(true);advance(1);adsPause(false);advance(1)});
    assert.ok(await p.evaluate(()=>!car.vel && game.waitDrive && !!driveGuide));
    await p.locator('[data-hold=fwd]').tap();
    await p.evaluate(()=>advance(1));
    assert.ok(await p.evaluate(()=>Math.abs(car.vel)>.5));
    await p.evaluate(()=>{doAct('pause');doAct('unguided');advance(1)});
    assert.ok(await p.evaluate(()=>!driveGuide && !car.vel && !game.lesson.chain));
    await p.context().close();
  }
});

await check('пауза на границе поворота и выравнивания (@app-novice-choice)',async()=>{
  const p=await stoppedClock(667);
  const failures=await p.evaluate(()=>{
    const failed=[];
    for(const n of [7,10,2]) for(const mode of n===2?['guided','slow']:['guided']){
      for(const hz of [60,120]){
        const until=fn=>{
          for(let i=0;i<30*hz && !fn();i++) simTick(1/hz);
          if(!fn()) throw Error(n+' '+mode+' '+hz+' '+driveGuide+' '+fn);
        };
        const pause=stage=>{
          if(hz===60){doAct('pause');doAct('resume')}
          else window.dispatchEvent(new Event('blur'));
          advance(.5,hz);
          const pos=bodyPos();
          advance(15,hz);
          const moved=Math.hypot(bodyPos().u-pos.u,bodyPos().v-pos.v);
          if(moved>1e-6 || car.vel || game.hits || driveGuide!==stage || !game.waitDrive){
            failed.push({n,mode,hz,stage,moved,driveGuide});
            return false;
          }
          holdInput('fwd');
          return true;
        };
        openLevel(n-1,'pick');beginLesson(mode,'chain');
        selectGear(n===10?'R':'D');
        if(n===2){until(()=>driveGuide==='shift');selectGear('R')}
        until(()=>driveGuide==='turn' && !car.vel);
        holdInput('left');advance(.25,hz);
        doAct('pause');doAct('resume');
        if(game.waitDrive || car.vel || input.left) throw Error('частичный поворот');
        holdInput('left');until(()=>car.steer===-CAR.maxSteer);
        if(!pause('turn')) continue;
        until(()=>driveGuide==='center');
        if(mode==='slow' && !pause('center')) continue;
        until(()=>!car.vel || mode==='slow');
        holdInput('center');until(()=>car.steer===0);
        if(n===10){
          doAct('pause');doAct('resume');advance(1,hz);
          if(driveGuide!=='shift' || game.waitDrive || car.vel) throw Error('жду D');
          selectGear('D');
        }else if(!pause('center')) continue;
        until(()=>driveGuide==='stop');
        holdInput('back');advance(1,hz);input.back=false;
        if(!game.parked || game.hits) throw Error('финиш '+n+' '+mode);
      }
    }
    return failed;
  });
  assert.deepEqual(failures,[],JSON.stringify(failures));
});

await check('инструктор и разворот через 180° (@app-novice-bay)',async()=>{
  const p=await stoppedClock(667,1);
  await p.evaluate(()=>{doAct('pause');doAct('guide')});
  assert.equal(await p.evaluate(()=>driveGuide),'ready');
  await driveMatrix(p,2);
});
await check('скорость у линии, ранний и поздний тормоз (@app-novice-slow)',async()=>{
  const p=await stoppedClock(568,1);
  const runs=await p.evaluate(()=>{
    const results=[];
    for(const hz of [20,30,60]) for(const lag of [0,.15,.4,2]){
      restart();beginLesson('slow','chain');
      const until=fn=>{for(let i=0;i<hz*25&&!fn();i++) simTick(1/hz)};
      selectGear('D');holdInput('fwd');advance(5,hz);
      holdInput('back');advance(.6,hz);input.back=false;
      const early=driveGuide;
      until(()=>driveGuide==='brake');
      const v=car.vel;
      advance(lag,hz);holdInput('back');updateHUD();
      if(!lag && (!/Я торможу.*Жди команды R/.test($('coach').innerText) || document.querySelector('.drive-cue')))
        throw Error('ранний тормоз у линии: '+$('coach').innerText);
      advance(.4,hz);input.back=input.fwd=false;
      const {u}=bodyPos(),shift=driveGuide;
      selectGear('R');advance(.6,hz);
      holdInput('left');advance(1.9,hz);input.left=false;
      until(()=>driveGuide==='center');
      const angle=Math.abs(deg(angNorm(car.th-level.goal.th)));
      holdInput('center');advance(1.3,hz);input.center=false;
      until(()=>driveGuide==='stop'||game.hits);
      holdInput('back');advance(.9,hz);input.back=false;
      results.push({hz,lag,v,early,u,shift,angle,parked:game.parked,hits:game.hits,clear:lastClear.rear,stage:driveGuide});
    }
    return results;
  });
  for(const r of runs) assert.ok(r.early==='roll' && r.v>0 && r.v<.4 && Math.abs(r.u-5.13)<.11 &&
    r.shift==='shift' && r.angle<2 && r.parked && !r.hits && r.clear>0,JSON.stringify(r));
});

await check('метка, зеркало и выбор до старта (@app-novice-bay)',async()=>{
  const p=await stoppedClock(568,1);
  await p.evaluate(()=>{beginLesson('slow','chain');advance(.1)});
  assert.equal(await p.locator('#coach [data-guide]').count(),1);
  await p.locator('#coach [data-guide]').tap();
  const r=await p.evaluate(()=>{
    const {stop,ghost}=level.marks;
    pressKey('Enter');advance(19);pressKey('Enter');advance(.5);
    const hot=lastClear.left<=lastClear.right?'left':'right';
    return [game.lesson.mode,car.sel,stop.pts[0].u,ghost.u,/смотри/i.test(mirrorLabel(hot))];
  });
  assert.deepEqual(r,['guided','R',5.13,5.13,true]);
});

await check('ожидание перед обоими действиями в кармане (@app-novice-arc)',async()=>{
  const p=await stoppedClock(844);
  await driveMatrix(p,7);
});

await check('при пропуске тормоза предлагается ближайшая точка (@app-novice-restore)',async()=>{
  const {p,advance,hold}=await lesson(1280);
  await advance(10);
  await hold('left',2);
  await advance(7);
  await hold('center',1.2);
  await advance(20);
  assert.ok(await p.locator('#coach [data-restore]').isVisible());
  assert.match(await p.locator('#coach .cm').innerText(),/последнего шага/i);
});

await check('остановка, возврат, новое действие (@app-novice-restore)',async()=>{
  for(const n of [7,10,2]){
    const p=await stoppedClock(568,n-1,returning);
    const result=await p.evaluate(n=>{
      doAct('pause');doAct('guide');
      const until=stage=>{for(let i=0;i<1500 && (driveGuide!==stage || car.vel);i++) simTick(1/60);updateHUD()};
      pressKey('Enter');until(n===2?'shift':'turn');advance(.2);
      const first=bodyPos(),a=game.t;
      doAct('pause');
      if(!document.querySelector('[data-act=restore]'))return 'нет кнопки в паузе '+n;
      doAct('restore');
      if(n===2)pressKey('Enter');
      holdInput('left');advance(2);input.left=false;until('center');advance(.1);
      const second=bodyPos();
      holdInput('center');advance(1.3);input.center=false;
      if(n===10)pressKey('Enter');
      advance(20);
      if(game.done||game.parked)return 'автозачёт';
      if(n===10){
        if(driveGuide!=='stop'||car.vel||!goalPoseOk())return 'пропущен финиш '+driveGuide;
        doAct('pause');doAct('resume');advance(1);
        if(!game.waitDrive||car.vel||game.parked||!goalPoseOk())return 'пауза в зоне';
      }else if(driveGuide!=='retry')return 'пропущен финиш '+driveGuide;
      const t=game.t;
      holdInput('left');holdInput('center');holdInput('fwd');
      if(n===10){doAct('pause');$('overlay').querySelector('[data-act=restore]').click()}
      else $('coach').querySelector('[data-restore]')?.click();
      const restored=game.t===t && !game.hits && t>a && driveGuide==='center' && !car.vel &&
        !Object.values(input).some(Boolean) && !game.parked && !game.holdT;
      advance(2);
      const same=JSON.stringify(second)===JSON.stringify(bodyPos()) && JSON.stringify(second)!==JSON.stringify(first);
      game.hits=1;doAct('pause');doAct('restore');
      advance(.2);
      return [restored,same,game.hits,game.restores,!progPassed(level.def.name),goals.filter(e=>e.name==='level_start').length];
    },n);
    assert.deepEqual(result,[true,true,1,3,true,1],'уровень '+n+' '+JSON.stringify(result));
    await p.context().close();
  }
});
await check('ранний перехват показа (@app-novice-demo-block, @an-novice-demo-block)',async()=>{
  for(const saved of [false,true]){
    const p=await stoppedClock(1280);
    if(saved){
      await p.keyboard.press('Enter');
      assert.ok(await p.evaluate(()=>{advance(10);return canRestore()}));
    }
    await p.keyboard.press('Escape');
    await p.locator('[data-act="demo"]').click();
    assert.ok(await p.evaluate(()=>{advance(.2);return demoActive() && !game.checkpoint}));
    await p.keyboard.press('Space');
    await p.keyboard.press('Escape');
    const state=await p.evaluate(()=>{
      const offered=!!document.querySelector('#overlay [data-act="guide"],#overlay [data-act="restore"]');
      const intercepted=paused && game.demoSeen && !demoActive();
      doAct('guide');doAct('resume');selectGear('D');advance(10);doAct('restore');
      return {intercepted,offered,mode:game.lesson.mode,point:!!game.checkpoint,restores:game.restores};
    });
    assert.deepEqual(state,{intercepted:true,offered:false,mode:'manual',point:false,restores:0},JSON.stringify({saved,state}));
    if(saved){
      await p.evaluate(()=>win());
      assert.deepEqual((await events(p,'level_win')).map(e=>[e.demo_seen,e.demo,e.restored]),[[1,0,0]]);
      await p.locator('[data-act="again"]').click();
    }else await p.keyboard.press('r');
    assert.deepEqual(await events(p,'novice_help'),[]);
    await p.keyboard.press('Escape');
    await p.locator('[data-act="guide"]').click();
    await p.keyboard.press('Enter');
    assert.deepEqual(await p.evaluate(()=>{advance(10);doAct('restore');return [game.demoSeen,game.restores]}),[false,1]);
    assert.deepEqual((await events(p,'novice_help')).map(e=>e.action),['enable','restore']);
    await p.context().close();
  }
});

await check('срок жизни остановки (@app-novice-reset)',async()=>{
  const p=await stoppedClock(667,null,returning);
  for(const action of ['restart','demo','other','mainmenu']){
    const r=await p.evaluate(action=>{
      openLevel(6,'pick');doAct('pause');doAct('guide');
      const empty=!game.checkpoint;
      selectGear('D');advance(10);
      const saved=!!game.checkpoint;
      if(action==='other')openLevel(9,'pick');else doAct(action);
      if(demo)stopDemo();
      doAct('restore');
      return [empty,saved,!game.checkpoint,!game.restores];
    },action);
    assert.deepEqual(r,[true,true,true,true],action+JSON.stringify(r));
  }
});

await check('двойной возврат, отключение и явный финиш (@app-novice-record, @an-novice-restore)',async()=>{
  const p=await stoppedClock(667);
  await p.locator(gear).tap();
  await p.evaluate(()=>{advance(10);holdInput('left');advance(2);input.left=false;advance(8)});
  for(let i=0;i<2;i++){
    await p.evaluate(()=>{holdInput('center');advance(1.1);input.center=false;advance(22)});
    await p.locator('[data-restore]').tap();
    assert.equal(await p.evaluate(()=>progPassed(level.def.name)),false);
  }
  await p.evaluate(()=>{
    holdInput('center');advance(1.1);input.center=false;
    for(let i=0;i<600&&driveGuide!=='stop';i++)simTick(1/60);
    holdInput('back');input.back=false;advance(.8);
    doAct('pause');doAct('unguided');advance(1);
  });
  await p.locator('.cfin').tap();
  const r=await p.evaluate(()=>{
    finishLevel();
    return [game.restores,game.done,progOf(level.def.name).n,profStats().passed,profStats().clean,nextLevel(game.li),ovCard.innerText.includes('Пройдено с помощью')];
  });
  assert.deepEqual(r,[2,true,1,1,0,9,true]);
  assert.deepEqual((await events(p,'novice_help')).map(e=>e.action),['offer','restore','offer','restore','skip']);
  assert.equal((await events(p,'level_start')).length,1);
  assert.deepEqual((await events(p,'level_win')).map(e=>[e.restored,e.restore_count,e.guide_used,e.assist,e.clean,e.hits]),[[1,2,1,0,0,0]]);
  await p.reload();
  await p.locator(button('play')).tap();
  assert.deepEqual(await p.evaluate(()=>[game.li,!!driveGuide,progOf(LEVELS[6].name).n]),[9,false,1]);
});

await check('до первой остановки уехать можно только вручную или заново (@app-novice-reset)',async()=>{
  for(const n of [7,10,2]){
    const p=await stoppedClock(568,n-1,returning);
    const r=await p.evaluate(()=>{
      doAct('pause');doAct('guide');pressKey('Enter');advance(1);
      const wall=level.obs.find(o=>o.kind==='car'||o.kind==='wall');
      setBody(wall.u,wall.v,wall.yaw||0);advance(.4);
      const failed=[game.hits>0,driveGuide,!game.checkpoint,!document.querySelector('[data-restore]')];
      doAct('pause');doAct('restore');
      return [...failed,paused,!game.restores];
    });
    assert.deepEqual(r,[true,'retry',true,true,true,true]);
    await p.context().close();
  }
});

await check('метрики двух систем на маршруте (@an-novice-steps)',async()=>{
  const p=await driveToFinish(667);
  await p.evaluate(()=>{
    window.metrika=[]; window.METRIKA_ID=1;
    window.ym=(id,kind,name,props)=>metrika.push({kind,name,...props});
    doAct('next');
    const until=stage=>{for(let i=0;i<1500 && (driveGuide!==stage || stage!=='stop' && car.vel);i++) simTick(1/60)};
    pressKey('Enter');until('turn');
    holdInput('left');until('center');input.left=false;
    holdInput('center');until('shift');input.center=false;
    pressKey('Enter');until('stop');
    for(let i=0;i<120;i++)simTick(1/60);
    doAct('pause');doAct('resume');
    for(let i=0;i<120;i++)simTick(1/60);
  });
  const approach=['move','at_turn','turn','straight','shift','zone_wait'];
  assert.deepEqual((await events(p,'novice_step')).map(e=>e.step),approach);
  assert.equal((await events(p,'level_win')).length,1);
  await p.evaluate(()=>{
    holdInput('back');
    for(let i=0;i<80;i++)simTick(1/60);
    input.back=false;finishLevel();finishLevel();
  });
  assert.deepEqual((await events(p,'level_start')).map(e=>[e.li,e.lesson_mode,e.entry]),[[7,'guided','first'],[10,'guided','chain']]);
  const steps=await events(p,'novice_step');
  assert.deepEqual(steps.map(e=>e.step),[...approach,'brake','parked']);
  assert.ok(steps.every(e=>e.li===10 && e.lesson_mode==='guided'));
  assert.deepEqual(await p.evaluate(()=>metrika.filter(e=>e.name==='novice_step').map(({kind,...e})=>e)),steps);
  assert.deepEqual((await events(p,'level_win')).map(e=>[e.li,e.guide_used,e.restored,e.demo_seen]),[[7,1,0,0],[10,1,0,0]]);
  await p.keyboard.press('r');
  assert.deepEqual((await events(p,'level_start')).map(e=>e.via),['play','next','again']);
});

await check('отказ и перехват показа (@an-novice-scope)',async()=>{
  const p=await stoppedClock();
  await skipIntro(p);
  await p.evaluate(()=>{win();doAct('again');startDemo();stopDemo();win()});
  assert.deepEqual((await events(p,'level_win')).map(e=>[e.guide_used,e.demo_seen]),[[0,0],[0,1]]);
  assert.deepEqual((await events(p,'novice_help')).map(e=>e.action),['skip']);
  const ok=await p.evaluate(()=>{
    delete window.rybbit;openLevel(9,'pick');doAct('pause');doAct('guide');pressKey('Enter');advance(1);return car.vel<0;
  });
  assert.ok(ok);
});

await check('ученик читает короткие команды в тупике (@app-drive-transition)',async()=>{
  const p=await stoppedClock(568,9);
  await learnParking(p);
  assert.deepEqual(await p.evaluate(()=>[game.done,game.hits]),[true,0]);
});

await check('остановка из паузы не заменяет тормоз игрока (@app-finish-scope)',async()=>{
  for(const skipHelp of [true,false]){
    const p=await stoppedClock();
    const before=await p.evaluate(skipHelp=>{
      selectGear('D');advance(10);holdInput('left');advance(2);input.left=false;advance(8);
      holdInput('center');advance(1.1);input.center=false;
      for(let i=0;i<600&&driveGuide!=='stop';i++)simTick(1/60);
      doAct('pause');doAct(skipHelp?'unguided':'resume');advance(15);
      return [game.parked,game.done,goalPoseOk(),car.vel];
    },skipHelp);
    assert.deepEqual(before,[false,false,true,0]);
    await visibleCommand(p,/тормоз/i,'back');
    await p.locator(brake).tap();
    assert.ok(await p.evaluate(()=>{advance(.8);return game.parked && !game.done}));
    await p.context().close();
  }
});

await check('отпускание газа после парковки с инструктором (@app-finish-release)',async()=>{
  const {p,advance}=await parkWithGuide(667);
  assert.equal(await p.evaluate(()=>driveGuide),'held');
  await p.locator('#tgear [data-gear="P"]').tap();
  assert.match((await advance(.1)).coach,/стоим.*завершить/is);
  assert.equal(await p.evaluate(()=>game.parked && !game.done),true);
  await p.locator('[data-hold="fwd"]').tap();
  const pedal=await p.evaluate(()=>({pressed:input.fwd,active:!!document.querySelector('[data-hold="fwd"].act')}));
  const {hits,parked,v}=await advance(1);
  assert.deepEqual({...pedal,hits,parked,moving:v>0},{pressed:false,active:false,hits:0,parked:false,moving:true});
});

await check('выезд из зоны с инструктором и пауза в дуге (@app-finish-resume)',async()=>{
  for(const action of ['fwd','D','R']){
    const p=await stoppedClock();
    const r=await p.evaluate(action=>{
      selectGear('D');advance(10);holdInput('left');advance(2);input.left=false;
      doAct('pause');doAct('resume');holdInput('center');advance(2);input.center=false;
      const lock=car.steer===-CAR.maxSteer;
      holdInput('fwd');advance(8);holdInput('center');advance(1.1);input.center=false;
      for(let i=0;i<600&&driveGuide!=='stop';i++)simTick(1/60);
      holdInput('back');input.back=false;advance(1);
      const parked=game.parked;
      if(action==='fwd')holdInput('fwd');else selectGear(action);
      advance(.2);
      return [lock,parked,!game.parked,!game.done,Math.abs(car.vel)>0,!game.holdT];
    },action);
    assert.deepEqual(r,[true,true,true,true,true,true],action+JSON.stringify(r));
    await p.context().close();
  }
});

await check('удержание с боковым смещением (@app-finish-finger)',async()=>{
  const p=await stoppedClock(667,9);
  for(const time of [0,.75]){
    const r=await p.evaluate(time=>{
      openLevel(9,'pick');
      setBody(2.31,-9.8,level.goal.th);car.sel='D';car.gear=1;car.vel=1.15;game.moved=true;
      holdInput('back');advance(time);input.back=false;advance(2);
      return [goalPoseOk(),game.parked,car.vel];
    },time);
    assert.deepEqual(r,[true,true,0]);
  }
});
await check('неверная D у стены и выход в список (@app-drive-transition)',async()=>{
  const p=await stoppedClock(667,9);
  await p.evaluate(()=>{selectGear('D');advance(1)});
  await visibleCommand(p,/тормоз/i,'back');
  await p.evaluate(()=>{holdInput('back');advance(.5)});
  await visibleCommand(p,/R.*назад/i,'R');
  assert.ok(await p.evaluate(()=>{
    openLevel(6,'pick');beginLesson('guided','first');selectGear('D');advance(10);doAct('pause');doAct('menu:levels');doAct('back');doAct('resume');
    return !game.lesson.chain && !canRestore() && !driveGuide;
  }));
});

await check('видимые подписи зеркал и объяснение возврата (@app-novice-bay)',async()=>{
  for(const [width,height] of phoneSizes){
    const p=await stoppedClock(width,1);
    await p.setViewportSize({width,height});
    await p.evaluate(()=>{beginLesson('slow','chain');advance(.1)});
    await visibleCommand(p,/замедлен/i,'D');
    const r=await p.evaluate(()=>{
      pressKey('Enter');advance(19);pressKey('Enter');advance(1);
      const kind=lessonMirror(), rect=mirrorRects()[kind];
      ctx.font='10px ui-sans-serif,system-ui';
      const fits=ctx.measureText(mirrorLabel(kind)).width+12<=rect.w;
      holdInput('left');advance(2);input.left=false;advance(12);holdInput('center');advance(1.2);input.center=false;advance(24);
      return [fits,driveGuide,$('coach').innerText];
    });
    assert.ok(r[0] && r[1]==='retry' && /тормоз/i.test(r[2]),JSON.stringify(r));
    await p.context().close();
  }
});
await check('короткий тормоз учитывается на № 1 (@an-first-drive-steps)',async()=>{
  const p=await stoppedClock(667,6,returning);
  await p.evaluate(()=>{inBay(7);advance(.35);holdInput('back');input.back=false;advance(1)});
  assert.equal((await events(p,'first_drive_step')).filter(e=>e.step==='brake').length,1);
});

await check('инструктор не начинает с выкрученным рулём (@app-novice-choice)',async()=>{
  for(const n of [7,10,2]){
    const p=await stoppedClock(667,n-1,returning);
    const ok=await p.evaluate(()=>{
      holdInput('left');advance(2);input.left=false;
      doAct('pause');doAct('guide');
      const wheel=!driveGuide;
      doAct('resume');holdInput('center');advance(2);input.center=false;
      pressKey('KeyJ');doAct('pause');doAct('guide');
      return wheel && car.hand && !driveGuide;
    });
    assert.ok(ok);
    await p.context().close();
  }
});

await check('системное сообщение не вытесняет старт (@app-drive-transition)',async()=>{
  const p=await stoppedClock(1280,0);
  const r=await p.evaluate(()=>{
    toast(GPU_NOTE,8);advance(.5);const active=$('coach').innerText;
    advance(8);return [active,$('coach').innerText];
  });
  assert.match(r[0],/Нажми Enter/);assert.match(r[0],/аппаратное ускорение/);
  assert.doesNotMatch(r[1],/аппаратное ускорение/);
});

await check('кузова и оба режима старта на ПК (@app-novice-arc)',async()=>{
  for(const body of ['sedan','muscle']) for(const real of [false,true]){
    const p=await stoppedClock(1280);
    await p.evaluate(([body,real])=>{
      setApply('vehicle',body==='muscle'?'1':'0');
      setApply('brakeStart',real?'1':'0');
      restartByPlayer();advance(.2);
    },[body,real]);
    if(real) await p.keyboard.down('Space');
    await p.keyboard.press('Enter');
    if(real) await p.keyboard.up('Space');
    await p.evaluate(()=>advance(10));
    for(const [key,t] of [['ArrowLeft',8],['x',1.2]]){
      await p.keyboard.down(key);
      await p.evaluate(s=>advance(s),t);
      await p.keyboard.up(key);
    }
    await p.evaluate(()=>{for(let i=0;i<600 && !goalPoseOk();i++)simTick(1/60)});
    await p.keyboard.press('Space');await p.evaluate(()=>advance(.9));await p.keyboard.press('y');
    assert.deepEqual(await p.evaluate(()=>[playerBody,!!opt.brakeStart,game.done,game.hits]),[body,real,true,0]);
    await p.context().close();
  }
});
await check('поворот телефона в дуге и смена камеры (@app-novice-choice)',async()=>{
  const p=await stoppedClock(667);
  await p.evaluate(()=>{selectGear('D');advance(10);holdInput('left');advance(2)});
  await p.setViewportSize({width:375,height:667});
  await p.locator('#rotate').waitFor();
  await p.evaluate(()=>advance(2));
  assert.deepEqual(await p.evaluate(()=>[car.vel,!!input.left,!!document.querySelector('.drive-cue'),!!game.checkpoint]),[0,false,false,true]);
  await p.setViewportSize({width:667,height:375});
  await p.locator('#rotate').waitFor({state:'hidden'});
  await p.evaluate(()=>advance(.1));
  await visibleCommand(p,/газ/i,'fwd');
  await p.locator('[data-hold=fwd]').tap();
  await p.evaluate(()=>advance(9));
  for(let i=0;i<3;i++){
    await p.locator('#tview').tap();await refresh(p);
    await visibleCommand(p,/выпрям/i,'center');
  }
});

await check('гараж без подсветки после финиша и целиком внутри зоны (@app-novice-reference)',async()=>{
  const p=await stoppedClock(667,8);
  const a=await p.evaluate(()=>{
    doAct('guide');selectGear('D');advance(24);selectGear('R');
    holdInput('left');advance(8);input.left=false;holdInput('center');advance(12);input.center=false;
    holdInput('back');advance(1);input.back=false;
    const c=bodyPos(),g=level.goal,f=fuv(g.th);
    const inside=carCorners(c.u,c.v,car.th).every(pt=>Math.abs((pt.u-g.u)*f.u+(pt.v-g.v)*f.v)<g.l/2);
    return [game.parked,inside,['left','right','center'].some(mirrorHot),$('coach').innerText,curPhase?.act];
  });
  assert.deepEqual(a.slice(0,3),[true,true,false],JSON.stringify(a));
  assert.match(a[3],/в гараже/i);
  assert.doesNotMatch(a[4],/0,3 м/);
});

await check('инструктор тормозит у линии, ждём R (@app-novice-slow, @app-novice-wait)',async()=>{
  for(const width of [568,1280]){
    const p=await stoppedClock(width,1);
    const runs=await p.evaluate(()=>[1,8].flatMap(i=>[20,30,60].map(hz=>{
      openLevel(i,'pick');beginLesson(i===1?'slow':'guided','chain');selectGear('D');
      let frames=0;
      for(let j=0;j<hz*30&&driveGuide!=='shift';j++){
        simTick(1/hz);
        if(!['brake','line'].includes(driveGuide)) continue;
        updateHUD();
        const el=$('coach').querySelector('.cm');
        if(el.innerText===(MOB?'Я торможу. Жди команды R':'Я торможу. Жди команды') && el.scrollWidth<=el.clientWidth+1 &&
          !document.querySelector('.shift-cue,.drive-cue')) frames++;
      }
      advance(2,hz);
      return {i,hz,seconds:frames/hz,stage:driveGuide,u:bodyPos().u,vel:car.vel,sel:car.sel,command:$('coach').innerText};
    })));
    for(const r of runs) assert.ok(r.seconds>=1 && r.stage==='shift' && Math.abs(r.u-(r.i===1?5.13:-6.33))<.1 &&
      !r.vel && r.sel==='D' && (width===568?/Нажми R/:/Нажми Enter/).test(r.command),JSON.stringify(r));
  }
});

await check('памятки кармана и гаража (@app-novice-reference)',async()=>{
  const p=await stoppedClock(568,1);
  for(const i of [1,8]){
    await p.evaluate(i=>{openLevel(i,'pick');showTask()},i);
    const text=await p.locator('#overlay').innerText();
    assert.match(text,i===1?/0,3–0,5 м — ориентир/:/0,3 м — ориентир/);
    assert.match(text,/для зачёта.*остановись.*кузов.*зон/i);
    if(i===1){
      assert.match(text,/голубой линии.*за кормой/i);
      assert.doesNotMatch(text,/полкорпуса|задняя ось/i);
    }
  }
});

await check('контроль геометрии гаража и обеих дуг параллельной парковки по заданным углам (@app-novice-fade)',async()=>{
  const p=await stoppedClock(667,8);
  const runs=await p.evaluate(()=>{
    const until=fn=>{for(let i=0;i<1500&&!fn();i++)simTick(1/60)};
    const brake=()=>{holdInput('back');advance(.5)};
    const wheel=(key,s)=>{holdInput(key);advance(s);input[key]=false};
    const roll=()=>{input.back=false};
    const finish=()=>{
      until(()=>goalPoseOk()||game.hits);
      brake();advance(.4);pressKey('KeyY');roll();
      return [game.li+1,game.lesson.mode,game.done,game.hits];
    };
    beginLesson('manual','chain');
    selectGear('D');until(()=>bodyPos().u<-6.23);brake();
    selectGear('R');wheel('left',1.8);roll();
    until(()=>deg(angNorm(car.th))>=-46.5);brake();wheel('center',1.2);roll();
    const garage=finish();doAct('next');doAct('unguided');
    selectGear('D');until(()=>bodyPos().v>4.88);brake();
    selectGear('R');wheel('right',1.8);roll();
    until(()=>deg(angNorm(car.th))<-42);brake();wheel('center',1.1);roll();
    const from=bodyPos();until(()=>Math.hypot(bodyPos().u-from.u,bodyPos().v-from.v)>=.4);
    brake();wheel('left',1.8);roll();
    until(()=>deg(angNorm(car.th))>-2);brake();wheel('center',1.1);selectGear('D');roll();
    return [garage,finish()];
  });
  assert.deepEqual(runs,[[9,'manual',true,0],[1,'manual',true,0]]);
  assert.deepEqual((await events(p,'novice_step')).map(e=>[e.li,e.step]),[...['move','at_turn','shift','turn','straight','brake','parked'].map(s=>[9,s]),[1,'move'],[1,'parked']]);
});

async function garage(width=667){
  const p=await stoppedClock(width,8);
  assert.equal(await p.evaluate(()=>driveGuide),'');
  await p.keyboard.press('Escape');
  await p.locator(button('guide')).click();
  return p;
}

await check('гараж одним пальцем (@app-garage-shift)',async()=>{
  for(const w of [568,1280]){
    const p=await garage(w);
    const shift=g=>w<1000?p.locator('#tgear [data-gear="'+g+'"]').tap():p.keyboard.press('Enter');
    for(const delay of [0,.05,.083,.15,.25,.5,1,3,15]){
      await p.keyboard.press('r');
      await shift('D');
      await p.evaluate(()=>advance(1));
      await shift('R');
      const stopped=await p.evaluate(()=>{
        if(car.sel!=='D') return 'включена R на ходу';
        advance(24);holdInput('back');advance(.2);selectGear('R');advance();
        return [car.sel,car.vel,$('coach').innerText.trimEnd(),!!document.querySelector('.drive-cue[data-gear=R]')];
      });
      assert.deepEqual(stopped,['D',0,'Отпусти тормоз',false]);
      await p.evaluate(t=>{input.back=false;advance(t)},delay);
      if(w<1000) await visibleCommand(p,/нажми R/i,'R');
      await shift('R');await shift('R');
      assert.deepEqual(await p.evaluate(()=>{advance(2);return [car.sel,car.vel,game.hits,driveGuide]}),
        ['R',0,0,'turn'],'пауза '+delay);
    }
    await p.evaluate(()=>{restartByPlayer();leaveLesson(true);restartByPlayer();advance()});
    assert.equal(await p.evaluate(()=>driveGuide),'');
    await p.evaluate(()=>{setApply('brakeStart','1');doAct('pause');doAct('guide')});
    assert.equal(await p.locator(button('guide')).count(),0);
    await p.evaluate(()=>{doAct('resume');selectGear('D')});
    assert.equal(await p.evaluate(()=>car.sel),'P');
    await p.context().close();
  }
});

await check('гараж только от метки (@app-garage-position)', async()=>{
  const p=await garage();
  const fail=await p.evaluate(()=>{
    const errors=[];
    for(const d of [1,0.141,0.14,0,-0.14,-0.141,-1.66,-2.57]) for(const delay of [0,.25,1]){
      restartByPlayer();selectGear('D');
      const m=level.marks.ghost;
      setBody(m.u+d,m.v,m.th);lastClear=clearances();
      holdInput('back');advance(.3);input.back=false;advance(delay+.02);
      if(d<-.14){
        if(!/назад|нажми R/i.test($('coach').innerText))errors.push([d,'нет коррекции']);
        selectGear('R');
        for(let i=0;i<600 && !game.hits;i++){
          simTick(1/60);
          if(driveGuide==='turn') break;
        }
      } else {
        advance(10);
        selectGear('R');
      }
      advance(.2);
      if(driveGuide!=='turn'||Math.abs(bodyPos().u-m.u)>.140001||car.vel||game.hits)
        errors.push([d,delay,driveGuide,bodyPos().u,car.vel,game.hits]);
    }
    for(const [lat,angle,hits] of [[.25,0,0],[0,2,0],[0,0,1]]){
      restartByPlayer();selectGear('D');
      const m=level.marks.ghost;
      setBody(m.u,m.v+lat,m.th+rad(angle));game.hits=hits;
      advance(1);selectGear('R');advance(.2);
      if(driveGuide!=='retry'||canRestore())errors.push([lat,angle,hits,driveGuide]);
    }
    return errors;
  });
  assert.deepEqual(fail,[]);
});

await check('косой гараж по видимым командам (@app-garage-arc)',async()=>{
  const p=await garage();
  const result=await p.evaluate(()=>{
    let passed=0;
    const delays=[0,.10,.15,.25,.35,.50,.75,1,3,15].map(t=>[t,t,t,t]);
    delays.push([0,15,0,0],[0,0,15,0],[0,0,0,15]);
    for(const body of ['sedan','muscle']){
      setApply('vehicle',body==='muscle'?'1':'0');
      for(const hz of [30,60,120]) for(const delay of delays){
        const [line,turn,center,brake]=delay;
        restartByPlayer();beginLesson('guided','chain');hideOv();
        const go=t=>advance(t,hz), hold=(k,t)=>{holdInput(k);go(t);input[k]=false};
        const wait=re=>{
          for(let i=0;i<30*hz;i++){
            simTick(1/hz);
            if(i%Math.max(1,hz/30)) continue;
            updateHUD();
            if(re.test($('coach').querySelector('.cm').textContent)) return;
            if(game.hits) break;
          }
          throw Error(String(re));
        };
        try{
          if(playerBody!==body)throw Error('кузов');
          selectGear('D');wait(/Я торможу/);go(line);
          if(line) hold('back',.25);
          wait(/Нажми R/);selectGear('R');wait(/Держи.*влево/);
          go(turn);hold('right',.3);hold('left',.2);go(.3);
          if(car.vel||!car.steer) throw Error('частичный поворот');
          hold('left',2);wait(/Держи 0/);go(center);
          if(car.vel||Math.abs(turnAngle())>rad(1))throw Error('дуга');
          hold('center',.15);go(.3);
          if(car.vel||!car.steer)throw Error('раннее отпускание');
          hold('center',1.2);wait(/Нажми ТОРМОЗ/);go(brake);finishLevel();
          if(game.done||game.parked||!goalPoseOk())throw Error('ждём тормоз');
          hold('back',.1);go(.8);
          if(!game.parked||game.done||game.hits)throw Error('ожидание финиша');
          finishLevel();
          if(!game.done)throw Error('финиш');
          passed++;
        }catch(e){return {body,hz,delay,passed,at:e.message,command:$('coach').innerText,hits:game.hits,vel:car.vel,angle:deg(turnAngle())}}
      }
    }
    return passed;
  });
  assert.equal(result,78,JSON.stringify(result));
});

await check('пауза и отмена касания в гараже (@app-garage-pause)',async()=>{
  const p=await garage();
  await p.evaluate(()=>{selectGear('D');advance(24)});
  await p.locator('#tgear [data-gear=R]').tap();
  const left=p.locator('[data-hold=left]').first();
  const box=await left.boundingBox();
  await p.mouse.move(box.x+10,box.y+10);
  await p.mouse.down();
  await p.evaluate(()=>advance(.2));
  await p.mouse.move(20,20);
  await p.mouse.up();
  assert.ok(await p.evaluate(()=>{advance(2);return !car.vel && !input.left && !heldControls.size}));
  await p.mouse.move(box.x+10,box.y+10);
  await p.mouse.down();
  await p.evaluate(()=>advance(2));
  await p.keyboard.press('Escape');
  assert.ok(await p.evaluate(()=>paused && !heldControls.size && !input.left && !document.querySelector('[data-hold].act')));
  await p.mouse.up();
  await p.keyboard.press('Escape');
  await p.evaluate(()=>{pressKey('KeyC');advance(15)});
  await visibleCommand(p,/ГАЗ/,'fwd');
  await p.locator('[data-hold=fwd]').first().tap();
  await p.evaluate(()=>advance(8));
  await visibleCommand(p,/Держи 0/,'center');
  await p.evaluate(()=>{
    const el=document.querySelector('[data-hold=center]');
    el.dispatchEvent(new PointerEvent('pointerdown',{pointerId:99}));
    advance(.2);
    el.dispatchEvent(new PointerEvent('pointercancel',{pointerId:99}));
    advance(15);
  });
  assert.ok(await p.evaluate(()=>!car.vel && car.steer && !input.center && !heldControls.size));
  await p.setViewportSize({width:375,height:667});
  await p.locator('#rotate').waitFor();
  await p.setViewportSize({width:667,height:375});
  await p.locator('#rotate').waitFor({state:'hidden'});
  await p.evaluate(()=>{
    holdInput('center');advance(1.3);input.center=false;
    window.dispatchEvent(new Event('blur'));advance(15);
  });
  await visibleCommand(p,/ГАЗ/,'fwd');
  const stopped=await p.evaluate(()=>{
    holdInput('fwd');advance(15);
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));advance(15);
    return [car.vel,game.hits,game.parked,game.done,game.waitDrive];
  });
  assert.deepEqual(stopped,[0,0,false,false,true]);
  await visibleCommand(p,/ТОРМОЗ/,'back');
  await p.locator('[data-hold=back]').first().tap();
  assert.ok(await p.evaluate(()=>{advance(1);return game.parked && !game.done}));
});

await check('две остановки в гараже (@app-garage-restore) (@an-novice-garage)',async()=>{
  const p=await garage();
  const value=await p.evaluate(()=>{
    selectGear('D');advance(24);
    const saved=opt.camMode;
    if(!canRestore() || game.checkpoint.stage!=='shift')return 'нет точки перед R';
    selectGear('R');pressKey('KeyC');advance(2);
    doAct('pause');doAct('restore');
    if(opt.camMode!==saved || car.sel!=='D' || driveGuide!=='shift')return 'первая точка';
    selectGear('R');holdInput('left');advance(8);input.left=false;
    if(!canRestore() || game.checkpoint.stage!=='center')return 'нет второй точки';
    const checkpoint=game.checkpoint;
    game.checkpoint={...checkpoint,id:game.attemptId-1};
    if(canRestore())return 'чужая точка';
    game.checkpoint=checkpoint;
    holdInput('center');advance(1.2);input.center=false;
    game.hits++;const elapsed=game.t;
    doAct('pause');doAct('restore');
    if(!game.hits||game.t<elapsed||car.vel||driveGuide!=='center'||car.sel!=='R')return 'потеря после возврата';
    holdInput('center');advance(10);input.center=false;holdInput('back');advance(1);input.back=false;
    finishLevel();finishLevel();
    const progress=progOf(LEVELS[8].name);
    return [game.restores,!canRestore(),game.done,progress?.n,progress?.returns,progress?.clean,nextLevel(8)];
  });
  assert.deepEqual(value,[2,true,true,1,1,0,0]);
  assert.deepEqual((await events(p,'level_start')).map(e=>[e.li,e.lesson_mode,e.entry]),[[9,'manual','other']]);
  assert.deepEqual((await events(p,'novice_step')).map(e=>e.step),['move','at_turn','shift','turn','straight','brake','parked']);
  assert.deepEqual((await events(p,'novice_help')).map(e=>[e.action,e.point]),[['enable','none'],['restore','turn'],['restore','straight']]);
  assert.deepEqual((await events(p,'level_win')).map(e=>[e.li,e.guide_used,e.restored,e.restore_count,e.clean,e.demo,e.demo_seen]),[[9,1,1,2,0,0,0]]);
});

await check('старая вкладка гостя сохраняет прогресс после новой (@app-garage-storage)',async()=>{
  const p=await garage();
  const old=await p.context().newPage();
  const legacy=process.env.DRIVE_LEGACY;
  await old.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:legacy?readFileSync(legacy,'utf8'):html}):r.abort());
  await old.goto(url);
  const won=await p.evaluate(()=>{
    const name=level.def.name;
    progAdd(name,18,0);game.restores=2;win();
    return progOf(name);
  });
  assert.equal(won.n,2);
  assert.equal(won.clean,1);
  assert.equal(won.best,18);
  assert.equal(won.bestHits,0);
  assert.equal(won.returns,1);
  const lost=await old.evaluate(real=>{
    if(real) progAdd(LEVELS[6].name,21,0);
    else {
      const data=JSON.parse(localStorage.getItem('trainer_progress'));
      delete data.__novice_returns_v1.l9;
      localStorage.setItem('trainer_progress',JSON.stringify(data));
    }
    return !JSON.parse(localStorage.getItem('trainer_progress')).__novice_returns_v1?.l9;
  },!!legacy);
  assert.ok(lost);
  await p.reload();
  const result=await p.evaluate(()=>{
    const name=LEVELS[8].name;
    const merged=progOf(name);
    progAdd(name,15,0);
    const fresh=progOf(name);
    localStorage.clear();
    return [merged?.n,merged?.best,fresh.n,fresh.best,fresh.bestHits,fresh.clean,progPassed(name)];
  });
  assert.deepEqual(result,[2,18,3,15,0,2,false]);
});

await check('две дуги с ожиданием 15 секунд (@app-parallel-guide)',async()=>{
  for(const w of [568,1280]){
    const p=await stoppedClock(w,8);
    await p.evaluate(()=>{beginLesson('guided','chain');win();doAct('next');advance()});
    const phone=w<1000;
    const commandVisible=async (re,cue)=>{
      if(phone) return visibleCommand(p,re,cue);
      const el=p.locator('#coach .cm');
      assert.ok(await el.isVisible());
      assert.match(await el.innerText(),re);
    };
    const shift=async g=>phone?p.locator('#tgear [data-gear='+g+']').tap():p.keyboard.press('Enter');
    const stop=async(stage,command,cue)=>{
      const state=await p.evaluate(()=>{
        advance(15);
        const snapshot=JSON.stringify(car);
        advance(15);
        return [driveGuide,car.vel,game.hits,snapshot===JSON.stringify(car),game.checkpoint?.stage];
      });
      assert.deepEqual(state,[stage,0,0,true,stage],JSON.stringify(state));
      await commandVisible(command,cue);
    };
    const wheel=k=>p.evaluate(k=>{holdInput(k); advance(2);input[k]=false;},k);
    assert.equal(await p.evaluate(()=>game.lesson.mode),'guided');
    await shift('D');
    await p.evaluate(()=>{advance(1);selectGear('R');advance(24)});
    await stop('shift',/Нажми (R|Enter).*назад/,'R');
    await shift('R');
    await p.evaluate(()=>{holdInput('left');advance(15);input.left=false});
    await commandVisible(/вправо/,'right');
    assert.ok(await p.evaluate(()=>!car.vel && !car.steer));
    await wheel('right');
    await stop('center',/Держи (0|X)/,'center');
    await wheel('center');
    await stop('turn',/влево/,'left');
    await wheel('left');
    await stop('straight',/Держи (0|X)/,'center');
    await wheel('center');
    await p.evaluate(()=>advance(15));
    await commandVisible(/Нажми (D|Enter).*вперёд/,'D');
    await shift('D');
    assert.deepEqual(await p.evaluate(()=>{advance(16);return [driveGuide,game.parked,goalPoseOk(),game.hits,car.vel]}),['stop',false,true,0,0]);
    await p.evaluate(()=>{holdInput('back');input.back=false;advance(1);finishLevel()});
    assert.ok(await p.evaluate(()=>game.done && !game.restores));
    assert.deepEqual((await events(p,'novice_step')).filter(e=>e.li===1).map(e=>e.step),
      ['move','at_turn','shift','turn','straight','brake','parked']);
  }
});

await check('возврат после касания на второй дуге (@app-parallel-restore)',async()=>{
  const p=await stoppedClock(667,0);
  const r=await p.evaluate(()=>{
    doAct('guide');selectGear('D');advance(24);
    const restore=()=>{doAct('pause');doAct('restore');advance(.2);return [driveGuide,car.vel,game.restores]};
    const shift=restore();
    selectGear('R');holdInput('right');advance(8);input.right=false;
    holdInput('center');advance(.25);
    const first=restore();
    holdInput('center');advance(4);input.center=false;
    holdInput('left');advance(2);game.hits++;setDriveGuide('retry');
    doAct('restore');advance(1);
    const second=[driveGuide,car.vel,game.restores,game.hits,car.steer,input.left];
    holdInput('left');advance(9);input.left=false;
    holdInput('center');advance(2);input.center=false;selectGear('D');advance(6);
    holdInput('back');advance(1);finishLevel();
    return [shift,first,second,game.done,game.restores];
  });
  assert.deepEqual(r,[['shift',0,1],['center',0,2],['turn',0,3,1,0,false],true,3]);
  const win=(await events(p,'level_win')).at(-1);
  assert.ok(win.restored && !win.clean && win.restore_count===3);
});

await check('пауза на ходу, новый шаг после касания и памятка (@app-parallel-restore)',async()=>{
  const p=await stoppedClock(667,0);
  const state=await p.evaluate(()=>{
    doAct('guide');selectGear('D');advance(24);selectGear('R');
    holdInput('right');advance(2);doAct('pause');doAct('resume');advance(3);
    const pausedAt=[car.vel,game.waitDrive,input.right];
    holdInput('fwd');input.fwd=false;advance(7);
    const after=driveGuide;
    holdInput('center');advance(3);input.center=false;
    holdInput('left');advance(2);
    game.hits++;setDriveGuide('retry');doAct('restore');
    holdInput('left');advance(9);input.left=false;
    const latest=game.checkpoint?.stage;
    doAct('pause');doAct('restore');advance(.2);
    const returned=[driveGuide,game.hits,game.restores];
    showTask();
    return [pausedAt,after,latest,returned,ovEl.innerText];
  });
  assert.deepEqual(state.slice(0,4),[[0,true,false],'center','straight',['straight',1,2]]);
  assert.doesNotMatch(state[4],/HUD|крути руль, пока машина катится/i);
  assert.match(state[4],/инструктор.*останов/i);
});

await check('нажатый заранее тормоз в зоне №5 (@app-parallel-guide)',async()=>{
  const p=await stoppedClock(1280,0);
  const result=await p.evaluate(()=>{
    doAct('guide');selectGear('D');advance(24);selectGear('R');
    const hold=(key,t)=>{holdInput(key);advance(t);input[key]=false};
    hold('right',9);hold('center',4);hold('left',9);hold('center',2);
    selectGear('D');
    for(let i=0;i<300&&!goalPoseOk();i++)simTick(1/60);
    const before=[driveGuide,car.vel>0,goalPoseOk()];
    holdInput('back');advance(3);
    return [before,driveGuide,game.parked,game.done,game.hits];
  });
  assert.deepEqual(result,[['approach',true,true],'held',true,false,0]);
});

await check('Enter сразу после возврата меняет передачу один раз (@app-garage-restore)',async()=>{
  const p=await garage(1280);
  await p.evaluate(()=>{pressKey('Enter');advance(24);doAct('pause')});
  const focus=await p.locator(button('restore')).evaluate(el=>{
    el.focus();el.click();return document.activeElement===el;
  });
  assert.equal(focus,false);
  await p.keyboard.press('Enter');
  assert.deepEqual(await p.evaluate(()=>[car.sel,game.restores]),['R',1]);
});

await check('три ожидания по 15 секунд (@app-garage-arc)',async()=>{
  const p=await garage();
  const waits=await p.evaluate(()=>{
    opt.mirrors=false;
    const wait=()=>{
      let drawn=0;
      const before=game.t;
      for(let f=0;f<900;f++){
        simTick(1/60);
        if(renderDue(1/60)) drawn++;
      }
      return [driveGuide,Math.round(game.t-before),drawn];
    };
    selectGear('D');advance(24);const a=wait();
    selectGear('R');const b=wait();
    holdInput('left');advance(8);input.left=false;
    return [a,b,wait()];
  });
  assert.deepEqual(waits.map(([stage,t])=>[stage,t]),[['shift',15],['turn',15],['center',15]]);
  assert.ok(waits.every(([,,n])=>n<=150),JSON.stringify(waits));
});

await check('касание до второй остановки не отменяет возврат к R (@app-garage-restore)',async()=>{
  const p=await garage();
  const result=await p.evaluate(()=>{
    selectGear('D'); advance(24); selectGear('R');
    game.hits++; setDriveGuide('retry');
    doAct('restore'); advance(.1);
    const restored=driveGuide;
    selectGear('R'); holdInput('left'); advance(8); input.left=false;
    return [restored,driveGuide,game.hits,game.restores,game.checkpoint?.stage];
  });
  assert.deepEqual(result,['shift','center',1,1,'shift']);
});

await check('ручной режим, повтор и подсказка без места для манёвра (@app-parallel-manual)',async()=>{
  const p=await stoppedClock(667,0);
  const state=await p.evaluate(()=>{
    const initial=[canGuide(),driveGuide];
    doAct('guide');selectGear('D');advance(24);doAct('restart');
    const repeat=[driveGuide,canRestore()];
    doAct('unguided');selectGear('D');holdInput('fwd');advance(1);
    const manual=[driveGuide,car.vel>CAR.creep];
    doAct('restart');opt.brakeStart=true;
    const realistic=canGuide();
    const text=(a,front,rear)=>{
      setBody(level.goal.u,0,rad(a));lastClear={front,rear};return goalMiss();
    };
    return [initial,repeat,manual,realistic,text(110,0,0),text(12,0,0),text(12,.3,.1),text(-12,.1,.3)];
  });
  assert.deepEqual(state.slice(0,4),[[true,''],['ready',false],['',true],false]);
  assert.doesNotMatch(state[4],/ты в зоне/i);
  assert.match(state[5],/заново/i);
  assert.match(state[6],/вперёд.*влево/i);
  assert.match(state[7],/назад.*влево/i);
});

await check('старт и шаги парковки с замедлением (@an-novice-steps)',async()=>{
  const p=await stoppedClock(667,9);
  await p.evaluate(()=>{beginLesson('guided','chain');win();doAct('next');selectGear('D')});
  assert.deepEqual((await events(p,'level_start')).map(e=>[e.li,e.lesson_mode,e.entry]),[[10,'manual','other'],[2,'slow','chain']]);
  assert.deepEqual(await events(p,'novice_step'),[]);
  await p.evaluate(()=>{
    const wait=stage=>{
      for(let f=0;f<1800 && driveGuide!==stage;f++) simTick(1/60);
      if(driveGuide!==stage) throw Error(stage+' / '+driveGuide);
    };
    wait('shift');selectGear('R');holdInput('left');wait('center');input.left=false;
    holdInput('center');wait('approach');input.center=false;
    wait('stop');holdInput('back');advance(1);finishLevel();
  });
  const steps=await events(p,'novice_step');
  assert.deepEqual(steps.map(e=>e.step),['move','at_turn','shift','turn','straight','brake','parked']);
  assert.ok(steps.every(e=>e.li===2 && e.lesson_mode==='slow'));
  assert.deepEqual((await events(p,'level_win')).map(e=>e.li),[10,2]);
});

await check('короткий ход в тесном кармане (@app-finish-short)',async()=>{
  for(const w of [568,1280]){
    const p=await stoppedClock(w,0);
    const messages=await p.evaluate(()=>{
      const g=level.goal;
      game.moved=true;
      return [0,.2,.28].flatMap(offset=>[-1,1].map(side=>{
        selectGear(side<0?'R':'D');
        setBody(g.u+offset,g.v+side*((g.l-CAR.length)/2+.12),g.th);
        lastClear=clearances(); phaseTick(0); updateHUD();
        const text=$('coach').querySelector('.cm');
        const result=[text.innerText,text.scrollWidth-text.clientWidth];
        if(MOB){
          text.click(); updateHUD();
          if(!$('coach').classList.contains('open')) throw Error('Карточка не раскрылась');
          const full=$('coach').querySelector('.cm');
          result.push(full.innerText);
          full.click(); updateHUD();
          if($('coach').classList.contains('open')) throw Error('Карточка не свернулась');
        }
        return result;
      }));
    });
    for(const [i,[text,overflow,expanded]] of messages.entries()){
      const direction=i%2?/назад/i:/вперёд/i;
      assert.match(text,direction,JSON.stringify(messages));
      if(w===568) assert.match(expanded,direction,JSON.stringify(messages));
      assert.match(text,w===568?/чуть|коротко/i:/пробел/i);
      assert.ok(overflow<=1,JSON.stringify(messages));
    }
    for(const offset of [0,.28]) for(const side of [-1,1]){
      const correction=await p.evaluate(([side,offset])=>{
        restartByPlayer();
        const g=level.goal;
        game.moved=true;
        setBody(g.u+offset,g.v+side*((g.l-CAR.length)/2+.24),g.th);
        selectGear(side<0?'R':'D');
        car.vel=side*.5;
        lastClear=clearances();phaseTick(0);updateHUD();
        const stop=$('coach').querySelector('.cm').innerText;
        if(!/остановись/i.test(stop)) return {stop,stage:'выезд из зоны'};
        holdInput('back');advance(.4);input.back=false;
        if(car.vel || game.hits) return {speed:car.vel,hits:game.hits};
        selectGear(side<0?'D':'R');
        for(let i=0;i<120;i++){
          advance(1/60);
          const text=$('coach').querySelector('.cm').innerText;
          if(goalPoseOk()){
            if(!/остановись/i.test(text)) return {text,stage:'в зоне'};
            advance(.15);holdInput('back');advance(.8);input.back=false;advance(2);
            return {parked:game.parked,hits:game.hits,done:game.done};
          }
          if(!/до зоны/i.test(text) || /тормози|остановись/i.test(text))
            return {text,stage:'до зоны',speed:car.vel};
        }
        return {stage:'нет въезда'};
      },[side,offset]);
      assert.deepEqual(correction,{parked:true,hits:0,done:false});
    }
    await p.context().close();
  }
});

await browser.close();
assert.deepEqual(errors,[]);
if(failures) process.exitCode=1;
