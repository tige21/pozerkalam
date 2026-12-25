import assert from 'node:assert/strict';

export async function checkRails(page,layouts){
  for(const [id,layout] of Object.entries(layouts)){
    const state=await page.evaluate(({id,layout})=>{
      const q=pddItems().find(item=>item.scene?.source===id||item.id===id);
      let visible;
      if(!pddPack){
        const fill=fillGroundPolys;
        const card=()=>{
          pddGo(q.id);
          const c=ovCard.querySelector('.series canvas');
          return c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        };
        try{
          const pixels=card();
          fillGroundPolys=(p,color,y)=>{if(color!==RAIL_COL)fill(p,color,y);};
          const blank=card();
          visible=pixels.some((v,i)=>Math.abs(v-blank[i])>5);
        }finally{fillGroundPolys=fill;}
      }
      pddGo(q.id);
      doAct('pdd:select:'+q.answer);
      doAct('pdd:wheel');
      render(0);
      const rails=level.dec.filter(d=>d.fill===RAIL_COL).flatMap(d=>d.polys);
      const across=layout==='across';
      const along=across?'u':'v',side=across?'v':'u';
      const gaps=[],errors=[];
      const offsets=[-2.362,-0.838,0.838,2.362];
      for(const x of offsets){
        const spans=[];
        for(const poly of rails){
          const cuts=[];
          for(let i=0;i<poly.length;i++){
            const a=poly[i],b=poly[(i+1)%poly.length];
            if((a[side]>x)!==(b[side]>x))
              cuts.push(a[along]+(b[along]-a[along])*(x-a[side])/(b[side]-a[side]));
          }
          if(cuts.length)spans.push([Math.min(...cuts),Math.max(...cuts)]);
        }
        let end=-15;
        for(const [a,b] of spans.sort((a,b)=>a[0]-b[0])){
          if(a>end+1e-5&&end<15)gaps.push([x,+(Math.min(a,15)-end).toFixed(3)]);
          end=Math.max(end,b);
        }
        if(end<15)gaps.push([x,15-end]);
      }
      const branch=layout==='branch';
      const hasRail=(u,v)=>rails.some(poly=>poly.every((a,i)=>{
        const b=poly[(i+1)%poly.length];
        return (b.u-a.u)*(v-a.v)-(b.v-a.v)*(u-a.u)<=1e-6;
      }));
      for(const x of offsets){
        if(hasRail(across?x:-16,across?-16:x))errors.push('лишняя ось '+x);
        if(hasRail(across?x:16,across?16:x)!==branch)errors.push('правая ветвь '+x);
        if(branch)for(let i=0;i<=24;i++){
          const a=i*Math.PI/48,r=8.1-x;
          if(!hasRail(8.1-r*Math.cos(a),r*Math.sin(a)-8.1)){
            errors.push('разрыв на дуге '+x+' · '+i);
            break;
          }
        }
      }
      const wagons=level.rend.filter(o=>o.kind==='tram');
      if(wagons.length!==(id==='8/8'?0:id==='3/15'?2:1))errors.push('вагонов '+wagons.length);
      for(const o of wagons){
        if(Math.abs(Math.abs(o[side])-1.6)>0.001||Math.abs(fuv(o.yaw)[side])>0.001)
          errors.push('вагон вне оси');
      }
      if(id==='3/15'&&(level.city.lanes.length!==3||Math.abs(bodyPos().u-1.65)>0.001))
        errors.push('нужны три подъезда и старт в правой полосе');
      if(id==='8/8'&&!level.rend.some(o=>o.model==='panel'))errors.push('нет 5.15.1');
      if(visible===false)errors.push('на карточке нет рельсов');
      return {gaps,errors};
    },{id,layout});
    const label='INFO '+id+' · '+layout;
    console.log(label,JSON.stringify(state));
    if(state.errors.length||state.gaps.length){
      const path='build/pdd-rails-'+id.replace('/','-')+'.png';
      await page.screenshot({path});
      assert.fail('ERROR '+id+' · ожидались непрерывные пути без отклонений, разрывы [ось, м] '+JSON.stringify(state)+' · '+path);
    }
  }
}

export async function checkSigns(page,plans){
  for(const [id,[expected,main,edge=3.3,cross=3.3]] of Object.entries(plans)){
    const errors=await page.evaluate(({id,expected,main,edge,cross})=>{
      const q=pddItems().find(item=>item.scene?.source===id||item.id===id);
      pddGo(q.id);
      doAct('pdd:select:'+q.answer);
      doAct('pdd:wheel');
      render(0);
      const issues=[];
      const codes={M:'main',Y:'yield',S:'stop',P:'2.3.1'};
      const signs=level.rend.filter(o=>Object.values(codes).includes(o.pic));
      const count=[...expected].filter(c=>codes[c]).length;
      if(signs.length!==count)issues.push('ожидалось '+count+' знаков, найдено '+signs.length);
      const x=[0,1,0,-1],z=[-1,0,1,0];
      for(const [i,letter] of [...expected].entries()){
        if(!codes[letter])continue;
        const matching=signs.filter(o=>Math.abs(fuv(o.yaw).u-x[i])<0.001&&Math.abs(fuv(o.yaw).v-z[i])<0.001);
        const o=matching[0],prefix='подъезд '+i+' · ';
        if(matching.length!==1||o.pic!==codes[letter]){
          issues.push(prefix+codes[letter]+' вместо '+matching.map(o=>o.pic));
          continue;
        }
        const offset=-o.u*z[i]+o.v*x[i]-(i%2?cross:edge);
        if(offset<0.4||offset>1.5||o.u*x[i]+o.v*z[i]<=(i%2?edge:cross))issues.push(prefix+'стойка на дороге');
        if(level.rend.some(b=>b!==o&&['light','sign','post'].includes(b.kind)&&Math.hypot(b.u-o.u,b.v-o.v)<0.7))
          issues.push(prefix+'наложение стоек');
        const faces=[],push=pushFace;
        try{
          pushFace=(v,n,color,bias,mat)=>faces.push({v,n,color,img:mat?.img});
          emitSign(o);
        }finally{pushFace=push;}
        const backs=faces.filter(f=>f.color.join()==='108,112,120'&&f.n.x*x[i]-f.n.z*z[i]>0.99);
        if(!backs.some(f=>f.v.length===({M:4,Y:3,S:8,P:3})[letter]))issues.push(prefix+'нет серого тыла');
        const plate=faces.find(f=>f.img&&f.v.every(p=>p.y<1.4));
        if(!!plate!==!!main)issues.push(prefix+'табличка 8.13');
        if(!plate)continue;
        const [l,r]=plate.v;
        if((r.x-l.x)*z[i]+(r.z-l.z)*x[i]<0.8||backs.length!==2)issues.push(prefix+'зеркальная табличка или нет тыла');
        const g=plate.img.getContext('2d'),h=plate.img.width/2;
        for(let j=0;j<4;j++){
          const arm=(j-i+4)%4;
          let dark=0;
          for(let k=-h/3;k<h/3;k++){
            const px=h+x[arm]*h*0.66+z[arm]*k,py=h-z[arm]*h*0.66+x[arm]*k;
            if(g.getImageData(px,py,1,1).data[0]<100)dark++;
          }
          const weight=dark>h*0.26?'thick':dark?'thin':'none';
          const target=expected[j]==='-'?'none':main.includes(j)?'thick':'thin';
          if(weight!==target)issues.push(prefix+'ветвь '+j+' '+weight+' вместо '+target);
        }
      }
      return issues;
    },{id,expected,main,edge,cross});
    console.log('INFO',id,'знаки',expected,errors);
    if(errors.length){
      const path='build/pdd-signs-'+id.replace('/','-')+'.png';
      await page.screenshot({path});
      assert.fail('ERROR '+id+' · '+errors.join(', ')+' · '+path);
    }
  }
}
