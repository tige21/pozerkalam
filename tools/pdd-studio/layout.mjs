import size from './dimensions.mjs';

const laneCentre=size.lane/2,front=size.length/2;
const minStart=16+front,maxStart=50+front;
const edge=size.lane-size.width/2-0.18;
const car=['car',13.8,laneCentre];
const scenes={
  yard:['32/8',laneCentre,['sidewalk',0,-6.5],car,['ped',-4,-4.4],['rider',5.5,-5.7]],
  give:['1/5',laneCentre,['triangles',laneCentre,-6],car],
  nearZebra:['34/12',edge,['zebra',0,1.8],['cone',size.lane+0.4,-3]],
  dropRail:['29/12',edge,['cone',size.lane+0.4,0],['cone',size.lane+0.4,-5],['rail',size.lane+0.45,30]]
};

export const presets=[
  ...Object.entries(scenes).map(([id,[prompt]])=>({id,name:'Билет '+prompt,prompt})),
  {id:'dead',name:'Перекрёсток · тупик',prompt:'9/14'},
  {id:'equal',name:'Перекрёсток · равнозначный',prompt:'35/14'},
  {id:'main',name:'Перекрёсток · главная дорога',prompt:'Я на главной, справа синий грузовик. Еду прямо'},
  {id:'car',name:'Перекрёсток · легковая справа',prompt:'Равнозначный перекрёсток, справа легковая'},
  {id:'red',name:'Светофор · красный',prompt:'Красный светофор'},
  {id:'green',name:'Светофор · зелёный',prompt:'Зелёный светофор'},
  {id:'stop',name:'Знак STOP · стоп-линия',prompt:'Знак стоп и стоп-линия'},
  {id:'scooter',name:'Переход · пешеход с самокатом',prompt:'Пешеход с самокатом'},
  {id:'ped',name:'Переход · пешеход слева',prompt:'Пешеход на переходе'},
  {id:'curb',name:'Остановка · жёлтый пунктир',prompt:'38/5'},
  {id:'gate',name:'Переезд · шлагбаум',prompt:'24/16'},
  {id:'rail',name:'Переезд · без шлагбаума',prompt:'27/16'}
];

export const additions={cone:'Конус',parked:'Автомобиль',tree:'Дерево',fence:'Ограждение'};
export const names={...additions,sidewalk:'Тротуар',triangles:'Уступи дорогу',rider:'Самокат',start:'Твоя машина',truck:'Грузовик',car:'Легковая справа',
  main:'Главная дорога',dead:'Тупик',yield:'Уступи дорогу',line:'Стоп-линия',stop:'Знак STOP',
  green:'Зелёный сигнал',red:'Красный сигнал',ped:'Пешеход',zebra:'Переход',
  curb:'Зона высадки',gate:'Шлагбаум и рельсы',rail:'Рельсы'};

export function presetOf(scene){
  if(scene.scooter)return 'scooter';
  if(scene.kind==='cross')return scene.vehicle||scene.sign;
  if(scene.kind==='rail')return scene.min===5?'gate':'rail';
  return scene.kind;
}

export function junction(scene){
  return ['cross','red','green','stop','give','yard'].includes(scene.kind);
}

function defaults(scene){
  const key=presetOf(scene);
  const items=[];
  const put=(kind,u,v)=>items.push({kind,u,v});
  const gap=scene.distance||26;
  if(scenes[key]){
    const [,u,...parts]=scenes[key];
    put('start',u,parts[0][2]-gap-front);
    for(const obj of parts)put(...obj);
  }else if(scene.kind==='cross'){
    put('start',laneCentre,-21);
    put(scene.vehicle||'truck',13.8,laneCentre);
    if(scene.sign!=='equal')put(scene.sign,4.15,-10);
    if(scene.sign==='main')put('yield',5.8,4.15);
  }else if(junction(scene)){
    put('start',laneCentre,-gap-6-front);
    put('line',laneCentre,-6);
    put(key,4.35,-6);
  }else if(scene.kind==='ped'){
    put('start',laneCentre,-gap-front);
    put('zebra',0,0);
    put('ped',-3,0);
  }else{
    put('start',key==='curb'?size.lane-size.width/2-0.18:laneCentre,-gap-front);
    put(key,key==='curb'?size.lane+0.4:size.lane+0.45,0);
  }
  return items;
}

export function layoutFor(scene){
  return scene.objects||defaults(scene);
}

export function limits(scene,items,i){
  const {kind,u,v}=items[i];
  const anchor=items[1].v;
  if(kind==='start'){
    const end=scene.kind==='cross'?0:anchor;
    return [u,u,Math.max(-59,end-maxStart),end-(scene.kind==='cross'?17:minStart)];
  }
  if(scenes[scene.kind]){
    const fixed=defaults(scene)[i];
    if(fixed)return [fixed.u,fixed.u,fixed.v,fixed.v];
  }
  if(kind==='truck'||kind==='car')return [10,23,v,v];
  if(kind==='yield')return [5,14,v,v];
  if(['dead','main'].includes(kind))return [u,u,Math.max(-15,items[0].v+6),-6];
  if(kind==='ped')return [-3.25,-1,v,v];
  if(['line','stop','red','green'].includes(kind))return [u,u,Math.max(-14,items[0].v+minStart),Math.min(-5,items[0].v+maxStart)];
  if(Object.hasOwn(additions,kind))return [-23,23,-52,11];
  return [u,u,Math.max(-14,items[0].v+minStart),Math.min(9,items[0].v+maxStart)];
}

const bound=(n,min,max)=>Math.max(min,Math.min(max,n));
export function moveObject(scene,items,i,u,v){
  const next=items.map(o=>({...o}));
  const o=next[i];
  const [a,b,c,d]=limits(scene,items,i);
  o.u=bound(Math.round(u*2)/2,a,b);
  o.v=bound(Math.round(v*2)/2,c,d);
  if(['red','green','stop'].includes(scene.kind) && (i===1 || i===2))next[1].v=next[2].v=o.v;
  if(o.kind==='zebra')next[2].v=o.v;
  return next;
}

const radius={tree:1,parked:2.4,fence:1.3,cone:0.35};
function checkProps(scene,items,first){
  for(let i=first;i<items.length;i++){
    const o=items[i],r=radius[o.kind];
    if(Math.abs(o.u)<size.lane+0.1+r || (junction(scene)&&Math.abs(o.v)<size.lane+0.1+r))
      throw Error('Поставь объект за краем дороги. Полоса нужна для проезда.');
    if(scene.kind==='rail' && Math.abs(o.v-items[1].v-(scene.min===5?4:0))<r+2.5)
      throw Error('Оставь место для рельсов.');
    if(items.some((p,j)=>j<i && Math.hypot(p.u-o.u,p.v-o.v)<r+(radius[p.kind]||0.8)))
      throw Error('Здесь уже есть объект. Раздвинь их на карте.');
  }
}

export function arrange(ticket,items){
  if(ticket.mode!=='drive'||!ticket.scene)throw Error('Для практики нужен шаблон заезда.');
  const base=defaults(ticket.scene);
  if(!Array.isArray(items)||items.length<base.length||items.length>base.length+24)
    throw Error('Проверь состав карты. Дополнительно можно поставить до 24 объектов.');
  const objects=items.map(({kind,u,v},i)=>{
    if(!Number.isFinite(u)||!Number.isFinite(v)||
       (i<base.length?kind!==base[i].kind:!Object.hasOwn(additions,kind)))throw Error('Проверь объекты карты.');
    return {kind,u,v};
  });
  const scene={...ticket.scene,objects};
  for(const [i,o] of objects.entries()){
    const [a,b,c,d]=limits(scene,objects,i);
    const fixed=base[i];
    if(o.u<a-1e-8 || o.u>b+1e-8 || o.v<c-1e-8 || o.v>d+1e-8 ||
       (a===b && o.u!==fixed.u) || (['truck','car','yield'].includes(o.kind) && o.v!==fixed.v))
      throw Error('Объект вне допустимой зоны карты.');
  }
  if(['stop','red','green','ped'].includes(scene.kind) && objects[1].v!==objects[2].v)
    throw Error('Связанные объекты должны стоять рядом.');
  if(scene.kind==='cross' && objects[2] && objects[2].v<objects[0].v+6)throw Error('Оставь знак в поле зрения.');
  checkProps(scene,objects,base.length);
  return {...ticket,v:2,scene};
}
