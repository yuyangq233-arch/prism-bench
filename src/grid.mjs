// Scalar Fourier optics in normalised coordinates. Both transforms are unitary.
// A grayscale code v represents phase 2π v/256. No per-frame normalisation of
// the pupil is hidden in the display, so a saved mask can be reconstructed alone.
export const PI2=2*Math.PI;
export const cosPhase=new Float32Array(256),sinPhase=new Float32Array(256);
for(let i=0;i<256;i++){
  cosPhase[i]=Math.cos(PI2*i/256);sinPhase[i]=Math.sin(PI2*i/256);
}
export class FourierGrid {
  constructor(n) {
    if(!Number.isInteger(n) || n<4 || n>1024 || (n&(n-1)))throw new Error('FFT 尺寸必须是 4 至 1024 之间的二次幂');
    this.n=n;this.length=n*n;
    this.reverse=new Uint16Array(n);
    this.cos=new Float32Array(n>>1);this.sin=new Float32Array(n>>1);
    for(let i=0;i<n;i++){
      let j=i,k=0;
      for(let bit=1;bit<n;bit<<=1){k=(k<<1)|(j&1);j>>=1;}
      this.reverse[i]=k;
    }
    for(let i=0;i<n/2;i++){
      this.cos[i]=Math.cos(PI2*i/n);this.sin[i]=Math.sin(PI2*i/n);
    }
    this.shift=new Uint32Array(this.length);
    this.radial=new Float32Array(this.length);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const i=y*n+x;
      this.shift[i]=((y+n/2)&(n-1))*n+((x+n/2)&(n-1));
      this.radial[i]=((2*x+1-n)**2+(2*y+1-n)**2)/(n*n);
    }
  }
  rows(re,im,sign){
    const {n,length,reverse,cos,sin}=this;
    for(let start=0;start<length;start+=n) {
      for(let j=1;j<n-1;j++){
        const swap=reverse[j];
        if(swap<=j)continue;
        const a=start+j,b=start+swap,tr=re[a],ti=im[a];
        re[a]=re[b];im[a]=im[b];re[b]=tr;im[b]=ti;
      }
      for(let half=1;half<n;half*=2){
        const step=n/(2*half);
        for(let offset=start;offset<start+n;offset+=2*half) {
          for(let t=0;t<half;t++){
            const j=offset+t,k=j+half,idx=t*step;
            const c=cos[idx],s=sign*sin[idx];
            const u=re[k]*c-im[k]*s,v=re[k]*s+im[k]*c;
            re[k]=re[j]-u;im[k]=im[j]-v;
            re[j]+=u;im[j]+=v;
          }
        }
      }
    }
  }
  transpose(re,im,scale) {
    const {n}=this;
    for(let y=0;y<n;y++){
      const d=y*n+y;re[d]*=scale;im[d]*=scale;
      for(let x=y+1;x<n;x++){
        const i=y*n+x,j=x*n+y,a=re[i],b=im[i];
        re[i]=re[j]*scale;im[i]=im[j]*scale;
        re[j]=a*scale;im[j]=b*scale;
      }
    }
  }
  transform(re,im,inverse=false) {
    if(re.length!==this.length||im.length!==this.length)throw new Error('复数矩阵尺寸不匹配');
    const sign=inverse?1:-1;
    this.rows(re,im,sign);this.transpose(re,im,1);
    this.rows(re,im,sign);this.transpose(re,im,1/this.n);
  }
  quadratic(z){
    const c=new Float32Array(this.length),s=new Float32Array(this.length);
    for(let i=0;i<this.length;i++){
      const a=PI2*z*this.radial[i];c[i]=Math.cos(a);s[i]=Math.sin(a);
    }
    return {c,s};
  }
  forward(mask,prop,re,im) {
    if(mask.length!==this.length)throw new Error('相位片尺寸不匹配');
    const {c,s}=prop;
    for(let i=0;i<this.length;i++) {
      const u=cosPhase[mask[i]],v=sinPhase[mask[i]];
      re[i]=u*c[i]-v*s[i];im[i]=v*c[i]+u*s[i];
    }
    this.transform(re,im);
  }
  reconstruct(mask,z=0,eye=null) {
    if(eye!==null){
      if(!Number.isFinite(eye)||Math.abs(eye)>1||mask.length!==this.length)throw new Error('观察孔径参数错误');
      // A movable, softly edged sub-pupil gives defocused features actual
      // depth-dependent parallax. No target pixels take part in this view.
      const {n,length}=this, re=new Float32Array(length),im=new Float32Array(length);
      let area=0;
      for(let y=0;y<n;y++)for(let x=0;x<n;x++){
        const i=x+y*n,dx=(2*x+1-n)/n-eye*.45,dy=(2*y+1-n)/n;
        const q=Math.min(1,Math.max(0,(.55-Math.hypot(dx,dy))/.075));
        if(!q)continue;
        const weight=q*q*(3-2*q);
        const angle=PI2*(z*this.radial[i]+mask[i]/256);
        re[i]=weight*Math.cos(angle);im[i]=weight*Math.sin(angle);area+=weight*weight;
      }
      this.transform(re,im);
      const intensity=this.intensity(re,im);
      // Match exposure to the unobstructed pupil so changing the viewing
      // direction does not create a brightness cue.
      for(let j=0;j<intensity.length;j++)intensity[j]*=length/area;
      return intensity;
    }
    const re=new Float32Array(this.length),im=new Float32Array(this.length);
    this.forward(mask,this.quadratic(z),re,im);
    return this.intensity(re,im);
  }
  bestFocus(mask) {
    // The PNG has no solver metadata. Compare concentration at the three
    // standard planes using the normalised second moment of intensity.
    let best=null;
    for(const focus of [0,-focalStep(this.n),focalStep(this.n)]){
      const field=this.reconstruct(mask,focus);
      let sum=0,second=0;
      for(const power of field){sum+=power;second+=power*power;}
      const score=field.length*second/(sum*sum);
      if(!best||score>best.score)best={focus,score,field};
    }
    return best;
  }
  intensity(re,im) {
    const result=new Float32Array(this.length);
    for(let i=0;i<this.length;i++) result[this.shift[i]]=re[i]*re[i]+im[i]*im[i];
    return result;
  }
}
export const focalStep=n=>n*5/128;
export const MAX_PLANES=6;
export const planeName=i=>'ABCDEF'[i];
export function planePositions(count,depths=null){
  if(!Number.isInteger(count)||count<1||count>MAX_PLANES)throw new Error('请选择 1 至 6 个目标焦面');
  if(depths==null)return Array.from({length:count},(_,i)=>count===1?0:Math.round((2*i/(count-1)-1)*1000)/1000);
  if(!Array.isArray(depths)||depths.length!==count||count===1&&depths[0]!==0||
    depths.some((z,i)=>!Number.isFinite(z)||z< -1||z>1||i&&z-depths[i-1]<.099999))
    throw new Error('焦面应按深度递增排列，间隔至少为全程的 5%');
  return depths.slice();
}
export function focusIndex(depths,z){return depths.findIndex(d=>Math.abs(d-z)<.00051);}
export function followPlane(depths,z){
  if(depths.length===1)return 0;
  return depths.find(d=>d>z+.00051)??depths[0];
}
// Equal time per subject, continuous cosine interpolation between stops.
// t=0 to 1 traverses the whole stack, t=1 to 2 travels back.
export function focalSweep(depths,t){
  const u=((t%2)+2)%2,p=u<=1?u:2-u;
  if(depths.length===1)return (-Math.cos(Math.PI*p))**3;
  const q=p*(depths.length-1),i=Math.min(depths.length-2,Math.floor(q));
  const s=Math.min(1,Math.max(0,(q-i-.085)/.83));
  return depths[i]+(depths[i+1]-depths[i])*(.5-.5*Math.cos(Math.PI*s));
}
export function sweepStart(depths,z){
  if(depths.length===1)return Math.acos(-Math.cbrt(z))/Math.PI;
  const next=depths.findIndex(d=>d>=z);
  if(next<=0)return next===0?0:1;
  const u=(z-depths[next-1])/(depths[next]-depths[next-1]);
  return (next-1+.085+.83*Math.acos(Math.max(-1,Math.min(1,1-2*u)))/Math.PI)/(depths.length-1);
}
