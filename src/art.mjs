import { WIDTH, HEIGHT, RAD, TAU, clamp, contour, bounds, isGlass, world } from './geometry.mjs';
import { SPOTS, spectrumCSS } from './optics.mjs';

export function pathThrough(ctx,pts,close=false) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0],pts[0][1]);
  for(let j=1;j<pts.length;j++) ctx.lineTo(pts[j][0],pts[j][1]);
  if(close) ctx.closePath();
}
export function roundRect(ctx,x,y,w,h,r,fill,stroke,line=1) {
  ctx.beginPath(); ctx.roundRect(x,y,w,h,r);
  if(fill) {ctx.fillStyle=fill;ctx.fill();}
  if(stroke) {ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke();}
}
export function linePath(ctx,x1,y1,x2,y2,stroke,thickness=1) {
  ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);
  ctx.strokeStyle=stroke;ctx.lineWidth=thickness;ctx.stroke();
}
export function dot(ctx,x,y,r,fill,stroke,thickness=1) {
  ctx.beginPath();ctx.arc(x,y,r,0,TAU);
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=thickness;ctx.stroke();}
}
export function linear(ctx,x1,y1,x2,y2,stops) {
  const g=ctx.createLinearGradient(x1,y1,x2,y2);
  for(const entry of stops) g.addColorStop(...entry);
  return g;
}
export function glowPoint(ctx,x,y,r,c,alpha=1) {
  ctx.save();
  const f=ctx.createRadialGradient(x,y,0,x,y,r);
  f.addColorStop(0,c);f.addColorStop(1,'transparent');
  ctx.globalAlpha*=alpha;ctx.fillStyle=f;ctx.fillRect(x-r,y-r,2*r,2*r);
  ctx.restore();
}
export function place(ctx,o) {
  ctx.translate(o.x,o.y);ctx.rotate(o.angle*RAD);
}
export function drawBase(ctx,grid=false,black=false) {
  const bg=ctx.createRadialGradient(795,451,10,805,470,957);
  bg.addColorStop(0,'#101720');bg.addColorStop(.6,'#0a0f17');bg.addColorStop(1,'#070a10');
  ctx.fillStyle=black?'#030407':bg;
  ctx.fillRect(0,0,WIDTH,HEIGHT);
  if(grid) {
    ctx.save();
    ctx.fillStyle='rgba(174,203,225,.19)';
    ctx.beginPath();
    for(let x=0;x<=WIDTH;x+=40) for(let y=0;y<=HEIGHT;y+=40) {
      if(x%200===0 && y%200===0) {
        ctx.rect(x-.65,y-5,1.3,10);
        ctx.rect(x-5,y-.65,10,1.3);
      } else ctx.rect(x-1.05,y-1.05,2.1,2.1);
    }
    ctx.fill();ctx.restore();
  }
}
function glass(ctx,o) {
  const pts=contour(o,104);
  const {top:t,bottom:b,left:l,right:r}=bounds(o);
  ctx.save();
  pathThrough(ctx,pts,true);ctx.clip();
  // Multiple coated facets, all clipped to the very same shape used in tracing.
  ctx.fillStyle=linear(ctx,l,t,r,b,[
    [0,'rgba(202,229,255,.24)'],[.29,'rgba(141,196,245,.12)'],[.52,'rgba(104,144,222,.065)'],
    [.67,'rgba(143,171,255,.11)'],[1,'rgba(183,219,255,.26)']]);
  ctx.fillRect(l-1,t-1,r-l+2,b-t+2);
  const m=r-l,h=b-t;
  ctx.fillStyle=linear(ctx,l,b,l+.83*m,t+.46*h,[
    [0,'rgba(188,237,255,.09)'],[.37,'rgba(151,205,255,.009)'],[.39,'rgba(210,242,255,.049)'],
    [.56,'rgba(189,232,255,.014)'],[.76,'rgba(184,226,255,.006)'],[.775,'rgba(203,239,255,.064)'],[1,'rgba(255,255,255,0)']]);
  ctx.fillRect(l-1,t-1,r-l+2,b-t+2);
  if(o.type==='drop') {
    const radius=o.size/2;
    const f=ctx.createRadialGradient(0,0,.67*radius,0,0,radius);
    f.addColorStop(0,'rgba(128,181,255,0)');f.addColorStop(.89,'rgba(175,231,255,.08)');f.addColorStop(1,'rgba(199,221,255,.23)');
    ctx.fillStyle=f;ctx.fillRect(l,t,m,h);
    glowPoint(ctx,-.46*radius,-.73*radius,.33*radius,'#c6e9ff',.22);
  }
  const rim=linear(ctx,l,t,r,b,[
    [0,'#709ac7'],[.14,'#cff4ff'],[.32,'#87a6d7'],[.47,'#ecf9ff'],[.63,'#7297bb'],[.83,'#b3d4f6'],[1,'#9f9ade']]);
  ctx.lineJoin='round';
  for (const [w,alpha] of [[22,.038],[10,.093],[5.5,.22],[2.5,.68]]) {
    pathThrough(ctx,pts,true);ctx.strokeStyle=rim;ctx.lineWidth=w;ctx.globalAlpha=alpha;ctx.stroke();
  }
  ctx.globalAlpha=.38;
  if(pts.length<30) {
    for(let i=0;i<pts.length;i++) {
      const [ax,ay]=pts[i], [bx,by]=pts[(i+1)%pts.length];
      const len=Math.hypot(bx-ax,by-ay), cx=bx-ax,cy=by-ay;
      const ex=cy/len*4, ey=-cx/len*4;
      const shine=linear(ctx,ax,ay,bx,by,[[0,'#f7fdff'],[.16,'#7194c6'],[.4,'#e3f8ff'],[.48,'#51638c'],[.78,'#8daed2'],[1,'#ececff']]);
      linePath(ctx,ax-ex,ay-ey,bx-ex,by-ey,shine,1.55);
      linePath(ctx,ax+ex,ay+ey,bx+ex,by+ey,shine,1.55);
      glowPoint(ctx,ax,ay,16,'#d2eeff',.9);
    }
  }
  ctx.restore();
  pathThrough(ctx,pts,true);
  ctx.lineJoin='round';ctx.lineWidth=1.65;ctx.strokeStyle=rim;ctx.stroke();
}
function lamp(ctx,o) {
  const half=o.size/2, h=Math.max(half+6,18), color=o.white?'#f2f9ff':spectrumCSS(o.nm);
  const metal=linear(ctx,-25,-h,-25,h,[
    [0,'#617083'],[.035,'#344359'],[.11,'#222b3c'],[.52,'#1c2632'],[.94,'#0c1119'],[1,'#435060']]);
  if (o.fan>185 && o.size<10) {
    dot(ctx,0,0,13,'#0f141d','#7b869a',1.6);
    dot(ctx,0,0,7,color);
    glowPoint(ctx,0,0,34,color,.6);
    return;
  }
  roundRect(ctx,-44,-h+5,15,h*2-10,5,'#121926','#475163',1.4);
  roundRect(ctx,-39,-h,34,h*2,5,metal,'#718092',1.3);
  for(let i=0;i<3;i++) roundRect(ctx,-32+5*i,-h+6,2.6,2*h-12,1.3,'#080c14','rgba(211,227,255,.14)',.8);
  roundRect(ctx,-14,-h-1,12,h*2+2,3,'#1c2736','#7a8da7',1.3);
  roundRect(ctx,-8,-half-2,8,o.size+4,2.5,color);
  const f=linear(ctx,-16,0,10,0,[[0,'transparent'],[.52,color],[1,'transparent']]);
  ctx.save();ctx.globalAlpha=.3;ctx.fillStyle=f;ctx.fillRect(-16,-half-5,26,o.size+10);ctx.restore();
  glowPoint(ctx,-1,-half,20,color,.28);glowPoint(ctx,-1,half,20,color,.32);
}
function sensorScreen(ctx,o,reading) {
  const h=o.size/2;
  roundRect(ctx,-4,-h-5,16,o.size+10,5,'#192634','#8193a2',1.6);
  roundRect(ctx,-2.5,-h,7,o.size,2,'#0b111b');
  for(let v=-h+10; v<h-8; v+=10) {
    linePath(ctx,(v+h)%50===0?5:8,v,11,v,'#90a4b7',1.3);
  }
  if(!reading || !reading.energy) return;
  const spots=reading.spots;
  let max=0;
  for(let i=0;i<spots.length;i++) max=Math.max(max,spots[i]);
  if(max<=0)return;
  for(let i=0;i<SPOTS;i++) {
    const j=3*i,v=Math.max(spots[j],spots[j+1],spots[j+2]);
    if(v<=0) continue;
    const mul=255*Math.pow(v/max,.32)/v;
    const color='rgb('+[0,1,2].map(k=>Math.round(spots[j+k]*mul)).join(',')+')';
    ctx.fillStyle=color;
    ctx.fillRect(-3,-h+i*o.size/SPOTS,7,o.size/SPOTS+1);
  }
}
export function drawInstrument(ctx,o,reading) {
  ctx.save();place(ctx,o);
  const h=o.size/2;
  if(isGlass(o.type)) glass(ctx,o);
  else if (o.type==='light') lamp(ctx,o);
  else if (o.type==='sensor') sensorScreen(ctx,o,reading);
  else if (o.type==='thin'){
    const stroke=linear(ctx,0,-h,0,h,[[0,'#95fbeb'],[.55,'#82c9fc'],[1,'#aeaaf9']]);
    ctx.lineCap='round';
    ctx.beginPath();ctx.moveTo(0,-h);ctx.quadraticCurveTo(31,0,0,h);ctx.quadraticCurveTo(-31,0,0,-h);
    ctx.fillStyle='rgba(136,215,245,.14)';ctx.fill();
    ctx.strokeStyle=stroke;ctx.lineWidth=2.2;ctx.stroke();
    linePath(ctx,0,-h,0,h,stroke,1.4);
    for(const d of [-1,1]){
      pathThrough(ctx,[[-10,d*(h-14)],[0,d*h],[10,d*(h-14)]]);ctx.strokeStyle=stroke;ctx.lineWidth=3;ctx.stroke();
    }
  } else if(o.type==='slit'){
    const segments=[];
    let edge=-h;
    for(let j=0;j<o.slits;j++){
      const y=(j-(o.slits-1)/2)*o.pitch;
      if(y-o.gap/2>edge)segments.push([edge,Math.min(h,y-o.gap/2)]);
      edge=Math.max(edge,y+o.gap/2);
      if(edge>=h)break;
    }
    if(edge<h)segments.push([edge,h]);
    for(const [a,b] of segments)if(b>a){
      ctx.fillStyle='#364355';ctx.fillRect(-6,a,12,b-a);
      linePath(ctx,6,a,6,b,'#90a6bf',1.8);
      linePath(ctx,-6,a,6,a,'#b5cbe0',1.8);linePath(ctx,-6,b,6,b,'#b5cbe0',1.8);
    }
  } else if(o.type==='polarizer'||o.type==='retarder'){
    const col=o.type==='polarizer'?'#71d0fc':'#d1a0ff';
    roundRect(ctx,-8,-h,16,o.size,4,col+'32',col,1.7);
    for(let d=-h+7;d<h-6;d+=13)linePath(ctx,-6,d+4,6,d-4,col,1.15);
    const y=-h+Math.min(27,h);
    dot(ctx,0,y,15,'#141f2c',col,2);
    const r=o.axis*RAD;
    linePath(ctx,-10*Math.cos(r),y-10*Math.sin(r),10*Math.cos(r),y+10*Math.sin(r),col,3.5);
  } else if (o.type==='mirror'||o.type==='arc') {
    const pts=contour(o,110);
    ctx.lineCap='round';
    pathThrough(ctx,pts);
    const shine=linear(ctx,0,-h,0,h,[[0,'#92a8bf'],[.17,'#ebf8ff'],[.43,'#88a0bb'],[.75,'#dbeeff'],[1,'#839ab9']]);
    for(const [w,c] of [[10,'#080b13'],[8,'#4e5c73'],[4,shine],[1.3,'#ffffff']]){
      ctx.strokeStyle=c;ctx.lineWidth=w;ctx.stroke();
    }
    for(const p of [pts[0],pts.at(-1)]) dot(ctx,...p,5.4,'#3c4a61','#94acce',1.3);
  } else if (o.type==='stop'){
    roundRect(ctx,-6,-h,12,o.size,3,'#2a3548','#707f98',1.6);
    for(let y=-h+5;y<h-10;y+=10) linePath(ctx,-4,y+5,4,y,'#0e1523',2);
  } else {
    const c=o.type==='filter'?spectrumCSS(o.nm):o.type==='splitter'?'#84d9ff':'#c2bcff';
    ctx.globalAlpha=.16;roundRect(ctx,-6,-h,12,o.size,2,c);
    ctx.globalAlpha=1;roundRect(ctx,-6,-h,12,o.size,2,null,c,1.75);
    if(o.type==='grating') for(let y=-h+5;y<h-4;y+=5) linePath(ctx,-4,y,4,y,c,1.4);
    else if(o.type==='splitter') {
      ctx.setLineDash([8,5]);linePath(ctx,0,-h,0,h,'#b6eaff',2);
    } else linePath(ctx,0,-h,0,h,c,2.2);
  }
  ctx.restore();
}
export function compose(ctx,scene,light,readings,options={}) {
  ctx.save();
  ctx.scale(ctx.canvas.width/WIDTH,ctx.canvas.height/HEIGHT);
  drawBase(ctx,options.grid,options.black);
  if(!options.lightOnly) {
    for(const o of scene.objects) if(!o.hidden) drawInstrument(ctx,o,readings?.find(r=>r.id===o.id));
  }
  if(light) {
    ctx.globalCompositeOperation='screen';
    ctx.drawImage(light,0,0,WIDTH,HEIGHT);
    ctx.globalCompositeOperation='source-over';
  }
  ctx.restore();
}
