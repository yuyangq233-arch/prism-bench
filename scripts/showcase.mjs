// Offline film of the three new experiments. Every spot, field, profile and
// reconstruction is generated from the same parameters used by the editor.
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {bundle,root} from './bundle.mjs';
const modules=['geometry','jones','optics','scenes','render','art','grid','wave','illuminate','holo-art',
  'inverse','inverse-view','diffraction','wave-view'];
function labFilm(){
  const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  const mint='#9debd8',white='#e6eff7',muted='#96a4bb',dark='#0a1019',line='#293643';
  const font='"Microsoft YaHei UI","Microsoft YaHei",sans-serif';
  const text=(value,x,y,size=19,colour=muted,align='left',weight='normal',face=font)=>{
    ctx.font=weight+' '+size+'px '+face;ctx.textAlign=align;ctx.fillStyle=colour;ctx.fillText(value,x,y);
  };
  const mono=(value,x,y,size=20,colour=mint,align='left')=>text(value,x,y,size,colour,align,'normal','Consolas,monospace');
  const box=(x,y,w,h,r=16)=>roundRect(ctx,x,y,w,h,r,'#090e16',line,1.5);
  const title=(step,name,sub)=>{
    ctx.fillStyle=dark;ctx.fillRect(0,0,1440,900);
    const gradient=ctx.createRadialGradient(720,400,80,720,400,820);
    gradient.addColorStop(0,'#122431');gradient.addColorStop(1,'#070b11');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,1440,900);
    const x=67,y=55;
    pathThrough(ctx,[[x,y+29],[x+16,y],[x+32,y+29]],true);ctx.strokeStyle=mint;ctx.lineWidth=2.7;ctx.stroke();
    linePath(ctx,x-3,y+18,x+20,y+14,'white',1.6);
    ['#ffa685','#92f4d6','#87baff'].forEach((c,i)=>linePath(ctx,x+20,y+14,x+38,y+14+4*i,c,1.7));
    text('折 光 台',120,81,24,white,'left','600');
    mono('0'+step+'  /  03',1368,80,23,mint,'right');
    text(name,66,175,48,white,'left','600');
    text(sub,68,224,23,'#a3b3c5');
  };
  const surface=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
  const paste=(c,x,y,w,h)=>{ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,h,12);ctx.clip();ctx.drawImage(c,x,y,w,h);ctx.restore();};
  const target=square(512);markSpot(target,'heart');
  const shape=canvasMask(target,64);
  const fits=[3,5,8,12,16,20,24,28,32,36,40].map(budget=>{
    const fit=solveSpot(shape,{budget,nm:505});
    const assembly=surface(640,400);previewAssembly(assembly,fit.scene);
    const spot=square(512);plotSpot(spot,fit.image,505);
    return {assembly,spot,fit};
  });
  function inverseClip(t){
    title(1,'逆向设计','从想要的光斑出发，反推光源阵列和薄透镜布局。');
    const i=Math.min(fits.length-1,Math.floor(Math.max(0,t-.55)*2.65));
    const {assembly,spot,fit}=fits[i],lens=fit.scene.objects.at(-2);
    for(const [x,w,label] of [[68,348,'绘制目标'],[456,528,'求解光路'],[1024,348,'面阵预测']]){
      text(label,x,315,22,white);
      box(x,344,w,348);
    }
    paste(target,69,345,346,346);paste(assembly,457,353,526,329);paste(spot,1025,345,346,346);
    mono('Y × Z',68,748);text('目标光强',68,788);
    mono(fit.beams+'',456,748,28);text('高斯光束',456,788);
    mono('X = '+lens.x,610,748,24);text('透镜位置',610,788);
    mono('f = '+lens.focal,793,748,24);text('焦距',793,788);
    mono((fit.similarity*100).toFixed(1)+'%',1024,752,36);text('光强相似度',1024,788);
  }
  const ex=presets[9].create(),plate=ex.objects[1];
  const field=runPropagation(ex,550,{columns:1600,rows:1000,n:8192});
  const waveImage=surface(1600,1000);drawWavePixels(waveImage,field,'intensity',1.2);
  const work=surface(1600,1000);compose(work.getContext('2d'),ex,waveImage,null,{grid:false});
  function waveClip(t){
    title(2,'双缝干涉','光穿过两条狭缝。观察截面向右移动，条纹会逐渐分开。');
    box(68,273,870,544);paste(work,69,274,868,542);
    const phase=Math.min(1,Math.max(0,(t-.35)/3.96));
    const x=Math.round(510+980*(.5-.5*Math.cos(Math.PI*phase)));
    const px=69+868*x/1600;
    ctx.save();ctx.setLineDash([5,6]);linePath(ctx,px,275,px,815,'#d9f9db',1.7);ctx.restore();
    dot(ctx,px,284,4.7,mint);
    const cut=waveSection(field,x);
    text('探测截面',978,307,22,white);
    mono(x+' µm',1370,307,23,mint,'right');
    box(978,335,394,217);
    for(let i=0;i<4;i++)linePath(ctx,995,360+i*54,1355,360+i*54,line,1);
    ctx.beginPath();
    for(let i=0;i<300;i++)ctx.lineTo(995+i*360/299,522-156*cut.profile[(350+i)*4]/cut.peak);
    ctx.strokeStyle='#90fb9f';ctx.lineWidth=1.9;ctx.stroke();
    for(const [i,k,value] of [[0,'入射波长','550 nm'],[1,'双缝间距','34 µm'],[2,'近轴条纹间距',(.550*(x-plate.x)/plate.pitch).toFixed(2)+' µm']]){
      text(k,978,621+i*68,20);mono(value,1370,621+i*68,24,mint,'right');
    }
  }
  const depths=[-1,-.425,.333,1];
  const targets=['flower','butterfly','text','orbit'].map(name=>{
    const c=square(512);stamp(c,name,'光');
    const resized=square(512),g=resized.getContext('2d');
    g.fillStyle='black';g.fillRect(0,0,512,512);g.imageSmoothingQuality='high';g.drawImage(c,16,16,480,480);
    return canvasMask(resized,256);
  });
  const solver=new Hologram(256,targets,256,undefined,depths);
  for(let i=0;i<40;i++)solver.step();
  const mask=square(256),image=square(768);paintPhase(mask,solver.mask,256);
  function depthClip(t){
    const z=focalSweep(depths,t/7)*focalStep(256);
    title(3,'光的四重奏','一张相位片，在四个深度分别显影。');
    box(68,277,388,388);paste(mask,79,288,366,366);
    text('共用相位片',69,715,21,white);mono('256 × 256',455,715,21,mint,'right');
    text('瞳面离焦量',69,776,21);mono((z>=0?'+':'')+z.toFixed(2)+' λ',455,776,27,mint,'right');
    const x=994,y=458;
    illuminate(image,solver.field(z),256,'ice',1.25);
    ctx.save();ctx.globalCompositeOperation='screen';ctx.drawImage(image,x-292,y-292,584,584);ctx.restore();
    for(let i=0;i<120;i++){
      const a=i*Math.PI/60;
      const R=i%10===0?330:322;
      linePath(ctx,x+316*Math.cos(a),y+316*Math.sin(a),x+R*Math.cos(a),y+R*Math.sin(a),'#6595ac',1.25);
    }
    dot(ctx,x,y,308,null,'#6eacba5c',1.5);
    linePath(ctx,701,828,1287,828,'#475362',2);
    for(let i=0;i<4;i++){
      const xx=x+depths[i]*293;
      mono(planeName(i),xx,808,19,Math.abs(z-10*depths[i])<.3?mint:muted,'center');
      dot(ctx,xx,828,4,muted);
    }
    dot(ctx,x+z*29.3,828,8,mint);
  }
  window.renderFilm=i=>{
    const t=i/24;
    if(t<6)inverseClip(t);else if(t<11)waveClip(t-6);else depthClip(t-11);
    const a=Math.min(Math.abs(t-6),Math.abs(t-11),18-t);
    if(a<.18){ctx.fillStyle='rgba(4,8,14,'+(1-a/.18)+')';ctx.fillRect(0,0,1440,900);}
    return canvas.toDataURL('image/jpeg',.955).split(',')[1];
  };
}
mkdirSync(resolve(root,'.qa'),{recursive:true});
writeFileSync(resolve(root,'.qa/showcase.html'),'<!doctype html><meta charset="utf-8"><canvas width="1440" height="900"></canvas><script>"use strict";\n'+bundle(modules)+'\n('+labFilm.toString()+')();</script>');
