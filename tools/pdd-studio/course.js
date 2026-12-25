function pddBuild(scene,originalWorld=pddWorld,originalMove=pddJunctionMove){
  const colors={'син':[42,102,188],'кра':[207,54,49],'ора':[240,117,22],'зел':[19,143,96]};

  const yard=scene.kind==='yard',give=scene.kind==='give',zebra=scene.kind==='nearZebra';
  const drop=scene.kind==='dropRail';
  const rail=()=>scene.kind==='rail';
  const cross=()=>scene.kind==='cross';
  const control=()=>['stop','green','red'].includes(scene.kind);
  const marker=()=>scene.objects[1].v;
  const left=()=>marker()-bodyPos().v-HALF_L;
  const red=()=>scene.kind==='red' && game.t<7;
  const walking=()=>level.actors[0].u<LANE_W+(scene.scooter?0.65:0);

  function road(){
    if(yard){
      const b=cityWorld({stops:[],nodes:{X:{u:0,v:0}},roads:[
        {a:[0,-72],b:'X',lanes:1,name:'Двор'},
        {a:[-60,0],b:'X',lanes:1,name:'Лесная'},
        {a:'X',b:[60,0],lanes:1,name:'Лесная'}]});
      b.obs=b.obs.filter(o=>o.kind!=='guide'&&o.kind!=='bld');
      for(const x of [-5,5])b.obs.push(hedge(x,-26,0.6,20,0.85));
      for(const u of [-12,11]){
        const house={kind:'bld',u,v:19,w:20,l:9,h:8,yaw:0,style:'brick',floors:3,shop:false,col:[201,182,156]};
        facPick(house);
        b.obs.push(house);
      }
      return b;
    }
    if(!give&&!control()&&!cross())return pddStraight();
    const b=originalWorld({main:'b',dead:'a',equal:'q'}[scene.sign]||'q');
    b.obs=b.obs.filter(o=>o.kind!=='truck'&&o.kind!=='sign');
    return b;
  }

  function place(b,{kind,u,v}){
    switch(kind){
      case 'start':b.start={u,v,th:0};break;
      case 'truck':case 'car':{
        const color=colors[scene.color]||(scene.sign==='equal'?[59,131,187]:[240,117,22]);
        const o=actorCar(u,v,-90,color,[{u:-38,v}],2.35);
        if(kind==='truck')Object.assign(o,{kind,l:7.2,w:2.44,h:3.01,flatbed:scene.sign==='equal'});
        b.obs.push(o);
        break;
      }
      case 'main':case 'stop':case 'dead':case 'yield':
        b.obs.push(sign(kind==='dead'?'deadRight':kind,u,v,kind==='yield'?PI/2:PI));
        break;
      case 'red':case 'green':
        for(const z of [v,7])b.obs.push({...trafficLight(u,z,PI),pddLight:scene.kind});
        break;
      case 'line':stoplineDec(b.dec,u,v+0.2,0,LANE_W);break;
      case 'zebra':
        zebraDec(b.dec,u,v,0,2*LANE_W);
        b.obs.push(sign('ped',4.25,v-1.8,PI),sign('ped',-4.25,v+1.8,0));
        break;
      case 'ped':b.obs.push({...pedActor([{u,v},{u:4.7,v}],0.98,null,0,yard?5:0),scooter:scene.scooter});break;
      case 'rider':b.obs.push({...pedActor([{u,v},{u:-9,v}],2.2,null,0,2),scooter:true,riding:true});break;
      case 'sidewalk':b.dec.push(stripe(u,v+1.5,12,3,'#b3b0a7',0));break;
      case 'triangles':
        for(let i=-2;i<=2;i++){
          const x=u+i*0.62;
          b.dec.push({pts:[{u:x,v},{u:x-0.26,v:v+0.9},{u:x+0.26,v:v+0.9}],fill:'#fff'});
        }
        b.obs.push(sign('yield',4.2,v,PI));
        break;
      case 'rail':case 'gate':pddRails(b,u,v,kind==='gate');break;
      case 'curb':
        for(const mark of b.dec)if(mark.polys)mark.polys=mark.polys.filter(p=>!p.every(q=>q.u>LANE_W-0.38));
        for(let z=-68;z<=45;z+=3)b.dec.push(stripe(LANE_W-0.18,z,0.22,1.55,'#ffd12d',0));
        for(const z of [v-5,v])b.obs.push(cone(u,z));
        break;
      case 'cone':b.obs.push(cone(u,v));break;
      case 'parked':b.obs.push(pcar(u,v,u<0?180:0,[130,146,162]));break;
      case 'tree':b.city.props.push({kind:'prop',m:'tree-a',u,v,yaw:0,s:1,leaf:[98,148,62],solid:'tree'});break;
      case 'fence':b.obs.push(hedge(u,v,0.45,2.5,0.85));break;
      default:throw Error('Неизвестный объект');
    }
  }

  function world(){
    const b=road();
    b.city.props=b.city.props.filter(o=>o.v>10 || o.v< -60);
    for(const obj of scene.objects)place(b,obj);
    if(scene.sign==='main'||scene.kind==='stop')
      pddSigns(b,scene.kind==='stop'?[1,3]:[0,2],LANE_W,LANE_W,10);
    return b;
  }
  function stop(result){
    if(!pdd.lesson||bodyPos().v-scene.objects[0].v>=5)return pddFinish(result);
    const target=zebra?'перехода':scene.min===5?'шлагбаума':'рельса';
    const distances=[3,5,10];
    const choices=distances.map(m=>m+' м до '+target);
    releaseControls();
    pdd.engine.choose=n=>{
      if(distances[n]===scene.min)return pddFinish(result);
      pdd.hazard='Минимум '+scene.min+' м до '+target;
      pdd.reasonText='Ты остановился с запасом. За минимальное расстояние принял '+distances[n]+' м.';
      pddFinish('boundary');
    };
    pddControls({choices});
  }
  const zoneLength=drop?marker()-scene.objects[2].v:5;
  const railGap=drop?scene.objects[3].v-marker():0;
  function gapText(gap){
    if(gap<=0)return '0 м';
    return gap<0.005?'меньше 1 см':gap<0.1?Math.round(gap*100)+' см':pddMetres(gap);
  }
  function coneInfo(d){
    if(pdd.rolled&&!car.vel&&d>zoneLength)return 'До ближнего конуса '+gapText(d-zoneLength);
    return (d<=zoneLength?'В зоне · до':'До')+' дальнего конуса '+gapText(d);
  }
  function info(){
    if(!drop)return;
    const d=left();
    return coneInfo(d)+' · до рельса '+pddMetres(d+railGap);
  }
  function finishZone(result,d){
    if(drop){
      const gap=Math.abs(d);
      const size=gapText(gap);
      pdd.reasonText=result==='late'?'Бампер за дальним конусом · '+size:
        gap<=0.0001?'Остановился у дальнего конуса.':'До дальнего конуса осталось '+size+'.';
      pdd.zoneDetail='Учебная зона высадки между конусами. От дальнего конуса до первого рельса '+railGap+' м.';
    }
    pddFinish(result);
  }
  function guide(){
    if(pdd.engine?.choose)return pddHint('Остановился с запасом. Какой минимум здесь нужен?');
    const how=MOB?'Газ справа · тормоз слева':'Газ ↑ / W · тормоз ↓ / S';
    const d=left(),speed=car.vel;
    const stopDistance=speed*speed/(2*CAR.brake);
    const braking=stopDistance+speed*0.36;
    const slow=braking+2.5;
    let cue,hold=false;
    if(yard||give){
      hold=!pdd.ready && (d<=braking+4 || input.back);
      cue=pdd.ready?'Путь свободен. Нажми газ':(yard?'Уступи всем у выезда':'Уступи до треугольников')+' · '+(hold?'держи тормоз':'подъезжай плавно');
    }else if(zebra){
      hold=d-6.8<=braking+4 || (input.back&&pdd.rolled);
      cue='До перехода '+pddMetres(d-1.8)+' · '+(hold?'Тормози':'оставь минимум 5 м');
    }else if(cross()){
      hold=level.city.crossing.yield&&!pddClear();
      cue=!level.city.crossing.yield?'Ты на главной. Проверь путь и проезжай':
        hold?'Держи тормоз, пропусти машину справа':'Путь свободен. Нажми газ';
    }else if(control()){
      const wait=red() || (scene.kind==='stop'&&!pdd.stopped);
      hold=wait && (d<=slow || (input.back && speed>0) || (red()&&pdd.rolled&&!speed));
      cue=wait?(red()?'Красный':'STOP')+' · до линии '+pddMetres(d)+'. '+(hold?'Тормози':'Подъезжай к линии'):
        (scene.kind==='stop'?'Остановка выполнена':'Зелёный')+'. Проверь путь и проезжай';
    }else if(scene.kind==='ped'){
      hold=walking();
      cue=hold?'Держи тормоз до конца перехода':'Полоса свободна. Нажми газ';
    }else{
      const brakeAt=(drop||scene.kind==='curb')?Math.min(slow,stopDistance+4.9):slow;
      hold=d-(scene.min||0)<=brakeAt || (input.back&&speed>0);
      if(drop)return pddHint((hold?'Тормози':'Встань между конусами')+' · '+coneInfo(d),hold?'back':'fwd');
      cue=rail()?'До '+(scene.min===5?'шлагбаума':'рельса')+' '+pddMetres(d):'Остановись между конусами';
      cue+=hold?' · тормози':' · подъезжай плавно';
    }
    pddHint(cue+' · '+how,hold?'back':'fwd');
  }
  function move(dt){
    if(pdd.engine?.choose)return;
    if(cross())return originalMove(dt);
    if(yard||give){
      for(const o of level.actors){
        const a=o.act;
        if(a.ped){
          if(!a.done)pedTick(o,a,dt);
          else a.v=0;
        }else{
          a.s=Math.min(a.rt.len,a.s+dt*a.sp);
          trafPose(a.rt,a.s,o);
        }
      }
      pdd.ready=level.actors.every(o=>o.act.ped?(o.riding?o.u< -1:o.u>LANE_W+0.3):o.u+o.hl<0);
    }
    if(scene.kind==='ped'){
      const o=level.actors[0];
      if(!o.act.done)pedTick(o,o.act,dt);
      else o.act.v=0;
    }
    stepCar(dt);
    car.spin+=car.vel*dt/CAR.wheelR;
    game.t+=dt;
    const distance=left();
    if(car.vel>0.01)pdd.rolled=true;
    if(yard||give){
      if(distance<0&&!pdd.ready)return pddFinish(yard?'early':'line');
      if(yard?distance< -2:bodyPos().v-HALF_L>LANE_W)return pddFinish('safe');
    }else if(zebra){
      if(distance<6.8-0.0001)return pddFinish('close');
      if(pdd.rolled&&!car.vel)return stop('safe');
    }else if(control()){
      if(scene.kind==='stop' && pdd.rolled && car.vel===0 && distance>=0 && distance<=4)pdd.stopped=true;
      if(distance<0 && red())return pddFinish('red');
      if(distance<0 && scene.kind==='stop' && !pdd.stopped)return pddFinish('missed');
      if(bodyPos().v-HALF_L>LANE_W)return pddFinish('safe');
    }else if(scene.kind==='ped'){
      if(distance<1.8 && walking())return pddFinish('ped');
      if(distance< -1.8-CAR.length)return pddFinish('safe');
    }else{
      if(distance<(scene.min||0)-0.0001)return rail()?pddFinish('close'):finishZone('late',distance);
      if(!pdd.rolled || car.vel!==0)return;
      if(rail())stop('rail');
      else if(distance<=zoneLength)finishZone('zone',distance);
    }
  }
  function caption(){
    if(zebra)return 'До края перехода осталось '+pddMetres(left()-1.8);
    if(rail())return 'До '+(scene.min===5?'шлагбаума':'рельса')+' осталось '+pddMetres(left());
    if(drop)return pdd.reasonText;
    if(yard)return 'Перед выездом со двора ты пропустил всех троих';
    if(scene.kind==='curb')return 'Ты остановился у жёлтой линии между конусами';
    if(scene.kind==='ped')return 'Ты дождался, пока пешеход освободит полосу';
    if(control())return scene.kind==='stop'?'Полная остановка перед линией STOP':'Ты пересёк линию на зелёный';
    return 'Ты проехал перекрёсток без помех машине справа';
  }
  function capture(){
    return left()<=(yard?10:drop||zebra||rail()?17:9);
  }
  return {world,guide,move,left,info,caption,capture};
}
