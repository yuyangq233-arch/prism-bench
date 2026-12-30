import { planePositions } from './grid.mjs';

// A small standard PNG tEXt chunk holds only the dimensionless focus stops.
// All image samples are unchanged. Readers that strip text still get the mask.
const phaseTag='PrismBench.Focus.v1\0';
function pngCheck(bytes){
  let n=0xffffffff;
  for(const b of bytes){
    n^=b;
    for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);
  }
  return (n^0xffffffff)>>>0;
}
function phaseChunks(bytes,fn){
  if(bytes.length<33)throw new Error('相位片文件不完整');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let start=8;
  while(start+12<=bytes.length){
    const len=view.getUint32(start),end=start+12+len;
    if(end>bytes.length)throw new Error('相位片文件不完整');
    const id=view.getUint32(start+4);
    if(fn(id,start,end,len))return;
    if(id===0x49454e44)return;
    start=end;
  }
}
export function embedFocus(bytes,depths){
  const values=planePositions(depths.length,depths);
  const data=new TextEncoder().encode('tEXt'+phaseTag+JSON.stringify(values));
  const chunk=new Uint8Array(data.length+8),view=new DataView(chunk.buffer);
  view.setUint32(0,data.length-4);chunk.set(data,4);view.setUint32(chunk.length-4,pngCheck(data));
  let index=-1;
  phaseChunks(bytes,(id,start,end)=>{
    if(id===0x49484452){index=end;return true;}
  });
  if(index===-1)throw new Error('没有找到 PNG 图像头');
  const out=new Uint8Array(bytes.length+chunk.length);
  out.set(bytes.subarray(0,index));out.set(chunk,index);out.set(bytes.subarray(index),index+chunk.length);
  return out;
}
export async function phaseWithStops(png,depths){
  // Keep the original single and dual PNG export byte for byte compatible.
  if(depths.length===1||depths.length===2&&depths[0]===-1&&depths[1]===1)return png;
  const tagged=embedFocus(new Uint8Array(await png.arrayBuffer()),depths);
  return new Blob([tagged],{type:'image/png'});
}
export function focusFromPNG(bytes){
  let depths=null;
  phaseChunks(bytes,(id,start,end,len)=>{
    if(id!==0x74455874||len>400||len<=phaseTag.length)return;
    const text=new TextDecoder().decode(bytes.subarray(start+8,end-4));
    if(!text.startsWith(phaseTag))return;
    const check=new DataView(bytes.buffer,bytes.byteOffset+end-4,4).getUint32(0);
    if(check===pngCheck(bytes.subarray(start+4,end-4))){
      try{
        const input=JSON.parse(text.slice(phaseTag.length));
        if(Array.isArray(input))depths=planePositions(input.length,input);
      }catch{}
    }
    return true;
  });
  return depths;
}
