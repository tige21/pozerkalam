import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';

const pw=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const browser=await pw[process.env.ENGINE||'chromium'].launch();
const page=await browser.newPage({viewport:{width:740,height:360},hasTouch:true,isMobile:true,serviceWorkers:'block'});
const url='https://trial.invalid/play/';
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(5000);
await page.addInitScript(()=>{
  window.AUTH_PROVIDERS=['vk','yandex'];
  window.PREMIUM_WEB=true;
  window.METRIKA_ID=1;
  window.events={};
  window.ym=(_,method,name,p)=>{
    if(method==='reachGoal')(events[name]??=[]).push(p);
  };
});
await page.route('**/*',r=>r.fulfill(r.request().url()===url?{contentType:'text/html',body:html}:{status:404}));
const events=name=>page.evaluate(name=>window.events[name]||[],name);
const paint=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
try{
  const variants=['catalog','skips','mixed','mistakes','clean'];
  const labels=[];
  for(const kind of variants){
    await page.goto(url);
    await page.evaluate(kind=>{
      localStorage.removeItem(pddKey());
      pddBook=null;
      doAct('menu:pdd');
      if(kind==='catalog')return;
      for(const q of PDD_TRIAL){
        if(kind==='skips'||kind==='mixed'&&q===PDD_TRIAL[1])doAct('pdd:skip');
        else{
          doAct('pdd:select:'+((q.answer+Number(kind==='mistakes'))%q.answers.length));
          doAct('pdd:wheel');
          pddFinish('safe');
          doAct('pdd:advance');
        }
      }
    },kind);
    await paint();
    await page.evaluate(kind=>doAct(kind==='catalog'?'pdd:jump:b38q13':'pdd:more'),kind);
    const locked=await events('pdd_locked');
    assert.equal(locked.length,1,kind);
    assert.equal(locked[0].id,'b38q13');
    const {source,summary}=locked[0];
    labels.push(summary||source);
    for(const name of ['paywall_view','paywall_close','pdd_return']){
      if(name==='paywall_close')await page.locator('[data-act="pay-close"]').tap();
      const [p]=await events(name);
      assert.equal(p.source,source,name);
      assert.equal(p.summary,summary,name);
    }
    await paint();
    if(kind!=='catalog'){
      const results=await events('pdd_results');
      assert.equal(results.length,1,kind);
      assert.equal(results[0].summary,kind);
      assert.equal(results[0].drives,{skips:0,mixed:1,mistakes:2,clean:2}[kind]);
      assert.equal((await events('pdd_offer_view')).length,Number(kind==='clean'));
    }
    console.log('INFO 38/13',kind,source,summary||'');
  }
  assert.deepEqual(labels,variants,'Смешаны источники выбора 38/13');
  await page.setViewportSize({width:360,height:740});
  await page.reload();
  await page.evaluate(()=>{
    doAct('menu:pdd');
    pddEnd();
  });
  await paint();
  assert.equal((await events('pdd_offer_view')).length,0,'Итоги закрыты просьбой повернуть телефон');
  const scene=page.locator('#pddEnd canvas[data-preview]');
  await scene.evaluate(el=>el.style.transform='translateY(200vh)');
  await page.setViewportSize({width:740,height:360});
  await paint();
  assert.equal((await events('pdd_offer_view')).length,0,'Перекрёсток за пределами экрана');
  await scene.evaluate(el=>el.style.transform='');
  await page.waitForFunction(()=>window.events.pdd_offer_view?.length);
  await page.locator('[data-act="pdd:compare"]').tap();
  await page.locator('#pddCompare footer [data-act="pdd:return"]').tap();
  await page.evaluate(()=>menuGo('pdd','series','main'));
  await page.setViewportSize({width:720,height:340});
  await paint();
  const guesses=page.locator('[data-act^="pdd:guess:"]');
  await guesses.first().tap();
  await guesses.first().tap();
  assert.equal((await events('pdd_forecast')).length,1);
  assert.equal((await events('pdd_offer_view')).length,1);
  await page.locator('[data-act="pdd:more"]').tap();
  const props=await page.evaluate(()=>{
    const saved=JSON.parse(JSON.stringify(payScreen.intent));
    return payProps(payIntent(saved.li,saved.via,saved.mode,null,saved));
  });
  assert.equal(props.source,'results');
  assert.equal(props.summary,'clean');
  assert.equal(props.forecast,true);
  for(const name of ['pdd_offer_view','pdd_forecast','pdd_locked','paywall_view']){
    const [p]=await events(name);
    assert.equal(p.id,'b38q13',name);
    assert.equal(p.source,'results',name);
    assert.equal(p.summary,'clean',name);
    assert.equal(p.drives,2,name);
    assert.equal(p.forecast,Number(name!=='pdd_offer_view'),name);
    for(const key of Object.keys(p))
      assert.ok(['via','topic','id','mode','offer','trial','launch','source','summary','drives','forecast','account'].includes(key),name+' '+key);
  }
  const auth=await page.evaluate(()=>{
    const intent=payScreen.intent;
    return [
      pddPayTags({...intent,guess:'both',prompt:'private'}),
      pddPayTags({...intent,qid:'other'}),
      pddPayTags({...intent,launch:'foreign',source:'outside'})
    ];
  });
  assert.equal(auth[0].forecast,true);
  assert(!('guess' in auth[0])&&!('prompt' in auth[0]));
  assert.equal(auth[1],undefined);
  assert.equal(auth[2].source,'unknown');
  assert.equal(auth[2].launch,'unknown');
  assert(!('summary' in auth[2]));
  assert.deepEqual(errors,[]);
  console.log('INFO 38/13 · видимый показ, выбор, возврат, оплата без ответа (@an-pdd-offer)');
}catch(e){
  console.error('ERROR 38/13',errors);
  throw e;
}finally{
  await browser.close();
}
