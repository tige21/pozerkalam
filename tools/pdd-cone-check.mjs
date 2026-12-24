import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {listen} from './pdd-studio.mjs';

const pw=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const server=await listen(0,false,true);
const browser=await pw[process.env.ENGINE||'chromium'].launch();
const page=await browser.newPage({viewport:{width:568,height:320},hasTouch:true,isMobile:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));

async function drive(gap){
  return page.evaluate(gap=>{
    pddGo('dropRail');
    doAct('pdd:select:'+pddCurrent().answer);
    doAct('pdd:wheel');
    const hint=$('pddCue'),bounds=hint.getBoundingClientRect();
    const start={cue:hint.innerText,solo:pdd.solo,fits:bounds.width>0&&bounds.right<=innerWidth&&bounds.height<64};
    if(gap==='start')return start;
    if(gap==='gas'||gap==='guide'){
      let braking=false;
      for(let i=0;i<600&&!paused;i++){
        braking||=gap==='guide'&&hint.innerText.includes('Тормози');
        input.back=braking;
        input.fwd=!braking;
        simTick(1/60);
      }
    }else{
      setBody(bodyPos().u,-HALF_L-gap,0);
      pdd.rolled=true;
      input.back=true;
      simTick(1/60);
    }
    return {start,result:pdd.result||null,front:bodyPos().v+HALF_L,text:paused?ovCard.innerText:hint.innerText};
  },gap);
}

try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.evaluate(()=>doAct('menu:pdd'));
  const guided=await drive('guide');
  assert(!guided.start.solo);
  assert.equal(guided.result,'zone');
  assert(guided.front>=-5&&guided.front<0);
  console.log('✓ Торможение по подсказке приводит в зону высадки (@app-pdd-cone-guide)');

  const early=await drive(5.01);
  assert.equal(early.result,null);
  assert.match(early.text,/до ближнего конуса 1 см/i);
  const start=await drive('start');
  assert(start.solo&&start.fits);
  assert.match(start.cue,/дальнего конуса 26,0 м/i);
  assert.match(start.cue,/рельса 56,0 м/i);
  assert.doesNotMatch(start.cue,/тормози/i);
  console.log('✓ Два ориентира на старте без подсказки (@app-pdd-cone-distance)');

  for(const gap of [5,2,0]){
    const stop=await drive(gap);
    assert.equal(stop.result,'zone');
    assert.match(stop.text,/конус/i);
    if(gap)assert(stop.text.includes(gap+',0 м'),stop.text);
  }
  console.log('✓ Остановка между конусами и на границах (@app-pdd-cone-zone)');

  const miss=await drive('gas');
  assert.equal(miss.result,'late');
  assert(miss.front>0&&miss.front<0.1);
  assert.match(miss.text,new RegExp('конус.*'+Math.round(100*miss.front)+' см','i'));
  assert.doesNotMatch(miss.text,/переезде|стоянк/);
  await page.locator('[data-act="pdd:details"]').tap({timeout:3000});
  const details=await page.evaluate(()=>ovCard.innerText);
  assert.match(details,/между конусами/i);
  assert.match(details,/рельса 30 м/i);
  assert.match(details,/стоянк/i);
  assert.deepEqual(errors,[]);
  console.log('✓ Промах за конус в сантиметрах и пояснение по кнопке (@app-pdd-cone-miss)');
}finally{
  await browser.close();
  server.close();
}
