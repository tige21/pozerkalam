/* Проверка собранного лендинга: раскладка на семи вьюпортах, клавиатура,
   prefers-reduced-motion, целостность страниц. Зависимость как у cockpit-shots:
     mkdir -p /tmp/pw && (cd /tmp/pw && npm i playwright-core@1.55)
     cd landing && npm run build && PW_DIR=/tmp/pw node verify.mjs
   Код 1 при любом провале. Съёмка кадров для глазами — shoot.mjs. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {serveLanding} from './fixture.mjs';
const {chromium}=createRequire(path.resolve(process.env.PW_DIR||'/tmp/pw','package.json'))('playwright-core');
const br=await chromium.launch({executablePath:process.env.PW_CHROME});
const {srv,base}=await serveLanding(readFileSync(new URL('../index.html',import.meta.url),'utf8'));
let fail=0; const say=(ok,t)=>{console.log(`  ${ok?'✓':'✗'} ${t}`); if(!ok)fail++;};

// 1. Раскладка на семи вьюпортах
console.log('РАСКЛАДКА');
for (const vp of [{width:1920,height:1080},{width:1440,height:900},{width:1440,height:700},{width:390,height:844},{width:360,height:640},{width:740,height:360},{width:568,height:320}]) {
  const ctx=await br.newContext({viewport:vp,deviceScaleFactor:1}); const pg=await ctx.newPage();
  const errs=[]; pg.on('pageerror',e=>errs.push(e.message));
  await pg.goto(base+'/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  const m=await pg.evaluate(()=>{
    const hs=document.documentElement.scrollWidth>window.innerWidth+1;
    const glued=[...document.querySelectorAll('h1,h2')].some(h=>/[а-яё],[а-яё]|[а-яё]\d/i.test(h.innerText.replace(/\s+/g,' ')));
    const head=document.querySelector('header.site .wrap');
    const overflow=head.scrollWidth>head.clientWidth+1;
    const road=document.querySelector('.crossing').getBoundingClientRect();
    return {hs,glued,overflow,road:road.width>200&&road.height>135&&road.bottom<=innerHeight};
  });
  const ctas=pg.locator('.hero-cta a');
  const links=await ctas.evaluateAll(links=>links.map(a=>[a.getAttribute('href'),a.innerText.trim()]));
  say(links[0]?.[0]==='/play/'&&links[0][1]==='Начать тренировку', 'первая кнопка открывает обычную игру');
  say(links[1]?.[0]==='/play/?mode=pdd'&&links[1][1]==='Попробовать 2 билета', 'вторая кнопка открывает билеты ПДД');
  const visible=await pg.locator('#pdd .starts a').evaluateAll(nodes=>nodes.length===2&&nodes.every(a=>{
    const r=a.getBoundingClientRect();
    return r.height>=36&&r.top>=0&&r.bottom<=innerHeight&&a.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }));
  say(visible,`${vp.width}x${vp.height}: оба перехода доступны на первом экране`);
  const starts=await pg.locator('#pdd .starts a').evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href')));
  say(starts[0]==='/play/?mode=pdd'&&starts[1]==='/play/'&&await pg.locator('header.site a.btn').getAttribute('href')==='/play/', 'ссылки на оба режима');
  say(await pg.locator('#pdd button, #pdd canvas, #pdd iframe, #pdd form').count()===0, 'задание открывается только в игре');
  say(await pg.locator('header.site a[href="#premium"]').isVisible(),'Премиум виден в шапке');
  say(await pg.locator('#pdd .starts .btn').innerText()==='Попробовать бесплатно','главная кнопка предлагает бесплатную пробу');
  say(await pg.locator('#premium a.btn').getAttribute('href')==='/play/?mode=premium', 'из сравнения открывается вкладка Премиума');
  const rows=await pg.locator('#premium tr').evaluateAll(trs=>trs.map(tr=>Array.from(tr.cells,c=>c.textContent).join('|')));
  say(rows.join(';')==='|Бесплатно|Премиум;Вопросы ПДД|2|100;Из них с заездом|2|87;Уровни вождения|10|33',
      'в таблице совпадают бесплатные и полные объёмы ПДД и уровней');
  const terms=(await pg.locator('.final-price').innerText()).replace(/\s+/g,' ');
  say(/13 вопросов с разбором без заезда/.test(terms)&&/без подписки/.test(terms)&&
      /149 ₽ навсегда/.test(terms),'в Премиуме указаны состав подборки и разовая цена');
  say(!m.hs, `${vp.width}x${vp.height}: нет горизонтальной прокрутки`);
  say(!m.glued, `${vp.width}x${vp.height}: слова в заголовках не слиплись`);
  say(!m.overflow, `${vp.width}x${vp.height}: шапка не переполнена`);
  say(m.road, `${vp.width}x${vp.height}: перекрёсток виден целиком`);
  say(await pg.locator('.practice a[href="/pdd/"]').count()===1, 'из блока тренировок доступен разбор ПДД');
  await pg.goto(base+'/pdd/');
  await pg.evaluate(()=>document.fonts.ready);
  say(await pg.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), `${vp.width}x${vp.height}: разбор без горизонтальной прокрутки`);
  say(await pg.locator('article a[href="/play/?mode=pdd"]').count()===2, 'оба входа из разбора ведут в билеты');
  say(await pg.locator('article button, article canvas, article iframe, article form').count()===0, 'на странице разбора нет копии игры');
  await pg.goto(base+'/metodika/',{waitUntil:'networkidle'});
  const street=await pg.evaluate(()=>{
    const cv=document.querySelector('.hero-canvas'), g=cv.getContext('2d');
    const d=g.getImageData(0,Math.round(cv.height*0.72),cv.width,1).data;
    let road=0; for(let i=0;i<d.length;i+=4) if(d[i]>20) road++;
    return road>cv.width*0.5;
  });
  say(street,`${vp.width}x${vp.height}: показ парковки работает на странице методики`);
  await pg.locator('main a[href="/vyezd-iz-karmana/"]').click();
  await pg.waitForURL(base+'/vyezd-iz-karmana/');
  await pg.evaluate(()=>document.fonts.ready);
  say(await pg.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), `${vp.width}x${vp.height}: схема выезда помещается по ширине`);
  say(await pg.locator('main a[href="/play/"]').count()===1,'из зимнего разбора можно начать тренировку');
  await pg.goto(base+'/avtoshkolam/');
  await pg.evaluate(()=>document.fonts.ready);
  say(await pg.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), `${vp.width}x${vp.height}: задание автошколы помещается по ширине`);
  say(await pg.locator('article a[href="/play/"]').count()===1,'из задания можно открыть игру');
  say(await pg.locator('main a[href^="mailto:"][href*="subject="]').count()===2,'обе ссылки открывают письмо о пилоте');
  say(errs.length===0, `${vp.width}x${vp.height}: без ошибок JS`);
  await ctx.close();
}

{
  const pg=await br.newPage({isMobile:true,hasTouch:true});
  await pg.goto(base+'/');
  await pg.evaluate(()=>document.fonts.ready);
  for(const [width,height] of [[390,844],[844,390],[844,296],[760,360],[761,360],[640,284],[568,264],[320,480]]) {
    await pg.setViewportSize({width,height});
    const layout=await pg.evaluate(async()=>{
      const img=document.querySelector('.hero-cta picture img');
      await new Promise(resolve=>requestAnimationFrame(resolve));
      await img.decode();
      const frame=img.getBoundingClientRect();
      const controls=[...document.querySelectorAll('#pdd .starts a,#pdd .note')];
      return {
        fits:controls.length===3&&controls.every(el=>{
          const r=el.getBoundingClientRect();
          return r.height>0&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth;
        }),
        fullFrame:frame.width>=innerWidth*.7&&Math.abs(frame.width/frame.height-img.naturalWidth/img.naturalHeight)<.01
      };
    });
    say(layout.fits,`${width}×${height}: оба перехода и подпись видны без прокрутки`);
    say(layout.fullFrame,`${width}×${height}: стоп-кадр крупный и без обрезки`);
  }
  await pg.close();
}

// 2. Клавиатура: скрытая копия не должна ловить фокус
console.log('КЛАВИАТУРА');
{
  const ctx=await br.newContext({viewport:{width:1440,height:900}}); const pg=await ctx.newPage();
  await pg.goto(base+'/metodika/',{waitUntil:'networkidle'}); await pg.waitForTimeout(500);
  const hero=await pg.evaluate(()=>{const h=document.getElementById('hero');return {top:h.offsetTop,span:h.offsetHeight-h.querySelector('.hero-stage').offsetHeight};});
  await pg.evaluate(y=>window.scrollTo(0,y), hero.top+hero.span*0.7); await pg.waitForTimeout(700);
  const reach=await pg.evaluate(()=>{
    const cta=document.querySelector('.hero-copy .btn');
    return getComputedStyle(cta.closest('.hero-copy')).visibility;
  });
  say(reach==='hidden','ушедшая копия скрыта для табуляции (visibility:hidden)');
  const focusables=await pg.evaluate(()=>{
    const els=[...document.querySelectorAll('a[href],button')];
    return els.filter(e=>{const s=getComputedStyle(e); return s.visibility!=='hidden'&&s.display!=='none';}).length;
  });
  say(focusables>0, `фокусируемых элементов на странице: ${focusables}`);
  await ctx.close();
}

// 3. Уважение к prefers-reduced-motion
console.log('REDUCED-MOTION');
{
  const ctx=await br.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}); const pg=await ctx.newPage();
  await pg.goto(base+'/metodika/',{waitUntil:'networkidle'}); await pg.waitForTimeout(600);
  const m=await pg.evaluate(()=>{const h=document.getElementById('hero');
    return {heroH:h.offsetHeight, stageH:h.querySelector('.hero-stage').offsetHeight, docH:document.body.scrollHeight};});
  say(m.heroH<=m.stageH+4, `герой не создаёт мёртвой прокрутки (${m.heroH} ≈ ${m.stageH})`);
  await pg.setViewportSize({width:360,height:640});
  const reachable=await pg.locator('.hero-copy .btn').evaluate(a=>{
    const r=a.getBoundingClientRect();
    return r.bottom<=innerHeight&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===a;
  });
  say(reachable,'360×640: подсказка парковки не перекрывает ссылку на тренировку');
  await pg.goto(base+'/');
  say(await pg.locator('.crossing').evaluate(img=>img.complete&&img.naturalWidth>0),'на первом экране загружен кадр из салона');
  await ctx.close();
}

// 4. Целостность страниц
console.log('СТРАНИЦЫ');
const sitemap=readFileSync(new URL('./dist/sitemap.xml',import.meta.url),'utf8');
const stories=[...sitemap.matchAll(/<loc>https:\/\/pozerkalam\.space(\/stati\/[^/]+\/)<\/loc>/g)].map(m=>m[1]).sort();
say(stories.length>=3&&sitemap.includes('<loc>https://pozerkalam.space/stati/</loc>'),'раздел и статьи есть в карте сайта');
const titles=new Set(), descriptions=new Set();
for (const url of ['/','/metodika/','/avtoshkolam/','/pdd/','/vyezd-iz-karmana/','/stati/',...stories]) {
  const ctx=await br.newContext({viewport:{width:1440,height:900}}); const pg=await ctx.newPage();
  const r=await pg.goto(base+url,{waitUntil:'networkidle'});
  await pg.evaluate(()=>window.scrollTo(0,document.body.scrollHeight)); await pg.waitForTimeout(500);
  const m=await pg.evaluate(()=>({
    h1:document.querySelectorAll('h1').length,
    noAlt:[...document.images].filter(i=>!i.alt&&i.alt!=='' ).length,
    broken:[...document.images].filter(i=>!i.complete||i.naturalWidth===0).length,
    inlineScripts:[...document.querySelectorAll('script:not([src])')].filter(s=>s.type!=='application/ld+json').length,
  }));
  say(r.status()===200, `${url} → 200`);
  say(await pg.locator('footer.site a[href="/stati/"]').count()===1, `${url}: есть вход в статьи`);
  const canonical='https://pozerkalam.space'+url;
  say(await pg.locator('link[rel="canonical"]').getAttribute('href')===canonical && sitemap.includes('<loc>'+canonical+'</loc>'), `${url}: canonical совпадает с картой сайта`);
  if(url==='/vyezd-iz-karmana/'){
    const copy=await pg.locator('article').innerText();
    say(copy.includes('Volvo S80 указано')&&copy.includes('ПДД РФ сигнал'),'ссылки в разборе выезда отделены от текста');
  }
  if(url==='/stati/'||url==='/metodika/'){
    say(await pg.locator('main a[href="/vyezd-iz-karmana/"]').count()===1, `${url}: есть ссылка на выезд зимой`);
  }
  if(url.startsWith('/stati/')){
    const title=await pg.title(), description=await pg.locator('meta[name=description]').getAttribute('content');
    say(title&&description&&!titles.has(title)&&!descriptions.has(description), `${url}: уникальные title и description`);
    titles.add(title); descriptions.add(description);
    say(await pg.locator('meta[property="og:url"]').getAttribute('content')===canonical, `${url}: адрес страницы`);
    if(url==='/stati/'){
      const links=await pg.locator('main a.story').evaluateAll(nodes=>nodes.map(a=>a.pathname).sort());
      say(JSON.stringify(links)===JSON.stringify(stories),'все статьи из карты сайта доступны из раздела и наоборот');
    }else{
      const data=JSON.parse(await pg.locator('script[type="application/ld+json"]').textContent())['@graph'];
      say(data.some(item=>item['@type']==='Article'&&item.url===canonical)&&
        data.some(item=>item['@type']==='BreadcrumbList'&&item.itemListElement.at(-1).item===canonical), `${url}: разметка статьи и путь к ней`);
      say(await pg.locator('article a[href^="https://"]').count()>0, `${url}: есть источник`);
      say(!/\.[А-ЯЁ]|\sипамятка/.test(await pg.locator('article').innerText()), `${url}: пробелы между предложениями`);
    }
  }
  say(m.h1===1, `${url}: ровно один h1`);
  say(m.broken===0, `${url}: битых картинок нет`);
  say(m.noAlt===0, `${url}: alt у всех картинок`);
  if(url==='/metodika/'){
    const frames=await pg.locator('.turns img').evaluateAll(imgs=>imgs.map(img=>img.currentSrc));
    say(new Set(frames).size===2,'два разных кадра поворота влево');
    const hint=(await pg.locator('.cta-note').innerText()).replace(/\s+/g,' ');
    await pg.locator('.cta-row a').click();
    await pg.locator('[data-act="menu:levels"]').click();
    await pg.locator('[data-act="tab:yard"]').click();
    const cards=await pg.locator('.lvcard:visible').evaluateAll(nodes=>nodes.map(el=>({
      number:el.querySelector('.n').textContent, title:el.querySelector('.t').textContent
    })));
    for(const side of ['справа','слева']){
      const title='Параллельная парковка '+side;
      const card=cards.find(item=>item.title===title);
      say(card&&hint.includes('№ '+card.number+' «'+title+'»'),title+' — номер совпадает с меню «Двор»');
    }
  }
  await ctx.close();
}
await br.close(); srv.close();
console.log(fail? `\nПРОВАЛОВ: ${fail}` : '\nВСЁ ЗЕЛЁНОЕ');
process.exit(fail?1:0);
