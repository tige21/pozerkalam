import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {checkRails,checkSigns} from './pdd-intersection.mjs';
import {listen} from './pdd-studio.mjs';

const pw=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const server=await listen(0);
const premium=await listen(0,false,true);
const browser=await pw[process.env.ENGINE||'chromium'].launch();
const page=await browser.newPage({viewport:{width:740,height:360},hasTouch:true,isMobile:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='warning'&&m.text().startsWith('[pdd]'))errors.push(m.text());});
try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  assert.deepEqual(await page.evaluate(()=>{
    doAct('menu:pdd');
    return [!!pddPack,...pddItems().map(q=>q.id)];
  }),[false,'b11q15','b12q15']);
  await checkRails(page,{'11/15':'across','12/15':'across'});
  console.log('✓ Рельсы без разрыва (@app-pdd-trial-rail-continuity)');
  await checkSigns(page,{'11/15':['MYMY',null,3.3,6.5],'12/15':['MMYY',[0,1],3.3,6.5]});
  console.log('✓ Знаки и вид с обратной стороны (@app-pdd-trial-approach-signs)');
  for(const [i,id] of ['b11q15','b12q15'].entries()){
    const actors=await page.evaluate(id=>{
      pddGo(id);
      const q=pddCurrent();
      if(!ovCard.querySelector('.series canvas'))throw Error('Нет изображения '+id);
      doAct('pdd:select:'+q.answer);
      doAct('pdd:wheel');
      render(0);
      if(!pdd||paused||opt.camMode!==CAM_FP||pdd.lesson!==q)throw Error('Салон '+id);
      const right=level.rend.find(o=>o.u>0&&['car','truck'].includes(o.kind));
      return {
        sign:level.rend.some(o=>o.kind==='sign'&&o.pic==='main'),
        plate:level.rend.some(o=>o.plate),
        light:level.rend.some(o=>o.model==='blinker'),
        tram:level.rend.some(o=>o.kind==='tram'&&o.u<0),
        right:right?.kind,blink:right?.blink||null
      };
    },id);
    assert.deepEqual(actors,{sign:true,plate:!!i,light:true,tram:true,right:i?'car':'truck',blink:i?'L':null});
  }
  console.log('✓ Два перекрёстка без платного пакета (@app-pdd-trial-pair)');
  for(const id of ['b11q15','b12q15','b38q13']){
    if(id==='b38q13'){
      await page.goto('http://127.0.0.1:'+premium.address().port);
      await page.evaluate(()=>doAct('menu:pdd'));
    }
    const result=await page.evaluate(id=>{
      function start(wrong=false){
        pddGo(id);
        const q=pddCurrent();
        doAct('pdd:select:'+(wrong?(q.answer+1)%q.answers.length:q.answer));
        doAct('pdd:wheel');
        if(!pdd||paused||$('pddChoices').childElementCount||pdd.engine.choose)throw Error(id+' повторный выбор');
      }
      function tick(n,fps,pedal){
        const sedan=id==='b12q15'&&pedal==='follow'&&level.actors.find(o=>o.kind==='car');
        let stopped=false;
        for(let i=0;i<n&&!paused;i++){
          const key=pedal==='follow'?pdd.engine.pedal():pedal;
          input.fwd=key==='fwd';
          input.back=key==='back';
          simTick(1/fps);
          if(sedan){
            if(input.back&&!car.vel&&bodyPos().v< -8)stopped=true;
            if(bodyPos().v> -8&&(sedan.v>=-6||sedan.u>=0||sedan.u< -LANE_W||sedan.blink))
              throw Error(id+' выезд до конца поворота');
          }
        }
        if(sedan&&!stopped)throw Error(id+' не остановился перед перекрёстком');
      }
      const position=()=>level.actors.map(o=>[o.u,o.v]).flat();
      for(const pedal of ['fwd','back']){
        start();
        const origin=bodyPos().v,initial=position();
        tick(60,30);
        const moved=position();
        if(!initial.some((x,i)=>Math.abs(x-moved[i])>1)||bodyPos().v!==origin||pdd.started||paused)
          throw Error(id+' ожидание до первого нажатия');
        tick(3,30,pedal);
        tick(90*30,30);
        if(paused||pdd.result||car.vel||Math.abs(bodyPos().v-origin)>1)throw Error(id+' самопроезд '+pedal);
      }
      if(id==='b38q13')for(let phase=0;phase<2;phase++){
        start();
        tick(5*60,60);
        tick(18*60,60,'fwd');
        if(!paused||pdd.result!=='safe'||game.hits||COL_ST.touch)throw Error(id+' свободный перекрёсток '+phase);
      }
      const phases=[],conflicts=[];
      function drive(fps,action,wrong){
        start(wrong);
        tick(1,fps);
        if(action==='wait')tick(12*fps-1,fps);
        else phases.push(position());
        tick(24*fps,fps,action==='follow'?'follow':'fwd');
        if(!paused||!pdd.result||game.hits||COL_ST.touch)throw Error([id,action,fps,pdd.result].join(' '));
        if(!pddSuccess(pdd.result)){
          if(!pdd.reasonText||!pdd.hazard)throw Error(id+' неизвестный участник');
          conflicts.push(pdd.hazard);
        }
        const progress=pddProgress();
        if(action==='wait'&&(!progress.passed?.includes(id)||!!progress.missed?.includes(id)!==wrong))
          throw Error(id+' прогноз и заезд не разделены');
        return pdd.result;
      }
      const outcomes=[];
      for(const fps of [30,60,120]){
        outcomes.push(drive(fps,'gas',false),drive(fps,'follow',false),drive(fps,'wait',true),
          drive(fps,'gas',true),drive(fps,'wait',false));
      }
      const delays=[];
      for(let delay=0;delay<=12;delay++){
        for(let phase=0;phase<2;phase++){
          start(true);
          tick(delay*60,60);
          if(paused||pdd.started||!pdd.solo||document.querySelector('.drive-cue'))throw Error(id+' самопроверка '+delay);
          tick(24*60,60,'fwd');
          if(!paused||!pddMissed().includes(id)||game.hits||COL_ST.touch)throw Error(id+' прогноз '+delay);
          if(delay>=5&&!pddSuccess(pdd.result))throw Error(id+' свободный путь '+delay);
          delays.push(pdd.result);
        }
      }
      return {delays,outcomes,conflicts,different:phases[0].some((x,i)=>Math.abs(x-phases[1][i])>1)};
    },id);
    assert.equal(result.delays.length,26);
    console.log('INFO',id,'две расстановки, ожидание 0–12 с',result.delays.join(' '));
    const gas=id==='b11q15'?'safe':'route';
    assert.deepEqual(result.outcomes,Array(3).fill([gas,'safe','safe',gas,'safe']).flat(),id);
    assert.ok(result.different,id+' повтор');
    if(id==='b12q15')assert.ok(result.conflicts.every(s=>/справа/i.test(s)),id);
    if(id==='b38q13'){
      assert.ok(result.conflicts.some(s=>s.includes('ДПС')),id);
      assert.ok(result.conflicts.some(s=>/встречн/i.test(s)),id);
    }
  }
  console.log('✓ Ожидание не исправляет неверный прогноз (@app-pdd-trial-delay)');
  assert.deepEqual(errors,[]);
  console.log('✓ Правильный и ошибочный проезд при 30, 60 и 120 Гц (@app-pdd-trial-yield)');
  console.log('✓ Поток движется до старта, короткое нажатие не даёт зачёт (@app-pdd-trial-pedal)');
  console.log('✓ Можно тронуться заранее и въехать после обеих машин (@app-pdd-trial-clearance)');
  console.log('✓ Прогноз на карточке и действие за рулём оцениваются отдельно (@app-pdd-trial-forecast)');
}finally{
  await browser.close();
  premium.close();
  server.close();
}
