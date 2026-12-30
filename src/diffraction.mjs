import { WIDTH, HEIGHT, RAD, TAU, clamp, contour, world, isGlass } from './geometry.mjs';
import { refractiveIndex, passband } from './optics.mjs';
import { plateMatrix, passPlate, slitOpen, stokes } from './jones.mjs';

// Transverse angular spectrum, one propagation axis and two complex components.
// The unobservable common exp(i k x) carrier is removed at every x, including
// when injecting another source. Lengths are in µm inside this workspace.
export class AngularSpectrum {
  constructor(n=4096,dy=.5,nm=550){
    if(!Number.isInteger(n)||n<8||n>16384||(n&(n-1))||!(dy>0)||!(nm>0))throw new Error('波场网格参数无效');
    this.n=n;this.dy=dy;this.lambda=nm/1000;
    this.reverse=new Uint16Array(n);
    this.c=new Float64Array(n/2);this.s=new Float64Array(n/2);
    this.beta=new Float64Array(n);this.alpha=new Float64Array(n);
    this.kernel=new Float64Array(2*n);
    const k=TAU/this.lambda;
    for(let i=0;i<n;i++){
      this.reverse[i]=(this.reverse[i>>1]>>1)|((i&1)?n/2:0);
      if(i<n/2){this.c[i]=Math.cos(TAU*i/n);this.s[i]=Math.sin(TAU*i/n);}
      const u=this.lambda*(i<=n/2?i:i-n)/(n*dy),d=1-u*u;
      this.beta[i]=k*(Math.sqrt(Math.max(0,d))-1);
      this.alpha[i]=d<0?k*Math.sqrt(-d):0;
    }
  }
  fft(r,t,inverse=false){
    const {n,reverse,c,s}=this;
    for(let i=0;i<n;i++){
      const j=reverse[i];if(j<=i)continue;
      let a=r[i],b=t[i];r[i]=r[j];t[i]=t[j];r[j]=a;t[j]=b;
    }
    const sign=inverse?1:-1;
    for(let h=1;h<n;h*=2){
      const step=n/(2*h);
      for(let k=0;k<n;k+=h*2){
        for(let j=0;j<h;j++){
          const i=k+j,l=i+h,co=c[j*step],si=s[j*step]*sign;
          const x=r[l]*co-t[l]*si,y=r[l]*si+t[l]*co;
          r[l]=r[i]-x;t[l]=t[i]-y;r[i]+=x;t[i]+=y;
        }
      }
    }
    if(inverse)for(let i=0;i<n;i++){r[i]/=n;t[i]/=n;}
  }
  transfer(dx){
    if(dx===this.cached)return this.kernel;
    this.cached=dx;
    for(let i=0;i<this.n;i++){
      const theta=dx*this.beta[i],p=this.alpha[i]?Math.exp(-dx*this.alpha[i]):1;
      this.kernel[2*i]=p*Math.cos(theta);this.kernel[2*i+1]=p*Math.sin(theta);
    }
    return this.kernel;
  }
  advance(r,t,h){
    for(let i=0;i<this.n;i++){
      const a=r[i],b=t[i],c=h[2*i],s=h[2*i+1];
      r[i]=a*c-b*s;t[i]=a*s+b*c;
    }
  }
}

function phaseAtIndex(f,i,a){
  const c=Math.cos(a),s=Math.sin(a);
  for(let j=0;j<4;j+=2){
    const r=f[j][i],t=f[j+1][i];
    f[j][i]=r*c-t*s;f[j+1][i]=r*s+t*c;
  }
}
function attenuate(f,i,p){
  for(let j=0;j<4;j++)f[j][i]*=p;
}

// Intersect each actual glass outline with horizontal scanlines once. Clip
// overlapping intervals in drawing order so an overlap is never counted twice.
function glassRows(glass,grid,nm){
  const {n,dy}=grid,rows=Array.from({length:n},()=>[]);
  let first=WIDTH,last=0;
  for(const o of glass){
    const edges=contour(o,128).map(p=>world(o,...p));
    const cuts=Array.from({length:n},()=>[]),dn=refractiveIndex(o,nm)-1;
    for(let a=edges.at(-1),j=0;j<edges.length;a=edges[j++]){
      const b=edges[j];
      if(a.y===b.y)continue;
      const lo=Math.max(0,Math.ceil((Math.min(a.y,b.y)-HEIGHT/2)/dy+n/2-.5));
      const hi=Math.min(n,Math.ceil((Math.max(a.y,b.y)-HEIGHT/2)/dy+n/2-.5));
      for(let i=lo;i<hi;i++){
        const y=HEIGHT/2+(i+.5-n/2)*dy;
        cuts[i].push(clamp(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y),0,WIDTH));
      }
    }
    for(let i=0;i<n;i++){
      const pairs=cuts[i].sort((a,b)=>a-b);
      for(let p=0;p+1<pairs.length;p+=2){
        const l=pairs[p],r=pairs[p+1];if(l>=r)continue;
        first=Math.min(first,l);last=Math.max(last,r);
        const newRow=[];
        for(const seg of rows[i]){
          if(seg.a<l)newRow.push({a:seg.a,b:Math.min(seg.b,l),dn:seg.dn});
          if(seg.b>r)newRow.push({a:Math.max(seg.a,r),b:seg.b,dn:seg.dn});
        }
        newRow.push({a:l,b:r,dn});rows[i]=newRow;
      }
    }
  }
  return {rows,first,last};
}
function diffractionScreens(objects,grid,nm){
  const glass=objects.filter(o=>isGlass(o.type));
  if(!glass.length)return [];
  const {rows,first,last}=glassRows(glass,grid,nm);
  const events=[];
  // Split material slabs at all discrete optical elements.
  const bounds=[first,last,...objects.filter(o=>!isGlass(o.type)&&o.x>first&&o.x<last).map(o=>o.x)].sort((a,b)=>a-b);
  for(let b=1;b<bounds.length;b++){
    for(let x=bounds[b-1];x<bounds[b];x+=12){
      const end=Math.min(bounds[b],x+12);
      const phase=new Float32Array(grid.n);
      let nonzero=false;
      for(let i=0;i<grid.n;i++){
        let opl=0;
        for(const seg of rows[i])opl+=Math.max(0,Math.min(seg.b,end)-Math.max(seg.a,x))*seg.dn;
        if(opl>0){phase[i]=TAU*opl/grid.lambda;nonzero=true;}
      }
      if(nonzero)events.push({x:(x+end)/2,type:'glassSlice',phase});
    }
  }
  return events;
}

// Choose the first sinusoidal phase depth whose zero-order efficiency is J0².
function phaseDepth(fraction){
  let l=0,h=2.404825558;
  for(let it=0;it<22;it++){
    const x=(l+h)/2;
    let term=1,sum=1;
    for(let k=1;k<=12;k++){term*=-x*x/(4*k*k);sum+=term;}
    if(sum*sum>fraction)l=x;else h=x;
  }
  return (l+h)/2;
}
function applyWaveElement(o,f,grid,nm){
  const {n,dy,lambda}=grid;
  if(o.type==='glassSlice'){
    for(let i=0;i<n;i++)if(o.phase[i])phaseAtIndex(f,i,o.phase[i]);
    return;
  }
  const projected=Math.cos(o.angle*RAD),k=TAU/lambda;
  if(Math.abs(projected)<1e-6)return;
  const m=o.type==='polarizer'||o.type==='retarder'?plateMatrix(o):null;
  const vec=new Float64Array(4);
  const depth=o.type==='grating'?phaseDepth(o.zero/100):0;
  const source=o.type==='light';
  const power=source?Math.sqrt(o.power/100/(o.size/Math.abs(projected))*(o.soft?6/2.49986:1)):0;
  const phase0=(o.phase||0)*RAD;
  const tu=Math.cos((o.pol||0)*RAD),tv=Math.sin((o.pol||0)*RAD);
  const pass=o.type==='filter'?Math.sqrt(passband(o,nm)):o.type==='splitter'?Math.sqrt(1-o.ratio/100):0;
  for(let i=0;i<n;i++){
    const y=HEIGHT/2+(i+.5-n/2)*dy-o.y;
    const d=source?y*projected:y/projected;
    if(Math.abs(d)>o.size/2)continue;
    if(source){
      const size=o.size;
      const fan=2*Math.sin(Math.min(o.fan,150)*RAD*.5)/size;
      const a=phase0+k*(Math.sin(o.angle*RAD)*y+.5*fan*d*d);
      const amp=o.soft?power*Math.exp(-9*(d/size)**2):power;
      const r=amp*Math.cos(a),t=amp*Math.sin(a);
      f[0][i]+=tu*r;f[1][i]+=tu*t;f[2][i]+=tv*r;f[3][i]+=tv*t;
    }else if(m){
      for(let j=0;j<4;j++)vec[j]=f[j][i];
      passPlate(m,vec);
      for(let j=0;j<4;j++)f[j][i]=vec[j];
    }else if(o.type==='thin')phaseAtIndex(f,i,-k*d*d/(2*o.focal));
    else if(o.type==='grating')phaseAtIndex(f,i,depth*Math.sin(TAU*d*o.lines/1000));
    else if(o.type==='slit' && slitOpen(o,d))continue;
    else if(o.type==='sensor' && o.through)continue;
    else attenuate(f,i,pass);
  }
}

// Compute a real cross-section of the propagating field. Each column contains
// pixel-integrated Stokes components, not colours or sums of ray intensities.
export function* waveSlices(scene,nm=550,{columns=800,rows=500,n=4096}={}){
  if(!Number.isFinite(nm)||nm<390||nm>720||!Number.isInteger(columns)||columns<1||columns>1600||
    ![2048,4096,8192].includes(n)||![250,500,1000].includes(rows))throw new Error('波动采样参数无效');
  const grid=new AngularSpectrum(n,2048/n,nm);
  const f=Array.from({length:4},()=>new Float64Array(n));
  const a=f.map(row=>row.slice()),pixels=new Float32Array(columns*rows*4);
  const objects=scene.objects.filter(o=>!o.hidden),warnings=new Set();
  let count=0;
  const events=objects.filter(o=>{
    if(o.type==='light'){
      if(!o.white&&Math.abs(o.nm-nm)>.00001){warnings.add('已略过其他波长的单色光源');return false;}
      if(Math.abs(o.angle)>=89){warnings.add('已略过非前向光源');return false;}
      if(o.white)warnings.add('白光按当前波长的相干分量显示');
      if(o.tilt||o.z)warnings.add('只显示光路平面的投影');
      if(Math.abs(Math.sin(o.angle*RAD))>grid.lambda/(2*grid.dy))warnings.add('入射角超出采样带宽');
      if(o.fan)warnings.add('发散角按二次相位近似');
      count++;return true;
    }
    if(o.type==='mirror'||o.type==='arc'||o.type==='splitter')warnings.add('仅保留向右的透射场，未追踪反射支路');
    if(o.type==='grating')warnings.add('正弦相位光栅，过密周期可能混叠');
    if(isGlass(o.type)){warnings.add('玻璃采用分层相位近似，适用于小角度');return false;}
    if(o.angle)warnings.add('倾斜薄元件沿光轴投影');
    return true;
  });
  if(!count)throw new Error('没有匹配的前向光源。请选择光源波长，或试试双缝干涉。');
  events.push(...diffractionScreens(objects,grid,nm));
  const order=o=>o.type==='light'?0:o.type==='sensor'?2:1;
  events.sort((a,b)=>a.x-b.x||order(a)-order(b));
  const dx=WIDTH/columns,stride=HEIGHT/rows/grid.dy,start=(n-stride*rows)/2;
  let x=0,idx=0,frequency=false,active=false,max=0,vector=false;
  function move(to){
    if(!active){x=to;return;}
    if(to>x){
      if(!frequency){
        grid.fft(f[0],f[1]);if(vector)grid.fft(f[2],f[3]);frequency=true;
      }
      const h=grid.transfer(to-x);
      grid.advance(f[0],f[1],h);if(vector)grid.advance(f[2],f[3],h);
    }
    x=to;
  }
  function spatial(out){
    if(out!==f)for(let j=0;j<(vector?4:2);j++)out[j].set(f[j]);
    if(frequency){
      grid.fft(out[0],out[1],true);if(vector)grid.fft(out[2],out[3],true);
      if(out===f)frequency=false;
    }
  }
  for(let col=0;col<columns;col++){
    const z=col*dx;
    while(idx<events.length && (events[idx].x<z || events[idx].x===z && events[idx].type!=='sensor')){
      const o=events[idx++];move(o.x);
      if(o.type==='light')active=true;
      if(!active)continue;
      spatial(f);
      if(o.type==='retarder'||o.type==='polarizer'||o.pol)vector=true;
      applyWaveElement(o,f,grid,nm);
    }
    move(z);
    if(active){
      spatial(a);
      for(let row=0;row<rows;row++){
        let s0=0,s1=0,s2=0,s3=0;
        for(let j=0;j<stride;j++){
          const i=start+row*stride+j,r=a[0][i],t=a[1][i],u=a[2][i],v=a[3][i];
          const p=r*r+t*t,q=u*u+v*v;
          s0+=p+q;s1+=p-q;s2+=2*(r*u+t*v);s3+=2*(r*v-t*u);
        }
        const address=4*(col*rows+row);
        pixels[address]=s0/stride;pixels[address+1]=s1/stride;
        pixels[address+2]=s2/stride;pixels[address+3]=s3/stride;
        max=Math.max(max,s0/stride);
      }
    }
    if(col%16===15)yield (col+1)/columns;
  }
  return {pixels,columns,rows,nm,dx,max,warnings:[...warnings]};
}
export function waveSection(result,x){
  const {dx,columns,rows,pixels}=result;
  const index=clamp(Math.round(x/dx),0,columns-1),begin=index*rows*4;
  const profile=pixels.subarray(begin,begin+rows*4),total=[0,0,0,0];
  let peak=0;
  for(let i=0;i<rows;i++){
    for(let s=0;s<4;s++)total[s]+=profile[4*i+s]*HEIGHT/rows;
    peak=Math.max(peak,profile[4*i]);
  }
  return {x:index*dx,profile,total,peak};
}
export function sectionCSV(result,x){
  const cut=waveSection(result,x),lines=['x_um,y_um,S0,S1,S2,S3'];
  for(let i=0;i<result.rows;i++)lines.push([cut.x,(i+.5)*HEIGHT/result.rows,...cut.profile.slice(i*4,i*4+4)].join(','));
  return lines.join('\r\n')+'\r\n';
}
export function runPropagation(scene,nm,options) {
  const gen=waveSlices(scene,nm,options);
  let step;
  do{step=gen.next();}while(!step.done);
  return step.value;
}
