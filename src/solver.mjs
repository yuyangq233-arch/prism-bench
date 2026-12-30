import { clamp, wrapAngle } from './geometry.mjs';
import { traceBatch, compileScene, SPOTS } from './optics.mjs';

// A one-dimensional inverse problem. Common random numbers reduce noise in
// comparisons. The broad scan can cross dark regions, unlike local gradients.
export function solveAlignment(scene,deviceId,sensorId,span=30,progress=null) {
  const trial=structuredClone(scene);
  const component=trial.objects.find(o=>o.id===deviceId && !o.hidden);
  if (!component || component.locked)throw new Error('请选择可调节的元件');
  const origin=component.angle,lights=trial.objects.filter(o=>o.type==='light'&&!o.hidden).length;
  if(!lights)throw new Error('需要至少一个可见光源');
  const maxCost=Math.max(1,lights*Math.max(1,trial.objects.length/12)*Math.max(1,trial.depth/36));
  function evaluate(delta,nominal) {
    const angle=Math.round(wrapAngle(origin+clamp(delta,-span,span))*10)/10;
    component.angle=angle;
    const geo=compileScene(trial);
    const batch=traceBatch(geo,0,Math.max(16,Math.round(nominal/maxCost)));
    const r=batch.sensors.find(o=>o.id===sensorId);
    if (!r)throw new Error('探测屏已隐藏或不存在');
    const power=r.energy/Math.max(batch.energy,1e-8);
    // A weak centring term selects the centre of a full-throughput plateau.
    let moment=0,total=0;
    for(let i=0;i<SPOTS;i++) {
      const a=r.spots[3*i]+r.spots[3*i+1]+r.spots[3*i+2];
      moment+=a*(2*(i+.5)/SPOTS-1)**2;total+=a;
    }
    const score=power*(1-.003*moment/Math.max(total,1e-8))-.00000001*Math.abs(delta);
    return {angle,delta,score,power};
  }
  const line=[],step=2*span/96;
  for(let i=0;i<=96;i++){
    line.push(evaluate((i-48)*step,96));
    if(i%8===0)progress?.(i/145);
  }
  const candidates=[];
  for(const item of [...line].sort((a,b)=>b.score-a.score)){
    if(candidates.every(v=>Math.abs(v.delta-item.delta)>step*3))candidates.push(item);
    if(candidates.length>=3)break;
  }
  const original=evaluate(0,6144);
  let best=original;
  candidates.forEach((seed,k)=>{
    let centre=seed.delta, radius=step;
    for(let level=0;level<3;level++) {
      const results=[];
      for(let j=-4;j<=4;j++)results.push(evaluate(centre+j*radius/4,256*(level+1)));
      centre=results.sort((a,b)=>b.score-a.score)[0].delta;
      radius/=3;
      if(radius<.04)break;
    }
    const test=evaluate(centre,6144);
    if(test.score>best.score && test.power>=original.power-1e-8)best=test;
    progress?.(.69+(k+1)*.1);
  });
  return {line,best,origin,original,span};
}
