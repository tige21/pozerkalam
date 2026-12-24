import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {listen} from './pdd-studio.mjs';

const pw=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const server=await listen(0,false,true);
const browser=await pw[process.env.ENGINE||'chromium'].launch();
const page=await browser.newPage({viewport:{width:740,height:360},hasTouch:true,isMobile:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const scenes=[['nearZebra','5 м до перехода'],['gate','5 м до шлагбаума'],['rail','10 м до рельса']];
async function stop(id,mode='tap'){
  return page.evaluate(({id,mode})=>{
    pddGo(id);
    doAct('pdd:select:'+pddCurrent().answer);
    doAct('pdd:wheel');
    const start=bodyPos().v;
    for(let i=0;i<600&&!paused&&!$('pddChoices').childElementCount;i++){
      input.back=mode==='tap'?i>=6:mode==='brake'&&pdd.engine.left()<=18;
      input.fwd=!input.back;
      simTick(1/60);
    }
    const distance=bodyPos().v-start;
    if(!paused){
      input.fwd=true;
      input.back=false;
      for(let i=0;i<60;i++)simTick(1/60);
    }
    return {id,distance,after:bodyPos().v-start,velocity:car.vel,passed:!!pddProgress().passed?.includes(id),
      result:pdd.result||null,options:[...$('pddChoices').children].map(b=>b.innerText),cue:$('pddCue').innerText};
  },{id,mode});
}
try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.evaluate(()=>doAct('menu:pdd'));
  const early=[];
  for(const [id] of scenes)early.push(await stop(id));
  assert.deepEqual(early.map(r=>[r.id,r.result,r.passed]),scenes.map(([id])=>[id,null,false]),
    JSON.stringify(early.map(r=>[r.id,r.distance,r.result])));
  for(const [i,{distance,after,velocity,options,cue}] of early.entries()){
    assert(distance>0&&distance<0.05);
    assert.equal(after,distance);
    assert.equal(velocity,0);
    assert.equal(new Set(options).size,3);
    assert(options.includes(scenes[i][1]));
    assert.match(cue,/минимум/i);
  }
  console.log('✓ После короткого газа машина ждёт выбора границы (@app-pdd-boundary-ask)');
  for(const [id,answer] of scenes){
    const {options}=await stop(id);
    for(const wrong of options.filter(s=>s!==answer)){
      await page.getByRole('button',{name:wrong,exact:true}).tap();
      const review=await page.evaluate(id=>({error:pdd.result,passed:!!pddProgress().passed?.includes(id),text:ovCard.innerText}),id);
      assert.equal(review.error,'boundary');
      assert(!review.passed);
      assert(review.text.includes(answer),review.text);
      await page.locator('[data-act="pdd:retry"]').tap();
      assert.equal(await page.evaluate(()=>!paused&&!$('pddChoices').childElementCount),true);
      await stop(id);
    }
  }
  console.log('✓ Неверный выбор даёт разбор без зачёта (@app-pdd-boundary-wrong)');
  for(const [id,answer] of scenes){
    const {distance}=await stop(id);
    await page.getByRole('button',{name:answer,exact:true}).tap();
    const result=await page.evaluate(()=>({ok:paused&&pddSuccess(pdd.result),
      distance:bodyPos().v-pdd.lesson.scene.objects[0].v}));
    assert(result.ok);
    assert(Math.abs(result.distance-distance)<1e-6);
  }
  console.log('✓ Верная граница даёт зачёт на месте (@app-pdd-boundary-right)');
  for(const [id] of scenes){
    const normal=await stop(id,'brake');
    assert(normal.distance>=5);
    assert.equal(normal.result,id==='nearZebra'?'safe':'rail');
    assert.equal((await stop(id,'gas')).result,'close');
  }
  assert.deepEqual(errors,[]);
  console.log('✓ Обычная остановка и проезд за границу оцениваются сразу (@app-pdd-boundary-normal)');
}finally{
  await browser.close();
  server.close();
}
