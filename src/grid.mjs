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
  reconstruct(mask,z=0) {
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
