import { WIDTH, HEIGHT, RAD, clamp, wrapAngle, hitObject, local, validPolygon } from './geometry.mjs';
import { make, materials, limits, duplicate } from './scenes.mjs';
import { icon } from './icons.mjs';
import { $, $$, shortcuts } from './shell.mjs';
import { handleAt, edgeAt } from './view.mjs';
import { toast } from './editor.mjs';

function isField(el){return el instanceof HTMLElement && el.matches('input,textarea,select,[contenteditable="true"]');}
const axis=(value,step)=>Math.round(value/step)*step;
const rounded=v=>Math.round(v*1000)/1000;
function snapPosition(st,x,y) {
  const spacing=st.snap?40:.1;
  return {x:rounded(clamp(axis(x,spacing),0,WIDTH)),y:rounded(clamp(axis(y,spacing),0,HEIGHT))};
}
function endDrag(st,cancel=false) {
  const drag=st.drag;
  st.drag=null;
  if(!drag)return;
  if(cancel&&st.edit){
    st.scene=st.edit.scene;st.selected=st.edit.id;st.edit=null;
    st.resetEngine();st.table.paint();st.panel(true);
  } else st.commit();
  st.table.overlay.style.cursor='';st.sync();
  st.table.draw();
}
function pick(st,p,touch=false) {
  const objects=st.scene.objects;
  for(let i=objects.length-1;i>=0;i--){
    const o=objects[i];
    if(!o.hidden && hitObject(o,p.x,p.y,(touch?13:6)/st.table.s))return o;
  }
}
function activeHandle(st,p,touch=false){
  if(st.mode==='probe' || !st.mark || st.tool!=='select')return;
  return handleAt(st.object,p,st.table.s,touch);
}
function placeAt(st,p,repeat) {
  const point=snapPosition(st,p.x,p.y);
  if(st.tool==='poly'){
    if(st.draft.length>=3&&Math.hypot(p.x-st.draft[0][0],p.y-st.draft[0][1])*st.table.s<15) {
      st.closePolygon();return;
    }
    if(st.draft.length>=24) {toast('轮廓最多 24 个顶点，请点起点闭合');return;}
    if(!st.draft.length || Math.hypot(point.x-st.draft.at(-1)[0],point.y-st.draft.at(-1)[1])>2)
      st.draft.push([point.x,point.y]);
    st.table.draw();return;
  }
  st.addObject(make(st.tool,point.x,point.y),repeat);
}
function bindCanvas(st){
  const view=st.table,canvas=view.overlay,pointers=new Map();
  let pinch=null;
  function setPointer(p) {
    st.pointer=p;
    $('#coordinates').textContent=p.inside?'X '+Math.round(p.x).toString().padStart(4,'0')+'   Y '+Math.round(p.y).toString().padStart(4,'0'):'';
  }
  function down(e){
    if(e.button>1)return;
    if(document.body.classList.contains('drawer')) {document.body.classList.remove('drawer');return;}
    st.dialogs.closeMenu();
    canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);
    const p=view.point(e), touch=e.pointerType==='touch';
    pointers.set(e.pointerId,p);setPointer(p);
    if(pointers.size===2) {
      endDrag(st,true);
      const [a,b]=pointers.values();
      pinch={distance:Math.hypot(a.px-b.px,a.py-b.py),zoom:view.zoom,px:(a.px+b.px)/2,py:(a.py+b.py)/2};
      return;
    }
    if(pointers.size>1)return;
    if(e.button===1||st.space||st.clean){
      st.drag={kind:'pan',p,ox:view.panX,oy:view.panY};canvas.style.cursor='grabbing';return;
    }
    if(st.tool!=='select') {
      if(p.inside)placeAt(st,p,e.shiftKey);
      return;
    }
    const h=activeHandle(st,p,touch);
    let o=h?st.object:p.inside?pick(st,p,touch):null;
    if(!o) {
      st.select(null,false,false);
      if(view.zoom>1)st.drag={kind:'pan',p,ox:view.panX,oy:view.panY};
      return;
    }
    st.select(o.id);
    if(o.locked){toast('元件已锁定，请在属性里解锁');return;}
    st.begin();
    if(e.altKey && !h && st.allowAdd(o.type)) {
      const next=duplicate(o);next.x=o.x;next.y=o.y;
      st.scene.objects.push(next);o=next;st.selected=o.id;
      st.resetEngine();st.panel();st.table.paint();
    }
    const kind=h?.kind||'move';
    st.drag={kind,p,h,o:structuredClone(o),start:Math.atan2(p.y-o.y,p.x-o.x),dist:Math.max(1,Math.hypot(p.x-o.x,p.y-o.y))};
    canvas.style.cursor=kind==='scale'?'nwse-resize':'grabbing';
    st.sync();
  }
  function move(e){
    const p=view.point(e);setPointer(p);
    if(pointers.has(e.pointerId))pointers.set(e.pointerId,p);
    if(pinch && pointers.size===2){
      const [a,b]=pointers.values();
      const dist=Math.hypot(a.px-b.px,a.py-b.py);
      const cx=(a.px+b.px)/2,cy=(a.py+b.py)/2;
      view.zoomTo(pinch.zoom*dist/Math.max(1,pinch.distance),pinch.px,pinch.py);
      view.panX+=cx-pinch.px;view.panY+=cy-pinch.py;
      pinch.px=cx;pinch.py=cy;view.project();return;
    }
    const d=st.drag,o=st.object;
    if(!d) {
      if(st.clean){canvas.style.cursor='grab';return;}
      if(st.tool!=='select') {
        if(st.ghost)Object.assign(st.ghost,snapPosition(st,p.x,p.y));
        view.draw();return;
      }
      const obj=pick(st,p),h=activeHandle(st,p);
      const id=(p.inside?obj?.id:null)||null;
      if(st.hover!==id){st.hover=id;view.draw();}
      canvas.style.cursor=st.space?'grab':h?.kind==='rotate'?'grab':h?.kind==='scale'?'nwse-resize':h?'crosshair':
        obj&&p.inside?(obj.locked?'pointer':'move'):view.zoom>1?'grab':'';
      return;
    }
    if(d.kind==='pan'){
      view.panX=d.ox+p.px-d.p.px;view.panY=d.oy+p.py-d.p.py;view.project();return;
    }
    if(!o || !d.o || o.id!==d.o.id)return;
    if(!d.changed&&Math.hypot(p.px-d.p.px,p.py-d.p.py)<1.4)return;
    d.changed=true;
    if(d.kind==='move'){
      let dx=p.x-d.p.x,dy=p.y-d.p.y;
      if(e.shiftKey){if(Math.abs(dx)>Math.abs(dy))dy=0;else dx=0;}
      Object.assign(o,snapPosition(st,d.o.x+dx,d.o.y+dy));
    }else if(d.kind==='rotate'){
      const a=Math.atan2(p.y-o.y,p.x-o.x)-d.start;
      o.angle=rounded(wrapAngle(axis(d.o.angle+a/RAD,e.shiftKey?15:.1)));
    }else if(d.kind==='scale') {
      const dist=Math.hypot(p.x-o.x,p.y-o.y);
      const size=o.type==='light'?d.o.size+(dist-d.dist)*2:d.o.size*dist/d.dist;
      o.size=clamp(axis(size,e.shiftKey?20:1),...limits(o,'size'));
    }else if(d.kind==='vertex'){
      const wp=snapPosition(st,p.x,p.y),q=local(o,wp.x,wp.y);
      const pts=o.points.slice();
      pts[d.h.index]=[rounded(q.x),rounded(q.y)];
      if(!validPolygon(pts))return;
      o.points=pts;
    }
    st.adjustObject();
  }
  function up(e){
    pointers.delete(e.pointerId);
    if(pointers.size<2)pinch=null;
    endDrag(st,e.type==='pointercancel');
    if(e.pointerType==='touch') {st.pointer=null;st.hover=null;view.draw();}
  }
  canvas.addEventListener('pointerdown',down);
  canvas.addEventListener('pointermove',move);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,up);
  canvas.addEventListener('pointerleave',()=>{
    if(!st.drag){st.pointer=null;st.hover=null;$('#coordinates').textContent='';view.draw();}
  });
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    if(st.drag)return;
    const p=view.point(e);
    view.zoomTo(view.zoom*Math.exp(clamp(-e.deltaY*(e.deltaMode===1?.035:.0018),-.5,.5)),p.px,p.py);
  },{passive:false});
  canvas.addEventListener('dblclick',e=>{
    if(st.clean)return;
    if(st.tool==='poly') {st.closePolygon();return;}
    const o=st.object;
    if(o?.type==='poly'&&!o.locked&&o.points.length<24){
      const edge=edgeAt(o,view.point(e),view.s);
      if(edge){
        const pts=o.points.slice();pts.splice(edge.index,0,edge.pos);
        if(validPolygon(pts))st.modify(()=>{o.points=pts;});
      }
    } else if(o&&st.mobile)st.action('panel');
    else if(!o)view.fit();
  });
  canvas.addEventListener('contextmenu',e=>{
    e.preventDefault();
    const h=activeHandle(st,view.point(e));
    if(h?.kind==='vertex') {
      const o=st.object,pts=o.points.slice();pts.splice(h.index,1);
      if(validPolygon(pts))st.modify(()=>{o.points=pts;});
      else toast('删除后轮廓无效');
    } else if(st.tool!=='select')st.setTool('select');
  });
  // A tool may be stamped by clicking, or dragged directly off the rail.
  let fromRail=null;
  $('.tool-strip').addEventListener('pointerdown',e=>{
    const key=e.target.closest('[data-tool]')?.dataset.tool;
    if(key&&!['select','more','poly'].includes(key)&&e.button===0)fromRail={key,x:e.clientX,y:e.clientY};
  });
  document.addEventListener('pointermove',e=>{
    if(!fromRail || st.drag)return;
    const p=view.point(e);
    if(!fromRail.dragging && p.inside && Math.hypot(e.clientX-fromRail.x,e.clientY-fromRail.y)>7) {
      st.setTool(fromRail.key);fromRail.dragging=true;
    }
    if(fromRail.dragging&&st.ghost) {setPointer(p);Object.assign(st.ghost,snapPosition(st,p.x,p.y));view.draw();}
  });
  document.addEventListener('pointerup',e=>{
    if(fromRail?.dragging) {
      const p=view.point(e);if(p.inside)placeAt(st,p,false);else st.setTool('select');
      if(e.pointerType==='touch')st.railStamp=performance.now();
    }
    fromRail=null;
  });
  document.addEventListener('pointercancel',()=>{fromRail=null;});
}

function keyboard(st) {
  window.addEventListener('keydown',e=>{
    const key=e.key.toLowerCase(),mod=e.metaKey||e.ctrlKey;
    if($('#dialog').open)return;
    if(st.mode==='holo'){st.room.keyboard(e);return;}
    if(key==='escape'){
      if(!$('#popover').hidden){st.dialogs.closeMenu();return;}
      if(st.clean)st.toggleClean(false);
      else if(st.drag)endDrag(st,true);
      else if(st.tool!=='select')st.setTool('select');
      else if(isField(e.target))e.target.blur();
      else if(document.body.classList.contains('drawer'))document.body.classList.remove('drawer');
      else if(st.mode!=='field')st.setMode('field');
      else st.select(null);
      return;
    }
    if(isField(e.target)) {
      if(key==='enter' && e.target.type==='number')e.target.blur();
      return;
    }
    if(st.drag)return;
    const o=st.object;
    if(mod) {
      if(key==='z')st.undo(e.shiftKey);
      else if(key==='y')st.undo(true);
      else if(key==='d')st.action('duplicate');
      else if(key==='s')st.action('save');
      else if(key==='o')st.action('open');
      else if(key==='e')st.action('export');
      else return;
    }else if(key==='h')st.toggleClean();
    else if(key===' '){
      if(e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))return;
      st.space=true;st.sync();st.table.overlay.style.cursor='grab';
    }else if(key==='0')st.table.fit();
    else if(key==='='||key==='+')st.action('zoomIn');
    else if(key==='-'||key==='_')st.action('zoomOut');
    else if(st.clean)return;
    else if(key==='?')st.action('help');
    else if(key==='s')st.action('snap');
    else if(key==='enter'&&st.tool==='poly')st.closePolygon();
    else if(key==='backspace'&&st.tool==='poly'){st.draft.pop();st.table.draw();}
    else if(key==='delete'||key==='backspace')st.action('delete');
    else if(key==='enter'&&st.mode==='pulse')st.action('play');
    else if(key.startsWith('arrow')&&o &&!o.locked) {
      const d=e.shiftKey?10:1;
      st.begin();st.mark=true;
      if(key==='arrowleft'||key==='arrowright')o.x=clamp(o.x+(key==='arrowleft'?-d:d),0,WIDTH);
      if(key==='arrowup'||key==='arrowdown')o.y=clamp(o.y+(key==='arrowup'?-d:d),0,HEIGHT);
      st.adjustObject();
    }
    else if(['1','2','3','4','5','6'].includes(key))st.setMode(['field','probe','pulse','holo','wave','inverse'][+key-1]);
    else {
      const entry=Object.entries(shortcuts).find(([,code])=>key===code.toLowerCase());
      if(entry)st.setTool(entry[0]);else return;
    }
    e.preventDefault();
  });
  window.addEventListener('keyup',e=>{
    if(st.mode==='holo')return;
    if(e.key===' '){st.space=false;st.sync();st.table.overlay.style.cursor='';}
    if(e.key.startsWith('Arrow')&&!isField(e.target))st.commit();
  });
  window.addEventListener('blur',()=>{st.space=false;st.sync();endDrag(st);});
}

export function connectInput(st){
  bindCanvas(st);keyboard(st);
  $('#root').addEventListener('click',e=>{
    if(e.target.closest('#darkroom'))return;
    const b=e.target.closest('button');if(!b||b.disabled)return;
    const d=b.dataset;
    if(d.action) {st.action(d.action,b);return;}
    if(d.tool==='more'){st.dialogs.action('more',b);return;}
    if(d.tool) {
      if(st.railStamp&&performance.now()-st.railStamp<300)return;
      st.setTool(d.tool===st.tool?'select':d.tool);return;
    }
    if(d.mode) {st.setMode(d.mode);return;}
    if(d.tab) {st.tab=d.tab;st.panel();return;}
    if(d.choice==='white' && st.object)st.modify(()=>{st.object.white=d.value==='1';});
    if(d.choice==='quality'){st.quality=+d.value;st.save();st.resetEngine();st.panel(true);}
    if(d.item) {
      const id=b.closest('[data-id]').dataset.id,o=st.scene.objects.find(x=>x.id===id);
      if(!o)return;
      if(d.item==='select'){st.select(id);return;}
      if(d.item==='visible')st.modify(()=>{o.hidden=!o.hidden;});
      if(d.item==='lock')st.modify(()=>{o.locked=!o.locked;},{retrace:false});
    }
  });
  $('#root').addEventListener('input',e=>{
    const el=e.target;
    if(el.dataset.key) {st.applyParam(el);return;}
    if(el.id==='probeWave') {st.probe.nm=+el.value;st.refreshProbe();}
    if(el.id==='probeOffset') {st.probe.offset=+el.value/100;st.refreshProbe();}
    if(el.id==='pulseTime'){
      st.pulse.playing=false;st.pulse.time=+el.value;st.engine.pulse=+el.value;
      st.engine.present();st.pulseDisplay();st.tickPulse();
      const play=$('[data-action="play"]');
      play.innerHTML=icon('play',15);play.setAttribute('aria-label','播放');play.dataset.tip='播放';
    }
  });
  $('#root').addEventListener('change',e=>{
    const el=e.target;
    if(el.dataset.key){st.applyParam(el,true);st.commit();return;}
    if(el.id==='material'){
      const m=materials[+el.value];if(m&&st.object)st.modify(()=>{st.object.index=m[1];st.object.disp=m[2];});
    }
    if(el.id==='probeLight'){st.probe.id=el.value;st.refreshProbe();}
    if(el.id==='pulseSpeed')st.pulse.rate=+el.value;
    if(el.id==='pulseTime')st.modeBar();
    if(el.dataset.check==='reflections')st.modify(()=>{st.scene.reflections=el.checked;});
    if(el.dataset.check==='soft' && st.object)st.modify(()=>{st.object.soft=el.checked;});
    if(el.dataset.check==='through' && st.object)st.modify(()=>{st.object.through=el.checked;});
  });
  $('#root').addEventListener('focusout',e=>{
    if(e.target.dataset.key && e.target.isConnected) {st.applyParam(e.target,true);st.commit();}
  });
}
