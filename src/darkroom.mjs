import { clamp } from './geometry.mjs';
import { $, $$ } from './shell.mjs';
import { icon } from './icons.mjs';
import { setRangeFill } from './inspector.mjs';
import { stamp, canvasMask, historyChart } from './holo-art.mjs';
import { square, paintPhase, illuminate, tints } from './illuminate.mjs';
import { FourierGrid, focalStep } from './grid.mjs';
import { createWaveProcessor } from './wave.mjs';
import { download, encodeCanvas, webpFrame, animatedWebP } from './output.mjs';
import { toast } from './editor.mjs';
import { postcardData, postcardHTML, apertureRadius, emptyBorder } from './card.mjs';

const waveKey='prism-bench:darkroom:1';
const optionList=(values,active)=>values.map(([v,label])=>`<option value="${v}" ${v===active?'selected':''}>${label}</option>`).join('');
function waveButton(cmd,title,glyph,cls='icon-btn'){
  return `<button class="${cls}" data-wave="${cmd}" aria-label="${title}" data-tip="${title}">${icon(glyph,16)}${cls.includes('txt-btn')?'<span>'+title+'</span>':''}</button>`;
}
function roomMarkup(){
  return `<aside class="target-panel holo-panel">
    <div class="section input-pane">
      <h3>目标图案 ${waveButton('help','全息实验说明','help')}</h3>
      <div class="choice" id="targetSelect"><button data-wave="a">焦面 A</button><button data-wave="b">焦面 B</button></div>
      <div class="ink-frame"><canvas id="ink" width="512" height="512" aria-label="绘制目标图案"></canvas></div>
      <div class="drawing-tools">
        ${waveButton('pen','画笔','pen')}${waveButton('eraser','橡皮','eraser')}
        <input type="range" aria-label="笔刷大小" min="4" max="68" value="18" id="brush">
        ${waveButton('clear','清空画布','delete')}
      </div>
      <div class="stamp-row">
        ${[['butterfly','蝶翼'],['flower','花轮'],['orbit','轨道']].map(([id,label])=>`<button data-stamp="${id}" aria-label="${label}" data-tip="${label}"><canvas width="95" height="95"></canvas></button>`).join('')}
      </div>
      <form id="stampForm"><input type="text" value="光" maxlength="8" id="stampText" placeholder="写入文字" aria-label="全息文字"><button class="secondary txt-btn" type="submit">写入</button></form>
      <p class="note">可以在黑板上手绘，也可以写字。两个焦面共用一张相位片。</p>
    </div>
    <div class="section imported-pane" hidden>
      <h3>已载入相位片</h3>
      <p id="maskFilename" class="note"></p>
      <p class="note">已从 A、中心、B 三个平面中选出光能最集中的一面。点下面的 A、B 或准星切换平面。</p>
      ${waveButton('edit','回到画板','back','wide txt-btn secondary')}
    </div>
  </aside>
  <div class="focal-lab">
    <div class="holo-top">
      <div class="status"><i></i><span id="waveStatus"></span></div>
      <div class="holo-commands">
        ${waveButton('swapPane','画板','pen','narrow-wave txt-btn')}
        ${waveButton('settings','相位片','sliders','narrow-wave txt-btn')}
        ${waveButton('clean','沉浸模式','focus')}
      </div>
    </div>
    <div class="holo-window">
      <div id="displayBox">
        <canvas width="768" height="768" id="imagePlane" aria-label="从相位片重建的光强"></canvas>
        <i></i><i></i><i></i><i></i>
      </div>
      <div id="noWave" hidden></div>
    </div>
    <div class="focal-console">
      <div class="holo-readout"><span id="focusName">焦面 A</span><span>离焦 <b id="focusNumber"></b> λ</span></div>
      <div class="focus-strip">
        ${waveButton('scan','自动扫焦','play','icon-btn primary')}
        <button data-wave="left" class="focal-jump">A</button>
        <input id="defocus" aria-label="离焦" type="range" min="-1000" max="1000" value="-1000">
        <button data-wave="right" class="focal-jump">B</button>
        ${waveButton('centre','对焦到中心','cross')}
      </div>
    </div>
  </div>
  <aside class="phase-panel holo-panel">
    <div class="section mask-pane">
      <h3>相位片 <small id="phaseSize"></small></h3>
      <div class="phase-box"><canvas id="phaseMap" aria-label="灰度相位片"></canvas></div>
      <div class="phase-download">
        ${waveButton('import','载入','open','txt-btn secondary')}
        ${waveButton('phase','保存相位片','export','txt-btn secondary')}
      </div>
      <input type="file" id="phaseInput" accept="image/png,.png" hidden>
    </div>
    <div class="section solve-params">
      <div class="line-row">目标平面<select id="planeCount" aria-label="目标平面">
        ${optionList([[1,'单焦面'],[2,'双焦面']],2)}</select></div>
      <div class="line-row">采样网格<select id="holoRes" aria-label="采样网格">
        ${optionList([[128,'128 × 128'],[256,'256 × 256'],[512,'512 × 512']],256)}</select></div>
      <div class="line-row">相位级数<select id="levels" aria-label="相位级数">
        ${optionList([[2,'2 级'],[4,'4 级'],[16,'16 级'],[256,'256 级']],256)}</select></div>
      <div class="data-list">
        <span>振幅相似度</span><b id="fidelity">—</b>
        <span>目标区域能量</span><b id="efficiency">—</b>
      </div>
      <canvas id="loss" aria-label="各焦面振幅相似度的迭代轨迹"></canvas>
      ${waveButton('refine','再迭代 16 次','reset','wide txt-btn secondary')}
    </div>
    <div class="section display-params">
      <div class="line-row"><span>光色</span><div class="swatches">
        ${[['ice','冰蓝'],['jade','青绿'],['amber','琥珀'],['violet','紫罗兰'],['white','纯白']].map(([id,name])=>`<button data-tint="${id}" aria-label="${name}" data-tip="${name}" style="--swatch:rgb(${tints[id].map(v=>Math.round(210*v)).join(',')})"></button>`).join('')}
      </div></div>
      <label class="holo-expose">曝光<input type="range" aria-label="全息曝光" min="15" max="240" step="5" value="100" id="holoExposure"></label>
      <label class="check-row">显示原始像素<input type="checkbox" id="rawField"></label>
    </div>
  </aside>`;
}
async function imageFromFile(file){
  if(file.size>5000000)throw new Error('请选择小于 5 MB 的相位片 PNG');
  const header=new DataView(await file.slice(0,24).arrayBuffer());
  if(header.byteLength<24||header.getUint32(0)!==0x89504e47||header.getUint32(4)!==0xd0a1a0a)throw new Error('请选择 PNG 格式的相位片');
  const n=header.getUint32(16);
  if(![128,256,512].includes(n)||n!==header.getUint32(20))throw new Error('相位片应为 128、256 或 512 像素的正方形');
  const img=await createImageBitmap(file);
  const ctx=square(n).getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);img.close();
  const pixels=ctx.getImageData(0,0,n,n).data,mask=new Uint8Array(n*n);
  for(let i=0;i<mask.length;i++){
    const k=i*4;
    if(pixels[k]!==pixels[k+1]||pixels[k]!==pixels[k+2]||pixels[k+3]!==255)throw new Error('相位片需要不透明的灰度像素');
    mask[i]=pixels[k];
  }
  return {n,mask,name:file.name};
}
export class Darkroom {
  constructor(studio){
    this.st=studio;
    this.root=document.createElement('div');this.root.id='darkroom';this.root.hidden=true;
    this.root.innerHTML=roomMarkup();$('#root').append(this.root);
    this.drawings=[square(512),square(512)];
    this.index=0;this.dual=true;this.n=256;this.levels=256;this.tint='ice';this.exposure=1;
    this.focus=-1;this.token=0;this.past=[];this.future=[];this.pencil='pen';
    this.count=0;this.target=24;this.scanning=false;this.pendingPreview=false;
    this.localProcess=null;this.history=[];this.loaded=false;
    stamp(this.drawings[0],'butterfly');stamp(this.drawings[1],'text','光');
    $$('[data-stamp]').forEach(b=>stamp(b.querySelector('canvas'),b.dataset.stamp));
    this.events();
  }
  get active(){return this.st.mode==='holo';}
  get size(){return this.imported?.n||this.n;}
  get selectedCanvas(){return this.drawings[this.index];}
  get distance(){return focalStep(this.size)*this.focus;}
  async restore(){
    try{
      const draft=JSON.parse(localStorage.getItem(waveKey));
      if(!draft||!Array.isArray(draft.images)||draft.images.length!==2)return;
      const images=await Promise.all(draft.images.map(src=>{
        if(typeof src!=='string'||!src.startsWith('data:image/png;base64,')||src.length>1600000)throw new Error();
        const image=new Image();image.src=src;return image.decode().then(()=>image);
      }));
      if(this.past.length)return;
      images.forEach((img,i)=>this.drawings[i].getContext('2d').drawImage(img,0,0,512,512));
      if([128,256,512].includes(draft.n))this.n=draft.n;
      if([2,4,16,256].includes(draft.levels))this.levels=draft.levels;
      if(Object.hasOwn(tints,draft.tint))this.tint=draft.tint;
      this.dual=draft.dual!==false;this.focus=this.dual?-1:0;
    }catch{}
  }
  save(){
    try{
      localStorage.setItem(waveKey,JSON.stringify({n:this.n,dual:this.dual,levels:this.levels,tint:this.tint,
        images:this.drawings.map(c=>c.toDataURL())}));
    }catch{toast('绘图自动保存空间不足，请及时导出相位片',true);}
  }
  async open(){
    this.root.hidden=false;document.body.classList.add('in-holo');
    document.body.classList.remove('drawer');
    this.st.dialogs.closeMenu();
    this.sync();
    if(!this.loaded){await this.restore();this.loaded=true;}
    if(!this.active)return;
    this.viewTarget();this.sync();this.start();
  }
  leave(){
    this.stopScan();this.token++;this.stopWorker();
    this.root.hidden=true;
    document.body.classList.remove('in-holo','holo-clean');
    this.root.classList.remove('show-input','show-params');
    $('#gallery').dataset.tip='切换场景';
    $('.project-btn span').textContent='项目';
    $('.project-btn').setAttribute('aria-label','项目');
    $('#gallery').setAttribute('aria-label','场景库');
  }
  initWorker(){
    if(this.worker||this.localProcess)return;
    try{
      const url=URL.createObjectURL(new Blob([WAVE_SOURCE],{type:'text/javascript'}));
      this.worker=new Worker(url);URL.revokeObjectURL(url);
      this.worker.onmessage=e=>this.receive(e.data);
      this.worker.onerror=e=>{
        e.preventDefault();this.stopWorker();
        this.localProcess=createWaveProcessor(value=>this.receive(value));this.start();
      };
    }catch{this.localProcess=createWaveProcessor(value=>this.receive(value));}
  }
  stopWorker(){
    if(this.worker){this.worker.terminate();this.worker=null;}
    this.localProcess?.({cmd:'pause'});this.localProcess=null;
  }
  send(data) {
    this.initWorker();
    const msg={...data,token:this.token};
    if(this.worker)this.worker.postMessage(msg);
    else this.localProcess(msg);
  }
  start(){
    if(!this.active)return;
    this.token++;this.target=24;this.count=0;this.pendingPreview=false;
    this.history=[];this.done=false;this.mask=null;this.intensity=null;
    this.stopScan();
    $('#noWave').hidden=true;
    $('#phaseMap').width=this.size;
    $('#loss').width=10;
    $('#imagePlane').getContext('2d').clearRect(0,0,768,768);
    this.sync();
    if(this.imported){
      this.send({cmd:'import',n:this.size,mask:this.imported.mask,focus:this.distance,auto:!this.imported.found});return;
    }
    const targets=this.drawings.slice(0,this.dual?2:1).map(c=>canvasMask(c,this.size));
    const bad=targets.findIndex(a=>!a.some(p=>p>0));
    if(bad!==-1){
      this.send({cmd:'pause'});this.showError('焦面 '+(bad?'B':'A')+' 还是空的，请在黑板上画几笔');
      return;
    }
    this.send({cmd:'solve',targets,n:this.n,levels:this.levels,iterations:this.target,focus:this.distance});
  }
  showError(message){
    $('#noWave').textContent=message;$('#noWave').hidden=false;
    $('#waveStatus').textContent='等待图案';
    $('#waveStatus').parentElement.classList.remove('busy');
  }
  receive(msg){
    if(!this.active || msg.token!==this.token)return;
    if(msg.error){this.showError(msg.error);return;}
    if(msg.auto&&this.imported){
      this.focus=msg.focus/focalStep(this.size);this.imported.found=true;
      this.imported.dual=this.focus!==0;this.focusLabel();
    }
    if(msg.mask){
      this.mask=msg.mask;this.history=msg.history;this.count=msg.count;this.done=msg.done;
      paintPhase($('#phaseMap'),this.mask,this.size);
      this.metrics();this.status();
    } else this.pendingPreview=false;
    if(msg.focus===this.distance || !this.intensity || this.scanning){
      this.intensity=msg.intensity;this.displayedFocus=msg.focus;this.paint();
    }
    if(msg.focus!==this.distance && !this.pendingPreview)this.sendFocus();
  }
  metrics(){
    const row=(key,id)=>{
      const a=this.history?.map(log=>log.at(-1)?.[key]??0)||[];
      $(id).textContent=a.length?a.map(v=>(v*100).toFixed(1)+'%').join(' / '):'—';
    };
    row('similarity','#fidelity');row('efficiency','#efficiency');
    historyChart($('#loss'),this.history);
  }
  status(){
    const ready=!!this.mask;
    $('#waveStatus').textContent=this.imported?(this.done?'相位片重建':'正在寻找焦面…'):
      this.done?'已完成 '+this.count+' 次迭代':'正在求解 · '+this.count+' / '+this.target;
    $('#waveStatus').parentElement.classList.toggle('busy',!this.done);
    $('[data-wave="refine"]').disabled=!this.done || this.count>=120;
    $('[data-wave="phase"]').disabled=!ready;
    $('[data-wave="scan"]').disabled=!ready;
  }
  sync(){
    if(!this.active)return;
    document.title='全息暗房 · 折光台';
    $('#sceneName').textContent='返回光路';
    $('#gallery').dataset.tip='回到原来的光路';
    $('#gallery').setAttribute('aria-label','返回光路');
    $('.project-btn span').textContent='载入相位片';
    $('.project-btn').setAttribute('aria-label','载入相位片');
    $$('[data-mode]').forEach(b=>this.st.activate(b,b.dataset.mode==='holo'));
    $('[data-action="undo"]').disabled=!this.past.length||!!this.imported;
    $('[data-action="redo"]').disabled=!this.future.length||!!this.imported;
    $('.input-pane').hidden=!!this.imported;$('.imported-pane').hidden=!this.imported;
    $('.solve-params').hidden=!!this.imported;
    if(this.imported)$('#maskFilename').textContent=this.imported.name;
    $('#phaseSize').textContent=this.size+' × '+this.size;
    $('#targetSelect').hidden=!this.dual;
    $('#planeCount').value=this.dual?2:1;
    $('#holoRes').value=this.n;$('#levels').value=this.levels;
    for(const id of ['a','b','pen','eraser']){
      this.st.activate($('[data-wave="'+id+'"]'),id===this.pencil||id===(this.index?'b':'a'));
    }
    for(const b of $$('[data-tint]'))this.st.activate(b,b.dataset.tint===this.tint);
    $('[data-wave="left"]').textContent=this.dual||this.imported?'A':'−';
    $('[data-wave="right"]').textContent=this.dual||this.imported?'B':'+';
    setRangeFill($('#brush'));setRangeFill($('#holoExposure'));
    this.focusLabel();this.metrics();this.status();
  }
  paint(){
    if(this.intensity)illuminate($('#imagePlane'),this.intensity,this.size,this.tint,this.exposure,$('#rawField').checked);
  }
  viewTarget(){
    const c=$('#ink');c.getContext('2d').drawImage(this.selectedCanvas,0,0);
  }
  sendFocus(){
    if(!this.mask || this.pendingPreview)return;
    this.pendingPreview=true;this.send({cmd:'focus',focus:this.distance});
  }
  focusLabel(){
    $('#defocus').value=Math.round(this.focus*1000);setRangeFill($('#defocus'));
    $('#focusNumber').textContent=(this.distance>=0?'+':'')+this.distance.toFixed(2);
    const where=this.dual ||this.imported ?
      this.focus===-1?'焦面 A':this.focus===1?'焦面 B':this.focus===0?'中心平面':'焦面之间':
      this.focus===0?'目标焦面':'离焦平面';
    $('#focusName').textContent=where;
  }
  setFocus(f) {
    this.focus=clamp(f,-1,1);
    this.focusLabel();this.sendFocus();
  }
  stopScan(){
    this.scanning=false;cancelAnimationFrame(this.scanRAF);
    const b=$('[data-wave="scan"]');
    b.innerHTML=icon('play',15);b.setAttribute('aria-label','自动扫焦');b.dataset.tip='自动扫焦';
  }
  toggleScan(){
    if(this.scanning){this.stopScan();return;}
    this.scanning=true;
    const b=$('[data-wave="scan"]');
    b.innerHTML=icon('pause',14);b.setAttribute('aria-label','暂停扫焦');b.dataset.tip='暂停扫焦';
    const start=performance.now(),phase=Math.acos(-this.focus);
    let last=0;
    const tick=now=>{
      if(!this.active||!this.scanning)return;
      this.scanRAF=requestAnimationFrame(tick);
      if(this.pendingPreview||now-last<38||$('#dialog').open)return;
      last=now;
      const raw=-Math.cos(phase+(now-start)*Math.PI/2900);
      this.setFocus(this.dual||this.imported?clamp(raw*1.1,-1,1):raw**3);
    };
    this.scanRAF=requestAnimationFrame(tick);
  }
  record(){
    const old=square(512);old.getContext('2d').drawImage(this.selectedCanvas,0,0);
    return {index:this.index,image:old};
  }
  push(){
    this.past.push(this.record());this.future=[];
    if(this.past.length>20)this.past.shift();
  }
  undo(redo=false){
    if(this.imported)return;
    const src=redo?this.future:this.past,dst=redo?this.past:this.future;
    if(!src.length)return;
    const state=src.pop();
    this.index=state.index;if(this.index)this.dual=true;
    dst.push(this.record());
    this.selectedCanvas.getContext('2d').drawImage(state.image,0,0);
    this.finishDrawing();
  }
  finishDrawing(){
    this.focus=this.dual?(this.index?1:-1):0;
    this.viewTarget();this.save();this.start();
  }
  setTarget(idx){
    this.index=idx;this.stopScan();
    this.viewTarget();this.setFocus(this.dual?(idx?1:-1):0);this.sync();
  }
  events(){
    const pane=this.root,ink=$('#ink');
    let stroke=null;
    const getPos=e=>{
      const r=ink.getBoundingClientRect();
      return [(e.clientX-r.left)*512/r.width,(e.clientY-r.top)*512/r.height];
    };
    const dab=(a,b)=>{
      const ctx=this.selectedCanvas.getContext('2d'),w=+$('#brush').value;
      ctx.lineCap=ctx.lineJoin='round';ctx.lineWidth=w;
      ctx.fillStyle=ctx.strokeStyle=this.pencil==='pen'?'#fff':'#000';
      ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();
      ctx.beginPath();ctx.arc(b[0],b[1],w*.5,0,Math.PI*2);ctx.fill();
      this.viewTarget();
    };
    ink.addEventListener('pointerdown',e=>{
      if(stroke||e.button!==0)return;
      this.push();
      ink.setPointerCapture(e.pointerId);
      const pos=getPos(e);stroke={pos,id:e.pointerId};dab(pos,pos);
    });
    ink.addEventListener('pointermove',e=>{
      if(!stroke||stroke.id!==e.pointerId)return;
      const pos=getPos(e);dab(stroke.pos,pos);stroke.pos=pos;
    });
    const up=e=>{if(stroke&&stroke.id===e.pointerId){stroke=null;this.finishDrawing();}};
    for(const type of ['pointerup','pointercancel','lostpointercapture'])ink.addEventListener(type,up);
    $('#stampForm').onsubmit=e=>{
      e.preventDefault();if(!$('#stampText').value.trim())return;
      this.push();stamp(this.selectedCanvas,'text',$('#stampText').value);this.finishDrawing();
    };
    $('#planeCount').onchange=e=>{this.dual=e.target.value==='2';this.index=0;this.finishDrawing();};
    $('#levels').onchange=e=>{this.levels=+e.target.value;this.finishDrawing();};
    $('#holoRes').onchange=e=>{this.n=+e.target.value;this.finishDrawing();};
    $('#defocus').oninput=e=>{this.stopScan();this.setFocus(+e.target.value/1000);};
    $('#holoExposure').oninput=e=>{setRangeFill(e.target);this.exposure=+e.target.value/100;this.paint();};
    $('#rawField').onchange=()=>this.paint();
    $('#brush').oninput=e=>setRangeFill(e.target);
    $('#phaseInput').onchange=async e=>{
      const file=e.target.files?.[0];e.target.value='';
      if(!file)return;
      try{
        const item=await imageFromFile(file);
        if(!this.active)return;
        this.imported=item;this.focus=0;this.start();
      }catch(err){toast(err.message,true);}
    };
    pane.addEventListener('click',e=>{
      const btn=e.target.closest('button');
      if(!btn) {
        if(e.target.closest('.focal-lab'))pane.classList.remove('show-input','show-params');
        return;
      }
      const d=btn.dataset;
      if(d.stamp){this.push();stamp(this.selectedCanvas,d.stamp);this.finishDrawing();}
      if(d.tint){this.tint=d.tint;this.sync();this.paint();this.save();}
      if(d.wave)this.action(d.wave);
    });
  }
  keyboard(e){
    const k=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
    if(k==='escape') {
      if(document.body.classList.contains('holo-clean'))document.body.classList.remove('holo-clean');
      else if(this.root.matches('.show-input,.show-params'))this.root.classList.remove('show-input','show-params');
      else this.st.setMode('field');
      return;
    }
    if(e.target.matches('input,textarea,select'))return;
    if(mod&&k==='z')this.undo(e.shiftKey);
    else if(mod&&k==='y')this.undo(true);
    else if(mod&&k==='o')this.action('import');
    else if(mod&&k==='s')this.action('phase');
    else if(mod&&k==='e')this.exportDialog();
    else if(k==='h')this.action('clean');
    else if(k==='a'||k==='b')this.action(k==='a'?'left':'right');
    else if(k==='?' )this.action('help');
    else if(k===' '&&this.mask)this.toggleScan();
    else if(['1','2','3'].includes(k))this.st.setMode(['field','probe','pulse'][+k-1]);
    else return;
    e.preventDefault();
  }
  action(cmd){
    switch(cmd){
      case 'gallery':this.st.setMode('field');break;
      case 'project':case 'import':$('#phaseInput').click();break;
      case 'edit':this.imported=null;this.finishDrawing();break;
      case 'undo':case 'redo':this.undo(cmd==='redo');break;
      case 'pen':case 'eraser':this.pencil=cmd;this.sync();break;
      case 'a':case 'b':this.setTarget(cmd==='a'?0:1);break;
      case 'left':case 'right':case 'centre':
        this.stopScan();this.setFocus(cmd==='left'?-1:cmd==='right'?1:0);break;
      case 'scan':this.toggleScan();break;
      case 'refine':
        if(!this.done||this.imported||this.count>=120)break;
        this.target+=16;this.done=false;this.status();this.send({cmd:'refine',iterations:16});break;
      case 'clear':this.push();stamp(this.selectedCanvas,'blank');this.finishDrawing();break;
      case 'clean':document.body.classList.toggle('holo-clean');this.root.classList.remove('show-input','show-params');break;
      case 'swapPane':this.root.classList.remove('show-params');this.root.classList.toggle('show-input');break;
      case 'settings':this.root.classList.remove('show-input');this.root.classList.toggle('show-params');this.metrics();break;
      case 'phase':this.saveMask();break;
      case 'export':this.exportDialog();break;
      case 'help':this.help();break;
    }
  }
  async saveMask(){
    if(!this.mask){toast('请先生成一张相位片');return;}
    const n=this.size;
    const png=await encodeCanvas($('#phaseMap'),'image/png');
    download(png,'折光台-相位片-'+n,'.png');
  }
  help(){
    this.st.dialogs.modal('全息暗房','holo',`
    <h3>一张相位片藏两幅图</h3>
    <p class="note">在 A、B 两个画板上分别画图或写字，程序会求解一张共用的相位片。点击 A 或 B 切换观察平面，或按空格自动扫焦。单焦面通常更清楚。</p>
    <p class="note">保存相位片，再用「载入」打开这张灰度 PNG。它没有存放原图，重建只需相位和选定的离焦量。测试双焦面时请切到两端。</p>
    <h3 style="margin-top:20px">计算方法</h3>
    <p class="note">假设均匀照明和方形孔径，灰度值 v 表示相位 2π·v/256。在瞳面叠加二次相位，用二维快速傅里叶变换得到各焦面的复振幅，取模平方得到光强。离焦量的单位 λ 表示边缘中点相对中心的光程差。光色和曝光只影响显示。</p>
    <p class="note">振幅相似度是重建振幅与目标振幅的余弦相似度。目标区域能量指落在目标灰度至少为 32 的区域内的光强占比。双焦面按 A / B 顺序列出，曲线显示两者振幅相似度的变化。</p>
    <p class="note">这是标量衍射模型，独立于光路画布。相位片用于数值重建，实际器件还需要像素尺寸、波长和相位响应标定。</p>`,'medium');
  }
  exportDialog(){
    if(!this.mask||!this.intensity){toast('请先生成一张相位片');return;}
    this.stopScan();
    const dialogs=this.st.dialogs;
    dialogs.modal('导出全息实验','holo',`
    <div class="card-output">
      <h3>互动光笺 <small>离线 HTML</small></h3>
      <div><input type="text" id="cardTitle" aria-label="光笺题名" placeholder="写一个题名" maxlength="24" value="见光成蝶">
      <button id="cardSave" class="primary txt-btn">${icon('export',16)}保存光笺</button></div>
      <p class="note">打开即可调焦。文件包含相位数据和重建程序，不含画板原图。</p>
    </div>
    <div class="wave-choice">
      <button data-fmt="mask">${icon('grid',20)}<div><b>相位片 PNG</b><small>原始灰度 · ${this.size} × ${this.size} · 可重新载入</small></div></button>
      <button data-fmt="still">${icon('image',20)}<div><b>当前焦面 PNG</b><small>方形重建图 · 1536 × 1536</small></div></button>
      <button data-fmt="motion">${icon('film',20)}<div><b>扫焦动图 WebP</b><small>两端往返 · 768 × 768 · 4 秒循环</small></div></button>
    </div><div class="progress" id="waveProgress" hidden><div></div></div><p class="note" id="waveNote"></p>`,'compact');
    let cancelled=false;dialogs.cleanup=()=>{cancelled=true;};
    const buttons=$$('.wave-choice button');
    const mask=this.mask.slice(),size=this.size,z=this.distance,tint=this.tint,exposure=this.exposure,raw=$('#rawField').checked;
    if(this.imported||this.past.length||this.index===1||!this.dual)$('#cardTitle').value='我的光笺';
    $('#cardSave').onclick=()=>{
      const dual=this.imported?this.imported.dual:this.dual;
      const focus=this.imported?this.focus:dual?-1:0;
      const drawings=this.imported?[]:this.drawings.slice(0,dual?2:1).map(c=>canvasMask(c,size));
      const radius=this.imported?Math.SQRT1_2:apertureRadius(drawings,size);
      const pad=this.imported?0:emptyBorder(drawings,size);
      const data=postcardData(mask,size,$('#cardTitle').value,{dual,tint,exposure,raw,focus,radius,pad});
      const file=new Blob([postcardHTML(CARD_SOURCE,data)],{type:'text/html;charset=utf-8'});
      download(file,'光笺-'+data.title,'.html');dialogs.close();toast('互动光笺已保存，双击文件即可调焦');
    };
    $('#cardTitle').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('#cardSave').click();};
    buttons.forEach(button=>button.onclick=async()=>{
      const fmt=button.dataset.fmt;
      $('#cardSave').disabled=true;
      buttons.forEach(b=>b.disabled=true);
      try{
        const grid=new FourierGrid(size);
        if(fmt==='mask'){
          const map=square(size);paintPhase(map,mask,size);
          const png=await encodeCanvas(map,'image/png');
          if(!cancelled)download(png,'折光台-相位片-'+size,'.png');
        }else if(fmt==='still'){
          const image=square(1536);
          illuminate(image,grid.reconstruct(mask,z),size,tint,exposure,raw);
          const png=await encodeCanvas(image,'image/png');
          if(!cancelled)download(png,'折光台-焦面-'+z.toFixed(2),'.png');
        }else{
          $('#waveProgress').hidden=false;
          const image=square(768),frames=[],single=!this.dual&&!this.imported;
          // The scan retraces its path, so reuse the encoded frames on the way back.
          for(let k=0;k<=40;k++){
            if(cancelled)return;
            $('#waveNote').textContent='正在重建并编码 · '+Math.round(k*100/40)+'%';
            $('#waveProgress div').style.width=(k*100/40)+'%';
            const f=-Math.cos(k*Math.PI/40);
            const pos=focalStep(size)*(single?f**3:clamp(f*1.1,-1,1));
            illuminate(image,grid.reconstruct(mask,pos),size,tint,exposure,raw);
            const blob=await encodeCanvas(image,'image/webp',.925);
            frames.push(await webpFrame(blob,768,768,50));
          }
          if(!cancelled)download(animatedWebP([...frames,...frames.slice(1,-1).reverse()],768,768),'折光台-扫焦','.webp');
        }
        if(!cancelled){dialogs.close();toast('全息实验已导出');}
      }catch(e){
        if(!cancelled){$('#waveNote').textContent=e.message;$('#cardSave').disabled=false;buttons.forEach(b=>b.disabled=false);}
      }
    });
  }
}
