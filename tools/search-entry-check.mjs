import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {serveLanding} from '../landing/fixture.mjs';

const {chromium}=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const entry='<script data-site-id="3">'+read('./web-entry.js')+'</script>';
const rb='<script defer src="/rb/script.js" data-site-id="3"></script>';
const deploy=read('../deploy-pozerkalam.sh');
assert(deploy.includes("Path('tools/web-entry.js').read_text()"));
const site='https://landing.invalid', play=site+'/play/';
const {srv,base}=await serveLanding(read('../index.html'));
const browser=await chromium.launch({channel:'chromium',ignoreDefaultArgs:['--disable-back-forward-cache']});
const errors=[];
const account={id:'owner',name:'Тест',provider:'vk',payment_access:'public'};
const logged={account,refresh:'local',access:'local',entitlements:[{product:'premium'}]};
async function open(){
  const p=await browser.newPage({serviceWorkers:'block'});
  p.setDefaultTimeout(5000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
    window.AUTH_PROVIDERS=['vk'];
    window.PREMIUM_WEB=true;
    window.goals=[];
    window.addEventListener('pageshow',e=>window.fromCache=e.persisted);
    document.addEventListener('securitypolicyviolation',e=>window.goals.push({name:'csp_error',url:e.blockedURI}));
  });
  await p.route('**/*',async r=>{
    const url=new URL(r.request().url()), route=url.pathname;
    if(url.origin===site){
      if(route==='/rb/script.js')return r.fulfill({contentType:'text/javascript',
        body:'window.rybbit={event:(name,props)=>goals.push({name,...props})}'});
      const response=await r.fetch({url:base+route+url.search});
      if(!response.headers()['content-type']?.startsWith('text/html'))return r.fulfill({response});
      const body=(await response.text()).replace('</head>',entry+(route==='/play/'?rb:'')+'</head>');
      const hashes=[...body.matchAll(/<script(?![^>]*\bsrc=)[^>]*>(.*?)<\/script>/gs)]
        .map(m=>"'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'");
      return r.fulfill({response,body,headers:{'content-type':'text/html;charset=utf-8','Content-Security-Policy':"script-src 'self' "+hashes.join(' ')}});
    }
    if(route==='/api/v1/pay/status')return r.fulfill({json:{status:'paid'}});
    if(route==='/api/v1/progress')return r.fulfill({json:{data:{}}});
    if(['/api/v1/me','/api/v1/auth/refresh'].includes(route))return r.fulfill({json:logged});
    errors.push(route);
    return r.abort();
  });
  return p;
}
const events=(p,name)=>p.evaluate(name=>goals.filter(e=>e.name===name),name);
const once=async(p,name)=>{
  await p.waitForFunction(name=>goals.some(e=>e.name===name),name);
  const items=await events(p,name);
  assert.equal(items.length,1);
  return items[0];
};
try{
  const p=await open();
  await p.goto(site+'/metodika/',{referer:'https://www.google.com/'});
  const search={entry_page:'/metodika/',entry_source:'google'};
  assert.deepEqual(await once(p,'search_entry'),{name:'search_entry',...search});
  await p.reload();
  assert.deepEqual(await events(p,'search_entry'),[]);
  await p.locator('header .brand').click();
  assert.deepEqual(await events(p,'search_entry'),[]);
  await p.locator('.hero-cta a').first().click();
  const app=await once(p,'app_open');
  assert.equal(p.url(),play);
  assert.equal(app.first_open,1);
  assert.equal(app.entry_page,search.entry_page);
  assert.equal(app.entry_source,search.entry_source);
  await p.evaluate(()=>{
    loadLevel(0); openLevel(0,'pick'); startDemo();
    for(let i=0;i<600&&!game.moved;i++)simTick(1/60);
    if(!demo || !game.moved)throw Error('Показ не поехал');
    stopDemo();
    simTick(0.1);
  });
  assert.deepEqual(await events(p,'first_move'),[]);
  await p.keyboard.down('w');
  const move=await once(p,'first_move');
  assert.deepEqual(move,{name:'first_move',mode:'drive',kind:'yard',li:1,...search});
  await p.keyboard.up('w');
  assert.deepEqual(await events(p,'csp_error'),[]);
  await p.goBack({waitUntil:'commit'});
  await p.waitForURL(site+'/',{waitUntil:'commit'});
  await p.waitForFunction(()=>window.fromCache!==undefined);
  assert.equal(await p.evaluate(()=>window.fromCache),true,'Страница не вернулась из bfcache');
  assert.deepEqual(await events(p,'csp_error'),[]);
  await p.locator('.hero-cta a').first().click();
  assert.equal((await once(p,'app_open')).first_open,0);
  await p.evaluate(()=>{openLevel(0,'pick');selectGear('R');input.fwd=true;});
  await p.waitForFunction(()=>game.moved);
  assert.deepEqual(await events(p,'first_move'),[]);
  await p.reload();
  assert.equal((await once(p,'app_open')).first_open,0);
  await p.evaluate(()=>{openLevel(0,'pick');selectGear('R');input.fwd=true;});
  await p.waitForFunction(()=>game.moved);
  assert.deepEqual(await events(p,'first_move'),[]);
  await p.evaluate(acct=>{
    localStorage.setItem('pz_auth',JSON.stringify({refresh:'local',acct:{...acct,ent:[]}}));
    sessionStorage.setItem('pz_pay',JSON.stringify({owner:acct.id,inv:'777',li:-1,via:'settings'}));
  },account);
  await p.goto(play+'?InvId=777&SignatureValue=private',{referer:'https://checkout.invalid/'});
  const receipt=await once(p,'purchase_ok');
  assert.equal(receipt.entry_page,search.entry_page);
  assert.equal(receipt.entry_source,search.entry_source);
  assert.equal((await once(p,'app_open')).first_open,0);
  assert(!JSON.stringify(await p.evaluate(()=>goals)).includes('private'));
  console.log('OK Google → методика → главная → игра → ручной заезд после демо → bfcache → повтор → макет оплаты под CSP');
  await p.unrouteAll({behavior:'wait'});
  await p.close();

  const q=await open();
  await q.goto(site,{referer:'https://yandex.ru/'});
  assert.equal((await once(q,'search_entry')).entry_source,'yandex');
  await q.locator('.hero-cta a[href="/play/?mode=pdd"]').click();
  await once(q,'pdd_open');
  await q.evaluate(()=>{pddStart('a','first');simTick(1);pddStart('series');input.back=true;simTick(0.5);});
  assert.deepEqual(await events(q,'first_move'),[]);
  await q.evaluate(()=>{input.back=false;input.fwd=true;});
  const ticket=await once(q,'first_move');
  assert.deepEqual(ticket,{name:'first_move',mode:'pdd',stage:'series',entry_source:'yandex',entry_page:'/'});
  await q.evaluate(()=>{pddStart('a');input.fwd=true;simTick(0.8);});
  assert.equal((await events(q,'first_move')).length,1);
  console.log('OK Яндекс → ПДД, без зачёта показа, стоянки и повторного заезда');
  await q.unrouteAll({behavior:'wait'});
  await q.close();

  const a=await open();
  await a.goto(site+'/?promo=private',{referer:'https://google.ru/'});
  assert.equal(await a.locator('script[src="/rb/script.js"]').count(),0);
  await a.goto(site+'/?utm_source=vk&utm_medium=social&utm_campaign=park&code=private#promo',{referer:'https://ya.ru/'});
  assert.deepEqual(await events(a,'search_entry'),[]);
  await a.locator('header a[href="/play/"]').click();
  assert.equal(a.url(),play);
  const social=await once(a,'app_open');
  assert.deepEqual([social.entry_source,social.utm_source,social.utm_medium,social.utm_campaign],['campaign','vk','social','park']);
  assert(!JSON.stringify(social).includes('private'));
  await a.goto(play+'?utm_source=new');
  const next=await once(a,'app_open');
  assert.deepEqual([next.entry_page,next.utm_source,next.utm_campaign],['/play/','new',undefined]);
  await a.goto(play,{referer:'https://google.com.invalid/'});
  assert.equal((await once(a,'app_open')).entry_source,'referral');
  await a.goto(play,{referer:'https://google.ru/'});
  assert.equal((await once(a,'app_open')).entry_source,'google');
  await a.addInitScript(()=>Object.defineProperty(window,'sessionStorage',{get(){throw Error('blocked')}}));
  await a.goto(play);
  assert.equal((await once(a,'app_open')).entry_source,'direct');
  console.log('OK внешние UTM, смена входа, прямая ссылка, запрет хранилища');
  assert.deepEqual(errors,[]);
}finally{
  for(const ctx of browser.contexts()){
    for(const page of ctx.pages())await page.unrouteAll({behavior:'wait'});
  }
  await browser.close();
  srv.close();
}
