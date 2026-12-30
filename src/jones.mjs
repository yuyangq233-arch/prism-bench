import { RAD, clamp } from './geometry.mjs';

// The transverse Jones vector is [Re Eu, Im Eu, Re Ev, Im Ev]. The slow axis
// has a positive phase lag for the exp(-i wt) convention. Work in a fixed basis.
export function plateMatrix(o) {
  const a=o.axis*RAD,c=Math.cos(a),s=Math.sin(a);
  const r=o.type==='polarizer'?0:Math.cos(o.delay*RAD);
  const i=o.type==='polarizer'?0:Math.sin(o.delay*RAD);
  return [c*c+s*s*r,s*s*i,c*s*(1-r),-c*s*i,s*s+c*c*r,c*c*i];
}
export function passPlate(m,v) {
  const a=v[0],b=v[1],c=v[2],d=v[3];
  v[0]=m[0]*a-m[1]*b+m[2]*c-m[3]*d;
  v[1]=m[1]*a+m[0]*b+m[3]*c+m[2]*d;
  v[2]=m[2]*a-m[3]*b+m[4]*c-m[5]*d;
  v[3]=m[3]*a+m[2]*b+m[5]*c+m[4]*d;
  return v[0]**2+v[1]**2+v[2]**2+v[3]**2;
}
export function stokes(a,b,c,d) {
  const u=a*a+b*b,v=c*c+d*d;
  return [u+v,u-v,2*(a*c+b*d),2*(a*d-b*c)];
}
export function slitOpen(o,distance) {
  const middle=(o.slits-1)/2;
  const index=clamp(Math.round(distance/o.pitch+middle),0,o.slits-1);
  return Math.abs(distance-o.pitch*(index-middle))<=o.gap/2;
}
// A collimated soft beam uses a normal distribution truncated to ±3σ.
// Quantile table avoids transcendental functions in the ray loop.
const softBeamTable=(()=>{
  const out=new Float64Array(4097);
  let sum=0;
  for(let i=0;i<16384;i++)sum+=Math.exp(-.5*((i+.5)*6/16384-3)**2);
  let mass=0,j=0;
  for(let i=0;i<16384;i++){
    const value=Math.exp(-.5*((i+.5)*6/16384-3)**2)/sum;
    while(j<4096 && j/4096<=mass+value){
      out[j]=(i+(j/4096-mass)/value)/16384-.5;j++;
    }
    mass+=value;
  }
  out[4096]=.5;
  return out;
})();
export function softAperture(u){
  const t=4096*clamp(u+.5,0,1),i=Math.min(4095,Math.floor(t));
  return softBeamTable[i]+(t-i)*(softBeamTable[i+1]-softBeamTable[i]);
}
