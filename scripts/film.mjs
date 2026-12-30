// Optional offline demo renderer. Uses the same tracer, shaders and Fourier
// solver as the studio. All frames are produced at a fixed simulation time.
import {mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {bundle,root} from './bundle.mjs';
const code=bundle(['geometry','jones','optics','tracer','scenes','render','art','grid','wave','illuminate','holo-art']);
function film(){
  const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  canvas.width=1600;canvas.height=1000;
  const renderer=createRenderer();
  if(!renderer.hardware)throw new Error('实机演示渲染需要 WebGL 2 浮点混合');
  renderer.resize(1600,1000);
  const scenes=[0,2,3].map(i=>presets[i].create());
  const colors={light:'#e1eafa',mint:'#8debd5',dim:'#a4b4c8'};
  const mask=square(256),screen=square(768);
  const targets=['butterfly','text'].map(key=>{
    const c=square(512);stamp(c,key,'光');return canvasMask(c,256);
  });
  const solver=new Hologram(256,targets);
  for(let i=0;i<24;i++)solver.step();
  paintPhase(mask,solver.mask,256);
  function packet(scene,count) {
    const geo=compileScene(scene);
    const buffer=new Float32Array(180000*STRIDE);
    const r=traceBatch(geo,0,count,buffer);
    if(r.overflow)throw new Error('光路超出缓冲区');
    return {data:buffer.subarray(0,r.offset),count,stats:r.sensors};
  }
  const prism=packet(scenes[0],17600),cavity=packet(scenes[2],1250);
  const smooth=x=>{const q=Math.max(0,Math.min(1,x));return q*q*(3-2*q);};
  function type(text,x,y,font,color=colors.light,align='left'){
    ctx.fillStyle=color;ctx.font=font;ctx.textAlign=align;ctx.fillText(text,x,y);
  }
  function badge(k,title,subtitle){
    ctx.save();
    const shadow=ctx.createLinearGradient(0,760,0,1000);
    shadow.addColorStop(0,'#05091300');shadow.addColorStop(1,'#050913a8');
    ctx.fillStyle=shadow;ctx.fillRect(0,760,1600,240);
    ctx.strokeStyle='#abf0df';ctx.lineWidth=2.8;ctx.lineJoin='round';
    const x=60,y=48;
    pathThrough(ctx,[[x,y+30],[x+17,y],[x+34,y+30]],true);ctx.stroke();
    linePath(ctx,x-4,y+20,x+20,y+14,'white',1.6);
    for(const [i,c] of ['#ffae86','#91efcc','#8bc7ff'].entries())linePath(ctx,x+20,y+14,x+40,y+14+i*4,c,1.6);
    type('折 光 台',111,74,'600 25px "Microsoft YaHei",sans-serif','#f4fbff');
    for(let i=0;i<4;i++)
      roundRect(ctx,1456+23*i,62,17,3,1.5,i===k?colors.mint:'#7084987d');
    type(title,58,894,'600 39px "Microsoft YaHei",sans-serif');
    type(subtitle,60,940,'22px "Microsoft YaHei",sans-serif',colors.dim);
    ctx.restore();
  }
  function expose(scene,p,phase,trail,base){
    renderer.clear();
    if(base)renderer.draw(p.data);
    if(phase>=0)renderer.draw(p.data,phase,trail);
    renderer.show(p.count,scene.exposure*(base||1),scene.bloom);
    compose(ctx,scene,renderer.canvas,p.stats,{grid:true});
  }
  function hologram(t){
    const x=1060,y=491;
    drawBase(ctx,false,true);
    const a=ctx.createRadialGradient(x,y,60,x,y,670);
    a.addColorStop(0,'#0e2835');a.addColorStop(1,'#030407');
    ctx.fillStyle=a;ctx.fillRect(0,0,1600,1000);
    let pos=t<.5?-1+2*smooth((t-.12)/.265):1-2*smooth((t-.6)/.26);
    const z=focalStep(256)*pos;
    illuminate(screen,solver.field(z),256,'ice',1.15);
    const img=screen.getContext('2d');
    for(const grad of [img.createLinearGradient(0,0,768,0),img.createLinearGradient(0,0,0,768)]){
      grad.addColorStop(0,'#000');grad.addColorStop(.073,'transparent');grad.addColorStop(.927,'transparent');grad.addColorStop(1,'#000');
      img.fillStyle=grad;img.fillRect(0,0,768,768);
    }
    const vignette=img.createRadialGradient(384,384,418,384,384,449);
    vignette.addColorStop(0,'transparent');vignette.addColorStop(1,'#000');
    img.fillStyle=vignette;img.fillRect(0,0,768,768);
    ctx.save();
    ctx.globalCompositeOperation='screen';
    ctx.drawImage(screen,x-365,y-365,730,730);
    ctx.restore();
    ctx.save();ctx.translate(x,y);
    for(let i=0;i<180;i++){
      ctx.rotate(Math.PI/90);ctx.fillStyle=i%15===0?'#89d2f3':'#79b3d058';
      ctx.fillRect(-.8,438,1.6,i%15===0?16:i%5===0?9:5);
    }
    dot(ctx,0,0,429,null,'#77bad73d',1.3);dot(ctx,0,0,461,null,'#77bad74d',1.3);
    ctx.rotate(-Math.PI/2+pos*Math.PI/2);
    dot(ctx,461,0,6,'#a5f1ff');
    ctx.restore();
    roundRect(ctx,114,214,322,322,12,'#101722','#293540',1.8);
    ctx.imageSmoothingEnabled=false;ctx.drawImage(mask,127,227,296,296);ctx.imageSmoothingEnabled=true;
    type('同一张相位片',275,581,'25px "Microsoft YaHei"',colors.light,'center');
    type('256 × 256',275,614,'19px Consolas',colors.dim,'center');
    linePath(ctx,118,709,432,709,'#344553',3);
    linePath(ctx,118,709,275+pos*157,709,'#83edd8',3);
    dot(ctx,275+pos*157,709,8,'#9df6e4');
    type('A',95,716,'23px Consolas',colors.mint,'center');
    type('B',456,716,'23px Consolas',colors.mint,'center');
    type((z>=0?'+':'')+z.toFixed(2)+' λ',275,672,'24px Consolas',colors.light,'center');
    badge(3,'双焦面全息','改变焦面，从同一张相位片重建两幅图。');
  }
  window.renderFilm=(frame,kind='image/jpeg')=>{
    const t=frame/30;
    let localTime,duration;
    if(t<4){
      localTime=t;duration=4;
      const phase=localTime/3.55*2180;
      const base=.3+.7*smooth((localTime-2.2)/1.1);
      expose(scenes[0],prism,phase,149,base);
      badge(0,'三棱镜色散','不同波长的光在玻璃中偏折了不同的角度。');
    }else if(t<7.5){
      localTime=t-4;duration=3.5;
      const scene=scenes[1],v=smooth(localTime/duration);
      scene.objects[1].lines=Math.round(195+398*v);
      const beams=packet(scene,12288);
      expose(scene,beams,-1,100,1);
      badge(1,'光栅光谱仪','调节光栅线密度    '+scene.objects[1].lines+' 线 / mm');
    }else if(t<12){
      localTime=t-7.5;duration=4.5;
      const distance=localTime/3.9*22600;
      expose(scenes[2],cavity,distance,710,.21+.79*smooth((localTime-2.8)/1.2));
      badge(2,'无尽回廊','两束单色光，在十四面镜子之间反射。');
    }else {
      localTime=t-12;duration=6;hologram(localTime/duration);
    }
    const fade=Math.min(t===0||t<.26?1:smooth(localTime/.22),smooth((duration-localTime)/.26));
    if(fade<1){ctx.fillStyle='rgba(2,4,9,'+(1-fade)+')';ctx.fillRect(0,0,1600,1000);}
    return canvas.toDataURL(kind,.975).split(',')[1];
  };
}
mkdirSync(resolve(root,'.qa'),{recursive:true});
writeFileSync(resolve(root,'.qa/reel.html'),'<!doctype html><meta charset="utf-8"><canvas></canvas><script>"use strict";\n'+code+'\n('+film.toString()+')();</script>');
