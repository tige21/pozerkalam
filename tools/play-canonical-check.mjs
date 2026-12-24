import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';

const {chromium}=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const html=read('index.html');
const primary='https://pozerkalam.space/play/';
const addresses=[primary,'https://www.pozerkalam.space/play/'];
assert.deepEqual([...read('landing/public/sitemap.xml').matchAll(/<loc>([^<]*\/play\/[^<]*)<\/loc>/g)].map(m=>m[1]),[primary]);
const browser=await chromium.launch();
const errors=[];
try{
  for(const installed of [false,true]){
    const ctx=await browser.newContext({serviceWorkers:'block'});
    const page=await ctx.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(installed=>{
      window.AUTH_PROVIDERS=['vk','yandex'];
      window.PREMIUM_WEB=true;
      Object.defineProperty(navigator,'standalone',{value:installed});
    },installed);
    const account={id:'local',name:'Ученик',payment_access:'public',providers:['vk']};
    await ctx.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url());
      if(addresses.includes(url.origin+url.pathname))return route.fulfill({contentType:'text/html',body:html});
      const api=url.pathname.replace(/^\/api\/v1/,'');
      if(api==='/progress')return route.fulfill({json:{data:req.postDataJSON()?.data||{}}});
      if(api==='/pay/create')errors.push('Переход создал платёж');
      if(['/me','/auth/refresh'].includes(api))return route.fulfill({json:{account,access:'local',refresh:'local',entitlements:[{product:'premium'}]}});
      return route.abort();
    });
    for(const [index,base] of addresses.entries()){
      async function visit(query){
        const response=page.url()===base+query ? await page.reload() : await page.goto(base+query);
        assert.equal(response.status(),200);
        assert.equal(response.request().redirectedFrom(),null);
        assert.equal(page.url(),base+'?utm_source=search#bookmark');
        assert.deepEqual(await page.locator('head link[rel="canonical"]').evaluateAll(els=>els.map(e=>e.href)),[primary]);
        assert.equal(await page.evaluate(()=>anPlatform()),installed?'pwa':'web');
      }
      await visit('?utm_source=search#bookmark');
      assert.equal(await page.evaluate(()=>!!acct||!!JSON.parse(localStorage.trainer_progress||'{}').sample),false);
      await page.evaluate(n=>localStorage.trainer_progress=JSON.stringify({sample:{wins:n}}),index+1);
      await visit('?mode=pdd&utm_source=search#bookmark');
      await page.waitForFunction(()=>pddCurrent()?.id==='b11q15');
      await visit('?mode=premium&utm_source=search#bookmark');
      await page.waitForFunction(()=>menu.tab==='premium');
      await page.evaluate(acct=>localStorage.pz_auth=JSON.stringify({acct,refresh:'local'}),account);
      await visit('?utm_source=search#bookmark');
      await page.waitForFunction(()=>acct?.id==='local'&&entitled('premium'));
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.trainer_progress).sample.wins),index+1);
      console.log('OK',base,installed?'standalone':'web','гость, ПДД, Премиум, профиль, закладка');
    }
    await page.goto(primary);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.trainer_progress).sample.wins),1);
    await ctx.close();
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
