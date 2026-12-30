import { square } from './illuminate.mjs';

// Decode locally and preserve aspect ratio. Composite transparent pixels
// against black; a dark logo on a light background can be inverted separately.
export async function readArtwork(file,negative=false){
  if(!file||file.size>16*1024*1024||!['image/png','image/webp','image/jpeg'].includes(file.type))
    throw new Error('请选择每张不超过 16 MB 的 PNG、JPEG 或 WebP 图片。');
  let bitmap;
  try{
    bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
  }catch{throw new Error('图片解码失败，请检查文件格式。');}
  const c=square(512),ctx=c.getContext('2d',{willReadFrequently:true});
  try{
    const {width:w,height:h}=bitmap;
    if(!w||!h||w*h>36000000)throw new Error('请先把图片缩小到 3600 万像素以内。');
    const ratio=480/Math.max(w,h);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(bitmap,(512-w*ratio)/2,(512-h*ratio)/2,w*ratio,h*ratio);
  }finally{bitmap.close();}
  const image=ctx.getImageData(0,0,512,512),p=image.data;
  for(let i=0;i<p.length;i+=4){
    const v=.2126*p[i]+.7152*p[i+1]+.0722*p[i+2];
    const y=(negative?255-v:v)*p[i+3]/255;
    p[i]=p[i+1]=p[i+2]=y;p[i+3]=255;
  }
  ctx.putImageData(image,0,0);
  return c;
}
