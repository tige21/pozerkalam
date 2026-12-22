import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const engine=process.env.BROWSER || 'chromium';
const root=(engine==='webkit' && process.env.PW_WEBKIT) || process.env.PW_DIR || '/tmp/pw';
const pw=createRequire(path.resolve(root,'package.json'))('playwright-core');
const browser=await pw[engine].launch();
const [width,height]=(process.env.VIEWPORT || '667x375').split('x').map(Number);
const mobile=width<1000;
const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,
  deviceScaleFactor:mobile?2:1,serviceWorkers:'block'});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const premiumFile=process.env.PREMIUM_GAME;
const localURL='https://game.test/play/';
await page.route(/^https?:/,r=>{
  if(!premiumFile || r.request().url()!==localURL) return r.abort();
  const body=readFileSync(premiumFile,'utf8');
  const hashes=Array.from(body.matchAll(/<script>([\s\S]*?)<\/script>/g),
    m=>"'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'");
  return r.fulfill({body,contentType:'text/html; charset=utf-8',headers:{'Content-Security-Policy':"script-src "+hashes.join(' ')}});
});
page.setDefaultTimeout(5000);
const cdp=mobile && engine==='chromium' ? await page.context().newCDPSession(page) : null;
const input=!mobile?'клавиатура':cdp?'касания':'касания, удержание мышью';
const coach=page.locator('#coach');
const finish=coach.locator('button.cfin');
const wait=ms=>page.waitForTimeout(ms);
const button=act=>page.locator('#overlay [data-act="'+act+'"]');
const click=el=>mobile?el.tap():el.click();
const key={back:'Space',center:'x',left:'ArrowLeft',right:'ArrowRight'};
const reaction=Number(process.env.REACTION_MS || 250);
const one=Number(process.env.SCREEN_ONLY);
const recover=process.env.RECOVER==='1';
const shots=process.env.SCREENSHOTS;
let level=0;
let sequence=0;
async function screenshot(){
  if(shots) await page.screenshot({path:path.join(shots,engine+'-'+width+'-'+level+'-'+(++sequence)+'.png')});
}
async function prompt(re,timeout=30000){
  const result=await page.waitForFunction(source=>{
    const node=document.querySelector('#coach .cm');
    if(!node || !node.getClientRects().length || !new RegExp(source,'i').test(node.innerText)) return;
    return {text:node.innerText,clipped:node.scrollWidth>node.clientWidth+1 && node.clientWidth>0};
  },re.source,{timeout});
  const {text,clipped}=await result.jsonValue();
  await result.dispose();
  console.log(level,text,clipped?'(обрезано)':'');
  if(clipped && mobile){
    await screenshot();
    await coach.locator('.cm').tap();
    await coach.locator('.cm').filter({hasText:re}).waitFor();
  }
}
async function gear(letter){
  if(mobile) await page.locator('#tgear [data-gear="'+letter+'"]').tap();
  else await page.keyboard.press('Enter');
  await page.locator((mobile?'#tgear':'#gearVal')+' .on[data-gear="'+letter+'"]').waitFor();
}
async function targetPoint(selector){
  return page.locator(selector).evaluate(el=>{
    const r=el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
    if(!el.contains(document.elementFromPoint(x,y))) throw Error('Кнопка перекрыта: '+el.innerText);
    return {x,y};
  });
}
async function hold(action,duration){
  if(!mobile) await page.keyboard.down(key[action]);
  else {
    const {x,y}=await targetPoint('#touchui [data-hold="'+action+'"]');
    if(cdp) await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
    else {
      await page.mouse.move(x,y);
      await page.mouse.down();
    }
  }
  try{
    if(typeof duration==='number') await wait(duration);
    else await duration();
  }finally{
    if(!mobile) await page.keyboard.up(key[action]);
    else if(cdp) await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    else await page.mouse.up();
  }
}
async function restore(){
  if(mobile) await page.locator('#pauseBtn').tap();
  else await page.keyboard.press('Escape');
  await button('restore').waitFor();
  await screenshot();
  await click(button('restore'));
}
async function lesson(){
  await prompt(level===2?/нажми (?:Enter|R).*назад/i:/нажми (?:Enter|D)/i,5000);
  await screenshot();
  await gear(level===2?'R':'D');
  if(level===3 || level===4){
    if(level===4 || !one){
      await prompt(mobile?/Я торможу. Жди команды R/i:/Я торможу. Жди команды$/i);
    }
    await prompt(/нажми (?:Enter|R).*назад/i);
    await screenshot();
    await wait(reaction);
    await gear('R');
  }
  await prompt(/держи.*влево/i);
  await screenshot();
  if(recover && level===4){
    await hold('right',400);
    await restore();
    await prompt(/нажми (?:Enter|R).*назад/i,5000);
    await gear('R');
    await prompt(/держи.*влево/i,5000);
  }
  await wait(reaction);
  await hold('left',()=>prompt(/отпусти стрелку|поворачивает/i,5000));
  await prompt(/держи (?:X|0)/i);
  if(recover && level===4){
    await hold('center',200);
    await restore();
    await prompt(/держи (?:X|0)/i,5000);
  }
  await wait(reaction);
  await hold('center',()=>prompt(/приготовься|сдавай|нажми (?:D|Enter)|тормози пробелом|нажми тормоз/i,5000));
  if(level===2){
    await wait(reaction);
    await gear('D');
  }
  await prompt(/тормози пробелом|нажми тормоз/i);
  await wait(reaction);
  await hold('back',350);
}
async function parallel(){
  const step=async re=>{
    await prompt(re);
    await screenshot();
    await wait(reaction);
  };
  await step(/нажми (?:Enter|D).*вперёд/i);
  await gear('D');
  await prompt(/я торможу/i);
  await step(/нажми (?:Enter|R).*назад/i);
  await gear('R');
  await step(/держи.*вправо/i);
  await hold('right',()=>prompt(/отпусти стрелку|остановлю на/i,5000));
  await step(/держи (?:X|0)/i);
  if(recover){
    await hold('center',200);
    await restore();
    await step(/держи (?:X|0)/i);
  }
  await hold('center',()=>prompt(/сдаём прямо/i,5000));
  await step(/держи.*влево/i);
  if(recover){
    await hold('left',500);
    await restore();
    await step(/держи.*влево/i);
  }
  await hold('left',()=>prompt(/отпусти стрелку|поворачивает/i,5000));
  await step(/держи (?:X|0)/i);
  await hold('center',()=>prompt(/нажми (?:Enter|D).*вперёд/i,5000));
  await wait(reaction);
  await gear('D');
  await step(/тормози пробелом|нажми тормоз/i);
  await hold('back',350);
}
async function journey(){
  if(one){
    await click(button('menu:levels'));
    await click(page.locator('.pathcard').nth(one-1));
    await click(page.locator('#pauseBtn'));
    await click(button('guide'));
  }else{
    assert.match(await button('play').innerText(),/1 · Заезд в карман под 45°/);
    await click(button('play'));
  }
  for(const n of one?[one]:[1,2,3,4,5]){
    level=n;
    if(n===5) await parallel();
    else await lesson();
    await finish.waitFor();
    assert.equal(await page.locator('.paywall,[data-prompt]').isVisible(),false);
    await screenshot();
    if(n===2) assert.match(await coach.innerText(),/Выехал!/i);
    if(mobile) await finish.tap();
    else await page.keyboard.press('y');
    await button('next').waitFor();
    const heading=await page.locator('#overlay h1').innerText();
    assert.match(heading,n>=4 && recover?/Пройдено с помощью/i:new RegExp('^'+n+' ·'));
    const result=await page.locator('#overlay .reshead + p').innerText();
    assert.match(result,/без касаний$/i);
    if(!one && n===5) assert.match(await page.locator('#overlay').innerText(),/Все 5 заездов пройдены/i);
    if(premiumFile && !one){
      assert.equal(await page.locator('.paywall').count(),0);
      assert.equal(await button('premium-info').count(),n===5?1:0);
      if(n===5){
        await screenshot();
        assert.match(await button('next').innerText(),/бесплатно/i);
        await click(button('premium-info'));
        await button('pay-close').waitFor();
        await screenshot();
        if(mobile) await click(button('pay-close'));
        else await page.keyboard.press('Escape');
        await click(button('next'));
        await page.locator('#overlay').waitFor({state:'hidden'});
        assert.match(await page.locator('#lvlName').innerText(),/^6\s*·/);
        console.log('ok Возврат к № 6 без оплаты (@app-novice-premium-quiet)');
      }
    }
    assert.deepEqual(errors,[]);
    console.log('ok',n,result);
    if(!one && n!==5) await click(button('next'));
  }
  if(!one) console.log('ok Пять парковок по экрану (@app-novice-fade)');
}
try{
  console.log(engine,browser.version(),width,height,input);
  const url=process.env.GAME_FILE?pathToFileURL(process.env.GAME_FILE):new URL('../index.html',import.meta.url);
  await page.goto(premiumFile?localURL:url.href,{timeout:25000});
  await journey();
}catch(e){
  await screenshot().catch(err=>console.error(err.message));
  console.error('ПРОВАЛ',level,await coach.innerText({timeout:500}).catch(()=>''),errors);
  throw e;
}finally{ await browser.close(); }
