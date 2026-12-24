import {readFileSync,writeFileSync} from 'node:fs';
import {presets,arrange,layoutFor} from './pdd-studio/layout.mjs';
import {compose} from './pdd-studio/compose.mjs';
import {catalog,templates} from './pdd-studio/catalog.mjs';
import {routes} from './pdd-studio/routes.mjs';

const classic=process.argv.includes('--classic');
const first=[...(classic?[]:['11/15','12/15','38/13']),'32/8','38/5','34/12','29/12','24/16','27/16','1/5'];
const training={car:'Легковая справа',main:'Главная дорога',stop:'Знак STOP',ped:'Пешеход слева',scooter:'Пешеход с самокатом',red:'Красный сигнал',green:'Зелёный сигнал'};
const partial={
  '34/12':'Остановись перед переходом со своей стороны.',
  '29/12':'Выполни высадку до переезда.',
  ...Object.fromEntries(['34/13','36/13','37/6','33/9','8/9','16/2'].map(id=>[id,'Повтори манёвр на машине.'])),
  '5/2':'Разъезд на спуске.',
  '24/4':'Проедь по знаку Б.',
  '8/3':'Проверь действие знака Б.',
  '36/4':'Подъедь к парковке.',
  '17/3':'Проедь один из участков.',
  '37/8':'Отработай один вариант перестроения.',
  '40/10':'Отработай положение на дороге.',
  '28/5':'Отработай выбор полосы.',
  '18/14':'Отработай один из разъездов.'
};
const idFor=row=>presets.find(p=>p.prompt===row.id)?.id||'b'+row.ticket+'q'+row.question;
const topics=['priority','curb','rail','signal','turn','lanes','sign','speed','lights','theory'].map(type=>{
  const rows=catalog.filter(c=>c.type===type).sort((a,b)=>Number(first.includes(b.id))-Number(first.includes(a.id)));
  return [templates[type],rows.map(r=>[idFor(r),r.title,r.id,...(type==='theory'?[1]:[])])];
});
const order=[...first,...topics.flatMap(([,rows])=>rows.map(r=>r[2])).filter(id=>!first.includes(id))];
function validateDecision(source,scene,answers,answer){
  const {mode,map,choices,solution,actions,outcome}=scene;
  const valid=i=>Number.isInteger(i)&&i>=0&&i<choices.length;
  if(!['drive','map','act'].includes(mode)||!outcome||typeof outcome!=='string'||outcome.length>90||
    !Array.isArray(choices)||choices.length<2||new Set(choices).size!==choices.length||
    choices.some(s=>!s||typeof s!=='string')||!valid(solution))throw Error('Неверный тип задания '+source);
  if(mode==='map'?(!Array.isArray(map)||map.length!==answers.length||!map.some(valid)||
    Array.from(map).some(i=>i!==null&&!valid(i))||map[answer]!=null&&map[answer]!==solution):map!==undefined)
    throw Error('Неполная карта ответов '+source);
  if(actions&&(!Array.isArray(actions)||actions.length!==choices.length||new Set(actions).size!==actions.length||
    Array.from(actions).some(a=>!(typeof a==='string'&&a||Number.isInteger(a)&&a&&Math.abs(a)<=scene.lanes))))
    throw Error('Неверный список действий '+source);
}
function guesses(source,answers){
  if(source!=='38/13')return;
  const ids=new Map([['Проеду первым','first'],['Только машину ДПС','dps'],['Обе машины','both']]);
  const keys=answers.map(a=>ids.get(a));
  if(keys.length!==ids.size||new Set(keys).size!==ids.size||keys.some(k=>!k))throw Error('Неверный прогноз '+source);
  return keys;
}
function build(source){
  const row=catalog.find(c=>c.id===source);
  const preset=presets.find(p=>row?p.prompt===source:p.id===source);
  const id=row?idFor(row):source;
  const draft=compose(preset?.prompt||source);
  const {question,answers,answer,why,rule}=draft;
  const scene=routes[source]?{...routes[source],kind:'route',source}:
    draft.scene?arrange(draft,layoutFor(draft.scene)).scene:undefined;
  if(!question || !answers[answer] || !why || !rule || !!scene===(row?.type==='theory'))throw Error(source);
  if(scene?.kind==='route'){
    validateDecision(source,scene,answers,answer);
    if(!classic&&first.slice(0,2).includes(source)){
      delete scene.mode;
      delete scene.outcome;
    }
  }
  const title=row?'Билет № '+source.replace('/',' · Вопрос '):'Тренировка · '+training[id];
  return {id,title,question,answers,answer,why,rule,scene,partial:partial[source],guesses:guesses(source,answers)};
}
const all=order.map(build),free=all.slice(0,2),paid=all.slice(2),extras=Object.keys(training).map(build);
if(order.length!==100||new Set(order).size!==100||new Set([...all,...extras].map(q=>q.id)).size!==107||
   all.filter(q=>q.partial&&q.scene).length!==17||extras.length!==7||all.filter(q=>q.scene).length!==87||free.map(q=>q.id).join()!==(classic?'yard,curb':'b11q15,b12q15'))throw Error('Неверный состав серии');
const index=new URL('../index.html',import.meta.url);
const html=readFileSync(index,'utf8');
const inline=value=>JSON.stringify(value).replaceAll('<','\\u003c');
const line='const PDD_TRIAL='+inline(free)+',PDD_TOPICS='+inline(topics)+',PDD_TRAIN='+inline(Object.entries(training))+',PDD_FIRST='+inline(all.slice(0,first.length).map(q=>q.id))+';';
const source=name=>readFileSync(new URL('./pdd-studio/'+name+'.js',import.meta.url),'utf8').trimEnd();
const course=source('course');
const engine=classic?course.replace('function pddBuild','function pddTrial'):source('trial');
const updated=html.replace(/^const PDD_TRIAL=.*;$/m,()=>line)
  .replace(/^function pdd(?:Build|Trial)\([^]*?^\}$/m,()=>engine);
if(!updated.includes(line)||!updated.includes(engine))throw Error('Не найдены билеты или движок');
if(process.argv.includes('--html')){
  const variant=process.argv.includes('--generic-offer')?updated.replace("const PDD_OFFER='ticket'","const PDD_OFFER='generic'"):updated;
  process.stdout.write(variant);
}else if(classic){
  if(!process.argv.includes('--pack'))throw Error('Для сравнения выбери --html или --pack');
}else if(process.argv.includes('--write'))writeFileSync(index,updated);
else if(html!==updated)throw Error('Обнови билеты через node tools/pdd-series.mjs --write');
if(process.argv.includes('--json'))process.stdout.write(JSON.stringify(paid));
if(process.argv.includes('--pack')){
  process.stdout.write('(()=>{\n'+course+'\n'+source('route')+'\nreturn {version:4,items:'+inline(paid)+',extras:'+inline(extras)+',course:pddBuild,route:pddRoute,positions:pddPositions}})()');
}
