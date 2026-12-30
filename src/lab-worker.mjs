import { waveSlices } from './diffraction.mjs';
import { solveSpot } from './inverse.mjs';
self.onmessage=({data})=>{
  try{
    if(data.kind==='wave'){
      const gen=waveSlices(data.scene,data.nm,data.options);
      for(;;){
        const step=gen.next();
        if(step.done){
          self.postMessage({result:step.value},[step.value.pixels.buffer]);
          break;
        }
        self.postMessage({progress:step.value});
      }
    }else{
      const result=solveSpot(data.target,data.options);
      self.postMessage({result},[result.image.buffer]);
    }
  }catch(e){self.postMessage({error:e.message});}
};
