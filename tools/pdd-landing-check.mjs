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
const errors=[];
const profile={id:'owner',name:'Игрок',payment_access:'public',providers:['vk']};
const login={account:profile,refresh:'local',access:'local',provider:'vk',status:'ok'};
let owner=false;
async function open(mobile){
  const page=await browser.newPage({viewport:mobile?{width:360,height:640}:{width:1280,height:720},
    isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>errors.push(e.message));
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
    const page=await open(mobile);
    assert.deepEqual(await start(page,mobile),['b11q15',0]);
    assert.deepEqual(await page.evaluate(()=>[pddItems().length,entitled('premium')]),[2,false]);
    await page.reload();
    assert.deepEqual(await page.evaluate(()=>[menu.scr,entries.length]),['main',0]);
    await page.close();
  }
  const page=await open(false);
  await page.goto(site);
  await page.locator('.hero-cta a').first().click();
  assert.equal(page.url(),play);
  assert.equal(await page.evaluate(()=>menu.scr),'main');
  for(const query of ['?mode=other','?mode=pdd&mode=other']){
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
  assert.deepEqual(errors,[]);
  console.log('INFO Приоритет входа, оплаты и продолжения владельца (@dist-pdd-landing-priority)');
}catch(e){
  console.error('ERROR /play/?mode=pdd',build,errors);
  throw e;
}finally{
  await browser.close();
  srv.close();
}
