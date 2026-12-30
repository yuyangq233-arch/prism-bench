import { WIDTH, HEIGHT, MAX_OBJECTS, MAX_GLASS, isGlass, clamp, validPolygon } from './geometry.mjs';
import { traceProbe } from './optics.mjs';
import { make, sceneOf, presets, validate, names, duplicate, materials } from './scenes.mjs';
import { icon, button } from './icons.mjs';
import { $, $$, installShell, extras, toolLabels } from './shell.mjs';
import { BeamEngine } from './engine.mjs';
import { Worktable } from './view.mjs';
import { inspectorHTML, refreshValues, setRangeFill, waveChart, updateMeters } from './inspector.mjs';
import { connectInput } from './input.mjs';
import { Dialogs } from './dialogs.mjs';
import { WaveView } from './wave-view.mjs';
import { InverseView, showSpotReading } from './inverse-view.mjs';
import { Darkroom } from './darkroom.mjs';

export const STORAGE='prism-bench:v1:draft';
export const prefStorage='prism-bench:v1:preferences';
export function toast(text,warn=false) {
  const el=$('#toast');
  clearTimeout(toast.timer);
  el.textContent=text;el.className=warn?'show warn':'show';
  toast.timer=setTimeout(()=>el.className='',warn?5000:2600);
}
function loadDraft(){
  try {
    const data=JSON.parse(localStorage.getItem(STORAGE));
    if(data?.scene)return {scene:validate(data.scene),selected:data.selected};
  }catch {}
  return {scene:presets[0].create(),selected:presets[0].select};
}
const probeKinds={thin:'会聚',slit:'狭缝板',polarizer:'偏振投影',retarder:'相位延迟',refract:'折射',total:'全反射',mirror:'平面反射',arc:'曲面反射',stop:'遮挡',sensor:'到达探测屏',grating:'光栅',splitter:'分光镜',filter:'滤光片'};
export class Studio {
  constructor(){
    installShell();
    const {scene,selected}=loadDraft();
    this.scene=scene;this.selected=scene.objects[selected]?.id||null;
    this.mode='field';this.tool='select';this.tab='properties';this.quality=1;
    this.grid=true;this.snap=false;this.clean=false;this.mark=false;
    this.probe={id:null,offset:0,nm:550};this.path=[];
    this.pulse={time:0,max:2400,playing:false,rate:1};
    this.past=[];this.future=[];this.draft=[];this.hover=null;this.drag=null;
    this.edit=null;this.ghost=null;this.pointer=null;this.space=false;
    try{
      const p=JSON.parse(localStorage.getItem(prefStorage));
      if(typeof p?.grid==='boolean')this.grid=p.grid;
      if(typeof p?.snap==='boolean')this.snap=p.snap;
      if([0,1,2].includes(p?.quality))this.quality=p.quality;
    }catch{}
    this.engine=new BeamEngine({mount:$('#light'),update:e=>this.progress(e),warning:toast,
      software:location.hash==='#cpu'});
    this.table=new Worktable(this);
    this.dialogs=new Dialogs(this);
    this.waves=new WaveView(this);
    this.inverse=new InverseView(this);
    this.table.resize();
    this.resetEngine();this.panel();this.sync();
    connectInput(this);this.dialogs.connect();
    this.lastResize=this.table.w+'x'+this.table.h;
    this.observer=new ResizeObserver(()=>{
      if(this.mode==='holo')return;
      const hash=this.table.frame.clientWidth+'x'+this.table.frame.clientHeight+'@'+devicePixelRatio;
      if(this.lastResize===hash)return;
      this.lastResize=hash;
      if(this.table.resize())this.resetEngine();
      this.paintCharts();
    });
    this.observer.observe(this.table.frame);
    window.addEventListener('pagehide',()=>this.save());
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)this.save();
      this.tickPulse();
    });
    this.save();
  }
  get object(){return this.scene.objects.find(o=>o.id===this.selected);}
  get mobile(){return matchMedia('(max-width:950px)').matches;}
  snapshot(){return {scene:structuredClone(this.scene),id:this.selected};}
  begin() {if(!this.edit)this.edit=this.snapshot();}
  commit(){
    if(!this.edit)return;
    const before=this.edit;this.edit=null;
    if(JSON.stringify(before.scene)===JSON.stringify(this.scene))return;
    this.past.push(before);
    if(this.past.length>100)this.past.shift();
    this.future=[];this.save();this.sync();
  }
  modify(change,{retrace=true,rebuild=true}={}) {
    this.commit();this.begin();
    change();
    this.commit();
    if(retrace)this.resetEngine();
    this.table.paint();
    if(rebuild)this.panel();
    this.sync();
  }
  undo(redo=false) {
    if(this.drag)return;
    this.commit();
    const src=redo?this.future:this.past,dst=redo?this.past:this.future;
    if(!src.length)return;
    dst.push(this.snapshot());
    const old=src.pop();
    this.scene=old.scene;this.selected=old.id;
    this.mark=!!this.object;
    this.setTool('select');
    this.save();this.resetEngine();this.table.paint();this.panel();this.sync();
  }
  save(){
    try {
      localStorage.setItem(STORAGE,JSON.stringify({scene:this.scene,selected:this.scene.objects.indexOf(this.object)}));
      localStorage.setItem(prefStorage,JSON.stringify({grid:this.grid,snap:this.snap,quality:this.quality}));
    }catch {$('#saveStatus').textContent='请在「项目」中另存到本机';}
  }
  switchScene(scene,index=-1,mode='field') {
    this.commit();this.begin();
    this.scene=scene;this.selected=scene.objects[index]?.id||null;
    this.mark=false;this.tab='properties';this.hover=null;this.probe.id=null;
    this.setTool('select');this.table.fit();
    this.setMode(mode,true);
    this.commit();this.save();
    document.body.classList.remove('drawer');
  }
  preset(index){
    const p=presets[index];if(!p)return;
    this.switchScene(p.create(),p.select,p.wave?'wave':'field');
  }
  resetEngine(){
    if(this.mode==='wave')this.waves.schedule();
    this.engine.pulse=this.mode==='pulse'?this.pulse.time:-1;
    this.engine.reset(this.scene,this.quality);
    this.refreshProbe();
    this.progress(this.engine);
  }
  progress(e) {
    if(e.done) {
      if(this.pulse.max!==e.extent && e.rays){
        const p=this.pulse;p.time=p.time/p.max*e.extent;p.max=e.extent;
        if(this.mode==='pulse'){
          $('#pulseTime').max=p.max;this.pulseDisplay();e.pulse=p.time;e.present();
        }
      }
      $('#status').textContent=e.rays?e.rays.toLocaleString('en-US')+' 条光线':'无可见光源';
    } else $('#status').textContent='追迹中 · '+e.rays.toLocaleString('en-US');
    $('.status').classList.toggle('busy',!e.done);
    if(e.done || e.samples && performance.now()-(this.meterTime||0)>130) {
      this.meterTime=performance.now();
      updateMeters(this);
      if(e.sensors.length)this.table.paint();
    }
  }
  sync(){
    if(this.mode==='holo') {this.room?.sync();return;}
    $('#sceneName').textContent=this.scene.name;
    document.title=this.scene.name+' · 折光台';
    $('#layerCount').textContent=this.scene.objects.length;
    $$('[data-mode]').forEach(b=>this.activate(b,b.dataset.mode===this.mode));
    $$('.tool').forEach(b=>this.activate(b,b.dataset.tool===this.tool || b.dataset.tool==='more'&&extras.includes(this.tool)));
    $$('[data-tab]').forEach(b=>this.activate(b,b.dataset.tab===this.tab));
    for(const k of ['grid','snap'])this.activate($('[data-action="'+k+'"]'),this[k]);
    $('[data-action="undo"]').disabled=!this.past.length;
    $('[data-action="redo"]').disabled=!this.future.length;
    $('#viewport').dataset.active=this.space?'pan':this.tool==='select'?'select':'add';
    $('#empty').hidden=!!this.scene.objects.length||this.tool!=='select'||this.clean;
    $('#hint').hidden=this.tool==='select';
    $('#hint').textContent=this.tool==='poly'?'逐点绘制轮廓 · 点起点闭合 · Esc 取消':this.tool==='select'?'':'点画布放置'+names[this.tool]+' · Esc 取消';
    $('.stage-help').hidden=this.tool!=='select'||!!this.drag;
    $('button[data-action="clean"]').dataset.tip=this.clean?'退出沉浸  ·  Esc':'沉浸模式  ·  H';
    this.quickPanel();
  }
  quickPanel(){
    if(!this.table?.portrait || this.mode==='holo')return;
    this.dialogs.quickGallery();
    const q=$('#quickEdit'),o=this.object;
    q.hidden=!o||this.mode!=='field'||this.tool!=='select';
    if(q.hidden)return;
    if(q.dataset.id!==o.id || q.dataset.type!==o.type){
      q.dataset.id=o.id;q.dataset.type=o.type;
      q.innerHTML=`<div class="quick-row"><button data-action="panel">${icon(o.type,17)}${names[o.type]}${icon('right',13)}</button>
        <label for="quickAngle">旋转 <b></b></label></div>
        <input id="quickAngle" aria-label="快速旋转" type="range" min="-180" max="180" step=".1" data-scope="object" data-key="angle">`;
    }
    const input=q.querySelector('input');
    input.disabled=o.locked;
    input.value=o.angle;setRangeFill(input);
    q.querySelector('b').textContent=o.angle.toFixed(1)+'°';
  }
  activate(el,on) {
    el.classList.toggle('active',on);
    el.setAttribute('aria-pressed',String(on));
  }
  panel(preserve=false) {
    const el=$('#panel'),y=preserve?el.scrollTop:0;
    el.innerHTML=inspectorHTML(this);el.scrollTop=y;
    this.paintCharts();this.refreshProbe();this.sync();
  }
  paintCharts(){
    if($('#dispersion')&&this.object)waveChart($('#dispersion'),this.object);
    if($('#emission')&&this.object)waveChart($('#emission'),this.object);
    updateMeters(this);
    if(this.mode==='wave')this.waves.read();
    if($('#spotRead'))showSpotReading(this.scene);
  }
  select(id,mark=true,tab=true){
    this.commit();
    const changed=this.selected!==id;
    this.selected=id;this.mark=mark&&!!id;
    if(tab&&id&&this.tab!=='properties')this.tab='properties';
    if(this.mode==='probe'&&this.object?.type==='light')this.probe.id=id;
    this.panel(!changed);this.table.draw();
  }
  setTool(type) {
    this.tool=type;this.ghost=null;this.draft=[];this.hover=null;
    if(type!=='select'&&type!=='poly')this.ghost=make(type,800,500);
    if(type!=='select')document.body.classList.remove('drawer');
    this.table.overlay.style.cursor='';
    this.sync();this.table.draw();
  }
  allowAdd(type) {
    if(this.scene.objects.length>=MAX_OBJECTS) {toast('当前光路最多容纳 48 个元件',true);return false;}
    if(isGlass(type)&&this.scene.objects.filter(o=>isGlass(o.type)).length>=MAX_GLASS){
      toast('当前光路最多容纳 24 件玻璃',true);return false;
    }
    return true;
  }
  addObject(o,repeat=false) {
    if(!this.allowAdd(o.type))return;
    if(!repeat)this.setTool('select');
    this.modify(()=>{
      this.scene.objects.push(o);this.selected=o.id;this.mark=true;this.tab='properties';
    });
  }
  closePolygon(){
    if(!validPolygon(this.draft)){toast('至少需要三个顶点，请检查边线是否交叉',true);return;}
    const x=this.draft.reduce((s,p)=>s+p[0],0)/this.draft.length;
    const y=this.draft.reduce((s,p)=>s+p[1],0)/this.draft.length;
    this.addObject(make('poly',x,y,{points:this.draft.map(p=>[p[0]-x,p[1]-y])}));
  }
  adjustObject(){
    this.mark=true;
    this.resetEngine();
    this.table.paint();refreshValues(this);this.paintCharts();this.quickPanel();
  }
  applyParam(el,finish=false){
    const obj=el.dataset.scope==='scene'?this.scene:this.object;
    const key=el.dataset.key;if(!obj || obj.locked || !key)return;
    let value=el.valueAsNumber;
    if(!Number.isFinite(value)) {if(finish)el.value=obj[key];return;}
    if(!finish && (value<+el.min||value>+el.max))return;
    const step=+el.step;
    value=clamp(Number((Math.round(value/step)*step).toFixed(6)),+el.min,+el.max);
    if(finish)el.value=value;
    if(obj[key]===value)return;
    this.begin();obj[key]=value;
    if(key==='bloom'||key==='exposure') {this.engine.present();refreshValues(this);}
    else this.adjustObject();
  }
  setMode(mode,force=false) {
    if(mode==='inverse'){
      this.commit();this.inverse.open();return;
    }
    if(this.mode===mode&&!force)return;
    if(this.mode==='wave')this.waves.leave();
    if(mode==='holo'){
      this.commit();this.setTool('select');
      this.pulse.playing=false;cancelAnimationFrame(this.pulseFrame);
      this.room ||= new Darkroom(this);
      this.mode=mode;this.room.open();
      return;
    }
    if(this.mode==='holo')this.room.leave();
    this.mode=mode;this.mark=false;
    if(mode==='probe') {
      this.tab='properties';
      if(this.object?.type==='light')this.probe.id=this.selected;
    }
    if(mode==='pulse') {
      this.pulse.time=0;this.pulse.playing=!matchMedia('(prefers-reduced-motion: reduce)').matches;
      if(!this.pulse.playing)this.pulse.time=850;
    } else this.pulse.playing=false;
    this.modeBar();this.resetEngine();this.panel();this.table.paint();
    this.tickPulse();
  }
  modeBar(){
    const bar=$('#modebar');
    if(this.mode==='wave'){this.waves.open();return;}
    bar.hidden=this.mode==='field';
    if(this.mode==='probe'){
      bar.innerHTML=`<label>波长<input aria-label="追迹波长" id="probeWave" class="spectral" type="range" min="390" max="720" step="1" value="${this.probe.nm}"></label><b id="probeValue">${this.probe.nm} nm</b>`;
    } else if(this.mode==='pulse') {
      const p=this.pulse;
      bar.innerHTML=`${button('play',p.playing?'暂停':'播放',p.playing?'pause':'play',{size:15,cls:'primary'})}
        <label><span class="hint-label">光程</span><input type="range" id="pulseTime" aria-label="脉冲光程" min="0" max="${p.max}" value="${Math.round(p.time)}"></label>
        <b id="pulseValue"></b><select id="pulseSpeed" aria-label="传播速度">${[.25,.5,1,2].map(v=>`<option value="${v}" ${v===p.rate?'selected':''}>${v}×</option>`).join('')}</select>`;
      this.pulseDisplay();
    }else bar.replaceChildren();
  }
  refreshProbe() {
    if(this.mode!=='probe')return;
    const p=this.probe,lights=this.engine.geo.lights;
    const chosen=lights.find(l=>l.o.id===p.id)?.o||lights[0]?.o;
    p.id=chosen?.id;
    if(chosen&&!chosen.white)p.nm=chosen.nm;
    this.path=traceProbe(this.engine.geo,p.id,p.nm,p.offset);
    if($('#probeWave')){
      $('#probeWave').value=p.nm;$('#probeWave').disabled=!chosen||!chosen.white;
      $('#probeValue').textContent=p.nm+' nm';setRangeFill($('#probeWave'));
    }
    if($('#probeLog')) {
      const total=this.path.at(-1)?.nextOpl||0;
      $('#probeTotal').textContent='光程 '+Math.round(total);
      $('#probePos').textContent=Math.round(p.offset*100)+'%';
      setRangeFill($('#probeOffset'));
      $('#probeLog').innerHTML=this.path.filter(e=>e.kind!=='exit').map((e,i)=>{
        const o=this.scene.objects.find(obj=>obj.id===e.id);
        let sub='';
        if(e.kind==='refract')sub=e.incidence.toFixed(2)+'° → '+e.refraction.toFixed(2)+'°';
        else if(e.transmission!==undefined)sub='通过 '+(e.transmission*100).toFixed(1)+'%';
        else if(e.kind==='grating')sub=e.order+' 级';
        else if(e.incidence!==undefined)sub='入射 '+e.incidence.toFixed(2)+'°';
        else sub='光程 '+Math.round(e.nextOpl);
        return `<div class="probe-event"><i>${i+1}</i><div><b>${names[o?.type]||''} · ${probeKinds[e.kind]||''}</b><small>${sub}</small></div></div>`;
      }).join('')||'<p class="note">光线没有打到元件。可调整束内位置或移动光源。</p>';
    }
    this.table.draw();
  }
  pulseDisplay(){
    if(!$('#pulseTime'))return;
    const p=this.pulse;$('#pulseTime').value=Math.round(p.time);
    setRangeFill($('#pulseTime'));
    $('#pulseValue').textContent=String(Math.round(p.time)).padStart(4,'0');
  }
  tickPulse(){
    cancelAnimationFrame(this.pulseFrame);
    if(this.mode!=='pulse'||!this.pulse.playing||document.hidden||$('#dialog').open)return;
    let t=performance.now();
    const next=now=>{
      const p=this.pulse;
      if(this.mode!=='pulse'||!p.playing||document.hidden||$('#dialog').open)return;
      this.pulseFrame=requestAnimationFrame(next);
      const dt=now-t;
      if(dt<(this.engine.renderer.hardware?29:68))return;
      p.time=(p.time+Math.min(150,dt)*p.max*p.rate/4000)%p.max;t=now;
      this.engine.pulse=p.time;this.engine.present();this.pulseDisplay();
    };
    this.pulseFrame=requestAnimationFrame(next);
  }
  toggleClean(set=!this.clean){
    this.clean=set;this.mark=false;this.hover=null;this.setTool('select');
    document.body.classList.toggle('clean',set);document.body.classList.remove('drawer');
    if(set)toast('按 Esc 或 H 退出沉浸模式');
    this.table.fit();this.table.paint();this.sync();
  }
  action(key,el){
    if(key==='inverse'){this.setMode('inverse');return;}
    if(this.mode==='holo'){this.room.action(key);return;}
    if(this.mode==='wave' && ['wavePng','export','cutCsv','line','waveHelp','followSensor'].includes(key)){
      this.waves.action(key,el);return;
    }
    const o=this.object,view=this.table;
    switch(key) {
      case 'undo':this.undo();break;
      case 'redo':this.undo(true);break;
      case 'new':this.switchScene(sceneOf('未命名光路',[]));break;
      case 'delete':
        if(o&&!o.locked)this.modify(()=>{
          this.scene.objects=this.scene.objects.filter(x=>x!==o);
          this.selected=null;this.mark=false;this.hover=null;
        });break;
      case 'duplicate':if(o)this.addObject(duplicate(o));break;
      case 'lock':if(o)this.modify(()=>{o.locked=!o.locked;},{retrace:false});break;
      case 'zoomIn':view.zoomTo(view.zoom*1.25);break;
      case 'zoomOut':view.zoomTo(view.zoom/1.25);break;
      case 'fit':view.fit();break;
      case 'grid':case 'snap':this[key]=!this[key];view.paint();this.sync();this.save();break;
      case 'clean':this.toggleClean();break;
      case 'panel':
        document.body.classList.toggle('drawer');this.paintCharts();break;
      case 'play':
        this.pulse.playing=!this.pulse.playing;this.modeBar();this.tickPulse();break;
      case 'defaults':
        this.quality=1;
        this.modify(()=>Object.assign(this.scene,{depth:28,reflections:true,exposure:1,bloom:.85}));break;
      default: this.dialogs.action(key,el);
    }
  }
}
