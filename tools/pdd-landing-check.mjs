import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {serveLanding} from '../landing/fixture.mjs';

const pw=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const build=createHash('sha256').update(html).digest('hex').slice(0,12);
const {srv,base}=await serveLanding(html);
const browser=await pw[process.env.ENGINE||'chromium'].launch();
const site='https://landing.invalid',play=site+'/play/',entry=play+'?mode=pdd';
const premiumEntry=play+'?mode=premium';
const errors=[];
const profile={id:'owner',name:'Игрок',payment_access:'public',providers:['vk']};
const login={account:profile,refresh:'local',access:'local',provider:'vk',status:'ok'};
let owner=false;
async function open(mobile){
  const page=await browser.newPage({viewport:mobile?{width:360,height:640}:{width:1280,height:720},
    isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{
    if(new URL(req.url()).pathname.endsWith('/pay/create'))errors.push('Переход с сайта начал оплату');
  });
  await page.addInitScript(build=>{
    window.BUILD=build;
    window.AUTH_PROVIDERS=['vk','yandex'];
    window.PREMIUM_WEB=true;
    window.METRIKA_ID=1;
    window.entries=[];
    window.ym=(_,method,name,p)=>{
      if(method==='reachGoal'&&name==='pdd_open')entries.push(p);
    };
  },build);
  await page.route('**/*',async r=>{
    const url=new URL(r.request().url());
    if(url.origin===site){
      const response=await r.fetch({url:base+url.pathname+url.search});
      return r.fulfill({response});
    }
    const route=url.pathname.replace(/^\/api\/v1/,'');
    if(route==='/pay/status')return r.fulfill({json:{status:'pending'}});
    if(route==='/progress')return r.fulfill({json:{data:{}}});
    if(['/me','/auth/refresh','/auth/claim'].includes(route)){
      if(owner&&route==='/me'){
        const pack=execFileSync(process.execPath,[fileURLToPath(new URL('./pdd-series.mjs',import.meta.url)),'--pack'],{encoding:'utf8'});
        await page.addScriptTag({content:'premiumAccount=acct.id;pddPack='+pack+';'});
      }
      return r.fulfill({json:{...login,entitlements:owner?[{product:'premium'}]:[]}});
    }
    return r.abort();
  });
  return page;
}

async function start(page,mobile){
  await page.goto(site);
  const links=page.locator('.hero-cta a');
  assert.equal(await links.first().getAttribute('href'),'/play/');
  const tickets=page.getByRole('link',{name:'Попробовать 2 билета',exact:true});
  assert.equal(await tickets.count(),1,'На собранном сайте нет ссылки на два билета');
  if(mobile)await tickets.tap();
  else{
    await links.first().focus();
    await page.keyboard.press(process.env.ENGINE==='webkit'?'Alt+Tab':'Tab');
    assert(await tickets.evaluate(a=>a===document.activeElement));
    await page.keyboard.press('Enter');
  }
  await page.waitForFunction(()=>window.entries?.length===1);
  assert.equal(page.url(),play);
  if(mobile)await page.setViewportSize({width:740,height:360});
  await page.locator('.series canvas').first().waitFor();
  const launch=await page.evaluate(()=>[BUILD,entries[0].launch,pddCurrent()?.id,entries[0].returning]);
  assert.equal(launch[0],build);
  assert.equal(launch[1],'landing');
  console.log('INFO /play/?mode=pdd',...launch);
  return launch.slice(2);
}

try{
  console.log('INFO /play/',build);
  for(const mobile of [false,true]){
    const home=await open(mobile);
    await home.goto(site);
    const trial=home.getByRole('link',{name:'Попробовать бесплатно',exact:true});
    if(mobile)await trial.tap();
    else await trial.press('Enter');
    await home.waitForURL(play);
    if(mobile)await home.setViewportSize({width:568,height:320});
    await home.locator('[data-act="play"]').waitFor();
    assert.deepEqual(await home.evaluate(()=>[menu.scr,entries.length,!!pdd,game.runCounted||false]),['main',0,false,false]);
    await home.goto(site);
    await home.locator('#pdd .starts .other').click();
    await home.locator('.series canvas').first().waitFor();
    assert.equal(await home.evaluate(()=>pddCurrent().id),'b11q15');
    await home.close();
    const article=await open(mobile);
    await article.goto(site);
    await article.locator('.practice a[href="/pdd/"]').click();
    await article.locator('article a[href="/play/?mode=pdd"]').first().click();
    await article.waitForFunction(()=>window.entries?.length===1);
    assert.deepEqual(await article.evaluate(()=>[entries[0].launch,pddCurrent()?.id,entries[0].returning]),['landing','b11q15',0]);
    await article.close();
    const page=await open(mobile);
    assert.deepEqual(await start(page,mobile),['b11q15',0]);
    assert.deepEqual(await page.evaluate(()=>[pddItems().length,entitled('premium')]),[2,false]);
    await page.reload();
    assert.deepEqual(await page.evaluate(()=>[menu.scr,entries.length]),['main',0]);
    await page.goto(site+'/#premium');
    const premium=page.locator('#premium a.btn');
    assert.equal(await premium.getAttribute('href'),'/play/?mode=premium');
    if(mobile)await premium.tap();
    else await premium.press('Enter');
    await page.waitForURL(play);
    await page.locator('#overlay [data-act="auth:vk"]').waitFor();
    assert.deepEqual(await page.evaluate(()=>[menu.scr,menu.tab,menu.from,entries.length]),['settings','premium','main',0]);
    await page.reload();
    assert.equal(await page.evaluate(()=>menu.scr),'main');
    await page.close();
  }
  const page=await open(false);
  await page.goto(site);
  await page.locator('.hero-cta a').first().click();
  assert.equal(page.url(),play);
  assert.equal(await page.evaluate(()=>menu.scr),'main');
  for(const query of ['?mode=other','?mode=pdd&mode=other','?mode=premium&mode=pdd','?mode=premium&mode=premium']){
    await page.goto(play+query);
    assert.deepEqual(await page.evaluate(()=>[menu.scr,entries.length]),['main',0]);
  }
  const saved=await page.evaluate(()=>{
    doAct('menu:pdd');
    doAct('pdd:skip');
    const q=pddCurrent();
    doAct('pdd:select:'+((q.answer+1)%q.answers.length));
    doAct('pdd:wheel');
    pddFinish('safe');
    doAct('pdd:advance');
    doAct('pdd:mistakes');
    return pddProgress().answers;
  });
  assert.deepEqual(saved,{b12q15:0});
  assert.deepEqual(await start(page,false),['b12q15',1]);
  assert.deepEqual(await page.evaluate(()=>[pddProgress().answers,pddProgress().queue]),[saved,['b12q15']]);
  console.log('INFO Клавиатура, телефон, очередь ошибок и обычный старт (@dist-pdd-landing)');
  await page.goto(entry+'&promo=LOCAL');
  assert.deepEqual(await page.evaluate(()=>[menu.scr,menu.tab,entries.length]),['settings','premium',0]);
  await page.evaluate(()=>{
    sessionStorage.setItem('pz_nonce','local');
    sessionStorage.setItem('pz_ret',JSON.stringify({prem:true}));
  });
  await page.goto(entry+'#auth='+'local'.repeat(6));
  await page.waitForFunction(()=>!!acct&&menu.tab==='premium');
  assert.equal(await page.evaluate(()=>entries.length),0);
  await page.goto(premiumEntry+'&utm_source=landing');
  await page.locator('[data-act="pay-buy"]').waitFor();
  assert.equal(page.url(),play+'?utm_source=landing');
  await page.goto(premiumEntry+'#auth='+'local'.repeat(6));
  assert.equal(await page.evaluate(()=>menu.scr),'main');
  await Promise.all([page.waitForResponse('**/pay/status?*'),page.goto(premiumEntry+'&InvId=122')]);
  assert.equal(await page.evaluate(()=>payScreen?.pending?.inv),'122');
  await page.evaluate(()=>{
    sessionStorage.setItem('pz_pay',JSON.stringify({inv:123,owner:acct.id,li:levelAt(31),via:'pdd',mode:'practice',topic:'series',qid:'b38q13'}));
  });
  await Promise.all([page.waitForResponse('**/pay/status?*'),page.goto(entry+'&InvId=123')]);
  assert.deepEqual(await page.evaluate(()=>[payScreen?.intent?.qid,entries.length,entitled('premium')]),['b38q13',0,false]);
  await page.evaluate(()=>{
    const book=pddProgress();
    book.cursor='b37q8';
    book.seen=true;
    book.passed=['b11q15','b12q15','b38q13'];
    pddSave();
  });
  owner=true;
  assert.deepEqual(await start(page,false),['b37q8',1]);
  assert.equal(await page.evaluate(()=>pddPaid()&&pddValid(pddPack)),true);
  await page.goto(premiumEntry);
  await page.getByText('Премиум активен',{exact:false}).first().waitFor();
  assert.equal(await page.locator('[data-act="pay-buy"]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('INFO Переход на вкладку Премиума без оплаты (@dist-premium-landing)');
  console.log('INFO Приоритет входа, оплаты и продолжения владельца (@dist-pdd-landing-priority)');
}catch(e){
  console.error('ERROR /play/?mode=pdd',build,errors);
  throw e;
}finally{
  await browser.close();
  srv.close();
}
