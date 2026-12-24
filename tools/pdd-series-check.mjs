import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {listen} from './pdd-studio.mjs';

const pw=createRequire(path.resolve(process.env.PW_DIR || '/tmp/pw','package.json'))('playwright-core');
const server=await listen(0);
const url='http://127.0.0.1:'+server.address().port;
const browser=await pw[process.env.ENGINE||'chromium'].launch();
const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
page.setDefaultTimeout(4000);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const button=name=>page.locator('[data-act="'+name+'"]');
const tap=name=>button(name).tap();
const body=()=>page.locator('#overlay').innerText();
async function check(name,run){await run(); console.log('✓',name);}
const roll=async yieldRight=>{
  assert.equal(await page.locator('#pddChoices button').count(),0);
  return page.evaluate(yieldRight=>{
    let braked=false;
    for(let i=0;i<1200&&!paused;i++){
      input.back=yieldRight&&pdd.engine.pedal()==='back';
      braked||=input.back;
      input.fwd=!input.back;
      simTick(1/60);
    }
    return {result:pdd.result,braked};
  },yieldRight);
};
try{
  await check('Игра без конструктора (@app-pdd-series-local)',async()=>{
    await page.goto(url);
    assert(await button('menu:pdd').isVisible());
    assert.equal(await page.locator('#prompt,textarea#prompt').count(),0);
    for(const route of ['/app.mjs','/game','/drive.js','/catalog.mjs'])assert.equal((await page.request.get(url+route)).status(),404);
  });
  await check('Индикаторы при возврате из карточки (@app-pdd-return-indicators)',async()=>{
    const restored=await page.evaluate(()=>{
      doAct('play');
      hideOv();
      const li=game.li;
      setHand(true);
      setBlink('L');
      setParked(true);
      doAct('pause');
      menuGo('main');
      doAct('menu:pdd');
      if(!ovCard.querySelector('.series canvas'))throw Error('Нет карточки');
      doAct('back');
      doAct('play');
      return {
        resumed:game.li===li&&car.hand&&car.blink==='L'&&game.parked,
        hand:$('handbrake').style.display==='block'&&$('thand').classList.contains('act'),
        blink:$('blinkers').style.display==='flex'&&$('blkL').classList.contains('on')&&!$('blkR').classList.contains('on'),
        parked:document.body.classList.contains('parked')
      };
    });
    assert.deepEqual(restored,{resumed:true,hand:true,blink:true,parked:true});
  });
  await check('Ответ виден по цвету, знаку и подписи (@app-pdd-feedback)',async()=>{
    await page.evaluate(()=>localStorage.setItem(pddKey(),JSON.stringify({version:1,first:{},last:{},cursor:'end',passed:['gate','rail']})));
    await page.reload();await tap('menu:pdd');
    assert.match(await body(),/Билет № 11/);
    assert(await page.evaluate(()=>pddProgress().passed.includes('gate')));
    const right=page.locator('.pdd-right'),wrong=page.locator('.pdd-wrong');
    assert.equal(await right.count()+await wrong.count(),0);
    await tap('pdd:select:1');
    assert.match(await wrong.innerText(),/✕.*Только грузовик/s);
    assert.match(await right.innerText(),/✓.*Проеду первым/s);
    const color=node=>node.evaluate(el=>getComputedStyle(el).backgroundColor);
    assert.notEqual(await color(right),await color(wrong));
    for(const [width,height] of [[568,320],[667,375],[844,390],[1280,655],[1280,800]]){
      await page.setViewportSize({width,height});
      for(const row of [wrong,right,page.locator('.explain p'),button('pdd:wheel'),button('pdd:skip')]){
        const box=await row.boundingBox();
        assert(box&&box.y>=0&&box.y+box.height<=height&&box.x>=0&&box.x+box.width<=width,'Разбор за краем '+width+'×'+height+' '+row);
      }
    }
    await page.evaluate(()=>localStorage.removeItem(pddKey()));
    await page.reload();await tap('menu:pdd');await tap('pdd:select:0');
    assert.equal(await wrong.count(),0);
    assert.match(await right.innerText(),/✓.*Проеду первым/s);
    await page.evaluate(()=>localStorage.removeItem(pddKey()));
    await page.setViewportSize({width:844,height:390});await page.reload();
  });
  await check('Переход без зачёта (@app-pdd-skip)',async()=>{
    await tap('menu:pdd');
    assert.deepEqual(await page.evaluate(()=>PDD_TRIAL.map(q=>q.id)),['b11q15','b12q15']);
    assert(await button('pdd:skip').isVisible(),'На вопросе нет пропуска');
    await tap('pdd:skip');
    assert.match(await body(),/Билет № 12/);
    await tap('pdd:topics');
    assert.match(await button('pdd:jump:b11q15').innerText(),/Пропущен/);
    await tap('pdd:close');
    await page.reload();await tap('menu:pdd');
    assert.match(await body(),/Билет № 12/);
    await tap('pdd:select:0');
    assert.equal(await page.locator('.pdd-right,.pdd-wrong').count(),0);
    for(const [width,height] of [[568,320],[740,360],[844,390]]){
      await page.setViewportSize({width,height});
      for(const act of ['pdd:reveal','pdd:skip','pdd:wheel']){
        const visible=await button(act).evaluate(el=>{
          const {x,y,width:w,height:h}=el.getBoundingClientRect();
          return x>=0&&y>=0&&x+w<=innerWidth+1&&y+h<=innerHeight+1&&w>0&&h>0&&
            el.contains(document.elementFromPoint(x+w/2,y+h/2));
        });
        assert(visible,act+' недоступна на '+width+'×'+height);
      }
    }
    await tap('pdd:reveal');
    assert.match(await page.locator('.pdd-right').innerText(),/Только легковой/);
    assert.match(await page.locator('.pdd-wrong').innerText(),/Обоим/);
    assert.match(await button('pdd:skip').innerText(),/К итогам/);
    await tap('pdd:skip');
    assert.doesNotMatch(await body(),/Оба заезда пройдены/);
    assert(await page.evaluate(()=>!pddProgress().passed?.length && !pddPack && !pdd));
    await tap('pdd:resume');
    assert.match(await body(),/Билет № 11/);
    await tap('pdd:select:0');await tap('pdd:skip');
    assert.match(await body(),/Билет № 12/);
    assert(await page.evaluate(()=>!pddProgress().passed?.length));
    await tap('back');
  });
  await check('Список слева и на телефоне (@app-pdd-topics)',async()=>{
    await tap('menu:pdd');
    const laptop=await browser.newPage({viewport:{width:1280,height:655}});
    try{
      await laptop.goto(url);
      await laptop.locator('[data-act="menu:pdd"]').click();
      const skip=laptop.locator('[data-act="pdd:skip"]');
      for(let i=0;i<2;i++){
        const box=await skip.boundingBox();
        assert(box.y+box.height<=655,'Пропуск за краем окна ноутбука');
        await skip.click();
      }
    }finally{await laptop.close();}
    for(const [width,height] of [[568,320],[844,390],[1280,655],[1280,800]]){
      await page.setViewportSize({width,height});
      const wide=width>=1000;
      const skip=await button('pdd:skip').boundingBox();
      assert(skip.y>=0&&skip.y+skip.height<=height,'Пропуск за краем '+width+'×'+height);
      const nav=page.locator('.pdd-nav');
      assert.equal(await nav.isVisible(),wide);
      if(!wide)await tap('pdd:topics');
      assert(await nav.isVisible());
      if(!wide){
        await page.keyboard.press('Escape');
        assert(!await nav.isVisible());
        await tap('pdd:topics');
      }
      assert.match(await button('pdd:jump:b11q15').innerText(),/Отвечен/);
      assert.equal(await nav.locator('details:not(.training) [data-act^="pdd:jump:"]').count(),100);
      assert.equal(await nav.locator('.training [data-act^="pdd:jump:"]').count(),7);
      assert.equal(await nav.locator('[data-act^="pdd:jump:"][data-locked]').count(),105);
      assert.equal(await nav.locator('[aria-current="true"]').getAttribute('data-act'),'pdd:jump:b12q15');
      if(wide)assert((await nav.boundingBox()).x<(await page.locator('.series canvas').boundingBox()).x);
      await tap('pdd:jump:b11q15');
      assert(await page.evaluate(()=>pddCurrent().id==='b11q15'));
      if(!wide)await tap('pdd:topics');
      await tap('pdd:jump:b12q15');
      assert.equal(await nav.isVisible(),wide);
    }
    await tap('pdd:jump:b11q15');
    await page.setViewportSize({width:844,height:390});
    await tap('back');
  });
  await check('Два заезда с ошибкой и продолжением (@app-pdd-series)',async()=>{
    await page.evaluate(()=>localStorage.removeItem(pddKey()));
    await page.reload();await tap('menu:pdd');
    assert.match(await body(),/Билет № 11/);
    assert(!/Купить|₽/.test(await body()));
    assert.equal(await page.locator('.ticket canvas').count(),1);
    await tap('back');
    assert(await button('menu:pdd').isVisible());
    await tap('menu:pdd');
    await tap('pdd:select:1');
    assert.match(await body(),/Проеду первым/);
    await tap('pdd:wheel');
    assert(await page.evaluate(()=>!paused && opt.camMode===CAM_FP && !pdd.preview && car.vel===0));
    assert.equal(await page.evaluate(()=>pddMetres(9.98458)),'9,9 м');
    assert.deepEqual(await roll(false),{result:'safe',braked:false});
    assert.match(await body(),/ответ/i);
    await tap('pdd:details');
    assert.match(await body(),/Проеду первым/);
    await tap('pdd:details');
    assert(await page.evaluate(()=>JSON.parse(localStorage.getItem(pddKey())).passed.includes('b11q15')));
    await tap('pdd:advance');
    await page.reload();await tap('menu:pdd');
    assert.match(await body(),/Билет № 12/);
    await tap('pdd:select:0');
    assert.equal(await page.locator('.pdd-right,.pdd-wrong').count(),0);
    assert.doesNotMatch(await body(),/Только легковой/);
    await tap('pdd:wheel');
    assert(await page.evaluate(()=>pdd.solo && !document.querySelector('.drive-cue')));
    assert.deepEqual(await roll(false),{result:'route',braked:false});
    await tap('pdd:details');
    assert.match(await body(),/Только легковой/);
    assert.equal(await button('pdd:advance').count(),0);
    await tap('pdd:retry');
    assert.deepEqual(await roll(true),{result:'safe',braked:true});
    await tap('pdd:advance');
    assert(!await button('pdd:select:0').count());
    assert.match(await body(),/149 ₽ навсегда/);
    assert(await page.evaluate(()=>!payScreen && !pddPack && !acct));
    await tap('pdd:topics');
    if(!await button('pdd:jump:b12q15').isVisible())await page.locator('.pdd-nav details:has([data-act="pdd:jump:b12q15"]) summary').tap();
    assert.match(await button('pdd:jump:b12q15').innerText(),/Повторить/);
    await tap('pdd:jump:b12q15');
    await tap('pdd:skip');
    assert(await page.evaluate(()=>pddProgress().passed.length===2&&!pddProgress().skipped.length));
    await tap('pdd:repeat');
    assert.match(await body(),/Билет № 11/);
    assert.deepEqual(errors,[]);
  });
  await check('Торможение у жёлтой разметки после покупки (@app-pdd-curb-delay)',async()=>{
    const paid=await listen(0,false,true);
    try{
      for(const delay of [0,15,27]){
        await page.goto('http://127.0.0.1:'+paid.address().port);
        const result=await page.evaluate(delay=>{
          localStorage.removeItem(pddKey());
          pddBook=null;
          doAct('menu:pdd');
          doAct('pdd:jump:curb');
          doAct('pdd:select:'+pddCurrent().answer);
          doAct('pdd:wheel');
          let brakeAt=Infinity;
          for(let i=0;i<800&&!paused;i++){
            if(pdd.cue?.includes('тормози'))brakeAt=Math.min(brakeAt,i+delay);
            input.back=i>=brakeAt;
            input.fwd=!input.back;
            simTick(1/60);
            if(input.back&&!car.vel)break;
          }
          return pdd.result;
        },delay);
        assert.equal(result,'zone','Торможение через '+delay+' кадров после подсказки');
      }
      assert.deepEqual(errors,[]);
    }finally{paid.close();}
  });
}finally{
  await browser.close(); server.close();
}
