import { Tracer } from './tracer.mjs';
import { solveAlignment } from './solver.mjs';

let active, token;
self.onmessage=e=>{
  const d=e.data;
  try {
    if(d.command==='align') {
      const result=solveAlignment(d.scene,d.device,d.sensor,d.span,
        progress=>self.postMessage({progress}));
      self.postMessage({result});
      return;
    }
    if (d.scene) {
      active=new Tracer(d.scene);
      token=d.token;
    }
    if (!active || d.token!==token) return;
    const block=active.batch(d.remaining,d.recycle);
    self.postMessage({token,...block},[block.data]);
  } catch (err) {
    self.postMessage({token:d.token,error:String(err?.message||err)});
  }
};
