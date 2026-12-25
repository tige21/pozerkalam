function pddRoute(scene){
  const pilot=scene.source==='38/13'&&pdd?.lesson?.scene===scene;
  const {turn,traffic,weather,lanes,limit,sign:pic,tram,controller}=scene;
  const direct=scene.mode==='drive';
  const timing=scene.family===4&&!scene.wait;
  const second=!!(pdd?.lesson?.scene===scene&&pddProgress().attempts?.[pdd.lesson.id]&1);
  const changed=timing&&second;
  const junctionTram=tram==='right'&&controller==='sideArm';
  const view=junctionTram?{fpFov:37,fpYaw:rad(10)}:undefined;
  const crossRails=scene.tracks==='across',branch=scene.tracks==='branch';
  const rails=branch||scene.tracks==='straight';
  const axis=rails?TRAM_HW:0, edge=axis+lanes*LANE_W;
  const lane=n=>axis+(n-0.5)*LANE_W;
  const reverse=turn==='reverse',yard=turn==='yard',curb=turn==='curb';
  const passing=turn==='pass',changing=turn==='lane',follow=traffic==='follow',emergency=traffic==='danger';
  const overtake=changing&&(scene.family===7||traffic==='dense');
  const original=lane(scene.start||(scene.shoulder?1:curb?lanes:1));
  const destination=scene.leftSide?-edge+1.23:edge-1.23;
  const start={u:original,v:reverse?-14:passing?-39:junctionTram?-19:-35,th:0};
  const line=traffic==='beside'?-23:traffic==='rail'?-20:traffic==='opposite'?-24:tram==='both'?-11:-8;
  const gate=line-start.v-HALF_L;
  const stopAt=scene.wait||changed?gate:reverse?15:curb?35:0;
  let path,phase=0,choice=null,stopped=false,held=0,toggled=false,alertAt=null,brakeAt=null,brakeS=0,cruise=0,coasting=false;
  const crossing=[],moving=[];
  let leader,rig,hazard,beacon,ahead,adjacent,action,equipment,returnAt,photo=false;
  const time=()=>game.t;
  const progress=()=>path?.s||0;
  const closed=()=>changed&&!photo&&time()<7;
  const blocked=()=>closed()||scene.wait&&((scene.stop&&!stopped)||controller&&time()<9||crossing.some(o=>o.act.s<o.clearAt));
  const target=()=>yard&&phase<2?path.len-6:stopAt;
  const left=()=>target()?target()-progress():(path?.len||0)-progress()-6;
  const lightSwitch=scene.family===10&&!!scene.toggle;
  const fog=weather==='fog';
  const warning=()=>alertAt!=null;
  const speed=()=>Math.abs(car.vel);
  const gap=()=>leader?leader.v-leader.hl-bodyPos().v-HALF_L:Infinity;
  const gapTime=()=>gap()/Math.max(speed(),0.01);
  const aheadOfTraffic=()=>bodyPos().v-HALF_L>Math.max(ahead.v+ahead.hl,adjacent?adjacent.v+adjacent.hl:-Infinity)+2;
  const stopping=()=>blocked()||curb||reverse||yard&&phase<2;
  const needToggle=()=>!!scene.toggle&&!toggled&&
    (lightSwitch?progress()>=(fog?22:8):scene.hand?progress()>=path.enter-6:progress()>=path.exit);
  function toggle(){
    if(lightSwitch&&!fog){toggled=true;return true;}
    if(lightSwitch&&!needToggle()){fail('На ясном участке ещё рано включать противотуманные огни. Дождись тумана.');return true;}
    if(!needToggle()){fail(scene.hand?'Руку убрали слишком рано. Дождись начала поворота.':'Поворот ещё не закончен. Оставь указатель включённым.');return true;}
    toggled=true;
    car.blink=null;
    syncBlinkDom();
    return true;
  }
  function excludeOverheads(){
    /* collideOne считает касанием даже solid:false. Надземные части остаются в level.rend, их проекция на асфальт не препятствует проезду. */
    level.obs=level.obs.filter(o=>o.kind!=='pddProp'||!['tunnel','reverse','beacon','tramLight'].includes(o.model));
  }
  function pick(n){
    return Number.isInteger(n)&&scene.mode==='map'?scene.map[n]??null:null;
  }
  function choose(n){
    if(pdd.started||!Number.isInteger(n)||!scene.choices[n])return;
    choice=n;
    action=scene.actions?.[n];
    path=buildPath(start.u,start.v-C2R);
    car.sel=reverse||action==='reverse'?'R':'D';
    if(scene.toggle&&!lightSwitch&&!scene.hand){
      car.blink=n===scene.solution?'R':'L'; car.blinkTh=car.th;syncBlinkDom();
    }
  }

  function buildPath(u,v){
    const pts=[{u,v}],cum=[0],p={pts,cum,i:0,s:0,len:0,open:true};
    function add(x,z){
      const a=pts[pts.length-1],len=Math.hypot(x-a.u,z-a.v);
      if(len<0.0001)return;
      p.len+=len;pts.push({u:x,v:z});cum.push(p.len);
    }
    function shift(x,z){
      const a=pts[pts.length-1];
      for(let i=1;i<=32;i++){
        const t=i/32;
        add(a.u+(x-a.u)*t*t*(3-2*t),a.v+(z-a.v)*t);
      }
    }
    const direction=['left','right','straight','reverse','u'].includes(action)?action:turn;
    if(yard){
      if(phase===0)add(u,15);
      if(phase===1){
        const r=v-1.65;
        for(let i=1;i<=40;i++){
          const a=PI*i/80;
          add(u+r*(1-Math.cos(a)),v-r*Math.sin(a));
        }
        add(19,1.65);
      }
      if(phase===2){
        const r=7;add(r-1.65,1.65);
        for(let i=1;i<=40;i++){
          const a=PI*i/80;
          add(r-1.65-r*Math.sin(a),1.65-r*(1-Math.cos(a)));
        }
        add(-1.65,-22);
      }
    }else if(direction==='left'||direction==='right'||direction==='u'){
      if(scene.preLeft&&action!=='wide'||traffic==='rail'&&choice!==1||action==='rails'){
        add(u,scene.preLeft?-32:-21);
        u=scene.preLeft?-1.65:TRAM_HW/2;
        shift(u,-7);
      }
      const right=direction==='right',loop=direction==='u',d=right?1:-1;
      const rightRadius=crossRails?4.4:5.4;
      const r=loop?4.04:right?rightRadius:7.8;
      const exitLane=LANE_W/2+(crossRails?TRAM_HW:0);
      const z=loop?(action==='zebra'?-13:-2):right?(action==='second'?18:0)-exitLane-r:(action==='near'?-1:1)*exitLane-r;
      add(u,z);p.enter=p.len;
      for(let i=1;i<=(loop?80:40);i++){
        const a=PI*i/80;
        add(u+d*r*(1-Math.cos(a)),z+r*Math.sin(a));
      }
      p.exit=p.len;
      if(loop){shift(-lane(2),-16);add(-lane(2),-25);}
      else add(d*25,z+r);
    }else if(direction==='reverse')add(u,v-24);
    else if(curb){
      add(u,v+4);shift(destination,-8);add(destination,10);
    }else if(passing){
      add(u,v+6);shift(-1.65,-16);
      const merge=action==='early'?-14:traffic==='ahead'?returnAt:13;
      if(merge==null)add(-1.65,114);
      else{
        add(-1.65,merge);
        shift(u,merge+19);add(u,merge+35);
      }
    }else if(changing){
      const n=Number.isInteger(action)?action:scene.end;
      const x=Math.sign(n)*lane(Math.abs(n));
      add(u,-28);shift(x,-10);
      if(action==='behind')shift(u,9);
      add(action==='behind'?u:x,overtake?110:23);
    }else add(u,limit?455:follow?62:28);
    return p;
  }
  function vehicle(b,type,u,v,yaw,sp,endU,endV,clearAt){
    const colors={truck:[220,114,42],emergency:[230,235,245],bus:[240,194,41],car:[39,107,186],other:[183,53,47]};
    const col=colors[type]||colors.car;
    const o=type==='tram'?tramCar(u,v,yaw,96,sp):sp?actorCar(u,v,yaw,col,[{u:endU,v:endV}],sp):pcar(u,v,yaw,col);
    if(type==='truck'||type==='bus')Object.assign(o,{kind:'pddProp',model:type,l:7.2,w:2.44,h:3.01});
    if(clearAt){o.clearAt=clearAt;crossing.push(o);}
    if(type==='tram'&&!sp)o.act.sp=0;
    b.obs.push(o);return o;
  }
  function prop(b,model,u,v,w=1,l=0.25,h=3){
    const o={kind:'pddProp',model,u,v,w,l,h,yaw:0,solid:false,col:[100,118,126]};
    b.obs.push(o);return o;
  }
  function participants(b){
    const main=traffic==='right'||traffic==='truckRight'||traffic==='emergency';
    if(main){
      const siren=traffic==='emergency';
      const x=pilot&&second?14:18;
      const approach=siren&&(!pilot||second)?5:3.4;
      const first=vehicle(b,siren?'emergency':traffic==='truckRight'?'truck':'car',x,1.65,-90,approach,-65,1.65,pilot?x+edge+HALF_L:27);
      if(siren){
        beacon=prop(b,'beacon',first.u,first.v,0.8,0.8,2);
        beacon.parent=first;
        const y=second?22:27;
        vehicle(b,'other',-1.65,y,180,4,-1.65,-70,pilot?y+LANE_W+HALF_L:38).delay=2;
      }
    }
    if(traffic==='truckRight'||traffic==='turning')vehicle(b,'other',-1.65,11,180);
    if(traffic==='turnRightSide')vehicle(b,'other',8,1.65,-90);
    if(traffic==='waitingTruck')vehicle(b,'truck',14,1.65,-90);
    if(traffic==='leftFromRight'){
      const y=TRAM_HW+LANE_W/2,r=7.8,x=r-LANE_W/2,arc=[];
      for(let i=0;i<=24;i++){
        const a=i*PI/48;
        arc.push({u:x-r*Math.sin(a),v:y-r*(1-Math.cos(a))});
      }
      arc.push({u:-LANE_W/2,v:-75});
      const c=actorCar(18,y,-90,[39,107,186],arc,3.4);
      c.blink='L';
      c.clearAt=18-x+PI*r/2+HALF_L;
      crossing.push(c);
      b.obs.push(c);
    }
    if(traffic==='left'){
      const c=actorCar(-22,-1.65,90,[39,107,186],[{u:-7,v:-1.65},{u:-3.2,v:-2.7},{u:-1.65,v:-6},{u:-1.65,v:-75}],4);
      c.clearAt=32;crossing.push(c);b.obs.push(c);
    }
    if(scene.extra){
      vehicle(b,'bus',-1.65,14,180);
      prop(b,'motorcycle',-10,-1.65,0.65,2.1,1.8).yaw=PI/2;
    }
    if(traffic==='tramLeft'){
      vehicle(b,'tram',-24,-1.6,90,4.2,0,0,40);
      vehicle(b,'car',-13,-4.85,90);
    }
    if(tram==='opposite')vehicle(b,'tram',-1.6,18,180);
    if(tram==='both')vehicle(b,'tram',21,1.6,-90);
    if(tram==='left')vehicle(b,'tram',-19,-1.6,90);
    if(tram==='right')vehicle(b,'tram',junctionTram?15:19,1.6,-90,changed?4.5:0);
    if(tram==='parallel'||tram==='blocked')vehicle(b,'tram',1.6,-16,0);
    if(traffic==='rail')vehicle(b,'tram',1.6,-19,0,4.1,0,0,33);
    if(traffic==='opposite'||traffic==='oncoming')vehicle(b,'car',-1.65,17,180,6,-1.65,-72,traffic==='opposite'?47:0);
    if(traffic==='opposite'){
      vehicle(b,'truck',original,-2,0);
      for(let i=0;i<4;i++)b.obs.push(cone(0.7+i*0.52,-10+i));
    }else if(traffic==='ahead'||traffic==='dense'||passing){
      ahead=vehicle(b,passing&&scene.family!==7?'car':'truck',original,-9,0,2.1,original,75);
      if(traffic==='dense')adjacent=vehicle(b,'other',lane(3),-5,0,2.35,lane(3),70);
    }
    if(traffic==='beside')vehicle(b,'other',lane(1),-33,0,5.3,lane(1),73,21);
    if(traffic==='bus')vehicle(b,'bus',lane(2),-14,0,3,lane(2),70);
    if(traffic==='bike'||traffic==='pair'){
      moving.push(prop(b,traffic==='bike'?'bike':'moped',lane(traffic==='bike'?2:1)-0.58,-21,0.56,1.82,1.76));
      if(traffic==='pair')moving.push(prop(b,'motorcycle',lane(1)+0.57,-18,0.66,2.12,1.8));
    }
    if(traffic==='turnTruck')vehicle(b,'truck',original,-11,0);
    if(follow)leader=vehicle(b,'truck',original,-14,0,5.4,original,125);
    if(emergency)hazard=prop(b,'hazard',edge+0.7,7,0.9,1,1.8);
    if(scene.vehicle==='tow'||scene.vehicle==='trailer'){
      rig=vehicle(b,'other',original,start.v-8,0);
      rig.hazard=true;
      if(scene.vehicle==='trailer')Object.assign(rig,{kind:'pddProp',model:'trailer',w:1.9,l:3.8,h:1.35});
    }
    if(reverse||pic==='bus')prop(b,'passenger',(scene.leftSide?-1:1)*(edge+0.52),reverse?-28:curb?0:-38,0.7,0.7,1.8);
  }

  function branchRails(b){
    const R=b.radius.X,m=markSink();
    for(const c of [-TRAM_HW/2,TRAM_HW/2]){
      for(const s of [-TRAM_GAUGE/2,TRAM_GAUGE/2]){
        const at=(a,edge)=>{
          const r=R-c-s+edge;
          return {u:R-r*Math.cos(a),v:r*Math.sin(a)-R};
        };
        for(let i=0;i<32;i++){
          const a=i*PI/64,z=(i+1)*PI/64;
          markPoly(m,0,[at(a,-0.04),at(a,0.04),at(z,0.04),at(z,-0.04)]);
        }
      }
    }
    markFlush(b.dec,m,-R,R,RAIL_COL);
  }
  function world(){
    const length=limit?545:125;
    const spec={stops:[],nodes:{},roads:[]};
    function road(a,b,cross=false){
      const count=cross?1:lanes;
      spec.roads.push({a,b,lanes:count,name:cross?'Лесная':'Садовая',tram:cross?crossRails||branch&&a==='X':rails,
        solid:count>=2&&!scene.reversible||traffic==='follow'?'center':null});
    }
    if(scene.junction){
      spec.nodes.X={u:0,v:0};
      road([0,-85],'X');
      if(scene.second){
        spec.nodes.Y={u:0,v:18};
        road('X','Y');road('Y',[0,length]);road('Y',[67,18],true);
      }else if(!scene.noAhead)road('X',[0,length]);
      if(!scene.yard)road([-75,0],'X',true);
      if(!scene.tee)road('X',[75,0],true);
    }else road([0,-85],[0,length]);
    const b=cityWorld(spec);
    if(scene.tracks)pddTrack(b,crossRails);
    if(branch)branchRails(b);
    if(pic!=='5.15.1')b.dec=b.dec.filter(d=>d.fill!==MARK_COL||!d.polys?.some(p=>p.length===3));
    b.start={...start};
    b.obs=b.obs.filter(o=>o.kind!=='guide');
    b.city.props=b.city.props.filter(o=>o.v>25||o.v< -55);
    path=buildPath(start.u,start.v-C2R);
    const at=scene.signAt??(reverse?-5:scene.junction?-10:curb?-7:-18);
    if(['yield','main','2.3.1'].includes(pic)){
      const main={left:[0,3],right:[0,1],rightAcross:[1,2]}[scene.main]||(pic==='yield'?[1,3]:[0,2]);
      pddSigns(b,main,edge,LANE_W+(crossRails?TRAM_HW:0),-at,scene.noAhead,pic==='2.3.1'?pic:'main');
      if(pic==='2.3.1')for(const o of b.obs)if(o.pic===pic)o.panel=panelImage(pic);
    }else if(pic){
      const side=scene.leftSide?-1:1;
      if(['bus','end40'].includes(pic))b.obs.push(sign(pic,side*(edge+0.6),at,PI));
      else prop(b,'panel',edge+0.8,at,1.36,0.2,3.2);
    }
    if(scene.light)b.obs.push({...trafficLight(edge+0.55,-8,PI),pddLight:changed?'red':'green'});
    if(scene.blink)prop(b,'blinker',edge+0.65,-7);
    if(tram==='blocked'||traffic==='rail')prop(b,'tramLight',1.6,-7,1.44,0.28,5.3);
    if(controller)prop(b,'controller',tram==='parallel'?TRAM_HW+0.15:turn==='left'?2.5:-0.8,0,0.55,0.6,1.96);
    if(scene.light||controller)stoplineDec(b.dec,original,line,0,LANE_W);
    if(scene.triangles)for(let i=-2;i<=2;i++){
      const u=original+i*0.62;
      b.dec.push({pts:[{u,v:line},{u:u-0.26,v:line+0.9},{u:u+0.26,v:line+0.9}],fill:'#fff'});
    }
    if(scene.zebra){
      zebraDec(b.dec,0,-12,0,edge*2);
      b.obs.push(sign('ped',edge+0.5,-14,PI));
    }
    if(scene.bridge)for(const d of [-1,1])prop(b,'bridge',d*(edge+0.4),-4,0.36,65,1.28);
    if(scene.paint){
      for(let j=0;j<52;j++){
        const a=j*TAU/52;
        b.dec.push(stripe(original+1.18*Math.cos(a),-19+2.65*Math.sin(a),0.17,0.36,'#fff',0));
      }
      for(const x of [-0.46,0.46]){
        for(const z of [-1.4,1.4,...(x<0?[0]:[])])b.dec.push(stripe(original+x,-19+z,0.75,0.23,'#fff',0));
        for(const d of [-1,1])for(const k of [-1,1])if(x>0||d!==k)b.dec.push(stripe(original+x+d*0.28,-19+k*0.7,0.16,1.45,'#fff',0));
      }
    }
    if(scene.reversible){
      prop(b,'reverse',lane(1),-9,1.4,0.7,5);
      for(const x of [0,LANE_W])for(let v=-65;v<55;v+=5)for(const d of [-1,1])
        b.dec.push(stripe(x+d*0.11,v,0.09,2.6,'#fff',0));
    }
    if(scene.shoulder)b.dec.push(stripe(lane(2),0,3.23,118,'#847d72',0),stripe(LANE_W,0,0.2,118,'#fff',0));
    if(curb||reverse){
      const x=curb?destination:original,z=reverse?-28:-2;
      for(const d of [-1,1])b.dec.push(stripe(x,z+d*3.6,2.2,0.17,'#5de3b8',0));
      for(const d of [-1,1])b.dec.push(stripe(x+d*1.1,z,0.11,7.3,'#5de3b8',0));
    }
    if(weather==='tunnel')for(let v=-5;v<59;v+=6)prop(b,'tunnel',0,v,edge*2+1,6,5.2);
    if(weather==='night')for(let v=-23;v<64;v+=11)prop(b,'lamp',edge+0.45,v,1.4,0.5,5);
    participants(b);
    return b;
  }

  function pedal(){
    if(warning())return 'back';
    if(limit)return coasting?'coast':'fwd';
    if(follow&&(gapTime()<2.55||gap()<12))return speed()>leader.act.sp-0.1?'back':'fwd';
    if(stopping()){
      const brake=speed()*speed()/(2*CAR.brake);
      if(left()<=brake+Math.max(1.65,0.42*speed())||left()<=4.2&&input.back)return 'back';
    }
    return 'fwd';
  }
  function guide(){
    if(!pdd.started&&!changed&&scene.mode==='map'&&choice!=null)return pddHint(scene.choices[choice]+' · '+(MOB?'Газ справа':'Газ ↑ / W'),'fwd');
    const key=pedal(),gas=MOB?'Газ справа':'Газ ↑ / W',brake=MOB?'Тормоз слева':'Тормоз ↓ / S';
    let cue;
    if(needToggle())cue=lightSwitch?(fog?'Включи выбранный свет в тумане':'Включи фары до въезда в тоннель'):scene.hand?'Убери руку перед поворотом':'Поворот завершён. Выключи указатель';
    else if(warning())cue='Опасность! '+brake+' до полной остановки';
    else if(emergency)cue=gas+' · при опасности сразу тормози';
    else if(limit)cue=Math.round(speed()*3.6)+' из '+limit+' км/ч · '+(key==='coast'?'отпусти газ':gas);
    else if(stopping()){
      const where=yard?phase?'во дворе':'за въездом':blocked()?controller||changed?'перед линией':'до пересечения':'в рамке';
      cue=key==='back'?(speed()>0.05?brake+' · остановись '+where:scene.wait?'Держи тормоз · жди просвета':'Держи тормоз')
        :(car.sel==='R'?'Назад · ':'')+gas+' · до остановки '+pddMetres(left());
    }else if(follow)cue=(key==='back'?brake:gas)+' · интервал '+(speed()<1?'—':gapTime().toFixed(1).replace('.',',')+' с');
    else if(yard)cue='Двор свободен · '+gas;
    else if((scene.wait||changed)&&progress()<gate+2)cue='Путь свободен · '+gas;
    else if(controller&&scene.wait)cue='Жест изменился · '+gas;
    else if(scene.family===10)cue=(lightSwitch&&!toggled?(fog?'До тумана':'До тоннеля'):scene.choices[direct?scene.solution:choice])+' · '+gas;
    else cue=gas+' · '+({left:'поворот налево',right:'поворот направо',u:'разворот',pass:'следи за встречной',lane:'проверь зеркала'}[turn]||'держи направление');
    pddHint(cue,key);
  }
  function fail(reason){
    pdd.reasonText=reason;
    pddFinish('route');
  }
  function succeed(){
    if(changing&&Math.abs(bodyPos().u-lane(scene.end))>0.5)return fail(scene.fail);
    if((passing||overtake)&&ahead&&!aheadOfTraffic())return fail(scene.fail);
    if(scene.toggle&&!toggled)return fail(scene.fail);
    pddFinish('safe');
  }
  function trafficStep(dt){
    for(const o of level.actors){
      const a=o.act;
      if(time()<(o.delay||0))continue;
      a.s=Math.min(a.rt.len,a.s+dt*a.sp);
      trafPose(a.rt,a.s,o);
      if(o.blink&&a.s>=o.clearAt)o.blink=null;
    }
    if(beacon){beacon.u=beacon.parent.u;beacon.v=beacon.parent.v;}
    if(rig)rig.v=bodyPos().v-8;
    if(hazard&&warning())hazard.u=Math.max(original,hazard.u-dt*3.5);
    for(const o of moving)o.v+=dt*2.35;
  }
  function assist(dt){
    if(passing&&ahead&&action!=='early'&&returnAt==null&&car.rv>10&&aheadOfTraffic()){
      returnAt=car.rv+3.45;
      path=buildPath(start.u,start.v-C2R);
      examPathProject(path,{u:car.ru,v:car.rv});
    }
    const target=trafPose(path,Math.min(path.len,path.s+3.45),{});
    const r=ruv(car.th),x=target.u-car.ru,z=target.v-car.rv;
    const turnAngle=Math.atan2(2*CAR.wheelbase*(x*r.u+z*r.v),x*x+z*z);
    const delta=turnAngle-car.steer;
    input.left=delta< -0.003;input.right=delta>0.003;
    stepCar(dt);
    input.left=input.right=false;
    car.spin+=car.vel*dt/CAR.wheelR;
    examPathProject(path,{u:car.ru,v:car.rv});
  }
  function still(dt){
    if(speed()>0.02||!input.back||left()>4.5){held=0;return;}
    held+=dt;
    if(held<0.24)return;
    stopped=true;
    if(scene.wait){pdd.waited=true;return;}
    if(yard){
      phase++;held=0;stopped=false;
      car.sel=phase===1?'R':'D';
      path=buildPath(car.ru,car.rv);
    }else if(curb&&Math.abs(bodyPos().u-destination)>0.42)fail('Остановись ближе к краю дороги.');
    else if(scene.downhill){
      if(car.steer<CAR.maxSteer-0.01)return;
      succeed();
    }else succeed();
  }
  function braking(){
    if(!warning()&&progress()>=22)alertAt=time();
    if(!warning())return;
    if(input.back&&brakeAt===null){brakeAt=time();brakeS=progress();}
    if(scene.abs&&brakeAt!==null&&!input.back)return fail('Тормоз отпущен до полной остановки. Удерживай педаль.');
    if(progress()>38)return fail('Машина не успела остановиться перед опасностью. Начни торможение раньше.');
    if(brakeAt!==null&&speed()===0){
      const delay=(brakeAt-alertAt).toFixed(2).replace('.',',');
      pdd.reasonText='Реакция '+delay+' с · до нажатия '+pddMetres(brakeS-22)+' · торможение '+pddMetres(progress()-brakeS)+' · всего '+pddMetres(progress()-22);
      succeed();
    }
  }
  function decisionError(){
    if(direct)return;
    const c=bodyPos(),s=progress();
    if(scene.family===10||scene.flash||scene.horn||pic==='5.23.1'){
      const point=lightSwitch?(fog?22:8):pic==='5.23.1'?18:passing?3:0;
      if(!equipment&&s>=point&&(!lightSwitch||toggled)){
        equipment={kind:action,at:s};
        if(action==='horn'&&SND&&AU.on)sndHorn(SND,AC.currentTime,0,1,0.25);
      }
      if(equipment&&s>=point+3&&equipment.kind!==scene.actions[scene.solution]||
        lightSwitch&&!equipment&&s>=(fog?31:24.75)&&action!==scene.actions[scene.solution])return scene.fail;
      return;
    }
    if(timing){
      if(action==='second'&&c.v>=-3)return scene.fail;
      return;
    }
    if(changing){
      const u=lane(scene.end);
      if((scene.end===scene.start&&Math.abs(c.u-u)+HALF_W>LANE_W/2)||s>21&&Math.abs(c.u-u)>1.55)return scene.fail;
      if(action==='behind'&&s>29&&ahead.v>c.v)return scene.fail;
      return;
    }
    if(action==='early'&&c.u>-0.8&&c.v>-14&&ahead.v+ahead.hl>c.v-HALF_L)return scene.fail;
    if(scene.actions){
      if(action==='reverse'&&c.v<start.v-1)return scene.fail;
      if(scene.preLeft&&c.v>-11&&c.u>0||tram==='empty'&&c.v< -4&&c.u<axis)return scene.fail;
      if(scene.zebra&&c.v< -7&&Math.abs(car.th)>0.26&&Math.abs(car.th)<PI/2)return scene.fail;
      if(scene.crossOneWay&&turn==='left'&&c.u< -6&&c.v<0)return scene.fail;
      if(turn==='straight'&&Math.abs(car.th)>0.26)return scene.fail;
      if(turn==='right'&&c.v>-3&&car.th<0.25)return scene.fail;
      if(turn==='left'&&c.v>-2&&car.th> -0.22)return scene.fail;
      if(turn==='left'&&car.th< -1.9||turn==='u'&&c.u< -5&&Math.abs(car.th)<1.7)return scene.fail;
      return;
    }
    if(choice!==scene.solution&&s>=(scene.wait?gate-0.3:scene.junction?19:curb?20:7))return scene.fail;
  }
  function move(dt){
    if(pdd.result||!direct&&choice==null)return;
    if(!time())excludeOverheads();
    if(!time()&&traffic==='emergency'&&SND&&AU.on){
      for(let i=0;i<6;i++)sndTone(SND,AC.currentTime+i*0.41,SND.inn,i%2?880:590,0.4,0.055,'sine');
    }

    level.vmax=limit?(limit+15)/3.6:emergency||follow||passing?10:changing?7.2:5.05;
    trafficStep(dt);
    if(curb&&scene.downhill&&speed()===0&&held>0){
      input.right=true;stepCar(dt);input.right=false;
    }else assist(dt);
    game.t+=dt;
    if(scene.toggle&&!lightSwitch&&!scene.hand&&!toggled)car.blink=choice===scene.solution?'R':'L';
    if(junctionTram&&progress()>3&&progress()<10.1){
      const fraction=clamp((progress()-3)/7,0,1);
      opt.fpFov=37+25*fraction;
      opt.fpYaw=rad(10)*(1-fraction);
    }
    const error=decisionError();
    if(error)return fail(error);
    if(game.hits||COL_ST.touch)return fail('Произошло касание. Проверь зазор и выбери безопасный момент.');
    if(path.off>1.45)return fail('Машина вышла за пределы траектории. Снизь скорость перед манёвром.');
    if(pilot&&blocked()&&left()<0){
      const police=beacon.parent.act.s<beacon.parent.clearAt;
      pdd.hazard=police?'Машина ДПС ещё на перекрёстке':'Встречная едет прямо';
      return fail(police?'Пропусти машину ДПС с маячком и сиреной. Затем пропусти встречную.':'Прежде чем повернуть налево, пропусти встречную.');
    }
    if(closed()&&left()<0)return fail(controller?'Ты пересёк линию до разрешающего жеста.':'Ты пересёк линию на красный свет.');
    if(blocked()&&left()<0)return fail(controller?'Стоп-линия пересечена до разрешающего жеста.':
      scene.stop?'Подъедь к треугольникам и остановись до них.':'Выезд слишком рано. Тормози до пересечения траекторий и дождись свободного пути.');
    if(stopping()){
      if(left()< -0.3)return fail('Проехал зону остановки. Начни торможение раньше.');
      return still(dt);
    }
    if(limit){
      const kmh=speed()*3.6;
      if(kmh>=limit-2.7)coasting=true;
      else if(kmh<=limit-4.45)coasting=false;
      if(kmh>limit+0.49)return fail(scene.advice?'Превышен ориентир упражнения. В дождь держи около 40 км/ч.':'Скорость выше '+limit+' км/ч. Отпусти газ заранее и притормози.');
      cruise=kmh>=limit-6?cruise+dt:0;
      if(cruise>=1.8&&!input.fwd)return succeed();
      if(path.s>path.len-10)return fail('До конца участка не удалось удержать скорость. Попробуй ещё раз.');
      return;
    }
    if(emergency)return braking();
    if(follow&&gapTime()<2)return fail('Интервал стал меньше двух секунд. Приближаясь к грузовику, сбавь скорость.');
    if(lightSwitch&&!toggled&&progress()>=(fog?31:24.75))return fail(fog?'В тумане выбранный свет не был включён.':'До въезда в тоннель нужно включить фары.');
    if(scene.toggle&&!lightSwitch&&!toggled&&progress()>(scene.hand?path.enter+0.5:path.exit+7))return fail(scene.fail);
    if(overtake&&bodyPos().v>=17&&aheadOfTraffic()||progress()>=path.len-6)return succeed();
  }
  function panelImage(code){
    return imgCanvas('pdd-board-'+code,192,192,g=>{
      const white='#fbfcf7',black='#141927',red='#d5252d',blue='#105cb6';
      const box=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h);};
      const circle=(x,y,r,c)=>{
        g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,TAU);g.fill();
      };
      function line(c,width,...xy){
        g.strokeStyle=c;g.lineWidth=width;g.beginPath();g.moveTo(xy[0],xy[1]);
        for(let i=2;i<xy.length;i+=2)g.lineTo(xy[i],xy[i+1]);
        g.stroke();
      }
      function text(s,size,c=white,x=96,y=96){
        g.font='bold '+size+'px Arial';g.fillStyle=c;g.fillText(s,x,y,168);
      }
      const arrow=(x,y,d=0)=>{
        g.save();g.translate(x,y);g.rotate(d);
        line(white,15,0,53,0,-50);line(white,15,-26,-25,0,-53,26,-25);g.restore();
      };
      const auto=(x,y,s,c)=>{
        g.save();g.translate(x,y);g.scale(s,s);
        box(-33,-9,66,21,c);box(-18,-20,36,13,c);
        for(const d of [-1,1])circle(d*21,12,7,c);
        g.restore();
      };
      g.lineJoin='round';g.lineCap='round';g.textAlign='center';g.textBaseline='middle';
      if(code==='50'||code==='40'||code==='70'||code==='3.18.2'||code==='3.19'){
        circle(96,96,95,white);circle(96,96,91,red);circle(96,96,75,white);
        if(code==='50'||code==='40'||code==='70')text(code,88,black);
        else{
          if(code==='3.19'){
            line(black,15,128,143,128,80,117,60,78,60,64,78,64,114);
            line(black,12,47,94,64,114,81,94);
          }else{
            line(black,16,121,147,121,80,52,80);line(black,16,76,53,50,80,76,107);
          }
          line(red,15,40,40,152,152);
        }
      }else if(code==='3.27'||code==='3.30'||code==='3.29'){
        circle(96,96,95,red);circle(96,96,80,blue);
        if(code==='3.30')text('II',100);
        if(code==='3.29')text('I',100);
        line(red,15,38,38,154,154);
        if(code==='3.27')line(red,15,38,154,154,38);
      }else if(code.startsWith('4.')){
        circle(96,96,94,blue);
        if(code==='4.1.6'){
          line(white,14,96,147,96,77,43,77,149,77);
          for(const d of [-1,1])line(white,14,96+d*29,53,96+d*55,77,96+d*29,101);
        }else arrow(96,96,code==='4.1.2'?PI/2:0);
      }else if(code.startsWith('1.')||code==='2.3.1'){
        g.beginPath();g.moveTo(96,12);g.lineTo(182,173);g.lineTo(10,173);g.closePath();
        g.fillStyle=white;g.fill();g.strokeStyle=red;g.lineWidth=13;g.stroke();
        if(code==='2.3.1'){box(87,63,18,85,black);box(48,108,96,7,black);}
        else if(code==='1.11.1')line(black,15,80,148,80,110,111,85,111,75);
        else{
          const climb=code==='1.14';
          g.beginPath();g.moveTo(34,154);g.lineTo(158,154);g.lineTo(climb?146:46,108);g.fillStyle=black;g.fill();
          text(climb?'7%':'10%',29,black,climb?83:105,106);
        }
      }else if(code.startsWith('8.')||code==='↓'||code==='5.23.1'){
        box(0,41,192,110,white);g.strokeStyle=black;g.lineWidth=5;g.strokeRect(4,45,184,102);
        if(code==='5.23.1')text('ГОРОД',39,black);
        else if(code==='↓')text('↓',103,black);
        else if(code==='8.2.1')text('↑ 100 м ↑',39,black);
        else if(code==='8.1.1')text('200 м',43,black);
        else if(code==='8.16'){
          for(let i=0;i<5;i++){circle(56+20*i,80,16,black);line(black,6,56+20*i,107,48+20*i,128);}
        }else if(code==='8.4.1'){
          box(37,71,79,41,black);box(121,85,29,27,black);
          for(const x of [57,101,135])circle(x,116,10,black);
        }else{
          if(code.startsWith('8.6.')){
            line(black,7,15,133,141,133,141,110,176,110);
            if(code==='8.6.3'){box(141,110,37,24,black);auto(144,89,0.84,black);}
            else auto(86,110,1,black);
          }else auto(96,96,1.58,black);
        }
      }else{
        box(0,0,192,192,white);box(6,6,180,180,code==='5.1'?'#08794b':blue);
        if(code==='5.1'){
          line(white,13,49,163,71,40);line(white,13,143,163,121,40);line(white,15,35,87,157,87);
          for(const x of [35,157])line(white,10,x,87,x,129);
        }else if(code==='5.3')auto(96,101,2,white);
        else if(code==='5.7.1'){
          g.clearRect(0,0,192,192);
          box(0,41,192,110,white);box(5,46,182,100,blue);
          arrow(96,96,PI/2);
        }
        else if(code==='6.15.2'){
          box(0,0,192,192,white);box(7,53,178,86,blue);
          box(17,77,52,32,white);box(72,86,20,23,white);
          for(const x of [31,76])circle(x,112,8,white);
          line(white,10,106,96,164,96);line(white,10,145,77,164,96,145,115);
        }else if(code==='5.14.2'){
          for(const x of [57,137]){circle(x,119,30,white);circle(x,119,23,blue);}
          line(white,7,57,119,84,66,97,119,57,119,114,75,137,119,110,56,126,56);
        }else if(code==='5.14.1'){
          box(35,68,124,65,white);for(let x=45;x<150;x+=28)box(x,76,22,25,blue);
          for(const x of [60,131])circle(x,133,12,white);
        }else if(code==='5.15.1'){
          line(white,13,64,154,64,66,31,66);line(white,12,50,44,29,66,50,88);arrow(139,99);
        }else if(code==='5.5'||code==='5.6'||code==='5.7.2'){
          arrow(96,96,code==='5.7.2'?-PI/2:0);
          if(code==='5.6')line(red,15,21,170,171,20);
        }else text(code==='6.4'?'P':code==='6.2-50'?'50':'40',112);
      }
    });
  }
  function board(u,v,y,size,code){
    const img=panelImage(code);
    if(!img)return;
    const at=(x,dy)=>({x:-u+x*size,y:y+dy*size,z:v});
    pushFace([at(1,1),at(-1,1),at(-1,-1),at(1,-1)],{x:0,y:0.83,z:-0.55},[214,220,224],0.025,{img});
  }
  function cycle(o){
    const {u,v,yaw,model}=o,f=fuv(yaw),r=ruv(yaw);
    const dark=[24,32,41],paint=model==='moped'?[243,156,27]:model==='bike'?[56,187,115]:[213,51,54];
    const part=(x,h,z,w,t,l,c)=>pushBox(u+x*r.u+z*f.u,h,v+x*r.v+z*f.v,w,t,l,yaw,c);
    for(const z of [-0.6,0.6]){
      for(let i=0;i<10;i++){
        const a=i*PI/5;
        part(0,0.3+0.245*Math.sin(a),z+0.245*Math.cos(a),0.073,0.062,0.076,dark);
      }
      part(0,0.44,z,0.04,0.2,0.05,[124,138,145]);
    }
    part(0,0.64,0,0.15,0.085,0.6,paint);
    if(model!=='bike')part(0,0.5,-0.05,0.14,0.14,0.2,dark);
    part(0,0.89,0.45,0.06,0.26,0.065,dark);
    part(0,1.12,0.44,0.3,0.03,0.04,dark);
    part(0,0.71,-0.65,0.08,0.045,0.043,[246,38,30]);
    for(const d of [-1,1]){
      part(d*0.19,0.65,0.07,0.07,0.22,0.085,dark);
      part(d*0.19,1.12,0.2,0.06,0.07,0.22,paint);
    }
    part(0,1.01,-0.08,0.21,0.29,0.14,paint);
    part(0,1.49,-0.03,0.15,0.16,0.14,dark);
  }
  function emit(o){
    const {model,u,v}=o;
    const metal=[119,133,145],white=[242,244,235],dark=[29,41,58],gold=[251,192,48];
    const post=(height,width=0.052)=>pushBox(u,height/2,v,width,height/2,width,0,metal);
    if(model==='panel'){
      const [face,plate]=pic.replace(' ↓',' + ↓').split(' + ');
      post(2.6);board(u,v-0.1,2.52,0.61,face);
      if(plate)board(u,v-0.1,1.57,0.56,plate);
    }else if(['truck','bus','trailer'].includes(model)){
      const f=fuv(o.yaw),r=ruv(o.yaw),bus=model==='bus',trailer=model==='trailer';
      const box=(x,y,z,w,h,l,c)=>pushBox(u+x*r.u+z*f.u,y,v+x*r.v+z*f.v,w,h,l,o.yaw,c);
      const half=o.w/2;
      box(0,0.71,0,half-0.13,0.23,o.hl,dark);
      if(trailer)box(0,1.01,0,half,0.33,1.9,metal);
      else if(bus){
        box(0,1.85,0,half,1.03,3.54,o.col);
        box(0,2.24,0,half+0.013,0.49,3.57,dark);
        for(let i=-3;i<=3;i++)box(0,2.24,i,half+0.035,0.5,0.034,o.col);
        box(0,2.95,0,half,0.086,3.55,white);
      }else{
        box(0,1.92,-1.05,half,0.99,2.51,o.col);
        box(0,1.55,2.51,1.15,0.73,1.04,white);
        box(0,2.35,2.51,1.16,0.42,1.05,[35,68,85]);
        box(0,2.86,2.51,1.17,0.09,1.05,white);
        for(const z of [-3.48,-2.36,-1.23,-0.1,1.05])box(0,1.92,z,half+0.018,0.98,0.037,metal);
      }
      for(const d of [-1,1]){
        for(const z of trailer?[0]:[-2.52,2.42])box(d*(half-0.13),0.44,z,0.16,0.44,0.49,dark);
        box(d*(half-0.22),1.08,-o.hl,0.16,0.08,0.04,[239,48,44]);
        if(!trailer)box(d*0.89,1.14,o.hl,0.19,0.085,0.045,white);
      }
    }else if(model==='controller'){
      const raised=!closed()&&(controller!=='side'||scene.wait&&time()>=9);
      const front=controller==='frontArm'||junctionTram&&closed();
      emitPed({...o,col:dark,pants:dark,yaw:front?PI:PI/2});
      pushBox(u,1.27,v,0.206,0.105,0.223,0,[186,219,38]);
      pushBox(u,1.76,v,0.147,0.047,0.146,0,white);
      if(closed()&&!junctionTram){
        pushBox(u-0.22,1.83,v,0.07,0.48,0.07,0,dark);
        pushBox(u-0.22,2.24,v,0.075,0.1,0.075,0,white);
      }
      if(raised){
        const x=front?u-0.25:u,z=front?v:v+0.22;
        for(let j=1;j<=6;j++){
          const d=j*0.135;
          pushBox(x+(front?0:d),1.37,z-(front?d:0),0.074,0.068,0.074,0,j===4||j===6?white:dark);
        }
      }
    }else if(model==='blinker'||model==='tramLight'){
      if(model==='blinker'){
        post(3);
        pushBox(u,2.69,v,0.23,0.62,0.14,0,dark);
        pushBox(u,2.69,v-0.16,0.145,0.145,0.045,0,Math.cos(time()*TAU)>0?gold:metal);
      }else{
        pushBox(edge+0.38,2.7,v,0.07,2.7,0.07,0,metal);
        pushBox((u+edge+0.38)/2,5.36,v,(edge-u+0.38)/2,0.07,0.07,0,metal);
        pushBox(u,5.1,v,0.72,0.23,0.14,0,dark);
        pushBox(u,4.67,v,0.23,0.23,0.14,0,dark);
        for(const dx of [-0.45,0,0.45])pushBox(u+dx,5.1,v-0.16,0.145,0.14,0.04,0,dx?metal:white);
        pushBox(u,4.67,v-0.16,0.145,0.14,0.04,0,white);
      }
    }else if(model==='reverse'){
      pushBox(edge+0.42,2.7,v,0.08,2.7,0.08,0,metal);
      pushBox((u+edge+0.42)/2,5.3,v,(edge-u+0.42)/2,0.09,0.08,0,metal);
      pushBox(u,4.87,v,0.64,0.44,0.24,0,dark);
    }else if(model==='beacon'){
      const lit=Math.cos(time()*TAU*2)>0;
      for(const d of [-1,1]){
        pushBox(u,0.73,v+d*HALF_W,1.72,0.13,0.015,0,[27,94,219],0.08,MO.emit);
        pushBox(u,1.58,v+d*0.32,0.21,0.13,0.31,0,d>0?[247,33,45]:[27,110,255],0.08,MO.emit);
      }
      if(lit)pushBox(u,1.61,v-0.64,0.14,0.042,0.012,0,[165,235,255],0.09,MO.emit);
    }else if(model==='hazard'||model==='passenger')emitPed({...o,yaw:PI,pants:dark,col:[222,88,24]});
    else if(model==='bridge'){
      for(const y of [0.48,1.02])pushBox(u,y,v,0.088,0.07,o.l/2,0,metal);
      for(let z=-30;z<=30;z+=3)pushBox(u,0.55,v+z,0.07,0.55,0.07,0,dark);
    }else if(model==='lamp'){
      post(5);pushBox(u-0.8,4.92,v,0.88,0.08,0.22,0,white);
    }else if(model==='tunnel'){
      pushBox(u,5,v,edge+0.5,0.26,3.01,0,metal);
      for(const d of [-1,1]){
        pushBox(d*(edge+0.27),2.5,v,0.24,2.5,3.01,0,[116,130,142]);
        pushBox(d*(edge-0.1),0.7,v,0.07,0.1,3.01,0,gold);
        pushBox(d*edge/2,4.59,v,0.24,0.11,1.76,0,white);
      }
    }else cycle(o);
  }
  function draw(){
    const s=progress(),night=weather==='night',dark=night||weather==='tunnel'&&s>24.75;
    const visibility=fog?clamp((s-12)/10,0.12,1):0;
    ctx.save();
    function cover(color){
      ctx.fillStyle=color;
      ctx.fillRect(0,0,W,H);
    }
    if(weather==='rain'){
      cover('rgba(70,102,126,.19)');
      ctx.strokeStyle='rgba(182,211,243,.46)';ctx.lineWidth=1.5;ctx.beginPath();
      for(let i=0;i<145;i++){
        const x=(i*179+time()*32)%W,y=(i*249+time()*360)%(H*0.8);
        ctx.moveTo(x,y);ctx.lineTo(x+2,y+7);
      }
      ctx.stroke();
    }
    if(dark||visibility){
      const wash=ctx.createRadialGradient(W*0.5,H*0.63,0,W*0.5,H*0.63,H*0.6);
      if(visibility){
        wash.addColorStop(0,'rgba(226,237,240,'+0.19*visibility+')');
        wash.addColorStop(0.35,'rgba(226,237,240,'+0.66*visibility+')');
        wash.addColorStop(1,'rgba(209,224,233,'+0.3*visibility+')');
      }else{
        const lit=(direct||action==='low'||action==='lowFog'||scene.vehicle==='tow')&&(!lightSwitch||toggled);
        wash.addColorStop(0,lit?'rgba(246,236,191,.14)':'rgba(8,19,33,.52)');
        wash.addColorStop(0.58,night?'rgba(11,24,55,.65)':'rgba(8,20,42,.35)');
        wash.addColorStop(1,night?'rgba(6,14,39,.84)':'rgba(7,18,40,.55)');
      }
      cover(wash);
    }
    if(equipment?.kind==='flash'&&s<equipment.at+4&&Math.sin(time()*19)>0)cover('rgba(255,251,226,.21)');
    if((choice!==null||direct)&&(scene.family===10||scene.toggle||equipment)){
      const on=lightSwitch?toggled:!scene.toggle||!toggled;
      const font=Math.max(14,Math.round(Math.min(W,H)*0.031));
      const text=on?scene.choices[direct?scene.solution:choice]:lightSwitch?'ДХО':'Сигнал выключен';
      ctx.font='600 '+font+'px system-ui';ctx.textBaseline='middle';
      const x=W*0.054,y=H*0.35;
      ctx.fillStyle='rgba(9,24,34,.86)';
      ctx.fillRect(x,y,ctx.measureText(text).width+2.7*font,font*2);
      ctx.fillStyle=on?'#76f1c0':'#d7e1ed';
      ctx.beginPath();ctx.arc(x+font*0.94,y+font,0.25*font,0,TAU);ctx.fill();
      ctx.fillText(text,x+font*1.6,y+font);
    }
    ctx.restore();
  }
  function diagram(){
    const sets={'24/4':['5.7.1','4.1.2','6.15.2'],'36/4':['8.4.1','8.4.3.2','8.6.1'],
      '9/4':['5.1','5.3','6.2-50'],'17/3':['40+8.2.1','70','50+8.1.1']};
    const signs=sets[scene.source];
    if(!signs)return false;
    ctx.fillStyle='#cbdcea';
    ctx.fillRect(0,0,W,H);
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='bold 46px system-ui';
    signs.forEach((value,i)=>{
      const x=180+360*i,[code,sub]=value.split('+'),size=scene.source==='17/3'?180:240;
      ctx.fillStyle='#eff6fa';ctx.beginPath();ctx.roundRect(x-151,18,302,366,24);ctx.fill();
      ctx.drawImage(panelImage(code),x-size/2,36,size,size);
      if(sub)ctx.drawImage(panelImage(sub),x-90,182,180,180);
      ctx.fillStyle='#162c40';ctx.fillText('АБВ'[i],x,341);
    });
    return true;
  }
  function camera(){
    photo=true;
    if(changed)for(const o of level.rend)if(o.pddLight)o.pddLight='green';
    if(junctionTram){
      const eye={x:-4.2,y:2.45,z:-14};
      return setCam(eye,{x:eye.x,y:1.44,z:0},null,Math.atan(VP.h/VP.w*0.7)*360/PI);
    }
    if(traffic==='tramLeft')return setCam({x:0,y:4.7,z:-36},{x:0,y:1.6,z:0},null,Math.atan(VP.h/VP.w*0.96)*360/PI);
    if(controller&&tram==='parallel')return setCam({x:-4.85,y:2.45,z:-36},{x:-1.6,y:1.58,z:0},null,Math.atan(VP.h/VP.w*0.34)*360/PI);
    const close=controller&&!tram;
    const advance=traffic==='beside'?-8:scene.extra?3:close?20:scene.junction&&!tram&&traffic!=='emergency'?lanes>=3?5:10:0;
    const side=traffic==='turnRightSide';
    const eye={x:side?-3.2:-start.u,y:2.12,z:start.v+1.35+advance};
    const width=side?0.57:close?0.39:scene.junction?0.84:0.54;
    setCam(eye,{x:eye.x,y:1.68,z:eye.z+10},null,Math.atan(VP.h/VP.w*width)*360/PI);
  }
  function info(){
    if(changed&&progress()<=gate)return controller?(closed()?junctionTram?'Регулировщик лицом, руки опущены':'Рука поднята вверх':'Жест изменился'):(closed()?'Красный сигнал':'Зелёный сигнал');
    if(warning())return 'Опасность!';
    if(equipment||!pdd.started&&scene.mode==='map'&&choice!=null)return scene.choices[choice];
    if(limit)return Math.round(speed()*3.6)+' км/ч';
    if(follow&&speed()>=1)return 'Интервал '+gapTime().toFixed(1).replace('.',',')+' с';
    if(curb||reverse||scene.stop)return 'До ориентира '+pddMetres(left());
    if(fog&&progress()>=22)return 'Туман';
  }
  function caption(){
    const label=scene.outcome;
    if(changed&&junctionTram)return 'Трамвай проехал. Ты повернул после смены жеста';
    if(limit)return label+' · '+Math.round(speed()*3.6)+' км/ч';
    if(scene.reaction)return label+' · '+(brakeAt-alertAt).toFixed(2).replace('.',',')+' с';
    if(scene.distance)return label+' · '+pddMetres(progress()-22);
    if(follow&&!pic)return label+' · '+gapTime().toFixed(1).replace('.',',')+' с';
    return label;
  }
  function capture(){
    if(pilot)return time()>=5.5;
    if(junctionTram)return changed?time()>=0.8:progress()>=2;
    if(emergency)return warning();
    if(curb||reverse)return left()<=9;
    if(limit)return progress()>=7;
    if(scene.toggle)return needToggle()||toggled;
    if(scene.wait||timing)return progress()>=Math.max(1,gate-6);
    return progress()>=(scene.junction?17:changing||passing?13:7);
  }
  return {world,move,guide,info,left,pedal,needToggle,toggle,emit,draw,camera,diagram,pick,caption,capture,view,
    ...(pilot?{pilot}:direct?{}:{choose})};
}

function pddPositions(id){
  const rail=id==='dropRail';
  if(!rail&&id!=='nearZebra')return false;
  function rect(x,y,w,h,color,r=0){
    ctx.fillStyle=color;
    ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();
  }
  function carAt(x,y,dir,letter,color){
    ctx.save();ctx.translate(x,y);ctx.scale(dir,dir);
    for(const dy of [-41,30])for(const dx of [-60,27])rect(dx,dy,33,12,'#121b27',4);
    rect(-81,-36,162,72,color,15);
    rect(-55,-32,102,64,'#152c41',10);
    rect(-35,-29,55,58,color,6);
    for(const d of [-1,1]){
      rect(70,d*21-8,9,16,'#fff7b2',3);
      rect(-80,d*22-8,7,16,'#e12526',3);
    }
    ctx.restore();
    const labelY=y>200?y-69:y+67;
    rect(x-30,labelY-28,60,56,'#122337',12);
    ctx.fillStyle='white';ctx.fillText(letter,x,labelY);
  }
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 43px system-ui';
  rect(0,0,W,H,'#84aa75');
  rect(0,38,W,326,'#d4d7d9');
  rect(0,52,W,298,'#46525f');
  for(let x=0;x<W;x+=94)rect(x,198,54,6,'#f5f4e3');
  if(rail){
    rect(444,0,192,H,'#88765c');
    for(let y=0;y<H;y+=25)rect(446,y,188,12,'#4c443e');
    for(const x of [488,584]){
      rect(x-5,0,16,H,'#2d3840');
      rect(x,0,6,H,'#ced5db');
    }
    carAt(200,302,1,'А','#e7892a');
    carAt(752,302,1,'Б','#4694e0');
  }else{
    for(let y=61;y<340;y+=39)rect(472,y,136,22,'#fffdf4');
    carAt(290,303,1,'А','#e7892a');
    carAt(725,303,1,'Б','#4694e0');
    carAt(790,99,-1,'В','#df4849');
  }
  return true;
}
