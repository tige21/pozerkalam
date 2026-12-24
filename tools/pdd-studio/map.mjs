import size from './dimensions.mjs';
import {additions,arrange,junction,layoutFor,limits,moveObject,names,presets} from './layout.mjs';
import {compose} from './compose.mjs';

const ruleObjects={
  stop:'Знак STOP',red:'Красный светофор',green:'Зелёный светофор',ped:'Пешеход и переход',
  car:'Легковая справа',equal:'Грузовик справа',main:'Знак главной дороги',dead:'Знак тупика',
  gate:'Шлагбаум',rail:'Пути без шлагбаума',curb:'Зона высадки'
};

const $=id=>document.getElementById(id);
const art={
  cone:'<rect x="-9" y="6" width="18" height="4" rx="1" fill="#33454b"/><path d="M-7 6 -2 -10H2L7 6" fill="#f97324"/><path d="M-5 0H5" stroke="white" stroke-width="3"/>',
  tree:'<circle r="13" fill="#558764"/><circle cx="-3" cy="-3" r="10" fill="#80af6b"/><circle cx="-5" cy="-6" r="5" fill="#9cc681"/>',
  fence:'<rect x="-5" y="-13" width="10" height="26" rx="4" fill="#386654"/><path d="M-1 -9V9" stroke="#719766" stroke-width="4"/>',
  main:'<path d="M0 -13 13 0 0 13 -13 0Z" fill="#ffcf4a" stroke="white" stroke-width="3"/>',
  yield:'<path d="M-11 -7H11L0 12Z" fill="white" stroke="#d04434" stroke-width="4"/>',
  dead:'<rect x="-11" y="-11" width="22" height="22" rx="3" fill="#2f71bb" stroke="white" stroke-width="2"/><path d="M0 8V-6" stroke="white" stroke-width="4"/><path d="M-7 -5H7" stroke="white" stroke-width="6"/><path d="M-6 -5H6" stroke="#ec5040" stroke-width="4"/>',
  stop:'<path d="M-5 -12H5L12 -5V5L5 12H-5L-12 5V-5Z" fill="#cf4035" stroke="white" stroke-width="2"/><text fill="white" y="3" font-size="8" text-anchor="middle" font-weight="750">STOP</text>',
  ped:'<circle cy="-10" r="4" fill="#543823"/><path d="M-6 10 0 0 7 11" stroke="#233d5b" stroke-width="5" fill="none"/><rect x="-5" y="-6" width="10" height="11" rx="3" fill="#ffb434"/>'
};
function vehicle(kind,scene,k){
  const truck=kind==='truck';
  const color=kind==='start'?'#9aee85':kind==='parked'?'#b8c5d1':
    ({син:'#5299e7',зел:'#2abb83',кра:'#ef6852',ора:'#ff9943'})[scene.color]||(scene.sign==='equal'?'#5299e7':'#ff9943');
  const angle=truck||kind==='car'?-90:0;
  const scale=Math.max(.68,k/10);
  const scaleX=truck?scale:size.width*scale/1.8,scaleY=truck?scale:size.length*scale/4.4;
  return '<g transform="rotate('+angle+') scale('+scaleX+' '+scaleY+')">'+
    (truck?'<rect x="-12" y="-36" width="24" height="72" rx="4" fill="#354455"/><rect x="-12" y="-36" width="24" height="20" rx="4" fill="'+color+'"/><path d="M-10 -30H10" stroke="#364a56" stroke-width="5"/><rect x="-11" y="-12" width="22" height="47" rx="2" fill="#ccd6da"/><path d="M-6 -9V32M0 -9V32M6 -9V32" stroke="#a1b3bb" stroke-width="2"/>':
    '<rect x="-9" y="-22" width="18" height="44" rx="6" fill="'+color+'" stroke="#2f494b"/><rect x="-8" y="-13" width="16" height="28" rx="4" fill="#293d4b"/><rect x="-6" y="-6" width="12" height="16" rx="3" fill="'+color+'"/>')+'</g>';
}
function icon(o,scene,k){
  if(art[o.kind])return art[o.kind];
  const w=k*size.lane;
  switch(o.kind){
    case 'sidewalk':return '<rect x="-90" y="-28" width="180" height="28" fill="#cdc9bc"/>';
    case 'triangles':return '<path d="M-15 0h8l-4 9Zm11 0h8l-4 9Zm11 0h8l-4 9Z" fill="white"/>';
    case 'rider':return art.ped+'<path d="M-10 12H9V0" fill="none" stroke="#adf33a" stroke-width="3"/>';
    case 'green':case 'red':return '<rect x="-9" y="-22" width="18" height="44" rx="6" fill="#1e3037"/><circle cy="-13" r="5" fill="'+(o.kind==='red'?'#ff5747':'#596566')+'"/><circle r="5" fill="#596566"/><circle cy="13" r="5" fill="'+(o.kind==='green'?'#69f182':'#596566')+'"/>';
    case 'line':return '<rect x="'+(-w/2)+'" y="-4" width="'+w+'" height="4" fill="white"/>';
    case 'zebra':return '<path d="M-'+w+' 0H'+w+'" stroke="white" stroke-width="'+(k*3.6)+'" stroke-dasharray="'+k*.46+' '+k*.39+'"/>';
    case 'curb':return '<path d="M0 0V'+(k*5)+'" stroke="#ffdc50" stroke-width="5"/>'+art.cone+'<g transform="translate(0 '+(k*5)+')">'+art.cone+'</g>';
    case 'rail':case 'gate':return '<g transform="translate(0 '+(o.kind==='gate'?-4*k:0)+')"><path d="M-900 -8H900" stroke="#776453" stroke-width="30" stroke-dasharray="4 5"/><path d="M-900 -16H900M-900 0H900" stroke="#455058" stroke-width="4"/></g>'+(o.kind==='gate'?'<path d="M0 0H-'+w+'" stroke="white" stroke-width="6"/><path d="M0 0H-'+w+'" stroke="#e45141" stroke-dasharray="7 7" stroke-width="6"/>':'');
    default:return vehicle(o.kind,scene,k);
  }
}
function camera(items){
  const north=Math.max(10,...items.map(o=>o.v+5)),south=Math.min(-25,...items.map(o=>o.v-5));
  const k=Math.min(10,354/(north-south));
  return {k,mid:177+(north+south)*k/2};
}
function picture(scene,items,selected,{k,mid}){
  const x=u=>270+u*k,y=v=>mid-v*k,w=size.lane*k;
  const start=items[0],end=items[1],cross=junction(scene);
  let svg='<defs><pattern id="grid" width="'+k*2+'" height="'+k*2+'" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#9dbca6"/></pattern></defs><rect width="540" height="354" fill="#dceadd"/><rect width="540" height="354" fill="url(#grid)"/>';
  for(const [color,border] of [['#bdccbf',8],['#f5f2e8',5],['#64717a',0]]){
    svg+='<path d="M270 0V354'+(cross?'M0 '+mid+'H540':'')+'" stroke="'+color+'" stroke-width="'+(2*w+border*2)+'"/>';
  }
  svg+='<path d="M270 0V354'+(cross?'M0 '+mid+'H540':'')+'" stroke="#f0f3ef" stroke-width="1.5" stroke-dasharray="10 9"/>';
  if(cross)svg+='<rect x="'+(270-w)+'" y="'+(mid-w)+'" width="'+(2*w)+'" height="'+(2*w)+'" fill="#64717a"/>';
  if(scene.kind==='curb')svg+='<path d="M'+x(size.lane-0.18)+' 0V354" stroke="#ffdb39" stroke-width="3" stroke-dasharray="12 10"/>';
  const dest=cross||scene.kind==='ped'?22:y(end.v)+(scene.min||2)*k;
  svg+='<path d="M'+x(start.u)+' '+y(start.v)+'V'+dest+'" stroke="#baf583" stroke-width="3" stroke-dasharray="6 6"/><path d="M-6 6L0 0 6 6" transform="translate('+x(start.u)+' '+dest+')" fill="none" stroke="#baf583" stroke-width="3"/>';
  if(scene.kind==='cross')svg+='<path d="M'+x(end.u)+' '+y(end.v)+'H'+x(-7)+'l7 -5m-7 5 7 5" fill="none" stroke="#f8dbc0" stroke-width="2" stroke-dasharray="6 5"/>';
  svg+='<g transform="translate(19 323)" fill="#325546"><path d="M0 0v5h'+k*5+'v-5" stroke="#325546" fill="none" stroke-width="2"/><text x="0" y="-6" font-size="12">5 м</text></g>';
  for(const [i,o] of items.entries()){
    svg+='<g transform="translate('+x(o.u)+' '+y(o.v)+')" data-i="'+i+'" data-kind="'+o.kind+'" aria-label="'+names[o.kind]+'"><title>'+names[o.kind]+'</title>';
    if(i===selected)svg+='<circle r="22" fill="#f3fff033" stroke="#fff" stroke-width="4"/><circle r="22" stroke="#006848" stroke-width="2" fill="none"/>';
    svg+=icon(o,scene,k)+'<circle r="16" fill="transparent"/></g>';
  }
  return svg;
}

export function mapEditor(onChange){
  const map=$('map'),hint=text=>{$('mapHint').textContent=text;};
  let ticket,items,selected=0,history=[],add='',drag,cam;
  function refresh(){
    if(!ticket)return;
    const o=items[selected];
    cam=camera(items);
    map.innerHTML=picture(ticket.scene,items,selected,cam);
    $('selected').replaceChildren(...items.map((p,i)=>new Option(names[p.kind],i,false,i===selected)));
    $('undo').disabled=!history.length;
    $('remove').hidden=!Object.hasOwn(additions,o.kind);
    const [a,b,c,d]=limits(ticket.scene,items,selected);
    const horizontal=a!==b && c===d;
    const n=horizontal?o.u:o.v;
    $('measure').textContent=(n>0?'+':'')+(Math.round(n*10)/10)+' м';
    $('less').disabled=n<=(horizontal?a:c);
    $('more').disabled=n>=(horizontal?b:d);
    for(const b of $('palette').children)b.setAttribute('aria-pressed',String(b.value===add));
    $('ruleObject').value=Object.hasOwn(ruleObjects,add)?add:'';
    map.classList.toggle('placing',!!add);
    if($('ruleObject').value){
      hint('Нажми на карте. Новый объект заменит условие и вопрос. Расстановку можно отменить.');
      return;
    }
    hint(add?'Нажми на свободное место рядом с дорогой. Повторный выбор отменяет добавление.':
      horizontal?'Перетащи по горизонтали или измени положение кнопками.':'Перетащи объект или нажми на карте. Ноль на шкале соответствует центру дороги.');
  }
  function apply(next,i,base=ticket){
    try{
      const changed=arrange(base,next);
      if(base!==ticket || JSON.stringify(items)!==JSON.stringify(next)){
        history.push({ticket,selected});
        if(history.length>60)history.shift();
        ticket=changed;
        items=layoutFor(ticket.scene);
        onChange(ticket);
      }
      selected=i;
      add='';
      refresh();
    }catch(e){refresh();hint(e.message);}
  }
  function placeRule(u,v){
    const base=compose(presets.find(p=>p.id===add).prompt);
    const objects=layoutFor(base.scene);
    const index=['red','green','stop','dead','main'].includes(add)?2:1;
    const next=moveObject(base.scene,objects,index,u,v);
    const extras=items.filter(o=>Object.hasOwn(additions,o.kind));
    apply([...next,...extras],index,base);
  }
  function select(i){selected=i;add='';refresh();}
  function nudge(du,dv){
    const o=items[selected];
    apply(moveObject(ticket.scene,items,selected,o.u+du,o.v+dv),selected);
  }
  function step(n){
    const [a,b,c,d]=limits(ticket.scene,items,selected);
    const horizontal=a!==b&&c===d;
    nudge(horizontal?n:0,horizontal?0:n);
  }
  function at(e){
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(map.getScreenCTM().inverse());
    return [(p.x-270)/cam.k,(cam.mid-p.y)/cam.k];
  }
  map.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0)return;
    const i=e.target.closest('[data-i]')?.dataset.i;
    if(add){
      const [u,v]=at(e);
      if(Object.hasOwn(ruleObjects,add)){placeRule(u,v);return;}
      apply([...items,{kind:add,u:Math.round(u*2)/2,v:Math.round(v*2)/2}],items.length);
      return;
    }
    if(i===undefined){
      apply(moveObject(ticket.scene,items,selected,...at(e)),selected);
      return;
    }
    select(Number(i));
    map.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,from:at(e)};
  };
  function dragged(e){
    const [u,v]=at(e),o=items[selected];
    return moveObject(ticket.scene,items,selected,o.u+u-drag.from[0],o.v+v-drag.from[1]);
  }
  map.onpointermove=e=>{
    if(drag?.id===e.pointerId)map.innerHTML=picture(ticket.scene,dragged(e),selected,cam);
  };
  map.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return;
    const [u,v]=at(e);
    const next=Math.hypot(u-drag.from[0],v-drag.from[1])>.25?dragged(e):items;
    drag=null;
    apply(next,selected);
  };
  map.onlostpointercapture=map.onpointercancel=()=>{if(drag){drag=null;refresh();}};
  map.onkeydown=e=>{
    const change={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
    if(change){e.preventDefault();nudge(...change);}
    if(e.key==='Escape')select(selected);
    if(e.key==='Delete'&&!$('remove').hidden)$('remove').click();
  };
  $('less').onclick=()=>step(-1);
  $('more').onclick=()=>step(1);
  $('selected').onchange=e=>select(Number(e.target.value));
  $('remove').onclick=()=>apply(items.filter((o,i)=>i!==selected),0);
  $('undo').onclick=()=>{
    if(!history.length)return;
    ({ticket,selected}=history.pop());
    items=layoutFor(ticket.scene);
    select(selected);
    onChange(ticket);
  };
  $('resetMap').onclick=()=>apply(layoutFor({...ticket.scene,objects:null}),0);
  for(const [kind,name] of Object.entries(ruleObjects))$('ruleObject').add(new Option(name,kind));
  $('ruleObject').onchange=e=>{add=e.target.value;refresh();};
  for(const [kind,name] of Object.entries(additions)){
    const b=document.createElement('button');
    b.value=kind;
    b.id='add'+kind[0].toUpperCase()+kind.slice(1);
    b.textContent='+ '+name;
    b.onclick=()=>{add=add===kind?'':kind;refresh();};
    $('palette').append(b);
  }
  return data=>{
    ticket=data;
    drag=null;
    history=[];
    items=layoutFor(ticket.scene);
    select(0);
  };
}
