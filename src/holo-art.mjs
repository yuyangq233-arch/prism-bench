import { TAU } from './geometry.mjs';
import { square } from './illuminate.mjs';

function wing(ctx){
  const path=d=>new Path2D(d);
  const upper=path('M249 264 C209 208 127 219 79 183 C51 163 32 85 45 63 C57 46 135 79 172 110 C221 151 232 202 249 264 Z');
  const lower=path('M239 269 C199 231 109 209 82 232 C55 260 79 309 97 323 C105 375 153 394 168 385 C183 406 210 383 217 368 C228 351 246 307 239 269 Z');
  ctx.fillStyle='#fff';ctx.fill(upper);ctx.fill(lower);
  ctx.fillStyle='#000';
  for(const d of [
    'M222 227 Q175 90 70 78 Q95 126 222 227',
    'M218 229 Q99 120 61 93 Q80 157 218 229',
    'M207 228 Q108 165 68 132 Q95 187 207 228',
    'M185 222 Q142 203 104 179 Q136 204 185 222',
    'M65 67 C92 79 145 82 180 131 Q130 92 65 67',
    'M218 266 C174 238 105 221 98 249 C87 278 159 244 218 266',
    'M221 277 Q105 241 99 304 Q164 273 221 277',
    'M222 286 Q101 288 134 335 Q173 298 222 286',
    'M226 292 Q135 332 169 361 Q198 319 226 292',
    'M229 298 Q168 369 194 366 Q216 358 229 298'
  ])ctx.fill(path(d));
  ctx.fillStyle='#fff';
  ctx.fill(path('M173 371 Q167 438 99 459 Q153 455 188 373'));
  ctx.strokeStyle='#fff';ctx.lineWidth=4.5;
  ctx.stroke(path('M248 220 Q233 85 192 79 M245 316 Q241 424 210 428'));
  for(const [x,y,r] of [[192,79,6],[210,428,4],[77,200,4],[111,450,5],[68,336,3],[129,407,4],[55,229,3],[180,60,3],[75,367,5],[191,432,3]]) {
    ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();
  }
  ctx.fillStyle='#000';
  for(const [x,y,r] of [[60,81,5],[87,172,4],[108,190,3],[97,282,5],[111,316,6],[146,355,8],[177,374,5],[205,366,3]]) {
    ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();
  }
}
function rosette(ctx) {
  ctx.save();ctx.translate(256,256);
  ctx.strokeStyle='#fff';ctx.lineWidth=4.5;ctx.lineCap='round';
  for(let i=0;i<14;i++){
    ctx.rotate(TAU/14);
    ctx.beginPath();ctx.moveTo(0,-38);ctx.bezierCurveTo(-98,-67,-44,-172,0,-204);ctx.bezierCurveTo(44,-172,98,-67,0,-38);ctx.stroke();
    ctx.beginPath();ctx.moveTo(0,-128);ctx.quadraticCurveTo(-10,-173,0,-226);ctx.stroke();
    ctx.beginPath();ctx.arc(0,-226,4,0,TAU);ctx.fill();
  }
  ctx.lineWidth=3;
  for(const r of [21,43,159,210]){ctx.beginPath();ctx.arc(0,0,r,0,TAU);ctx.stroke();}
  ctx.beginPath();ctx.arc(0,0,11,0,TAU);ctx.fill();ctx.restore();
}
export function stamp(canvas,shape,text='光'){
  const ctx=canvas.getContext('2d',{willReadFrequently:true}),w=canvas.width;
  ctx.save();ctx.scale(w/512,w/512);
  ctx.fillStyle='#000';ctx.fillRect(0,0,512,512);
  ctx.fillStyle=ctx.strokeStyle='#fff';ctx.lineJoin=ctx.lineCap='round';
  if(shape==='butterfly'){
    ctx.save();ctx.translate(0,8);wing(ctx);ctx.translate(512,0);ctx.scale(-1,1);wing(ctx);ctx.restore();
    ctx.beginPath();ctx.ellipse(256,284,9,77,0,0,TAU);ctx.fill();
    ctx.beginPath();ctx.arc(256,204,10,0,TAU);ctx.fill();
  }else if(shape==='flower')rosette(ctx);
  else if(shape==='orbit'){
    ctx.save();ctx.translate(256,256);ctx.lineWidth=5;
    for(let i=0;i<3;i++){
      ctx.rotate(Math.PI/3);ctx.beginPath();ctx.ellipse(0,0,209,67,.23,0,TAU);ctx.stroke();
      ctx.beginPath();ctx.arc(202,48,14,0,TAU);ctx.fill();
    }
    ctx.beginPath();ctx.arc(0,0,37,0,TAU);ctx.fill();ctx.restore();
  } else if(shape==='text') {
    const value=Array.from(text.trim()).slice(0,8);
    if(value.length){
      const count=value.length,nrow=count<=2?1:count<=6?2:3,col=Math.ceil(count/nrow);
      const font=count===1?395:Math.min(217,430/col);
      ctx.font='bold '+font+'px "STKaiti","KaiTi","Microsoft YaHei UI",sans-serif';
      ctx.textAlign='center';ctx.textBaseline='middle';
      for(let i=0;i<nrow;i++) {
        const row=value.slice(i*col,(i+1)*col);
        row.forEach((v,j)=>ctx.fillText(v,256+font*(j-(row.length-1)/2),266+font*(i-(nrow-1)/2),font));
      }
    }
  }
  ctx.restore();
}
export function canvasMask(canvas,n) {
  const c=square(n),ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingQuality='high';ctx.drawImage(canvas,0,0,n,n);
  const data=ctx.getImageData(0,0,n,n).data,result=new Uint8Array(n*n);
  for(let i=0;i<result.length;i++)result[i]=data[4*i];
  return result;
}
export function historyChart(canvas,log,index=0) {
  if(!canvas)return;
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(w<4||!log?.length||!log[0].length)return;
  const dpr=Math.min(2,devicePixelRatio);
  canvas.width=w*dpr;canvas.height=h*dpr;
  const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);
  const bounds=log.flat().map(o=>o.similarity);
  const lo=Math.max(0,Math.min(...bounds)-.015),hi=Math.min(1,Math.max(...bounds)+.012);
  ctx.strokeStyle='#303743';ctx.lineWidth=1;
  for(let i=0;i<=2;i++){
    ctx.beginPath();ctx.moveTo(0,5+i*(h-10)/2);ctx.lineTo(w,5+i*(h-10)/2);ctx.stroke();
  }
  log.forEach((series,k)=>{
    const col=['#86ebd2','#b99aff','#ffcc87','#8ec4fa','#f296af','#c3f38a'][k];
    ctx.globalAlpha=log.length<3||index===k?1:.58;
    ctx.beginPath();series.forEach((o,j)=>ctx.lineTo(j*(w-3)/Math.max(1,series.length-1)+1.5,h-5-(o.similarity-lo)/(hi-lo)*(h-10)));
    ctx.lineWidth=log.length>2&&index===k?2.4:1.6;ctx.strokeStyle=col;ctx.stroke();
  });
}
