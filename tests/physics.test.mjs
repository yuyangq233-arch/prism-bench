import test from 'node:test';
import assert from 'node:assert/strict';
import { HEIGHT, WIDTH, RAD, wrapAngle, world, local, contains, validPolygon, contour, compileGeometry, intersect } from '../src/geometry.mjs';
import { traceBatch, traceProbe, compileScene, mediumMask, mediumIndex, refractiveIndex, fresnel, snell, rgbAt, passband, halton, STRIDE } from '../src/optics.mjs';
import { make, sceneOf, presets, validate, names, duplicate } from '../src/scenes.mjs';
import { Tracer } from '../src/tracer.mjs';
import { solveAlignment } from '../src/solver.mjs';
import { spectrumCSV, webpFrame, animatedWebP } from '../src/output.mjs';

function near(a,b,eps=1e-7) {
  assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=eps, a+' is not close to '+b);
}
const beam=(x=100,y=500,angle=0)=>make('light',x,y,{angle,size:10});
const bench=(...objects)=>compileScene(sceneOf('test',objects));
const path=(g,nm=550)=>traceProbe(g,null,nm);
const batch=(g,n=256)=>traceBatch(g,0,n);
function energy(r){
  near(r.energy,r.escaped+r.absorbed+r.truncated,Math.max(1,r.energy)*1e-10);
}
test('local/world transforms and aliases at wrap boundary',()=>{
  for(const angle of [-180,-119.3,-90,0,18.55,90,180]){
    const o={x:32,y:100,angle},p=world(o,53,19),q=local(o,p.x,p.y);
    near(q.x,53);near(q.y,19);
  }
  near(wrapAngle(540),-180);near(wrapAngle(-372),-12);
});
test('centroid, winding and edits to concave glass',()=>{
  const pts=[[-60,-60],[60,-60],[60,60],[0,12],[-60,60]];
  const o=make('poly',600,500,{points:pts});
  assert.ok(validPolygon(pts));assert.ok(contains(o,600,500));assert.ok(!contains(o,600,540));
  assert.ok(!validPolygon([[0,0],[10,10],[10,0],[0,10]]));
  assert.ok(validPolygon([[0,0],[20,0],[20,20],[40,20],[40,0],[60,0],[60,40],[0,40]]));
  assert.ok(!validPolygon([[0,0],[10,10],[0,0]]));
  assert.ok(!validPolygon([[0,0],[NaN,52],[5,9]]));
  assert.ok(!validPolygon(Array(25).fill([0,5])));
});
test('analytic intersections agree with contours for both curvature signs',()=>{
  for(const curve of [-95,-44,-3,0,1,51,96]){
    const o=make('lens',800,500,{curve,depth:24,size:380});
    const {surfaces}=compileGeometry([o]);
    const pts=contour(o,32);
    for(let j=0;j<pts.length/2;j++){
      const [x,y]=pts[j],hit={};
      assert.ok(intersect(surfaces,800,500+y,1,0,hit));
      near(hit.t,x,1e-5);
    }
  }
});
test('Snell law, total internal reflection and unpolarised Fresnel energy',()=>{
  near(fresnel(1,1.5,1,1),.04);
  near(snell(1,1.5,Math.cos(Math.PI/6)),Math.sqrt(8/9));
  assert.equal(snell(1.5,1,Math.cos(Math.PI/3)),null);
  near(fresnel(1.5,1.5,0,0),0);
  for(let i=1;i<=90;i++){
    const ci=i/90,ct=snell(1,1.52,ci);
    near(fresnel(1,1.52,ci,ct),fresnel(1.52,1,ct,ci),1e-12);
  }
});
test('one parallel plate, lateral offset, optical length and outgoing direction',()=>{
  const plate=make('block',800,500,{size:760,angle:30,depth:156,index:1.5,disp:0});
  const [a,b,c]=path(bench(beam(),plate));
  near(a.incidence,30);near(a.refraction,Math.asin(1/3)/RAD);
  near(a.refraction,b.incidence);near(b.refraction,30);
  near(c.yy,c.y);assert.ok(c.yy>500);
  near(b.nextOpl-b.opl,1.5*Math.hypot(b.xx-b.x,b.yy-b.y));
});
test('spherical glass analytic normal and path length for a diameter ray',()=>{
  const g=bench(beam(),make('drop',720,500,{size:400,index:1.6,disp:0}));
  const q=path(g);
  near(q[0].xx,520);near(q[1].xx,920);near(q[2].xx,WIDTH);
  near(q[2].yy,500);near(q.at(-1).nextOpl,WIDTH-100+400*.6);
});
test('nested objects restore the parent medium; interior emission is recognised',()=>{
  const outer=make('drop',800,500,{size:600,index:1.4,disp:0});
  const inner=make('drop',800,500,{size:200,index:1.7,disp:0});
  const g=bench(beam(),outer,inner),mask=mediumMask(g.media,800,500);
  assert.equal(mask,3);near(mediumIndex(g.media,mask,550),1.7);
  assert.deepEqual(path(g).map(e=>e.ni),[1,1.4,1.7,1.4,1]);
  const p=path(bench(beam(800,500),outer,inner));near(p[0].ni,1.7);
  near(p[0].nt,1.4);near(p[1].nt,1);
});
test('touching glass plates transition directly without an artificial air gap',()=>{
  const a=make('block',500,500,{depth:200,index:1.4,disp:0});
  const b=make('block',700,500,{depth:200,index:1.66,disp:0});
  for(const media of [[a,b],[b,a]]){
    const q=path(bench(beam(),...media));
    assert.deepEqual(q.map(e=>e.ni),[1,1.4,1.66,1]);
    assert.deepEqual(q.map(e=>e.xx),[400,600,800,1600]);
    near(q.at(-1).nextOpl,1500+200*.4+200*.66);
  }
  const both=bench(beam(),a,{...b,x:500});
  assert.deepEqual(path(both).map(e=>e.ni),[1,1.66,1]);
});
test('total internal reflection inside a glass ball persists when Fresnel is disabled',()=>{
  const g=bench(beam(800,240),make('drop',800,500,{size:600,index:1.6,disp:0}));
  g.reflections=false;g.depth=72;
  const q=path(g);
  assert.equal(q.length,72);
  for(const e of q){
    assert.equal(e.kind,'total');
    near(Math.hypot(e.xx-800,e.yy-500),300,1e-6);
  }
  const r=batch(g);near(r.truncated,r.energy);energy(r);
});
test('ideal mirror direction and attenuation',()=>{
  const g=bench(beam(),make('mirror',700,500,{angle:45,eff:75}),make('sensor',700,200,{angle:90}));
  const q=path(g);near(q[1].xx,700);near(q[1].yy,200);near(q[1].power,.75);
  const r=batch(g);near(r.sensors[0].energy/r.energy,.75);energy(r);
});
test('a splitter conserves transmitted and reflected energy at 0%, 33%, 100%',()=>{
  for(const ratio of [0,33,100]){
    const g=bench(beam(),make('splitter',650,500,{angle:45,ratio}),
      make('sensor',1100,500),make('sensor',650,300,{angle:90}));
    const r=batch(g,512);
    near(r.sensors[0].energy,r.energy*(100-ratio)/100);
    near(r.sensors[1].energy,r.energy*ratio/100);energy(r);
  }
});
test('Cauchy curve and high-dispersion preset separate blue and red',()=>{
  const scene=presets[0].create(),o=scene.objects[1],g=compileScene(scene);
  near(refractiveIndex(o,550),o.index);
  near(refractiveIndex(o,420)-refractiveIndex(o,680),o.disp);
  const blue=path(g,450),red=path(g,660);
  assert.ok(blue.at(-1).yy-red.at(-1).yy>200);
  assert.equal(blue.length,3);
  for(const r of [...blue,...red].filter(r=>r.kind==='refract'))
    near(r.ni*Math.sin(r.incidence*RAD),r.nt*Math.sin(r.refraction*RAD));
});
test('a flat spectrum integrates to neutral RGB',()=>{
  const sums=[0,0,0];
  for(let i=390;i<=720;i++)rgbAt(i).forEach((v,j)=>sums[j]+=v/331);
  sums.forEach(v=>near(v,1,1e-6));
  near(halton(1,2),.5);near(halton(3,2),.75);
});
test('transmission grating conserves energy and respects the diffraction equation',()=>{
  const g=compileScene(presets[2].create());
  for(const wl of [405,532,685]){
    const [a,b]=path(g,wl);
    assert.equal(a.order,1);
    near(Math.abs((b.yy-b.y)/Math.hypot(b.xx-b.x,b.yy-b.y)),wl*588*1e-6);
  }
  const r=batch(g,4096);
  near(r.sensors[0].energy,r.energy);
  near(r.sensors[0].weighted/r.energy,555,.35);energy(r);
});
test('unavailable grating orders are removed, never made imaginary',()=>{
  const g=bench(make('light',80,430,{white:false,nm:720}),make('grating',610,430,{lines:1800,orders:4}));
  const q=path(g,720);assert.equal(q[0].order,0);near(q.at(-1).yy,430);
});
test('the probe follows zero order if the grating sends all energy straight through',()=>{
  const g=bench(beam(),make('grating',440,500,{zero:100}));
  const q=path(g);assert.equal(q[0].order,0);near(q.at(-1).yy,500);
});
test('filter spectral passband and transparent probe count',()=>{
  const f=make('filter',400,500,{nm:555,band:80,eff:50});
  near(passband(f,555),.5);near(passband(f,700),0);
  near(passband({...f,band:1},555),.5);
  near(passband({...f,band:1},555.5),.25);
  const g=bench(make('light',100,500,{white:false,nm:555}),f,
    make('sensor',700,500,{through:true}),make('sensor',1100,500));
  const r=batch(g);
  for(const s of r.sensors) {
    near(s.energy/r.energy,.5);near(s.bands.reduce((a,b)=>a+b,0),s.energy);
    const csv=spectrumCSV(s,r.energy);
    assert.equal(csv.trim().split('\r\n').length,112);
    assert.ok(!/Infinity|NaN/.test(csv));
  }
  energy(r);
});
test('all built-in scenes survive sanitisation and all segments are finite',()=>{
  for(const p of presets){
    const g=compileScene(validate(JSON.parse(JSON.stringify(p.create()))));
    const data=new Float32Array(64000*STRIDE);
    const r=traceBatch(g,0,500,data);
    energy(r);assert.ok(!r.overflow);assert.ok(r.offset>0);
    assert.ok(data.subarray(0,r.offset).every(Number.isFinite));
    for(let j=0;j<r.offset;j+=STRIDE) {
      assert.ok(data[j+7]<=data[j+8]);
      for(const k of [0,2]){
        assert.ok(data[j+k]>=-1e-4&&data[j+k]<=WIDTH+1e-4);
        assert.ok(data[j+k+1]>=-1e-4&&data[j+k+1]<=HEIGHT+1e-4);
      }
    }
  }
});
test('chunk boundaries do not change ray outcomes',()=>{
  const g=compileScene(presets[8].create());
  const a=traceBatch(g,0,300),b=traceBatch(g,300,500),c=traceBatch(g,0,800);
  for(const key of ['energy','absorbed','truncated','escaped','rays'])near(a[key]+b[key],c[key]);
  near(a.sensors[0].energy+b.sensors[0].energy,c.sensors[0].energy);
});
test('project inputs are whitelisted and clipped to the available resources',()=>{
  const src=sceneOf('test',Object.keys(names).map(type=>make(type,500,500)));
  const check=validate(src);assert.equal(check.objects.length,Object.keys(names).length);
  assert.notEqual(duplicate(check.objects[0]).id,check.objects[0].id);
  for(const bad of [null,{}, {version:1,objects:[]},{...src,objects:Array(50).fill(beam())},
    {...src,objects:Array(25).fill(make('prism',600,500))},{...src,depth:1e6},
    {...src,objects:[{...beam(),type:'toString'}]},{...src,objects:[{...beam(),angle:Infinity}]},
    {...src,objects:[{...make('poly',600,500),points:[[0,0]]}]}
  ])assert.throws(()=>validate(bad));
  src.objects[0].unknown='<script>bad</script>';
  assert.equal(validate(src).objects[0].unknown,undefined);
});
test('worker packet capacity is enforced for a many-source mirror cavity',()=>{
  const s=presets[3].create();s.depth=80;
  for(let i=0;i<30;i++)s.objects.push(beam(750,500,i*4));
  const tracer=new Tracer(s);
  const r=tracer.batch(8192);
  assert.ok(!r.overflow && r.offset<=r.data.byteLength/4);energy(r);
});
test('inverse search recovers a lost beam without mutating the project',()=>{
  const lamp=beam(110,500,13),screen=make('sensor',1180,500,{size:120});
  const s=sceneOf('align',[lamp,screen]);
  const out=solveAlignment(s,lamp.id,screen.id,30);
  near(out.original.power,0);near(out.best.power,1);
  assert.ok(Math.abs(out.best.angle)<.21);
  near(lamp.angle,13);assert.equal(out.line.length,97);
});
test('alignment can solve a mirror angle while respecting a constrained range',()=>{
  const lamp=beam(),mirror=make('mirror',700,500,{angle:37}),screen=make('sensor',700,140,{size:85,angle:90});
  const s=sceneOf('align',[lamp,mirror,screen]);
  const a=solveAlignment(s,mirror.id,screen.id,20);
  assert.ok(a.original.power<.01);near(a.best.power,mirror.eff/100);
  near(a.best.angle,45,.3);
  const b=solveAlignment(s,mirror.id,screen.id,2);
  assert.ok(Math.abs(b.best.angle-37)<=2);
});
test('WebP chunk parser rejects inconsistent lengths, output has a valid RIFF size',async()=>{
  await assert.rejects(webpFrame(new Blob(['bad']),10,10,44));
  const file=animatedWebP([new Blob(['ANMF1234'])],32,20);
  const raw=new Uint8Array(await file.arrayBuffer());
  assert.equal(String.fromCharCode(...raw.slice(0,4)),'RIFF');
  assert.equal(new DataView(raw.buffer).getUint32(4,true),file.size-8);
});
