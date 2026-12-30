import { runPropagation, waveSlices } from './diffraction.mjs';
import { solveSpot } from './inverse.mjs';

// One job per worker. Cancelling a job stops its computation, not just its UI.
export class LabTask {
  cancel(){
    this.worker?.terminate();this.worker=null;
    this.serial=(this.serial||0)+1;
    clearTimeout(this.timer);
  }
  begin(data,done,fail,progress=()=>{}){
    this.cancel();
    const serial=this.serial;
    const fallback=()=>{
      this.worker?.terminate();this.worker=null;
      if(serial!==this.serial)return;
      const flow=data.kind==='wave'?waveSlices(data.scene,data.nm,data.options):null;
      const tick=()=>{
        if(serial!==this.serial)return;
        try{
          if(!flow){done(solveSpot(data.target,data.options));return;}
          const t=performance.now();
          do{
            const result=flow.next();
            if(result.done){done(result.value);return;}
            progress(result.value);
          }while(performance.now()-t<15);
          this.timer=setTimeout(tick,1);
        }catch(e){fail(e.message);}
      };
      this.timer=setTimeout(tick,1);
    };
    try{
      const url=URL.createObjectURL(new Blob([LAB_SOURCE],{type:'text/javascript'}));
      try{this.worker=new Worker(url);}finally{URL.revokeObjectURL(url);}
      this.worker.onmessage=e=>{
        if(serial!==this.serial)return;
        if(e.data.error)fail(e.data.error);
        else if(e.data.result)done(e.data.result);
        else {progress(e.data.progress);return;}
        if(serial===this.serial)this.cancel();
      };
      this.worker.onerror=e=>{e.preventDefault();if(serial===this.serial)fallback();};
      this.worker.postMessage(data);
    }catch{fallback();}
  }
}
