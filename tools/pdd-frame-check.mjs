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
const sizes=[[568,320],[667,375],[740,360],[844,390],[932,430],[1280,720],[1366,768]];
const shortScreens=[[740,250],[812,260]];
async function readable(page,selector,action,screens=sizes){
  const screen=page.locator(selector);
  for(const [width,height] of screens){
    await page.setViewportSize({width,height});
    const label=selector+' '+(action||'вход')+' '+width+'×'+height;
    const state=await screen.evaluate(el=>{
      const payment=el.matches('.ticket-pay');
      const controls=el.querySelectorAll(payment?'.oauth,.closepay,[data-act="pay-free"]':'button:not(.mhead button,.pdd-topics)');
      const primary=[],blocked=[],colors=new Set(),weights=new Set();
      for(const b of controls){
        const r=b.getBoundingClientRect();
        if(!b.matches('.ghost,.linkbtn'))primary.push(b.dataset.act);
        const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        if(b.disabled||r.height<40||r.top<0||r.left<0||r.right>innerWidth+1||r.bottom>innerHeight+1||
          !b.contains(hit)||b.scrollWidth>b.clientWidth+1)blocked.push([b.dataset.act,r.width,r.height,r.y,hit?.tagName]);
      }
      const text=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      const clipped=[];
      let chars=0;
      while(text.nextNode()){
        const node=text.currentNode,parent=node.parentElement,value=node.textContent.trim();
        if(!value||parent.closest('.mhead,button,a,svg,.pkick,.legal,[hidden]')||!parent.getClientRects().length)continue;
        const style=getComputedStyle(parent);
        colors.add(style.color);
        weights.add(style.fontWeight);
        chars+=value.length;
        const range=document.createRange();
        range.selectNodeContents(node);
        const r=range.getBoundingClientRect();
        if(r.top<0||r.left<0||r.right>innerWidth+1||r.bottom>innerHeight+1||parseFloat(style.fontSize)<(payment?13:14))clipped.push(value);
      }
      const box=el.getBoundingClientRect();
      if(el.matches('#pddFrame')&&(box.y<innerHeight*.54||box.bottom>innerHeight+1))blocked.push('Панель закрывает дорогу');
      return {primary,blocked,chars,colors:colors.size,weights:weights.size,clipped};
    });
    const evidence=label+' · '+JSON.stringify(state);
    assert.deepEqual(state.blocked,[],evidence);
    assert.deepEqual(state.clipped,[],evidence);
    assert.ok(state.chars>0&&state.colors<=2&&state.weights<=2,evidence);
    if(action){
      assert.deepEqual(state.primary,['pdd:'+action],evidence);
      assert.ok(state.chars<=120,evidence);
    }else{
      assert.ok(state.chars<=180,evidence);
      assert.deepEqual(state.primary.sort(),['auth:vk','auth:yandex'],evidence);
      assert.equal(await screen.locator('.closepay,[data-act="pay-free"]').count(),2,evidence);
    }
  }
  const [width,height]=screens[0];
  await page.setViewportSize({width,height});
}

async function intersection(){
  const failures=[];
  const paid=await listen(0,false,true);
  try{
    await page.goto('http://127.0.0.1:'+paid.address().port);
    await page.evaluate(()=>doAct('menu:pdd'));
    for(const [width,height] of [sizes[0],sizes[3]]){
      await page.setViewportSize({width,height});
      for(const id of ['b11q15','b12q15','b3q15','b34q13']){
        const results=await page.evaluate(id=>{
          const draw=drawDecals,emit=emitObstacle;
          let omit='';
          drawDecals=limit=>{
            const dec=level.dec;
            try{
              if(omit==='rails')level.dec=dec.filter(d=>d.fill!==RAIL_COL);
              draw(limit);
            }finally{level.dec=dec;}
          };
          emitObstacle=(o,...args)=>{
            if(omit==='plate'&&o.plate&&o.yaw===PI)return emit({...o,plate:null},...args);
            if(omit==='sign'&&o.pic==='main'&&o.yaw===PI||omit==='controller'&&o.model==='controller'||omit==='tram'&&o.kind==='tram'||
               omit==='left'&&o.kind==='tram'&&o.u<0||omit==='right'&&o.kind==='tram'&&o.u>0)return;
            emit(o,...args);
          };
          function frame(card){
            if(card)pddGo(id);
            else render(0);
            const c=card?ovCard.querySelector('.series canvas'):canvas;
            const r=c.getBoundingClientRect(),v=document.createElement('canvas'),g=v.getContext('2d');
            v.width=Math.round(r.width);v.height=Math.round(r.height);
            const scale=Math.max(v.width/c.width,v.height/c.height);
            g.drawImage(c,(v.width-c.width*scale)/2,(v.height-c.height*scale)/2,c.width*scale,c.height*scale);
            return {data:g.getImageData(0,0,v.width,v.height).data,w:v.width,h:v.height};
          }
          function inspect(mode){
            omit='';
            const card=mode==='card',base=frame(card);
            const diff=key=>{
              omit=key;
              const {w,h,data}=frame(card),xs=new Set(),ys=new Set();
              for(let i=0;i<data.length;i+=4){
                if(Math.abs(data[i]-base.data[i])+Math.abs(data[i+1]-base.data[i+1])+Math.abs(data[i+2]-base.data[i+2])<65)continue;
                const x=i/4%w,y=Math.floor(i/4/w);
                if(y>h*0.8)continue;
                xs.add(x);ys.add(y);
              }
              return [xs.size,ys.size,...[0.29,0.5,0.71].map(mid=>[...xs].filter(x=>Math.abs(x/w-mid)<0.07).length)];
            };
            const keys=id==='b3q15'?['left','right']:id==='b34q13'?['controller','tram']:['rails','sign',...(id==='b12q15'?['plate']:[])];
            const result=Object.fromEntries(keys.map(key=>[key,diff(key)]));
            omit='';
            return {mode,...result};
          }
          try{
            const results=[inspect('card')];
            if(id==='b3q15'||id==='b34q13')return results;
            doAct('pdd:select:'+pddCurrent().answer);
            doAct('pdd:wheel');
            pdd.zoom?.finish();
            qApply(0);
            results.push(inspect('cabin'));
            qApply(6);
            results.push(inspect('low'));
            input.fwd=true;
            for(let i=0;i<150;i++)simTick(1/60);
            results.push(inspect('approach'));
            qApply(0);
            return results;
          }finally{drawDecals=draw;emitObstacle=emit;}
        },id);
        for(const row of results){
          console.log('INFO',id,width,row.mode,JSON.stringify(row));
          const {rails,sign,plate,left,right,controller,tram}=row;
          if(rails&&(rails[0]<width*0.13||rails.slice(2).some(n=>n<3))||sign&&sign[0]<7||
             plate&&(plate[0]<9||plate[1]<8)||left&&(left[0]<14||right[0]<14)||
             controller&&(controller[0]<4||controller[1]<22||tram[0]<25||tram[1]<25)){
            const path='build/pdd-frame-'+id+'-'+width+'.png';
            await page.screenshot({path});
            failures.push('ERROR '+id+' · нужны видимые пути и ориентиры · '+JSON.stringify(row)+' · '+path);
          }
        }
      }
    }
    assert.deepEqual(failures,[]);
    console.log('✓ Ориентиры до ответа и за рулём (@app-pdd-frame-intersection)');
  }finally{paid.close();}
}

try{
  await intersection();
  await page.setViewportSize({width:844,height:390});
  await page.goto(url);
  await tap('menu:pdd');
  await tap('pdd:skip');
  await tap('pdd:select:0');
  await tap('pdd:wheel');
  for(const ok of [false,true]){
    await page.evaluate(ok=>{
      if($('pddChoices').children.length)throw Error('Повторный вопрос за рулём');
      for(let i=0;i<1800&&!paused;i++){
        input.fwd=!ok||i>=720;
        simTick(1/60);
      }
    },ok);
    const frame=page.locator('#pddFrame');
    assert.equal(await frame.count(),1,'Нет стоп-кадра');
    assert.equal(await frame.locator('article:visible').count(),0);
    await readable(page,'#pddFrame',ok?'advance':'retry');
    assert.equal(await frame.locator('[data-act="pdd:advance"]').count(),+ok);
    if(!ok)assert.match(await frame.innerText(),/справа|легков/i);
    assert.ok((await frame.innerText()).length<125);
    await tap('pdd:details');
    assert.match(await body(),/Только легковой/);
    await tap('pdd:details');
    assert.doesNotMatch(await body(),/Только легковой/);
    if(!ok)await tap('pdd:retry');
  }
  await tap('pdd:advance');
  assert.deepEqual(errors,[]);
  console.log('✓ Стоп-кадр и короткий разбор на телефоне (@app-pdd-still-frame)');
  const fallback=await page.evaluate(()=>{
    pddGo('b12q15');
    doAct('pdd:select:'+pddCurrent().answer);
    doAct('pdd:wheel');
    let fails=0;
    const warn=console.warn;
    console.warn=(...args)=>{if(args[0]==='[pdd] недоступен стоп-кадр')fails++;else warn(...args);};
    try{
      pdd.engine.capture=()=>{throw Error('Проверка отказа');};
      render(0);
      render(0);
      for(let i=0;i<1800&&!paused;i++){
        input.fwd=i>720;
        simTick(1/60);
      }
      const text=$('pddFrame').innerText;
      const shot=!!pdd.stillFrame;
      doAct('pdd:advance');
      return {text,shot,fails,continued:!pdd};
    }finally{console.warn=warn;}
  });
  assert.match(fallback.text,/машину справа/);
  assert.equal(fallback.fails,1);
  assert.ok(!fallback.shot&&fallback.continued);
  console.log('✓ При сбое кадра виден разбор, одно предупреждение (@app-pdd-frame-fallback)');
  const guest=await browser.newPage({viewport:{width:568,height:320},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  const root='https://preview.invalid/';
  const html=await (await page.request.get(url)).text();
  await guest.route('**/*',r=>r.fulfill(r.request().url()===root?
    {contentType:'text/html',body:html.replace('</head>','<script>window.AUTH_PROVIDERS=["vk","yandex"];window.PREMIUM_WEB=true</script></head>')}:{status:404}));
  guest.on('pageerror',e=>errors.push(e.message));
  for(const [mode,act] of [['skip','resume'],['wrong','mistakes'],['ok','more']]){
    if(mode==='ok')await guest.setViewportSize({width:740,height:250});
    await guest.goto(root);
    await guest.evaluate(mode=>{
      localStorage.removeItem(pddKey());
      pddBook=null;
      doAct('menu:pdd');
      for(const q of PDD_TRIAL){
        if(mode==='skip'){doAct('pdd:skip');continue;}
        doAct('pdd:select:'+(mode==='wrong'?(q.answer+1)%q.answers.length:q.answer));
        doAct('pdd:wheel');
        for(let i=0;i<1800&&!paused;i++){
          input.fwd=i>720;
          simTick(1/60);
        }
        doAct('pdd:advance');
      }
    },mode);
    const primary=guest.locator('.pdd-page button[data-focus]');
    assert.equal(await primary.count(),1,mode);
    assert.equal(await primary.getAttribute('data-act'),'pdd:'+act);
    if(mode==='ok')await readable(guest,'#pddEnd',act,shortScreens);
    await readable(guest,'#pddEnd',act);
    const summary=await guest.locator('.pdd-page').innerText();
    if(mode==='skip')assert.doesNotMatch(summary,/справился|пройдены/i);
    assert.equal(await guest.locator('.pdd-page canvas[data-preview]').count(),+(mode==='ok'));
    assert.equal(await guest.evaluate(()=>!!pddPack||!!pdd||!!payScreen),false);
    const compare=guest.locator('#pddEnd [data-act="pdd:compare"]');
    assert.equal(await compare.count(),+(mode==='ok'),'Доступность сравнения '+mode);
    if(mode==='ok'){
      const book=()=>guest.evaluate(()=>JSON.stringify(pddProgress()));
      const before=await book();
      for(const answer of ['sign','light']){
        await compare.tap();
        await readable(guest,'#pddCompare','return');
        const frames=await guest.locator('#pddCompare canvas').evaluateAll(nodes=>nodes.map(c=>{
          const {width,height}=c.getBoundingClientRect();
          if(width<190||height<90)throw Error('Не видна дорога');
          const {data}=c.getContext('2d').getImageData(.58*c.width,.60*c.height,.09*c.width,.18*c.height);
          let white=0,black=0;
          for(let i=0;i<data.length;i+=4){
            if(Math.min(data[i],data[i+1],data[i+2])>220)white++;
            if(Math.max(data[i],data[i+1],data[i+2])<40)black++;
          }
          return {white,black};
        }));
        assert.equal(frames.length,2);
        assert.ok(frames[1].white>frames[0].white+350&&frames[1].black>frames[0].black+80,'Табличка под знаком '+JSON.stringify(frames));
        await guest.locator('[data-act="pdd:'+answer+'"]').tap();
        assert.match(await guest.locator('#pddCompare').innerText(),/табличк/i);
        await readable(guest,'#pddCompare','return');
        await guest.locator('footer [data-act="pdd:return"]').tap();
        assert.equal(await book(),before);
      }
      console.log('✓ Сравнение не меняет результат (@app-pdd-frame-compare)');
    }
    if(mode==='ok'){
      const end=guest.locator('#pddEnd');
      assert.match(await end.locator('h2').innerText(),/Прогноз 38\/13/);
      assert.match(await primary.innerText(),/Открыть за 149 ₽ навсегда/);
      assert.match(await end.locator('[data-act="pdd:repeat"]').innerText(),/Повторить 2 билета бесплатно/);
      await end.locator('[data-act="pdd:guess:dps"]').tap();
      assert.equal(await end.locator('[aria-pressed=true]').innerText(),'Только ДПС');
      assert(await guest.evaluate(()=>!payScreen&&!pdd&&pddProgress().answers.b38q13==null));
    }
    await primary.tap();
    if(mode==='ok'){
      assert.match(await guest.locator('.paywall').innerText(),/149 ₽ навсегда/);
      assert.equal(await guest.evaluate(()=>payScreen.intent.qid),'b38q13');
      await readable(guest,'.ticket-pay');
      await guest.locator('[data-act="pay-close"]').tap();
      assert.equal(await primary.getAttribute('data-act'),'pdd:more');
      await readable(guest,'#pddEnd','more',shortScreens);
      await primary.tap();
      await guest.locator('[data-act="pay-free"]').tap();
      assert.equal(await guest.locator('#pddEnd [aria-pressed=true]').innerText(),'Только ДПС');
      await readable(guest,'#pddEnd','more',shortScreens);
      await guest.setViewportSize({width:812,height:260});
      await guest.locator('[data-act="pdd:repeat"]').tap();
      assert.equal(await guest.evaluate(()=>pddCurrent()?.id),'b11q15');
      await guest.locator('[data-act="pdd:select:0"]').tap();
      await guest.locator('[data-act="pdd:wheel"]').tap();
      assert.equal(await guest.evaluate(()=>!payScreen&&!paused&&pdd?.lesson?.id),'b11q15');
      console.log('✓ Бесплатный повтор без прокрутки (@app-pdd-free-repeat)');
    }else assert.equal(await guest.evaluate(()=>pddCurrent().id),'b11q15');
  }
  await guest.close();
  assert.deepEqual(errors,[]);
  console.log('✓ Продолжение после пропусков, ошибок и успеха (@app-pdd-next-step)');
  console.log('✓ Текст и кнопки на семи размерах экрана (@app-pdd-readable)');
  if(browser.browserType().name()==='chromium'){
    const cdp=await page.context().newCDPSession(page);
    await page.setViewportSize({width:740,height:360});
    await page.evaluate(()=>localStorage.removeItem(pddKey()));
    await page.reload();
    await tap('menu:pdd');
    for(const action of ['advance','retry']){
      await tap('pdd:select:'+await page.evaluate(()=>pddCurrent().answer));
      await tap('pdd:wheel');
      const {x,y,width,height}=await page.locator('[data-hold="fwd"]').boundingBox();
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
      await page.evaluate(()=>{
        if(!input.fwd)throw Error('Педаль не нажата');
        for(let i=0;i<1200&&!paused;i++){
          simTick(1/60);
          if(i%20===0&&!pdd.stillFrame)render(0);
        }
      });
      const next=button('pdd:'+action);
      await next.waitFor({state:'visible'});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      assert(await next.isVisible(),'Отпускание педали нажало '+action);
      if(action==='advance')assert.equal(await page.locator('#pddFrame canvas').count(),1);
      await next.tap();
      assert.equal(await page.locator('#pddFrame').isVisible(),false);
      assert.equal(await page.evaluate(()=>pddCurrent().id),'b12q15');
      assert.equal(await page.evaluate(()=>paused),action==='advance');
    }
    assert.deepEqual(errors,[]);
    console.log('✓ Для продолжения и повтора требуется новый тап (@app-pdd-release-pedal)');
  }
}finally{
  await browser.close();
  server.close();
}
