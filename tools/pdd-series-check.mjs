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
  await check('Повтор выбора после сброса (@app-pdd-choice-recovery)',async()=>{
    await page.setViewportSize({width:740,height:250});
    for(const refresh of [true,false]){
      await page.goto(url);
      await page.evaluate(()=>{localStorage.removeItem(pddKey());pddBook=null;});
      await tap('menu:pdd');
      await tap('pdd:select:0');
      await page.evaluate(refresh=>{
        clearPremiumLevels();
        if(refresh)acctRerender();
      },refresh);
      if(!refresh)await tap('pdd:wheel');
      assert.equal(await page.evaluate(()=>menu.tab),'series');
      const notice=page.locator('.series [role="status"]');
      assert(await notice.isVisible(),'На низком экране скрыта просьба повторить выбор');
      assert.match(await notice.innerText(),/выбери ответ заново/i);
      await tap('pdd:select:1');
      assert(await page.evaluate(()=>!pdd&&!payScreen&&pddSelected?.n===1));
      await tap('pdd:wheel');
      assert(await page.evaluate(()=>pdd?.lesson?.id==='b11q15'&&!paused));
    }
    await page.evaluate(()=>localStorage.removeItem(pddKey()));
    await page.setViewportSize({width:844,height:390});
  });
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
  await check('Прогноз без кассы и оценки (@dist-pdd-preview)',async()=>{
    await page.evaluate(()=>{
      localStorage.removeItem(pddKey());
      pddBook=null;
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
    const guesses=page.locator('#pddEnd [data-act^="pdd:guess:"]');
    assert.equal(await guesses.count(),3,'Нет прогноза для 38/13');
    for(const choice of ['first','dps','both']){
      const act='pdd:guess:'+choice;
      await tap(act);
      assert.equal(await guesses.evaluateAll(rows=>rows.filter(el=>el.ariaPressed==='true').length),1);
      assert.equal(await button(act).getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.pdd-right,.pdd-wrong,[data-act="pdd:more"],.paywall').count(),0);
      assert.doesNotMatch(await body(),/₽|Купить/);
      assert(await page.evaluate(()=>!payScreen&&!pddPack&&!pdd&&pddProgress().answers.b38q13==null));
    }
    await page.reload();await tap('menu:pdd');
    assert.equal(await button('pdd:guess:both').getAttribute('aria-pressed'),'true');
    await tap('pdd:repeat');
    assert(await page.evaluate(()=>pddCurrent().id==='b11q15'&&!pddProgress().guess));
    assert.deepEqual(errors,[]);
  });
  await check('За руль после поворота телефона (@app-pdd-wheel-rotate)',async()=>{
    const portrait={width:390,height:844},landscape={width:844,height:390};
    const turnToLandscape=async()=>{
      const rotate=page.locator('#rotate');
      await rotate.waitFor({state:'visible'});
      await page.setViewportSize(landscape);
      await rotate.waitFor({state:'hidden'});
    };
    const completed={version:1,first:{},last:{},cursor:'end',passed:['b11q15','b12q15'],answers:{b11q15:1,b12q15:1}};
    await page.setViewportSize(portrait);
    for(const repeat of [false,true])for(const id of ['b11q15','b12q15']){
      for(const correct of [true,false])for(const turn of [false,true]){
        const label=JSON.stringify({id,repeat,correct,turn});
        await page.evaluate(book=>{
          if(book)localStorage.setItem(pddKey(),JSON.stringify(book));
          else localStorage.removeItem(pddKey());
        },repeat?completed:null);
        await page.reload();
        if(page.viewportSize().width===portrait.width)await turnToLandscape();
        await tap('menu:pdd');
        if(repeat)await tap('pdd:repeat');
        if(id==='b12q15')await tap('pdd:skip');
        const answer=await page.evaluate(correct=>{
          const q=pddCurrent();
          window.drives=[];
          track=name=>{if(name==='pdd_drive_open'||name==='pdd_drive_start')drives.push(name);};
          return correct?q.answer:(q.answer+1)%q.answers.length;
        },correct);
        await tap('pdd:select:'+answer);
        if(turn){
          await page.setViewportSize(portrait);
          await turnToLandscape();
        }
        const point=await button('pdd:wheel').evaluate(el=>{
          const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
          const choice=el.closest('.explain').querySelector('[role="status"]').innerText;
          return {x,y,inside:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
            hit:el.contains(document.elementFromPoint(x,y)),tab:menu.tab,id:pddSelected?.q.id,n:pddSelected?.n,
            shown:choice.includes(pddSelected?.q.answers[pddSelected.n])};
        });
        assert(point.inside&&point.hit&&point.shown&&point.tab==='solution'&&point.id===id&&point.n===answer,label+' '+JSON.stringify(point));
        await page.touchscreen.tap(point.x,point.y);
        await page.locator('body.pdd-driving').waitFor();
        assert(await page.evaluate(id=>pdd.lesson.id===id&&opt.camMode===CAM_FP&&!paused&&!payScreen&&!input.fwd&&!pdd.started,id),label);
        const gas=await page.locator('[data-hold="fwd"]').boundingBox();
        await page.mouse.move(gas.x+gas.width/2,gas.y+gas.height/2);
        await page.mouse.down();
        await page.waitForFunction(()=>input.fwd&&pdd.started&&car.vel>0);
        await page.mouse.up();
        assert(await page.evaluate(id=>!input.fwd&&!paused&&!payScreen&&pdd.lesson.id===id,id),label);
        assert.deepEqual(await page.evaluate(()=>drives),['pdd_drive_open','pdd_drive_start'],label);
      }
    }
    assert.deepEqual(errors,[]);
  });
  await check('Два заезда с ошибкой и продолжением (@app-pdd-series)',async()=>{
    const site='https://trial.invalid/';
    const html=(await (await page.request.get(url)).text())
      .replace('</head>','<script>window.AUTH_PROVIDERS=["vk"];window.PREMIUM_WEB=true</script></head>');
    await page.route(site+'**',r=>r.fulfill(r.request().url()===site?
      {status:200,contentType:'text/html',body:html}:{status:404}));
    await page.goto(site);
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
  await check('Прогноз привязан к действию, порядок ответов не важен (@acct-pdd-forecast-resume)',async()=>{
    const paid=await listen(0,false,true);
    try{
      await page.goto('http://127.0.0.1:'+paid.address().port);
      await page.evaluate(()=>{pddProgress().guess='first';pddGo('b38q13');});
      for(const [width,height] of [[568,320],[667,375],[740,360],[844,390],[932,430],[1280,720],[1366,768]]){
        await page.setViewportSize({width,height});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const blocked=await page.locator('.choices button,.pdd-tools button').evaluateAll(buttons=>buttons.filter(b=>{
          const r=b.getBoundingClientRect();
          return r.height<40||r.x<0||r.top<0||r.right>innerWidth+1||r.bottom>innerHeight+1||
            !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }).map(b=>b.dataset.act));
        assert.deepEqual(blocked,[],'Недоступный выбор 38/13 на '+width+'×'+height);
      }
      await button('pdd:guess:dps').press('Enter');
      assert.equal(await button('pdd:guess:dps').getAttribute('aria-pressed'),'true');
      assert(await page.evaluate(()=>!pdd&&pddProgress().answers?.b38q13==null));
      await page.setViewportSize({width:844,height:390});
      const state=await page.evaluate(()=>{
        const q=pddPack.items.find(q=>q.id==='b38q13');
        const valid=guesses=>pddValid({...pddPack,items:pddPack.items.map(item=>item===q?{...q,guesses}:item)});
        const validate=[undefined,[],['first','first','both'],['first','dps','other'],q.guesses].map(valid);
        const order=[2,0,1];
        q.answers=order.map(i=>q.answers[i]);
        q.guesses=order.map(i=>q.guesses[i]);
        q.answer=order.indexOf(q.answer);
        pddProgress().guess='first';
        pddGo(q.id);
        const selected=ovCard.querySelector('.choices [aria-pressed=true]')?.textContent;
        doAct('pdd:confirm');
        return {validate,selected,answer:q.answers[pddSelected?.n],score:pddProgress().answers?.[q.id]};
      });
      assert.deepEqual(state,{validate:[false,false,false,false,true],selected:'Проеду первым',answer:'Проеду первым',score:0});
    }finally{paid.close();}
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
