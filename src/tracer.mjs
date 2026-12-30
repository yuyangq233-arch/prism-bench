import { STRIDE, compileScene, traceBatch } from './optics.mjs';

// Fixed upper bound on memory. The client requests the next packet only when
// it has incorporated the current one. Discarded scenes never queue long jobs.
export class Tracer {
  constructor(scene) {
    this.geo=compileScene(scene);
    this.sample=0;
    this.chunk=512;
    this.lights=this.geo.lights.length;
  }
  batch(remaining,recycle=null) {
    const cap=98304*STRIDE;
    const data=new Float32Array(recycle?.byteLength===cap*4?recycle:new ArrayBuffer(cap*4));
    let n=Math.max(1,Math.min(remaining,Math.floor(this.chunk/Math.max(1,this.lights))));
    let result;
    for (;;) {
      result=traceBatch(this.geo,this.sample,n,data);
      if(!result.overflow) break;
      if(n<=1) throw new Error('单束光线超出追迹缓存');
      n=Math.floor(n/2);
    }
    this.sample+=n;
    this.chunk=Math.min(4096,Math.max(12,Math.floor(24576*result.rays*STRIDE/Math.max(1,result.offset))));
    return {...result,data:data.buffer};
  }
}
