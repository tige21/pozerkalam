import assert from 'node:assert/strict';
import {installDecisionDriver} from './pdd-decisions-check.mjs';
import {readFileSync} from 'node:fs';

const pedals={gas:'газ',brake:'тормоз'};
const baseline=new URL('./pdd-known-coasting.json',import.meta.url);

function cases(byTicket){
  const entries=new Set();
  for(const [id,keys] of Object.entries(byTicket)){
    assert.match(id,/^\d+\/\d+$/);
    assert.ok(Array.isArray(keys)&&keys.length&&keys.length===new Set(keys).size,id);
    for(const key of keys){
      assert.ok(Object.hasOwn(pedals,key),id+' · '+key);
      entries.add(id+' · '+pedals[key]);
    }
  }
  return entries;
}

export function coastingDelta(known,actual){
  const before=cases(known),now=cases(actual);
  return {added:[...now].filter(k=>!before.has(k)),removed:[...before].filter(k=>!now.has(k))};
}

async function probe(browser,url,key,drives){
  const page=await browser.newPage({viewport:{width:740,height:360},hasTouch:true,isMobile:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.goto(url);
    await page.evaluate(installDecisionDriver);
    const result=await page.evaluate(({key,drives})=>{
      doAct('menu:pdd');
      const affected=[],failures=[];
      const limit=key==='gas'?0.1:1e-6;
      for(const {id,pair} of drives){
        pddGo(id);
        const q=pddCurrent();
        if(q?.id!==id||!q.scene)throw Error(pair+' · нет задания');
        doAct('pdd:select:'+q.answer);
        doAct('pdd:wheel');
        if(paused||pdd?.lesson!==q||pddProgress().passed?.includes(id))throw Error(pair+' · не начат новый заезд');
        if(q.scene.choices&&!pdd.engine.pilot)choosePractice(true);
        const start=bodyPos();
        for(let i=0;i<6+90*60&&!paused;i++){
          input.fwd=i<6&&key==='gas';
          input.back=i<6&&key==='brake';
          simTick(1/60);
        }
        if(!pdd?.started)throw Error(pair+' · педаль не принята');
        const end=bodyPos(),distance=Math.hypot(end.u-start.u,end.v-start.v);
        if(!Number.isFinite(distance)||distance>limit||car.vel!==0||paused||pdd.result)
          failures.push(pair+' · '+distance.toFixed(3)+' м · '+car.vel.toFixed(3)+' м/с · '+(pdd.result||'без итога'));
        const book=pddProgress();
        if(pddSuccess(pdd.result)||book.passed?.includes(id)||book.solo?.includes(id))affected.push(pair);
        if(!paused)menuGo('pdd','series','main');
      }
      return {affected,failures};
    },{key,drives});
    assert.deepEqual(errors,[]);
    return result;
  }finally{await page.close();}
}

export async function checkCoasting(browser,url,drives){
  const known=JSON.parse(readFileSync(baseline,'utf8'));
  const actual={},errors=[];
  for(const key of Object.keys(pedals)){
    const {affected,failures}=await probe(browser,url,key,drives);
    if(failures.length)errors.push(pedals[key]+' · '+failures.join(', '));
    for(const pair of affected)(actual[pair]??=[]).push(key);
    console.log('Касание 0,1 с · '+pedals[key]+' · зачёт в '+affected.length+' из '+drives.length+(affected.length?' · '+affected.join(', '):''));
  }
  const {added,removed}=coastingDelta(known,actual);
  if(removed.length)console.warn('Больше не воспроизводятся, убери из pdd-known-coasting.json · '+removed.join(', '));
  assert.equal(added.length,0,'Новые зачёты без водителя · '+added.join(', '));
  assert.equal(errors.length,0,'Машина уехала или заезд завершился после касания · '+errors.join('\n'));
  assert.deepEqual(known,{},'В серии не должно быть исключений по педалям');
  console.log('✓ Новых случаев нет. Известных билетов с зачётом накатом · '+Object.keys(actual).length+' (@app-pdd-coasting)');
}
