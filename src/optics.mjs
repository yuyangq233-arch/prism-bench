import { WIDTH, HEIGHT, RAD, clamp, contains, compileGeometry, intersect } from './geometry.mjs';

import { plateMatrix, passPlate, slitOpen, softAperture } from './jones.mjs';

export const MIN_NM=390, MAX_NM=720, BANDS=111, SPOTS=192, STRIDE=9;
// Estimate the end of a visible pulse using a power-weighted path-length
// percentile. Very faint, high-order Fresnel branches should not add idle time.
export function pulseExtent(packets){
  const bins=new Float64Array(10000);
  let total=0;
  for(const arr of packets){
    for(let i=0;i<arr.length;i+=STRIDE) {
      const power=arr[i+4]+arr[i+5]+arr[i+6];
      bins[Math.min(bins.length-1,Math.ceil(arr[i+8]/50))]+=power;
      total+=power;
    }
  }
  if(!total)return 2000;
  let sum=0;
  for(let i=0;i<bins.length;i++){
    sum+=bins[i];
    if(sum>=total*.996)return Math.max(600,100*Math.ceil(i/2)+300);
  }
  return 2000;
}
export function pulseTail(extent){return clamp(extent*.041,36,820);}
const invGreen=1/(0.55**2), invSpan=1/(1/(0.42**2)-1/(0.68**2));
export function refractiveIndex(material,nm) {
  return Math.max(1.001, material.index + material.disp * (1e6/(nm*nm)-invGreen)*invSpan);
}
export function fresnel(ni,nt,ci,ct) {
  if (ni===nt) return 0;
  const s=(ni*ci-nt*ct)/(ni*ci+nt*ct);
  const p=(nt*ci-ni*ct)/(nt*ci+ni*ct);
  return 0.5*(s*s+p*p);
}
export function snell(ni,nt,cosI) {
  const ratio=ni/nt, sq=1-ratio*ratio*(1-cosI*cosI);
  return sq<0 ? null : Math.sqrt(sq);
}
// A deliberately display-oriented spectral response. Normalise the area of
// each primary so that a uniform broad-band source integrates to neutral white.
const response = new Float32Array((MAX_NM-MIN_NM+1)*3);
{
  const g=(x,mean,left,right=left)=>Math.exp(-0.5*((x-mean)/(x<mean?left:right))**2);
  const sum=[0,0,0], count=response.length/3;
  for (let i=0;i<count;i++) {
    const w=i+MIN_NM;
    const rgb=[g(w,613,31,56)+0.27*g(w,409,18,20), g(w,542,32,35), g(w,457,32,31)];
    for (let j=0;j<3;j++) sum[j]+=response[i*3+j]=rgb[j];
  }
  for (let i=0;i<response.length;i++) response[i]*=count/sum[i%3];
}
export function rgbAt(nm) {
  const i=(clamp(Math.round(nm),MIN_NM,MAX_NM)-MIN_NM)*3;
  return [response[i],response[i+1],response[i+2]];
}
export function spectrumCSS(nm) {
  const v=rgbAt(nm), k=Math.max(...v);
  return 'rgb('+v.map(x=>Math.round(255*Math.pow(x/k,.55))).join(',')+')';
}
export function passband(o,nm) {
  const half=o.band/2, edge=Math.min(6,half);
  const x=clamp((half+edge-Math.abs(nm-o.nm))/(2*edge),0,1);
  return (x*x*(3-2*x))*o.eff/100;
}
export function halton(n,base) {
  let f=1,u=0;
  while(n>0) { f/=base; u+=f*(n%base); n=Math.floor(n/base); }
  return u;
}
export function boundary(x,y,dx,dy) {
  const tx=dx>0?(WIDTH-x)/dx:dx<0?-x/dx:Infinity;
  const ty=dy>0?(HEIGHT-y)/dy:dy<0?-y/dy:Infinity;
  return Math.max(0,Math.min(tx,ty));
}
export function mediumMask(media,x,y) {
  let mask=0;
  for(let i=0;i<media.length;i++) if(contains(media[i],x,y)) mask|=1<<i;
  return mask;
}
export function mediumIndex(media,mask,nm) {
  // Topmost slab wins in an overlap, leaving it restores the underlying medium.
  return mask ? refractiveIndex(media[31-Math.clz32(mask)],nm) : 1;
}
export function compileScene(scene) {
  const geo=compileGeometry(scene.objects);
  for(const f of geo.surfaces)if(f.o.type==='polarizer'||f.o.type==='retarder')f.plate=plateMatrix(f.o);
  for(const light of geo.lights){
    const a=(light.o.pol||0)*RAD;
    light.eu=Math.cos(a);light.ev=Math.sin(a);
  }
  return {...geo,depth:scene.depth,reflections:scene.reflections, serial:0};
}
export function newSensors(geo) {
  return geo.sensors.map(o=>({id:o.id, energy:0, weighted:0, hits:0,
    bands:new Float64Array(BANDS), spots:new Float64Array(SPOTS*3)}));
}
export function addSensors(to,from) {
  for (let i=0;i<to.length;i++) {
    const a=to[i], b=from[i];
    a.energy+=b.energy; a.weighted+=b.weighted; a.hits+=b.hits;
    for (let j=0;j<BANDS;j++) a.bands[j]+=b.bands[j];
    for (let j=0;j<SPOTS*3;j++) a.spots[j]+=b.spots[j];
  }
}
function register(hit,record,nm,power,cr,cg,cb) {
  record.hits++;
  record.energy+=power;
  record.weighted+=power*nm;
  const idx=(nm-MIN_NM)*(BANDS-1)/(MAX_NM-MIN_NM);
  const b=Math.min(BANDS-2,idx|0), t=idx-b;
  record.bands[b]+=power*(1-t); record.bands[b+1]+=power*t;
  const j=Math.min(SPOTS-1,(hit.u*SPOTS)|0)*3;
  record.spots[j]+=cr*power; record.spots[j+1]+=cg*power; record.spots[j+2]+=cb*power;
}
function makeRun(geo,buffer,probe=false) {
  return {geo,buffer,probe,offset:0,segments:probe?[]:null,
    energy:0,escaped:0,absorbed:0,truncated:0,sensors:newSensors(geo),
    vector:new Float64Array(4),hit:{},stack:new Float64Array(32)};
}

// One photon packet. Branch explicitly at the first two boundaries, then use
// a weighted random branch. This bounds work even inside mirror cavities.
// Diameters are finite. Optical path length advances by distance * current n.
function emit(run,light,aperture,divergence,nm,key) {
  const {geo,buffer,hit,stack,probe}=run;
  const {o,c,s}=light, da=divergence*o.fan*RAD, offset=(o.soft&&!probe?softAperture(aperture):aperture)*o.size;
  const vector=run.vector;
  vector[0]=light.eu;vector[1]=0;vector[2]=light.ev;vector[3]=0;
  let x=o.x-s*offset,y=o.y+c*offset,dx=Math.cos(o.angle*RAD+da),dy=Math.sin(o.angle*RAD+da);
  let power=o.power/100, mask=mediumMask(geo.media,x+dx*1e-6,y+dy*1e-6);
  let opl=0, depth=0,sp=0,splits=0;
  const ci=(clamp(Math.round(nm),MIN_NM,MAX_NM)-MIN_NM)*3;
  const cr=response[ci],cg=response[ci+1],cb=response[ci+2];
  run.energy+=power;
  if (x<0||x>WIDTH||y<0||y>HEIGHT) { run.escaped+=power; return; }
  for (;;) {
    while (power>0.00008 && depth<geo.depth) {
      // Guard against drift after many nearly grazing spherical bounces.
      const unit=1/Math.sqrt(dx*dx+dy*dy);
      dx*=unit;dy*=unit;
      const ni=mediumIndex(geo.media,mask,nm);
      const maxT=boundary(x,y,dx,dy);
      const f=intersect(geo.surfaces,x,y,dx,dy,hit,maxT);
      const xx=x+dx*hit.t, yy=y+dy*hit.t, nextOpl=opl+hit.t*ni;
      if (buffer && run.offset+STRIDE<=buffer.length) {
        let j=run.offset;
        buffer[j++]=x; buffer[j++]=y; buffer[j++]=xx; buffer[j++]=yy;
        buffer[j++]=power*cr; buffer[j++]=power*cg; buffer[j++]=power*cb;
        buffer[j++]=opl; buffer[j++]=nextOpl;
        run.offset=j;
      } else if (buffer) run.overflow=true;
      const event=probe?{x,y,xx,yy,power,ni,nt:ni,opl,nextOpl,kind:'exit',id:f?.o.id}:null;
      if (probe) run.segments.push(event);
      x=xx;y=yy;opl=nextOpl;depth++;
      if (!f) {run.escaped+=power; power=0; break;}
      const target=f.o, type=target.type;
      if (probe) event.kind=type;
      if (type==='sensor') {
        if (!probe) register(hit,run.sensors[f.sensor],nm,power,cr,cg,cb);
        if (target.through) continue;
        run.absorbed+=power;power=0;break;
      }
      if (type==='thin'){
        const u=dx*f.nx+dy*f.ny,v=dy*f.nx-dx*f.ny;
        const m=v/Math.abs(u)-(hit.u-.5)*target.size/target.focal;
        const scale=1/Math.hypot(1,m),sign=Math.sign(u);
        dx=(sign*f.nx-m*f.ny)*scale;dy=(sign*f.ny+m*f.nx)*scale;
        continue;
      }
      if(f.plate){
        const fraction=passPlate(f.plate,vector),p=power*clamp(fraction,0,1);
        run.absorbed+=power-p;power=p;
        if(fraction>1e-16)for(let k=0;k<4;k++)vector[k]/=Math.sqrt(fraction);
        if(probe)event.transmission=fraction;
        continue;
      }
      if(type==='slit' && slitOpen(target,(hit.u-.5)*target.size))continue;
      if (type==='stop'||type==='slit') {run.absorbed+=power;power=0;break;}
      if (type==='filter') {
        const p=power*passband(target,nm);
        run.absorbed+=power-p;power=p;
        continue;
      }
      let nx=hit.nx,ny=hit.ny;
      let cosine=-dx*nx-dy*ny;
      if (cosine<0) {nx=-nx;ny=-ny;cosine=-cosine;}
      cosine=Math.min(1,cosine);
      const rx=dx+2*cosine*nx, ry=dy+2*cosine*ny;
      if (probe) {event.nx=nx;event.ny=ny;event.incidence=Math.acos(cosine)/RAD;}
      if (type==='mirror'||type==='arc') {
        dx=rx;dy=ry;
        const p=power*target.eff/100;run.absorbed+=power-p;power=p;
        continue;
      }
      // Choose one allowed transmission grating order per packet. The order
      // distribution sums to one even at wavelengths with evanescent orders.
      if (type==='grating') {
        const sinI=-ny*dx+nx*dy, delta=nm*target.lines*1e-6/ni;
        const lo=Math.max(-target.orders,Math.ceil((-1-sinI)/delta));
        const hi=Math.min( target.orders,Math.floor(( 1-sinI)/delta));
        const zero=hi===lo?1:target.zero/100;
        key^=key<<13; key^=key>>>17; key^=key<<5;
        const rand=(key>>>0)/4294967296;
        let m=0;
        if (probe) m=zero>=1?0:hi>0?1:lo<0?-1:0;
        else if (zero<1 && rand>=zero) {
          m=lo+Math.min(hi-lo-1,Math.floor((rand-zero)*(hi-lo)/(1-zero)));
          if(m>=0) m++;
        }
        const st=clamp(sinI+m*delta,-1,1), ct=Math.sqrt(1-st*st);
        dx=-ct*nx-st*ny;dy=-ct*ny+st*nx;
        if(probe) event.order=m;
        continue;
      }
      let reflect=target.ratio/100, tx=dx, ty=dy, nextMask=mask;
      if (f.bit) {
        // Coincident faces (e.g. two abutting glass plates) form one
        // interface. Resolve all memberships at once instead of toggling one.
        nextMask=hit.tied?mediumMask(geo.media,x+dx*.00005,y+dy*.00005):mask^f.bit;
        const nt=mediumIndex(geo.media,nextMask,nm), ratio=ni/nt;
        const ct=snell(ni,nt,cosine);
        if (probe) {event.nt=nt;event.kind='refract';}
        if (ct===null) {
          if (probe) event.kind='total';
          dx=rx;dy=ry;
          continue;
        }
        tx=ratio*dx+(ratio*cosine-ct)*nx;
        ty=ratio*dy+(ratio*cosine-ct)*ny;
        reflect=geo.reflections?fresnel(ni,nt,cosine,ct):0;
        if (probe) event.refraction=Math.acos(clamp(ct,0,1))/RAD;
      }
      if (reflect>0) {
        let chooseReflect=reflect>=1;
        if (probe) chooseReflect=reflect>=0.5;
        else if (reflect<1 && splits<2 && reflect*power>0.0015) {
          stack[sp++]=x; stack[sp++]=y; stack[sp++]=rx; stack[sp++]=ry;
          stack[sp++]=power*reflect;stack[sp++]=mask;stack[sp++]=depth;stack[sp++]=opl;
          for(let k=0;k<4;k++)stack[sp++]=vector[k];
          power*=1-reflect;
          splits++;
        } else if (reflect<1) {
          key^=key<<13;key^=key>>>17;key^=key<<5;
          chooseReflect=(key>>>0)/4294967296 < reflect;
        }
        if (chooseReflect) {dx=rx;dy=ry;continue;}
      }
      dx=tx;dy=ty;mask=nextMask;
    }
    run.truncated+=power;
    if(!sp) break;
    for(let k=3;k>=0;k--)vector[k]=stack[--sp];
    opl=stack[--sp];depth=stack[--sp];mask=stack[--sp];power=stack[--sp];
    dy=stack[--sp];dx=stack[--sp];y=stack[--sp];x=stack[--sp];
  }
}

export function traceBatch(geo, start, samples, buffer=null) {
  const run=makeRun(geo,buffer);
  const lights=geo.lights, count=lights.length;
  for (let k=0;k<count;k++) {
    const lamp=lights[k], src=lamp.o;
    for(let j=start+1;j<=start+samples;j++) {
      const pos=halton(j,2)-0.5, spread=src.fan?halton(j,5)-0.5:0;
      const wl=src.white?MIN_NM+(MAX_NM-MIN_NM)*halton(j,3):src.nm;
      let seed=Math.imul(j^(k+41),0x9e3779b1)^(j<<17)^(k+173);
      seed=Math.imul(seed^(seed>>>16),0x45d9f3b);
      emit(run,lamp,pos,spread,wl,seed||123);
    }
  }
  return {offset:run.offset,overflow:!!run.overflow,sensors:run.sensors,
    samples, rays:samples*count,energy:run.energy,escaped:run.escaped,
    absorbed:run.absorbed,truncated:run.truncated};
}
export function traceProbe(geo,lightId,nm,offset=0) {
  const light=geo.lights.find(l=>l.o.id===lightId)||geo.lights[0];
  if (!light) return [];
  const run=makeRun(geo,null,true);
  emit(run,light,offset,offset,nm,1337);
  return run.segments;
}
