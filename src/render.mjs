import { WIDTH, HEIGHT, clamp } from './geometry.mjs';
import { STRIDE } from './optics.mjs';

const vertexLine=`#version 300 es
precision highp float;
layout(location=0) in vec4 ab;
layout(location=1) in vec3 power;
layout(location=2) in vec2 opticalLength;
uniform vec2 size;
uniform float radius;
out vec3 color;
out float edge;
out float travelled;
void main() {
  float end=gl_VertexID<2 ? 0. : 1.;
  edge=(gl_VertexID % 2)==0 ? -1. : 1.;
  vec2 scale=size/vec2(1600.,1000.);
  vec2 v=(ab.zw-ab.xy)*scale;
  vec2 normal=vec2(-v.y,v.x)/max(length(v),1e-6);
  vec2 p=mix(ab.xy,ab.zw,end)*scale + edge*radius*normal;
  gl_Position=vec4((p/size*2.-1.)*vec2(1.,-1.),0.,1.);
  color=power/radius;
  travelled=mix(opticalLength.x,opticalLength.y,end);
}`;
const fragmentLine=`#version 300 es
precision highp float;
in vec3 color;
in float edge;
in float travelled;
uniform float pulse, trail;
out vec4 pixel;
void main(){
  float falloff=max(0.,1.-abs(edge));
  if (pulse>=0.) {
    float age=pulse-travelled;
    falloff*=.033+3.8*smoothstep(-6.,0.,age)*exp(-max(age,0.)/trail);
  }
  pixel=vec4(falloff*color,0.);
}`;
const vertexQuad=`#version 300 es
precision highp float;
out vec2 uv;
void main() {
  uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
  gl_Position=vec4(2.*uv-1.,0.,1.);
}`;
const fragmentDown=`#version 300 es
precision highp float;
in vec2 uv;
uniform highp sampler2D source;
uniform vec2 stepUV;
uniform float scale;
uniform bool first;
out vec4 pixel;
vec3 tap(vec2 d) {
  vec3 v=texture(source,uv+d*stepUV).rgb;
  return first ? min(v*scale,vec3(4.0)) : v;
}
void main() {
  // Four taps on the first level, then a wider, tent-like low pass.
  vec3 sum=tap(vec2(-.5,-.5))+tap(vec2(.5,-.5))+tap(vec2(-.5,.5))+tap(vec2(.5,.5));
  if(first) sum*=.25;
  else {
    sum*=.125;
    sum+=.125*(tap(vec2(1.5,0.))+tap(vec2(-1.5,0.))+tap(vec2(0.,1.5))+tap(vec2(0.,-1.5)));
  }
  pixel=vec4(sum,1.);
}`;
const fragmentFilm=`#version 300 es
precision highp float;
in vec2 uv;
uniform highp sampler2D source;
uniform highp sampler2D blur0;
uniform highp sampler2D blur1;
uniform highp sampler2D blur2;
uniform highp sampler2D blur3;
uniform highp sampler2D blur4;
uniform highp sampler2D blur5;
uniform float scale, glow;
out vec4 pixel;
vec3 film(vec3 v){
  float peak=max(max(v.r,v.g),v.b);
  vec3 mapped=v*((1.-exp(-peak*1.12))/max(peak,.000001));
  mapped=mix(mapped,1.-exp(-v),.18);
  return pow(max(vec3(0.),mapped),vec3(.63));
}
void main() {
  vec3 direct=texture(source,uv).rgb*scale;
  vec3 halo=texture(blur0,uv).rgb*.115 + texture(blur1,uv).rgb*.105 +
            texture(blur2,uv).rgb*.09 + texture(blur3,uv).rgb*.065 +
            texture(blur4,uv).rgb*.045 + texture(blur5,uv).rgb*.025;
  vec3 light=film(direct+halo*glow);
  // Half a code value of triangular dither in the darker falloff.
  float d=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  pixel=vec4(light+(d-.5)/255.,1.);
}`;

function program(gl,vert,frag) {
  const p=gl.createProgram();
  for (const [kind,src] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]) {
    const sh=gl.createShader(kind);
    gl.shaderSource(sh,src); gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(p,sh); gl.deleteShader(sh);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const uniforms={};
  for(let i=0,n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i<n;i++){
    const name=gl.getActiveUniform(p,i).name;
    uniforms[name]=gl.getUniformLocation(p,name);
  }
  return {p,u:uniforms};
}
function attachment(gl,w,h,hdr) {
  const tex=gl.createTexture(), fb=gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D,tex);
  const filter=hdr?gl.NEAREST:gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texStorage2D(gl.TEXTURE_2D,1,hdr?gl.RGBA32F:gl.RGBA16F,w,h);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteTexture(tex); gl.deleteFramebuffer(fb);
    throw new Error('显存不足，光场纹理创建失败');
  }
  return {w,h,tex,fb};
}
class WebGLLight {
  constructor(canvas) {
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:true});
    if(!gl || !gl.getExtension('EXT_color_buffer_float') || !gl.getExtension('EXT_float_blend')) throw new Error('浮点混合不可用');
    this.canvas=canvas; this.gl=gl; this.hardware=true;
    this.beam=program(gl,vertexLine,fragmentLine);
    this.down=program(gl,vertexQuad,fragmentDown);
    this.film=program(gl,vertexQuad,fragmentFilm);
    this.vao=gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.vbo=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,this.vbo);
    for(const [i,n,offset] of [[0,4,0],[1,3,16],[2,2,28]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,n,gl.FLOAT,false,STRIDE*4,offset);
      gl.vertexAttribDivisor(i,1);
    }
    gl.bindVertexArray(null);
    this.levels=[];
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE,gl.ONE);
    gl.clearColor(0,0,0,1);
  }
  freeTextures(){
    const gl=this.gl;
    for(const a of this.levels) {gl.deleteTexture(a.tex);gl.deleteFramebuffer(a.fb);}
    this.levels=[];
  }
  resize(w,h) {
    if(this.w===w && this.h===h) return;
    const gl=this.gl;
    this.freeTextures();
    this.w=this.canvas.width=w; this.h=this.canvas.height=h;
    for(let i=0;i<7;i++) {
      this.levels.push(attachment(gl,w,h,i===0));
      w=Math.max(1,Math.ceil(w*.5)); h=Math.max(1,Math.ceil(h*.5));
    }
    this.clear();
  }
  clear() {
    const gl=this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.levels[0].fb);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  draw(data,pulse=-1,trail=104) {
    if(!data.length) return;
    const gl=this.gl,{p,u}=this.beam;
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.levels[0].fb);
    gl.viewport(0,0,this.w,this.h);
    gl.enable(gl.BLEND);gl.useProgram(p);
    gl.uniform2f(u.size,this.w,this.h);
    gl.uniform1f(u.radius,Math.max(1.05,this.w/WIDTH*.9));
    gl.uniform1f(u.pulse,pulse);
    gl.uniform1f(u.trail,trail);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,data.length/STRIDE);
    gl.bindVertexArray(null);gl.disable(gl.BLEND);
  }
  show(samples,exposure,bloom) {
    const gl=this.gl, scale=exposure*74*this.w/WIDTH/Math.max(1,samples), levels=this.levels;
    if(gl.isContextLost()) throw new Error('图形设备已重置');
    gl.useProgram(this.down.p);
    const u=this.down.u;
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.source,0);
    gl.uniform1f(u.scale,scale);
    for(let i=1;i<levels.length;i++) {
      const a=levels[i-1], b=levels[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER,b.fb);gl.viewport(0,0,b.w,b.h);
      gl.bindTexture(gl.TEXTURE_2D,a.tex);
      gl.uniform2f(u.stepUV,1/a.w,1/a.h);
      gl.uniform1i(u.first,i===1?1:0);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,this.w,this.h);
    gl.useProgram(this.film.p);
    const f=this.film.u;
    for(let i=0;i<levels.length;i++){
      gl.activeTexture(gl.TEXTURE0+i);
      gl.bindTexture(gl.TEXTURE_2D,levels[i].tex);
      gl.uniform1i(i===0?f.source:f['blur'+(i-1)],i);
    }
    gl.uniform1f(f.scale,scale);gl.uniform1f(f.glow,bloom);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.activeTexture(gl.TEXTURE0);
  }
  dispose() {
    this.freeTextures();
    const gl=this.gl;
    gl.deleteBuffer(this.vbo);gl.deleteVertexArray(this.vao);
    for(const p of [this.down,this.film,this.beam]) gl.deleteProgram(p.p);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

// CPU line splats for machines without float blending, and for small thumbnails.
class SoftwareLight {
  constructor(canvas) {
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    this.hardware=false;
  }
  resize(w,h) {
    if(this.w===w && this.h===h) return;
    this.w=this.canvas.width=w; this.h=this.canvas.height=h;
    this.buffer=new Float32Array(w*h*3);
    this.image=this.ctx.createImageData(w,h);
  }
  clear(){this.buffer.fill(0);}
  draw(data,pulse=-1,trail=104) {
    const w=this.w,h=this.h,scale=w/WIDTH,buf=this.buffer;
    for (let i=0;i<data.length;i+=STRIDE) {
      let x0=data[i]*scale-.5,y0=data[i+1]*scale-.5,x1=data[i+2]*scale-.5,y1=data[i+3]*scale-.5;
      let start=data[i+7],end=data[i+8];
      const steep=Math.abs(y1-y0)>Math.abs(x1-x0);
      if(steep) {let t=x0;x0=y0;y0=t;t=x1;x1=y1;y1=t;}
      if(x1<x0) {let t=x0;x0=x1;x1=t;t=y0;y0=y1;y1=t;t=end;end=start;start=t;}
      const len=x1-x0;
      if(len<=1e-6) continue;
      const slope=(y1-y0)/len;
      const k=Math.sqrt(1+slope*slope),dk=(end-start)/len;
      const r=data[i+4]*k,g=data[i+5]*k,b=data[i+6]*k;
      const max=steep?h:w, cross=steep?w:h, step=steep?3:w*3, delta=steep?w*3:3;
      const a=Math.max(0,Math.round(x0)),z=Math.min(max-1,Math.round(x1));
      let y=y0+slope*(a-x0);
      for (let x=a;x<=z;x++,y+=slope) {
        const ix=Math.floor(y),idx=x*delta+ix*step;
        let weight=1;
        if(x===a||x===z) weight=Math.min(x+.5,x1)-Math.max(x-.5,x0);
        if(pulse>=0) {
          const age=pulse-start-(x-x0)*dk;
          weight*=.033+(age>=0?3.8*Math.exp(-age/trail):0);
        }
        const u=(y-ix)*weight, v=weight-u;
        if(ix>=0 && ix<cross) {buf[idx]+=v*r;buf[idx+1]+=v*g;buf[idx+2]+=v*b;}
        if(ix>=-1 && ix+1<cross) {buf[idx+step]+=u*r;buf[idx+step+1]+=u*g;buf[idx+step+2]+=u*b;}
      }
    }
  }
  show(samples,exposure,bloom) {
    const out=this.image.data,buf=this.buffer,k=exposure*74*this.w/WIDTH/Math.max(1,samples);
    for(let i=0,j=0;i<buf.length;i+=3,j+=4){
      const v=k*Math.max(buf[i],buf[i+1],buf[i+2]);
      if(v>0) {
        const mul=k*(1-Math.exp(-v*1.12))/v;
        out[j]=255*Math.pow(buf[i]*mul,.63);
        out[j+1]=255*Math.pow(buf[i+1]*mul,.63);
        out[j+2]=255*Math.pow(buf[i+2]*mul,.63);
      } else out[j]=out[j+1]=out[j+2]=0;
      out[j+3]=255;
    }
    const ctx=this.ctx;
    ctx.putImageData(this.image,0,0);
    if(bloom>0) {
      ctx.save(); ctx.globalCompositeOperation='screen';
      for(const [size,opacity] of [[5,.32],[20,.17],[50,.09]]) {
        ctx.filter='blur('+Math.max(.7,size*this.w/WIDTH)+'px)';
        ctx.globalAlpha=clamp(bloom*opacity,0,1);
        ctx.drawImage(this.canvas,0,0);
      }
      ctx.restore();
    }
  }
  dispose(){this.buffer=null;this.image=null;}
}
export function createRenderer(software=false) {
  if(!software) {
    const canvas=document.createElement('canvas');
    try {return new WebGLLight(canvas);}
    catch(err) {canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();}
  }
  return new SoftwareLight(document.createElement('canvas'));
}
