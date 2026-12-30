import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
export const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const read=p=>readFileSync(resolve(root,p),'utf8').replace(/^\uFEFF/,'');
export function bundle(modules) {
  return modules.map(name=>{
    const src=read('src/'+name+'.mjs').replace(/^import\s+.*?from\s+['"][^'"]+['"];\s*$/gm,'').replace(/^export /gm,'');
    if (/^\s*(import |export )/m.test(src)) throw new Error('不支持的模块语法 '+name);
    return '\n// ------ '+name+' ------\n'+src;
  }).join('\n');
}
