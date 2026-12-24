import {roadQuestions} from './questions-road.mjs';
import {rulesQuestions} from './questions-rules.mjs';
import {routes} from './routes.mjs';

const laws={
  "priority": "https://www.consultant.ru/document/cons_doc_LAW_2709/f813c443e749db7b760a9fb7729a4e4ccdb2f3ea/",
  "ped": "https://www.consultant.ru/document/cons_doc_LAW_2709/7c45508e360f5b7b8ae1443d73feb01f52a6199d/",
  "cross": "https://www.consultant.ru/document/cons_doc_LAW_2709/74cbe820904f4f8ce76047ddbd81d14c8b953d3e/",
  "stop": "https://www.consultant.ru/document/cons_doc_LAW_2709/59ded54942baa2143676e12b31244b0cb7ada00d/",
  "line": "https://www.consultant.ru/document/cons_doc_LAW_2709/8b4d779e30a40c4f48df8edd7c7d2e1a12e91d77/",
  "special": "https://www.consultant.ru/document/cons_doc_LAW_2709/367c97a177672081a40df5256f7b2150d8ff81c6/",
  "sign": "https://www.consultant.ru/document/cons_doc_LAW_2709/cfcce287ebd89cee09dc5b780337286c556b0978/",
  "position": "https://www.consultant.ru/document/cons_doc_LAW_2709/d08dbb6ef3956314fd36b1d54a9393598f057acf/",
  "overtake": "https://www.consultant.ru/document/cons_doc_LAW_2709/00933a31260a2f952961558c8915b2304c0d37a5/",
  "towing": "https://www.consultant.ru/document/cons_doc_LAW_2709/882fa5c9619bb53e0aedce5214dbc06abd8a5a12/",
  "signal": "https://www.consultant.ru/document/cons_doc_LAW_2709/4b7a10a56ed37080fc96999db5f3db6f3aa58cc6/",
  "turn": "https://www.consultant.ru/document/cons_doc_LAW_2709/2fdfa8559de67744dab415a31c1f987bc016016b/",
  "speed": "https://www.consultant.ru/document/cons_doc_LAW_2709/803907f6876a655f77995888208488d4bfccf247/",
  "light": "https://www.consultant.ru/document/cons_doc_LAW_2709/97740763b8b2b6482c476391e6a2f5fff4204809/",
  "rail": "https://www.consultant.ru/document/cons_doc_LAW_2709/30652b56dc31f25e043cecc891a1b6c6d342b564/"
};

export const recipes=new Map();

function add(id,ref,question,correct,other,why,scene){
  const [chapter,...numbers]=ref.split(' ');
  const rule=numbers.join(' ');
  const choices=[correct,...other.split('|')];
  const sourceIndex={'32/8':2,'38/5':0,'34/12':2,'29/12':3,'24/16':1,'27/16':1,'1/5':1};
  const answer=sourceIndex[id]??Array.from(id).reduce((n,c)=>n+c.charCodeAt(0),0)%choices.length;
  const answers=choices.slice();
  answers.splice(answer,0,...answers.splice(0,1));
  if(!laws[chapter] || recipes.has(id)) throw Error(id);
  recipes.set(id,{question,answers,answer,rule,link:laws[chapter],why,...(scene?{scene}:{})});
}

add('car','cross ПДД 13.11','Перекрёсток равнозначный. Ты едешь прямо. Справа к пересечению подъезжает легковая машина. Кто едет первым?','Машина справа','Я','Если пути пересекаются, уступи автомобилю справа.',{kind:'cross',sign:'equal',vehicle:'car'});
add('red','signal ПДД 6.2 и 6.13','Впереди красный сигнал и стоп-линия. Где остановишься?','Перед стоп-линией','На перекрёстке|За линией, у края дороги','Остановись перед линией. Когда загорится зелёный, убедись, что путь свободен.',{kind:'red'});
add('green','signal ПДД 6.2 и 13.8','Основной сигнал зелёный, перекрёсток свободен. Нужно остановиться перед стоп-линией?','Нет, могу ехать прямо','Да, линия требует остановки всегда','На зелёный можно продолжить движение. Проверь, что остальные участники закончили проезд и переход.',{kind:'green'});
add('stop','priority Знак 2.5','На пустом перекрёстке установлен знак STOP и нанесена стоп-линия. Можно проехать без остановки?','Нет, остановлюсь перед линией','Да, если никого нет','Полностью остановись перед стоп-линией. Убедись, что путь свободен, и продолжай движение.',{kind:'stop'});
add('scooter','ped ПДД 1.2 и 14.1','Человек спешился и ведёт электросамокат по нерегулируемому переходу. Ваши пути пересекаются. Как поступите?','Уступлю ему дорогу','Проеду первым','Человек ведёт самокат пешком. Уступи ему дорогу как пешеходу.',{kind:'ped',scooter:true});
add('ped','ped ПДД 14.1','Пешеход уже идёт по нерегулируемому переходу слева направо. Ваши пути пересекаются. Как проедешь?','Дам ему пройти','Ускорюсь и проеду перед ним','Уступи пешеходу. В этом упражнении дождись, пока он освободит твою полосу.',{kind:'ped'});

add('38/5','line Разметка 1.10','Справа жёлтая прерывистая линия. Других ограничений нет. Можно остановиться здесь, чтобы высадить пассажира?','Да, можно','Только на тротуаре|Только если нет помех автобусам|Нет','Жёлтый пунктир запрещает стоянку. Остановиться для высадки можно.',{kind:'curb',distance:20});
add('9/14','cross ПДД 13.11','Едешь прямо. Справа грузовик, на обочине знак «Тупик». Кто проедет первым?','Грузовик','Я','«Тупик» показывает, куда ведёт дорога. На равнозначном перекрёстке пропусти грузовик справа.',{kind:'cross',sign:'dead'});
add('35/14','cross ПДД 13.11','Две равнозначные дороги. Справа приближается грузовик. Как проедешь прямо?','Уступлю машине справа','Поеду первым|Уступлю, потому что грузовик на главной','Главной дороги здесь нет. Уступи тому, кто подъезжает справа.',{kind:'cross',sign:'equal'});
add('main','cross ПДД 13.9','Ты едешь прямо по главной. Грузовик справа на второстепенной. У кого преимущество?','У меня','У грузовика','Сначала сравни знаки. Грузовик подъезжает со второстепенной и уступает.',{kind:'cross',sign:'main'});

for(const [id,object,min] of [['27/16','Ни светофора, ни шлагбаума нет. Сколько метров оставить до ближайшего рельса?',10],['24/16','Шлагбаум закрыт. Сколько метров как минимум оставить до него?',5]]){
  add(id,'rail ПДД 15.4','Проезд запрещён. Стоп-линии, знаков 6.16 и 2.5 нет. '+object,min===5?'Не ближе 5 м до шлагбаума':'10 м',min===5?'У шлагбаума|За 10 м до рельса':'5 м|15 м|20 м',
    min===5?'Отсчитай минимум 5 м до шлагбаума. Остановиться раньше можно.':'Ориентир здесь первый рельс. Оставь до него не меньше 10 м.',{kind:'rail',min});
}

add('32/8','turn ПДД 8.3','Выезжаешь со двора. По дороге движутся автомобиль, пешеход и человек на электросамокате. Чей путь нужно оставить свободным?','Всех троих','Только маршрутных машин|Только машины','При выезде со двора уступи всем троим, в том числе человеку на электросамокате.',{kind:'yard'});
add('1/5','line Знак 2.4 и разметка 1.13','Вам налево. Где остановиться, чтобы уступить легковому автомобилю?','Перед перекрёстком у треугольников','У знака|На перекрёстке перед пунктиром|В любом месте','Треугольники указывают место остановки, если нужно уступить. Пропусти машину и поверни налево.',{kind:'give'});
add('34/12','stop ПДД 12.1 и 12.4','В городе на двухполосной улице А и В встали в 3 м перед переходом каждый со своей стороны, Б сразу за ним. Кто нарушил?','А и В','Только А|А и Б|Все трое','У каждой стороны своё направление. Перед зеброй оставь 5 м или больше. Сразу за ней остановка разрешена.',{kind:'nearZebra',min:5});
add('29/12','stop ПДД 12.4 и 12.5','А высаживает пассажира за 30 м до переезда, Б сразу за переездом. Оба на обочине. Кто нарушил правила остановки?','Никто','Оба|Только А|Только Б','На самом переезде остановка запрещена. Ограничение в 50 м по обе стороны касается стоянки.',{kind:'dropRail'});
for(const group of [roadQuestions,rulesQuestions]){
  for(const [id,[question,answers,answer,rule,why,link]] of Object.entries(group)){
    if(recipes.has(id))throw Error('Повтор вопроса '+id);
    const route=routes[id];
    recipes.set(id,{question,answers,answer,rule,why,link:link||'https://www.consultant.ru/document/cons_doc_LAW_2709/',
      ...(route?{scene:{...route,kind:'route',source:id}}:{})});
  }
}
