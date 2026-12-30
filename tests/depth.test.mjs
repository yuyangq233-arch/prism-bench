import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FourierGrid, focalStep, focalSweep, followPlane, planePositions, sweepStart } from '../src/grid.mjs';
import { Hologram,createWaveProcessor } from '../src/wave.mjs';
import { embedFocus,focusFromPNG } from '../src/phase-file.mjs';
import { postcardData } from '../src/card.mjs';

const mean=a=>a.reduce((s,n)=>s+n,0)/a.length;
const near=(a,b,tol=1e-5)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' differs from '+b);
function patterns(n,layers){
  return Array.from({length:layers},(_,j)=>Uint8Array.from({length:n*n},(_,i)=>{
    const x=(i%n+.5)/n,y=(Math.floor(i/n)+.5)/n,t=j*2*Math.PI/layers;
    return Math.hypot(x-.5-.29*Math.cos(t),y-.5-.29*Math.sin(t))<.056?255:0;
  }));
}
test('three to six layers are each recoverable from only one shared quantised phase pupil',()=>{
  for(const count of [3,4,5,6]){
    const n=128,targets=patterns(n,count);
    const depths=count===3?[-.95,-.25,.86]:planePositions(count);
    const job=new Hologram(n,targets,256,31,depths);
    for(let k=0;k<16;k++)job.step();
    const plate=job.mask.slice();
    const g=new FourierGrid(n);
    for(const [j,z] of depths.entries()){
      const field=g.reconstruct(plate,focalStep(n)*z);
      near(mean(field),1);
      const energy=targets.map(target=>field.reduce((sum,v,i)=>sum+(target[i]?v:0),0)/field.length);
      assert.equal(energy.indexOf(Math.max(...energy)),j);
      assert.ok(energy[j]>.105,JSON.stringify(energy));
      assert.deepEqual(job.layers[j].last,field);
      near(energy[j],job.layers[j].history.at(-1).efficiency);
      assert.ok(job.layers[j].history.at(-1).similarity>job.layers[j].history[0].similarity);
    }
    near(mean(g.reconstruct(plate,.47*focalStep(n))),1);
  }
});
test('continuous sweeps pause at every specified layer and reverse without a jump',()=>{
  for(const depths of [[0],[-1,1],[-.94,-.87+.05,.26,1],planePositions(6)]){
    for(let i=0;i<depths.length;i++){
      const p=depths.length===1?.5:i/(depths.length-1);
      near(focalSweep(depths,p),depths[i]);near(focalSweep(depths,2-p),depths[i]);
      near(followPlane(depths,depths[i]),depths[(i+1)%depths.length]);
    }
    for(let j=0;j<101;j++){
      const z=focalSweep(depths,j/100);
      near(focalSweep(depths,sweepStart(depths,z)),z);
    }
  }
  assert.deepEqual(planePositions(2),[-1,1]);
  assert.deepEqual(planePositions(3),[-1,0,1]);
});
test('bad or degenerate depths and observation pupils are rejected',()=>{
  for(const d of [[0,0],[0,.04],[.5,-.5],[-1,NaN,1],[-1.2,1],[2],[],[0,1,2,3,4,5,6]])
    assert.throws(()=>planePositions(d.length,d));
  assert.throws(()=>new FourierGrid(32).reconstruct(new Uint8Array(1024),0,2));
});
test('a laterally translated sub-aperture yields opposite defocus parallax around focus',()=>{
  const n=128,g=new FourierGrid(n),mask=new Uint8Array(n*n);
  const centroid=(z,eye)=>{
    const p=g.reconstruct(mask,z,eye);near(mean(p),1);
    return p.reduce((a,v,i)=>a+(i%n-n/2)*v,0)/p.length;
  };
  near(centroid(0,1),0,.001);
  near(centroid(3,1),5.4,.01);
  near(centroid(-3,1),-5.4,.01);
  near(centroid(3,-1),-5.4,.01);
});
test('encoded depth metadata is validated and keeps all PNG samples intact',()=>{
  const example=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLvAAAAAASUVORK5CYII=','base64'));
  const z=[-.976,-.323,.208,.93];
  const tagged=embedFocus(example,z);
  assert.deepEqual(focusFromPNG(tagged),z);
  assert.deepEqual(tagged.slice(0,33),example.slice(0,33));
  assert.deepEqual(tagged.slice(33+tagged.length-example.length),example.slice(33));
  tagged[57]^=1;assert.equal(focusFromPNG(tagged),null);
  assert.equal(focusFromPNG(example),null);
});
test('cards store only the shared mask, the display settings and layer positions',()=>{
  const mask=new Uint8Array(128*128),depths=planePositions(6);
  const data=postcardData(mask,128,'景深',{depths,eye:-.2});
  assert.equal(data.eye,-.2);assert.deepEqual(data.depths,depths);
  assert.deepEqual(Array.from(Buffer.from(data.codes,'base64')),Array.from(mask));
  assert.ok(!Object.hasOwn(data,'images')&&!Object.hasOwn(data,'targets'));
});
test('worker retains custom positions on refine and refocus with a moving pupil',async()=>{
  const n=64,depths=[-.76,.13,.95],targets=patterns(n,3);
  const result=await new Promise((resolve,reject)=>{
    const send=createWaveProcessor(msg=>{
      if(msg.error){reject(Error(msg.error));return;}
      if(!msg.done)return;
      if(msg.count===3){send({cmd:'refine',token:1,iterations:1});return;}
      if(msg.mask){
        const verify=new FourierGrid(n).reconstruct(msg.mask,.13*focalStep(n));
        assert.deepEqual(msg.intensity,verify);
        resolve({send,mask:msg.mask,records:msg.history});
      }
    });
    send({cmd:'solve',n,token:1,levels:256,targets,depths,focus:.13*focalStep(n),iterations:3});
  });
  assert.equal(result.records.length,3);assert.ok(result.records.every(t=>t.length===4));
  let output;
  const dec=createWaveProcessor(m=>output=m);
  dec({cmd:'import',n,mask:result.mask,focus:0,token:2});
  dec({cmd:'focus',focus:-.76*focalStep(n),eye:.5,token:2});
  assert.deepEqual(output.intensity,new FourierGrid(n).reconstruct(result.mask,-.76*focalStep(n),.5));
});
