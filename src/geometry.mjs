// World coordinates are in bench units. y points down, positive rotation is clockwise.
export const WIDTH = 1600, HEIGHT = 1000, RAD = Math.PI / 180, TAU = Math.PI * 2;
export const EPS = 1e-4, MAX_OBJECTS = 48, MAX_GLASS = 24;
export const clamp = (x, lo, hi) => x < lo ? lo : x > hi ? hi : x;
export const wrapAngle = a => ((a + 180) % 360 + 360) % 360 - 180;
export const isGlass = type => ['prism', 'lens', 'drop', 'block', 'poly'].includes(type);

export function world(o, x, y) {
  const a = o.angle * RAD, c = Math.cos(a), s = Math.sin(a);
  return { x: o.x + c*x - s*y, y: o.y + s*x + c*y };
}
export function local(o, x, y) {
  const a = o.angle * RAD, c = Math.cos(a), s = Math.sin(a);
  x -= o.x; y -= o.y;
  return { x: c*x + s*y, y: c*y - s*x };
}
export function polygon(o) {
  if (o.type === 'poly') return o.points;
  if (o.type === 'block') {
    const b = o.depth / 2, a = o.size / 2;
    return [[-b,-a],[b,-a],[b,a],[-b,a]];
  }
  // Triangle centred on its centroid. "size" is the length of each equal side.
  const a = o.apex * RAD * 0.5, d = o.size * Math.sin(a), h = o.size * Math.cos(a);
  return [[0,-h*2/3], [d,h/3], [-d,h/3]];
}
export function insidePolygon(points, x, y) {
  let inside = false;
  for (let i=0, j=points.length-1; i<points.length; j=i++) {
    const a=points[j], b=points[i];
    if ((a[1]>y)!==(b[1]>y) && x < a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1])) inside = !inside;
  }
  return inside;
}
export function validPolygon(points) {
  if (!Array.isArray(points) || points.length < 3 || points.length > 24 ||
      points.some(a => !Array.isArray(a) || a.length!==2 || a.some(n => !Number.isFinite(n) || Math.abs(n)>2400))) return false;
  const orient = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const sameSide = (a,b,c,d) => orient(a,b,c)*orient(a,b,d)>0;
  const n=points.length;
  let area=0;
  for (let i=0; i<n; i++) {
    const a=points[i], b=points[(i+1)%n];
    if (Math.hypot(a[0]-b[0], a[1]-b[1])<2) return false;
    area+=a[0]*b[1]-a[1]*b[0];
    for (let j=i+2;j<n;j++) {
      if (i===0 && j===n-1) continue;
      const c=points[j], d=points[(j+1)%n];
      if(Math.max(a[0],b[0])<Math.min(c[0],d[0]) || Math.max(c[0],d[0])<Math.min(a[0],b[0]) ||
         Math.max(a[1],b[1])<Math.min(c[1],d[1]) || Math.max(c[1],d[1])<Math.min(a[1],b[1]))continue;
      if (!sameSide(a,b,c,d) && !sameSide(c,d,a,b)) return false;
    }
  }
  return Math.abs(area)>36;
}

// Circular sagitta controls curvature. Signed curvature is normalised by half-aperture.
// The same equations are used by the analytic intersections and the contour drawing.
export function profile(o) {
  const half=o.size*0.5, sag=half*o.curve/100;
  const edge = o.type==='arc' ? 0 : o.depth * 0.5 - Math.min(0,sag);
  const radius = Math.abs(sag)<1e-8 ? 0 : (half*half+sag*sag)/(2*Math.abs(sag));
  return { half, sag, edge, radius };
}
export function profileAt(p, y) {
  if (!p.radius) return p.edge;
  return p.edge + p.sag + Math.sign(p.sag)*(Math.sqrt(Math.max(0, p.radius*p.radius-y*y))-p.radius);
}
export function contour(o, steps=64) {
  if (o.type==='drop') {
    const r=o.size/2;
    return Array.from({length:steps*2}, (_,i)=>[r*Math.cos(i*Math.PI/steps), r*Math.sin(i*Math.PI/steps)]);
  }
  if (o.type==='prism' || o.type==='block' || o.type==='poly') return polygon(o);
  if (o.type==='lens' || o.type==='arc') {
    const p=profile(o), result=[];
    if (!p.radius) steps=1;
    for (let i=0;i<=steps;i++) {
      const y=p.half*(2*i/steps-1);
      result.push([profileAt(p,y),y]);
    }
    if (o.type==='lens') {
      for (let i=steps; i>=0; i--) result.push([-result[i][0],result[i][1]]);
    }
    return result;
  }
  return [[0,-o.size*0.5],[0,o.size*0.5]];
}
export function contains(o, x, y) {
  const q=local(o,x,y);
  if (o.type==='drop') return q.x*q.x + q.y*q.y < o.size*o.size/4;
  if (o.type==='lens') return Math.abs(q.y)<o.size*0.5 && Math.abs(q.x)<profileAt(profile(o),q.y);
  if (o.type==='prism'||o.type==='block'||o.type==='poly') return insidePolygon(polygon(o),q.x,q.y);
  return false;
}
export function bounds(o) {
  if (o.type==='light') {
    const half=Math.max(o.size/2+7, 20);
    return {left:-42, right:5, top:-half, bottom:half};
  }
  const points=contour(o,24);
  let left=Infinity, right=-Infinity, top=Infinity, bottom=-Infinity;
  for (const [x,y] of points) {
    left=Math.min(left,x); right=Math.max(right,x); top=Math.min(top,y); bottom=Math.max(bottom,y);
  }
  return {left,right,top,bottom};
}
export function hitObject(o, x, y, margin) {
  const p=local(o,x,y);
  if (o.type==='light') {
    const b=bounds(o);
    return p.x>=b.left-margin && p.x<=margin+b.right && Math.abs(p.y)<=b.bottom+margin;
  }
  if (isGlass(o.type) && contains(o,x,y)) return true;
  const pts=contour(o,32);
  for (let i=0,j=pts.length-1;i<pts.length;j=i++) {
    if (!i && !isGlass(o.type)) continue;
    const [ax,ay]=pts[j], [bx,by]=pts[i], vx=bx-ax, vy=by-ay;
    const k=clamp(((p.x-ax)*vx+(p.y-ay)*vy)/(vx*vx+vy*vy || 1),0,1);
    if ((p.x-ax-k*vx)**2+(p.y-ay-k*vy)**2 <= margin**2) return true;
  }
  return false;
}
export function compileGeometry(objects) {
  const surfaces=[], media=[], lights=[], sensors=[];
  for (const o of objects) {
    if (o.hidden) continue;
    if (o.type==='light') {
      lights.push({o, c:Math.cos(o.angle*RAD), s:Math.sin(o.angle*RAD)});
      continue;
    }
    const bit = isGlass(o.type) ? 1 << media.length : 0;
    if (bit) media.push(o);
    const sensor = o.type==='sensor' ? sensors.push(o)-1 : -1;
    function line(a,b) {
      const pa=world(o,...a), pb=world(o,...b), vx=pb.x-pa.x, vy=pb.y-pa.y;
      const len=Math.hypot(vx,vy), nx=vy/len, ny=-vx/len;
      surfaces.push({o,bit,sensor,kind:0,x:pa.x,y:pa.y,nx,ny,len,r:0,cut:0});
    }
    function circle(cx,r,side,cut) {
      const p=world(o,cx,0), nx=side*Math.cos(o.angle*RAD), ny=side*Math.sin(o.angle*RAD);
      surfaces.push({o,bit,sensor,kind:1,x:p.x,y:p.y,nx,ny,len:0,r,cut});
    }
    if (o.type==='drop') {
      circle(0,o.size/2,0,-1);
    } else if (o.type==='lens' || o.type==='arc') {
      const {half,sag,edge,radius:r}=profile(o);
      for (const dir of o.type==='arc'?[1]:[1,-1]) {
        if (r) circle(dir*(edge+sag-Math.sign(sag)*r),r,dir*Math.sign(sag),r-Math.abs(sag));
        else line([dir*edge,-half],[dir*edge,half]);
      }
      if (o.type==='lens') {
        line([-edge,-half],[edge,-half]);
        line([-edge,half],[edge,half]);
      }
    } else if (bit) {
      const pts=polygon(o);
      for (let i=0;i<pts.length;i++) line(pts[i],pts[(i+1)%pts.length]);
    } else line([0,-o.size/2],[0,o.size/2]);
  }
  return {surfaces,media,lights,sensors};
}

// Return the nearest positive intersection. Reuse a hit record on the hot path.
export function intersect(surfaces, x,y,dx,dy, hit, maxDistance=1e8) {
  let t=maxDistance, chosen=null, nx=0,ny=0,u=0,tied=false;
  for (let i=0; i<surfaces.length; i++) {
    const f=surfaces[i], px=x-f.x, py=y-f.y;
    if (!f.kind) {
      const den=dx*f.nx + dy*f.ny;
      if (Math.abs(den)<1e-10) continue;
      const d=-(px*f.nx+py*f.ny)/den;
      if (d<=EPS||d>t+1e-6||d>maxDistance) continue;
      const at=(py+dy*d)*f.nx-(px+dx*d)*f.ny;
      if (at < -1e-7 || at>f.len+1e-7) continue;
      const shared=chosen && d>=t-1e-6;
      if(shared && !(chosen.bit&&f.bit))continue;
      tied=!!shared;
      if(shared)continue;
      t=d; chosen=f; nx=f.nx; ny=f.ny; u=clamp(at/f.len,0,1);
    } else {
      const b=px*dx+py*dy, c=px*px+py*py-f.r*f.r, det=b*b-c;
      if (det<=1e-10) continue;
      const root=Math.sqrt(det);
      let d=-b-root;
      if (d<=EPS || (px+dx*d)*f.nx+(py+dy*d)*f.ny < f.cut-EPS) d=-b+root;
      if (d<=EPS || d>t+1e-6 || d>maxDistance || (px+dx*d)*f.nx+(py+dy*d)*f.ny < f.cut-EPS) continue;
      const shared=chosen && d>=t-1e-6;
      if(shared && !(chosen.bit&&f.bit))continue;
      tied=!!shared;
      if(shared)continue;
      t=d; chosen=f; nx=(px+dx*t)/f.r; ny=(py+dy*t)/f.r; u=0;
    }
  }
  hit.t=t; hit.f=chosen; hit.nx=nx; hit.ny=ny; hit.u=u;hit.tied=tied;
  return chosen;
}
