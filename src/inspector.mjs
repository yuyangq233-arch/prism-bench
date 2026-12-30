import { isGlass, clamp } from './geometry.mjs';
import { spectrumCSS, refractiveIndex, MIN_NM, MAX_NM, BANDS } from './optics.mjs';
import { names, materials, limits } from './scenes.mjs';
import { icon, button, escapeHTML } from './icons.mjs';
import { $, $$ } from './shell.mjs';

const sliders={
  pol:['线偏振方向','°',1],phase:['初相位','°',1],tilt:['面外倾角','°',.1],z:['面外坐标','',.1],
  axis:['透光轴','°',1],delay:['相位延迟','°',1],focal:['焦距','',1],
  slits:['缝数','',1],pitch:['中心间距','',1],gap:['单缝宽度','',.5],
  angle:['旋转角度','°',.1],size:['尺寸','',1],apex:['顶角','°',.1],
  index:['折射率 n','',.001],disp:['色散 Δn','',.001],
  depth:['厚度','',1],curve:['曲率','%',1],fan:['发散角','°',.1],
  power:['相对功率','%',1],nm:['波长','nm',1],band:['通带宽度','nm',1],
  eff:['反射率','%',.5],ratio:['反射比例','%',1],lines:['线密度','线/mm',1],
  orders:['最高级次','',1],zero:['零级能量','%',1],x:['横坐标','',.1],y:['纵坐标','',.1]
};
const globals={
  exposure:['曝光','×',.01,.05,5],bloom:['辉光','',.01,0,2],depth:['最大追迹段数','',1,2,80]
};
const sizeTitle={light:'发光宽度',prism:'腰长',drop:'直径',lens:'通光口径',block:'高度',sensor:'屏幕长度'};
function numberText(value,step) {
  return Number(value.toFixed(step===.001?3:step===.01?2:step===.1?1:0)).toString();
}
function numberInput(key,title,value,unit,step,min,max,scope,prefix='',disabled=false) {
  return `<label class="number-wrap" style="--numWidth:${unit.length>3?'98px':'74px'}">
    ${prefix?'<span>'+prefix+'</span>':''}<input type="number" min="${min}" max="${max}" step="${step}" data-scope="${scope}" data-key="${key}" aria-label="${title}" value="${numberText(value,step)}" ${disabled?'disabled':''}>
    ${unit?'<span>'+unit+'</span>':''}</label>`;
}
function slider(o,key,title,scope='object') {
  const isScene=scope==='scene';
  const [label,unit,step]=isScene?globals[key]:sliders[key];
  const [min,max]=isScene?globals[key].slice(3):limits(o,key);
  const value=o[key], text=title||label;
  return `<div class="slider">
    <div class="control-label"><span>${text}</span>${numberInput(key,text,value,unit,step,min,max,scope,'',o.locked)}</div>
    <input type="range" aria-label="调节${text}" data-scope="${scope}" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${value}" style="--value:${100*(value-min)/(max-min)}%" class="${key==='nm'?'spectral':''}" ${o.locked?'disabled':''}>
  </div>`;
}
export function checkMarkup(label,action,value,disabled=false) {
  return `<label class="check-row"><span>${label}</span><input type="checkbox" aria-label="${label}" data-check="${action}" ${value?'checked':''} ${disabled?'disabled':''}></label>`;
}
export function choiceMarkup(key,values,active,disabled=false) {
  return `<div class="choice">${values.map(([v,label])=>`<button type="button" data-choice="${key}" data-value="${v}" class="${String(v)===String(active)?'active':''}" aria-pressed="${String(v)===String(active)}" ${disabled?'disabled':''}>${label}</button>`).join('')}</div>`;
}
function positionFields(o) {
  const pos=k=>numberInput(k,sliders[k][0],o[k],'',.1,...limits(o,k),'object',k.toUpperCase(),o.locked);
  return `<div class="inline-values">${pos('x')}${pos('y')}</div>${slider(o,'angle')}`;
}
export function materialId(o) {
  return materials.findIndex(([,n,d])=>o.index===n && o.disp===d);
}
function glassSettings(o) {
  const m=materialId(o);
  return `<section class="section">
    <div class="head-row"><h3>玻璃材质</h3>
      <select id="material" aria-label="玻璃材质" ${o.locked?'disabled':''}>
        ${materials.map(([label],i)=>`<option value="${i}" ${m===i?'selected':''}>${label}</option>`).join('')}
        <option value="-1" ${m===-1?'selected':''} disabled>自定义</option>
      </select>
    </div>
    <div class="chart"><canvas id="dispersion" aria-label="折射率随波长的变化"></canvas></div>
    ${slider(o,'index')}${slider(o,'disp')}
    </section>`;
}
function objectSection(o,scene) {
  let rest='',shape='';
  if(o.type!=='poly') shape+=slider(o,'size',sizeTitle[o.type]||'元件长度');
  if(o.type==='prism') shape+=slider(o,'apex');
  if(o.type==='lens'||o.type==='block') shape+=slider(o,'depth',o.type==='lens'?'最薄处厚度':'厚度');
  if(o.type==='arc'||o.type==='lens') shape+=slider(o,'curve');
  if(o.type==='poly') shape+=' <p class="note">拖动顶点修改轮廓。双击边线插入顶点，右键点顶点可移除。</p>';
  if(isGlass(o.type)) rest=glassSettings(o);
  if(o.type==='light') {
    rest=`<section class="section"><h3>光谱</h3>
      ${choiceMarkup('white',[[1,'白光'],[0,'单色光']],o.white?1:0,o.locked)}
      ${o.white?'<div class="chart"><canvas id="emission" aria-label="光源发射光谱"></canvas></div>':slider(o,'nm')}
      ${slider(o,'fan')}${slider(o,'power')}
    </section>`;
  }
  if(o.type==='light'){
    rest+=`<section class="section"><h3>偏振与相位</h3>${slider(o,'pol')}${slider(o,'phase')}
      ${checkMarkup('高斯光束','soft',o.soft,o.locked)}
      ${o.soft?slider(o,'z')+slider(o,'tilt')+'<p class="note">发光宽度为 6σ。面外参数参与逆向设计的面阵复算。</p>':''}</section>`;
  }
  if(o.type==='thin')shape+=slider(o,'focal');
  if(o.type==='slit')shape+=slider(o,'slits')+slider(o,'gap')+slider(o,'pitch')+
    '<p class="note">缝宽大于间距时，开口会连在一起。切到「波动」观察衍射。</p>';
  if(o.type==='polarizer')shape+=slider(o,'axis');
  if(o.type==='retarder')shape+=slider(o,'axis','快轴方向')+slider(o,'delay')+
    '<p class="note">90° 为四分之一波片，180° 为半波片。</p>';
  if(o.type==='sensor') {
    const hasCandidate=scene.objects.some(o=>!o.hidden && !o.locked && ['light','mirror','arc','splitter'].includes(o.type));
    rest=(o.target?`<section class="section"><h3>面阵复算 <small id="spotScore"></small></h3>
      <canvas id="spotRead" aria-label="根据光源和透镜重新计算的二维光斑"></canvas>
      <p class="note" id="spotLabel"></p>
      ${button('inverse','打开逆向设计','inverse',{show:true,cls:'secondary wide'})}</section>`:'')+`<section class="section"><h3>接收光谱 <small>390 – 720 nm</small></h3>
      <div class="metric"><strong id="readingPower">—</strong><small>接收占比</small></div>
      <div class="chart sensor-chart"><canvas id="spectrum" aria-label="按波长统计的接收能量"></canvas></div>
      <div class="data-list"><span>加权平均波长</span><b id="meanWave">—</b><span>峰值波长</span><b id="peakWave">—</b></div>
      ${checkMarkup('允许光线穿透','through',o.through,o.locked)}
      ${button('align','自动对光','align',{show:true,cls:'wide secondary',attr:hasCandidate&&!o.hidden?'':'disabled'})}
      ${button('csv','导出光谱 CSV','export',{show:true,cls:'wide',size:15,attr:o.hidden?'disabled':''})}
      </section>`;
  }
  if(o.type==='mirror' || o.type==='arc') rest=`<section class="section"><h3>反射涂层</h3>${slider(o,'eff')}</section>`;
  if(o.type==='filter') rest=`<section class="section"><h3>带通滤光</h3>${slider(o,'nm','中心波长')}${slider(o,'band')}${slider(o,'eff','峰值透射率')}</section>`;
  if(o.type==='splitter') rest=`<section class="section"><h3>能量分配</h3>${slider(o,'ratio')}<p class="note">其余能量沿入射方向继续透射。</p></section>`;
  if(o.type==='grating') rest=`<section class="section"><h3>透射光栅</h3>${slider(o,'lines')}${slider(o,'orders')}${slider(o,'zero')}
    <p class="note">除零级外，其余能量均分给允许传播的非零级次。</p></section>`;
  return `<section class="section"><div class="object-head">
    <span class="object-symbol">${icon(o.type,22)}</span><h2>${names[o.type]}</h2>
    <div class="object-actions">
    ${button('duplicate','复制  ·  Ctrl D','duplicate',{size:16})}
    ${button('lock',o.locked?'解锁':'锁定',o.locked?'lock':'unlock',{size:16,cls:o.locked?'active':''})}
    ${button('delete','删除  ·  Del','delete',{size:16,cls:'danger',attr:o.locked?'disabled':''})}
    </div></div>
    ${o.hidden?'<p class="note">这个元件已隐藏。可在元件列表中重新显示。</p>':''}
    ${positionFields(o)}${shape}
    </section>${rest}`;
}
export function objectName(objects,o) {
  const group=objects.filter(x=>x.type===o.type);
  return names[o.type]+(group.length>1?' '+(group.indexOf(o)+1):'');
}
export function layerRows(scene,selected) {
  return `<div class="layers-list">${scene.objects.map(o=>`
    <div class="layer-row ${selected===o.id?'selected':''} ${o.hidden?'is-hidden':''}" data-id="${o.id}">
    <button class="layer-main" data-item="select">${icon(o.type)}${objectName(scene.objects,o)}<small>${o.type==='light'?(o.white?'白光':o.nm+' nm'):o.type==='prism'?numberText(o.apex,.1)+'°':''}</small></button>
    <button class="icon-btn ${o.locked?'active':''}" data-item="lock" aria-label="${o.locked?'解锁':'锁定'}">${icon(o.locked?'lock':'unlock',15)}</button>
    <button class="icon-btn" data-item="visible" aria-label="${o.hidden?'显示':'隐藏'}">${icon(o.hidden?'hide':'eye',16)}</button></div>`).join('')}</div>`;
}
function sceneSection(scene,quality) {
  return `<section class="section"><h3>光场渲染</h3>
    ${slider(scene,'exposure',null,'scene')}${slider(scene,'bloom',null,'scene')}
    ${checkMarkup('菲涅耳反射','reflections',scene.reflections)}
    <p class="note">关闭后只保留玻璃界面的折射和全反射。</p>
  </section>
  <section class="section"><h3>采样质量</h3>
    ${choiceMarkup('quality',[[0,'快速'],[1,'均衡'],[2,'精细']],quality)}
    ${slider(scene,'depth',null,'scene')}
    <div class="data-list"><span>渲染后端</span><b id="backend"></b>
    <span>已发射光线</span><b id="rayNumber"></b><span>光路段数</span><b id="segments"></b>
    <span>截断能量占比</span><b id="cutoff"></b></div>
    <p class="note">截断来自追迹深度上限和极弱的分支。增大段数可保留更多反射细节。</p>
    ${button('defaults','恢复渲染默认值','reset',{show:true,cls:'wide secondary',size:16})}
  </section>`;
}
function probeSection(studio) {
  const {scene,probe}=studio, lights=scene.objects.filter(o=>o.type==='light' && !o.hidden);
  if(!lights.length) return '<section class="section"><h3>单光线追迹</h3><p class="note">请先放置或显示一个光源。</p></section>';
  return `<section class="section"><h3>单光线追迹</h3>
    <label class="line-row" style="margin-top:15px">起点
      <select id="probeLight" aria-label="追迹光源">${lights.map(l=>`<option value="${l.id}" ${l.id===probe.id?'selected':''}>${objectName(scene.objects,l)}</option>`).join('')}</select>
    </label>
    <div class="slider"><label class="control-label">束内位置<span id="probePos"></span></label>
      <input type="range" id="probeOffset" aria-label="束内位置" min="-50" max="50" value="${probe.offset*100}">
    </div>
    <p class="note">显示该波长的主路径。遇到分光镜跟随较强分支，遇到光栅优先显示一级。</p>
  </section><section class="section"><h3>路径记录 <small id="probeTotal"></small></h3><div id="probeLog"></div></section>`;
}

export function inspectorHTML(studio) {
  const {tab,scene,selected,quality}=studio;
  if(tab==='render')return sceneSection(scene,quality);
  if(tab==='properties'&&studio.mode==='probe')return probeSection(studio);
  const obj=scene.objects.find(o=>o.id===selected);
  if(tab==='layers')return `<section class="section"><h3>场景元件 <small>${scene.objects.length} / 48</small></h3>${layerRows(scene,selected)}
    <p class="note">点名称编辑属性，锁定元件可避免误触。隐藏的元件不参与追迹。</p>
    ${button('new','新建空白光路','plus',{show:true,cls:'secondary wide'})}</section>`;
  if(studio.mode==='wave')return studio.waves.panelHTML()+(obj?objectSection(obj,scene):'<section class="section">'+layerRows(scene,selected)+'</section>');
  if(obj) return objectSection(obj,scene);
  return `<section class="section">
    <h3>${escapeHTML(scene.name)}${button('rename','重命名','pen',{size:15})}</h3>
    <p class="note">点选画布上的元件来调整参数，也可以从下方列表中选择。</p>
    ${layerRows(scene,selected)}
    ${button('gallery','浏览场景库','gallery',{show:true,cls:'wide secondary'})}
  </section>${sceneSection(scene,quality)}`;
}
export function setRangeFill(el) {
  el.style.setProperty('--value',100*(Number(el.value)-Number(el.min))/(Number(el.max)-Number(el.min))+'%');
}
export function refreshValues(studio) {
  const o=studio.object;
  for(const el of $$('#panel input[data-key]')) {
    const obj=el.dataset.scope==='scene'?studio.scene:o;
    if(!obj || !Object.hasOwn(obj,el.dataset.key))continue;
    const value=obj[el.dataset.key];
    if(el!==document.activeElement || el.type==='range')el.value=numberText(value,+el.step);
    if(el.type==='range')setRangeFill(el);
  }
  if(o&&$('#material'))$('#material').value=materialId(o);
}
function graphContext(canvas) {
  const w=canvas.clientWidth,h=canvas.clientHeight,scale=Math.min(devicePixelRatio||1,2);
  if(w<10 || h<10) return null;
  const width=Math.round(w*scale),height=Math.round(h*scale);
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  const ctx=canvas.getContext('2d');ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,w,h);
  ctx.font='10.5px Consolas,monospace';ctx.lineJoin='round';
  return {ctx,w,h};
}
export function waveChart(canvas,o,reading=null) {
  const g=graphContext(canvas);
  if(!g)return;
  const {w,h,ctx}=g;
  const left=12,right=w-12,top=16,bottom=h-25;
  const gradient=ctx.createLinearGradient(left,0,right,0);
  const data=[],isIndex=o && isGlass(o.type);
  for(let i=0;i<BANDS;i++){
    const t=i/(BANDS-1),wl=MIN_NM+(MAX_NM-MIN_NM)*t;
    gradient.addColorStop(t,spectrumCSS(wl));
    data.push(isIndex?refractiveIndex(o,wl):reading?reading.bands[i]:o.type==='light'?1:0);
  }
  let lo=isIndex?Math.min(...data):0,hi=Math.max(...data);
  if(isIndex) {const mid=(lo+hi)/2,amp=Math.max(.005,(hi-lo)*.64);lo=mid-amp;hi=mid+amp;}
  if(hi===lo) hi=lo+1;
  if(!isIndex) hi*=1.14;
  const xy=(i,v)=>[left+(right-left)*i/(BANDS-1),bottom-(bottom-top)*(v-lo)/(hi-lo)];
  ctx.strokeStyle='#27313e';ctx.lineWidth=.7;
  for(let i=0;i<=3;i++){const y=top+(bottom-top)*i/3;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();}
  ctx.fillStyle=gradient;
  ctx.beginPath();ctx.moveTo(left,bottom);
  data.forEach((v,i)=>ctx.lineTo(...xy(i,v)));ctx.lineTo(right,bottom);ctx.closePath();
  ctx.globalAlpha=isIndex?.32:.62;ctx.fill();ctx.globalAlpha=1;
  ctx.beginPath(); data.forEach((v,i)=>ctx.lineTo(...xy(i,v)));ctx.strokeStyle=isIndex?'#e1f8ff':gradient;ctx.lineWidth=1.6;ctx.stroke();
  ctx.fillStyle=gradient;ctx.fillRect(left,bottom+2,right-left,2.2);
  ctx.fillStyle='#8c99ab';
  for(const [label,x,align] of [['390',left,'left'],['550',left+(right-left)*160/330,'center'],['720 nm',right,'right']]){
    ctx.textAlign=align;ctx.fillText(label,x,h-7);
  }
  if(isIndex){
    ctx.fillStyle='#a7bbd0';ctx.textAlign='right';
    ctx.fillText('n '+o.index.toFixed(3),right,top+4);
  }
}
export function updateMeters(studio) {
  const e=studio.engine,o=studio.object;
  if($('#backend')) {
    $('#backend').textContent=e.renderer.hardware?'WebGL 2':'CPU';
    $('#rayNumber').textContent=e.rays.toLocaleString('en-US');
    $('#segments').textContent=e.segments.toLocaleString('en-US');
    $('#cutoff').textContent=e.energy?(e.lost/e.energy*100).toFixed(2)+'%':'—';
  }
  if($('#spectrum')&&o) {
    const r=e.sensors.find(s=>s.id===o.id);
    const has=r&&r.energy>0;
    $('#readingPower').textContent=e.energy?((r?.energy||0)/e.energy*100).toFixed(2)+'%':'—';
    $('#meanWave').textContent=has?(r.weighted/r.energy).toFixed(1)+' nm':'—';
    const flat=has && Math.max(...r.bands)<r.energy/(BANDS-1)*1.04;
    $('#peakWave').textContent=flat?'近似均匀':has?(MIN_NM+r.bands.indexOf(Math.max(...r.bands))*(MAX_NM-MIN_NM)/(BANDS-1)).toFixed(0)+' nm':'—';
    waveChart($('#spectrum'),o,r);
  }
}
