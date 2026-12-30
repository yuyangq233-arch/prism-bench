import { icon, button } from './icons.mjs';
import { names } from './scenes.mjs';

export const $=s=>document.querySelector(s);
export const $$=s=>Array.from(document.querySelectorAll(s));

export const shortcuts={select:'V',light:'L',prism:'P',lens:'F',mirror:'M',splitter:'B',sensor:'D',poly:'G'};
export const toolLabels={select:'选择',light:'光源',prism:'棱镜',lens:'透镜',mirror:'反射镜',splitter:'分光镜',sensor:'探测屏',poly:'绘制',more:'更多'};
export const extras=['drop','arc','block','filter','grating','stop','thin','slit','polarizer','retarder'];
export const brandLogo=`<svg aria-hidden="true" width="38" height="36" viewBox="0 0 42 40" fill="none">
  <defs><linearGradient id="crystal" x1="5" y1="31" x2="35" y2="13" gradientUnits="userSpaceOnUse">
    <stop stop-color="#96ffdf"/><stop offset=".56" stop-color="#f4ffff"/><stop offset="1" stop-color="#99c9ff"/>
  </linearGradient></defs>
  <path d="M5 34 21 5l16 29H5Z" stroke="url(#crystal)" stroke-width="2.35" stroke-linejoin="round"/>
  <path d="M21 7 11 24l16-6Z" fill="#aceaff" fill-opacity=".2"/>
  <path d="m2 24 12-4 14 1" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/>
  <path d="m28 20 12-1.7" stroke="#ffa37d" stroke-width="2"/>
  <path d="m28 21 12 1.7" stroke="#a3ffbc" stroke-width="2"/>
  <path d="m28 22 12 5.2" stroke="#8ab9ff" stroke-width="2"/>
</svg>`;

function toolMarkup(key) {
  const text=toolLabels[key], glyph=key==='select'?'cursor':key;
  const label=key==='poly'?'绘制自由玻璃':text;
  return `<button type="button" class="tool" data-tool="${key}" aria-label="${label}" data-tip="${shortcuts[key]?label+'  ·  '+shortcuts[key]:label+'元件'}">${icon(glyph,21)}<span>${text}</span>${key==='more'?'<i></i>':''}</button>`;
}
export function installShell(){
  $('#root').innerHTML=`
  <header class="top">
    <div class="top-left">
      <div class="brand">${brandLogo}<b>折光台</b></div>
      <span class="sep"></span>
      <button type="button" id="gallery" class="gallery-trigger" data-action="gallery" aria-label="场景库" data-tip="切换场景">
        ${icon('gallery',17)}<span id="sceneName"></span>${icon('chevron',15)}
      </button>
    </div>
    <nav class="modes" aria-label="观察模式">
      ${[['field','光场'],['probe','追迹'],['pulse','脉冲'],['holo','全息'],['wave','波动'],['inverse','逆向']].map(([id,text])=>`<button type="button" data-mode="${id}" aria-label="${text}">${icon(id,18)}<span>${text}</span></button>`).join('')}
    </nav>
    <div class="top-right">
      ${button('undo','撤销  ·  Ctrl Z','undo',{cls:'history-btn'})}
      ${button('redo','重做  ·  Ctrl Y','redo',{cls:'history-btn'})}
      <span class="sep"></span>
      ${button('project','项目','folder',{show:true,cls:'project-btn'})}
      ${button('export','导出','export',{show:true,cls:'primary export-btn',size:17})}
    </div>
  </header>
  <main>
    <nav class="tools" aria-label="元件工具">
      <div class="tool-strip">
        ${Object.keys(toolLabels).map(k=>toolMarkup(k)+(k==='select'||k==='sensor'?'<div class="hline"></div>':'')).join('')}
      </div>
      ${button('help','操作帮助  ·  ?','help',{size:20,cls:'help-btn'})}
    </nav>
    <section id="viewport" aria-label="光路编辑画布">
      <div id="table"><canvas id="bench"></canvas><div id="light"></div><canvas id="fieldMap" aria-label="波场强度图" hidden></canvas></div>
      <canvas id="overlay" tabindex="0" aria-label="拖动元件，滚轮缩放，按住空格平移"></canvas>
      <div class="corner-info">
        <div class="status"><i></i><span id="status"></span></div>
        <div id="coordinates"></div>
      </div>
      <div class="field-tools">
        ${button('panel','元件属性','sliders',{cls:'mobile-panel'})}
        ${button('clean','沉浸模式  ·  H','focus')}
      </div>
      <div id="hint" hidden></div>
      <nav id="quickGallery" aria-label="快捷场景"></nav>
      <section id="quickEdit" aria-label="快速调节" hidden></section>
      <div class="dock">
        ${button('zoomOut','缩小  ·  −','minus',{size:16})}
        <button type="button" class="zoom-text" data-action="fit" data-tip="重置视图  ·  0" id="zoom">100%</button>
        ${button('zoomIn','放大  ·  +','plus',{size:16})}
        ${button('fit','适应画布  ·  0','fit',{size:17})}
        <span class="sep"></span>
        ${button('grid','参考点阵','grid',{size:16})}
        ${button('snap','吸附到网格  ·  S','magnet',{size:17})}
      </div>
      <div id="modebar" hidden></div>
      <div id="waveAccess" hidden></div>
      <div id="mobileSection"><div>截面光强<b id="mobilePower"></b></div><canvas id="mobileGraph" aria-label="截面光强曲线"></canvas></div>
      <div class="stage-help">拖动元件 · 滚轮缩放 · 空格平移</div>
      <div id="empty" hidden><span>点亮第一束光</span><button class="txt-btn primary" data-tool="light">${icon('light')}放置光源</button></div>
    </section>
    <aside class="inspect">
      <div class="tabs">
        <button type="button" data-tab="properties">属性</button>
        <button type="button" data-tab="render">渲染</button>
        <button type="button" data-tab="layers">元件<span id="layerCount"></span></button>
        ${button('panel','收起属性','close',{cls:'mobile-panel'})}
      </div>
      <div id="panel"></div>
      <div class="side-foot">
        <span id="saveStatus">${icon('check',14)}本机自动保存</span>
        ${button('help','操作帮助','help',{size:16})}
      </div>
    </aside>
  </main>`;
}
