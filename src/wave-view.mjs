import { clamp,WIDTH,HEIGHT } from './geometry.mjs';
import { rgbAt, spectrumCSS } from './optics.mjs';
import { waveSection, sectionCSV } from './diffraction.mjs';
import { LabTask } from './lab-task.mjs';
import { presets } from './scenes.mjs';
import { icon, button } from './icons.mjs';
import { $, $$ } from './shell.mjs';
import { setRangeFill, checkMarkup } from './inspector.mjs';
import { encodeCanvas, download } from './output.mjs';
import { toast } from './editor.mjs';
import { drawBase, drawInstrument } from './art.mjs';

function drawWavePixels(canvas,field,kind,gain){
  const {pixels,columns:w,rows:h,nm}=field;
  const rgb=rgbAt(nm),peak=Math.max(...rgb);
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(w,h),p=image.data;
  const color=rgb.map(v=>.042+.958*(v/peak)**.56);
  for(let x=0;x<w;x++)for(let y=0;y<h;y++){
    const from=(x*h+y)*4,to=(y*w+x)*4,s0=pixels[from];
    p[to+3]=255;
    if(s0<1e-12)continue;
    const v=s0*gain*1150;
    const b=1-Math.exp(-1.6*Math.pow(v,.60)),coat=Math.min(1,Math.log1p(v*.11)*.38);
    let r=color[0],g=color[1],blue=color[2];
    if(kind==='polar'){
      const q=pixels[from+1]/s0,u=pixels[from+2]/s0,c=pixels[from+3]/s0;
      r=.5-.36*q+.26*u+.48*c;g=.68+.28*q-.2*u-.32*c;blue=.78+.14*q+.29*u-.47*c;
    }
    const white=kind==='polar'?0:coat;
    p[to]=255*b*(r+(1-r)*white);p[to+1]=255*b*(g+(1-g)*white);p[to+2]=255*b*(blue+(1-blue)*white);
  }
  ctx.putImageData(image,0,0);
}
function drawWaveCut(canvas,result,section,span){
  if(!canvas||!canvas.clientWidth)return;
  const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(2,devicePixelRatio);
  canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
  const ctx=canvas.getContext('2d'),{profile}=section;
  const l=10,r=w-10,t=13,b=h-24;
  const offset=(HEIGHT-span)/2;
  ctx.scale(d,d);
  ctx.lineWidth=.7;ctx.strokeStyle='#283442';
  for(let i=0;i<=4;i++){
    const y=t+(b-t)*i/4;
    ctx.beginPath();ctx.moveTo(l,y);ctx.lineTo(r,y);ctx.stroke();
  }
  const line=new Path2D();let peak=0;
  const rows=result.rows,step=HEIGHT/rows;
  for(let j=0;j<rows;j++){
    const y=(j+.5)*step;
    if(y>=offset&&y<offset+span)peak=Math.max(peak,profile[j*4]);
  }
  let started=false;
  for(let j=0;j<rows;j++){
    const p=((j+.5)*step-offset)/span;
    if(p<0||p>1)continue;
    const x=l+p*(r-l),y=b-(b-t)*profile[j*4]/Math.max(peak,1e-12);
    if(!started){line.moveTo(x,y);started=true;}else line.lineTo(x,y);
  }
  const color=spectrumCSS(result.nm);
  ctx.lineWidth=1.4;ctx.strokeStyle=color;ctx.stroke(line);
  line.lineTo(r,b);line.lineTo(l,b);line.closePath();
  const gradient=ctx.createLinearGradient(0,t,0,b);
  gradient.addColorStop(0,color);gradient.addColorStop(1,'transparent');ctx.fillStyle=gradient;ctx.globalAlpha=.38;ctx.fill(line);
  ctx.globalAlpha=1;ctx.font='11px Consolas,monospace';ctx.fillStyle='#94a6b9';
  for(const [n,x,align] of [[offset,l,'left'],['Y / µm',w/2,'center'],[offset+span,r,'right']]){
    ctx.textAlign=align;ctx.fillText(n,x,h-7);
  }
}

export class WaveView {
  constructor(st){
    this.st=st;this.task=new LabTask();this.nm=550;this.pos=1490;this.gain=1;
    this.kind='intensity';this.rays=false;this.span=1000;this.detail=false;
    this.map=$('#fieldMap');this.access=$('#waveAccess');
    this.access.innerHTML=`<div class="status"><i></i><span id="propStatus" aria-live="polite"></span></div>
      <div class="wave-examples">${presets.map((p,i)=>p.wave?`<button data-experiment="${i}">${p.name}</button>`:'').join('')}</div>`;
    this.access.onclick=e=>{
      const b=e.target.closest('[data-experiment]');if(b)this.st.preset(+b.dataset.experiment);
    };
    $('#root').addEventListener('input',e=>{
      const {id,value}=e.target;
      if(id==='waveCut'){this.linked=false;this.pos=+value;this.read();}
      if(id==='waveColour'){this.nm=+value;this.schedule();this.read();}
      if(id==='waveGain'){this.gain=2**(+value/10);this.drawMap();this.read();}
    });
    $('#root').addEventListener('change',e=>{
      const {id,value,checked}=e.target;
      if(id==='propMode'){this.kind=value;this.drawMap();this.read();}
      if(id==='cutSpan'){this.span=+value;this.read();}
      if(e.target.dataset.check==='rays'){this.rays=checked;this.overlay();}
      if(e.target.dataset.check==='detail'){this.detail=checked;this.schedule();}
    });
  }
  get active(){return this.st.mode==='wave';}
  get lamps(){return this.st.scene.objects.filter(o=>o.type==='light'&&!o.hidden);}
  open(){
    const lamps=this.lamps;
    this.nm=lamps.find(o=>!o.white)?.nm||550;
    this.span=this.st.scene.objects.some(o=>o.type==='slit'&&!o.hidden)?360:1000;
    const detector=this.st.scene.objects.find(o=>!o.hidden&&o.type==='sensor');
    this.pos=this.clipX(detector?.x??1450);this.linked=!!detector;
    this.access.hidden=false;this.map.hidden=false;
    document.body.classList.add('in-wave');this.overlay();
    this.st.tab='properties';
    const bar=$('#modebar');bar.hidden=false;
    bar.innerHTML=`<select id="propMode" aria-label="波场显示">
      <option value="intensity">光强</option><option value="polar">偏振</option></select>
      <label>截面<input type="range" aria-label="截面位置" min="0" max="1598" step="2" id="waveCut"></label>
      <b id="cutLabel"></b><button data-action="followSensor" class="icon-btn" aria-label="跟随探测屏" data-tip="跟随探测屏">${icon('cross',17)}</button>`;
    $('#propMode').value=this.kind;
  }
  // Read immediately upstream of an opaque screen, never in its shadow.
  clipX(value){return clamp(Math.floor(value/2)*2,0,1598);}
  leave(){
    this.task.cancel();clearTimeout(this.timer);this.result=null;
    this.map.hidden=true;this.access.hidden=true;
    document.body.classList.remove('in-wave');$('#light').style.opacity='';
  }
  overlay(){$('#light').style.opacity=this.rays?'.45':'0';}
  panelHTML(){
    const lines=[...new Set(this.lamps.filter(o=>!o.white).map(o=>o.nm))];
    const broadband=this.lamps.some(o=>o.white);
    return `<section class="section wave-section">
      <h3>波动光学 ${button('waveHelp','波动模型与单位','help',{size:16})}</h3>
      <div class="line-row"><span>观察波长</span><b id="waveColourText"></b></div>
      ${broadband?'<input class="spectral" id="waveColour" type="range" min="390" max="720" aria-label="观察波长">':''}
      ${lines.length>1||lines.length&&broadband?`<div class="wave-lines">${lines.map(n=>`<button data-action="line" data-nm="${n}">${n} nm</button>`).join('')}</div>`:''}
      <div class="wave-gain"><label for="waveGain">增益</label><input id="waveGain" type="range" min="-45" max="50" value="${Math.round(10*Math.log2(this.gain))}"><b id="waveGainText"></b></div>
      <div class="line-row"><span>截面光强</span><select aria-label="截面查看范围" id="cutSpan">${[[1000,'全幅'],[360,'中央 360 µm'],[120,'中央 120 µm']].map(([n,s])=>`<option value="${n}" ${n===this.span?'selected':''}>${s}</option>`).join('')}</select></div>
      <div class="chart"><canvas id="cutGraph" aria-label="沿纵坐标的波动光强曲线"></canvas></div>
      <div class="data-list">
        <span>截面总功率</span><b id="wavePower">—</b>
        <span>线偏振度</span><b id="waveLinear">—</b>
        <span>圆偏振分量 S₃ / S₀</span><b id="waveCircular">—</b>
      </div>
      <p id="polarLegend" class="note" hidden>青蓝和紫红表示不同线偏振方向。橙色和蓝色表示相反的旋向。亮度反映光强。</p>
      <div class="wave-checks">${checkMarkup('叠加光线','rays',this.rays)}${checkMarkup('精细采样','detail',this.detail)}</div>
      <p id="propNote" class="note"></p>
      <div class="wave-buttons">${button('cutCsv','截面 CSV','line',{show:true,size:15,cls:'secondary'})}${button('wavePng','波场 PNG','export',{show:true,size:15,cls:'secondary'})}</div>
      </section>`;
  }
  status(label,busy=false){
    this.message=label;
    $('#propStatus').textContent=label;
    $('#propStatus').parentElement.classList.toggle('busy',busy);
  }
  schedule(){
    if(!this.active)return;
    const lamps=this.lamps;
    if(!lamps.some(o=>o.white||o.nm===this.nm)&&lamps.length)this.nm=lamps[0].nm;
    const sensor=this.st.scene.objects.find(o=>o.type==='sensor'&&!o.hidden);
    if(this.linked&&sensor)this.pos=this.clipX(sensor.x);
    if(!sensor)this.linked=false;
    for(const b of $$('[data-experiment]'))this.st.activate(b,presets[+b.dataset.experiment].name===this.st.scene.name);
    clearTimeout(this.timer);this.task.cancel();this.result=null;this.error='';
    this.map.style.opacity='.2';this.status('正在计算波场',true);this.read();
    this.timer=setTimeout(()=>{
      if(!this.active)return;
      const scene=structuredClone(this.st.scene);
      const options=this.detail?{n:8192,rows:1000,columns:1600}:{};
      this.task.begin({kind:'wave',scene,nm:this.nm,options},result=>{
        this.result=result;
        this.status(this.nm+' nm · '+(this.detail?'0.25':'0.5')+' µm 采样');
        this.drawMap();this.read();
      },err=>{
        this.error=err;this.map.width=1;this.status(err);this.read();
      },p=>this.status('波场计算 · '+Math.round(100*p)+'%',true));
    },100);
  }
  drawMap(){
    if(!this.result)return;
    drawWavePixels(this.map,this.result,this.kind,this.gain);
    this.map.style.opacity='1';
  }
  read(){
    if(!this.active||!$('#waveCut'))return;
    $('#waveCut').value=this.pos;setRangeFill($('#waveCut'));
    $('#cutLabel').textContent=this.pos+' µm';
    const follow=$('[data-action="followSensor"]');
    this.st.activate(follow,this.linked);follow.disabled=!this.st.scene.objects.some(o=>o.type==='sensor'&&!o.hidden);
    this.st.table.draw();
    if($('#mobileGraph').clientWidth){
      if(this.result){
        const cut=waveSection(this.result,this.pos);
        drawWaveCut($('#mobileGraph'),this.result,cut,this.span);
        $('#mobilePower').textContent='X '+cut.x+' µm · '+cut.total[0].toPrecision(3);
      }else{
        $('#mobileGraph').width=1;$('#mobilePower').textContent='—';
      }
    }
    if(!$('#cutGraph'))return;
    $('#waveColourText').textContent=this.nm+' nm';
    $('#waveColourText').style.color=spectrumCSS(this.nm);
    if($('#waveColour'))$('#waveColour').value=this.nm;
    setRangeFill($('#waveGain'));$('#waveGainText').textContent=this.gain.toFixed(this.gain<10?2:1)+'×';
    $('#polarLegend').hidden=this.kind!=='polar';
    const can=!!this.result;
    for(const b of $$('.wave-buttons button'))b.disabled=!can;
    const note=$('#propNote');
    if(!can){
      note.textContent=this.error||'正在求解当前光路…';
      for(const id of ['wavePower','waveLinear','waveCircular'])$('#'+id).textContent='—';
      $('#cutGraph').width=1;return;
    }
    const section=waveSection(this.result,this.pos);
    drawWaveCut($('#cutGraph'),this.result,section,this.span);
    const [I,Q,U,V]=section.total;
    $('#wavePower').textContent=I<1e-9?'0':I.toPrecision(4);
    $('#waveLinear').textContent=I>1e-9?(100*Math.hypot(Q,U)/I).toFixed(1)+'%':'—';
    $('#waveCircular').textContent=I>1e-9?(V/I).toFixed(3):'—';
    note.textContent=this.result.warnings.length?this.result.warnings.join('。')+'。':'沿 X 正向传播。截面功率按全幅积分，纵轴为相对光强。';
  }
  action(key,buttonEl){
    if(key==='waveHelp'){
      this.st.dialogs.modal('波动光学','wave',`
        <h3>先看一次偏振擦除</h3><p class="note">选「偏振擦除」。两条缝的偏振方向互相垂直，检偏片选出共同分量，屏上产生明暗条纹。把检偏片的透光轴调到 0°，条纹消失。调到 −45°，原来的暗纹变亮。</p>
        <h3>测量截面</h3><p class="note">拖动下方截面滑块，虚线跟随横坐标。准星会重新跟随第一块探测屏。曲线按峰值缩放，增益仅影响显示。CSV 包含每个像素的 S₀、S₁、S₂、S₃，偏振度由全幅积分得到。</p>
        <h3>波场与射线共用一套光路</h3><p class="note">每个工作台单位按 1 µm 计算。光源在各自发射面定义相位，选定波长的光源彼此相干。采用双分量角谱法和理想琼斯矩阵。狭缝、薄透镜和波片作为薄元件。精细采样的纵向间距为 0.25 µm。</p>
        <p class="note">波场只沿 X 正向推进。倾斜薄片投影到其中心截面，玻璃分层累积相位，忽略界面反射和大角度矢量耦合。反射支路可用「叠加光线」查看。几何探测屏的光谱与波场单色截面分开统计。</p>`,'medium');
    }else if(key==='followSensor'){
      const det=this.st.scene.objects.find(o=>o.type==='sensor'&&!o.hidden);
      if(det){this.linked=true;this.pos=this.clipX(det.x);this.read();}
    }else if(key==='line'){this.nm=+buttonEl.dataset.nm;this.schedule();}
    else if(key==='cutCsv'&&this.result)download(new Blob([sectionCSV(this.result,this.pos)],{type:'text/csv'}),this.st.scene.name+'-截面-'+this.pos+'um','.csv');
    else if(key==='wavePng'||key==='export')this.save();
  }
  async save(){
    if(!this.result){toast(this.error||'请等波场计算完成');return;}
    const out=document.createElement('canvas'),ctx=out.getContext('2d');
    out.width=WIDTH;out.height=HEIGHT;
    drawBase(ctx);
    for(const o of this.st.scene.objects)if(!o.hidden)drawInstrument(ctx,o);
    ctx.globalCompositeOperation='screen';ctx.drawImage(this.map,0,0,WIDTH,HEIGHT);
    const name=this.st.scene.name+'-波场-'+this.nm+'nm';
    try{download(await encodeCanvas(out,'image/png'),name,'.png');}
    catch(e){toast(e.message,true);}
  }
}
