import assert from 'node:assert/strict';
import test from 'node:test';
import { FourierGrid, focalStep } from '../src/grid.mjs';
import { Hologram, createWaveProcessor } from '../src/wave.mjs';

function near(a,b,epsilon=1e-5) {
  assert.ok(Number.isFinite(a) && Math.abs(a-b)<epsilon, a+' not close to '+b);
}
function testImages(n){
  const a=new Uint8Array(n*n),b=new Uint8Array(n*n);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    if(Math.hypot(x/n-.26,y/n-.46)<.12)a[y*n+x]=255;
    if(x/n>.62 && x/n<.78 && y/n>.23 && y/n<.7)b[y*n+x]=255;
  }
  return [a,b];
}
function frac(field,target) {
  return field.reduce((a,v,i)=>a+(target[i]?v:0),0)/field.length;
}
test('FFT agrees with a direct complex DFT in two dimensions',()=>{
  const n=8,g=new FourierGrid(n),re=Float32Array.from({length:n*n},(_,i)=>Math.sin(i*.7));
  const im=Float32Array.from(re,(_,i)=>Math.cos(i*.41));
  const x=re.slice(),y=im.slice();
  g.transform(x,y);
  for(let v=0;v<n;v++)for(let u=0;u<n;u++){
    let r=0,t=0;
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const ang=-2*Math.PI*(u*i+v*j)/n,c=Math.cos(ang),s=Math.sin(ang);
      const k=j*n+i;
      r+=re[k]*c-im[k]*s;t+=re[k]*s+im[k]*c;
    }
    near(x[v*n+u],r/n);near(y[v*n+u],t/n);
  }
});
test('unitary energy and forward-inverse roundtrip at multiple powers of two',()=>{
  for(const n of [4,16,64,128]) {
    const g=new FourierGrid(n);
    const a=Float32Array.from({length:n*n},(_,i)=>Math.sin(i*.016)+.2);
    const b=Float32Array.from(a,(_,i)=>.5*Math.cos(i*.173));
    const x=a.slice(),y=b.slice();
    const power=()=>x.reduce((t,v,i)=>t+v*v+y[i]*y[i],0);
    const energy=power();g.transform(x,y);near(power()/energy,1,1e-6);
    g.transform(x,y,true);
    for(let j=0;j<n*n;j++){near(x[j],a[j]);near(y[j],b[j]);}
  }
});
test('uniform phase makes one central Fourier spot',()=>{
  const n=64,g=new FourierGrid(n),mask=new Uint8Array(n*n);
  mask.fill(42);
  const plane=g.reconstruct(mask);
  near(plane[(n/2)*n+n/2]/(n*n),1,1e-6);
  near(plane[12],0);near(plane[1],0);
});
test('a linear phase ramp deflects the spot by the predicted number of bins',()=>{
  const n=32,g=new FourierGrid(n),mask=new Uint8Array(n*n);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)mask[y*n+x]=(256*(3*x-4*y)/n)&255;
  const field=g.reconstruct(mask);
  near(field[(n/2-4)*n+n/2+3]/field.length,1,1e-6);
});
test('single-plane updates improve correlation and respect discrete phase levels',()=>{
  for(const levels of [2,4,16,256]){
    const n=64,job=new Hologram(n,testImages(n).slice(0,1),levels);
    for(let i=0;i<12;i++)job.step();
    const h=job.layers[0].history;
    for(let i=1;i<h.length;i++)assert.ok(h[i].similarity>=h[i-1].similarity-1e-5);
    assert.ok(job.mask.every(x=>x%(256/levels)===0));
    assert.ok(h.at(-1).similarity>.51);
    assert.ok(h.at(-1).efficiency<=1);
  }
});
test('one common phase mask reconstructs distinct off-axis targets without the source images',()=>{
  const n=128,targets=testImages(n);
  const opt=new Hologram(n,targets);
  for(let i=0;i<24;i++)opt.step();
  const plate=opt.mask.slice();
  const g=new FourierGrid(n);
  const a=g.reconstruct(plate,-focalStep(n)),b=g.reconstruct(plate,focalStep(n));
  assert.ok(frac(a,targets[0])>frac(a,targets[1])*4);
  assert.ok(frac(b,targets[1])>frac(b,targets[0])*4);
  assert.ok(frac(a,targets[0])>.35);
  assert.ok(frac(b,targets[1])>.35);
  for(let i=0;i<2;i++){
    const f=i?b:a;
    const m=opt.layers[i].history.at(-1);
    near(m.efficiency,frac(f,targets[i]),1e-5);
    near(f.reduce((total,v)=>total+v,0)/f.length,1,1e-6);
    assert.deepEqual(opt.layers[i].last,f);
  }
});
test('phase-only inputs conserve total energy through a focus sweep',()=>{
  const g=new FourierGrid(128),a=new Uint8Array(g.length);
  for(let i=0;i<g.length;i++)a[i]=i*i+i*7;
  for(const z of [-10,-4.3,-1,0,1,2.2,10])near(g.reconstruct(a,z).reduce((t,v)=>t+v,0)/g.length,1,1e-6);
});
test('focus selection finds the single or dual target plane using only mask pixels',()=>{
  const n=64,grid=new FourierGrid(n);
  for(const count of [1,2]){
    const job=new Hologram(n,testImages(n).slice(0,count));
    for(let i=0;i<16;i++)job.step();
    const best=grid.bestFocus(job.mask);
    assert.equal(Math.abs(best.focus),count===1?0:focalStep(n));
    assert.deepEqual(best.field,grid.reconstruct(job.mask,best.focus));
  }
});
test('same target creates a deterministic result even with continuation',()=>{
  const a=new Hologram(32,testImages(32)),b=new Hologram(32,testImages(32));
  for(let i=0;i<16;i++){a.step();if(i===9)a.field(1.74);b.step();}
  assert.deepEqual(a.mask,b.mask);
});
test('invalid inputs fail before entering the iterative solver',()=>{
  assert.throws(()=>new FourierGrid(36));
  assert.throws(()=>new Hologram(32,[new Uint8Array(1024)]));
  assert.throws(()=>new Hologram(32,testImages(32),13));
  assert.throws(()=>new Hologram(32,[]));
  assert.throws(()=>new Hologram(32,testImages(64)));
  assert.throws(()=>new FourierGrid(32).reconstruct(new Uint8Array(3)));
});
test('worker protocol cancels stale calculations, supports refocus and continuation',async()=>{
  const messages=[];
  let signal;
  const done=new Promise(r=>{signal=r;});
  const send=createWaveProcessor(msg=>{
    messages.push(msg);
    if(msg.count===4 && msg.done)signal();
  });
  send({cmd:'solve',token:1,n:64,targets:testImages(64),levels:16,iterations:10,focus:0});
  send({cmd:'solve',token:2,n:64,targets:testImages(64),levels:256,iterations:4,focus:0});
  await done;
  assert.ok(messages.every(m=>m.token===2));
  send({cmd:'focus',token:2,focus:.5});
  assert.equal(messages.at(-1).focus,.5);
  const plate=messages.find(m=>m.done&&m.mask).mask;
  const same=messages.at(-1).intensity;
  send({cmd:'import',token:3,n:64,focus:.5,mask:plate});
  assert.deepEqual(messages.at(-1).intensity,same);
  assert.equal(messages.at(-1).history.length,0);
  send({cmd:'pause'});
});
