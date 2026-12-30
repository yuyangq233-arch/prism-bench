import { FourierGrid, PI2, cosPhase, sinPhase, focalStep, planePositions } from './grid.mjs';

function initialTarget(grid,input,z,seed) {
  const {length,shift}=grid;
  if(input.length!==length)throw new Error('目标图案尺寸不匹配');
  let sum=0;
  for(let i=0;i<length;i++)sum+=input[i];
  if(sum<=0)throw new Error('目标画布是空的，先写一个字或画几笔');
  const amp=new Float32Array(length),re=new Float32Array(length),im=new Float32Array(length);
  const norm=length/sum;
  for(let i=0;i<length;i++){
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
    const a=Math.sqrt(input[shift[i]]*norm);
    amp[i]=a;re[i]=a*cosPhase[seed&255];im[i]=a*sinPhase[seed&255];
  }
  return {amp,re,im,z,prop:grid.quadratic(z),input,history:[],last:null};
}

// Alternating amplitude projections. With multiple images each target is projected
// back through its own quadratic phase, then the complex fields are averaged
// before enforcing a single shared, quantised, constant-amplitude pupil.
export class Hologram {
  constructor(n,targets,levels=256,seed=216613626,depths=null) {
    if(![2,4,8,16,32,64,128,256].includes(levels))throw new Error('相位级数无效');
    this.depths=planePositions(targets.length,depths);
    this.grid=new FourierGrid(n);this.n=n;
    this.levels=levels;
    this.layers=targets.map((input,i)=>initialTarget(this.grid,input,this.depths[i]*focalStep(n),seed+i*90335));
    this.mask=new Uint8Array(n*n);
    this.accR=new Float32Array(n*n);this.accI=new Float32Array(n*n);
    this.iteration=0;
  }
  step() {
    const {grid,levels,layers,accR,accI,mask}=this,{length,shift}=grid;
    accR.fill(0);accI.fill(0);
    for(const layer of layers) {
      const {re,im,prop:{c,s}}=layer;
      grid.transform(re,im,true);
      for(let i=0;i<length;i++){
        accR[i]+=re[i]*c[i]+im[i]*s[i];
        accI[i]+=im[i]*c[i]-re[i]*s[i];
      }
    }
    const angleStep=levels/PI2,code=256/levels;
    for(let i=0;i<length;i++){
      mask[i]=(Math.round(Math.atan2(accI[i],accR[i])*angleStep)*code)&255;
    }
    for(const layer of layers) {
      const {amp,re,im,prop,input}=layer;
      grid.forward(mask,prop,re,im);
      let dot=0,inside=0,total=0;
      const last=layer.last||new Float32Array(length);
      for(let i=0;i<length;i++) {
        const at=shift[i],p=re[i]*re[i]+im[i]*im[i],m=Math.sqrt(p);
        last[at]=p;
        total+=p;dot+=amp[i]*m;
        if(input[at]>=32)inside+=p;
        if(m>1e-10){const k=amp[i]/m;re[i]*=k;im[i]*=k;}
        else {re[i]=amp[i];im[i]=0;}
      }
      layer.last=last;
      layer.history.push({similarity:Math.min(1,dot/Math.sqrt(length*total)),efficiency:inside/total});
    }
    this.iteration++;
  }
  field(z,eye=null){
    if(eye!==null)return this.grid.reconstruct(this.mask,z,eye);
    const match=this.layers.find(layer=>Math.abs(layer.z-z)<1e-7);
    return match?.last||this.grid.reconstruct(this.mask,z);
  }
}

// This worker protocol is also runnable on the main thread if workers are unavailable.
export function createWaveProcessor(send) {
  let job=null,grid=null,mask=null,token=0,stopAt=0,focus=0,eye=null,timer=0,scheduled=false;
  function report(full=true) {
    let intensity;
    if(job)intensity=job.field(focus,eye).slice();
    else if(grid&&mask)intensity=grid.reconstruct(mask,focus,eye);
    else return;
    const msg={token,focus,eye,intensity,count:job?.iteration||0,done:!job||job.iteration>=stopAt};
    const buffers=[intensity.buffer];
    if(full){
      msg.mask=(job?.mask||mask).slice();buffers.push(msg.mask.buffer);
      msg.history=job?.layers.map(l=>l.history)||[];
    }
    send(msg,buffers);
  }
  function tick(){
    scheduled=false;
    if(!job||job.iteration>=stopAt)return;
    try{
      job.step();
      if(job.iteration===1||job.iteration>=stopAt||performance.now()-timer>95){
        report();timer=performance.now();
      }
      if(job.iteration<stopAt)queue();
    }catch(e){send({token,error:e.message});job=null;}
  }
  function queue(){
    if(!scheduled){scheduled=true;setTimeout(tick,0);}
  }
  return data=>{
    try{
      if(data.cmd==='solve'){
        token=data.token;grid=mask=null;job=null;
        eye=data.eye??null;
        job=new Hologram(data.n,data.targets,data.levels,undefined,data.depths);
        stopAt=data.iterations;focus=data.focus;timer=0;queue();
      }else if(data.cmd==='import'){
        token=data.token;job=null;mask=data.mask;eye=data.eye??null;
        grid=new FourierGrid(data.n);focus=data.focus;
        if(data.auto){
          const best=grid.bestFocus(mask),copy=mask.slice();focus=best.focus;
          send({token,focus,eye,mask:copy,intensity:best.field,count:0,done:true,auto:true,history:[]},[copy.buffer,best.field.buffer]);
        }else report();
      }else if(data.token===token && data.cmd==='focus'){
        focus=data.focus;eye=data.eye??null;report(false);
      }else if(data.token===token && data.cmd==='refine' && job){
        stopAt+=data.iterations;queue();
      }else if(data.cmd==='pause'){job=null;mask=grid=null;}
    }catch(e){send({token:data.token,error:e.message});}
  };
}
