import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Script } from 'node:vm';
import { read,bundle,root } from './bundle.mjs';

const base=['geometry','jones','optics','tracer','solver'];
const worker='"use strict";\n'+bundle([...base,'worker']);
const labBase=[...base,'scenes','diffraction','inverse'];
const labWorker='"use strict";\n'+bundle([...labBase,'lab-worker']);
const waveWorker='"use strict";\n'+bundle(['grid','wave','wave-worker']);
const viewer=`(()=>{"use strict";\n${bundle(['grid','phase-file','illuminate','postcard'])}
presentCard(/* CARD_DATA */);
})();`;
const postcard=read('src/postcard.html')
  .replace('/* STYLE */',()=>read('src/postcard.css'))
  .replace('/* SCRIPT */',()=>viewer);
new Script(viewer,{filename:'postcard.js'});
const app=`(() => {
"use strict";
const WORKER_SOURCE=${JSON.stringify(worker)};
const LAB_SOURCE=${JSON.stringify(labWorker)};
const WAVE_SOURCE=${JSON.stringify(waveWorker)};
const CARD_SOURCE=${JSON.stringify(postcard).replaceAll('<','\\u003c')};
${bundle([...labBase,'grid','phase-file','wave','icons','art','render','engine','output','shell','inspector','view','input','dialogs','illuminate','holo-art','card','source-image','lab-task','wave-view','inverse-view','darkroom','editor'])}
new Studio();
})();`;
new Script(worker,{filename:'worker.js'});
new Script(labWorker,{filename:'lab-worker.js'});
new Script(waveWorker,{filename:'wave-worker.js'});
new Script(app,{filename:'app.js'});
const html=read('src/index.html')
  .replace('/* STYLE */',()=>read('src/theme.css')+'\n'+read('src/darkroom.css')+'\n'+read('src/lab.css'))
  .replace('/* APP */',()=>app.replace(/<\/script/gi,'<\\/script'))
  .replace(/\r\n/g,'\n');
writeFileSync(resolve(root,'折光台.html'),html);
console.log('折光台.html · '+(Buffer.byteLength(html)/1024).toFixed(1)+' KiB');
