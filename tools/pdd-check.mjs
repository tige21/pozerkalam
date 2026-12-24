import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const pw=createRequire(path.resolve(process.env.PW_DIR || '/tmp/pw','package.json'))('playwright-core');
const browser=await pw.chromium.launch({executablePath:process.env.PW_CHROME || undefined});
const url=new URL('../index.html',import.meta.url).href;
const faults=[];
let count=0;
async function check(name,test){
  try{ await test(); console.log('ok',++count,name); }
  catch(e){ console.error('ПРОВАЛ',name); throw e; }
}
async function fresh(width=1280,height=720){
  const mobile=width<1000;
  const page=await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile});
  page.on('pageerror',e=>faults.push(e.message));
  page.setDefaultTimeout(4000);
  await page.goto(url);
  return page;
}
const p=await fresh();
const button=(act,page=p)=>page.locator('#overlay [data-act="'+act+'"]');
const click=async(act,page)=>{
  await button(act,page).click();
  if(act==='menu:pdd'){
    if(await button('pdd:topics',page).isVisible())await button('pdd:topics',page).click();
    await button('pdd:priority',page).click();
  }
};
async function answerAndDrive(page){
  await click('pdd:pick:yield',page);
  await page.locator('#pddDrive').click();
}
const drive=(frames,gas,brake=false,hz=60,page=p)=>page.evaluate(([n,f,b,fps])=>{
  input.fwd=f; input.back=b;
  for(let i=0;i<n&&!paused;i++) simTick(1/fps);
  input.fwd=input.back=false;
  return {v:bodyPos().v,speed:car.vel,paused};
},[frames,gas,brake,hz]);
try{
  const before=await button('play').innerText();
  await check('бесплатный вход (@app-pdd-start)',async()=>{
    assert.ok(await button('menu:pdd').isVisible(),'Нет входа «Ожившие билеты ПДД»');
    await click('menu:pdd');
    const card=p.locator('#overlay');
    assert.match(await card.innerText(),/Билет № 9.*Вопрос 14/i);
    assert.doesNotMatch(await card.innerText(),/практик|₽|Премиум|31|13[.]11/);
    assert.equal(await card.locator('[data-act^="pdd:pick:"]').count(),2);
    assert.ok(await card.locator('canvas').isVisible());
    assert.ok(await p.evaluate(()=>{pddAction('practice');return !payScreen && menu.scr==='pdd' && paused}));
    await click('pdd:pick:yield');
    assert.ok(await p.evaluate(()=>!!pdd?.preview && !paused),'Ответ не запустил показ');
    await p.locator('#pddDrive').click();
    assert.ok(await p.evaluate(()=>canvas.getAnimations().length===0 && !pdd.preview));
    assert.ok(await p.evaluate(()=>!acct && !paused && !game.waitDrive && !driveGuide && !demo && level.city && opt.camMode===CAM_FP));
    const a=await drive(0,false);
    assert.deepEqual(await drive(90,false),a);
  });
  await check('оживший ответ и ручной повтор (@app-pdd-preview)',async()=>{
    for(const answer of ['first','yield']) for(const fps of [30,60]){
      const page=await fresh();
      try{
        await click('menu:pdd',page);
        const state=await page.evaluate(([answer,hz])=>{
          const el=ovCard.querySelector('[data-act="pdd:pick:'+answer+'"]');
          el.click(); el.click();
          window.dispatchEvent(new KeyboardEvent('keydown',{code:'Enter',repeat:true}));
          const picked=pdd.preview;
          window.dispatchEvent(new Event('blur'));
          const wait=game.t;
          simTick(0.1);
          if(!paused || game.t!==wait) throw Error('пауза');
          doAct('resume');
          for(let i=0;i<15*hz && !paused;i++){
            input.back=answer==='first'; input.fwd=!input.back;
            simTick(1/hz);
          }
          return {picked,result:pdd.result,hits:game.hits,last:pddProgress().last,tab:menu.tab};
        },[answer,fps]);
        assert.deepEqual(state,{picked:answer,result:answer==='first'?'cut':'safe',hits:0,last:{ticket:answer},tab:'review'});
        await click('pdd:replay',page);
        await page.locator('#pddDrive').click();
        assert.ok(await page.evaluate(()=>!pdd.preview && !input.fwd && !input.back && !game.t && bodyPos().v===-21 && level.actors[0].u===13.8));
      }finally{ await page.close(); }
    }
  });
  await check('тормоз первым с клавиатуры и с телефона (@app-pdd-brake-first)',async()=>{
    for(const width of [568,1280]){
      const page=await fresh(width,width===568?320:720);
      try{
        await click('menu:pdd',page);
        await answerAndDrive(page);
        const cue=()=>page.locator('#pddCue').innerText();
        const active=()=>page.locator('.tdrive .drive-cue').getAttribute('data-hold');
        const touch=width===568, cdp=await page.context().newCDPSession(page);
        const key=async (action,on)=>{
          if(!touch) return page.keyboard[on?'down':'up'](action==='back'?'s':'w');
          const rect=await page.locator('[data-hold="'+action+'"]').boundingBox();
          await cdp.send('Input.dispatchTouchEvent',{type:on?'touchStart':'touchEnd',
            touchPoints:on?[{x:rect.x+rect.width/2,y:rect.y+rect.height/2}]:[]});
        };
        const snap=async label=>{
          if(process.env.PDD_SHOTS) await page.screenshot({path:path.join(process.env.PDD_SHOTS,label+'-'+width+'.png')});
        };
        await key('back',true);
        await page.evaluate(()=>simTick(.4));
        assert.ok(await page.evaluate(()=>game.t>0 && level.actors[0].u<13.8 && bodyPos().v===-21),'Тормоз не запустил грузовик');
        assert.match(await cue(),touch?/тормоз/i:/↓.*S/);
        if(touch) assert.equal(await active(),'back');
        await snap('brake');
        assert.ok(await page.evaluate(()=>{
          input.fwd=true;simTick(1); input.fwd=false;
          return !car.vel && bodyPos().v===-21;
        }));
        await page.evaluate(()=>simTick(7));
        assert.ok(await page.evaluate(()=>!car.vel && !paused && !pddProgress().last.a));
        if(touch) assert.equal(await active(),'fwd');
        await snap('clear');
        assert.match(await cue(),touch?/газ/i:/↑.*W/);
        await key('back',false);
        await key('fwd',true);
        await page.evaluate(()=>simTick(6));
        await key('fwd',false);
        assert.ok(await page.evaluate(()=>pdd.result==='safe' && !document.querySelector('.drive-cue')));
      }finally{await page.close();}
    }
  });
  await check('газ и тормоз (@app-pdd-pedals)',async()=>{
    await p.keyboard.down('w');
    await p.waitForFunction(()=>car.vel>0.5);
    await p.keyboard.up('w');
    await p.keyboard.down('s');
    await p.waitForFunction(()=>!car.vel);
    await p.keyboard.up('s');
    assert.ok(await p.evaluate(()=>bodyPos().v>level.start.v && !car.th));
  });
  await check('пауза и выход (@app-pdd-pause)',async()=>{
    await p.keyboard.down('w');
    await p.keyboard.press('Escape');
    await p.keyboard.up('w');
    assert.ok(await p.evaluate(()=>paused && !input.fwd));
    await click('pdd:retry');
    assert.ok(await p.evaluate(()=>!paused && !input.fwd && !car.vel && bodyPos().v===level.start.v));
    await p.evaluate(()=>window.dispatchEvent(new Event('blur')));
    await click('pdd:exit');
    await click('back');
    assert.equal(await button('play').innerText(),before);
  });
  const run=(stage,steps,hz=60)=>p.evaluate(([stage,steps,hz])=>{
    pddStart(stage);
    let stopped=false;
    for(const [seconds,action] of steps){
      input.fwd=action==='газ'; input.back=action==='тормоз';
      for(let i=0;i<seconds*hz && !paused;i++){
        simTick(1/hz);
        if(!car.vel && game.t>0) stopped=true;
      }
    }
    input.fwd=input.back=false;
    return {result:pdd.result,at:bodyPos().v,time:game.t,hits:game.hits,stopped,u:level.actors[0].u,wait:pdd.waited};
  },[stage,steps,hz]);
  const full=[[10,'газ']], coast=[[0.6,'газ'],[8,'накат'],[6,'газ']], stop=[[1,'газ'],[7,'тормоз'],[6,'газ']];
  await check('помеха до касания (@app-pdd-cut)',async()=>{
    const r=await run('a',full);
    assert.equal(r.result,'cut');
    assert.ok(!r.hits && r.at< -2 && r.u>0,JSON.stringify(r));
    console.log(r);
  });
  await check('пропуск на ходу и с остановкой (@app-pdd-yield)',async()=>{
    for(const steps of [coast,stop,[[1,'газ'],[19,'тормоз'],[6,'газ']]]){
      const r=await run('a',steps);
      assert.equal(r.result,'safe',JSON.stringify(r));
      assert.equal(r.stopped,steps!==coast);
      assert.ok(r.at>5 && r.u< -3);
      assert.ok(await p.evaluate(()=>{
        const svg=ovCard.querySelector('.pdd-map');
        return svg && svg.viewBox.baseVal.x<=120+6*(level.actors[0].u-level.actors[0].hl);
      }),'Кузов вышел за край схемы');
    }
  });
  await check('ожидание на главной (@app-pdd-wait)',async()=>{
    const r=await run('b',stop.slice(0,2));
    assert.ok(r.wait && r.u>7 && !r.result,JSON.stringify(r));
    await drive(360,true);
    assert.ok(await p.evaluate(()=>pdd.result==='safe' && pdd.waited && !game.hits));
    assert.equal((await run('b',full)).result,'safe');
  });
  await check('касание отдельно (@app-pdd-touch)',async()=>{
    assert.equal(await p.evaluate(()=>{
      pddStart('b');
      const o=level.actors[0];
      setBody(o.u,o.v,0); input.fwd=true; simTick(1/60);
      return pdd.result;
    }),'touch');
  });
  await check('частота кадров и изоляция попыток',async()=>{
    assert.deepEqual(await run('a',full,30),await run('a',full,60));
    assert.deepEqual(await run('b',stop,30),await run('b',stop,60));
    assert.ok(await p.evaluate(()=>{
      pddLeave();
      const last=level, camera=opt.camMode, guide=driveGuide, chain=game.lesson.chain;
      pddStart('a');
      const first=level.actors[0];
      pddStart('b'); input.fwd=true; opt.fpYaw=1;
      pddStart('a');
      let map=false;
      const draw=drawMinimap;
      drawMinimap=()=>{ map=true; };
      render(1/60);
      drawMinimap=draw;
      const clean=!input.fwd && !opt.fpYaw && level.actors.length===1 && level.actors[0]!==first && level.city.crossing.yield && !map;
      pddLeave(); menuGo('main');
      return clean && !pdd && level===last && opt.camMode===camera && driveGuide===guide && game.lesson.chain===chain;
    }));
  });
  const text=()=>p.locator('#overlay').innerText();
  await check('разбор по координатам (@app-pdd-frame)',async()=>{
    await p.reload();
    await click('menu:pdd');
    const r=await run('a',full);
    assert.ok(await p.locator('.pdd-map').isVisible(),'Нет схемы проезда');
    const pos=await p.locator('.pdd-map').evaluate(el=>[+el.dataset.v,+el.dataset.u]);
    assert.deepEqual(pos,[r.at,r.u]);
    assert.match(await text(),/13\.11/);
    assert.match(await text(),/прогноз/);
    await click('pdd:retry');
    assert.ok(await p.evaluate(()=>!paused && !pdd.started && !input.fwd));
  });
  await check('на главной ждал (@app-pdd-why)',async()=>{
    await run('b',stop);
    assert.match(await text(),/У кого было преимущество/);
    await click('pdd:mine');
    assert.match(await text(),/13\.9/);
    await click('pdd:q');
  });
  await check('причина важнее позиции кнопки (@app-pdd-answer)',async()=>{
    const order=()=>p.locator('[data-act^="pdd:answer:"]').evaluateAll(list=>list.map(b=>b.dataset.act).join());
    assert.equal(await p.locator('.ticket canvas').count(),1,'35/14 без панорамы');
    assert.match(await text(),/Билет № 35.*Вопрос 14/);
    assert.doesNotMatch(await text(),/Тупик|13[.]11|Премиум|₽/);
    assert.equal(await p.locator('.ticket .choices button').count(),3);
    assert.ok(await p.evaluate(()=>document.activeElement?.dataset.act?.startsWith('pdd:answer:')));
    const first=await order();
    await button('pdd:answer:main').press('Enter');
    assert.match(await text(),/нет знаков приоритета/i);
    assert.match(await text(),/Заезд Б.*безопасно/i);
    await click('pdd:q');
    assert.notEqual(await order(),first);
    await click('pdd:answer:first');
    assert.match(await text(),/слева от грузовика/i);
    await click('pdd:q');
    await click('pdd:answer:right');
    assert.match(await text(),/Грузовик справа/i);
    assert.deepEqual(await p.evaluate(()=>[pddProgress().first.q,pddProgress().last.q]),['main','right']);
  });
  await check('верный ответ не стирает ошибку за рулём (@app-pdd-memory)',async()=>{
    await p.reload();
    await click('menu:pdd');
    assert.match(await button('pdd:a').innerText(),/Повторить/);
    assert.deepEqual(await p.evaluate(()=>pddErrors()),['a']);
    await run('a',coast);
    assert.deepEqual(await p.evaluate(()=>pddErrors()),[]);
    assert.match(await text(),/13\.11/);
    await p.reload(); await click('menu:pdd');
    assert.match(await button('pdd:q').innerText(),/Проверить/);
  });
  await check('новый круг и повтор одного ответа (@app-pdd-round)',async()=>{
    await click('pdd:again');
    await click('pdd:pick:first');
    await p.reload(); await click('menu:pdd');
    assert.match(await button('pdd:a').innerText(),/самому/);
    assert.ok(await p.evaluate(()=>paused && !pdd));
    await click('pdd:a');
    await drive(490,false,true); await drive(400,true);
    await p.reload(); await click('menu:pdd');
    await click('pdd:b'); await drive(400,true);
    await p.reload(); await click('menu:pdd');
    await click('pdd:q'); await click('pdd:answer:right');
    assert.deepEqual(await p.evaluate(()=>pddErrors()),['ticket']);
    assert.match(await text(),/9.*первым/i);
    await click('pdd:ticket'); await click('pdd:pick:yield');
    await drive(900,false);
    await click('pdd:result');
    assert.deepEqual(await p.evaluate(()=>[pddProgress().first.ticket,pddProgress().last,pddErrors()]),
      ['yield',{ticket:'yield',a:'safe',b:'safe',q:'right'},[]]);
    await click('pdd:again');
    await p.reload(); await click('menu:pdd');
    assert.ok(await button('pdd:pick:first').isVisible());
    assert.equal(await button('pdd:practice').count(),0);
  });
  await check('старые результаты переживают новый ключ (@app-pdd-legacy)',async()=>{
    for(const last of [{a:'cut'},{a:'safe',b:'safe'},{a:'safe',b:'safe',q:'main'},{ticket:'bad',a:'safe',b:'safe',q:'main'}]){
      await p.evaluate(last=>localStorage.setItem(pddKey(),JSON.stringify({version:1,order:2,first:last,last})),last);
      await p.reload(); await click('menu:pdd');
      delete last.ticket;
      assert.deepEqual(await p.evaluate(()=>pddProgress().last),last);
      assert.ok(await button(last.b?'pdd:q':'pdd:b').isVisible());
      if(last.b && !last.q){
        await click('pdd:q'); await click('pdd:answer:right');
        assert.equal(await button('pdd:practice').count(),0,'У старого незавершённого круга нет ответа на билет 9');
        await click('pdd:ticket'); await click('pdd:pick:yield');
        await drive(900,false); await click('pdd:result');
        assert.ok(await button('pdd:practice').isVisible());
      }
      if(last.q){
        await click('pdd:result');
        assert.match(await text(),/9.*нет ответа/);
      }
    }
  });
  await check('испорченная память и запрет записи (@app-pdd-storage)',async()=>{
    await p.evaluate(()=>localStorage.setItem(pddKey(),'{"version":1,"last":{"a":"fake"}}'));
    await p.reload();
    assert.deepEqual(await p.evaluate(()=>pddProgress().last),{});
    await p.reload();
    await p.evaluate(()=>{ Storage.prototype.setItem=Storage.prototype.getItem=()=>{throw Error('отказ');}; });
    await click('menu:pdd');
    await answerAndDrive(p);
    await drive(300,true);
    assert.deepEqual(await p.evaluate(()=>pddErrors()),['a']);
    await click('pdd:retry');
  });
  await check('камеру можно повернуть, передача и руль заблокированы',async()=>{
    await p.keyboard.press('BracketRight');
    await p.keyboard.press('Enter');
    await p.keyboard.down('ArrowLeft');
    assert.ok(await p.evaluate(()=>opt.fpYaw>0 && car.sel==='D' && !input.left));
    await p.keyboard.up('ArrowLeft');
    await p.keyboard.press('KeyR');
    assert.ok(await p.evaluate(()=>!opt.fpYaw && !input.fwd && !car.vel));
  });
  await check('потеря касания и поворот экрана ставят обе машины на паузу',async()=>{
    const page=await fresh(844,390);
    try{
      await click('menu:pdd',page); await answerAndDrive(page);
      const cdp=await page.context().newCDPSession(page);
      const {x,y,width,height}=await page.locator('[data-hold="fwd"]').boundingBox();
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
      await page.waitForFunction(()=>car.vel>0.1);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
      await page.waitForFunction(()=>paused && !input.fwd);
      assert.equal(await page.locator('.tdrive .drive-cue').count(),0);
      const frozen=()=>page.evaluate(()=>[bodyPos().v,level.actors[0].u,game.t]);
      const at=await frozen();
      await drive(90,true,false,30,page);
      assert.deepEqual(await frozen(),at);
      await click('resume',page);
      await page.setViewportSize({width:390,height:844});
      await page.waitForFunction(()=>paused);
      await page.setViewportSize({width:844,height:390});
      await click('resume',page);
      assert.ok(await page.evaluate(()=>!paused && !pdd.result));
    }finally{ await page.close(); }
  });
  await check('видны управление, знаки и кнопки темы',async()=>{
    for(const [width,height] of [[568,320],[667,375],[740,360],[844,390],[932,430],[1280,720],[1440,900]]){
      const page=await fresh(width,height);
      const shot=async label=>{
        if(process.env.PDD_SHOTS) await page.screenshot({path:path.join(process.env.PDD_SHOTS,label+'-'+width+'.png')});
      };
      const fit=async label=>{
        await shot(label);
        const misses=await page.evaluate(()=>[...ovCard.querySelectorAll('button')].filter(el=>{
          const r=el.getBoundingClientRect();
          return !r.width || r.right>innerWidth+1 || r.left<0 || r.top<0 || r.bottom>innerHeight+1;
        }).map(el=>el.dataset.act));
        assert.deepEqual(misses,[],width+' '+label+' '+misses.join(', '));
      };
      try{
        const course=()=>page.evaluate(()=>['trainer_runs','trainer_last','trainer_progress','trainer_hint','trainer_seen','trainer_drive','pz_premium_guest'].map(k=>localStorage.getItem(k)));
        const prior=await course();
        await click('menu:pdd',page);
        await fit('card');
        const dimensions=await page.locator('.ticket canvas').evaluate(c=>{
          const g=c.getContext('2d'), pixels=g.getImageData(0,0,c.width,c.height).data;
          let blue=0,orange=0,red=0;
          for(let i=0;i<pixels.length;i+=4){
            const [r,g,b]=pixels.subarray(i,i+3);
            if(b>r+55 && b>g+25) blue++;
            const x=i/4%c.width;
            if(x>c.width*.62 && x<c.width*.70 && r>g+115 && b<100 && g<80) red++;
            if(r>g+42 && g>b+20) orange++;
          }
          return {blue,orange,red,choices:[...ovCard.querySelectorAll('[data-act^="pdd:pick:"]')].map(b=>b.offsetHeight)};
        });
        assert.ok(dimensions.blue>25 && dimensions.red>85 && dimensions.orange>150 && dimensions.choices.every(n=>n>=44),JSON.stringify(dimensions));
        await click('pdd:pick:yield',page);
        await page.waitForTimeout(500);
        await shot('preview');
        await page.locator('#pddDrive').click();
        for(const stage of ['a','b']){
          await page.waitForFunction(()=>facesFrame>0 && !paused);
          await shot(stage);
          const signs=await page.evaluate(()=>level.obs.filter(o=>o.kind==='sign').map(o=>o.pic));
          assert.ok(signs.includes('deadRight') && signs.includes('main')===(stage==='b') && signs.includes('yield')===(stage==='b'));
          await drive(380,true,false,60,page);
          await fit('review-'+stage);
          await click(stage==='a'?'pdd:b':'pdd:q',page);
        }
        await fit('quiz');
        assert.ok(await page.evaluate(()=>{
          const b=pddWorld('q'),truck=b.obs.find(o=>o.kind==='truck');
          return !b.obs.some(o=>o.kind==='sign') && b.obs.some(o=>o.kind==='bld' && o.style==='panel') && truck.flatbed;
        }),'У 35/14 должен быть свой фон и бортовой грузовик без знаков');
        assert.ok(await page.locator('.ticket canvas').isVisible());
        assert.ok(await page.locator('.ticket .choices button').evaluateAll(rows=>rows.length===3 && rows.every(el=>el.offsetHeight>=44)));
        await click('pdd:answer:main',page);
        await fit('result');
        await page.evaluate(()=>{pddRecord('ticket','first');pddRecord('b','unsure');menuGo('pdd','result','main');});
        await fit('all-errors');
        await click('back',page);
        await page.evaluate(()=>{pddRecord('a','safe');menuGo('pdd',null,'main');});
        await fit('return-card');
        await click('back',page);
        assert.deepEqual(await course(),prior);
        await click('play',page);
        assert.ok(await page.evaluate(()=>game.li===DRIVE_LEVEL && game.lesson.chain && !!driveGuide && !pdd && !document.body.classList.contains('pdd-driving')));
      }finally{ await page.close(); }
    }
  });
  await check('загрузка всех демонстраций без таймаутов',async()=>{
    const page=await fresh();
    const warnings=[];
    page.on('console',m=>{ if(m.type()==='warning' && /таймаут|timeout/i.test(m.text())) warnings.push(m.text()); });
    const total=await page.evaluate(()=>{
      for(const i of Object.keys(DEMOS)) loadLevel(+i);
      return Object.keys(DEMOS).length;
    });
    console.log('Демонстраций',total,'таймаутов',warnings.length);
    assert.ok(total>0); assert.deepEqual(warnings,[]);
    await page.close();
  });
  assert.deepEqual(faults,[]);
}finally{ await browser.close(); }
