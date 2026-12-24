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
  assert.deepEqual(errors,[]);
  console.log('✓ Выбор из каталога завершает повтор ошибок (@app-pdd-round-jump)');
}finally{
  await browser.close();
  server.close();
}
