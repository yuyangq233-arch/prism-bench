export function square(size) {
  const canvas=document.createElement('canvas');
  canvas.width=size;canvas.height=size;
  return canvas;
}

export function paintPhase(canvas,codes,n) {
  canvas.width=canvas.height=n;
  const ctx=canvas.getContext('2d'),img=ctx.createImageData(n,n),data=img.data;
  for(let i=0;i<codes.length;i++){
    const j=i*4;data[j]=data[j+1]=data[j+2]=codes[i];data[j+3]=255;
  }
  ctx.putImageData(img,0,0);
}
export const tints={ice:[.21,1,1.32],amber:[1.38,.65,.19],violet:[.71,.44,1.35],jade:[.29,1.4,.6],white:[1,1,1]};
export function illuminate(canvas,intensity,n,tint,exposure=1,raw=false){
  const ctx=canvas.getContext('2d',{alpha:false}),w=canvas.width;
  const src=canvas._source?.width===n?canvas._source:(canvas._source=square(n));
  const light=src.getContext('2d'),img=light.createImageData(n,n),pixels=img.data;
  const rgb=tints[tint]||tints.ice;
  const s=.19*exposure;
  for(let i=0;i<intensity.length;i++){
    const j=4*i,val=Math.max(0,intensity[i]);
    // Fixed transfer curve across focal planes. No target image is mixed in.
    const f=val*s;
    const v=f/(1+.67*f),coat=Math.min(1,Math.max(0,(v-1.09)*1.7));
    pixels[j]=Math.min(255,238*v*rgb[0]+99*coat);
    pixels[j+1]=Math.min(255,238*v*rgb[1]+68*coat);
    pixels[j+2]=Math.min(255,238*v*rgb[2]+48*coat);
    pixels[j+3]=255;
  }
  light.putImageData(img,0,0);
  ctx.save();
  ctx.fillStyle='#03070c';ctx.fillRect(0,0,w,w);ctx.globalCompositeOperation='screen';
  ctx.imageSmoothingQuality=raw?'low':'medium';
  ctx.imageSmoothingEnabled=!raw;ctx.drawImage(src,0,0,w,w);
  if(!raw)for(const [radius,alpha] of [[.006,.28],[.029,.24],[.069,.1]]){
    ctx.globalAlpha=alpha;ctx.filter='blur('+w*radius+'px)';ctx.drawImage(src,0,0,w,w);
  }
  ctx.restore();
}
