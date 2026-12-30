import { test } from 'node:test';
import assert from 'node:assert/strict';
import { make, sceneOf, validate, presets } from '../src/scenes.mjs';
import { plateMatrix, passPlate, stokes, softAperture, slitOpen } from '../src/jones.mjs';
import { traceBatch, compileScene, traceProbe, SPOTS } from '../src/optics.mjs';
import { solveSpot, predictSpot, spotSimilarity } from '../src/inverse.mjs';
import { AngularSpectrum, runPropagation, waveSection, sectionCSV } from '../src/diffraction.mjs';

const near=(a,b,tol=1e-6)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' differs from '+b);
const circular=(x,y,r)=>Uint8Array.from({length:4096},(_,i)=>Math.round(255*Math.exp(-.5*((i%64-x)**2+((i>>6)-y)**2)/(r*r))));
const flux=(field,x)=>waveSection(field,x).total[0];
const small={columns:160,rows:500,n:4096};
const plain=(options={})=>make('light',100,500,{nm:550,white:false,size:128,...options});
const trial=(objects,opts=small)=>runPropagation(sceneOf('experiment',objects),550,opts);

test('old projects acquire neutral defaults and new component data is checked',()=>{
  const old=presets[0].create();
  for(const k of ['phase','pol','tilt','z','soft'])delete old.objects[0][k];
  const result=validate(old).objects[0];
  assert.equal(result.pol,0);assert.equal(result.soft,false);
  for(const o of [make('slit',500,500,{slits:1.7}),make('thin',500,500,{focal:-1}),
    make('sensor',1300,500,{target:Array(4096).fill(256)}),plain({pol:150}),plain({tilt:Infinity})]){
    assert.throws(()=>validate(sceneOf('bad',[o])));
  }
});
test('real and complex components obey Malus’ law and quarter-wave retardance',()=>{
  for(const a of [0,15,30,45,75,90]){
    const v=[1,0,0,0];
    const fraction=passPlate(plateMatrix(make('polarizer',500,500,{axis:a})),v);
    near(fraction,Math.cos(a*Math.PI/180)**2);
    const scene=sceneOf('polarizer',[plain(),make('polarizer',400,500,{axis:a}),make('sensor',900,500)]);
    near(traceBatch(compileScene(scene),0,100).sensors[0].energy/100,fraction,1e-6);
  }
  const v=[1,0,0,0],plate=plateMatrix(make('retarder',550,500,{axis:45,delay:90}));
  near(passPlate(plate,v),1);
  const [i,q,u,c]=stokes(...v);
  near(i,1);near(q,0);near(u,0);near(Math.abs(c),1);
  passPlate(plate,v);near(stokes(...v)[1],-1);
});
test('geometric rays preserve their own polarization state on split branches',()=>{
  const src=plain(),scene=sceneOf('split',[src,make('splitter',420,500,{angle:45,ratio:50}),
    make('polarizer',730,500,{axis:45}),make('sensor',900,500),
    make('polarizer',420,260,{angle:90,axis:0}),make('sensor',420,160,{angle:90})]);
  const batch=traceBatch(compileScene(scene),0,256);
  near(batch.sensors[0].energy/256,.25);
  near(batch.sensors[1].energy/256,.5);
  near(batch.absorbed,256);
});
test('multiple slit transmission matches finite geometric aperture areas',()=>{
  const plate=make('slit',420,500,{slits:3,pitch:32,gap:4});
  assert.equal(slitOpen(plate,-32),true);assert.equal(slitOpen(plate,17),false);
  const g=compileScene(sceneOf('slit',[plain(),plate,make('sensor',900,500)]));
  near(traceBatch(g,0,16384).sensors[0].energy/16384,12/128,.0004);
});
test('a thin lens brings a parallel ray bundle through one focus',()=>{
  const light=plain(),lens=make('thin',460,500,{focal:600}),det=make('sensor',1060,500);
  const g=compileScene(sceneOf('lens',[light,lens,det]));
  for(const p of [-.48,-.25,0,.2,.49])near(traceProbe(g,light.id,550,p).at(-1).yy,500);
});
test('propagating angular frequencies follow analytic dispersion and conserve norm',()=>{
  const n=256,k=7,grid=new AngularSpectrum(n,.5,550);
  const r=Float64Array.from({length:n},(_,i)=>Math.cos(2*Math.PI*i*k/n));
  const t=Float64Array.from(r,(_,i)=>Math.sin(2*Math.PI*i*k/n));
  grid.fft(r,t);near(r[k],n);
  grid.advance(r,t,grid.transfer(277));grid.fft(r,t,true);
  const angle=277*2*Math.PI/.55*(Math.sqrt(1-(.55*k/(n*.5))**2)-1);
  near(r[0],Math.cos(angle));near(t[0],Math.sin(angle));
  near(r.reduce((sum,v,i)=>sum+v*v+t[i]*t[i],0),n);
  const high=new AngularSpectrum(256,.1,550);
  assert.ok(high.alpha[120]>0&&high.transfer(40)[240]**2+high.transfer(40)[241]**2<1e-9);
});
test('two coherent lamps reinforce, cancel, or superpose without fringes for orthogonal polarization',()=>{
  const field=trial([plain(),plain()]);
  const cancel=trial([plain(),plain({phase:180})]);
  const orthogonal=trial([plain(),plain({pol:90})]);
  near(flux(field,100),4);near(flux(cancel,100),0);near(flux(orthogonal,100),2);
  near(flux(orthogonal,870),2,.002);
});
test('the double slit produces the expected fringe spacing and responds to wavelength and slit pitch',()=>{
  const scene=presets[9].create();
  for(const [nm,pitch] of [[550,34],[680,34],[550,48]]){
    scene.objects[0].nm=nm;scene.objects[1].pitch=pitch;
    const field=runPropagation(scene,nm,{...small,rows:1000});
    const row=waveSection(field,1490).profile;
    const expected=nm/1000*(1490-374)/pitch;
    let best=0,peak=0;
    for(let i=506;i<535;i++)if(row[4*i]>peak){peak=row[4*i];best=i;}
    near(best+.5-500,expected,1.2);
    assert.ok(row[4*500]>row[4*Math.floor(500+expected/2)]*12);
    near(flux(field,1490),1.4*10/250,.003);
  }
});
test('orthogonal slits remove interference and a 45° analyser restores it with sign reversal',()=>{
  const scene=presets[10].create();
  function samples(){
    const f=trial(scene.objects);
    const p=waveSection(f,1490).profile;
    return [p[250*4],p[254*4]];
  }
  scene.objects[4].hidden=true;
  const open=samples();assert.ok(open[0]/open[1]<1.3);
  scene.objects[4].hidden=false;
  const pass=samples();assert.ok(pass[0]>pass[1]*12);
  scene.objects[4].axis=-45;
  const flip=samples();assert.ok(flip[1]>flip[0]*12);
});
test('wave propagation uses glass thickness, lens focus, sensor stops and slit positions from the scene',()=>{
  const src=plain(),lens=make('thin',400,500,{focal:520}),screen=make('sensor',1260,500,{size:1000});
  const field=trial([src,lens,screen]);
  assert.ok(waveSection(field,920).peak>8*waveSection(field,1210).peak);
  assert.ok(flux(field,1300)<.001);
  lens.focal=740;
  const next=trial([src,lens,screen]);
  assert.ok(waveSection(next,1140).peak>5*waveSection(next,920).peak);
  const glass=make('lens',400,500,{size:300,curve:12,index:1.5,disp:0,depth:8});
  const curved=trial([src,glass]);glass.curve=0;
  const flat=trial([src,glass]);
  assert.ok(waveSection(curved,1030).peak>4*waveSection(flat,1030).peak);
  assert.equal(sectionCSV(next,1070).trim().split('\n').length,501);
  assert.throws(()=>trial([plain({nm:532})]));
  assert.throws(()=>trial([plain({angle:120})]));
});
test('quarter-wave plate rotates the full wave field at retained power',()=>{
  const scene=presets[12].create();
  const field=runPropagation(scene,490,small);
  const [i,q,u,v]=waveSection(field,910).total;
  near(i,1.05,.005);near(q/i,0,.0005);near(u/i,0,.0005);near(Math.abs(v/i),1,.0005);
  near(flux(field,1460)/i,.5,.001);
});
test('truncated Gaussian ray quantiles are monotone, centred and bounded',()=>{
  let previous=-.51;
  for(let i=0;i<=1000;i++){
    const s=i/1000-.5;
    const x=softAperture(s);
    near(x,-softAperture(-s),1e-8);
    assert.ok(x>=previous&&Math.abs(x)<=.5);
    previous=x;
  }
});
test('inverse design fits asymmetric targets with bounded sources and survives project round-trip',()=>{
  const a=circular(11,45,2.8),b=circular(40,18,4.5);
  const target=a.map((v,i)=>Math.max(v,b[i]));
  const fit=solveSpot(target,{budget:8,nm:575});
  assert.ok(fit.similarity>.985&&fit.capture>.98&&fit.intercept>.99);
  assert.ok(fit.beams>1&&fit.beams<=8);
  const fresh=validate(JSON.parse(JSON.stringify(fit.scene)));
  assert.ok(fresh.objects.every(o=>o.type!=='light'||o.nm===575&&o.soft));
  const test=predictSpot(fresh,2048);near(fit.similarity,test.similarity);
  assert.deepEqual(fit.image,test.image);
  delete fresh.objects.at(-1).target;
  assert.deepEqual(fit.image,predictSpot(fresh,2048).image);
  fresh.objects.at(-2).focal*=.65;
  assert.ok(spotSimilarity(target,predictSpot(fresh).image)<.98);
});
test('independent geometric trace agrees with projected Y marginal of the area detector',()=>{
  const fit=solveSpot(circular(22,38,3.9),{budget:4});
  const result=traceBatch(compileScene(fit.scene),0,32768);
  const spots=result.sensors[0].spots;
  let a=0,b=0,ab=0;
  for(let row=0;row<64;row++){
    let v=0,t=0;
    for(let j=0;j<SPOTS/64*3;j++)v+=spots[row*9+j];
    for(let z=0;z<64;z++)t+=fit.image[row*64+z];
    a+=v*v;b+=t*t;ab+=v*t;
  }
  near(ab/Math.sqrt(a*b),1,.002);
});
test('a ring is fitted by real emitters and additional budget improves it',()=>{
  const target=Uint8Array.from({length:4096},(_,i)=>Math.abs(Math.hypot(i%64-31.5,(i>>6)-31.5)-19)<2?255:0);
  const a=solveSpot(target,{budget:4}),b=solveSpot(target,{budget:32});
  assert.ok(b.similarity>a.similarity+.2&&b.similarity>.92);
  assert.equal(b.scene.objects.at(-2).type,'thin');
  assert.throws(()=>solveSpot(new Uint8Array(4096)));
  assert.throws(()=>solveSpot(target,{budget:80}));
  assert.throws(()=>predictSpot(presets[0].create()));
});
