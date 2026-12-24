import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {listen} from './pdd-studio.mjs';
import {catalog} from './pdd-studio/catalog.mjs';
import {checkCoasting} from './pdd-coasting.mjs';
import {installDecisionDriver} from './pdd-decisions-check.mjs';

const pw=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const server=await listen(0,false,true);
const browser=await pw[process.env.ENGINE||'chromium'].launch();
const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='warning'&&m.text().startsWith('[pdd]'))errors.push(m.text());});
try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.evaluate(installDecisionDriver);
  const old=await page.evaluate(()=>{
    if(!pddPaid()||!pddValid(pddPack)||pddValid({...pddPack,version:1})||pddValid({...pddPack,items:pddPack.items.slice(1)}))throw Error('Проверка пакета');
    const key=pddKey();
    localStorage.setItem(key,JSON.stringify({version:1,first:{a:'safe'},last:{a:'safe'},cursor:'end',trial:'yard',passed:PDD_FIRST.slice(3).concat('main'),skipped:['main','red','gate']}));
    pddBook=null;
    doAct('menu:pdd');
    const id=pddCurrent()?.id;
    const saved=pddProgress();
    pddSave();
    pddBook=null;
    const again=pddProgress();
    localStorage.removeItem(key);
    pddBook=null;
    return {newId:id==='b11q15',same:JSON.stringify(saved)===JSON.stringify(again),skipped:again.skipped,passed:again.passed.length,bonus:again.last.a};
  });
  assert.deepEqual(old,{newId:true,same:true,skipped:['red'],passed:8,bonus:'safe'});
  console.log('✓ Старый итог открывает продолжение, тренировки не входят в сотню (@app-pdd-migration)');
  const cards=await page.evaluate(()=>pddItems().slice(0,100).map(({id,scene,title})=>({id,drive:!!scene,pair:title.match(/\d+/g).join('/')})));
  assert.deepEqual(cards.map(q=>q.pair).sort(),catalog.map(c=>c.id).sort());
  const drives=cards.filter(q=>q.drive);
  assert.equal(drives.length,87);
  await checkCoasting(browser,page.url(),drives);
  for(const {id} of cards.filter(q=>!q.drive)){
    await page.evaluate(id=>{
      pddGo(id);
      const q=pddCurrent();
      doAct('pdd:skip');
      if(!pddProgress().skipped.includes(id))throw Error('Пропуск '+id);
      pddGo(id);
      doAct('pdd:select:'+((q.answer+1)%q.answers.length));
      doAct('pdd:wheel');
      if(pdd||pddProgress().passed?.includes(id)||!ovCard.querySelector('.pdd-wrong')||ovCard.querySelector('.series canvas,[data-act="pdd:wheel"]'))throw Error('Ошибочный ответ '+id);
      for(let i=0;i<2;i++){
        doAct('pdd:question');
        doAct('pdd:select:'+q.answer);
      }
      if(pddProgress().passed.filter(k=>k===id).length!==1||pddProgress().skipped.includes(id)||ovCard.querySelector('.pdd-wrong'))throw Error('Зачёт '+id);
      doAct('pdd:skip');
      if(pddCurrent()?.id===id||pddProgress().skipped.includes(id))throw Error('Продолжение '+id);
    },id);
  }
  console.log('✓ 13 разборов без руля, пропуск, ошибка, повтор и зачёт (@app-pdd-theory)');
  const sizes=[[568,320],[667,375],[740,360],[844,390],[932,430],[1280,720],[1366,768]];
  const overflow=[];
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});
    const bad=await page.evaluate(()=>{
      const bad=[];
      for(const q of pddItems().slice(0,100)){
        pddGo(q.id);
        for(const solution of [false,true]){
          if(solution){
            doAct('pdd:select:'+((q.answer+1)%q.answers.length));
            if(pddSelected.solo){
              for(const button of ovCard.querySelectorAll('.explain button,.pdd-tools button')){
                const r=button.getBoundingClientRect();
                if(!r.width||r.left< -1||r.top< -1||r.bottom>innerHeight+1||r.right>innerWidth+1)bad.push([q.id,'самопроверка']);
              }
              doAct('pdd:reveal');
            }
          }
          if(!ovCard.querySelector(solution?'.pdd-wrong':'.choices')||!!q.scene!==!!ovCard.querySelector('canvas'))throw Error('Вид '+q.id);
          for(const el of ovCard.querySelectorAll('.choices button,.paper h2,.pdd-mark,.paper p,.explain button,[data-act="pdd:skip"],.series canvas')){
            const r=el.getBoundingClientRect();
            if(!r.width||r.left< -1||r.top< -1||r.bottom>innerHeight+1||r.right>innerWidth+1){
              bad.push([q.id,solution?'разбор':'вопрос',Math.round(r.bottom-innerHeight)]);break;
            }
          }
        }
      }
      return bad;
    });
    if(bad.length)overflow.push([width,bad]);
    console.log(width+'×'+height+' за краем '+bad.length,JSON.stringify(bad.slice(0,7)));
    if(process.env.QUICK)break;
  }
  await page.evaluate(()=>{
    for(const id of ['nearZebra','dropRail','b24q4','b36q4','b9q4','b17q3']){
      pddGo(id);
      if(!ovCard.querySelector('.series canvas.diagram'))throw Error('Нет схемы '+id);
    }
    for(const [id,check] of [
      ['b12q15',s=>s.sign==='main'&&s.main==='right'],
      ['b13q13',s=>s.tram==='blocked'&&level.rend.some(o=>o.model==='tramLight')],
      ['b36q13',()=>level.rend.some(o=>o.kind==='car'&&o.u>5)],
      ['b31q13',()=>level.actors.some(o=>o.u<0&&o.v>0)]
    ]){
      pddGo(id);
      doAct('pdd:select:0');
      doAct('pdd:wheel');
      if(!check(pdd.lesson.scene))throw Error('Участники или знаки '+id);
    }
    pddGo('b12q15');
    doAct('pdd:select:'+pddCurrent().answer);
    doAct('pdd:wheel');
    const scene=pdd.lesson.scene;
    const sedan=level.actors.find(o=>o.kind==='car'&&o.u>0);
    if(sedan?.blink!=='L'||sedan.v<TRAM_HW)throw Error('12/15, положение легковой и левый указатель');
    if(!level.rend.some(o=>o.kind==='sign'&&o.pic==='main')||level.rend.some(o=>o.pic==='yield')||
        !level.rend.some(o=>o.model==='priority')||!level.rend.some(o=>o.model==='blinker')||scene.main!=='right')throw Error('12/15, знаки приоритета');
    if($('pddChoices').childElementCount)throw Error('12/15, повторный выбор');
    let stopped=false,turned=false;
    for(let i=0;i<1200&&!paused;i++){
      input.back=pdd.engine.pedal()==='back';
      input.fwd=!input.back;
      simTick(1/60);
      if(input.back&&!car.vel&&bodyPos().v< -8)stopped=true;
      if(sedan.v< -6&&sedan.u<0&&sedan.u> -LANE_W)turned=true;
      if(bodyPos().v> -8&&!turned)throw Error('12/15, въезд до завершения левого поворота легковой справа');
    }
    if(!stopped||!turned||!pddSuccess(pdd.result)||sedan.blink)throw Error('12/15, не выполнен поворот с пропуском');
    menuGo('pdd','series','main');
  });
  console.log('✓ Сравнение позиций и знаков, участники перекрёстка (@app-pdd-scenes)');
  const guidedSpeed=await page.evaluate(()=>{
    let count=0;
    for(const fps of [30,60,120])for(const q of pddPack.items.filter(q=>q.scene?.limit)){
      pddGo(q.id);
      doAct('pdd:select:'+q.answer);
      if(pddSelected.solo)doAct('pdd:reveal');
      doAct('pdd:wheel');
      choosePractice();
      let release=false;
      for(let frame=0;frame<fps*40&&!paused;frame++){
        if(frame%Math.round(fps*0.2)===0){
          input.fwd=/газ справа|Газ ↑/i.test(pdd.cue);
          input.back=/Тормоз слева|Тормоз ↓/.test(pdd.cue);
          if(!input.fwd&&!input.back)release=true;
        }
        simTick(1/fps);
      }
      if(!release||!pddSuccess(pdd.result))throw Error('Подсказки '+q.id+' '+fps+' Гц, ожидался зачёт, получено '+(pdd.reasonText||pdd.cue));
      count++;
    }
    return count;
  });
  assert.equal(guidedSpeed,24);
  console.log('✓ Восемь скоростных участков по подсказкам при 30, 60 и 120 Гц (@app-pdd-speed-hints)');
  const noBrake=await page.evaluate(()=>{
    let count=0;
    pddProgress().passed=pddItems().slice(0,100).filter(q=>!q.scene&&pddProgress().passed.includes(q.id)).map(q=>q.id);
    for(const q of pddItems().slice(0,100)){
      const s=q.scene;
      if(s?.kind!=='route'||!(s.wait||s.toggle||s.stop||s.limit||s.traffic==='follow'||s.turn==='yard'))continue;
      pddGo(q.id);
      doAct('pdd:select:'+q.answer);
      doAct('pdd:wheel');
      if(!pdd.engine.pilot)choosePractice();
      for(let t=0;t<2700&&!paused;t++){
        input.fwd=true;
        input.back=false;
        simTick(1/60);
      }
      if(!paused||pdd.result!=='route'||!pdd.reasonText||pddProgress().passed.includes(q.id))throw Error('Постоянный газ '+q.id+' '+pdd.result);
      count++;
    }
    return count;
  });
  assert.equal(noBrake,41);
  console.log('✓ В 41 упражнении одного газа недостаточно (@app-pdd-route-input)');
  await page.setViewportSize({width:568,height:320});
  const clues={
    '11/15':'первым','12/15':'машину справа','38/13':'обе машины','32/8':'со двора','38/5':'жёлтой линии',
    '34/12':'перехода','29/12':'конус','24/16':'шлагбаума','27/16':'рельса','1/5':'треугольниками',
    '3/15':'трамвая А','28/15':'грузовика справа','18/14':'легковую','25/15':'справа','5/2':'на спуске',
    '22/12':'края дороги','35/12':'за знаком','18/3':'до знака','11/19':'бордюру','36/12':'остановка слева',
    '14/12':'на мосту','22/5':'краевую линию','31/12':'на обочине','27/13':'трамва','36/13':'жесте',
    '34/13':'трамва','31/13':'жеста','6/13':'с попутных путей','13/13':'трамва','18/13':'встречная',
    '39/6':'жесту','37/6':'первый проезд','10/8':'левого края','33/9':'односторонней','8/9':'развернулся',
    '26/8':'из левой полосы','20/9':'во двор','14/8':'дальний ряд','37/9':'остановку','8/8':'рельс',
    '28/9':'задним ходом','16/2':'правый двор','24/9':'за переходом','29/16':'левой попутной',
    '37/8':'машины слева','28/5':'велополосу','28/10':'грузовик','13/16':'автобусу','30/10':'средний ряд',
    '37/10':'грузовик','8/5':'двойной прерывистой','40/10':'мопеда','5/11':'обгона грузовика',
    '7/11':'попутной полосе','19/11':'слева','27/11':'интервал','25/10':'за городом','39/10':'автомагистрали',
    '5/10':'с прицепом','38/10':'буксировке','33/3':'грузовик','16/4':'мокрой дороге','27/5':'разметкой',
    '35/20':'реакция','26/20':'интервал','20/19':'абс','39/20':'остановочный путь','29/17':'ходовыми огнями',
    '34/17':'ближний свет','31/17':'противотуманные фары','13/17':'задние противотуманные',
    '8/17':'ближним светом','19/17':'габариты','23/17':'тоннелем','20/17':'в тумане','15/17':'гудком',
    '19/7':'указатель','25/17':'светом','13/7':'руку','21/17':'без гудка','24/4':'у знака Б',
    '8/3':'у знака Б','13/4':'табличкой','36/4':'вдоль тротуара','9/4':'автомагистраль','17/3':'100 м','5/1':'сплошную'
  };
  assert.deepEqual(Object.keys(clues).sort(),drives.map(q=>q.pair).sort());
  const failures=[];
  for(const {id,pair} of drives){
    try{
      await page.evaluate(({id,clue})=>{
        pddGo(id);
        const q=pddCurrent(),s=q.scene,route=s.kind==='route';
        const origin=game.li,timing=s.family===4&&!s.wait;
        if(timing)(pddProgress().attempts??={})[id]=1;
        doAct('pdd:select:'+q.answer);
        doAct('pdd:wheel');
        for(const ok of id==='b11q15'?[true]:[false,true]){
          if(!pdd||paused||opt.camMode!==CAM_FP||pdd.lesson!==q)throw Error('Салон');
          const start=bodyPos(),engine=pdd.engine;
          render(0);
          if(['lane','pass','reverse','yard'].includes(s.turn)&&!opt.mirrors)throw Error('Нет зеркал');
          if(s.traffic==='emergency'&&!level.rend.some(o=>o.model==='beacon'))throw Error('Нет маяка');
          if(s.weather==='tunnel'&&!level.rend.some(o=>o.model==='tunnel'))throw Error('Нет тоннеля');
          if(engine.pilot&&$('pddChoices').childElementCount)throw Error('Повторный вопрос');
          if(route&&!engine.pilot)choosePractice(ok||timing);
          if(s.toggle&&!$('pddChoices').firstElementChild?.offsetHeight)throw Error('Нет кнопки переключения');
          for(let t=0;t<30;t++)simTick(1/60);
          if(car.vel||(!engine.pilot&&game.t)||pdd.result)throw Error('Старт без ввода');
          let moved=0;
          for(let t=0;t<2700&&!paused;t++){
            if(ok&&engine.needToggle?.())$('pddChoices').querySelector('button')?.click();
            const d=engine.left();
            input.back=ok&&(route?engine.pedal()==='back':s.kind==='yard'?d<=11&&!pdd.ready:
              s.kind==='rail'||s.kind==='nearZebra'?d<=18:d<=9.5);
            input.fwd=ok&&route?engine.pedal()==='fwd':!input.back;
            simTick(1/60);
            if(ok&&!paused&&!pdd.stillFrame&&engine.capture())render(0);
            const c=bodyPos();
            moved=Math.max(moved,Math.hypot(c.u-start.u,c.v-start.v));
          }
          if(!paused||!pdd.result||pddSuccess(pdd.result)!==ok||moved<0.5||!!ovCard.querySelector('[data-act="pdd:advance"]')!==ok)
            throw Error([ok?'успех':'ошибка',pdd.result,pdd.reasonText,moved,engine.left(),pdd.cue].join(' '));
          const frame=ovCard.querySelector('#pddFrame');
          const actions=frame?.querySelectorAll('button:not(.ghost,.linkbtn)');
          const caption=frame?.querySelector('h2')?.innerText;
          const box=frame?.getBoundingClientRect();
          if(!caption||caption.length>120||frame.querySelector('article')||
             actions.length!==1||actions[0].dataset.act!==(ok?'pdd:advance':'pdd:retry'))
            throw Error('Разбор или основная кнопка · '+frame?.innerText);
          if(box.top<innerHeight*.54||box.bottom>innerHeight+1)
            throw Error('Панель · верх '+box.top+' из '+innerHeight+' · '+caption);
          if(ok){
            if(!pdd.stillFrame||!frame.contains(pdd.stillFrame))throw Error('Не сохранён решающий кадр');
            if(/Заезд пройден/.test(caption)||!caption.toLowerCase().includes(clue.toLowerCase()))
              throw Error('Нет объяснения результата · '+caption);
            if(s.limit&&!caption.includes('км/ч'))throw Error('Нет измерения скорости');
            if(['rail','nearZebra'].includes(s.kind)&&!caption.includes(' м'))throw Error('Нет расстояния');
          }
          if(ok&&s.reaction){
            doAct('pdd:details');
            if(!pdd.reasonText?.startsWith('Реакция')||!ovCard.innerText.includes(pdd.reasonText))throw Error('Пропало время реакции');
          }
          if(!ok){
            if(route&&(pdd.result!=='route'||(engine.pilot?!pdd.hazard:timing||s.mode==='drive'?!pdd.reasonText:pdd.reasonText!==s.fail)))throw Error('Причина '+pdd.result+' '+pdd.reasonText);
            doAct('pdd:retry');
          }
        }
        if(!JSON.parse(localStorage.getItem(pddKey())).passed.includes(id))throw Error('Не сохранён заезд');
        doAct('pdd:advance');
        if(!pddProgress().passed.includes(id)||game.li!==origin||pdd)throw Error('Выход');
      },{id,clue:clues[pair]});
    }catch(e){failures.push(id);console.log('Ошибка',id,e.message.split('\n').slice(0,2).join(' '));}
  }
  assert.deepEqual(failures,[]);
  assert.equal(await page.evaluate(()=>pddProgress().passed.length),100);
  await page.evaluate(()=>{
    if(pddCurrent()||!ovCard.querySelector('[data-act="pdd:repeat"]'))throw Error('Нет итогов');
    doAct('pdd:repeat');
    if(pddCurrent()?.id!=='b11q15'||pddProgress().passed.length)throw Error('Нет повтора');
  });
  console.log('✓ 87 заездов с педалями и проверка ошибок (@app-pdd-cockpit)');
  console.log('✓ Стоп-кадры всей серии на 568×320 (@app-pdd-frame-catalog)');
  assert.deepEqual(errors.slice(0,8),[]);
  assert.equal(overflow.length,0,'Переполнение карточек');
  console.log(process.env.QUICK?'✓ Вопросы и разборы на 568×320 · быстрый прогон':
    '✓ Вопросы и разборы видны на всех размерах (@app-pdd-sizes)');
}finally{
  await browser.close();
  server.close();
}
