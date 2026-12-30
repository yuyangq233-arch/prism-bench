import { planePositions } from './grid.mjs';

export function postcardData(mask,n,title,options={}){
  if(!(mask instanceof Uint8Array)||mask.length!==n*n||![128,256,512].includes(n))throw new Error('相位片数据不完整');
  let bytes='';
  for(let j=0;j<mask.length;j+=8192)bytes+=String.fromCharCode(...mask.subarray(j,j+8192));
  const {tint='ice',dual=true,raw=false,exposure=1,focus=dual?-1:0,radius=Math.SQRT1_2,pad=0}=options;
  const depths=planePositions(options.depths?.length??(dual?2:1),options.depths);
  const eye=Number.isFinite(options.eye)&&Math.abs(options.eye)<=1?options.eye:null;
  return {depths,eye,title:String(title||'').trim().slice(0,32)||'光笺',codes:btoa(bytes),n,tint,dual,raw,exposure,focus,radius,pad};
}
// Preserve the complete drawing even when it reaches the edge or a corner.
export function emptyBorder(arrays,n) {
  let border=n;
  for(const pixels of arrays)for(let i=0;i<pixels.length;i++)if(pixels[i]>=8) {
    const x=i%n,y=Math.floor(i/n);
    border=Math.min(border,x,y,n-1-x,n-1-y);
  }
  return Math.max(0,(border-2)/n);
}
export function apertureRadius(arrays,n){
  let d2=0;
  for(const pixels of arrays){
    for(let i=0;i<pixels.length;i++){
      if(pixels[i]<8)continue;
      const x=Math.abs(i%n+.5-n/2)+.5,y=Math.abs(Math.floor(i/n)+.5-n/2)+.5;
      d2=Math.max(d2,x*x+y*y);
    }
  }
  return Math.min(Math.SQRT1_2,Math.sqrt(d2)/n+.012);
}
export function postcardHTML(template,data) {
  const json=JSON.stringify(data).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
  return template.replace('/* CARD_DATA */',()=>json);
}
