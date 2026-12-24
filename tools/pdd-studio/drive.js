(()=>{
  const originalWorld=pddWorld,setup=pddSetup;
  pddSetup=stage=>{
    setup(stage);
    pdd.engine=engine;
    if(current.kind==='route'){
      Object.assign(opt,engine.view);
      opt.mirrors=['lane','pass','reverse','yard'].includes(current.turn)||['tow','trailer'].includes(current.vehicle);
    }
  };
  let engine,done,active=false;
  pddWorld=stage=>engine?engine.world():originalWorld(stage);
  pddGuide=()=>{if(active){
    if(pdd.engine?.choose&&pdd.choice==null)pddHint(current.task);
    else engine.guide();
  }};
  let current;
  function build(value){
    current=value;
    return value.kind==='route'?pddRoute(value):pddBuild(value,originalWorld);
  }
  pddFinish=function(result){
    if(!active)return;
    const d=engine.left();
    reset();
    done(result,d);
  };
  pddPause=function(){
    if(active)pddFinish('pause');
  };
  function reset(){
    active=false;
    paused=true;
    if(pdd)pddLeave();
    releaseControls();
    menuGo('main');
    engine=null;
  }
  window.addEventListener('keydown',e=>{
    if(active && e.code==='Escape'){
      e.stopImmediatePropagation();
      pddPause();
    }
  },true);
  track=()=>{};
  window.studio={
    photo(value){
      reset();
      engine=build(value);
      const image=document.createElement('canvas');
      image.width=1080;
      image.height=402;
      pddPhoto(image);
      return image.toDataURL('image/png');
    },
    start(value,onResult,forecast){
      reset();
      done=onResult;
      engine=build(value);
      if(engine.pick)engine.pick=engine.pick.bind(null,forecast);
      active=true;
      resize();
      pddStart(value.sign==='main'?'b':'a');
      if(value.kind==='route'){
        pddControls(value);
      }
      pddGuide();
      window.focus();
    },
    running:()=>active&&!paused,reset
  };
})();
