import { WIDTH, HEIGHT, MAX_OBJECTS, MAX_GLASS, isGlass, validPolygon, clamp, wrapAngle } from './geometry.mjs';

export const names={
  light:'光源', prism:'棱镜', lens:'透镜', drop:'玻璃球', block:'玻璃板', poly:'自由玻璃',
  mirror:'平面镜', arc:'曲面镜', splitter:'分光镜', filter:'滤光片', grating:'光栅', stop:'遮光板', sensor:'探测屏'
};
export const materials=[
  ['水滴',1.335,.012],['冕玻璃',1.52,.014],['火石玻璃',1.68,.038],['水晶',1.55,.082],['高色散',1.535,.246]
];
let serial=0;
export function make(type,x,y,options={}) {
  const defaults={
    light:{size:38,white:true,nm:532,power:100,fan:0},
    prism:{size:360,apex:60}, lens:{size:340,depth:16,curve:31}, drop:{size:360},
    block:{size:300,depth:116},poly:{points:[[0,-140],[130,-40],[82,112],[-82,112],[-130,-40]]},
    mirror:{size:290,eff:98},arc:{size:390,curve:46,eff:98},
    splitter:{size:240,ratio:50},filter:{size:260,nm:532,band:74,eff:95},
    grating:{size:230,lines:620,orders:1,zero:20}, stop:{size:190},sensor:{size:364,through:false}
  };
  if (!Object.hasOwn(defaults,type)) throw new Error('未知元件');
  const glass = isGlass(type)?{index:1.52,disp:.014}:{};
  if (type==='prism') Object.assign(glass,{index:1.535,disp:.246});
  return {type,id:'o'+(++serial),x,y,angle:0,hidden:false,locked:false,...glass,...defaults[type],...options};
}
export const range={
  size:[18,1280], depth:[2,640], curve:[-96,96], apex:[12,140],
  nm:[390,720], power:[1,500], fan:[0,360], index:[1.01,2.5],disp:[0,.4],
  eff:[0,100],ratio:[0,100],lines:[50,1800],orders:[1,4],zero:[0,100],band:[1,330]
};
export function limits(o,k) {
  if (k==='size' && o.type==='light') return [1,860];
  if (k==='x') return [0,WIDTH];
  if (k==='y') return [0,HEIGHT];
  if (k==='angle') return [-180,180];
  return range[k];
}
export function sceneOf(name,objects,opts={}) {
  return {version:1,name,objects,depth:28,exposure:1.0,bloom:.85,reflections:true, ...opts};
}
export function validate(raw) {
  if (!raw || raw.version!==1 || !Array.isArray(raw.objects)) throw new Error('请选择折光台导出的项目文件');
  if (raw.objects.length>MAX_OBJECTS || raw.objects.filter(o=>o && isGlass(o.type)).length>MAX_GLASS) throw new Error('元件数量超过上限');
  const number=(n,lo,hi) => {
    if (typeof n!=='number' || !Number.isFinite(n) || n<lo-1e-6 || n>hi+1e-6) throw new Error('项目参数超出范围');
    return clamp(n,lo,hi);
  };
  const objects=raw.objects.map(input=>{
    if (!input || typeof input.type!=='string') throw new Error('元件格式有误');
    const o=make(input.type,0,0);
    for (const k of Object.keys(o)) {
      if (k==='id'||k==='type') continue;
      if (k==='points') {
        if (!validPolygon(input.points)) throw new Error('自由玻璃轮廓无效');
        o.points=input.points.map(p=>p.slice());
      } else if (typeof o[k]==='boolean') {
        if (typeof input[k]!=='boolean') throw new Error('元件开关格式有误');
        o[k]=input[k];
      } else {
        o[k]=number(input[k],...limits(o,k));
        if (k==='orders' && !Number.isInteger(o[k])) throw new Error('光栅级次有误');
      }
    }
    return o;
  });
  const title=typeof raw.name==='string'?raw.name.trim().slice(0,32):'';
  if(!Number.isInteger(raw.depth)) throw new Error('追迹深度有误');
  return sceneOf(title||'未命名光路',objects,{
    depth:number(raw.depth,2,80),exposure:number(raw.exposure,.05,5),
    bloom:number(raw.bloom,0,2),reflections:raw.reflections!==false
  });
}
export function duplicate(o) {
  return make(o.type,clamp(o.x+54,0,WIDTH),clamp(o.y+40,0,HEIGHT),
    {...structuredClone(o),id:'o'+(++serial),x:o.x>WIDTH-60?o.x-60:o.x+54,y:o.y>HEIGHT-60?o.y-60:o.y+40,locked:false,hidden:false});
}
function mono(x,y,angle,nm,size=8,fan=0,power=74) {
  return make('light',x,y,{angle,nm,size,fan,power,white:false});
}
function opticalCavity() {
  const list=[mono(797,134,27,498,4,.025,10),mono(769,842,-63,619,4,.03,11)];
  const count=14,r=412;
  for(let i=0;i<count;i++) {
    const a=(i+.5)*360/count;
    list.push(make('mirror',800+r*Math.cos(a*Math.PI/180),500+r*Math.sin(a*Math.PI/180),
      {angle:wrapAngle(a),size:2*r*Math.tan(Math.PI/count)+.2,eff:97.6}));
  }
  return list;
}
export const presets=[
  {
    name:'三棱镜色散', tag:'一束白光穿过高色散玻璃', select:1,
    create:()=>sceneOf('三棱镜色散',[
      make('light',148,594,{angle:-20,size:42,power:126,fan:.065}),
      make('prism',730,492,{size:554})
    ],{exposure:1.15,bloom:1.05})
  },
  {
    name:'水滴里的虹', tag:'观察球面中的内反射与焦散',select:1,
    create:()=>sceneOf('水滴里的虹',[
      make('light',125,505,{size:550,power:225,fan:.04}),
      make('drop',806,500,{size:610,index:1.36,disp:.13})
    ],{exposure:1.5,bloom:1.05})
  },
  {
    name:'光栅光谱仪', tag:'零级与左右一级的透射光谱',select:2,
    create:()=>sceneOf('光栅光谱仪',[
      make('light',112,500,{size:35,power:168}),
      make('grating',520,500,{size:360,lines:588,orders:1,zero:10}),
      make('sensor',1416,500,{size:922})
    ],{exposure:1.35})
  },
  {
    name:'无尽回廊', tag:'十四面反射镜里的双色光轨',select:0,
    create:()=>sceneOf('无尽回廊',opticalCavity(),{depth:30,exposure:.42,bloom:1.04})
  },
  {
    name:'双透镜望远镜', tag:'改变镜间距，让出射光重新平行',select:1,
    create:()=>sceneOf('双透镜望远镜',[
      make('light',122,500,{size:380,power:170,fan:.015}),
      make('lens',458,500,{size:520,depth:22,curve:24,index:1.52,disp:.061}),
      make('lens',1258,500,{size:310,depth:16,curve:30,index:1.52,disp:.061})
    ],{exposure:1.15,reflections:false})
  },
  {
    name:'镜底新月', tag:'点光源在凹面镜前形成的焦散', select:1,
    create:()=>sceneOf('镜底新月',[
      mono(739,346,23,497,2,133,71),
      make('arc',852,500,{size:882,curve:88,eff:99.2}),
      mono(571,624,-19,603,1,115,58)
    ],{exposure:1.04,bloom:1.17})
  },
  {
    name:'偏转与合束',tag:'两片分光镜合并红绿光束',select:2,
    create:()=>sceneOf('偏转与合束',[
      mono(125,513,0,633,28,0,68),mono(568,869,-90,526,28,0,56),
      make('splitter',568,513,{angle:45,size:240,ratio:50}),
      make('mirror',568,198,{angle:45,size:205}),
      make('mirror',1054,198,{angle:-45,size:205}),
      make('splitter',1054,513,{angle:-45,size:240,ratio:45}),
      make('sensor',1444,513,{size:276})
    ])
  },
  {
    name:'钻石之心', tag:'多边形切面中的全反射',select:1,
    create:()=>sceneOf('钻石之心',[
      make('light',775,263,{size:5,angle:77,fan:26,power:140}),
      make('poly',800,472,{points:[[-278,-272],[278,-272],[502,-64],[0,380],[-502,-64]],index:1.739,disp:.26})
    ],{depth:30,exposure:1.1,bloom:1.13})
  },
  {
    name:'玻璃迷宫',tag:'探测窄带滤光片后的透射峰',select:4,
    create:()=>sceneOf('玻璃迷宫',[
      make('light',142,428,{size:108,power:170}),
      make('block',441,452,{depth:249,size:474,angle:46,index:1.63,disp:.28}),
      make('splitter',830,504,{angle:45,size:234,ratio:42}),
      make('mirror',830,208,{angle:45,size:242}),
      make('filter',1115,208,{nm:475,band:52}),
      make('filter',1115,504,{nm:620,band:62}),
      make('sensor',1410,365,{size:604})
    ],{exposure:1.12})
  }
];
