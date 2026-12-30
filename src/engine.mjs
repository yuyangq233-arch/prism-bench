import { STRIDE, addSensors, compileScene, newSensors, pulseExtent, pulseTail } from './optics.mjs';
import { Tracer } from './tracer.mjs';
import { createRenderer } from './render.mjs';

// Keep at most one packet in transit. A pointer drag can invalidate a frame
// without filling the worker queue or presenting stale packets to a new scene.
export class BeamEngine {
  constructor({mount,update,warning,software=false,exporting=false}) {
    this.mount=mount;this.update=update;this.warning=warning;
    this.token=0;this.busy=false;this.disposed=false;this.exporting=exporting;
    this.worker=null;this.width=0;this.pending=0;this.local=null;
    this.pulse=-1;
    this.extent=2400;
    try {
      const url=URL.createObjectURL(new Blob([WORKER_SOURCE],{type:'text/javascript'}));
      this.worker=new Worker(url);
      URL.revokeObjectURL(url);
      this.worker.onmessage=e=>this.receive(e.data);
      this.worker.onerror=e=>{
        e.preventDefault();this.worker?.terminate();this.worker=null;this.busy=false;
        if(!this.disposed && this.scene) this.reset(this.scene,this.quality);
      };
    } catch {this.worker=null;}
    this.renderer=createRenderer(software);
    this.install();
  }
  install(){
    const canvas=this.renderer.canvas;
    if(this.mount) this.mount.replaceChildren(canvas);
    canvas.addEventListener('webglcontextlost',e=>{
      e.preventDefault();
      if(!this.disposed && this.renderer.canvas===canvas) this.switchToCPU();
    });
  }
  switchToCPU(){
    if(this.disposed || !this.renderer.hardware) return;
    const old=this.renderer;
    this.renderer=createRenderer(true);this.install();old.dispose();
    this.warning?.('已切换到 CPU 渲染');
    if(this.width) this.resize(this.width,true);
    if(this.scene) this.reset(this.scene,this.quality);
  }
  resize(width,force=false){
    width=Math.max(8,Math.ceil(width/8)*8);
    if(!force && width===this.width) return false;
    this.width=width;
    const w=this.renderer.hardware||this.exporting?width:Math.min(width,1152);
    try {this.renderer.resize(w,w*5/8);}
    catch (error){ if(this.renderer.hardware) this.switchToCPU(); else throw error; }
    return true;
  }
  reset(scene,quality=1) {
    this.token++;this.scene=scene;this.quality=quality;
    this.geo=compileScene(scene);this.sensors=newSensors(this.geo);
    this.fresh=true;this.samples=0;this.segments=0;this.energy=0;this.rays=0;
    this.lost=0;this.done=false;this.frames=[];
    const count=this.geo.lights.length;
    this.target=Math.max(1,Math.floor((this.exporting?147456:[8192,49152,196608][quality])/Math.max(count,1)));
    if(!this.renderer.hardware) this.target=Math.min(this.target,this.exporting?24576:6144);
    this.segmentBudget=this.exporting?2400000:[120000,660000,2200000][quality];
    if(!this.renderer.hardware) this.segmentBudget=this.exporting?410000:110000;
    this.pulseTarget=this.renderer.hardware?25000:5000;
    if(!count) {
      this.done=true;this.renderer.clear();this.present();this.update?.(this);
    } else this.queue();
  }
  queue(){
    if(this.pending || this.disposed||this.done || this.busy) return;
    this.pending=requestAnimationFrame(()=>{
      this.pending=0;
      if (this.disposed || this.done || this.busy) return;
      this.send();
    });
  }
  send() {
    const data={token:this.token,remaining:Math.max(1,this.target-this.samples),recycle:this.recycle};
    if(this.fresh) {data.scene=this.scene;this.fresh=false;}
    this.recycle=null;this.busy=true;
    if(!this.worker) {
      const scene=data.scene && structuredClone(data.scene);
      setTimeout(()=>{
        if(this.disposed)return;
        if(scene)this.local=new Tracer(scene);
        const packet=this.local.batch(data.remaining,data.recycle);
        this.receive({token:data.token,...packet});
      },0);
    } else this.worker.postMessage(data,data.recycle?[data.recycle]:[]);
  }
  receive(packet) {
    this.busy=false;
    if(this.disposed)return;
    this.recycle=packet.data;
    if(packet.token!==this.token || this.done) {this.queue();return;}
    if(packet.error) {
      this.done=true;this.warning?.(packet.error,true);return;
    }
    const arr=new Float32Array(packet.data,0,packet.offset);
    if (this.segments<this.pulseTarget && !this.exporting) {
      this.frames.push({data:arr.slice(),samples:packet.samples});
    }
    if(!this.samples) this.renderer.clear();
    if(this.pulse<0) this.renderer.draw(arr);
    this.samples+=packet.samples;this.rays+=packet.rays;this.segments+=packet.offset/STRIDE;
    this.energy+=packet.energy;this.lost+=packet.truncated;
    addSensors(this.sensors,packet.sensors);
    if(this.segments>0) {
      const cap=Math.ceil(this.segmentBudget*this.samples/this.segments);
      this.target=Math.min(cap,this.target);
    }
    if(this.pulse>=0 && this.segments>=this.pulseTarget) this.done=true;
    this.done ||= this.samples>=this.target;
    if(this.done&&!this.exporting)this.extent=pulseExtent(this.frames.map(f=>f.data));
    if (this.done || !this.exporting && (this.samples===packet.samples || performance.now()-this.lastFrame>72)) {
      this.present();
    }
    this.update?.(this);
    if(!this.done) {
      if(this.exporting && this.worker)this.send();else this.queue();
    }
  }
  present() {
    if(this.disposed||!this.width||!this.scene)return;
    let samples=this.samples;
    if(this.pulse>=0) {
      this.renderer.clear();
      samples=0;
      for(const frame of this.frames) {
        this.renderer.draw(frame.data,this.pulse,pulseTail(this.extent));
        samples+=frame.samples;
      }
    }
    try {this.renderer.show(samples,this.scene.exposure,this.scene.bloom);}
    catch(e) {if(this.renderer.hardware)this.switchToCPU();else this.warning?.(e.message,true);}
    this.lastFrame=performance.now();
  }
  dispose() {
    this.disposed=true;
    if(this.pending) cancelAnimationFrame(this.pending);
    this.worker?.terminate(); this.renderer.dispose();this.frames=[];this.recycle=null;
  }
}
