import {catalog,templates} from './catalog.mjs';
import {compose,examples,records,byId} from './compose.mjs';
import {arrange,layoutFor,presets,presetOf} from './layout.mjs';
import {mapEditor} from './map.mjs';

const $=id=>document.getElementById(id);
const modes={drive:'С заездом',card:'Карточка',draft:'Черновик'};
const debug=new URLSearchParams(location.search).get('debug')==='1';
const log=(event,count)=>{if(debug)console.info('[билеты]',event,count);};
const key='studio:v1';
const engine=()=>$('game').contentWindow.studio;
const topic=d=>d.scene?.kind==='ped'?'Пешеходный переход':templates[d.type];
const index=catalog.map(r=>({...r,mode:byId(r.id).mode}));
let current,forecast,saved=[],section='create',broken=false;
const ready=presets.map(p=>compose(p.prompt));
let pending=null;
const openMap=mapEditor(data=>{
  if(data.prompt!==current.prompt){
    $('prompt').value=data.prompt;
    $('preset').value=presetOf(data.scene);
    $('author').open=false;
    pending=null;
    setAuthor(data);
  }
  note('');
  render(data);
  log('карта',data.scene.objects.length);
});
const playable=()=>current.scene.kind==='route'?current.scene:{...current.scene,objects:layoutFor(current.scene)};
function node(tag,text,cls){
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function link(text,url){
  const a=node('a',text);
  a.target='_blank';
  a.rel='noopener noreferrer';
  a.href=url;
  return a;
}
function button(text,run,cls){
  const b=node('button',text,cls);
  b.type='button';
  b.onclick=run;
  return b;
}
function note(text){$('notice').textContent=text;}
function message(text){$('warning').hidden=!text;$('warning').textContent=text;}
function loadSaved(){
  try{
    saved=records(JSON.parse(localStorage.getItem(key)||'[]'));
  }catch{
    broken=true;
    $('fileStatus').textContent='Не удалось прочитать билеты. Исходные данные сохранены. Проверь хранилище браузера.';
  }
  $('amount').textContent=saved.length;
}
function persist(list){
  if(broken) throw Error('Хранилище недоступно. Проверь сохранённые данные браузера.');
  const valid=records(list);
  try{localStorage.setItem(key,JSON.stringify(valid));}
  catch{throw Error('Браузер не сохранил билет. Проверь доступ к хранилищу и свободное место.');}
  saved=valid;
  $('amount').textContent=saved.length;
  log('сохранения',saved.length);
}
function save(){
  if(!current)return;
  try{
    const before=saved.length;
    persist([...saved,current]);
    note(before===saved.length?'Уже есть в «Моих билетах».':'Сохранено в «Моих билетах» в этом браузере.');
  }catch(e){note(e.message);}
}
function picture(){
  if(!current?.scene || !$('photo') || !engine())return;
  try{
    $('photo').src=engine().photo(playable());
    log('кадр',current.scene.kind);
  }catch{
    $('photo').hidden=true;
    note('Не удалось показать панораму. Проверь версию игры.');
  }
}
function label(data){
  if(!data.id)return data.title;
  return (data.authored?'Свой · ':'')+'Билет № '+data.id.replace('/',' · Вопрос ');
}

function render(data){
  current=data;
  forecast=null;
  const meta=node('div',undefined,'meta');
  meta.append(node('span',label(data)),node('span',modes[data.mode],'badge '+data.mode));
  const box=node('div',undefined,'inside');
  $('ticket').replaceChildren(meta);
  if(data.scene){
    const photo=node('img');
    photo.id='photo';
    photo.alt=(presets.find(p=>p.id===presetOf(data.scene))?.name||data.title)+'. Вид с места водителя';
    $('ticket').append(photo);
    picture();
  }
  $('ticket').append(box);
  const links=$('reference');
  links.replaceChildren();
  if(data.source)links.append(link('Исходный вопрос ↗',data.source));
  links.append(node('span',data.authored?'Авторский билет':topic(data)));
  if(data.authored)note('Проверь свой ответ и соответствие сцены вопросу перед использованием.');
  $('save').textContent=data.scene?'Сохранить уровень':'Сохранить черновик';
  $('save').disabled=false;
  if(!data.scene){
    const attach=button('Подобрать шаблон для практики',()=>{
      $('preset').focus();
      $('preset').scrollIntoView({block:'center'});
      pending=data;
      message('Выбери шаблон. Сверь исходный вопрос с картой и нажми «Применить к карте».');
    });
    attach.id='attach';
    links.append(attach);
  }
  if(data.mode==='draft'){
    box.append(node('h2',data.title),node('p',data.note),node('p','Заполни варианты и разбор по источнику. Можно сохранить черновик и вернуться позже.'));
    const b=button('Написать свой вопрос',()=>{
      $('prompt').value=(data.id?'Билет '+data.id+' | ':'')+'Вопрос: '+data.title+'? | Варианты: Первый / Второй | Ответ:  | Разбор: ';
      $('prompt').dispatchEvent(new Event('input'));
      $('prompt').focus();
    });
    const edit=node('p');edit.append(b);box.append(edit);
    return;
  }
  const opts=node('div',undefined,'answers');
  box.append(node('h2',data.question),opts);
  data.answers.forEach((text,i)=>{
    const b=button('',()=>{
      if(!data.authored)forecast=i;
      const ok=data.answer===i;
      for(const option of opts.children)option.disabled=true;
      b.classList.add(ok?'good':'bad');
      opts.children[data.answer].classList.add('good');
      const result=node('div',undefined,'result');
      result.append(node('strong',ok?'Верно':'Верный вариант '+(data.answer+1)),node('p',data.why));
      result.append(data.link?link(data.rule+' ↗',data.link):node('small',data.rule+'. Проверь перед использованием.'));
      if(data.extra)result.append(link('Дополнение ↗',data.extra));
      box.insertBefore(result,$('drive'));
      $('reference').replaceChildren(button('Ответить ещё раз',()=>{render(data);$('ticket').scrollIntoView({block:'nearest'});}));
      ($('drive')||result).scrollIntoView({block:'nearest'});
      log('ответ',ok);
    },'choice');
    b.append(node('b',String(i+1)),document.createTextNode(text));
    opts.append(b);
  });
  if(data.scene){
    const go=button('Проехать самому',start,'primary');
    go.id='drive';
    box.append(go);
  }
}

function dirty(){
  pending=null;
  $('workspace').hidden=true;
  $('preset').value='';
  current=null;
  message('');
  note('');
  $('save').disabled=true;
  $('foot').hidden=true;
  const p=node('div',undefined,'inside');
  p.append(node('h2','Новый запрос'),node('p','Нажми «Собрать заезд», чтобы проверить запрос.'));
  $('ticket').replaceChildren(p);
}
function setAuthor(data){
  $('question').value=data.question||data.title+'?';
  $('answers').value=data.answers?.join(' / ')||'';
  $('correct').value=Number.isInteger(data.answer)?data.answer+1:'';
  $('reason').value=data.why||'';
  $('authorStatus').textContent='';
}
function show(data,focus=true){
  $('prompt').value=data.prompt;
  $('prompt').rows=data.prompt.length>70?3:1;
  message('');
  note('');
  pending=null;
  const editable=data.scene&&data.scene.kind!=='route';
  $('workspace').hidden=!editable;
  $('preset').value=data.scene?presetOf(data.scene):'';
  $('foot').hidden=false;
  $('author').open=false;
  if(editable){
    openMap(data);
    setAuthor(data);
  }
  render(data);
  log('собрано',data.mode);
  if(focus && innerWidth<=780)$('ticket').scrollIntoView({block:'start'});
}
function make(prompt,focus=true){
  $('prompt').value=prompt;
  try{show(compose(prompt),focus);}
  catch(e){dirty();message(e.message);}
}
function library(){
  if(section==='browse')return [...ready,...saved.filter(d=>d.scene&&!ready.some(r=>r.prompt===d.prompt&&d.v===1))];
  return section==='allQuestions'?index:saved.slice().reverse();
}
function fillList(){
  const top=section==='allQuestions';
  const base=library();
  const search=$('search').value.toLowerCase().replaceAll('ё','е').trim();
  const items=base.filter(r=>(!$('type').value||$('type').value===r.type) &&
    (!$('mode').value||$('mode').value===r.mode) &&
    [r.id,topic(r),r.detail,r.title,r.prompt].join(' ').toLowerCase().replaceAll('ё','е').includes(search));
  $('count').textContent=items.length?'Показано '+items.length+' из '+base.length:
    base.length?'Совпадений нет. Измени запрос или фильтр.':'Здесь появятся сохранённые билеты.';
  const all=items.map(d=>{
    const row=button('',()=>{
      view('create');
      show(top?compose(d.id):d);
    },'entry');
    const info=node('span',d.authored?d.question:d.title);
    const variant=d.v===2?' · '+d.scene.objects.length+' объектов · старт '+Math.abs(d.scene.objects[0].v).toFixed(1)+' м':'';
    info.append(node('small',(d.detail||(d.scene?presets.find(p=>p.id===presetOf(d.scene))?.name||d.title:d.prompt))+variant));
    row.append(node('strong',d.id||'Свой'),info,node('em',top?d.rate+'% ошибок':d.v===2?'Моя карта':''),node('span',modes[d.mode],'badge '+d.mode));
    return row;
  });
  $('list').replaceChildren(...all);
}
function view(id){
  section=id;
  for(const button of document.querySelectorAll('nav button')){
    if(button.id===id)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  const create=id==='create',top=id==='allQuestions',mine=id==='mine';
  $('editor').hidden=!create;
  $('library').hidden=create;
  window.scrollTo(0,0);
  if(create)return;
  $('heading').textContent=top?'План · 100 сложных вопросов':mine?'Мои билеты':'Готовые заезды';
  if(top){
    $('caption').replaceChildren('Ошибки пользователей ',link('ПДД Билет ↗','https://pddticket.ru/abm/100-slozhnyh/'),'. 87 вопросов с заездом и 13 разборов без руля.');
  }else $('caption').textContent=mine?'Сохранены в этом браузере. Для переноса скачай JSON.':'Открой вопрос и сразу садись за руль. Здесь также появятся твои уровни с картой.';
  if(!broken)$('fileStatus').textContent='';
  $('files').hidden=!mine;
  $('export').disabled=!saved.length;
  $('stats').hidden=!top;
  $('mode').hidden=id==='browse';
  const base=library();
  for(const opt of Array.from($('type').options).slice(1)){
    const count=base.filter(t=>t.type===opt.value).length;
    opt.textContent=templates[opt.value]+' · '+count;
    opt.hidden=!count;
  }
  $('search').value=$('mode').value=$('type').value='';
  fillList();
}

function leave(){
  $('finish').hidden=true;
  engine()?.reset();
  document.body.classList.remove('playing');
  document.querySelector('main').inert=false;
  document.querySelector('header').inert=false;
  $('player').inert=true;
  $('player').setAttribute('aria-hidden','true');
  $('drive')?.focus();
}
function finish(result,distance){
  const messages={
    pause:['Заезд прерван','Начни заново, когда будешь готов.'],
    route:['Ошибка манёвра',current.scene.fail],
    safe:['Проехал безопасно',current.driveWhy||current.why],
    cut:[current.scene.vehicle?'Помешал машине справа':'Помешал грузовику','Затормози раньше и дай машине справа освободить путь.'],
    touch:['Касание с машиной справа','Следи за расстоянием до кузова.'],
    early:['Нужно было уступить',current.why],
    line:['Пересёк разметку',current.why],
    red:['Проехал на красный','Передняя часть машины пересекла стоп-линию до зелёного. Попробуй затормозить раньше.'],
    missed:['Проезд без остановки','Полностью остановись перед линией. Учебная зона охватывает последние четыре метра до неё.'],
    ped:['Помешал пешеходу','В этой тренировке дождись, пока пешеход освободит твою полосу.'],
    zone:['Остановился в зоне','Передняя часть машины между ориентирами. Конусы отмечают учебную цель.'],
    late:['Проехал учебную зону','Попробуй начать торможение раньше. Граница задания отмечена конусами.'],
    rail:['Расстояние выдержано','До ориентира '+distance.toFixed(2)+' м. '+current.why],
    close:['Слишком близко','Пересёк границу '+current.scene.min+' м. Начни торможение раньше.']
  };
  const [title,why]=messages[result]||messages.pause;
  $('finish').hidden=false;
  $('outcome').textContent=title;
  $('explain').textContent=why;
  $('outcome').focus();
  log('конец',result);
}
function start(){
  if(!engine() || !current?.scene){note('Движок ещё не загрузился. Повтори через секунду.');return;}
  $('finish').hidden=true;
  $('driveTitle').textContent=label(current);
  $('player').inert=false;
  $('player').setAttribute('aria-hidden','false');
  document.body.classList.add('playing');
  document.querySelector('main').inert=true;
  document.querySelector('header').inert=true;
  try{
    $('game').focus();
    engine().start(playable(),finish,forecast);
    log('заезд',current.scene.kind);
  }catch{leave();note('Не удалось запустить заезд. Проверь версию прототипа.');}
}
function download(){
  const url=URL.createObjectURL(new Blob([JSON.stringify(saved,null,2)],{type:'application/json'}));
  const a=node('a');
  a.href=url;
  a.download='pdd.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
async function upload(){
  const file=$('import').files[0];
  if(!file)return;
  try{
    if(file.size>5000000) throw Error('Файл больше 5 МБ.');
    const incoming=records(JSON.parse(await file.text()));
    const before=saved.length;
    persist([...saved,...incoming]);
    view('mine');
    $('fileStatus').textContent='Добавлено '+(saved.length-before)+'. Повторы объединены.';
  }catch(e){$('fileStatus').textContent=e instanceof SyntaxError?'Проверь формат JSON.':e.message;}
  $('import').value='';
}

loadSaved();
for(const id of ['create','browse','allQuestions','mine'])$(id).onclick=()=>view(id);
$('form').onsubmit=e=>{
  e.preventDefault();
  if(current?.v===2 && current.prompt===$('prompt').value){
    $('ticket').scrollIntoView({block:'nearest'});
    note('Карта готова. Нажми «Проехать самому».');
  }else make($('prompt').value);
};
$('prompt').oninput=dirty;
$('prompt').onkeydown=e=>{
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))$('form').requestSubmit();
};
for(const preset of presets)$('preset').add(new Option(preset.name,preset.id));
$('preset').onchange=()=>{
  const preset=presets.find(p=>p.id===$('preset').value);
  const from=pending;
  make(preset.prompt,false);
  if(from){
    pending=from;
    setAuthor(from);
    $('author').open=true;
    $('authorStatus').textContent='Сверь условия и ответ с картой. Пока показан вопрос шаблона.';
    $('question').focus();
  }
};
$('applyQuestion').onclick=()=>{
  try{
    const id=pending?pending.id:current.id;
    const fields=['question','answers','correct','reason'].map(id=>$(id).value.trim());
    if(fields.some(t=>/[|\n]/.test(t)))throw Error('Убери разделитель | и переводы строк из полей.');
    const [q,a,c,r]=fields;
    const setting=(!current.authored&&current.id?current.id:null)||current.prompt.match(/(?:^|[|\n])\s*сцена\s*:\s*([^|\n]+)/i)?.[1]||current.prompt.split('|')[0].trim();
    const text=(id?'Билет '+id+' | ':'')+'Вопрос: '+q+' | Варианты: '+a+' | Ответ: '+c+' | Разбор: '+r+' | Сцена: '+setting;
    const data=compose(text);
    if(!data.scene)throw Error('Выбери шаблон.');
    show(arrange(data,layoutFor(current.scene)));
  }catch(e){$('authorStatus').textContent=e.message;}
};
for(const example of [examples[1],examples[2],examples[3],'Красный светофор, старт за 35 м','Пешеход на переходе | конус слева за 10 м']){
  $('examples').append(button(example,()=>make(example)));
}
for(const [k,v] of Object.entries(templates)){
  $('type').add(new Option(v+' · '+index.filter(r=>r.type===k).length,k));
}
for(const [mode,title] of Object.entries({drive:'С заездом',card:'Только карточка',draft:'Черновики'})){
  const b=button('',()=>{$('mode').value=mode;fillList();});
  b.append(node('b',index.filter(t=>t.mode===mode).length),title);
  $('stats').append(b);
}
$('save').onclick=save;
$('mode').onchange=$('type').onchange=$('search').oninput=fillList;
$('export').onclick=download;
$('pick').onclick=()=>$('import').click();
$('import').onchange=upload;
for(const b of document.querySelectorAll('#panel button'))b.onpointerdown=e=>e.preventDefault();
$('retry').onclick=$('once').onclick=start;
$('back').onclick=$('exit').onclick=leave;
$('game').onload=picture;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && document.body.classList.contains('playing'))leave();
});
make($('prompt').value,false);
