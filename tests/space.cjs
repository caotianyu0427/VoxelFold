'use strict';
// No browser, filesystem fixtures or real images are needed.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
class ImageData{
  constructor(width,height){
    this.width=width; this.height=height;
    this.data=new Uint8ClampedArray(width*height*4);
  }
}
const context=vm.createContext({ImageData,Math});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/space.js'),'utf8'),context);
const {basis,planeSpec,pixelAt,paintPlane,labelAt,maskIndex,clipPose,camera,dot}=context;
const identity=[[1,0,0],[0,1,0],[0,0,1]];
const permutations=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
const volume={nx:9,ny:8,nz:7,sx:.46,sy:.81,sz:2.71,geometry:true};
const n=volume.nx*volume.ny*volume.nz;
volume.data=Float32Array.from({length:n},(_,i)=>14+(i*37)%242);
const state={volume,parts:[]};
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,'expected '+x+' to match '+y);
const product=(a,b)=>a.map(row=>b.map(col=>dot(row,col)));
const transpose=a=>a.map((_,i)=>a.map(row=>row[i]));
const xRotation=r=>[[1,0,0],[0,Math.cos(r),Math.sin(r)],[0,-Math.sin(r),Math.cos(r)]];
const zRotation=r=>[[Math.cos(r),Math.sin(r),0],[-Math.sin(r),Math.cos(r),0],[0,0,1]];
function frame(x,y,z){
  const rad=Math.PI/180;
  return product(product(zRotation(z*rad),transpose(xRotation(x*rad))),transpose(zRotation(y*rad)));
}
let planes=0,pixels=0;
function verifyPose(p){
  const {yaw,pitch}=clipPose(p),cam=camera(yaw,pitch);
  assert.ok(Number.isFinite(yaw)&&Math.abs(pitch)<=Math.PI/2);
  const a=dot(cam.right,p.u)/p.width,b=dot(cam.right,p.v)/p.height;
  const c=-dot(cam.up,p.u)/p.width,d=-dot(cam.up,p.v)/p.height;
  assert.ok(a>.40 && d>.40,'a displayed direction is reversed');
  assert.ok(a*d-b*c>.40,'projection is mirrored or edge-on');
  planes++;
}
function verifyGrid(dirs,geometry=true){
  volume.dirs=dirs; volume.geometry=geometry;
  const b=basis(volume);
  if(!geometry){
    assert.deepEqual(Array.from(b.perm),[0,1,2]);
    assert.deepEqual(Array.from(b.signs),[1,1,1]);
    b.dirs.forEach((d,k)=>assert.deepEqual(Array.from(d),identity[k]));
  }
  for(let axis=0;axis<3;axis++){
    const p=planeSpec(b,axis);
    verifyPose(p);
    if(geometry){
      // Positive LPS axes correspond to left, posterior, superior.
      assert.ok(p.u[axis===0?1:0]>0);
      assert.ok(axis===2?p.v[1]>0:p.v[2]<0);
    }
    const cur=[2,3,1],slice=paintPlane(state,b,p,cur,255,127.5,false);
    const stride=[1,volume.nx,volume.nx*volume.ny];
    for(const [x,y] of [[0,0],[p.w-1,p.h-1],[3,5],[p.w-1,2]]){
      const r=cur.slice(); pixelAt(r,p,x,y);
      assert.equal(r[p.k],cur[p.k]);
      const pixel=(y*p.w+x)*4;
      const voxel=volume.data[dot(stride,r)];
      assert.deepEqual(Array.from(slice.img.data.subarray(pixel,pixel+4)),[voxel,voxel,voxel,255]);
      const pos=slice.o.map((t,j)=>t+((x+.5)/p.w-.5)*slice.u[j]+((y+.5)/p.h-.5)*slice.v[j]);
      // Physical voxel centers, including the through-plane offset and anisotropy.
      for(let j=0;j<3;j++){
        const expected=(r[j]-(b.dims[j]-1)/2)*b.sp[j];
        close(dot(pos,b.dirs[j]),expected);
      }
      pixels++;
    }
    assert.deepEqual(cur,[2,3,1]);
  }
}
// Include the near-axial regression where a one-degree tilt reversed both axes.
for(const angles of [[0,0,0],[1,0,0],[-1,0,0],[.001,90,0],[-.001,90,0],[22,-13,11],
  [45,0,0],[-45,0,0],[68,92,-40],[-79,64,29],[130,-82,170],[89.997,-40,20]]){
  const axes=frame(...angles);
  for(const perm of permutations)for(let flags=0;flags<8;flags++){
    const dirs=perm.map((k,j)=>axes[k].map(x=>(flags&(1<<j))?-x:x));
    verifyGrid(dirs);
  }
}
verifyGrid(frame(75,-20,10),false);
let seed=17;
function deg(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed*360/4294967296-180;}
volume.geometry=true;
for(let i=0;i<4096;i++){
  volume.dirs=frame(deg(),deg(),deg());
  const b=basis(volume);
  for(let j=0;j<3;j++)verifyPose(planeSpec(b,j));
}
// Native integer labels take priority over resampled candidates.
volume.dirs=identity;
const b=basis(volume),g={nx:3,ny:4,nz:2};
state.g=g;
state.mask=Uint8Array.from({length:24},(_,i)=>1+i);
const cur=[8,7,6];
assert.equal(maskIndex(g,b.dims,cur),23);
assert.equal(labelAt(state,b,cur),24);
volume.labels=new Uint16Array(n);volume.labels[n-1]=320;
assert.equal(labelAt(state,b,cur),320);
assert.equal(labelAt(state,b,[0,0,0]),0);
const p=planeSpec(b,2);
state.parts=[{id:320,visible:true,opacity:1,color:[1,0,0]}];
const rgba=()=>Array.from(paintPlane(state,b,p,cur,255,127.5,true).img.data.slice(-4));
assert.ok(rgba()[0]>rgba()[1]);
state.parts[0].visible=false;
assert.equal(rgba()[0],volume.data[n-1]);
volume.displayInverted=true;
assert.equal(rgba()[0],255-volume.data[n-1]);
console.log('Passed',planes,'plane orientations and',pixels,'voxel-to-texture checks, including obliquity, reflections, unknown geometry and overlays.');
