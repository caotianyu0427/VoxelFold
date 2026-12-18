'use strict';
require('../src/mesh.js');
const assert=require('node:assert/strict');

function solid(v,f) {
  const {nx,ny,nz,sx,sy,sz}=v, mask=new Uint8Array(nx*ny*nz);
  for(let z=0,i=0;z<nz;++z)for(let y=0;y<ny;++y)for(let x=0;x<nx;++x) {
    mask[i++]=+f((x-(nx-1)/2)*sx,(y-(ny-1)/2)*sy,(z-(nz-1)/2)*sz);
  }
  return makeMesh(mask,v);
}
function check(m,center=[0,0,0],outward=true) {
  const {positions:p, normals:n, indices:t}=m, nv=p.length/3;
  assert(p instanceof Float32Array && n instanceof Float32Array && t instanceof Uint32Array);
  assert.equal(n.length,p.length);
  assert.equal(t.length%3,0);
  assert(t.length>0);
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],edges=new Map();
  let vol=0;
  for(let j=0; j<p.length; j+=3) {
    let dot=0;
    for(let k=0;k<3;++k) {
      min[k]=Math.min(min[k],p[j+k]);
      max[k]=Math.max(max[k],p[j+k]);
      assert(Number.isFinite(p[j+k]));
      dot+=n[j+k]*(p[j+k]-center[k]);
    }
    if(outward) assert(dot>0, 'inverted vertex normal at '+j);
    assert(Math.abs(Math.hypot(n[j],n[j+1],n[j+2])-1)<1e-6);
  }
  for(let j=0;j<t.length;j+=3){
    for(let k=0;k<3;++k) {
      const a=t[j+k], b=t[j+((k+1)%3)];
      assert(a<nv&&a!==b);
      const e=Math.min(a,b)*nv+Math.max(a,b);
      if(edges.has(e)){assert.notEqual(edges.get(e),a<b); edges.delete(e);}else edges.set(e,a<b);
    }
    const a=t[j]*3,b=t[j+1]*3,c=t[j+2]*3;
    vol+=(p[a]*(p[b+1]*p[c+2]-p[b+2]*p[c+1])+p[a+1]*(p[b+2]*p[c]-p[b]*p[c+2])+p[a+2]*(p[b]*p[c+1]-p[b+1]*p[c]))/6;
  }
  assert.equal(edges.size,0,'non-closed surface');
  assert(vol>0,'inward winding');
  return {nv,nt:t.length/3,min,max,vol};
}
let v={nx:43,ny:52,nz:34,sx:1.3,sy:1,sz:1.7};
const empty=solid(v,()=>false);
assert.equal(empty.indices.length,0);
assert.throws(()=>writeGLB([{mesh:empty}]));
const sphere=solid(v,(x,y,z)=>(x-4)**2+(y+2)**2+(z+4)**2<16**2);
const s=check(sphere,[4,-2,-4]);console.log('off-center sphere',s);
assert(Math.abs(s.vol/(4*Math.PI*16**3/3)-1)<.025);
const cube=solid(v,()=>true);
const c=check(cube);console.log('border closure',c);
for (let i=0;i<3;++i){
  assert(Math.abs(c.min[i]+c.max[i])<.001);
  assert(Math.abs(c.max[i]-[v.nx*v.sx,v.ny*v.sy,v.nz*v.sz][i]/2)<.5);
}
assert(Math.abs(c.vol/(v.nx*v.sx*v.ny*v.sy*v.nz*v.sz)-1)<.01);
const one=solid({nx:1,ny:1,nz:1,sx:1,sy:2,sz:3},()=>true);
assert.equal(check(one).nt,12);
const colors=new Float32Array(sphere.positions.length);
for(let i=0;i<colors.length;++i)colors[i]=i%3===0?1:i%3===1?.5:0;
const layers=[{mesh:cube,name:'Surface',color:[.5,1,0],opacity:.3},{mesh:{...sphere,colors},name:'Sphere',color:[.8,.2,0]},{mesh:empty}];
const output=writeGLB(layers);
assert.deepEqual(output,writeGLB(layers));
const view=new DataView(output.buffer),u=i=>view.getUint32(i,true);
assert.equal(u(0),0x46546c67); assert.equal(u(4),2); assert.equal(u(8),output.length);
assert.equal(u(16),0x4e4f534a);assert.equal(u(12)%4,0);
const json=JSON.parse(new TextDecoder().decode(output.subarray(20,20+u(12))));
const bin=28+u(12);assert.equal(u(bin-4),0x004e4942);assert.equal(u(bin-8),output.length-bin);
assert.equal(json.buffers[0].byteLength,output.length-bin);
assert.equal(json.nodes.length,2);assert.equal(json.nodes[0].name,'Surface');
assert.equal(json.materials[0].alphaMode,'BLEND');
assert(Math.abs(json.materials[0].pbrMetallicRoughness.baseColorFactor[0]-.21404114)<1e-7);
assert.equal(json.materials[1].alphaMode,'OPAQUE');
for(const a of json.accessors) {
  const b=json.bufferViews[a.bufferView];
  assert.equal(b.byteLength,a.count*(a.type==='SCALAR'?4:12));
  assert.equal(b.byteOffset%4,0);
  assert(b.byteOffset+b.byteLength<=output.length-bin);
}
function get(i) {
  const a=json.accessors[i],b=json.bufferViews[a.bufferView];
  return new (a.componentType===5125?Uint32Array:Float32Array)(output.buffer,bin+b.byteOffset,b.byteLength/4);
}
const prim=json.meshes[1].primitives[0], attr=prim.attributes;
assert.deepEqual(get(prim.indices),sphere.indices);
const p=get(attr.POSITION), n=get(attr.NORMAL), col=get(attr.COLOR_0);
for(let i=0;i<p.length;i+=3){
  for(let k=0;k<3;++k) {
    const j=i+[0,2,1][k], sign=k===2?-1:1;
    assert(Math.abs(p[i+k]-sign*sphere.positions[j]/1000)<1e-8);
    assert.equal(n[i+k],sign*sphere.normals[j]);
  }
  assert(Math.abs(col[i+1]-.21404114)<1e-7 && col[i]===1 && col[i+2]===0);
}
console.log('glTF readback passed',output.length,'bytes');
v={nx:200,ny:200,nz:200,sx:1,sy:1,sz:1};
console.time('200^3 + mesh');
const big=solid(v,(x,y,z)=>x*x+y*y+z*z<90**2);
console.timeEnd('200^3 + mesh');
console.log(big.positions.length/3,'vertices',big.indices.length/3,'triangles');
console.log('all mesh tests passed');
