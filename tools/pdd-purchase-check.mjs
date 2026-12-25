import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

const { chromium } = createRequire(path.join(process.env.PW_DIR || '/tmp/pw', 'package.json'))('playwright-core');
const sandbox = process.argv.includes('--sandbox');
const origin = 'https://pozerkalam.space', play = origin + '/play/';
const hash = (s, encoding = 'base64') => createHash('sha256').update(s).digest(encoding);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pz-pdd-check-'));

function protectedGame() {
  const html = path.join(dir,'public.html'), pack = path.join(dir,'levels.js'), min = path.join(dir,'min.html');
  execFileSync('python3',['tools/premium-web-build.py','index.html',html,pack,path.join(dir,'names.json')]);
  execFileSync('npx',['--yes','--prefer-offline','html-minifier-terser',html,'-o',min,'--collapse-whitespace','--remove-comments','--minify-css','true','--minify-js','true']);
  const source = fs.readFileSync(min,'utf8'), script = fs.readFileSync(pack,'utf8');
  const build = hash(source + hash(script),'hex').slice(0,16);
  fs.renameSync(pack,path.join(dir,build+'.js'));
  const body = source.replace('</head>','<meta name="pz-premium-sha256" content="'+hash(script)+'"><script>window.BUILD="'+build+'";window.AUTH_PROVIDERS=["vk","yandex"];window.PREMIUM_WEB=true</script></head>');
  const scripts = [...body.matchAll(/<script(?![^>]*\bsrc=)[^>]*>(.*?)<\/script>/gs)].map(m=>m[1]);
  const csp = "script-src 'self' " + [...scripts,script].map(s=>"'sha256-"+hash(s)+"'").join(' ');
  return {body,build,csp};
}

let browser, service, exited;
const errors = [], loads = [];
try {
  const {body,build,csp} = protectedGame();
  const paidIds = JSON.parse(execFileSync(process.execPath,['tools/pdd-series.mjs','--json'],{encoding:'utf8'})).map(q=>q.id);
  service = spawn('python3',['-u','tools/pdd-purchase-fixture.py',dir,build,sandbox?'sandbox':'verify'],{stdio:['pipe','pipe','inherit']});
  exited = once(service,'exit');
  const lines = createInterface({input:service.stdout})[Symbol.asyncIterator]();
  async function fixture(command) {
    if(command) service.stdin.write(JSON.stringify(command)+'\n');
    const line = await lines.next();
    assert.ok(!line.done,'Локальный сервис остановился');
    return JSON.parse(line.value);
  }
  const {base,session} = await fixture();
  assert.equal(new URL(base).hostname,'127.0.0.1');
  browser = await chromium.launch({executablePath:process.env.PW_CHROME});
  async function open(login) {
    const auth = {refresh:login.refresh,acct:{...login.account,ent:[]}};
    const page = await browser.newPage({serviceWorkers:'block',storageState:{cookies:[],origins:[
      {origin,localStorage:[{name:'pz_auth',value:JSON.stringify(auth)}]}
    ]}});
    page.setDefaultTimeout(9000);
    page.on('pageerror', e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin===origin && url.pathname==='/play/')
        return route.fulfill({body,contentType:'text/html; charset=utf-8',headers:{'Content-Security-Policy':csp}});
      if(url.origin===origin && url.pathname.startsWith('/api/v1/')){
        const headers = {'X-Real-IP':'127.0.0.1'};
        for(const h of ['authorization','content-type']) if(req.headers()[h]) headers[h]=req.headers()[h];
        const res = await fetch(base+url.pathname+url.search,{method:req.method(),headers,body:req.postDataBuffer(),redirect:'error'});
        if(url.pathname==='/api/v1/premium/levels/'+build) loads.push(res.status);
        return route.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
      }
      if(url.hostname==='checkout.invalid') return route.fulfill({contentType:'text/html',body:'Касса для проверки'});
      return route.fulfill({status:404,body:''});
    });
    await page.goto(play);
    await ready(page);
    return page;
  }
  const ready = p=>p.waitForFunction(()=>!!acct && !!acctAccess && !syncBusy);
  const tap = (p,id)=>p.locator('#overlay [data-act="'+id+'"]').click();
  async function choose(p,id){
    const row=p.locator('.pdd-nav details:has([data-act="pdd:jump:'+id+'"])');
    if(await row.getAttribute('open')===null) await row.locator('summary').click();
    await tap(p,'pdd:jump:'+id);
  }
  async function catalog(p,owner) {
    await p.locator('.pdd-nav').waitFor();
    assert.equal(await p.locator('.pdd-nav [data-act^="pdd:jump:"]').count(),paidIds.length+9);
    assert.equal(await p.locator('.pdd-nav [data-locked]').count(),owner?0:paidIds.length+7);
  }
  async function drive(p,id){
    await p.waitForFunction(id=>pddCurrent()?.id===id && pddPaid() && !!document.querySelector('.series canvas'),id);
    await catalog(p,true);
    await tap(p,'pdd:select:1');
    await tap(p,'pdd:wheel');
    assert.equal(await p.evaluate(()=>document.body.classList.contains('pdd-driving') && !paused && opt.camMode===CAM_FP && pdd.lesson.id),id);
  }
  async function checkout(p){
    await Promise.all([p.waitForURL('https://checkout.invalid/**'),tap(p,'pay-buy')]);
    const query=new URL(p.url()).searchParams;
    assert.equal(query.get('IsTest'),sandbox?'1':null);
    assert.equal(Number(query.get('OutSum')),149);
    const invoice=Number(query.get('InvId'));
    assert.ok(invoice>0);
    return invoice;
  }
  const page=await open(session);
  await tap(page,'menu:pdd');
  await catalog(page,false);
  const lockedIds=await page.locator('.pdd-nav [data-locked]').evaluateAll(rows=>rows.map(b=>b.dataset.act.split(':').pop()));
  assert.equal(paidIds.length,98);
  assert.deepEqual(await page.evaluate(()=>PDD_TRIAL.map(q=>q.id)),['b11q15','b12q15']);
  assert.equal(paidIds[0],'b38q13');
  for(const id of ['yard','curb'])assert(lockedIds.includes(id));
  assert.deepEqual(lockedIds.slice(0,98).sort(),[...paidIds].sort());
  const selected=sandbox?'b32q20':'b38q13';
  async function selectedAfterCheckout(){
    if(!sandbox)return drive(page,selected);
    await page.waitForFunction(id=>pddCurrent()?.id===id&&pddPaid(),selected);
    await tap(page,'pdd:select:1');
    assert(await page.locator('.pdd-wrong').isVisible());
    assert.equal(await page.locator('.series canvas,[data-act="pdd:wheel"]').count(),0);
  }
  const number=await page.evaluate(id=>PDD_ROWS.find(([qid])=>qid===id)[2],selected);
  const title=await page.evaluate(id=>PDD_ROWS.find(([qid])=>qid===id)[1],selected);
  await choose(page,selected);
  const offerForQuestion=await page.locator('.paywall').innerText();
  assert(offerForQuestion.includes(title),offerForQuestion);
  assert.match(offerForQuestion,new RegExp(number.replace('/','\\D+')));
  assert.match(offerForQuestion,/149 ₽ навсегда/);
  assert.deepEqual(loads,[]);
  await tap(page,'pay-close');
  assert(await page.evaluate(()=>!payScreen&&!pddPack&&pddCurrent()?.id==='b11q15'));
  await choose(page,selected);
  const invoice=await checkout(page);
  const [status]=await Promise.all([page.waitForResponse('**/pay/status?*'),page.goto(play+'?InvId='+invoice)]);
  assert.equal((await status.json()).status,'pending');
  assert.deepEqual(loads,[]);
  assert.equal((await fixture({invoice})).paid,true);
  await selectedAfterCheckout();
  assert.deepEqual(loads,[200]);
  console.log('✓ До подтверждения доступ закрыт. После двух уведомлений один Премиум, выбранный билет '+selected+' (@acct-pdd-purchase-service)');
  await page.reload();
  await ready(page);
  await tap(page,'menu:pdd');
  await selectedAfterCheckout();
  await page.close();
  const buyer=await open((await fixture({provider:'vk'})).session);
  assert.equal(await buyer.locator('[data-act="menu:pdd"] span').innerText(),'Премиум');
  await tap(buyer,'menu:pdd');
  await catalog(buyer,true);
  for(const id of lockedIds){
    await choose(buyer,id);
    if(await buyer.evaluate(()=>!pddCurrent().scene)){
      await tap(buyer,'pdd:select:1');
      assert.equal(await buyer.locator('.series canvas,[data-act="pdd:wheel"]').count(),0);
      assert(await buyer.locator('.pdd-right').isVisible());
      await tap(buyer,'pdd:skip');
      continue;
    }
    await drive(buyer,id);
    await buyer.keyboard.press('Escape');
    assert.equal(await buyer.locator('#overlay h1').innerText(),await buyer.evaluate(()=>pdd.lesson.title));
    await tap(buyer,'pdd:exit');
    await buyer.locator('.series canvas').waitFor();
    assert.equal(await buyer.locator('.pdd-nav [aria-current]').getAttribute('data-act'),'pdd:jump:'+id);
  }
  console.log('✓ Все 98 платных вопросов и 7 тренировок доступны, теория без заезда');
  await choose(buyer,'b11q15');
  await tap(buyer,'pdd:select:0');
  assert(await buyer.evaluate(()=>authMe()));
  assert(await buyer.evaluate(()=>pddPaid()&&pddSelected?.n===0&&menu.tab==='solution'));
  const account=await buyer.evaluate(()=>({id:acct.id,payment_access:'public'}));
  await buyer.route('**/api/v1/me',r=>r.fulfill({json:{account,entitlements:[]}}),{times:1});
  assert(await buyer.evaluate(()=>authMe()));
  await catalog(buyer,false);
  assert(await buyer.evaluate(()=>!pddPaid()&&!pddSelected&&menu.tab==='series'));
  await tap(buyer,'pdd:select:1');
  assert(await buyer.evaluate(()=>pddSelected?.n===1&&pddCurrent().id==='b11q15'));
  await buyer.evaluate(()=>authDrop('','expired'));
  assert(await buyer.evaluate(()=>menu.scr==='main'&&!pddSelected&&!pdd&&!acct));
  await buyer.close();
  const other=await open((await fixture({provider:'yandex'})).session);
  await tap(other,'menu:pdd');
  await catalog(other,false);
  await choose(other,'gate');
  await other.locator('[data-act="pay-buy"]').waitFor();
  assert.deepEqual(loads,[200,200,200]);
  console.log('✓ Перезагрузка и вход с чистого устройства сохраняют доступ. У другого профиля доступны только два бесплатных билета');
  await tap(other,'pay-close');
  await tap(other,'back');
  await tap(other,'menu:exam');
  await tap(other,'exam-start');
  const offer=await other.locator('.paywall').innerText();
  const examInvoice=await checkout(other);
  assert.equal((await fixture({invoice:examInvoice})).paid,true);
  await other.goto(play+'?InvId='+examInvoice);
  await other.waitForFunction(()=>pddPaid() && !payScreen && LEVELS[game.li].examRoute);
  await other.reload();
  await ready(other);
  await tap(other,'menu:pdd');
  await catalog(other,true);
  await choose(other,'red');
  await drive(other,'red');
  assert.deepEqual(errors,[]);
  console.log('✓ Покупка из экзамена открыла экзамен и платный заезд на светофоре без повторной покупки');
  assert.match(offer,/билеты ПДД/i);
  await other.close();
  const forecast=await open((await fixture({provider:'yandex',forecast:true})).session);
  let creates=0;
  forecast.on('request',req=>{if(req.url().endsWith('/pay/create'))creates++;});
  const pick=choice=>tap(forecast,'pdd:guess:'+choice);
  const marked=()=>forecast.locator('.choices [aria-pressed=true]').getAttribute('data-act');
  await forecast.evaluate(()=>{
    doAct('menu:pdd');
    for(const q of PDD_TRIAL){
      doAct('pdd:select:'+q.answer);
      doAct('pdd:wheel');
      for(let i=0;i<1800&&!paused;i++){
        input.fwd=i>720;
        simTick(1/60);
      }
      doAct('pdd:advance');
    }
  });
  const before=loads.length;
  assert.match(await forecast.locator('#pddEnd').innerText(),/149 ₽ навсегда/);
  await pick('both');
  await pick('dps');
  assert.equal(await marked(),'pdd:guess:dps');
  assert(await forecast.evaluate(()=>!payScreen&&!pddPack&&!pdd&&pddProgress().answers.b38q13==null));
  await tap(forecast,'pdd:more');
  assert(await forecast.evaluate(()=>payScreen.intent.guess==='dps'&&payScreen.intent.source==='results'&&!('guess' in payProps())));
  await forecast.goBack();
  assert.equal(await marked(),'pdd:guess:dps');
  assert.equal(creates,0);
  assert.equal(loads.length,before);
  console.log('✓ 38/13 · выбор и отмена без счёта и проверки ответа (@acct-pdd-forecast)');
  await tap(forecast,'pdd:more');
  const third=await checkout(forecast);
  const [pending]=await Promise.all([forecast.waitForResponse('**/pay/status?*'),forecast.goto(play+'?InvId='+third)]);
  assert.equal((await pending.json()).status,'pending');
  assert(await forecast.evaluate(()=>payScreen.intent.guess==='dps'&&!pddPaid()&&!pddPack));
  assert.equal(loads.length,before);
  await forecast.route('**/premium/levels/*',r=>r.fulfill({status:503,json:{}}),{times:1});
  assert.equal((await fixture({invoice:third})).paid,true);
  await forecast.waitForFunction(()=>entitled(PAYWALL.product)&&!payScreen&&!pddPaid()&&!!ovCard.querySelector('[data-act="pdd:more"]'));
  await tap(forecast,'pdd:more');
  await forecast.waitForFunction(()=>pddPaid()&&pddCurrent()?.id==='b38q13');
  assert.equal(await marked(),'pdd:guess:dps');
  assert.equal(creates,1);
  assert.equal(loads.length,before+1);
  console.log('✓ 38/13 · после сбоя загружен тот же вопрос без повторного счёта (@acct-pdd-forecast-retry)');
  await forecast.reload();
  await ready(forecast);
  await tap(forecast,'menu:pdd');
  assert.equal(await marked(),'pdd:guess:dps');
  if(sandbox)await pick('both');
  assert.equal(await marked(),sandbox?'pdd:guess:both':'pdd:guess:dps');
  assert(await forecast.evaluate(()=>!pdd&&pddProgress().answers.b38q13==null&&!pddProgress().attempts?.b38q13));
  await tap(forecast,'pdd:confirm');
  const started=await forecast.evaluate(()=>{
    doAct('pdd:confirm');
    const b=pddProgress();
    return [pdd.lesson.id,pdd.lesson.guesses[pddSelected.n],b.answers.b38q13,b.live.b38q13,!!b.guess,!!b.missed?.includes('b38q13'),!paused];
  });
  assert.deepEqual(started,['b38q13',sandbox?'both':'dps',+sandbox,+sandbox,false,!sandbox,true]);
  assert.equal(creates,1);
  console.log('✓ 38/13 · прогноз пережил перезапуск, зачтён при старте (@acct-pdd-forecast-resume)');
  await forecast.keyboard.press('Escape');
  await tap(forecast,'pdd:exit');
  await choose(forecast,'red');
  await tap(forecast,'pdd:select:1');
  const [second]=await Promise.all([forecast.waitForEvent('popup'),forecast.evaluate(()=>{window.open('about:blank');})]);
  await second.evaluate(()=>localStorage.setItem('pz_auth',JSON.stringify({acct:{id:'other'},refresh:'local'})));
  await second.close();
  await tap(forecast,'pdd:wheel');
  assert(await forecast.evaluate(()=>menu.scr==='main'&&!pddSelected&&!pdd&&!acct&&!pddPaid()));
  assert.equal(await forecast.evaluate(()=>authRead()?.acct.id),'other');
  assert.deepEqual(errors,[]);
  console.log('✓ Обновление прав, истечение сессии и смена профиля (@acct-pdd-choice-refresh)');
} finally {
  await browser?.close();
  service?.stdin.end();
  const result=await exited;
  fs.rmSync(dir,{recursive:true,force:true});
  if(result && result[0]!==0) process.exitCode=1;
}
