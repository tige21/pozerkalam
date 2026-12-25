import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

async function check(name, run){
  await run();
  console.log('✓',name);
}

const { catalog,templates }=await import('./pdd-studio/catalog.mjs');
await check('Сто уникальных номеров, у каждого одна механика',()=>{
  assert.equal(catalog.length,100);
  assert.equal(new Set(catalog.map(r=>r.id)).size,100);
  for(const entry of catalog){
    assert(entry.ticket>=1 && entry.ticket<=40 && entry.question>=1 && entry.question<=20);
    assert(entry.rate>=18 && entry.rate<=27);
    assert(templates[entry.type] && entry.title && entry.detail);
    assert(entry.url.endsWith('/bilet'+entry.ticket+'/vopros'+entry.question+'/statistic/?widget=1'));
  }
  assert.equal(catalog.find(r=>r.id==='38/5').rate,27);
  assert.equal(catalog.find(r=>r.id==='38/13').type,'signal');
  assert.equal(catalog.find(r=>r.id==='32/20').type,'theory');
  assert.equal(new Set(catalog.map(r=>r.type)).size,10);
});

const families=[
  "18/18 18/17 32/20 16/18 36/18 40/17 20/1 29/18 40/19 5/20 22/18 30/18 31/1",
  "38/5 22/12 35/12 18/3 11/19 36/12 14/12 34/12 22/5 31/12",
  "27/16 29/12 24/16",
  "32/8 12/15 3/15 11/15 28/15 18/14 25/15 1/5 5/2",
  "38/13 27/13 36/13 34/13 31/13 6/13 13/13 18/13 39/6 37/6",
  "10/8 33/9 8/9 26/8 20/9 14/8 37/9 8/8 28/9 16/2 24/9",
  "29/16 37/8 28/5 28/10 13/16 30/10 37/10 8/5 40/10",
  "5/11 7/11 19/11 27/11",
  "25/10 39/10 5/10 38/10 33/3 16/4 27/5",
  "35/20 26/20 20/19 39/20",
  "29/17 34/17 31/17 13/17 8/17 19/17 23/17 20/17",
  "15/17 19/7 25/17 13/7 21/17",
  "24/4 8/3 13/4 36/4 9/4 17/3 5/1"
].map(ids=>ids.split(' '));
assert.deepEqual(catalog.map(c=>c.id).sort(),families.flat().sort());

const { compose, restore, examples, byId }=await import('./pdd-studio/compose.mjs');
await check('Запросы по номеру, сцене и своему тексту',()=>{
  const counts={};
  for(const entry of catalog){
    const c=compose('Добавь билет № '+entry.ticket+', вопрос '+entry.question);
    assert.equal(c.id,entry.id);
    assert.equal(c.type,entry.type);
    counts[c.mode]=(counts[c.mode]||0)+1;
    assert.deepEqual(restore(JSON.parse(JSON.stringify(c))),c);
    if(c.mode==='draft') assert(!c.answers && !c.scene);
    else assert(c.rule && c.why && c.answer>=0 && c.answer<c.answers.length && new Set(c.answers).size===c.answers.length);
  }
  assert.deepEqual(counts,{drive:87,card:13});
  families.forEach((ids,f)=>ids.forEach(id=>{
    const card=byId(id);
    assert.equal(card.mode,f?'drive':'card',id);
    if(!f)assert(!card.scene,id);
    if(card.scene?.kind==='route'){
      const {choices,solution,family,task,fail}=card.scene;
      assert.equal(family,f,id);
      assert(choices.length>=2&&new Set(choices).size===choices.length&&choices[solution]&&task&&fail,id);
    }
  }));
  console.log(counts);
  assert.equal(compose('38/5').scene.kind,'curb');
  assert.equal(compose('Билет 9 вопрос 14').scene.sign,'dead');
  assert.equal(compose('35 / 14').scene.sign,'equal');
  assert.equal(compose('Уровень: равнозначный перекрёсток, справа грузовик. Еду прямо').scene.sign,'equal');
  assert.equal(compose('Я на главной, грузовик справа, еду прямо').scene.sign,'main');
  assert.equal(compose('Сделай уровень с жёлтой прерывистой линией и остановкой').scene.kind,'curb');
  assert.equal(compose('ЖД переезд без шлагбаума и без светофора').scene.min,10);
  assert.equal(compose('закрытый переезд со шлагбаумом').scene.min,5);
  assert.equal(compose('Скорость с прицепом на автомагистрали').id,'39/10');
  assert.equal(compose('билет 40 вопрос 20').mode,'draft');
  assert.equal(compose('Перекрёсток с трамваем и регулировщиком').mode,'draft');
  for(const p of examples) assert.notEqual(compose(p).mode,'draft',p);
  const own=compose('Вопрос: Где старт? | Варианты: Дом / Парк | Ответ: 2 | Разбор: Машина у парка');
  assert.deepEqual(own.answers,['Дом','Парк']);
  assert.equal(own.answer,1);
  assert.deepEqual(restore(own),own);
  assert.equal(byId('27/16').scene.min,10);
});
await check('Никакой подмены ответа и неоднозначных номеров',()=>{
  for(const p of ['', 'билет 41 вопрос 1','0/3','Билет 9','9/14 и 38/5','38/5 с трамваем','Вопрос: А? | Варианты: Б / Б | Ответ: 2 | Разбор: Да','2/21']) assert.throws(()=>compose(p),undefined,p);
  for(const p of ['Еду налево, справа грузовик, у меня главная','на равнозначном перекрёстке автобус слева и грузовик справа','у меня главная и равнозначный перекрёсток, грузовик справа','грузовик справа']) assert(!compose(p).scene,p);
  assert.throws(()=>restore({...compose('38/5'),answer:29}));
  assert.throws(()=>restore({...compose('9/14'),scene:{kind:'bogus'}}));
  assert.throws(()=>restore({v:100}));
});

await check('Привязка своего вопроса к номеру и уровню',()=>{
  const text='Билет 40/20 | Вопрос: Что справа? | Варианты: Лес / Грузовик | Ответ: 2 | Разбор: Едет грузовик | Сцена: знак Тупик, справа грузовик';
  const authored=compose(text);
  assert.equal(authored.id,'40/20');
  assert.equal(authored.authored,true);
  assert.equal(authored.scene.sign,'dead');
  assert.equal(restore(authored).mode,'drive');
  assert.throws(()=>compose(text.replace('40/20','41/20')));
  assert.throws(()=>compose(text.replace('знак Тупик','трамвай')));
  assert.equal(compose('Прицеп за городом').id,'5/10');
  assert(!compose('Переезд без шлагбаума со светофором').scene);
  assert(!compose('Еду прямо, у меня главная, справа розовый грузовик').scene);
  assert(!compose('Переезд с открытым шлагбаумом, едет поезд').scene);
  assert.equal(compose('Переезд без светофора и шлагбаума').scene.min,10);
  assert.equal(compose('Добавь билет: 38/5').scene.kind,'curb');
  assert.equal(compose('Остановка у желтой прерывистой линии, старт за 42 метра').scene.distance,42);
  assert(!compose('Грузовик справа на главной, у меня главная, еду прямо').scene);
  assert(!compose('Справа грузовик, равнозначный перекрёсток и поезд').scene);
});
const {records}=await import('./pdd-studio/compose.mjs');
await check('Сохранения и импорт проходят одну проверку',()=>{
  const data=compose('9/14');
  assert.equal(records([data,data]).length,1);
  assert.throws(()=>records([data,{...data,answer:9}]),/Запись 2/);
  assert.equal(records(Array.from({length:800},(_,i)=>compose((1+Math.floor(i/20))+'/'+(1+i%20)))).length,800);
});

const {layoutFor,arrange,moveObject,presets}=await import('./pdd-studio/layout.mjs');
await check('Одна карта для вопроса, заезда и сохранения',()=>{
  for(const {prompt} of presets){
    const t=compose(prompt);
    assert.equal(t.mode,'drive',prompt);
    const layout=layoutFor(t.scene);
    assert.equal(layout[0].kind,'start');
    assert.deepEqual(restore(arrange(t,layout)).scene.objects,layout);
  }
  const ticket=compose('9/14');
  const layout=layoutFor(ticket.scene);
  const moved=moveObject(ticket.scene,layout,1,18,3);
  assert.equal(moved[1].u,18);
  assert.notEqual(moved[1].v,3);
  const variant=arrange(ticket,moved);
  assert.equal(records([ticket,variant,variant]).length,2);
  assert.equal(restore(variant).scene.objects[1].u,18);
  for(const bad of [layout.slice(1),[...layout,{kind:'parked',u:1.65,v:-12}],[...layout,{kind:'stop',u:6,v:-12}],[...layout,{kind:'cone',u:Infinity,v:0}]])assert.throws(()=>arrange(ticket,bad));
  assert.throws(()=>arrange(compose('32/20'),layout));
  assert.equal(compose('Красный светофор, старт за 35 м').scene.distance,35);
  assert.equal(compose('Пешеход на переходе').scene.kind,'ped');
  assert.equal(compose('Знак стоп и стоп-линия').scene.kind,'stop');
  assert(!compose('Красный светофор и регулировщик').scene);
});
const {listen}=await import('./pdd-studio.mjs');
const server=await listen(0,true);
const url='http://127.0.0.1:'+server.address().port;
const pw=createRequire(path.resolve(process.env.PW_DIR || '/tmp/pw','package.json'))('playwright-core');
let browser;
try{
  browser=await pw[process.env.ENGINE||'chromium'].launch();
  const page=await browser.newPage({viewport:{width:1366,height:840}});
  page.setDefaultTimeout(7500);
  const errors=[],remote=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(/^https?:/.test(req.url()) && !req.url().startsWith(url+'/'))remote.push(req.url())});
  const el=id=>page.locator('#'+id);
  const make=async text=>{
    await el('prompt').fill(text);
    await el('build').click();
    await el('ticket').waitFor();
  };
  await check('Окно и ограничение доступа (@app-pdd-studio-local)',async()=>{
    for(const path of ['/index.html.bak','/.git/config','/sw.js','/tools/','/docs/ACCOUNT.md'])
      assert.equal((await fetch(url+path)).status,404);
    await page.goto(url);
    await el('photo').waitFor();
    await page.waitForFunction(()=>document.querySelector('#photo')?.naturalWidth>500);
    const game=page.frames().find(f=>f.url().includes('/game'));
    const engineSize=await game.evaluate(()=>({length:CAR.length,width:CAR.width,lane:LANE_W}));
    const {default:editorSize}=await import('./pdd-studio/dimensions.mjs');
    assert.deepEqual(editorSize,engineSize);
    for(const text of ['Красный светофор','Знак стоп','Пешеход на переходе','Переезд со шлагбаумом']){
      const [start,target]=layoutFor(compose(text+', старт за 35 м').scene);
      assert(Math.abs(target.v-start.v-engineSize.length/2-35)<1e-6);
    }
  });
  await check('Только заезды в готовых (@app-pdd-studio-ready)',async()=>{
    await el('browse').click();
    const rows=page.locator('#list .entry');
    assert((await rows.count())>=presets.length);
    assert.equal(await rows.count(),await page.locator('#list .entry .drive').count());
    for(const id of ['9/14','35/14','38/5','24/16','27/16']){
      await el('search').fill(id);
      await rows.first().click();
      await el('drive').waitFor();
      await el('browse').click();
    }
    await rows.first().click();
    await el('save').click();
    assert.match(await el('notice').innerText(),/Сохранено/);
    await el('create').click();
  });
  await check('Каталог и черновик (@app-pdd-studio-catalog)',async()=>{
    await el('browse').click();
    await el('allQuestions').click();
    assert.equal(await page.locator('#list .entry').count(),100);
    await el('search').fill('32/20');
    await page.locator('#list .entry').click();
    assert.match(await el('ticket').innerText(),/Карточка/);
    assert.equal(await el('drive').count(),0);
    await make('Билет 38, вопрос 5');
    await el('prompt').fill('Билет 50, вопрос 1');
    await el('build').click();
    await el('warning').waitFor();
    assert.equal(await el('drive').count(),0);
  });
  await check('Свои варианты и круг сохранения (@app-pdd-studio-save)',async()=>{
    await make('Вопрос: <img src=x> Где старт? | Варианты: Дом / Парк | Ответ: 2 | Разбор: Машина у парка');
    assert.equal(await page.locator('#ticket img[src=x]').count(),0);
    await el('save').click();
    await page.reload();
    await el('mine').click();
    await page.locator('#list .entry').first().click();
    await page.locator('.choice').nth(1).click();
    assert.match(await el('ticket').innerText(),/Машина у парка/);
    const file=page.waitForEvent('download');
    await el('mine').click();
    await el('export').click();
    const download=await file;
    await page.evaluate(()=>localStorage.removeItem('studio:v1'));
    await page.reload();
    await el('mine').click();
    await el('import').setInputFiles(await download.path());
    await page.locator('#list .entry').first().waitFor();
    await el('create').click();
    await make('40/20');
    await page.getByText('Написать свой вопрос',{exact:true}).click();
    assert.match(await el('prompt').inputValue(),/Билет 40\/20/);
    await make('Билет 40/20 | Вопрос: Что справа? | Варианты: Лес / Грузовик | Ответ: 2 | Разбор: Едет грузовик | Сцена: знак Тупик, справа грузовик');
    await el('save').click();
    await el('mine').click();
    await el('search').fill('40/20');
    await page.locator('#list .entry').click();
    await page.locator('.choice').nth(1).click();
    await el('drive').waitFor();
  });
  const start=async query=>{
    await make(query);
    await page.locator('.choice').first().click();
    await el('drive').click();
    await page.waitForFunction(()=>window.frames[0]?.studio?.running());
    return page.frames().find(f=>f.url().includes('/game'));
  };
  const run=(game,stopAt)=>game.evaluate(stop=>{
    for(let i=0;i<2000&&!paused;i++){
      const left=-bodyPos().v-HALF_L;
      input.fwd=stop===null || left>(stop===0?8.5:9.5+stop*0.8);
      input.back=!input.fwd;
      simTick(1/60);
    }
    return {paused,n:game.t,y:bodyPos().v};
  },stopAt);
  await check('Настоящий перекрёсток и повтор (@app-pdd-studio-drive)',async()=>{
    const first=await start('9/14');
    const v=await first.evaluate(()=>bodyPos().v);
    await page.waitForTimeout(140);
    assert.equal(await first.evaluate(()=>bodyPos().v),v);
    await run(first,null);
    await el('outcome').waitFor();
    assert.match(await el('outcome').innerText(),/грузовик/i);
    await el('exit').click();
    const main=await start('Я на главной, грузовик справа. Еду прямо');
    assert.equal(await main.evaluate(()=>level.city.crossing.yield),false);
    await check('Стойки по подъездам (@app-pdd-studio-approach-signs)',async()=>{
      const signs=await main.evaluate(()=>level.obs.filter(o=>o.kind==='sign').map(o=>[o.pic,o.u,o.v]));
      assert.deepEqual(signs.map(s=>s[0]).sort(),['main','main','yield','yield']);
      assert.deepEqual(signs.slice(0,2),[['main',4.15,-10],['yield',5.8,4.15]]);
    });
    const rest=await main.evaluate(()=>{
      const start=bodyPos().v;
      for(let i=0;i<240;i++){
        input.back=i<6;
        simTick(1/60);
      }
      return {distance:bodyPos().v-start,speed:car.vel,paused};
    });
    assert.deepEqual(rest,{distance:0,speed:0,paused:false});
    await run(main,null);
    await el('outcome').waitFor();
    assert.match(await el('outcome').innerText(),/безопасно/i);
    await el('exit').click();
    for(const [request,answer,expected] of [
      ['27/13',2,0],['27/13',1,1],['27/13',null,null],
      ['Вопрос: Где старт? | Варианты: Лес / Город | Ответ: 1 | Разбор: Выезд. | Сцена: 27/13',0,null]
    ]){
      await make(request);
      if(answer!=null)await page.locator('.choice').nth(answer).click();
      await el('drive').click();
      await main.waitForFunction(()=>window.studio?.running());
      const status=await main.evaluate(()=>({
        choice:pdd.choice??null,change:!!$('pddChoices').querySelector('[data-change]'),
        options:$('pddChoices').children.length,still:!pdd.started&&!car.vel
      }));
      assert.deepEqual(status,{choice:expected,change:expected!=null,options:expected==null?3:1,still:true},request);
      await el('back').click();
    }
    assert.equal(await page.evaluate(()=>!!localStorage.getItem('pz_pdd_1_guest')),false);
  });
  await check('Граница остановки и подсказки (@app-pdd-studio-stop)',async()=>{
    for(const [request,min] of [['38/5',0],['24/16',5],['27/16',10]]){
      const game=await start(request);
      await run(game,min);
      await el('outcome').waitFor();
      assert.match(await el('outcome').innerText(),/в зоне|запас|расстояние выдержано/i);
      await el('exit').click();
    }
    await run(await start('27/16'),null);
    await el('outcome').waitFor();
    assert.match(await el('outcome').innerText(),/близко/i);
    await el('exit').click();
  });
  await check('Карта и прямой запуск (@app-pdd-studio-map)',async()=>{
    await make('9/14');
    const truck=page.locator('#map [data-kind=truck]');
    const before=await el('photo').getAttribute('src');
    const pos=await truck.boundingBox();
    await page.mouse.move(pos.x+pos.width/2,pos.y+pos.height/2);
    await page.mouse.down();
    await page.mouse.move(pos.x+pos.width/2+40,pos.y+pos.height/2,{steps:5});
    await page.mouse.up();
    assert.notEqual(await el('photo').getAttribute('src')===before,true);
    await el('addCone').click();
    await el('map').click({position:{x:50,y:55}});
    await page.locator('#map [data-kind=cone]').waitFor();
    await el('undo').click();
    assert.equal(await page.locator('#map [data-kind=cone]').count(),0);
    await el('addCone').click();
    await el('map').click({position:{x:50,y:55}});
    await el('save').click();
    await page.reload();
    await el('mine').click();
    await page.locator('#list .entry').first().click();
    await el('drive').click();
    const game=page.frames().find(f=>f.url().includes('/game'));
    await game.waitForFunction(()=>window.studio?.running());
    assert(await game.evaluate(()=>level.actors[0].u>14 && level.obs.some(o=>o.kind==='cone'&&o.u<0)));
    await el('back').click();
    await el('ruleObject').selectOption('red');
    await el('map').click({position:{x:295,y:210}});
    await el('build').click();
    assert.equal(await page.locator('#map [data-kind=cone]').count(),1);
    assert.equal(await el('preset').inputValue(),'red');
    assert.match(await el('ticket').innerText(),/красный/);
    await el('drive').click();
    assert(await game.evaluate(()=>level.obs.some(o=>o.kind==='cone'&&o.u<0)));
    assert(await game.evaluate(()=>level.obs.some(o=>o.kind==='light')));
    await el('back').click();
    await el('undo').click();
    assert.equal(await el('preset').inputValue(),'dead');
    await page.locator('#author summary').click();
    await el('question').fill('Кто первым пересечёт перекрёсток?');
    await el('applyQuestion').click();
    assert.match(await el('ticket').innerText(),/Кто первым/);
    await el('save').click();
    assert.match(await el('notice').innerText(),/Сохранено/);
    const personal=await page.evaluate(()=>JSON.parse(localStorage['studio:v1']).at(-1));
    assert.equal(restore(personal).scene.objects.at(-1).kind,'cone');
    assert.equal(await page.locator('#map [data-kind=cone]').count(),1);
  });
  await check('Знак, сигнал и пешеход (@app-pdd-studio-obstacles)',async()=>{
    for(const [query,failure] of [['Знак стоп и стоп-линия',/остановк/i],['Красный светофор',/красн/i],['Пешеход на переходе',/пешеход/i]]){
      const game=await start(query);
      await run(game,null);
      await el('outcome').waitFor();
      assert.match(await el('outcome').innerText(),failure);
      await el('once').click();
      await game.evaluate(()=>{
        let stopped=0;
        for(let i=0;i<2000&&!paused;i++){
          const d=(level.obs.find(o=>o.pic==='stop'||o.kind==='light')?.v||0)-bodyPos().v-HALF_L;
          if(d<9.5 && car.vel===0)stopped++;
          input.back=d<9.5 && stopped<440;
          input.fwd=!input.back;
          simTick(1/60);
        }
      });
      await el('outcome').waitFor();
      assert.match(await el('outcome').innerText(),/безопасно/i);
      await el('exit').click();
    }
  });
  for(const [width,height] of [[320,600],[390,844],[568,320],[820,550],[1440,900]]){
    await page.setViewportSize({width,height});
    await make('35/14');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),String(width));
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(remote,[]);
}finally{
  await browser?.close();
  server.close();
}
