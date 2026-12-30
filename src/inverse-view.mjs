import { validate } from './scenes.mjs';
import { predictSpot } from './inverse.mjs';
import { traceBatch, compileScene, STRIDE, rgbAt } from './optics.mjs';
import { LabTask } from './lab-task.mjs';
import { icon } from './icons.mjs';
import { $, $$ } from './shell.mjs';
import { setRangeFill } from './inspector.mjs';
import { compose } from './art.mjs';
import { createRenderer } from './render.mjs';
import { canvasMask } from './holo-art.mjs';
import { square } from './illuminate.mjs';
import { readArtwork } from './source-image.mjs';
import { download, encodeCanvas } from './output.mjs';
import { toast } from './editor.mjs';

function plotSpot(canvas,values,nm,compare=null){
  const tile=square(64),c=tile.getContext('2d'),im=c.createImageData(64,64);
  const peak=Math.max(...values)||1,rgb=rgbAt(nm),max=Math.max(...rgb);
  const tint=rgb.map(v=>.075+.925*Math.sqrt(v/max));
  const white=Math.max(...(compare||[1]))||1;
  for(let i=0;i<4096;i++){
    const y=values[i]/peak;
    let col,v;
    if(compare){
      const delta=y-compare[i]/white;
      v=Math.min(1,Math.abs(delta)**.68*1.65);
      col=delta<0?[1,.46,.28]:[.17,.88,1];
    }else{
      v=Math.pow(y,.65);col=tint;
    }
    for(let k=0;k<3;k++)im.data[4*i+k]=v*255*col[k];
    im.data[4*i+3]=255;
  }
  c.putImageData(im,0,0);
  const g=canvas.getContext('2d'),w=canvas.width;
  g.fillStyle='#050a11';g.fillRect(0,0,w,w);g.save();
  g.globalCompositeOperation='screen';g.imageSmoothingQuality='high';
  g.drawImage(tile,0,0,w,w);
  if(!compare){
    g.globalAlpha=.35;g.filter='blur('+w*.026+'px)';g.drawImage(tile,0,0,w,w);
  }
  g.restore();
}
function spotPercent(value){return (100*Math.min(1,value)).toFixed(1)+'%';}
export function showSpotReading(scene){
  const canvas=$('#spotRead');canvas.width=canvas.height=360;
  try{
    const result=predictSpot(scene);
    canvas.hidden=false;
    plotSpot(canvas,result.image,scene.objects.find(o=>o.type==='light'&&!o.hidden).nm);
    $('#spotScore').textContent=result.similarity===null?'':spotPercent(result.similarity)+' 相似';
    $('#spotLabel').textContent='面阵接收 '+spotPercent(result.capture)+' · 横轴 Z，纵轴 Y。下方光谱按二维侧视光路统计。';
  }catch(e){
    canvas.hidden=true;$('#spotLabel').textContent=e.message;$('#spotScore').textContent='';
  }
}
function previewAssembly(canvas,scene){
  const samples=Math.ceil(5600/scene.objects.length),data=new Float32Array(30000*STRIDE);
  const res=traceBatch(compileScene(scene),0,samples,data);
  const render=createRenderer(true);
  canvas.width=640;canvas.height=400;
  render.resize(640,400);render.draw(data.subarray(0,res.offset));render.show(samples,scene.exposure,scene.bloom);
  compose(canvas.getContext('2d'),scene,render.canvas,res.sensors,{grid:true});
  render.dispose();
}

function markSpot(canvas,which){
  const g=canvas.getContext('2d');
  g.fillStyle='black';g.fillRect(0,0,512,512);
  g.fillStyle=g.strokeStyle='#fff';g.lineWidth=32;
  if(which==='ring'){
    g.beginPath();g.arc(256,256,151,0,Math.PI*2);g.stroke();
  }else if(which==='heart'){
    g.beginPath();g.moveTo(256,410);g.bezierCurveTo(159,321,65,251,73,164);
    g.bezierCurveTo(86,48,221,81,256,160);g.bezierCurveTo(296,81,427,48,439,164);
    g.bezierCurveTo(447,251,353,321,256,410);g.closePath();g.lineJoin='round';g.stroke();
  }else if(which==='array'){
    for(const [x,y,s] of [[256,104,29],[394,205,30],[342,366,30],[170,366,30],[118,205,30],[256,249,43]]){
      const gradient=g.createRadialGradient(x,y,0,x,y,2.4*s);
      for(let k=0;k<=16;k++)gradient.addColorStop(k/16,'rgba(255,255,255,'+Math.exp(-.5*(2.4*k/16)**2)+')');
      g.fillStyle=gradient;g.beginPath();g.arc(x,y,s*2.4,0,Math.PI*2);g.fill();
    }
  }
}
function inverseHTML(){
  return `<div class="inverse-work">
    <section>
      <h3>目标光斑 <small>在画板上绘制</small></h3>
      <div class="spot-box"><canvas width="512" height="512" id="spotTarget" aria-label="绘制二维目标光斑"></canvas></div>
      <div class="spot-tools">
        <button class="icon-btn active" id="spotPen" aria-label="画笔">${icon('pen',16)}</button>
        <button class="icon-btn" id="spotErase" aria-label="橡皮">${icon('eraser',16)}</button>
        <input id="spotBrush" type="range" min="12" max="118" value="44" aria-label="笔刷直径">
        <button class="icon-btn" id="spotClear" aria-label="清空">${icon('delete',16)}</button>
        <button class="icon-btn" id="spotImport" aria-label="导入目标图片">${icon('image',17)}</button>
        <input id="spotFile" type="file" accept="image/png,image/jpeg,image/webp" hidden>
      </div>
      <div class="choice">${[['array','星阵'],['ring','圆环'],['heart','心形']].map(([key,label])=>`<button data-spot="${key}">${label}</button>`).join('')}</div>
    </section>
    <section>
      <h3>面阵预测 <small>64 × 64</small></h3>
      <div class="spot-box"><canvas width="512" height="512" id="spotPrediction" aria-label="计算所得光斑"></canvas>
        <span id="spotPrompt">绘制完成后，点击「求解布局」</span></div>
      <div class="spot-compare"><button id="spotDiff">查看残差</button><button id="spotSave">${icon('export',14)}保存图像</button></div>
      <div class="spot-stats"><div>光强相似度<b id="spotFit">—</b></div><div>面阵接收占比<b id="spotFlux">—</b></div></div>
    </section>
    <section class="spot-constraints">
      <h3>光路布局 <small id="beamTotal">待求解</small></h3>
      <div class="layout-box"><canvas id="layoutCanvas" aria-label="求得的光路侧视图" width="640" height="400"></canvas></div>
      <div id="spotParams">自动选择透镜位置、焦距与光源阵列。</div>
      <div class="line-row">光源上限<select id="beamLimit" aria-label="光源上限">
        ${[4,8,16,28,40].map(n=>`<option value="${n}" ${n===28?'selected':''}>${n} 束</option>`).join('')}</select></div>
      <div class="line-row">成像边长<select id="screenWidth" aria-label="成像边长">
        <option value="200">200</option><option value="320" selected>320</option><option value="440">440</option></select></div>
      <div class="line-row">光源波长<b id="spotNm"></b></div>
      <input class="spectral" type="range" min="390" max="720" value="505" id="beamColour" aria-label="设计波长">
    </section>
  </div>
  <div class="spot-foot">
    <p class="note" id="spotInfo" aria-live="polite"></p>
    <div><button id="spotSolve" class="txt-btn secondary">${icon('inverse')}求解布局</button>
    <button id="spotApply" class="txt-btn primary" disabled>应用到光路 ${icon('right',16)}</button></div>
  </div>`;
}
export class InverseView {
  constructor(st){this.st=st;this.task=new LabTask();this.generation=0;}
  open(){
    const d=this.st.dialogs;
    d.modal('逆向设计','inverse',inverseHTML(),'inverse-dialog');
    const session=++this.generation;
    const target=$('#spotTarget'),g=target.getContext('2d',{willReadFrequently:true});
    const note=$('#spotInfo'),solve=$('#spotSolve'),apply=$('#spotApply');
    const canvas=$('#spotPrediction'),diff=$('#spotDiff'),save=$('#spotSave'),brush=$('#spotBrush');
    const lamp=$('#beamColour'),budget=$('#beamLimit'),span=$('#screenWidth');
    let solution=null,eraser=false,residual=false,stroke=null,loading=false;
    const idle='画出正面光斑。程序会拟合高斯光束，再从 40 组透镜和光源位置中选取布局。';
    const drawResult=()=>{
      if(!solution)return;
      plotSpot(canvas,solution.image,+lamp.value,residual?solution.scene.objects.at(-1).target:null);
      diff.textContent=residual?'返回光斑':'查看残差';
      note.textContent=residual?'青色表示预测偏亮，橙色表示偏暗。两幅图分别按各自峰值归一化。':
        '相似度由光路参数独立复算。应用后可继续编辑，用 Ctrl + Z 恢复原光路。';
    };
    const reset=()=>{
      this.task.cancel();solution=null;residual=false;
      solve.disabled=loading;apply.disabled=diff.disabled=save.disabled=true;
      diff.textContent='查看残差';solve.lastChild.textContent='求解布局';
      $('#spotFit').textContent=$('#spotFlux').textContent='—';
      $('#spotParams').textContent='自动选择透镜位置、焦距与光源阵列。';
      $('#beamTotal').textContent='待求解';note.textContent=idle;
      $('#spotNm').textContent=lamp.value+' nm';
      $('#spotPrompt').hidden=false;$('#spotPrompt').textContent='绘制完成后，点击「求解布局」';
      canvas.width=512;$('#layoutCanvas').width=640;
    };
    const show=result=>{
      solution=result;
      $('#spotPrompt').hidden=true;
      solve.disabled=apply.disabled=diff.disabled=save.disabled=false;
      solve.lastChild.textContent='重新求解';
      $('#spotFit').textContent=spotPercent(result.similarity);$('#spotFlux').textContent=spotPercent(result.capture);
      const lens=result.scene.objects.find(o=>o.type==='thin'&&!o.hidden);
      $('#beamTotal').textContent=result.beams+' 束光';
      $('#spotParams').textContent='透镜 X '+lens.x+'  ·  焦距 '+Math.round(lens.focal)+'  ·  口径 '+Math.round(lens.size);
      drawResult();previewAssembly($('#layoutCanvas'),result.scene);
    };
    const run=()=>{
      reset();if(loading)return;
      const input=canvasMask(target,64);
      if(!input.some(Boolean)){$('#spotPrompt').textContent='先在画板上画几笔';note.textContent='光斑需要至少一个亮点。';return;}
      solve.disabled=true;$('#spotPrompt').textContent='正在拟合高斯光束…';
      note.textContent='正在搜索薄透镜位置、焦距、光束指向和功率。';
      this.task.begin({kind:'inverse',target:input,options:{nm:+lamp.value,budget:+budget.value,screen:+span.value}},show,err=>{
        reset();$('#spotPrompt').textContent='求解未完成';note.textContent=err;
      });
    };
    d.cleanup=()=>{
      this.task.cancel();this.generation++;
      const copy=square(512);copy.getContext('2d').drawImage(target,0,0);
      this.last={drawing:copy,nm:lamp.value,budget:budget.value,screen:span.value};
    };
    solve.onclick=run;
    apply.onclick=()=>{
      if(!solution)return;
      const scene=validate(solution.scene);
      d.close();this.st.switchScene(scene,scene.objects.length-1);
      toast('已应用逆向光路，选择探测屏可查看面阵复算');
    };
    diff.onclick=()=>{residual=!residual;drawResult();};
    save.onclick=async()=>{
      const name=residual?'光斑残差':'面阵光斑';
      try{download(await encodeCanvas(canvas,'image/png'),name,'.png');}
      catch(e){note.textContent=e.message;}
    };
    const tool=erase=>{
      eraser=erase;this.st.activate($('#spotPen'),!erase);this.st.activate($('#spotErase'),erase);
    };
    $('#spotPen').onclick=()=>tool(false);$('#spotErase').onclick=()=>tool(true);
    $('#spotClear').onclick=()=>{markSpot(target,'blank');tool(false);reset();};
    const at=e=>{
      const box=target.getBoundingClientRect();
      return [(e.clientX-box.left)*512/box.width,(e.clientY-box.top)*512/box.height];
    };
    const dab=(p,q)=>{
      g.strokeStyle=g.fillStyle=eraser?'#000':'#fff';g.lineCap=g.lineJoin='round';g.lineWidth=+brush.value;
      g.beginPath();g.moveTo(...p);g.lineTo(...q);g.stroke();
      g.beginPath();g.arc(...q,g.lineWidth/2,0,Math.PI*2);g.fill();
    };
    target.onpointerdown=e=>{
      if(e.button!==0||stroke||loading)return;
      reset();target.setPointerCapture(e.pointerId);const p=at(e);
      stroke={id:e.pointerId,p};dab(p,p);
    };
    target.onpointermove=e=>{
      if(!stroke||stroke.id!==e.pointerId)return;
      const p=at(e);dab(stroke.p,p);stroke.p=p;
    };
    target.onpointercancel=target.onlostpointercapture=target.onpointerup=e=>{if(stroke?.id===e.pointerId)stroke=null;};
    for(const b of $$('[data-spot]'))b.onclick=()=>{if(!loading){markSpot(target,b.dataset.spot);run();}};
    $('#spotImport').onclick=()=>$('#spotFile').click();
    $('#spotFile').onchange=async e=>{
      const file=e.target.files?.[0];e.target.value='';if(!file||loading)return;
      loading=true;reset();note.textContent='正在读取图片…';
      try{
        const input=await readArtwork(file);
        if(session!==this.generation)return;
        g.drawImage(input,0,0);loading=false;run();
      }catch(error){if(session===this.generation){loading=false;reset();note.textContent=error.message;}}
    };
    lamp.oninput=reset;budget.onchange=span.onchange=reset;
    brush.oninput=()=>setRangeFill(brush);setRangeFill(brush);
    const existing=this.st.scene.objects.find(o=>o.type==='sensor'&&o.target);
    if(existing){
      const tile=square(64),c=tile.getContext('2d'),im=c.createImageData(64,64);
      existing.target.forEach((v,i)=>{im.data.fill(v,4*i,4*i+3);im.data[4*i+3]=255;});
      c.putImageData(im,0,0);g.imageSmoothingEnabled=false;g.drawImage(tile,0,0,512,512);
      const beams=this.st.scene.objects.filter(o=>o.type==='light'&&!o.hidden);
      lamp.value=beams[0]?.nm||505;
      span.value=[200,320,440].includes(existing.size)?existing.size:320;
      budget.value=[4,8,16,28,40].find(x=>x>=beams.length)||40;
      reset();
      try{show({scene:this.st.scene,beams:beams.length,...predictSpot(this.st.scene)});apply.disabled=true;
        note.textContent='当前光路的正向测量。重新求解可生成另一套布局。';
      }catch{reset();}
    }else if(this.last){
      g.drawImage(this.last.drawing,0,0);
      lamp.value=this.last.nm;budget.value=this.last.budget;span.value=this.last.screen;reset();
    }else{markSpot(target,'array');run();}
  }
}
