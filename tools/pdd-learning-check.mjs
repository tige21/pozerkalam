import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import path from 'node:path';
import {listen} from './pdd-studio.mjs';

const pw=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const server=await listen(0,false,true);
const browser=await pw[process.env.ENGINE||'chromium'].launch();
const page=await browser.newPage({viewport:{width:740,height:360},hasTouch:true,isMobile:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.goto('http://127.0.0.1:'+server.address().port);
  for(const first of [1,0]){
    const events=await page.evaluate(()=>{
      const events={};
      track=(name,props)=>(events[name]??=[]).push(anProps(props));
      doAct('menu:pdd');
      const q=pddCurrent();
      doAct('pdd:select:'+q.answer);
      doAct('pdd:skip');
      doAct('pdd:select:'+pddCurrent().answer);
      doAct('pdd:skip');
      pddGo(q.id);
      if(pddVisit.returning)throw Error('Серия изменила историю бонуса');
      events.pay=payProps({via:'pdd',topic:'series',qid:'b38q13'});
      return events;
    });
    assert.equal(events.pdd_open[0].returning,1-first);
    assert.ok(['classic','priority'].includes(events.pdd_open[0].trial));
    assert.equal(events.pdd_view.length,4);
    assert.equal(events.pdd_choice[0].first,first);
    assert.equal(events.pdd_choice[1].first,first);
    assert.equal(events.pay.id,'b38q13');
    assert.equal(events.pay.mode,'drive');
    assert.equal(events.pay.trial,events.pdd_open[0].trial);
    assert.equal(events.pdd_open[0].launch,'menu');
    assert.equal(events.pay.source,'unknown');
    await page.reload();
  }
  console.log('✓ Возврат в серию, первый выбор и продолжение в оплате (@an-pdd-series-return)');
  await page.setViewportSize({width:1280,height:720});
  const sidebar=[];
  for(const correct of [false,true]){
    sidebar.push(await page.evaluate(correct=>{
      localStorage.removeItem(pddKey());
      pddBook=null;
      pddGo('b12q15');
      const q=pddCurrent();
      doAct('pdd:select:'+((q.answer+Number(!correct))%q.answers.length));
      const nav=ovCard.querySelector('.pdd-nav');
      return [nav.querySelector('[aria-current]').innerText,nav.querySelector('[data-act="pdd:mistakes"]')?.innerText];
    },correct));
  }
  assert.deepEqual(sidebar[0],sidebar[1],'Темы выдали правильность ответа до заезда');
  await page.setViewportSize({width:740,height:360});
  const stats=await page.evaluate(()=>{
    const key=pddKey();
    function reset(){
      localStorage.removeItem(key);
      pddBook=null;
      doAct('menu:pdd');
    }
    reset();
    for(const q of PDD_TRIAL){
      doAct('pdd:select:'+q.answer);
      doAct('pdd:skip');
    }
    const correct={...pddProgress()};
    reset();
    for(const q of PDD_TRIAL){
      doAct('pdd:select:'+((q.answer+1)%q.answers.length));
      doAct('pdd:wheel');
      pddFinish('safe');
      if(!JSON.parse(localStorage.getItem(key)).passed?.includes(q.id))throw Error('Успех теряется при перезагрузке');
      doAct('pdd:advance');
    }
    pddBook=null;
    const book=pddProgress();
    return {answers:PDD_TRIAL.map(q=>correct.answers[q.id]),skipped:correct.skipped,wrong:PDD_TRIAL.map(q=>book.answers[q.id]),missed:book.missed?.length,passed:book.passed?.length};
  });
  assert.deepEqual(stats,{answers:[1,1],skipped:[],wrong:[0,0],missed:2,passed:2});
  await page.reload();
  await page.evaluate(()=>{
    doAct('menu:pdd');
    doAct('pdd:mistakes');
    for(const q of PDD_TRIAL){
      if(pddCurrent()!==q)throw Error('Очередь ошибок');
      doAct('pdd:select:'+q.answer);
      doAct('pdd:wheel');
      if(!pdd?.solo)throw Error('Подсказка при повторении');
      pddFinish('safe');
      doAct('pdd:advance');
    }
    const b=pddProgress();
    if(b.missed.length||b.solo.length!==2||PDD_TRIAL.some(q=>b.answers[q.id]!==0))throw Error('Изменилась первая попытка');
  });
  console.log('✓ Ответы, заезды, сохранение до перехода и повтор ошибок (@app-pdd-learning)');
  await page.evaluate(()=>{
    for(const id of ['b12q15','b38q13','b37q8']){
      pddGo(id);
      const q=pddCurrent();
      doAct('pdd:select:'+((q.answer+1)%q.answers.length));
      if(ovCard.querySelector('.pdd-right,.pdd-wrong')||!ovCard.querySelector('[data-act="pdd:reveal"]'))throw Error('Ранний разбор '+id);
      doAct('pdd:wheel');
      if(!pdd.solo||/за ним|уступи|сначала пропусти/i.test(pdd.cue))throw Error('Выдан ответ '+id);
      if($('pddChoices').childElementCount)throw Error('Повторный вопрос '+id);
      if(document.querySelector('.drive-cue'))throw Error('Подсвечена педаль');
      pddFinish('safe');
      doAct('pdd:details');
      if(!ovCard.querySelector('.pdd-wrong')||!ovCard.innerText.includes(q.answers[q.answer]))throw Error('Нет разбора '+id);
      pddGo(id);
      doAct('pdd:select:'+q.answer);
      doAct('pdd:reveal');
      if(!ovCard.querySelector('.pdd-right'))throw Error('Не открыть объяснение');
      doAct('pdd:wheel');
      if(pdd.solo)throw Error('Разбор выдан за самостоятельный заезд');
    }
  });
  console.log('✓ Самостоятельный выбор до разбора и помощь по запросу (@app-pdd-blind)');
  await page.evaluate(()=>{
    localStorage.removeItem(pddKey());
    pddBook=null;
    doAct('menu:pdd');
    doAct('pdd:select:'+pddCurrent().answer);
    doAct('pdd:wheel');
    pddFinish('safe');
  });
  const beforeRetry=await page.evaluate(()=>localStorage.getItem(pddKey()));
  for(const key of [true,false]){
    await page.evaluate(saved=>localStorage.setItem(pddKey(),saved),beforeRetry);
    await page.reload();
    await page.evaluate(()=>{
      doAct('menu:pdd');
      if(pddCurrent()!==PDD_TRIAL[1]||!pddProgress().passed.includes(PDD_TRIAL[0].id))throw Error('Повтор уже зачтённого заезда');
      doAct('pdd:select:'+pddCurrent().answer);
      doAct('pdd:wheel');
      if(!pdd.solo)throw Error('Нет самостоятельной попытки');
      pddFinish('route');
    });
    await page.locator('[data-act="pdd:details"]').tap();
    if(key)await page.keyboard.press('r');
    else await page.locator('[data-act="pdd:retry"]').tap();
    await page.evaluate(()=>{
      if(paused||pdd?.lesson?.id!=='b12q15')throw Error('Повтор не начался');
      pddFinish('safe');
      if(!$('pddFrame').textContent.includes('Получилось с подсказкой'))throw Error('12/15 пропущена подсказка');
      if(!pddProgress().passed.includes('b12q15')||pddProgress().solo?.includes('b12q15')||!pddMissed().includes('b12q15'))
        throw Error('Повтор после разбора засчитан как самостоятельный');
    });
  }
  console.log('✓ Клавиша R и кнопка сохраняют ошибку после разбора (@app-pdd-retry-key)');
  console.log('✓ Подсказка отражена в результате (@app-pdd-frame-assisted)');
  const control=await listen(0,false,false,true);
  try{
    await page.goto('http://127.0.0.1:'+control.address().port+'/?trial=priority');
    const ids=await page.evaluate(()=>{
      if(pddPack||pddTags().trial!=='classic')throw Error('Изоляция старой пары');
      doAct('menu:pdd');
      doAct('pdd:select:0');
      doAct('pdd:wheel');
      if(!pdd?.engine||pdd.solo)throw Error('Контрольный заезд');
      return pddItems().map(q=>q.id);
    });
    assert.deepEqual(ids,['yard','curb']);
  }finally{control.close();}
  console.log('✓ Возврат после успеха и отдельный контрольный вариант (@app-pdd-compare)');
  for(const mode of ['ticket','generic']){
    const flags=mode==='ticket'?[]:['--generic-offer'];
    const html=execFileSync(process.execPath,[fileURLToPath(new URL('./pdd-series.mjs',import.meta.url)),'--html',...flags],
      {encoding:'utf8',maxBuffer:4*1024*1024});
    const guest=await browser.newPage({viewport:{width:568,height:320},hasTouch:true,isMobile:true,serviceWorkers:'block'});
    const root='https://trial.invalid/';
    await guest.route('**/*',r=>r.fulfill(r.request().url()===root?
      {status:200,contentType:'text/html',body:html.replace('</head>','<script>window.AUTH_PROVIDERS=["vk","yandex"];window.PREMIUM_WEB=true</script></head>')}:{status:404}));
    await guest.goto(root);
    assert(await guest.locator('[data-act="menu:pdd"] small').isVisible());
    const offer=await guest.evaluate(()=>{
      doAct('menu:pdd');
      for(const q of PDD_TRIAL){
        doAct('pdd:select:'+q.answer);
        doAct('pdd:skip');
      }
      const result=ovCard.querySelector('.pdd-page').innerText;
      doAct('pdd:more');
      return {result,props:payProps(),text:ovCard.innerText};
    });
    assert.match(offer.result,/Верно с первого раза · 2 из 2/);
    assert.match(offer.result,/Успешных заездов · 0 из 2/);
    assert.equal(offer.props.offer,mode);
    assert.equal(offer.props.trial,'priority');
    assert.equal(offer.props.id,'b38q13');
    assert.match(offer.text,/149 ₽ навсегда/);
    assert.equal(offer.text.includes('Левый поворот и спецмашина'),mode==='ticket');
    await guest.close();
  }
  console.log('✓ Одни и те же вопросы и цена с двумя вариантами предложения (@app-pdd-offer)');
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();
  server.close();
}
