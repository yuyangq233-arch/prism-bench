import { WIDTH, HEIGHT, RAD, TAU, clamp, world, local, isGlass, contour, bounds } from './geometry.mjs';
import { drawInstrument, pathThrough, roundRect, linePath, dot, place, drawBase } from './art.mjs';
import { spectrumCSS } from './optics.mjs';
import { $ } from './shell.mjs';

export function handlesFor(o,scale) {
  if(!o||o.hidden||o.locked) return [];
  const b=bounds(o),handles=[];
  function add(kind,x,y,extra={}) {
    handles.push({kind,...world(o,x,y),...extra});
  }
  const gap=31/scale;
  const anchors=o.type==='light'?[[b.right,0,1,0],[0,b.top,0,-1],[-42,0,-1,0]]:
    [[0,b.top,0,-1],[b.right,0,1,0],[b.left,0,-1,0],[0,b.bottom,0,1]];
  for(const [x,y,nx,ny] of anchors) {
    const p=world(o,x+nx*gap,y+ny*gap);
    if(p.x<8/scale || p.y<8/scale || p.x>WIDTH-8/scale || p.y>HEIGHT-8/scale)continue;
    add('rotate',x+nx*gap,y+ny*gap,{anchor:world(o,x,y)});
    break;
  }
  if(o.type==='poly')o.points.forEach(([x,y],i)=>add('vertex',x,y,{index:i}));
  else if(o.type==='prism')add('scale',b.right,b.bottom);
  else add('scale',0,b.bottom);
  return handles;
}
export function handleAt(o,p,s,touch=false) {
  const threshold=(touch?19:11)/s;
  return handlesFor(o,s).find(h=>Math.hypot(h.x-p.x,h.y-p.y)<=threshold);
}
export function edgeAt(o,p,s) {
  const q=local(o,p.x,p.y);
  let best=10/s,choice=null;
  for(let i=0;i<o.points.length;i++){
    const a=o.points[i],b=o.points[(i+1)%o.points.length];
    const dx=b[0]-a[0],dy=b[1]-a[1];
    const t=clamp(((q.x-a[0])*dx+(q.y-a[1])*dy)/(dx*dx+dy*dy),0,1);
    const pos=[a[0]+dx*t,a[1]+dy*t];
    const dist=Math.hypot(pos[0]-q.x,pos[1]-q.y);
    if(dist<best){best=dist;choice={index:i+1,pos};}
  }
  return choice;
}
function outline(ctx,o,s,active) {
  ctx.save();place(ctx,o);
  const c=active?'#96f9df':'#d9eeff';
  ctx.globalAlpha=active?.95:.65;
  ctx.lineWidth=1.3/s;ctx.strokeStyle=c;
  if(isGlass(o.type) || o.type==='arc'){
    pathThrough(ctx,contour(o,86),isGlass(o.type));ctx.stroke();
  } else {
    const b=bounds(o),pad=5/s;
    roundRect(ctx,b.left-pad,b.top-pad,b.right-b.left+pad*2,b.bottom-b.top+pad*2,pad,null,c,1.2/s);
  }
  ctx.restore();
  if (!active || o.locked)return;
  for (const h of handlesFor(o,s)) {
    if(h.kind==='rotate') {
      linePath(ctx,h.anchor.x,h.anchor.y,h.x,h.y,'#a4e4d5b0',1/s);
      dot(ctx,h.x,h.y,7/s,'#11332e','#9aefd9',1.4/s);
      dot(ctx,h.x,h.y,2.5/s,'#95f1db');
    } else if(h.kind==='vertex'){
      dot(ctx,h.x,h.y,4.6/s,'#163b36','#a2f9e1',1.5/s);
    } else roundRect(ctx,h.x-4.5/s,h.y-4.5/s,9/s,9/s,2/s,'#163b36','#a2f9e1',1.5/s);
  }
}
function probeOverlay(ctx,s,probe,path) {
  ctx.save();
  ctx.fillStyle='#02081088';ctx.fillRect(0,0,WIDTH,HEIGHT);
  const color=spectrumCSS(probe.nm);
  let n=0;
  const labels=[];
  ctx.lineCap='round';
  for(const item of path) {
    const {x,y,xx,yy,nx,ny}=item;
    linePath(ctx,x,y,xx,yy,'#02040afa',4.5/s);
    linePath(ctx,x,y,xx,yy,color,2.35/s);
    linePath(ctx,x,y,xx,yy,'#ffffff9e',.7/s);
    const along=Math.atan2(yy-y,xx-x);
    if(Math.hypot(yy-y,xx-x)*s>50){
      ctx.save();ctx.translate(.45*x+.55*xx,.45*y+.55*yy);ctx.rotate(along);
      pathThrough(ctx,[[-5/s,-4.5/s],[4/s,0],[-5/s,4.5/s]]);
      ctx.lineWidth=1.9/s;ctx.strokeStyle='#edfcff';ctx.stroke();ctx.restore();
    }
    if(item.kind==='exit')continue;
    n++;
    if(nx!==undefined) {
      ctx.setLineDash([3/s,4/s]);
      linePath(ctx,xx-48/s*nx,yy-48/s*ny,xx+48/s*nx,yy+48/s*ny,'#eef7ffd4',1/s);
      ctx.setLineDash([]);
    }
    dot(ctx,xx,yy,3.8/s,'#0e1725','#f9faff',1.3/s);
    if(n>24)continue;
    let px=xx+13/s,py=yy-23/s;
    if(labels.some(p=>Math.hypot(p.x-px,p.y-py)*s<22))py=yy+23/s;
    if(labels.some(p=>Math.hypot(p.x-px,p.y-py)*s<22))continue;
    labels.push({x:px,y:py});
    dot(ctx,px,py,9.4/s,'#101b26','#9ddace',1/s);
    ctx.fillStyle='#d8fcf1';ctx.font=11/s+'px Consolas,monospace';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(n,px,py+.8/s);
  }
  ctx.restore();
}

export class Worktable {
  constructor(studio){
    this.studio=studio;
    this.frame=$('#viewport');this.canvas=$('#bench');this.overlay=$('#overlay');
    this.zoom=1;this.panX=0;this.panY=0;
  }
  resize() {
    this.w=this.frame.clientWidth;this.h=this.frame.clientHeight;
    this.dpr=Math.min(2,devicePixelRatio||1);
    this.overlay.width=Math.round(this.w*this.dpr);this.overlay.height=Math.round(this.h*this.dpr);
    const base=Math.max(1e-4,Math.min(this.w/WIDTH,this.h/HEIGHT));
    this.base=base;
    this.portrait=this.w<=740 && this.h-base*HEIGHT>340;
    this.frame.classList.toggle('portrait',this.portrait);
    const width=Math.max(400,Math.min(2400,Math.ceil(WIDTH*base*this.dpr/8)*8));
    if(this.canvas.width!==width) {
      this.canvas.width=width;this.canvas.height=width*5/8;
    }
    this.project();this.paint();
    return this.studio.engine.resize(width);
  }
  project(){
    this.s=this.zoom*this.base;
    const w=WIDTH*this.s,h=HEIGHT*this.s;
    const maxX=Math.max(0,(w-this.w)/2+Math.min(120,this.w*.25));
    const maxY=Math.max(0,(h-this.h)/2+Math.min(90,this.h*.2));
    this.panX=clamp(this.panX,-maxX,maxX);
    this.panY=clamp(this.panY,-maxY,maxY);
    this.left=(this.w-w)*.5+this.panX;
    this.top=(this.h-h)*.5+this.panY;
    Object.assign($('#table').style,{
      left:this.left+'px',top:this.top+'px',width:w+'px',height:h+'px'
    });
    $('#zoom').textContent=Math.round(100*this.zoom)+'%';
    this.frame.classList.toggle('magnified',this.zoom>1.02||Math.abs(this.panY)>15);
    this.studio.quickPanel();
    this.draw();
  }
  point(e) {
    const rect=this.overlay.getBoundingClientRect();
    const px=e.clientX-rect.left,py=e.clientY-rect.top;
    const x=(px-this.left)/this.s,y=(py-this.top)/this.s;
    return {x,y,px,py,inside:x>=0&&x<=WIDTH&&y>=0&&y<=HEIGHT};
  }
  fit(){this.zoom=1;this.panX=0;this.panY=0;this.project();}
  zoomTo(value,x=this.w/2,y=this.h/2) {
    const next=clamp(value,.25,6),ratio=next/this.zoom;
    this.panX=(this.panX-x+this.w/2)*ratio+x-this.w/2;
    this.panY=(this.panY-y+this.h/2)*ratio+y-this.h/2;
    this.zoom=next;this.project();
  }
  paint(){
    const st=this.studio,ctx=this.canvas.getContext('2d');
    ctx.save();ctx.scale(this.canvas.width/WIDTH,this.canvas.height/HEIGHT);
    drawBase(ctx,st.grid&&!st.clean);
    for(const o of st.scene.objects) {
      if(!o.hidden)drawInstrument(ctx,o,st.engine.sensors?.find(r=>r.id===o.id));
    }
    ctx.restore();
    this.draw();
  }
  draw(){
    const st=this.studio, s=this.s, ctx=this.overlay.getContext('2d');
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,this.overlay.width,this.overlay.height);
    if(st.clean||!s)return;
    ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
    ctx.translate(this.left,this.top);ctx.scale(s,s);
    ctx.lineJoin='round';
    if(st.mode==='wave'){
      const x=st.waves.pos;
      ctx.save();ctx.setLineDash([4/s,4/s]);linePath(ctx,x,0,x,HEIGHT,'#bfefffbb',1.2/s);
      ctx.setLineDash([]);ctx.fillStyle='#bdefff';pathThrough(ctx,[[x-5/s,0],[x+5/s,0],[x,7/s]],true);ctx.fill();
      ctx.restore();
    }
    if(st.mode==='probe')probeOverlay(ctx,s,st.probe,st.path||[]);
    const active=st.object;
    if(st.tool==='select') {
      const hover=st.scene.objects.find(o=>o.id===st.hover);
      if(hover&&!hover.hidden&&(!st.mark||active!==hover))outline(ctx,hover,s,false);
      if(active && st.mark && !active.hidden && st.mode!=='probe')outline(ctx,active,s,true);
    } else if (st.tool==='poly') {
      const points=st.draft;
      if(points.length){
        const path=points.slice();
        if(st.pointer?.inside)path.push([st.pointer.x,st.pointer.y]);
        pathThrough(ctx,path);
        ctx.fillStyle='#73fbd91c';ctx.strokeStyle='#83f1d4';ctx.lineWidth=1.5/s;ctx.fill();ctx.stroke();
        points.forEach(([x,y],i)=>dot(ctx,x,y,(i?4:6)/s,'#153027','#aafae5',1.5/s));
      }
    } else if (st.ghost && st.pointer?.inside) {
      ctx.save();ctx.globalAlpha=.6;drawInstrument(ctx,st.ghost);ctx.restore();
      outline(ctx,st.ghost,s,false);
    }
    if(st.drag && st.drag.kind==='move' && st.snap && active) {
      ctx.save();ctx.setLineDash([5/s,5/s]);
      linePath(ctx,active.x,0,active.x,HEIGHT,'#8ee5d27e',1/s);
      linePath(ctx,0,active.y,WIDTH,active.y,'#8ee5d27e',1/s);ctx.restore();
    }
  }
}
