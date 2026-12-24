import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {listen} from './pdd-studio.mjs';

const pw=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const server=await listen(0);
const browser=await pw[process.env.ENGINE||'chromium'].launch();
const page=await browser.newPage({viewport:{width:740,height:360},hasTouch:true,isMobile:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const open=async()=>{
  await page.reload();
  return page.evaluate(()=>{
    doAct('menu:pdd');
    return pddCurrent()?.id;
  });
};
const drive=(correct,advance=true)=>page.evaluate(({correct,advance})=>{
  const q=pddCurrent();
  doAct('pdd:select:'+((q.answer+Number(!correct))%q.answers.length));
  doAct('pdd:wheel');
  pddFinish('safe');
  if(advance)doAct('pdd:advance');
},{correct,advance});
async function round(correct){
  await page.evaluate(()=>localStorage.removeItem(pddKey()));
  assert.equal(await open(),'b11q15');
  await drive(correct);
  await drive(correct);
  if(!correct)await page.evaluate(()=>doAct('pdd:mistakes'));
}
try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  await round(false);
  await drive(true,false);
  assert.equal(await open(),'b12q15','Пропущена вторая ошибка');
  assert.equal(await page.evaluate(()=>{
    acct={id:'round-other',ent:[]};
    doAct('menu:pdd');
    return pddCurrent()?.id;
  }),'b11q15','Чужая очередь');
  assert.equal(await open(),'b12q15');
  await drive(true,false);
  assert.equal(await open(),undefined);
  assert.deepEqual(await page.evaluate(()=>pddMissed()),[]);
  console.log('✓ Продолжение повтора ошибок в своём профиле (@app-pdd-round-return)');

  await round(true);
  await page.evaluate(()=>{
    doAct('pdd:repeat');
    doAct('pdd:skip');
    doAct('pdd:skip');
  });
  assert.equal(await open(),undefined);
  const stats=await page.evaluate(()=>{
    const {answers,attempts}=pddProgress();
    return {answers,attempts,current:pddRoundStats()};
  });
  assert.deepEqual(stats,{answers:{b11q15:1,b12q15:1},attempts:{b11q15:1,b12q15:1},
    current:{answers:0,correct:0,drives:0,solo:0,skipped:2}});
  console.log('✓ Сохранены пропуски нового круга и история попыток (@app-pdd-round-restart)');

  await round(false);
  await page.evaluate(()=>doAct('pdd:jump:b11q15'));
  assert.equal(await open(),'b11q15');
  await page.evaluate(()=>doAct('pdd:skip'));
  assert.equal(await page.evaluate(()=>pddCurrent()?.id),undefined);
  for(const correct of [true,false]){
    await page.evaluate(()=>localStorage.removeItem(pddKey()));
    await open();
    await drive(true);
    const helped=await page.evaluate(correct=>{
      const q=pddCurrent();
      doAct('pdd:select:'+((q.answer+Number(!correct))%q.answers.length));
      doAct('pdd:wheel');
      function run(wait){
        for(let i=0;i<1800&&!paused;i++){
          input.fwd=i>=wait;
          simTick(1/60);
        }
      }
      run(0);
      if(pddSuccess(pdd.result)||!paused)throw Error('12/15 ранний выезд');
      doAct('pdd:details');
      doAct('pdd:retry');
      const car=level.actors.find(o=>o.kind==='car').u;
      run(720);
      if(!pddSuccess(pdd.result)||pdd.solo)throw Error('12/15 повтор с помощью');
      doAct('pdd:advance');
      return {car,stored:localStorage.getItem(pddKey())};
    },correct);
    assert.equal(await open(),undefined);
    const retry=await page.evaluate(()=>{
      $('pddEnd').querySelector('[data-act="pdd:mistakes"]').click();
      if(paused)return pddCurrent()?.id;
      if(!pdd.solo||pdd.lesson.id!=='b12q15')throw Error('Не самостоятельный заезд');
      const car=level.actors.find(o=>o.kind==='car').u;
      for(let i=0;i<1800&&!paused;i++){
        input.fwd=i>=720;
        simTick(1/60);
      }
      const {solo,answers,missed}=pddProgress();
      return {car,solo,answers,missed};
    });
    if(!correct){
      assert.equal(retry,'b12q15','После неверного ответа нужна карточка');
      continue;
    }
    assert.ok(retry.solo?.includes('b12q15'),'ERROR 12/15 снова требует ответ после правильного прогноза');
    assert.ok(Math.abs(retry.car-helped.car)>1);
    assert.deepEqual(retry.answers,{b11q15:1,b12q15:1});
    assert.deepEqual(retry.missed,[]);
    for(const driveOnly of [undefined,{b12q15:999,other:0}]){
      await page.evaluate(({stored,driveOnly})=>localStorage.setItem(pddKey(),JSON.stringify({...JSON.parse(stored),driveOnly})),{stored:helped.stored,driveOnly});
      await open();
      assert.equal(await page.evaluate(()=>{doAct('pdd:mistakes');return paused&&pddCurrent().id;}),'b12q15');
    }
  }
  console.log('✓ 12/15 повтор за рулём, неверный прогноз и старая история (@app-pdd-round-drive)');
  assert.deepEqual(errors,[]);
  console.log('✓ Выбор из каталога завершает повтор ошибок (@app-pdd-round-jump)');
}finally{
  await browser.close();
  server.close();
}
