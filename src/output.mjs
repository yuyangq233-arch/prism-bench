import { STRIDE, newSensors, addSensors, MIN_NM, MAX_NM, BANDS, pulseExtent, pulseTail } from './optics.mjs';
import { BeamEngine } from './engine.mjs';
import { Tracer } from './tracer.mjs';
import { createRenderer } from './render.mjs';
import { compose } from './art.mjs';

export function download(blob,title,extension) {
  const a=document.createElement('a');
  const safe=title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').trim().slice(0,64)||'折光台';
  const url=URL.createObjectURL(blob);
  a.href=url;a.download=safe+extension;
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export function spectrumCSV(sensor,total) {
  let s='\ufeff波长中心_nm,相对发射总能量,相对接收总能量\r\n';
  for(let i=0;i<BANDS;i++) {
    s+=(MIN_NM+i*(MAX_NM-MIN_NM)/(BANDS-1)).toFixed(1)+','+
      (total>0?sensor.bands[i]/total:0).toExponential(8)+','+
      (sensor.energy>0?sensor.bands[i]/sensor.energy:0).toExponential(8)+'\r\n';
  }
  return s;
}
export function encodeCanvas(canvas,type,quality){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
    if(blob&&blob.type===type)resolve(blob);
    else reject(new Error('浏览器未能编码图像，请缩小尺寸后再试'));
  },type,quality));
}
function outputCanvas(width) {
  const c=document.createElement('canvas');
  c.width=width;c.height=width*5/8;
  return c;
}
export function renderPNG(scene,width,options,progress,signal) {
  return new Promise((resolve,reject)=>{
    let renderer=null,out=null,finished=false;
    const release=()=>{
      renderer?.dispose();renderer=null;
      if(out){out.width=out.height=1;out=null;}
    };
    const stop=()=>{
      finished=true;release();
      signal.removeEventListener('abort',abort);
    };
    const fail=err=>{if(!finished){stop();reject(err);}};
    const abort=()=>fail(new DOMException('已取消','AbortError'));
    // The composited backdrop is always opaque and brighter than zero, even
    // in black-background mode. A reset GL context can otherwise yield an
    // all-transparent file without a failed encodeCanvas() promise.
    function verifyFrame(ctx){
      if(ctx.isContextLost?.()||renderer.renderer.gl?.isContextLost())return false;
      for(const [x,y] of [[2,2],[width/2,out.height/2],[width-3,out.height-3]]){
        const p=ctx.getImageData(x,y,1,1).data;
        if(p[3]===255&&(p[0]||p[1]||p[2]))return true;
      }
      return false;
    }
    function render(software){
      if(finished)return;
      let encoding=false;
      const retry=error=>{
        if(finished)return;
        if(software){fail(error);return;}
        release();render(true);
      };
      try{
        renderer=new BeamEngine({exporting:true,software,
          warning:(text,fatal)=>{if(fatal)fail(new Error(text));},
          update:e=>{
            if(finished||encoding||e!==renderer)return;
            progress(.9*Math.min(1,e.samples/e.target));
            if(!e.done)return;
            encoding=true;
            try{
              // Keep the large final composite in system memory. The GL pass
              // already owns a full-resolution HDR texture plus a bloom pyramid.
              out=outputCanvas(width);
              const ctx=out.getContext('2d',{willReadFrequently:true});
              compose(ctx,scene,e.renderer.canvas,e.sensors,options);
              if(!verifyFrame(ctx))throw new Error('导出画布已被重置，请降低导出尺寸');
              encodeCanvas(out,'image/png').then(blob=>{
                if(finished||e!==renderer)return;
                if(!verifyFrame(ctx)){retry(new Error('图像写入时画布已被重置'));return;}
                stop();progress(1);resolve(blob);
              }).catch(retry);
            }catch(error){retry(error);}
          }});
        renderer.resize(width);renderer.reset(scene,2);
      }catch(error){retry(error);}
    }
    if(signal.aborted)return abort();
    signal.addEventListener('abort',abort);
    render(location.hash==='#cpu');
  });
}

// Minimal lossless container assembly. Each input is a full, opaque, independent
// still image encoded by the browser. Never concatenate RIFF file headers.
const textBytes=s=>new TextEncoder().encode(s);
const uint24=x=>new Uint8Array([x&255,(x>>>8)&255,(x>>>16)&255]);
function uint32(v){
  const a=new Uint8Array(4);new DataView(a.buffer).setUint32(0,v,true);return a;
}
function chunk(kind,parts) {
  const size=parts.reduce((a,p)=>a+(p.byteLength??p.size),0);
  return new Blob([textBytes(kind),uint32(size),...parts,new Uint8Array(size%2)]);
}
export async function webpFrame(blob,w,h,duration) {
  const bytes=new Uint8Array(await blob.arrayBuffer()),view=new DataView(bytes.buffer);
  const id=i=>String.fromCharCode(...bytes.subarray(i,i+4));
  if(id(0)!=='RIFF'||id(8)!=='WEBP')throw new Error('浏览器未返回 WebP 图片');
  const parts=[uint24(0),uint24(0),uint24(w-1),uint24(h-1),uint24(duration),new Uint8Array([2])];
  let found=false;
  for(let i=12;i+8<=bytes.length;) {
    const kind=id(i),n=view.getUint32(i+4,true),end=i+8+n+(n&1);
    if(end>bytes.length)throw new Error('WebP 数据不完整');
    if(kind==='VP8 '||kind==='VP8L'||kind==='ALPH')parts.push(bytes.subarray(i,end));
    if(kind==='VP8 '||kind==='VP8L')found=true;
    i=end;
  }
  if(!found)throw new Error('没有可以写入动画的图像帧');
  return chunk('ANMF',parts);
}
export function animatedWebP(frames,width,height) {
  const ext=chunk('VP8X',[new Uint8Array([2,0,0,0]),uint24(width-1),uint24(height-1)]);
  const anim=chunk('ANIM',[new Uint8Array(6)]);
  const body=new Blob([textBytes('WEBP'),ext,anim,...frames]);
  return new Blob([textBytes('RIFF'),uint32(body.size),body],{type:'image/webp'});
}
export async function renderAnimation(scene,width,options,progress,signal) {
  const frames=[],tracer=new Tracer(scene),render=createRenderer(location.hash==='#cpu');
  const out=outputCanvas(width),base=outputCanvas(width),ctx=out.getContext('2d',{alpha:false});
  const stats=newSensors(tracer.geo),rays=[];
  const check=()=>{if(signal.aborted)throw new DOMException('已取消','AbortError');};
  try{
    render.resize(width,out.height);
    let count=0,samples=0;
    while(tracer.lights && count<(render.hardware?44000:9500) && samples<16384){
      check();
      const packet=tracer.batch(1536);
      addSensors(stats,packet.sensors);
      rays.push(new Float32Array(packet.data,0,packet.offset));
      samples+=packet.samples;count+=packet.offset/STRIDE;
      await new Promise(r=>setTimeout(r,0));
    }
    compose(base.getContext('2d'),scene,null,stats,options);
    const frameCount=options.frameCount||96;
    const extent=options.distance||pulseExtent(rays),trail=pulseTail(extent);
    for(let i=0;i<frameCount;i++) {
      check();render.clear();
      const time=i/frameCount*extent;
      for(const packet of rays)render.draw(packet,time,trail);
      render.show(samples,scene.exposure,scene.bloom);
      ctx.globalCompositeOperation='source-over';ctx.drawImage(base,0,0);
      ctx.globalCompositeOperation='screen';ctx.drawImage(render.canvas,0,0);
      const image=await encodeCanvas(out,'image/webp',.93);
      frames.push(await webpFrame(image,width,out.height,Math.round((i+1)*4000/frameCount)-Math.round(i*4000/frameCount)));
      progress((i+1)/frameCount);
    }
    check();return animatedWebP(frames,width,out.height);
  }finally{
    render.dispose();out.width=out.height=base.width=base.height=1;
  }
}
