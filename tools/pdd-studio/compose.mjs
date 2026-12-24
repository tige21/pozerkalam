import {catalog,templates} from './catalog.mjs';
import {arrange,layoutFor} from './layout.mjs';
import {recipes} from './recipes.mjs';

export const examples=[
  'Билет 38, вопрос 5',
  'Равнозначный перекрёсток. Справа грузовик, еду прямо',
  'Я на главной, справа синий грузовик. Еду прямо',
  'Закрытый переезд со шлагбаумом, старт за 35 м',
  'Скорость с прицепом на автомагистрали',
  'Вопрос: Какую педаль нажать для замедления в игре? | Варианты: Газ / Тормоз | Ответ: 2 | Разбор: Нажми тормоз или клавишу S.'
];

const rows=new Map(catalog.map(row=>[row.id,row]));
const normalize=s=>s.toLowerCase().replaceAll('ё','е').replace(/\s+/g,' ').trim();
const missing='Укажи номер, например «38/5», или опиши ситуацию подробнее.';
const spec={
  priority:'Откуда едут участники и у кого знаки приоритета?',
  signal:'Уточни сигнал и траектории всех участников.',
  lanes:'Укажи число полос, вид транспорта и направления.',
  turn:'Уточни начало и конец манёвра, знаки и разметку.',
  rail:'Уточни, есть ли шлагбаум, сигнал, стоп-линия и знаки.',
  speed:'Укажи тип дороги, вид машины и ограничения.',
  lights:'Уточни видимость, место и время суток.',
  sign:'Укажи номера знаков или разметки.',
  theory:'Для ответа нужна проверка по первоисточнику.',
  curb:'Уточни место остановки, разметку и знаки.'
};

function draft(type,title,reason){
  return {type,title,mode:'draft',note:reason+' '+spec[type]};
}

function fromRecipe(key){
  const found=recipes.get(key);
  return {...found,mode:found.scene?'drive':'card'};
}

export function byId(id){
  const [ticket,q]=id.split('/').map(Number);
  if(!/^\d{1,2}\/\d{1,2}$/.test(id) || ticket<1 || ticket>40 || q<1 || q>20)
    throw Error('Для АВМ укажи билет от 1 до 40 и вопрос от 1 до 20.');
  id=ticket+'/'+q;
  const row=rows.get(id);
  const title=row?.title || (ticket===9?'Перекрёсток у тупика':'Грузовик справа');
  const data=recipes.has(id)?{type:row?.type || 'priority',title,...fromRecipe(id)}:
    row?draft(row.type,row.title,row.detail+'. Проверенного разбора пока нет.'):
      draft('theory','Билет '+id,'Такого вопроса пока нет в каталоге.');
  return {...data,id,source:'https://pdd.ru/tickets/'+ticket+'/questions/'+q};
}

function custom(raw){
  const parts=raw.split(/\s*(?:\||\n)\s*/).filter(Boolean);
  const tag=normalize(parts[0]).match(/^билет\s*№?\s*(\d{1,2})\s*\/\s*(\d{1,2})$/);
  let origin;
  if(tag){
    origin=byId(tag[1]+'/'+tag[2]);
    parts.shift();
  }
  const keys=['вопрос','варианты','ответ','разбор','сцена'];
  const values=Object.create(null);
  for(const p of parts){
    const i=p.indexOf(':'),k=normalize(p.slice(0,i));
    if(i<0||!keys.includes(k)||values[k]) throw Error('Проверь поля «Вопрос», «Варианты», «Ответ», «Разбор».');
    values[k]=p.slice(i+1).trim();
  }
  const [question,options,right,why,setting]=keys.map(k=>values[k]);
  if(!question||!options||!right||!why) throw Error('Для своего билета заполни вопрос, варианты, номер ответа и разбор.');
  const answers=options.split('/').map(x=>x.trim());
  if(answers.length<2 || answers.length>5 || answers.some(a=>!a||a.length>180) ||
    new Set(answers.map(normalize)).size!==answers.length) throw Error('Нужно от двух до пяти разных вариантов до 180 символов.');
  if(!/^[1-5]$/.test(right) || Number(right)>answers.length) throw Error('Номер ответа должен указывать на один из вариантов.');
  const attached=setting?(/^\d{1,2}\/\d{1,2}$/.test(setting)?byId(setting):buildLevel(normalize(setting))):null;
  if(Object.hasOwn(values,'сцена') && !attached?.scene)
    throw Error('Для поля «Сцена» выбери шаблон с заездом.');
  return {type:attached?.type||origin?.type||'theory',mode:attached?'drive':'card',title:'Свой вопрос',
    question,answers,answer:Number(right)-1,why,rule:'Ответ автора',authored:true,
    ...(origin?{id:origin.id,source:origin.source}:{}),...(attached?{scene:attached.scene,driveWhy:attached.why}:{})};
}

const topics=[
  ['rail',/переезд|шлагбаум|рельс/],
  ['signal',/регулировщи|светофор|сигнал регулир/],
  ['turn',/разворот|поворот (?:на|в)|задн[а-я]* ход|выезд|налево|направо/],
  ['priority',/перекрест|грузовик|главн|уступ|приоритет/],
  ['lights',/поворотник|фар[ыау]|огн[ияи]|фонар|сигнал/],
  ['curb',/бордюр|обочин|останов|стоянк|парков/],
  ['lanes',/перестро|полос|обгон/],
  ['speed',/скорост|дистанц|тормож/],
  ['sign',/знак|разметк/]
];
function idea(s){
  const type=topics.find(([,test])=>test.test(s))?.[0] || 'theory';
  return draft(type,templates[type],type==='theory'?missing:'Сцену нельзя однозначно собрать по этому описанию.');
}

function buildLevel(s,legacy=false){
  const starts=Array.from(s.matchAll(/(?:старт(?:уй)?|начни|начало)\s*(?:за|с|от|:)?\s*(\d{1,3})\s*м(?:етр[аов]*)?(?![а-яa-z])/gu));
  const dist=Number(starts[0]?.[1] || 0);
  if(starts.length>1 || (starts.length && (dist<20 || dist>50))) throw Error('Укажи один старт за 20–50 м.');
  s=s.replace(starts[0]?.[0] || '','').replace(/[.,!?;«»:"—–-]/g,' ').replace(/\s+/g,' ').trim();
  const clean=s.replace(/^(?:(?:добавь|уровень|сделай|создай|пожалуйста|новый|сцену|заезд|построй|тренировка|тренировку|проезд|ситуацию|сгенерируй) *)+/,'').trim();
  if(!legacy){
    const choices=[
      ['car','priority','Автомобиль справа',/^равнозначный перекресток справа легковая( машина)?$/],
      ['stop','priority','Знак STOP',/^(?:знак )?(?:стоп|stop)(?: и стоп линия| со стоп линией)?$/],
      ['red','signal','Красный сигнал',/^(?:красный (?:сигнал |сигнал на )?светофор[ае]?|светофор красный)(?: и стоп линия)?$/],
      ['green','signal','Зелёный сигнал',/^(?:зеленый (?:сигнал |сигнал на )?светофор[ае]?|светофор зеленый)(?: и стоп линия)?$/],
      ['scooter','signal','Пешеход с самокатом',/^(?:пешеход с (?:электро)?самокатом|самокат на переходе|человек ведет самокат)(?: на переходе)?$/],
      ['ped','signal','Пешеходный переход',/^(?:пешеход на (?:нерегулируемом )?(?:переходе|зебре)|(?:нерегулируемый )?(?:пешеходный )?переход с пешеходом|зебра с пешеходом)$/]
    ];
    for(const [id,type,title,pattern] of choices){
      if(!pattern.test(clean))continue;
      const data=fromRecipe(id);
      return {...data,type,title,scene:{...data.scene,...(dist?{distance:dist}:{})}};
    }
  }
  const named=catalog.filter(r=>normalize(r.title)===clean && recipes.has(r.id));
  if(named.length===1)return byId(named[0].id);
  let key;
  const truck=/грузовик[а-я]* (?:едет |приближается |подъезжает )?справа|справа (?:[а-я]+ ){0,3}грузовик/.test(clean);
  const equal=/равнозначн|равноправн|без знаков/.test(clean);
  const main=/(?:я |еду |мы )(?:на|по) главной|^на главной (?:я|еду)|у меня главная|моя дорога главная|знак главная дорога/.test(clean);
  const dead=/тупик/.test(clean);
  const colour=clean.match(/син(?:ий|его)|красн(?:ый|ого)|оранжев(?:ый|ого)|зелен(?:ый|ого)/g)||[];
  const known=pattern=>clean.split(' ').every(word=>pattern.test(word));
  if(truck && (equal||main||dead)){
    const roadWords=/^(?:с|и|на|по|у|меня|моя|я|мы|еду|едем|едет|подъезжает|приближается|прямо|двигаюсь|перекрест[а-я]+|перед|грузовик[а-я]*|оранжевый|красный|синий|зеленый|справа|знак|знаком|знаков|тупик|равнозначн[а-я]+|равноправн[а-я]+|без|главная|главной|дорог[а-я]*)$/;
    if(!known(roadWords) || (main&&(equal||dead)) || (dead&&/без знаков/.test(clean)) ||
       /грузовик[а-я]* (едет )?(на|по) главной|справа на главной|грузовик.*грузовик|без знака|без грузовик/.test(clean) ||
       (clean.includes('главн')&&!main) || colour.length>1)return idea(clean);
    if(dist)throw Error('Для перекрёстка старт фиксирован. Расстояние меняется у переезда и при остановке.');
    key=main?'main':dead?'9/14':'35/14';
  } else if(/переезд|шлагбаум/.test(clean)){
    if(!known(/^(?:без|и|с|со|у|жд|ж|д|к|на|перед|остановка|железнодорожн[а-я]+|переезд[а-я]*|закрыт[а-я]*|шлагбаум[а-я]*|светофора)$/))return idea(clean);
    if(/без (?:шлагбаума (?:и )?(?:без )?светофора|светофора (?:и )?(?:без )?шлагбаума)/.test(clean) &&
       !/шлагбаумом|закрыт[а-я]* шлагбаум/.test(clean))key='27/16';
    else if(/со? (?:закрытым )?шлагбаумом|закрыт[а-я]* шлагбаум/.test(clean)&&!/без|светофор/.test(clean))key='24/16';
  } else if(/желт/.test(clean) && /прерывист|пунктир/.test(clean) &&
      known(/^(?:у|с|и|для|на|по|справа|кра[йяю]|дорог[а-я]*|останов[а-я]*|желт[а-я]+|прерывист[а-я]+|пунктир[а-я]*|лини[а-я]+|разметк[а-я]+|высадк[а-я]+|пассажир[а-я]*)$/)){
    key='38/5';
  }
  if(key){
    const c=fromRecipe(key);
    const scene={...c.scene};
    if(dist) scene.distance=dist;
    if(scene.kind==='cross') scene.color=colour[0]?.slice(0,3) || (key==='35/14'?'син':'ора');
    return {...c,scene,type:key==='main'?'priority':rows.get(key)?.type||'priority',title:key==='main'?'Главная дорога':byId(key).title};
  }
  if(dist)return idea(clean);
  if(/^(?:скорость |скорость автомобиля |скорость легковой |легковая )?с прицепом (?:на автомагистрали|за городом)$/.test(clean))
    return byId(clean.includes('магистрал')?'39/10':'5/10');
  return idea(clean);
}

export function compose(input,legacy=false){
  if(typeof input!=='string' || !input.trim()) throw Error(missing);
  if(input.length>1800) throw Error('Сократи запрос до 1800 символов.');
  const prompt=input.trim(), s=normalize(prompt);
  let result;
  if(!legacy && prompt.includes('|') && !/вопрос\s*:/i.test(prompt)){
    const [base,...extra]=prompt.split('|');
    const ticket=compose(base);
    if(!ticket.scene)throw Error('Сначала укажи шаблон заезда.');
    const items=layoutFor(ticket.scene).slice();
    for(const part of extra){
      const match=normalize(part).match(/^(конус|дерево|ограждение|автомобиль) (слева|справа) за (\d{1,2}) м$/);
      if(!match)throw Error('Пример объекта после | «конус слева за 10 м».');
      const kind=({конус:'cone',дерево:'tree',ограждение:'fence',автомобиль:'parked'})[match[1]];
      items.push({kind,u:match[2]==='слева'?-7:7,v:-Number(match[3])});
    }
    return arrange({...ticket,prompt},items);
  }
  if(/^вопрос\s*:/.test(s) || /[|\n]\s*вопрос\s*:/i.test(prompt)){
    result=custom(prompt);
  } else {
    const pair=s.match(/^(?:(?:покажи|хочу|добавь|дай|сделай|собери|открой|создай|пдд|рф|авм|abm|билет|билета|б\.?)\s*)*:?\s*№?\s*(\d{1,2})\s*(?:\/|[.,;: ]?\s*(?:вопрос|в\.?)\s*№?)\s*(\d{1,2})[.!?]?$/);
    if(pair)result=byId(pair[1]+'/'+pair[2]);
    else if(/билет|вопрос|№|\d\s*[/]/.test(s)) throw Error('Укажи одну пару без дополнительных условий, например «Билет 38, вопрос 5».');
    else result=buildLevel(s,legacy);
  }
  return {v:1,prompt,...result};
}

function sameData(a,b){
  if(a===b)return true;
  if(!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && sameData(a[k],b[k]));
}

export function records(input){
  if(!Array.isArray(input) || input.length>1500) throw Error('Ожидается список до 1500 билетов.');
  const result=new Map();
  input.forEach((value,i)=>{
    try{
      const data=restore(value);
      const id=data.v===2?JSON.stringify([data.prompt,data.scene.objects]):!data.authored && data.id?data.id:data.prompt;
      result.set(id,data);
    } catch(e){throw Error('Запись '+(i+1)+'. '+e.message);}
  });
  return [...result.values()];
}

export function restore(record){
  if(!record || ![1,2].includes(record.v)) throw Error('Версия билета не поддерживается.');
  let fresh=compose(record.prompt,record.v===1 && record.mode==='draft');
  if(record.v===2)fresh=arrange(fresh,record.scene?.objects);
  if(record.v===1 && record.mode==='card' && ['yard','give','nearZebra','dropRail'].includes(fresh.scene?.kind)){
    const old={...fresh,mode:'card'};
    delete old.scene;
    if(sameData(old,record))return fresh;
  }
  if(!sameData(fresh,record)) throw Error('Данные отличаются от запроса. Создай билет заново.');
  return fresh;
}
