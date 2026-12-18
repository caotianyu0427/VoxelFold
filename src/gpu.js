function makeGPU(canvas){
 const gl=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:true,preserveDrawingBuffer:true});
 if(!gl)return null;
 function program(v,f){
  const p=gl.createProgram();
  for(const [type,src] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
   const sh=gl.createShader(type);gl.shaderSource(sh,'#version 300 es\nprecision highp float;\n'+src);gl.compileShader(sh);
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
   gl.attachShader(p,sh);
  }
  gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
  return p;
 }
 const common='uniform mat3 axes;uniform vec2 zoom;uniform vec3 origin;vec4 project(vec3 point){vec3 q=axes*(point-origin);return vec4(q.xy*zoom,-q.z/5000.0,1.0);}';
 const model=program(common+`
  layout(location=0)in vec3 point;layout(location=1)in vec3 normal;layout(location=2)in float occ;
  uniform vec4 cut;out vec3 n;out float ao;out float dist;
  void main(){gl_Position=project(point);n=axes*normal;ao=occ;dist=dot(cut.xyz,point)-cut.w;}`,`
  in vec3 n;in float ao;in float dist;uniform vec3 tint;uniform float alpha;out vec4 col;
  void main(){
   if(dist>0.0)discard;
   vec3 N=normalize(n);if(N.z<0.0)N=-N;
   vec3 L=normalize(vec3(-.42,.58,.7));vec3 H=normalize(L+vec3(0.,0.,1.));
   float edge=(1.-N.z)*(1.-N.z);
   float spec=.17*pow(max(0.,dot(N,H)),28.);
   float light=.36+.57*max(0.,dot(N,L))+.09*N.z;
   col=vec4(ao*(tint*light+spec+vec3(.10,.15,.19)*edge),alpha<.35?min(1.,alpha*(.35+2.2*edge)):alpha);
  }`);
 const slice=program(common+`
  uniform vec3 o;uniform vec3 u;uniform vec3 v;out vec2 t;
  void main(){t=vec2(float(gl_VertexID&1),float(gl_VertexID>>1));gl_Position=project(o+(t.x-.5)*u+(t.y-.5)*v);}`,`
  uniform sampler2D tex;in vec2 t;out vec4 col;
  void main(){vec4 c=texture(tex,t);if(c.a<.5)discard;col=vec4(c.rgb,1.);}`);
 const cache=new WeakMap(),texture=gl.createTexture();
 let lastImage;
 function vao(mesh){
  if(cache.has(mesh))return cache.get(mesh);
  let a=gl.createVertexArray();gl.bindVertexArray(a);
  [mesh.positions,mesh.normals,mesh.ao].forEach((v,i)=>{
   gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,v,gl.STATIC_DRAW);
   gl.vertexAttribPointer(i,i===2?1:3,i===2?gl.UNSIGNED_BYTE:gl.FLOAT,i===2,0,0);gl.enableVertexAttribArray(i);
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);gl.bindVertexArray(null);
  cache.set(mesh,a);return a;
 }
 return function draw(layers,view,w,h,plane){
  gl.viewport(0,0,w,h);gl.depthMask(true);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  const {right,up,eye,center,scale,cut}=view;
  const project=p=>{
   gl.useProgram(p);
   const un=k=>gl.getUniformLocation(p,k);
   gl.uniform3fv(un('origin'),center);gl.uniform2f(un('zoom'),2*scale/w,2*scale/h);
   gl.uniformMatrix3fv(un('axes'),false,[0,1,2].flatMap(i=>[right[i],up[i],eye[i]]));
   return un;
  };
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LESS);gl.disable(gl.BLEND);
  if(plane){
   let us=project(slice);gl.bindVertexArray(null);gl.bindTexture(gl.TEXTURE_2D,texture);
   if(lastImage!==plane.img){
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,plane.img.width,plane.img.height,0,gl.RGBA,gl.UNSIGNED_BYTE,plane.img.data);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);lastImage=plane.img;
   }
   for(let q of ['o','u','v'])gl.uniform3fv(us(q),plane[q]);
   gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
  let un=project(model);gl.uniform4fv(un('cut'),cut);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  for(const l of layers){
   gl.bindVertexArray(vao(l.mesh));gl.uniform3fv(un('tint'),l.color);gl.uniform1f(un('alpha'),l.opacity);
   const render=()=>gl.drawElements(gl.TRIANGLES,l.mesh.indices.length,gl.UNSIGNED_INT,0);
   if(l.opacity<1){
    gl.colorMask(false,false,false,false);render();gl.colorMask(true,true,true,true);
    gl.enable(gl.BLEND);gl.depthFunc(gl.EQUAL);gl.depthMask(false);render();
    gl.depthMask(true);gl.depthFunc(gl.LESS);gl.disable(gl.BLEND);
   }else render();
  }
  gl.bindVertexArray(null);
  if(!plane && lastImage){
   gl.bindTexture(gl.TEXTURE_2D,texture);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
   lastImage=null;
  }
 };
}
function drawCPU(canvas,layers,view,w,h,plane){
 const rgb=cpuRender(layers,view,w,h);
 if(plane){
  const {o,u,v,img}=plane,{center,right,up,scale}=view;
  let centerP=o.map((v,j)=>v-center[j]),a=dot(right,u),b=dot(right,v),c=dot(up,u),d=dot(up,v),det=a*d-b*c;
  if(Math.abs(det)>.01){
   const px=dot(centerP,right),py=dot(centerP,up);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const dx=(x+.5-w/2)/scale-px,dy=(h/2-y-.5)/scale-py,
    i=Math.floor((.5+(dx*d-dy*b)/det)*img.width),j=Math.floor((.5+(dy*a-dx*c)/det)*img.height);
    if(i<0||j<0||i>=img.width||j>=img.height)continue;
    const q=(i+j*img.width)*4;
    if(img.data[q+3]){let t=4*(x+y*w);rgb[t]=img.data[q];rgb[t+1]=img.data[q+1];rgb[t+2]=img.data[q+2];rgb[t+3]=255;}
   }
  }
 }
 canvas.getContext('2d').putImageData(new ImageData(rgb,w,h),0,0);
}
