import { RAD, clamp } from './geometry.mjs';
import { softAperture } from './jones.mjs';
import { make, sceneOf } from './scenes.mjs';

export const SPOT_SIDE=64;
const NPIX=SPOT_SIDE*SPOT_SIDE;
export function spotSimilarity(a,b){
  let aa=0,bb=0,ab=0;
  for(let i=0;i<NPIX;i++){aa+=a[i]*a[i];bb+=b[i]*b[i];ab+=a[i]*b[i];}
  return aa*bb>0?clamp(ab/Math.sqrt(aa*bb),0,1):0;
}

// Non-negative matching pursuit with variable-width Gaussian atoms. The
// residual is updated after each coordinate move, including amplitude changes.
function spotAtom(residual,x,y,sigma){
  const lo=Math.max(0,Math.floor(x-3*sigma)),hi=Math.min(63,Math.ceil(x+3*sigma));
  const top=Math.max(0,Math.floor(y-3*sigma)),bottom=Math.min(63,Math.ceil(y+3*sigma));
  const k=-.5/(sigma*sigma);
  const row=new Float64Array(hi-lo+1);
  for(let i=lo;i<=hi;i++)row[i-lo]=Math.exp((i-x)**2*k);
  let dot=0,sum=0;
  for(let j=top;j<=bottom;j++){
    const w=Math.exp((j-y)**2*k);
    for(let i=lo;i<=hi;i++){
      const v=w*row[i-lo];
      dot+=residual[i+j*64]*v;sum+=v*v;
    }
  }
  const amp=Math.max(0,dot/sum);
  return {x,y,sigma,amp,gain:amp*amp*sum,top,bottom,lo,hi};
}
function paintAtom(residual,p,scale){
  const k=-.5/(p.sigma*p.sigma);
  for(let y=p.top;y<=p.bottom;y++)for(let x=p.lo;x<=p.hi;x++){
    residual[y*64+x]+=scale*p.amp*Math.exp(((x-p.x)**2+(y-p.y)**2)*k);
  }
}
function localFit(error,p,steps){
  let best=p;
  for(let j=0;j<steps;j++){
    const move=Math.max(.14,best.sigma*.57*(.63**j)),a=best;
    for(const [dx,dy,ds] of [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-.52],[0,0,.52]]){
      const q=spotAtom(error,clamp(a.x+dx*move,0,63),clamp(a.y+dy*move,0,63),clamp(a.sigma+ds*move,.64,12));
      if(q.gain>best.gain)best=q;
    }
  }
  return best;
}
function fitSpots(pixels,budget){
  const max=Math.max(...pixels);
  if(!max)throw new Error('画板是空的，请画出希望屏幕上出现的光斑。');
  const error=Float64Array.from(pixels,v=>v/max);
  const atoms=[];
  for(let k=0;k<budget;k++){
    let best=null,peak=0,idx=0;
    for(let j=0;j<NPIX;j++)if(error[j]>peak){peak=error[j];idx=j;}
    if(peak<.02)break;
    for(const sigma of [.8,1.35,2.3,3.6,5.5,8,11]){
      const p=spotAtom(error,idx%64,idx>>6,sigma);
      if(!best||p.gain>best.gain)best=p;
    }
    best=localFit(error,best,5);
    if(!(best.gain>.00025))break;
    paintAtom(error,best,-1);atoms.push(best);
    if(k%6===5)polish(1);
  }
  function polish(rounds){
    for(let it=0;it<rounds;it++)for(let j=0;j<atoms.length;j++){
      const p=atoms[j];paintAtom(error,p,1);
      atoms[j]=localFit(error,spotAtom(error,p.x,p.y,p.sigma),5);
      paintAtom(error,atoms[j],-1);
    }
  }
  polish(4);
  return atoms.filter(p=>p.amp>.004).sort((a,b)=>a.y-b.y||a.x-b.x);
}

// Each lamp emits a collimated, truncated Gaussian in both transverse
// dimensions. At the lens the ray slope changes from m to m - height/f.
// Re-sample it from the actual positions and angles, without using targets.
function beamAxis(offset,slope,width,origin,lensX,lensCentre,focal,half,screenX,centre,pitch,samples){
  const through=new Float64Array(64),bypass=new Float64Array(64),free=new Float64Array(64);
  let inside=0;
  for(let j=0;j<samples;j++){
    const h=offset+width*softAperture((j+.5)/samples-.5)+(lensX-origin)*slope-lensCentre;
    const hit=Math.abs(h)<=half;
    const straight=lensCentre+h+slope*(screenX-lensX)-centre;
    const bin=Math.floor(straight/pitch+32);
    if(bin>=0&&bin<64){free[bin]++;if(hit)bypass[bin]++;}
    if(!hit)continue;
    inside++;
    const b=Math.floor((straight-h*(screenX-lensX)/focal)/pitch+32);
    if(b>=0&&b<64)through[b]++;
  }
  return {through,bypass,free,inside};
}
export function predictSpot(scene,samples=1024){
  const visible=scene.objects.filter(o=>!o.hidden),lights=visible.filter(o=>o.type==='light');
  const lens=visible.find(o=>o.type==='thin'),det=visible.find(o=>o.type==='sensor');
  if(!lens||!det||!lights.length||visible.length!==lights.length+2||lens.angle||det.angle||lens.x>=det.x||
     lights.some(s=>s.x>=lens.x||s.fan||!s.soft||Math.abs(s.angle)>60)){
    throw new Error('面阵预览需要平行高斯束、竖直薄透镜和竖直探测屏，按从左到右排列。');
  }
  const out=new Float64Array(NPIX),pitch=det.size/64;
  let input=0,captured=0,focused=0;
  for(const s of lights){
    const u=beamAxis(s.z,Math.tan(s.tilt*RAD),s.size,s.x,lens.x,0,lens.focal,lens.size/2,det.x,0,pitch,samples);
    const v=beamAxis(s.y,Math.tan(s.angle*RAD),s.size/Math.cos(s.angle*RAD),s.x,lens.x,lens.y,lens.focal,lens.size/2,det.x,det.y,pitch,samples);
    const w=s.power/(samples*samples);
    input+=s.power;focused+=w*u.inside*v.inside;
    for(let y=0;y<64;y++){
      if(!(v.through[y]||v.free[y]))continue;
      for(let x=0;x<64;x++){
        const p=w*(u.through[x]*v.through[y]+u.free[x]*v.free[y]-u.bypass[x]*v.bypass[y]);
        out[y*64+x]+=p;captured+=p;
      }
    }
  }
  return {image:out,capture:captured/input,intercept:focused/input,
    similarity:det.target?spotSimilarity(out,det.target):null};
}

// Back-propagate target centres through a candidate thin lens. Distribute the
// pupils along the lens to separate emitters and evaluate the whole layout.
function designCandidate(atoms,det,lightX,lensX,focal,nm){
  const pitch=det.size/64,D=det.x-lensX,M=1-D/focal;
  const strongest=Math.max(...atoms.map(p=>p.amp*p.sigma*p.sigma));
  const count=atoms.length,lights=[];
  let aperture=0,penalty=0;
  for(let i=0;i<count;i++){
    const p=atoms[i],y=(p.y-31.5)*pitch,z=(p.x-31.5)*pitch;
    const pupilY=count===1?y*.85:((i+.5)/count-.5)*482;
    const pupilZ=.7*z,slope=(y-M*pupilY)/D,dz=(z-M*pupilZ)/D;
    const angle=Math.atan(slope)/RAD,tilt=Math.atan(dz)/RAD;
    const width=6*p.sigma*pitch/M;
    const x=lightX+(i%4)*51;
    const sourceY=det.y+pupilY-(lensX-x)*slope,sourceZ=pupilZ-(lensX-x)*dz;
    if(sourceY<1||sourceY>999||Math.abs(sourceZ)>800||x>=lensX)return null;
    const size=clamp(width*Math.cos(angle*RAD),1,860);
    const power=clamp(235*p.amp*p.sigma*p.sigma/strongest,1,500);
    const s=make('light',x,sourceY,{white:false,nm,angle,tilt,soft:true,z:sourceZ,size,power});
    lights.push(s);
    const radius=Math.max(Math.abs(pupilY),Math.abs(pupilZ))+width/2;
    aperture=Math.max(aperture,radius);
    penalty+=Math.max(0,radius-475)**2/10000+Math.max(0,width-860)**2/10000;
    penalty+=Math.max(0,width/2+Math.abs(sourceY-500)-495)**2/10000;
    penalty+=.025*(slope*slope+dz*dz);
  }
  const lens=make('thin',lensX,det.y,{focal,size:clamp(2*aperture+12,280,980)});
  const scene=sceneOf('逆向设计 · 光斑', [...lights,lens,det],{exposure:clamp(1.3/Math.sqrt(count/5),.32,2),bloom:.85,reflections:false});
  const result=predictSpot(scene,256);
  const score=result.similarity-.24*(1-result.intercept)-.01*penalty/count-.0025*lens.size/980;
  return {scene,score};
}
export function solveSpot(input,{budget=28,nm=505,screen=320}={}){
  if(!input||input.length!==NPIX||!Number.isInteger(budget)||budget<1||budget>40||
    !Number.isFinite(nm)||nm<390||nm>720||!Number.isFinite(screen)||screen<120||screen>480||
    Array.from(input).some(v=>!Number.isFinite(v)||v<0||v>255))throw new Error('目标光斑或光路约束超出范围');
  const target=Array.from(input,v=>Math.round(v));
  const atoms=fitSpots(target,budget);
  if(!atoms.length)throw new Error('目标画板没有可用的亮点');
  const det=make('sensor',1460,500,{size:screen,target});
  let best=null;
  for(const lx of [470,600,730,860])for(const mag of [.22,.34,.48,.62,.73])for(const sx of [90,195]){
    const focal=Math.round((det.x-lx)/(1-mag));
    const test=designCandidate(atoms,det,sx,lx,focal,nm);
    if(test&&(!best||test.score>best.score))best=test;
  }
  if(!best)throw new Error('此构型超出工作台，请缩小成像范围');
  const result=predictSpot(best.scene,2048);
  return {scene:best.scene,beams:atoms.length,...result};
}
