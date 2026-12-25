import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkRails,checkSigns} from './pdd-intersection.mjs';
import {listen} from './pdd-studio.mjs';

export function installDecisionDriver(){
  const controls={
    '22/12':'У края дороги','35/12':'После знака','18/3':'До знака','11/19':'Вправо',
    '36/12':'Кратко слева','14/12':'В крайнем правом','22/5':'На обочине','31/12':'Целиком на обочине',
    '27/13':'Поверну первым','36/13':'Направо первым','34/13':'Первым','6/13':'С путей за трамваем',
    '13/13':'Еду первым','18/13':'Поверну первым','37/6':'Первый направо',
    '10/8':'С крайней левой','33/9':'Прямо','8/9':'Разворот','26/8':'Налево','20/9':'Задним во двор',
    '14/8':'В дальний ряд','37/9':'Проеду дальше','8/8':'Из левой полосы','28/9':'Сдам назад',
    '16/2':'Направо','24/9':'На перекрёстке','29/16':'В левый ряд','28/5':'Останусь в своём ряду',
    '28/10':'В средний','13/16':'В общем ряду','30/10':'В средний','37/10':'Справа по полосе',
    '8/5':'На соседнюю полосу','40/10':'Останусь справа','5/11':'Закончу обгон с запасом',
    '7/11':'В средний ряд','19/11':'Останусь слева','29/17':'Дневные огни','34/17':'Ближний свет',
    '31/17':'Передние туманки','8/17':'Ближний свет','19/17':'Аварийка и габариты',
    '20/17':'С ближним светом','21/17':'Без гудка','15/17':'Короткий сигнал','19/7':'Включу правый',
    '25/17':'Моргну фарами','13/7':'Левая в сторону','24/4':'Направо','8/3':'Поверну налево',
    '13/4':'Прямо','36/4':'У края дороги','9/4':'Сверну направо','5/1':'В соседний ряд'
  };
  window.choosePractice=(correct=true)=>{
    const s=pdd.lesson.scene,box=$('pddChoices'),label=controls[s.source];
    if(!label){
      if(pdd.engine.choose||box.childElementCount!==Number(!!s.toggle))throw Error(s.source+' · лишний выбор');
      return;
    }
    const expected=s.choices.indexOf(label);
    if(expected<0||!pdd.engine.choose)throw Error(s.source+' · пропал манёвр '+label);
    if(pdd.choice!=null){
      if(pdd.choice!==expected)throw Error(s.source+' · перенесён другой манёвр');
      if(correct)return;
      box.querySelector('[data-change]').click();
    }
    const buttons=[...box.children];
    if(buttons.length!==s.choices.length||buttons.some(b=>!b.offsetHeight))throw Error(s.source+' · недоступен выбор');
    const option=buttons.find(b=>(b.textContent===label)===correct);
    option.click();
    if(pdd.choice!==buttons.indexOf(option))throw Error(s.source+' · решение не принято');
  };
}

const groups={
  4:'27/13 36/13 34/13 13/13 18/13 39/6 37/6',
  5:'10/8 33/9 8/9 26/8 14/8 37/9 8/8 16/2 24/9',
  6:'29/16 28/5 28/10 13/16 30/10 37/10 8/5 40/10',
  7:'5/11 7/11 19/11',
  10:'29/17 31/17 8/17 19/17',
  11:'21/17 15/17 25/17',
  12:'24/4 8/3 13/4 9/4 5/1'
};
const immediate=Object.values(groups).flatMap(ids=>ids.split(' '));
assert.equal(new Set(immediate).size,39);
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await run();

async function run(){
const pw=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const server=await listen(0,false,true);
const browser=await pw[process.env.ENGINE||'chromium'].launch();
const page=await browser.newPage({viewport:{width:568,height:320},hasTouch:true,isMobile:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.evaluate(()=>doAct('menu:pdd'));
  await checkRails(page,{'3/15':'across','27/13':'across','34/13':'branch','6/13':'branch','13/13':'branch','8/8':'straight'});
  await page.evaluate(()=>{
    for(const id of ['b18q14','dropRail']){
      pddGo(id);
      doAct('pdd:select:'+pddCurrent().answer);
      doAct('pdd:wheel');
      if(level.dec.some(d=>d.fill===RAIL_COL)||level.city.trams.length||
        level.rend.some(o=>o.kind==='pddRail')!==(id==='dropRail'))throw Error(id+' · подмена путей');
    }
  });
  console.log('✓ Оси и ответвления трамвайных путей (@app-pdd-route-rail-layout)');
  await checkSigns(page,{
    '3/15':['MY-M',[0,3],3.3,6.5],'25/15':['MMYY',[0,1]],'28/15':['MMYY',[0,1],9.9],
    '1/5':['YM-M'],'38/13':['MYYM',[0,3]],'18/13':['YMMY',[1,2]],'5/11':['PYPY'],
    '18/14':['....'],main:['MYMY'],stop:['SMYM'],car:['....']
  });
  console.log('✓ Приоритет на каждом подъезде (@app-pdd-route-approach-signs)');
  await page.reload();
  await page.evaluate(installDecisionDriver);
  const assessment=await page.evaluate(()=>{
    doAct('menu:pdd');
    const cards=pddPack.items.filter(q=>q.scene);
    const routes=cards.filter(q=>q.scene.kind==='route'&&q.scene.source!=='38/13');
    routes.sort((a,b)=>Number(b.scene.source==='27/13')-Number(a.scene.source==='27/13'));
    const maps={
      '27/13':[2,1,0],'36/13':[2,0,1],'34/13':[0,1,2],'6/13':[null,1,0],'13/13':[1,1,0],
      '18/13':[1,1,0],'37/6':[0,null,null],'35/12':[1,0,1,0],'18/3':[0,null,null],
      '11/19':[2,1,2,1],'22/5':[0,0,1],'10/8':[0,1,null],'33/9':[null,1,1,0],
      '26/8':[0,null,null],'20/9':[1,1,null],'37/9':[0,0,1],'8/8':[1,0,null],'28/9':[1,null,null],
      '16/2':[null,0,1,null],'24/9':[null,1,0,null],'37/10':[0,null,null],'8/5':[1,null,null],
      '7/11':[0,null,null],'8/17':[1,0,null],'19/17':[0,1,2],'25/17':[0,1,null,null]
    };
    const issues=[],counts={};
    for(const q of routes){
      const s=q.scene,id=s.source;
      const expected=maps[id];
      counts[s.mode]=(counts[s.mode]||0)+1;
      for(const [n] of q.answers.entries()){
        pddGo(q.id);
        doAct('pdd:select:'+n);
        doAct('pdd:wheel');
        const choices=$('pddChoices'),engine=pdd.engine,change=choices.querySelector('[data-change]');
        const pick=expected?.[n]??null;
        const problem=reason=>issues.push(id+' прогноз '+n+' · '+reason);
        if((pdd.choice??null)!==pick||!!change!==(pick!=null))problem('повтор или подмена манёвра');
        if(!['map','drive','act'].includes(s.mode)||!!expected!==(s.mode==='map')||engine.pick?.(n)!==pick)problem('нет соответствия');
        if((s.mode==='drive')===!!engine.choose)problem('ввод действия');
        if(s.mode==='drive'&&choices.childElementCount!==Number(!!s.toggle))problem('лишний вопрос');
        simTick(0.1);
        if(car.vel||pdd.started||game.t)problem('самопроизвольный старт');
        if(change)change.click();
        if(engine.choose){
          if(choices.childElementCount!==s.choices.length||pdd.choice!=null)problem('нет выбора');
          input.fwd=true;
          simTick(0.1);
          if(car.vel||pdd.started||game.t)problem('старт без решения');
          const next=((pick??0)+1)%s.choices.length;
          choices.children[next]?.click();
          if(pdd.choice!==next||pddSelected.n!==n)problem('смена решения');
        }
        input.fwd=true;
        simTick(0.1);
        if(!pdd.started||!car.vel||choices.querySelector('[data-change]'))problem('нельзя начать движение');
        menuGo('pdd','series','main');
      }
    }
    return {paid:cards.length,total:routes.length,counts,issues};
  });
  assert.equal(assessment.paid,85);
  assert.equal(assessment.total,78);
  for(const reason of assessment.issues.slice(0,20))console.error('ERROR',reason);
  assert.equal(assessment.issues.length,0,'Ожидался один выбор действия');
  console.log('INFO 78 решений, 85 платных практик',assessment.counts,'(@app-pdd-intent)');
  await checkDrives(page);
  await checkFrames(page);
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();
  server.close();
}
}

async function checkDrives(page){
  const summary=await page.evaluate(groups=>{
    const report=[],errors=[];
    const card=id=>pddPack.items.find(q=>q.scene?.source===id);
    function run(q,{answer=q.answer,second=false,wrong=false,wait=0,mode='gas'}={}){
      (pddProgress().attempts??={})[q.id]=Number(second);
      pddGo(q.id);
      doAct('pdd:select:'+answer);
      doAct('pdd:wheel');
      choosePractice(!wrong);
      const engine=pdd.engine,poses=[];
      let stopped=false;
      for(let i=0;i<2700&&!paused;i++){
        const brake=i<wait*60;
        const key=brake?'back':mode==='pedal'?engine.pedal():'fwd';
        input.fwd=key==='fwd';
        input.back=key==='back';
        simTick(1/60);
        if(input.back&&!car.vel&&game.t>1)stopped=true;
        const c=bodyPos();
        poses.push([c.u,c.v,car.th]);
      }
      const state=engine.info(),label=$('pddFrame')?.querySelector('h2')?.innerText;
      const end=poses.at(-1),summary=[q.scene.source,pdd.result,game.t.toFixed(2)+' с',...end.map(v=>v.toFixed(2)),state||pdd.reasonText].join(' · ');
      if(pddSelected.n!==answer||!pdd.result||!label)errors.push('Незавершённый манёвр '+summary);
      return {poses,state,stopped,label,summary,result:pdd.result,ok:pddSuccess(pdd.result)};
    }
    for(const [family,ids] of Object.entries(groups)){
      for(const id of ids.split(' ')){
        const q=card(id),signal=family==='4',equipment=['10','11'].includes(family);
        if(q.scene.family!==Number(family))throw Error(id+' · сменилось упражнение');
        const good=run(q),bad=run(q,signal?{second:true}:{wrong:true});
        if(!good.ok||bad.result!=='route')errors.push('Два исхода '+good.summary+' / '+bad.summary);
        if(!signal){
          const delayed=run(q,{wait:5});
          if(!delayed.ok)errors.push('После 5 с ожидания '+delayed.summary);
          if(q.scene.turn==='pass'||q.scene.turn==='lane'&&q.scene.traffic){
            const held=run(q,{wait:12});
            if(!held.ok)errors.push('После 12 с ожидания '+held.summary);
          }
        }
        if(signal){
          const delayed=run(q,{wait:5}),fixed=run(q,{mode:'pedal',second:true}),later=run(q,{second:true,wait:5});
          if(id==='27/13'){
            for(const drive of [good,delayed,later]){
              const [u,v]=drive.poses.at(-1);
              if(u<12||Math.abs(v+4.85)>0.15)errors.push('Финиш вне правой полосы '+drive.summary);
              // Скошенная кромка асфальта соединяет точки (3.3, −8.1) и (8.1, −6.5).
              const onKerb=drive.poses.some(p=>carHullPts(...p).some(({u,v})=>
                u>3.3&&v< -6.5&&u-3*v>27.6));
              if(onKerb)errors.push('Заезд на бордюр '+drive.summary);
            }
          }
          if(!delayed.ok||!fixed.ok||!fixed.stopped||!later.ok)
            errors.push('Смена сигнала '+[delayed,fixed,later].map(r=>r.summary).join(' / '));
        }else if(equipment){
          if(!good.state||!bad.state||good.state===bad.state)errors.push('Оборудование '+good.summary+' / '+bad.summary);
        }else{
          const changed=bad.poses.some((p,i)=>good.poses[i]&&p.some((v,j)=>Math.abs(v-good.poses[i][j])>0.08));
          if(!changed)errors.push('Та же траектория '+bad.summary);
        }
        report.push(family+' · '+id+' · '+(signal?'сигнал':equipment?'оборудование':'путь')+' · '+good.result+' / '+bad.result);
      }
    }
    let answers=0;
    for(const id of ['39/10','5/10','38/10','33/3']){
      const q=card(id);
      for(const [answer] of q.answers.entries()){
        const good=run(q,{answer,mode:'pedal'}),bad=run(q,{answer});
        if(!good.ok||!good.label.includes('км/ч')||bad.result!=='route'||
          good.label.includes('В ответе ошибка')!==(answer!==q.answer))
          errors.push('Скорость '+good.summary+' / '+bad.summary);
        answers++;
      }
    }
    return {report,answers,errors};
  },groups);
  for(const entry of summary.report)console.log('INFO',entry);
  for(const error of summary.errors)console.error('ERROR',error);
  assert.deepEqual(summary.errors,[]);
  assert.equal(summary.report.length,39);
  assert.equal(summary.answers,15);
  console.log('INFO 15 вариантов прогноза скорости, заезд с превышением и без (@app-pdd-drive-decision)');
  console.log('INFO 7 перекрёстков, сразу, через 5 секунд и при смене сигнала (@app-pdd-signal-change)');
  console.log('INFO 25 пар траекторий с одним прогнозом (@app-pdd-action-path)');
  console.log('INFO 7 пар состояний оборудования (@app-pdd-action-equipment)');
}

async function checkFrames(page){
  for(const [width,height] of [[568,320],[740,360]]){
    await page.setViewportSize({width,height});
    const result=await page.evaluate(()=>{
      resize();
      const draw=emitObstacle;
      let omit;
      emitObstacle=(o,...args)=>{
        if(omit&&[o.model,o.kind].includes(omit))return;
        draw(o,...args);
      };
      try{
        const id='b27q13';
        (pddProgress().attempts??={})[id]=0;
        function pixels(surface){
          const w=surface.width,h=surface.height;
          return {w,h,data:surface.getContext('2d').getImageData(0,0,w,h).data};
        }
        function visible(renderFrame){
          omit=null;
          const {w,h,data}=renderFrame();
          const seen={};
          for(const kind of ['controller','tram']){
            omit=kind;
            const other=renderFrame().data;
            let x0=w,x1=0,y0=h,y1=0,count=0;
            for(let i=0;i<data.length;i+=4){
              if(Math.abs(data[i]-other[i])+Math.abs(data[i+1]-other[i+1])+Math.abs(data[i+2]-other[i+2])<70)continue;
              const x=i/4%w,y=Math.floor(i/4/w);
              x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);count++;
            }
            seen[kind]={x:x0,y:y0,width:x1-x0+1,height:y1-y0+1,count};
          }
          omit=null;
          return seen;
        }
        const ticket=visible(()=>{
          pddGo(id);
          const card=ovCard.querySelector('.series canvas'),bounds=card.getBoundingClientRect();
          const view=document.createElement('canvas'),context=view.getContext('2d');
          view.width=bounds.width;view.height=bounds.height;
          const scale=Math.max(view.width/card.width,view.height/card.height);
          context.drawImage(card,(view.width-card.width*scale)/2,(view.height-card.height*scale)/2,card.width*scale,card.height*scale);
          return pixels(view);
        });
        pddGo(id);
        doAct('pdd:select:2');
        doAct('pdd:wheel');
        const cabin=visible(()=>{render(0);return pixels(canvas);});
        let shot,decision;
        for(let i=0;i<1500&&!paused;i++){
          input.fwd=true;
          simTick(1/60);
          if(!shot&&pdd.engine.capture()){
            render(0);
            shot=pdd.stillFrame;
            decision=visible(()=>{render(0);return pixels(canvas);});
          }
          if(shot&&i%60===0)render(0);
        }
        if(!shot||pdd.stillFrame!==shot||!$('pddFrame')?.contains(shot)||!pddSuccess(pdd.result))
          throw Error('27/13 · нет одного решающего кадра');
        return {ticket,cabin,decision,caption:$('pddFrame').querySelector('h2').innerText};
      }finally{emitObstacle=draw;}
    });
    for(const [name,frame] of Object.entries(result)){
      if(name==='caption')continue;
      const c=frame.controller,t=frame.tram;
      console.log('INFO 27/13',width+'×'+height,name,'жест',c.width+'×'+c.height,'трамвай',t.width+'×'+t.height);
      assert.ok(c.count>=60&&c.width>=13&&c.height>=22&&t.width>=25&&t.height>=25&&c.x+c.width<t.x,
        '27/13 · не читается жест или трамвай '+name+' '+JSON.stringify(frame));
    }
    assert.match(result.caption,/жест.*трамва/iu);
  }
  console.log('INFO 27/13 · жест и трамвай на карточке, перед стартом и на стоп-кадре (@app-pdd-decision-frame)');
}
