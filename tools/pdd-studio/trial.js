function pddTrial(scene){
  const lane=LANE_W/2,side=LANE_W+0.6,postV=-15;
  const offset=pddProgress().attempts?.[pdd.lesson.id]&1?4:0;
  let sedan;
  function world(){
    const road=(a,b,tram=false)=>({a,b,lanes:1,tram,name:tram?'Лесная':'Садовая'});
    const b=cityWorld({stops:[],nodes:{X:{u:0,v:0}},roads:[
      road([0,-85],'X'),road('X',[0,125]),road([-75,0],'X',true),road('X',[75,0],true)
    ]});
    pddTrack(b,true);
    b.start={u:lane,v:-35,th:0};
    b.dec=b.dec.filter(d=>d.fill!==MARK_COL||!d.polys?.some(p=>p.length===3));
    b.obs=b.obs.filter(o=>o.kind!=='guide');
    b.city.props=b.city.props.filter(o=>o.v>25||o.v< -55);
    const tram=tramCar(-19-offset,-1.6,90,4+offset,2);
    const prop=(model,u,v)=>({kind:'pddProp',model,u,v,w:1,l:0.25,h:3.4,yaw:0,solid:false});
    pddSigns(b,scene.wait?[0,1]:[0,2],LANE_W,LANE_W+TRAM_HW,-postV);
    b.obs.push(tram,prop('blinker',side+2.35,-7.2));
    const y=TRAM_HW+lane,start=15+offset;
    if(scene.wait){
      const r=7.8,x=r-lane,arc=[];
      for(let i=0;i<=24;i++){
        const a=i*PI/48;
        arc.push({u:x-r*Math.sin(a),v:y-r*(1-Math.cos(a))});
      }
      arc.push({u:-lane,v:-75});
      sedan=actorCar(start,y,-90,[39,107,186],arc,3);
      sedan.blink='L';
      sedan.clearAt=start-x+PI*r/2+HALF_L;
      b.obs.push(sedan);
    }else{
      b.obs.push({...actorCar(start,y,-90,[220,114,42],[{u:10,v:y}],2),kind:'truck',l:7.2,w:2.44,h:3.01});
    }
    return b;
  }
  function emit({model,u,v}){
    const dark=[24,32,41],metal=[119,133,145];
    if(model==='blinker'){
      pushBox(u,1.5,v,0.055,1.5,0.055,0,metal);
      pushBox(u,2.7,v,0.26,0.67,0.14,0,dark);
      for(const i of [-1,0,1])pushBox(u,2.7+i*0.42,v-0.16,0.16,0.16,0.045,0,
        !i&&Math.cos(game.t*TAU)>0?[255,192,32]:[56,65,75],0.35,!i?MO.emit:null);
    }
  }
  const blocked=()=>sedan&&sedan.act.s<sedan.clearAt;
  const left=()=>-8-bodyPos().v-HALF_L;
  function pedal(){
    const brake=car.vel*car.vel/(2*CAR.brake)+Math.max(1.65,car.vel*0.42);
    return blocked()&&left()<=Math.max(brake,input.back?4.2:0)?'back':'fwd';
  }
  function guide(){
    const gas=MOB?'Газ справа':'Газ ↑ / W',brake=MOB?'Тормоз слева':'Тормоз ↓ / S';
    const key=pedal();
    pddHint(key==='back'?(car.vel>0.05?brake+' · остановись до перекрёстка':'Держи тормоз, пока машина не проедет'):
      gas+(blocked()?' · до перекрёстка '+pddMetres(left()):' · проезжай прямо'),key);
  }
  function fail(text){
    pdd.reasonText=text;
    pddFinish('route');
  }
  function move(dt){
    if(pdd.result)return;
    for(const o of level.actors){
      const a=o.act;
      a.s=Math.min(a.rt.len,a.s+dt*a.sp);
      trafPose(a.rt,a.s,o);
    }
    if(sedan&&!blocked())sedan.blink=null;
    level.vmax=5.05;
    input.left=input.right=false;
    stepCar(dt);
    car.spin+=car.vel*dt/CAR.wheelR;
    game.t+=dt;
    if(game.hits||COL_ST.touch)return fail('Касание. Проверь зазор.');
    if(blocked()){
      if(left()<0){
        pdd.hazard='Легковая справа ещё поворачивает';
        return fail('Дай легковой справа завершить поворот.');
      }
      if(input.back&&!car.vel)pdd.waited=true;
    }
    if(bodyPos().v-HALF_L>TRAM_HW+LANE_W)pddFinish('safe');
  }
  function camera(compare){
    if(compare)return setCam({x:-2,y:2.1,z:-23},{x:-3.3,y:1.65,z:-13},null,28);
    const eye={x:-0.8,y:4.7,z:-27};
    setCam(eye,{x:0,y:0.6,z:0},null,Math.atan(VP.h/VP.w*0.94)*360/PI);
  }
  const capture=()=>scene.wait?game.t>=5.5:left()<3;
  return {world,emit,camera,move,guide,left,pedal,capture,pilot:true};
}
