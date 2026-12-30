import { FourierGrid, focalStep } from './grid.mjs';
import { illuminate, paintPhase, tints } from './illuminate.mjs';

export function presentCard(data){
  const el=id=>document.getElementById(id);
  const grid=new FourierGrid(data.n),mask=Uint8Array.from(atob(data.codes),ch=>ch.charCodeAt(0));
  const hue=tints[data.tint]||tints.ice;
  const color='rgb('+hue.map(v=>Math.min(255,Math.round(110+123*v))).join(',')+')';
  const d=el('dial'),picture=el('picture'),canvas=el('dust');
  const knob=el('focus'),stage=el('interact'),run=el('run');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let position=data.focus,frame=0,pending=0,moving=false,reveal=false,drag=null;
  const limit=v=>Math.max(-1,Math.min(1,v));
  document.documentElement.style.setProperty('--color',color);
  const scale=Math.min(.85,.397/Math.max(.01,data.radius));
  picture.style.width=picture.style.height=100*scale+'%';
  const crop=scale*Math.SQRT1_2;
  const circular='radial-gradient(circle,#000 '+(40.8/crop)+'%,transparent '+(43/crop)+'%)';
  const softness=Math.max(0,Math.min(7,100*(data.pad??0)));
  const feather=angle=>'linear-gradient('+angle+',transparent,#000 '+softness+'%,#000 '+(100-softness)+'%,transparent)';
  picture.style.maskImage=softness?[circular,feather('to right'),feather('to bottom')].join(','):circular;
  picture.style.maskComposite='intersect';
  document.title=data.title+' · 光笺';
  el('title').textContent=data.title;
  el('maskInfo').textContent=data.n+' × '+data.n+'  ·  灰度 0 – 255 对应一圈相位';
  if(!data.dual){
    el('left').textContent='−';el('right').textContent='+';
    el('caption').textContent='左右滑动观察离焦，点画面回到中心';
  }else el('caption').textContent='点画面切换焦面，也可以左右滑动调焦';
  paintPhase(el('noise'),mask,data.n);
  function resize(){
    let seed=381;
    const rand=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
    const ratio=Math.min(2,devicePixelRatio||1),w=innerWidth,h=innerHeight;
    canvas.width=w*ratio;canvas.height=h*ratio;
    const g=canvas.getContext('2d');g.scale(ratio,ratio);
    for(let i=0;i<w*h/790;i++){
      const x=rand()*w,y=rand()*h;
      g.fillStyle=rand()<.55?color:'#fbf9de';g.globalAlpha=rand()**3*.58+.07;
      const r=.44+rand()**5*1.36;g.fillRect(x,y,r,r);
    }
    const m=Math.max(200,Math.round(d.clientWidth*ratio));d.width=d.height=m;
    drawDial();
  }
  function drawDial(){
    const ctx=d.getContext('2d'),r=d.width/2;
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,d.width,d.height);
    ctx.translate(r,r);ctx.scale(r/320,r/320);
    ctx.strokeStyle=ctx.fillStyle=color;
    ctx.globalAlpha=.19;ctx.lineWidth=.8;
    for(const radius of [273,297]){
      ctx.beginPath();ctx.arc(0,0,radius,0,PI2);ctx.stroke();
    }
    for(let i=0;i<180;i++){
      ctx.save();ctx.rotate(i*PI2/180);
      const major=i%15===0;
      ctx.globalAlpha=major?.72:i%5===0?.36:.16;
      ctx.fillRect(-.55,major?277:282,1.1,major?15:i%5===0?9:5);
      ctx.restore();
    }
    const angle=-Math.PI/2+position*Math.PI*.5;
    ctx.globalAlpha=.65;ctx.beginPath();ctx.arc(0,0,297,-Math.PI,angle);ctx.stroke();
    ctx.save();ctx.rotate(angle);
    ctx.globalAlpha=1;ctx.shadowColor=color;ctx.shadowBlur=10;
    ctx.beginPath();ctx.moveTo(289,0);ctx.lineTo(297,-5);ctx.lineTo(305,0);ctx.lineTo(297,5);ctx.closePath();ctx.fill();
    ctx.restore();ctx.globalAlpha=.82;
    for(const a of [0,Math.PI*.5,Math.PI,Math.PI*1.5]){
      ctx.save();ctx.rotate(a);ctx.fillRect(305,-.6,11,1.2);ctx.restore();
    }
  }
  function paint(){
    pending=0;
    const z=focalStep(data.n)*position;
    knob.value=Math.round(position*1000);
    knob.style.setProperty('--pos',50+50*position+'%');
    el('distance').value=(z>=0?'+':'')+z.toFixed(2)+' λ';
    drawDial();
    if(!reveal)illuminate(picture,grid.reconstruct(mask,z),data.n,data.tint,data.exposure,data.raw);
  }
  function set(v){position=limit(v);if(!pending)pending=requestAnimationFrame(paint);}
  const playShape=run.innerHTML;
  function stop(){
    cancelAnimationFrame(frame);moving=false;
    run.innerHTML=playShape;run.setAttribute('aria-label','播放扫焦');
  }
  function transition(v){
    stop();
    if(reduce||Math.abs(position-v)<.001){set(v);return;}
    const from=position,start=performance.now();
    const step=t=>{
      const progress=Math.max(0,Math.min(1,(t-start)/980));
      set(from+(v-from)*(.5-.5*Math.cos(Math.PI*progress)));
      if(progress<1)frame=requestAnimationFrame(step);
    };
    frame=requestAnimationFrame(step);
  }
  function play(){
    if(moving){stop();return;}
    stop();moving=true;run.setAttribute('aria-label','暂停');
    run.innerHTML='<svg width="15" height="15" viewBox="0 0 20 20" fill="currentColor"><path d="M4 3h4v14H4zm8 0h4v14h-4z"/></svg>';
    const start=performance.now(),a=Math.acos(data.dual?-position/1.26:Math.cbrt(-position));
    let previous=0;
    const step=t=>{
      if(!moving)return;
      frame=requestAnimationFrame(step);
      if(t-previous<38)return;
      previous=t;
      const f=-Math.cos((t-start)*Math.PI/3400+a);
      set(data.dual?limit(f*1.26):f**3);
    };
    frame=requestAnimationFrame(step);
  }
  function flip(){
    stop();reveal=!reveal;
    el('toggle').textContent=reveal?'返回光画':'查看相位片';
    el('toggle').setAttribute('aria-pressed',String(reveal));
    el('noise').hidden=el('info').hidden=!reveal;
    el('picture').hidden=el('controls').hidden=reveal;
    stage.style.cursor=reveal?'pointer':'ew-resize';
    paint();
  }
  knob.oninput=()=>{stop();set(+knob.value/1000);};
  el('left').onclick=()=>transition(-1);el('right').onclick=()=>transition(1);
  run.onclick=play;el('toggle').onclick=flip;
  el('download').onclick=()=>el('noise').toBlob(blob=>{
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);
    a.download='光笺-相位片.png';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  });
  stage.onpointerdown=e=>{
    if(drag||e.button!==0)return;
    stop();stage.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,initial:position,moved:false};
  };
  stage.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id||reveal)return;
    const dist=e.clientX-drag.x;
    if(Math.abs(dist)>4)drag.moved=true;
    if(drag.moved)set(drag.initial+dist*2.6/stage.clientWidth);
  };
  stage.onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(reveal)flip();
    else if(!drag.moved)transition(data.dual?(position<=0?1:-1):0);
    drag=null;
  };
  stage.onpointercancel=()=>{drag=null;};
  stage.addEventListener('click',e=>{if(e.detail===0){if(reveal)flip();else transition(data.dual?(position<=0?1:-1):0);}});
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape' && reveal)flip();
    if(reveal)return;
    if(e.key===' '&&!e.target.matches('button')){e.preventDefault();play();}
    if(e.key.toLowerCase()==='a')transition(-1);
    if(e.key.toLowerCase()==='b')transition(1);
    if(e.key==='0')transition(0);
  });
  if(!document.fullscreenEnabled)el('fullscreen').hidden=true;
  el('fullscreen').onclick=async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{}
  };
  window.addEventListener('resize',resize);
  resize();paint();
}
