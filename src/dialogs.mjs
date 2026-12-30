import { names, presets, validate } from './scenes.mjs';
import { $, $$, extras } from './shell.mjs';
import { icon, button, escapeHTML } from './icons.mjs';
import { objectName, choiceMarkup, checkMarkup } from './inspector.mjs';
import { solveAlignment } from './solver.mjs';
import { compose } from './art.mjs';
import { traceBatch, compileScene, STRIDE } from './optics.mjs';
import { createRenderer } from './render.mjs';
import { download, spectrumCSV, renderPNG, renderAnimation } from './output.mjs';
import { toast } from './editor.mjs';
import { clamp } from './geometry.mjs';

function menuEntry(cmd,label,glyph,key='') {
  return `<button data-action="${cmd}">${icon(glyph,17)}${label}${key?'<kbd>'+key+'</kbd>':''}</button>`;
}
function thumb(canvas,index) {
  const scene=presets[index].create(),g=compileScene(scene);
  const samples=scene.objects.length>10?240:1600;
  const data=new Float32Array(46080*STRIDE);
  const res=traceBatch(g,0,samples,data);
  const render=createRenderer(true);
  canvas.width=320;canvas.height=200;render.resize(320,200);
  render.draw(data.subarray(0,res.offset));
  render.show(samples,scene.exposure,scene.bloom);
  compose(canvas.getContext('2d'),scene,render.canvas,res.sensors);
  render.dispose();
}
function drawScan(canvas,result) {
  const w=canvas.clientWidth,h=canvas.clientHeight,ratio=Math.min(devicePixelRatio,2);
  canvas.width=w*ratio;canvas.height=h*ratio;
  const ctx=canvas.getContext('2d');
  ctx.scale(ratio,ratio);
  const t=20,b=h-26,l=38,r=w-20;
  ctx.font='11px Consolas,monospace';ctx.textAlign='right';
  const {line,span,best}=result;
  const max=Math.max(.01,...line.map(p=>p.power),best.power)*1.05;
  const x=d=>l+(d+span)/(span*2)*(r-l),y=p=>b-(b-t)*p/max;
  ctx.lineWidth=1;ctx.strokeStyle='#2b333f';ctx.fillStyle='#99a8bc';
  for(let i=0;i<=2;i++){
    const v=i*max/2;
    ctx.beginPath();ctx.moveTo(l,y(v));ctx.lineTo(r,y(v));ctx.stroke();
    ctx.fillText(Math.round(v*100)+'%',l-5,y(v)+3);
  }
  ctx.textAlign='center';
  for(const d of [-span,0,span])ctx.fillText((d>0?'+':'')+d+'°',x(d),h-9);
  ctx.setLineDash([3,4]);ctx.strokeStyle='#7e8ea4';ctx.beginPath();ctx.moveTo(x(0),b);ctx.lineTo(x(0),t);ctx.stroke();
  ctx.beginPath();ctx.moveTo(x(best.delta),b);ctx.lineTo(x(best.delta),t);ctx.strokeStyle='#8ff1d6';ctx.stroke();
  ctx.setLineDash([]);ctx.lineWidth=1.7;ctx.beginPath();
  line.forEach(p=>ctx.lineTo(x(p.delta),y(p.power)));ctx.stroke();
  ctx.lineTo(r,b);ctx.lineTo(l,b);ctx.closePath();ctx.fillStyle='#73e4ca20';ctx.fill();
  ctx.beginPath();ctx.arc(x(best.delta),y(best.power),4,0,Math.PI*2);ctx.fillStyle='#a9f9e4';ctx.fill();
}

export class Dialogs {
  constructor(studio){
    this.st=studio;this.d=$('#dialog');this.pop=$('#popover');this.tip=$('#tooltip');this.thumbCache=[];
  }
  connect(){
    const {d,pop,tip}=this;
    pop.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b)return;
      this.closeMenu();
      if(b.dataset.tool)this.st.setTool(b.dataset.tool);
      if(b.dataset.action)this.st.action(b.dataset.action,b);
    });
    d.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(b?.dataset.action==='dismiss')this.close();
      if(e.target===d){
        const r=d.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)this.close();
      }
    });
    d.addEventListener('cancel',e=>{e.preventDefault();this.close();});
    $('#loadFile').addEventListener('change',async e=>{
      const file=e.target.files?.[0];e.target.value='';
      if(!file)return;
      try{
        if(file.size>2000000)throw new Error('文件过大，请选择折光台项目');
        const scene=validate(JSON.parse(await file.text()));
        this.st.switchScene(scene,0);toast('已载入 '+scene.name);
      }catch(err){toast(err instanceof SyntaxError?'文件不是有效的 JSON 项目':err.message,true);}
    });
    document.addEventListener('pointerdown',e=>{
      if(!pop.hidden && !pop.contains(e.target) && !this.anchor?.contains(e.target))this.closeMenu();
      this.hideTip();
    },true);
    document.addEventListener('pointerover',e=>{
      const b=e.target.closest('[data-tip]');
      if(!b || b===this.hoverEl || e.pointerType==='touch'||e.buttons||d.open||!pop.hidden)return;
      this.hideTip();this.hoverEl=b;
      this.timer=setTimeout(()=>{
        if(!b.isConnected || !b.matches(':hover') || this.hoverEl!==b)return;
        const r=b.getBoundingClientRect();
        tip.textContent=b.dataset.tip;tip.hidden=false;
        let x=r.left+r.width/2-tip.offsetWidth/2, y=r.bottom+8;
        if(r.bottom>innerHeight-67)y=r.top-tip.offsetHeight-8;
        if(b.classList.contains('tool')) {x=r.right+14;y=r.top+(r.height-tip.offsetHeight)/2;}
        tip.style.left=clamp(x,8,innerWidth-tip.offsetWidth-8)+'px';tip.style.top=y+'px';
      },460);
    });
    document.addEventListener('pointerout',e=>{
      if(this.hoverEl && (!e.relatedTarget||!this.hoverEl.contains(e.relatedTarget)))this.hideTip();
    });
    window.addEventListener('resize',()=>{this.hideTip();this.closeMenu();});
    window.addEventListener('blur',()=>this.hideTip());
  }
  hideTip(){clearTimeout(this.timer);this.hoverEl=null;this.tip.hidden=true;}
  closeMenu(){this.pop.hidden=true;this.anchor=null;}
  menu(anchor,content,rail=false){
    if(this.anchor===anchor&&!this.pop.hidden){this.closeMenu();return;}
    this.hideTip();this.anchor=anchor;
    const pop=this.pop;pop.innerHTML=content;pop.hidden=false;
    const r=anchor.getBoundingClientRect(),w=pop.offsetWidth,h=pop.offsetHeight;
    const x=rail?r.right+13:r.right-w,y=rail?r.bottom-h:r.bottom+10;
    pop.style.left=clamp(x,7,innerWidth-w-7)+'px';
    pop.style.top=clamp(y,7,innerHeight-h-7)+'px';
  }
  modal(title,glyph,html,cls=''){
    this.closeMenu();this.hideTip();
    this.cleanup?.();this.cleanup=null;
    const d=this.d;
    d.className=cls;
    d.innerHTML=`<div class="modal-head">${icon(glyph,21)}<h2 id="modalTitle">${title}</h2>${button('dismiss','关闭','close',{size:18})}</div><div class="modal-body">${html}</div>`;
    d.setAttribute('aria-labelledby','modalTitle');
    if(!d.open)d.showModal();
    d.scrollTop=0;
  }
  close(){
    this.cleanup?.();this.cleanup=null;
    this.d.close();this.d.replaceChildren();
    this.st.tickPulse();
  }
  action(key,anchor) {
    const st=this.st;
    if(key==='project'){
      this.menu(anchor,[
        menuEntry('new','新建空白光路','plus'),menuEntry('gallery','场景库','gallery'),
        menuEntry('rename','重命名','pen'),'<div class="hline"></div>',
        menuEntry('open','打开项目','open','Ctrl O'),menuEntry('save','另存项目','save','Ctrl S'),
        '<div class="hline"></div>',menuEntry('help','操作帮助','help','?')
      ].join(''));return;
    }
    if(key==='more') {
      this.menu(anchor,'<h4>更多元件</h4>'+extras.map(type=>`<button data-tool="${type}">${icon(type)}${names[type]}</button>`).join(''),true);return;
    }
    if(key==='gallery'){this.gallery();return;}
    if(key==='help'){this.help();return;}
    if(key==='rename'){this.rename();return;}
    if(key==='open') {$('#loadFile').click();return;}
    if(key==='save') {
      download(new Blob([JSON.stringify(st.scene,null,2)],{type:'application/json'}),st.scene.name,'.prism.json');
      return;
    }
    if(key==='csv'){
      const r=st.engine.sensors.find(a=>a.id===st.selected);
      if(r)download(new Blob([spectrumCSV(r,st.engine.energy)],{type:'text/csv;charset=utf-8'}),st.scene.name+'-光谱','.csv');
      return;
    }
    if(key==='export')this.exportView();
    if(key==='align')this.alignment();
  }
  rename(){
    this.modal('重命名光路','pen',`<form id="renameForm"><input id="newName" type="text" maxlength="32" aria-label="光路名称" value="${escapeHTML(this.st.scene.name)}" required>
      <div class="modal-buttons">${button('dismiss','取消','close',{show:true})}<button class="primary txt-btn" type="submit">保存</button></div></form>`,'compact');
    $('#newName').select();
    $('#renameForm').onsubmit=e=>{
      e.preventDefault();
      const name=$('#newName').value.trim();if(!name)return;
      this.st.modify(()=>{this.st.scene.name=name;},{retrace:false});
      this.close();
    };
  }
  gallery(){
    this.modal('场景库','gallery',`
      <div class="gallery-intro"><span>从一条现成的光路开始。切换后可以撤销。</span>
        <button type="button" class="txt-btn secondary" id="blank">${icon('plus',15)}从空白开始</button>
      </div>
      <div class="gallery-grid">${presets.map((p,i)=>`<button class="preset" data-preset="${i}">
        <canvas width="320" height="200"></canvas>
        <b>${p.name}${this.st.scene.name===p.name?icon('check',15):''}</b><span>${p.tag}</span></button>`).join('')}</div>`);
    const cards=$$('.preset');
    let index=0,raf;
    const draw=()=>{
      const i=index++;if(i>=cards.length)return;
      const image=cards[i].querySelector('canvas');
      this.previewPreset(image,i);
      raf=requestAnimationFrame(draw);
    };
    this.cleanup=()=>cancelAnimationFrame(raf);
    cards.forEach((card,i)=>card.onclick=()=>{this.close();this.st.preset(i);});
    $('#blank').onclick=()=>{this.close();this.st.action('new');};
    draw();
  }
  previewPreset(image,i){
    if(!this.thumbCache[i]){
      const temp=document.createElement('canvas');
      thumb(temp,i);this.thumbCache[i]=temp;
    }
    image.getContext('2d').drawImage(this.thumbCache[i],0,0,image.width,image.height);
  }
  quickGallery(){
    const nav=$('#quickGallery');
    if(!nav.childElementCount){
      nav.innerHTML=presets.map((p,i)=>`<button data-quick="${i}"><canvas width="160" height="100"></canvas><span>${p.name}</span></button>`).join('');
      const observer=new IntersectionObserver(entries=>{
        for(const e of entries)if(e.isIntersecting){
          this.previewPreset(e.target.querySelector('canvas'),+e.target.dataset.quick);
          observer.unobserve(e.target);
        }
      },{root:nav,rootMargin:'80px'});
      for(const b of nav.children) {
        observer.observe(b);
        b.onclick=()=>this.st.preset(+b.dataset.quick);
      }
    }
    for(const b of nav.children)b.classList.toggle('active',this.st.scene.name===presets[+b.dataset.quick].name);
  }
  help() {
    const rows=[['选择 / 放置光源','V / L'],['棱镜 / 透镜','P / F'],['平面镜 / 分光镜','M / B'],['探测屏 / 自由玻璃','D / G'],
      ['光场 / 追迹 / 脉冲 / 全息','1 / 2 / 3 / 4'],['波动 / 逆向设计','5 / 6'],['吸附网格','S'],['重置视图 / 沉浸模式','0 / H'],['撤销 / 重做','Ctrl Z / Y'],
      ['另存 / 打开项目','Ctrl S / O'],['复制 / 删除','Ctrl D / Del'],['导出作品','Ctrl E'],['取消放置 / 退出模式','Esc']];
    this.modal('操作帮助','help',`<h3>从一束光开始</h3>
      <p class="note">选左侧工具，在画布上单击放置，也可以直接拖入。点选元件后，圆点控制旋转，方点控制大小。按住 Shift 拖动可约束方向或按 15° 旋转，按住 Alt 拖动可复制。按方向键微调位置。</p>
      <p class="note">滚轮缩放，按住空格或鼠标中键拖动画布。触屏可以双指缩放和移动，用右上角的滑杆按钮打开属性。</p>
      <div class="help-list">${rows.map(([a,b])=>`<div class="help-row"><span>${a}</span><kbd>${b}</kbd></div>`).join('')}</div>
      <h3 style="margin-top:22px">试试这些实验</h3>
      <p class="note">在三棱镜色散中切到「追迹」，拖动波长条，观察第二次折射的角度。切到「脉冲」可以看到同一段几何距离内，光在玻璃中传播得更慢。</p>
      <p class="note">切换到「玻璃迷宫」，点探测屏，在属性中查看光谱或尝试自动对光。穿透探测屏按每次经过计数，多次经过时接收占比可能超过 100%。</p>
      <p class="note">按 4 打开全息暗房，选择多张照片制作可调焦光笺。按 5 打开波动光学，试试双缝干涉和偏振擦除。按 6 绘制目标光斑并求解光源和薄透镜布局。</p>
      <h3 style="margin-top:22px">关于模型</h3>
      <p class="note">二维几何光学。波长以纳米计，其余长度使用相对单位。折射率采用简化色散曲线，颜色经过显示映射。几何追迹按光栅级次计算方向。波动视图独立求解当前波长的前向复振幅。场景材料用于演示，参数不代表特定厂商的光学器件。</p>`,'medium');
  }
  alignment(){
    const st=this.st,scene=st.scene,sensor=st.object;
    if(!sensor||sensor.type!=='sensor')return;
    const choices=scene.objects.filter(o=>!o.hidden&&!o.locked&&['light','mirror','arc','splitter'].includes(o.type));
    this.modal('自动对光','align',`<div class="align-form">
      <label class="line-row">调节元件<select id="device">${choices.map(o=>`<option value="${o.id}">${objectName(scene.objects,o)} · ${o.angle.toFixed(1)}°</option>`).join('')}</select></label>
      <label class="line-row">搜索范围<select id="span">${[10,30,60,90,180].map(v=>`<option value="${v}" ${v===30?'selected':''}>± ${v}°</option>`).join('')}</select></label>
    </div><p class="note">在选定范围内扫描转角，再细化三个候选区域。目标是提高当前探测屏接收到的总能量。</p>
      <canvas id="scan" class="align-chart" hidden></canvas>
      <div class="progress" id="solverProgress" hidden><div></div></div>
      <div id="scanSummary" class="note"></div>
      <div class="modal-buttons"><button id="runSolver" class="txt-btn primary">开始搜索</button>
      <button id="applyResult" class="txt-btn primary" hidden>应用角度</button></div>`,'compact');
    let worker=null,result=null,attempt=0;
    const run=$('#runSolver'),apply=$('#applyResult'),scan=$('#scan'),info=$('#scanSummary'),bar=$('#solverProgress');
    const stop=()=>{attempt++;worker?.terminate();worker=null;};
    this.cleanup=stop;
    const reset=()=>{
      stop();scan.hidden=apply.hidden=bar.hidden=true;result=null;run.disabled=false;run.className='txt-btn primary';
      run.textContent='开始搜索';info.replaceChildren();
    };
    $('#device').onchange=$('#span').onchange=reset;
    run.onclick=()=>{
      reset();
      const pass=attempt,device=$('#device').value,span=+$('#span').value;
      const evaluate=data=>{
        if(pass!==attempt)return;
        if(data.progress!==undefined) {bar.firstElementChild.style.width=100*data.progress+'%';return;}
        stop();bar.hidden=true;run.disabled=false;run.textContent='重新搜索';
        if(data.error){info.textContent=data.error;return;}
        result=data.result;scan.hidden=false;drawScan(scan,result);
        const {origin,original,best}=result;
        const percent=v=>(v*100).toFixed(2)+'%';
        info.innerHTML=`<div class="align-end"><span>接收占比</span><strong>${percent(original.power)} → ${percent(best.power)}</strong></div><div class="align-end"><span>转角</span><strong>${origin.toFixed(1)}° → ${best.angle.toFixed(1)}°</strong></div>
          <p class="note">${best.angle===origin?'本次搜索未找到更好的角度。':'曲线横轴为相对转角。应用后会按当前采样质量重新计算。'}</p>`;
        if(best.angle!==origin){apply.hidden=false;run.className='txt-btn secondary';}
      };
      run.disabled=true;run.textContent='搜索中…';bar.hidden=false;bar.firstElementChild.style.width='0%';
      try{
        const url=URL.createObjectURL(new Blob([WORKER_SOURCE],{type:'text/javascript'}));
        worker=new Worker(url);URL.revokeObjectURL(url);
        worker.onmessage=e=>evaluate(e.data);
        worker.onerror=e=>{e.preventDefault();evaluate({error:'搜索任务中断，请重试'});};
        worker.postMessage({command:'align',scene,device,sensor:sensor.id,span});
      }catch {
        setTimeout(()=>{
          if(attempt!==pass)return;
          try{evaluate({result:solveAlignment(scene,device,sensor.id,span)});}
          catch(e){evaluate({error:e.message});}
        },10);
      }
    };
    apply.onclick=()=>{
      if(!result)return;
      const o=scene.objects.find(v=>v.id===$('#device').value);
      if(o)st.modify(()=>{o.angle=result.best.angle;});
      this.close();toast('已应用转角，可用 Ctrl Z 撤销');
    };
  }
  exportView(){
    const st=this.st,scene=structuredClone(st.scene);
    this.modal('导出作品','export',`<div class="export-layout">
    <div class="export-preview"><canvas id="preview" width="960" height="600"></canvas>
      <div class="progress" id="progress" hidden><div></div></div>
      <p id="exportNote" class="note"></p>
    </div>
    <div class="export-controls">
      ${choiceMarkup('format',[['png','PNG 图片'],['webp','脉冲动图']],'png')}
      <label class="line-row">分辨率<select id="dimensions"></select></label>
      ${checkMarkup('仅保留光线','lightOnly',false)}
      ${checkMarkup('深黑背景','black',false)}
      ${checkMarkup('保留参考点阵','grid',false)}
      <p class="note" id="formatNote"></p>
      <div class="modal-buttons">${button('dismiss','取消','close',{show:true})}<button class="txt-btn primary" id="renderOut">${icon('export',17)}<span>导出 PNG</span></button></div>
    </div></div>`);
    const choices=$$('[data-choice="format"]'),dims=$('#dimensions'),options=$$('.export-controls input'),submit=$('#renderOut');
    const note=$('#exportNote'),prog=$('#progress');
    let format='png',abort;
    const settings=()=>Object.fromEntries(options.map(el=>[el.dataset.check,el.checked]));
    const preview=()=>compose($('#preview').getContext('2d'),scene,st.engine.renderer.canvas,st.engine.sensors,settings());
    const change=v=>{
      format=v;
      choices.forEach(b=>st.activate(b,v===b.dataset.value));
      const png=v==='png';
      const resolutions=png?[1600,2560,3840]:[800,1280,1600];
      dims.innerHTML=resolutions.map((w,i)=>`<option value="${w}" ${i===1?'selected':''}>${w} × ${w*5/8}</option>`).join('');
      $('#formatNote').textContent=png?'重新采样完整画布，不含工具栏和选择标记。':'将光的传播导出为 4 秒循环 WebP，共 96 帧。';
      submit.querySelector('span').textContent=png?'导出 PNG':'导出动图';
      note.textContent='预览取自当前光场。导出时会重新计算完整光路。';
      prog.hidden=true;
    };
    choices.forEach(b=>b.onclick=()=>change(b.dataset.value));options.forEach(o=>o.oninput=preview);
    change('png');preview();
    this.cleanup=()=>abort?.abort();
    submit.onclick=async()=>{
      const png=format==='png',controls=[...options,dims,submit,...choices];
      controls.forEach(c=>c.disabled=true);
      abort=new AbortController();prog.hidden=false;
      const report=v=>{
        const p=Math.round(v*100);note.textContent=(png?'正在渲染光场':'正在编码动图')+' · '+p+'%';
        prog.firstElementChild.style.width=p+'%';
      };
      report(0);
      try{
        const render=png?renderPNG:renderAnimation;
        const blob=await render(scene,+dims.value,{...settings(),distance:st.pulse.max},report,abort.signal);
        if(abort.signal.aborted)return;
        download(blob,scene.name,png?'.png':'-光脉冲.webp');this.close();
        toast(png?'图片已导出':'动图已导出');
      }catch(error){
        if(abort.signal.aborted)return;
        note.textContent=error.message;controls.forEach(c=>c.disabled=false);
        prog.hidden=true;
      }
    };
  }
}
