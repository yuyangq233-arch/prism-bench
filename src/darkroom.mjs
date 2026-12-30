import { clamp } from './geometry.mjs';
import { $, $$ } from './shell.mjs';
import { icon } from './icons.mjs';
import { setRangeFill } from './inspector.mjs';
import { stamp, canvasMask, historyChart } from './holo-art.mjs';
import { square, paintPhase, illuminate, tints } from './illuminate.mjs';
import { readArtwork } from './source-image.mjs';
import { phaseWithStops, focusFromPNG } from './phase-file.mjs';
import { FourierGrid, focalStep, MAX_PLANES, planeName, planePositions, focusIndex, focalSweep, sweepStart } from './grid.mjs';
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
      <div class="layer-import"><button class="txt-btn secondary" data-wave="pictures">${icon('image',16)}导入图片</button>
       <span id="layerCountText"></span><input type="file" accept="image/png,image/webp,image/jpeg" id="artFiles" multiple hidden></div>
      <div id="targetSelect" role="group" aria-label="选择目标焦面"></div>
      <div class="depth-adjust" id="depthAdjust">
        <div class="line-row"><label for="layerZ" id="layerZName">焦面位置</label><b id="layerZValue"></b></div>
        <input type="range" id="layerZ" aria-label="所选焦面深度" step="1">
        <div class="layer-order"><button data-wave="prevLayer">← 前移</button><button data-wave="spacing">均分深度</button><button data-wave="nextLayer">后移 →</button></div>
      </div>
      <div class="ink-frame"><canvas id="ink" width="512" height="512" aria-label="绘制目标图案"></canvas></div>
      <div class="drawing-tools">
        ${waveButton('pen','画笔','pen')}${waveButton('eraser','橡皮','eraser')}
        <input type="range" aria-label="笔刷大小" min="4" max="68" value="18" id="brush">
        ${waveButton('negative','反转明暗','contrast')}
        ${waveButton('clear','清空画布','delete')}
      </div>
      <div class="stamp-row">
        ${[['butterfly','蝶翼'],['flower','花轮'],['orbit','轨道']].map(([id,label])=>`<button data-stamp="${id}" aria-label="${label}" data-tip="${label}"><canvas width="95" height="95"></canvas></button>`).join('')}
      </div>
      <form id="stampForm"><input type="text" value="光" maxlength="8" id="stampText" placeholder="写入文字" aria-label="全息文字"><button class="secondary txt-btn" type="submit">写入</button></form>
      <p class="note" id="importHint">可拖入图片。单张替换当前层，多选 2–6 张会按顺序建立景深。支持 PNG、JPEG、WebP。</p>
      <div class="art-project">
        <button data-wave="saveArt">${icon('save',14)}保存画板</button><button data-wave="loadArt">${icon('folder',14)}打开画板</button>
        <input id="artProject" type="file" accept=".json,application/json" hidden>
      </div>
    </div>
    <div class="section imported-pane" hidden>
      <h3>已载入相位片</h3>
      <p id="maskFilename" class="note"></p>
      <p class="note" id="importedHint"></p>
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
      <div id="focusStops" class="focus-stops" aria-label="跳到指定景深"></div>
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
        ${optionList([[1,'单焦面'],[2,'双焦面'],[3,'三焦面'],[4,'四焦面'],[5,'五焦面'],[6,'六焦面']],2)}</select></div>
      <div class="line-row">采样网格<select id="holoRes" aria-label="采样网格">
        ${optionList([[128,'128 × 128'],[256,'256 × 256'],[512,'512 × 512']],256)}</select></div>
      <div class="line-row">相位级数<select id="levels" aria-label="相位级数">
        ${optionList([[2,'2 级'],[4,'4 级'],[16,'16 级'],[256,'256 级']],256)}</select></div>
      <div id="metricLayer"></div>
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
      <label class="check-row">移动观察孔径<input type="checkbox" id="parallax"></label>
      <div id="eyeControls" hidden><label class="holo-expose">视点<input aria-label="左右移动视点" type="range" min="-100" max="100" value="0" id="eyePos"></label>
      <p class="note">从瞳面不同位置观察。离焦图案会随视点偏移，细节也会因孔径缩小而变化。</p></div>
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
  const depths=focusFromPNG(new Uint8Array(await file.arrayBuffer()));
  return {n,mask,name:file.name,depths};
}
export class Darkroom {
  constructor(studio){
    this.st=studio;
    this.root=document.createElement('div');this.root.id='darkroom';this.root.hidden=true;
    this.root.innerHTML=roomMarkup();$('#root').append(this.root);
    this.drawings=Array.from({length:MAX_PLANES},()=>square(512));
    this.depths=planePositions(2);this.eye=null;this.readToken=0;
    this.index=0;this.n=256;this.levels=256;this.tint='ice';this.exposure=1;
    this.focus=-1;this.token=0;this.past=[];this.future=[];this.pencil='pen';
    this.count=0;this.target=24;this.scanning=false;this.pendingPreview=false;
    this.localProcess=null;this.history=[];this.loaded=false;
    stamp(this.drawings[0],'butterfly');stamp(this.drawings[1],'text','光');
    stamp(this.drawings[2],'flower');stamp(this.drawings[3],'orbit');
    stamp(this.drawings[4],'text','梦');stamp(this.drawings[5],'text','星');
    $$('[data-stamp]').forEach(b=>stamp(b.querySelector('canvas'),b.dataset.stamp));
    this.events();
  }
  get active(){return this.st.mode==='holo';}
  get size(){return this.imported?.n||this.n;}
  get selectedCanvas(){return this.drawings[this.index];}
  get stops(){return this.imported?this.imported.depths||[-1,1]:this.depths;}
  get dual(){return this.depths.length>1;}
  get distance(){return focalStep(this.size)*this.focus;}
  async loadDrawings(draft,restore=false){
    if(!draft||!Array.isArray(draft.images)||draft.images.length<1||draft.images.length>MAX_PLANES)
      throw new Error('请选择折光台保存的画板项目');
    const count=draft.depths?.length??(draft.dual===false?1:2);
    const depths=planePositions(count,draft.depths);
    if(count>draft.images.length||![128,256,512].includes(draft.n)||![2,4,16,256].includes(draft.levels))
      throw new Error('画板图层或网格数据有误');
    const token=++this.readToken;
    const images=await Promise.all(draft.images.map(async src=>{
      if(typeof src!=='string'||!src.startsWith('data:image/png;base64,')||src.length>1600000)
        throw new Error('画板格式无效');
      const head=atob(src.slice(22,54)),bytes=Uint8Array.from(head,c=>c.charCodeAt(0));
      const v=new DataView(bytes.buffer);
      if(bytes.length<24||v.getUint32(0)!==0x89504e47||v.getUint32(16)!==512||v.getUint32(20)!==512)
        throw new Error('画板尺寸有误');
      const image=new Image();image.src=src;await image.decode();return image;
    }));
    if(!this.active||this.readToken!==token||restore&&this.past.length)return;
    if(!restore)this.push(images.map((_,i)=>i));
    images.forEach((img,i)=>this.drawings[i].getContext('2d').drawImage(img,0,0,512,512));
    this.depths=depths;this.n=draft.n;this.levels=draft.levels;
    this.tint=Object.hasOwn(tints,draft.tint)?draft.tint:'ice';
    this.index=Number.isInteger(draft.index)&&draft.index>=0&&draft.index<count?draft.index:0;
    this.focus=this.depths[this.index];
    if(!restore)this.finishDrawing();
  }
  async restore(){
    try{
      const data=localStorage.getItem(waveKey);
      if(data)await this.loadDrawings(JSON.parse(data),true);
    }catch{toast('自动保存的画板未能读取，已显示示例',true);}
  }
  draft(all=false){
    return {format:'prism-art-1',n:this.n,levels:this.levels,tint:this.tint,index:this.index,
      depths:this.depths,images:this.drawings.slice(0,all?MAX_PLANES:this.depths.length).map(c=>c.toDataURL())};
  }
  save(){
    try{localStorage.setItem(waveKey,JSON.stringify(this.draft(true)));}
    catch{toast('自动保存空间不足，请点「保存画板」保留图片和深度',true);}
  }
  async importArt(fileList){
    const files=Array.from(fileList);
    if(!files.length)return;
    if(files.length>MAX_PLANES){toast('一次可以导入 1 至 6 张图片',true);return;}
    const token=++this.readToken,idx=this.index,values=[];
    const hint=$('#importHint'),original=hint.textContent;
    try{
      for(const file of files){
        hint.textContent='正在读取图片 '+(values.length+1)+' / '+files.length;
        values.push(await readArtwork(file));
        if(!this.active||this.imported||token!==this.readToken)return;
      }
      const indexes=values.map((_,i)=>files.length===1?idx:i);
      this.push(indexes);
      values.forEach((im,i)=>this.drawings[indexes[i]].getContext('2d').drawImage(im,0,0));
      this.index=indexes[0];
      if(files.length>1)this.depths=planePositions(files.length);
      this.finishDrawing();toast('已载入 '+files.length+' 张图片，可拖动滑杆调整焦面深度');
    }catch(e){if(token===this.readToken)toast(e.message,true);}
    finally{if(hint.textContent.startsWith('正在读取图片'))hint.textContent=original;}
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
    this.stopScan();this.token++;this.readToken++;this.stopWorker();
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
    const msg={...data,eye:this.eye,token:this.token};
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
      this.send({cmd:'import',n:this.size,mask:this.imported.mask,focus:this.distance,auto:!this.imported.depths&&!this.imported.found});return;
    }
    const targets=this.drawings.slice(0,this.depths.length).map(c=>canvasMask(c,this.size));
    const bad=targets.findIndex(a=>!a.some(p=>p>0));
    if(bad!==-1){
      this.send({cmd:'pause'});this.showError('焦面 '+planeName(bad)+' 还是空的，请在黑板上画几笔');
      return;
    }
    this.send({cmd:'solve',targets,depths:this.depths,n:this.n,levels:this.levels,iterations:this.target,focus:this.distance});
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
      this.imported.single=this.focus===0;
      this.focusLabel();
    }
    if(msg.mask){
      this.mask=msg.mask;this.history=msg.history;this.count=msg.count;this.done=msg.done;
      paintPhase($('#phaseMap'),this.mask,this.size);
      this.metrics();this.status();
    } else this.pendingPreview=false;
    const matched=msg.focus===this.distance&&msg.eye===this.eye;
    if(matched || !this.intensity || this.scanning){
      this.intensity=msg.intensity;this.displayedFocus=msg.focus;
      $('#imagePlane').dataset.focus=String(msg.focus);
      $('#imagePlane').dataset.eye=String(msg.eye);
      this.paint();
    }
    if(!matched&&!this.pendingPreview)this.sendFocus();
  }
  metrics(){
    const row=(key,id)=>{
      const a=this.history?.map(log=>log.at(-1)?.[key]??0)||[];
      const view=a.length>2?[a[this.index]]:a;
      $(id).textContent=view.length?view.map(v=>(v*100).toFixed(1)+'%').join(' / '):'—';
    };
    row('similarity','#fidelity');row('efficiency','#efficiency');
    $('#metricLayer').textContent=this.depths.length>2?'焦面 '+planeName(this.index)+' · 当前画板指标':'';
    historyChart($('#loss'),this.history,this.index);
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
    if(this.imported){
      $('#maskFilename').textContent=this.imported.name;
      $('#importedHint').textContent=this.imported.depths?'已从 PNG 读取 '+this.stops.length+' 个焦面位置。选择任意焦面或拖动滑杆连续调焦。':
        '这张相位片没有景深标记。已比较两端和中心的光能集中程度，也可以手动调焦。';
    }
    $('#phaseSize').textContent=this.size+' × '+this.size;
    $('#targetSelect').hidden=!this.dual;
    $('#planeCount').value=this.depths.length;
    $('#holoRes').value=this.n;$('#levels').value=this.levels;
    $('#layerCountText').textContent=this.depths.length+' 个焦面';
    this.renderTargets();
    for(const id of ['pen','eraser'])this.st.activate($('[data-wave="'+id+'"]'),id===this.pencil);
    for(const b of $$('[data-tint]'))this.st.activate(b,b.dataset.tint===this.tint);
    const stops=this.stops;
    $('[data-wave="left"]').textContent=stops.length>1?'A':'−';
    $('[data-wave="right"]').textContent=stops.length>1?planeName(stops.length-1):'+';
    $('#focusStops').hidden=stops.length<=2;
    $('#focusStops').innerHTML=stops.map((z,i)=>`<button data-focus-stop="${i}" aria-label="跳到焦面 ${planeName(i)}">${planeName(i)} <small>${(z*focalStep(this.size)).toFixed(1)}</small></button>`).join('');
    $('#parallax').checked=this.eye!==null;
    $('#eyeControls').hidden=this.eye===null;
    $('#eyePos').value=(this.eye||0)*100;setRangeFill($('#eyePos'));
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
    const at=focusIndex(this.stops,this.focus);
    $('#focusName').textContent=at>=0?'焦面 '+planeName(at):this.focus===0?'中心平面':this.stops.length>1?'连续调焦':'离焦平面';
    for(const button of $$('[data-focus-stop]'))this.st.activate(button,+button.dataset.focusStop===at);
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
    const start=performance.now(),phase=sweepStart(this.stops,this.focus);
    let last=0;
    const tick=now=>{
      if(!this.active||!this.scanning)return;
      this.scanRAF=requestAnimationFrame(tick);
      if(this.pendingPreview||now-last<38||$('#dialog').open)return;
      last=now;
      this.setFocus(focalSweep(this.stops,phase+(now-start)/Math.max(2900,(this.stops.length-1)*1650)));
    };
    this.scanRAF=requestAnimationFrame(tick);
  }
  renderTargets(){
    const layer=$('#targetSelect');
    if(layer.childElementCount!==this.depths.length){
      layer.innerHTML=this.depths.map((z,i)=>`<button data-wave="${planeName(i).toLowerCase()}" aria-label="编辑焦面 ${planeName(i)}" data-layer="${i}"><canvas width="84" height="84"></canvas><span>${planeName(i)}</span></button>`).join('');
    }
    for(const b of layer.children){
      const i=+b.dataset.layer;
      const ctx=b.querySelector('canvas').getContext('2d');
      ctx.drawImage(this.drawings[i],0,0,84,84);
      this.st.activate(b,i===this.index);
    }
    $('#depthAdjust').hidden=!this.dual;
    if(this.dual){
      const depth=$('#layerZ'),prev=this.depths[this.index-1],next=this.depths[this.index+1];
      depth.min=prev===undefined?-1000:Math.round(prev*1000)+100;
      depth.max=next===undefined?1000:Math.round(next*1000)-100;
      depth.value=Math.round(this.depths[this.index]*1000);
      depth.disabled=+depth.min>=+depth.max;
      if(!depth.disabled)setRangeFill(depth);
      $('#layerZName').textContent='焦面 '+planeName(this.index)+' · 深度';
      $('#layerZValue').textContent=(this.depths[this.index]*focalStep(this.n)).toFixed(2)+' λ';
      $('[data-wave="prevLayer"]').disabled=this.index===0;
      $('[data-wave="nextLayer"]').disabled=this.index===this.depths.length-1;
    }
  }
  record(indexes){
    return {index:this.index,depths:this.depths.slice(),n:this.n,levels:this.levels,tint:this.tint,
      images:indexes.map(i=>{
        const old=square(512);old.getContext('2d').drawImage(this.drawings[i],0,0);
        return [i,old];
      })};
  }
  push(indexes=[this.index]){
    this.readToken++;this.past.push(this.record(indexes));this.future=[];
    while(this.past.length>20||this.past.reduce((s,row)=>s+row.images.length,0)>24)this.past.shift();
  }
  undo(redo=false){
    if(this.imported)return;
    const src=redo?this.future:this.past,dst=redo?this.past:this.future;
    if(!src.length)return;
    this.readToken++;
    const state=src.pop();
    dst.push(this.record(state.images.map(item=>item[0])));
    this.index=state.index;this.depths=state.depths;this.n=state.n;this.levels=state.levels;this.tint=state.tint;
    for(const [i,image] of state.images)this.drawings[i].getContext('2d').drawImage(image,0,0);
    this.finishDrawing();
  }
  finishDrawing(){
    this.focus=this.depths[this.index];
    this.viewTarget();this.save();this.start();
  }
  setTarget(idx){
    if(this.imported||idx<0||idx>=this.depths.length)return;
    this.index=idx;this.stopScan();
    this.viewTarget();this.setFocus(this.depths[idx]);this.sync();
  }
  reorder(dir){
    const i=this.index,j=i+dir;
    if(j<0||j>=this.depths.length)return;
    this.push([i,j]);[this.drawings[i],this.drawings[j]]=[this.drawings[j],this.drawings[i]];
    this.index=j;this.finishDrawing();
  }
  adjustEye(){
    this.eye=$('#parallax').checked?+$('#eyePos').value/100:null;
    $('#eyeControls').hidden=this.eye===null;
    setRangeFill($('#eyePos'));this.stopScan();this.sendFocus();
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
    $('#planeCount').onchange=e=>{
      this.push([]);this.depths=planePositions(+e.target.value);this.index=Math.min(this.index,this.depths.length-1);this.finishDrawing();
    };
    $('#layerZ').oninput=e=>{
      setRangeFill(e.target);
      const z=+e.target.value/1000;
      $('#layerZValue').textContent=(z*focalStep(this.n)).toFixed(2)+' λ';
      this.stopScan();this.setFocus(z);
    };
    $('#layerZ').onchange=e=>{
      const z=+e.target.value/1000;
      if(z===this.depths[this.index])return;
      this.push([]);this.depths[this.index]=z;this.finishDrawing();
    };
    $('#artFiles').onchange=e=>{
      const files=Array.from(e.target.files);e.target.value='';
      this.importArt(files);
    };
    const drop=$('.input-pane');
    drop.ondragover=e=>{e.preventDefault();drop.classList.add('receiving');};
    drop.ondragleave=e=>{if(!drop.contains(e.relatedTarget))drop.classList.remove('receiving');};
    drop.ondrop=e=>{e.preventDefault();drop.classList.remove('receiving');this.importArt(e.dataTransfer.files);};
    $('#parallax').onchange=()=>this.adjustEye();
    $('#eyePos').oninput=()=>this.adjustEye();
    $('#artProject').onchange=async e=>{
      const file=e.target.files[0];e.target.value='';if(!file)return;
      try{
        if(file.size>10000000)throw new Error('画板文件过大');
        const data=JSON.parse(await file.text());
        if(data?.format!=='prism-art-1')throw new Error('请打开 .holo.json 画板项目');
        await this.loadDrawings(data);
      }catch(err){toast(err instanceof SyntaxError?'画板文件格式有误':err.message,true);}
    };
    $('#levels').onchange=e=>{this.push([]);this.levels=+e.target.value;this.finishDrawing();};
    $('#holoRes').onchange=e=>{this.push([]);this.n=+e.target.value;this.finishDrawing();};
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
        this.readToken++;this.eye=null;this.imported=item;this.focus=item.depths?.[0]??0;this.start();
      }catch(err){toast(err.message,true);}
    };
    pane.addEventListener('click',e=>{
      const btn=e.target.closest('button');
      if(!btn) {
        if(e.target.closest('.focal-lab'))pane.classList.remove('show-input','show-params');
        return;
      }
      const d=btn.dataset;
      if(d.layer!==undefined){this.setTarget(+d.layer);return;}
      if(d.focusStop!==undefined){this.stopScan();this.setFocus(this.stops[+d.focusStop]);return;}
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
    else if(!mod&&/^[a-f]$/.test(k)&&k.charCodeAt(0)-97<this.stops.length){this.stopScan();this.setFocus(this.stops[k.charCodeAt(0)-97]);}
    else if(k==='?' )this.action('help');
    else if(k===' '&&this.mask)this.toggleScan();
    else if(['1','2','3','5','6'].includes(k))this.st.setMode(['field','probe','pulse','holo','wave','inverse'][+k-1]);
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
      case 'pictures':$('#artFiles').click();break;
      case 'saveArt':download(new Blob([JSON.stringify(this.draft())],{type:'application/json'}),'折光台-全息画板','.holo.json');break;
      case 'loadArt':$('#artProject').click();break;
      case 'spacing':this.push([]);this.depths=planePositions(this.depths.length);this.finishDrawing();break;
      case 'prevLayer':case 'nextLayer':this.reorder(cmd==='prevLayer'?-1:1);break;
      case 'negative':{
        this.push();const ctx=this.selectedCanvas.getContext('2d');
        ctx.save();ctx.globalCompositeOperation='difference';ctx.fillStyle='#fff';ctx.fillRect(0,0,512,512);ctx.restore();
        this.finishDrawing();break;
      }
      case 'left':case 'right':case 'centre':
        this.stopScan();this.setFocus(cmd==='left'?(this.stops.length>1?this.stops[0]:-1):cmd==='right'?(this.stops.length>1?this.stops.at(-1):1):0);break;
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
    const positions=this.stops;
    try{
      const png=await encodeCanvas($('#phaseMap'),'image/png');
      download(await phaseWithStops(png,positions),'折光台-相位片-'+n,'.png');
    }catch(e){toast(e.message,true);}
  }
  help(){
    this.st.dialogs.modal('全息暗房','holo',`
    <h3>让不同的图案在不同深度显影</h3>
    <p class="note">点「导入图片」多选 2 至 6 张图片，或手绘和写字。上方的缩略图选择画板，下方的焦面按钮用于调焦。可以单独调整每个目标的深度、交换顺序或均分深度。按空格扫焦，按 A 到 F 指定焦面。</p>
    <p class="note">图层越多，共享的光能越分散，散斑与串扰越明显。建议从三张亮图案、暗背景的图片开始。白底黑字可以点「反转明暗」。打开移动观察孔径，在不同位置观察离焦层的视差。</p>
    <p class="note">「保存画板」保留可编辑的灰度原图。光笺和相位片只保留重建所需的信息。多焦面或自定义景深的 PNG 含焦面位置标记，部分图片编辑器另存时会移除标记。</p>
    <h3 style="margin-top:20px">计算方法</h3>
    <p class="note">假设均匀照明和方形孔径，灰度值 v 表示相位 2π·v/256。在瞳面叠加二次相位，用二维快速傅里叶变换得到各焦面的复振幅，取模平方得到光强。离焦量的单位 λ 表示边缘中点相对中心的光程差。光色和曝光只影响显示。</p>
    <p class="note">振幅相似度是重建振幅与目标振幅的余弦相似度。目标区域能量指落在目标灰度至少为 32 的区域内的光强占比。双焦面按 A / B 排列，三层及以上显示当前画板。曲线记录全孔径下各焦面的相似度。</p>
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
    const depths=this.imported?.single?[0]:this.stops.slice(),eye=this.eye;
    if(this.imported||this.past.length||this.index!==0||this.depths.length!==2)$('#cardTitle').value='我的光笺';
    $('#cardSave').onclick=()=>{
      const dual=depths.length>1;
      const focus=this.imported?this.focus:depths[0];
      const drawings=this.imported?[]:this.drawings.slice(0,depths.length).map(c=>canvasMask(c,size));
      const radius=this.imported?Math.SQRT1_2:apertureRadius(drawings,size);
      const pad=this.imported?0:emptyBorder(drawings,size);
      const data=postcardData(mask,size,$('#cardTitle').value,{dual,tint,exposure,raw,focus,radius,pad,eye,depths});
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
          const png=await phaseWithStops(await encodeCanvas(map,'image/png'),depths);
          if(!cancelled)download(png,'折光台-相位片-'+size,'.png');
        }else if(fmt==='still'){
          const image=square(1536);
          illuminate(image,grid.reconstruct(mask,z,eye),size,tint,exposure,raw);
          const png=await encodeCanvas(image,'image/png');
          if(!cancelled)download(png,'折光台-焦面-'+z.toFixed(2),'.png');
        }else{
          $('#waveProgress').hidden=false;
          const image=square(768),frames=[];
          // The scan retraces its path, so reuse the encoded frames on the way back.
          for(let k=0;k<=40;k++){
            if(cancelled)return;
            $('#waveNote').textContent='正在重建并编码 · '+Math.round(k*100/40)+'%';
            $('#waveProgress div').style.width=(k*100/40)+'%';
            const pos=focalStep(size)*focalSweep(depths,k/40);
            illuminate(image,grid.reconstruct(mask,pos,eye),size,tint,exposure,raw);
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
