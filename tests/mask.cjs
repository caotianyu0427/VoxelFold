'use strict';
const assert=require('node:assert/strict');
require('../src/mask.js');
function phantom(spacing,noise=6) {
  const [sx,sy,sz]=spacing,[nx,ny,nz]=[sx,sy,sz].map(v=>Math.ceil(172/v)),N=nx*ny*nz;
  const data=new Uint8Array(N),brainRef=new Uint8Array(N),headRef=new Uint8Array(N);
  let seed=123;
  for(let z=0,i=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,i++) {
    const xx=(x-nx/2)*sx,yy=(y-ny/2)*sy,zz=(z-nz/2)*sz;
    const rad=Math.sqrt((xx/.9)**2+yy**2+(zz/1.05)**2);
    const vent=xx*xx+yy*yy+zz*zz<100;
    const signal=rad<57&&!vent ? 121+Math.sin(xx+yy+zz)*12 : rad>66&&rad<71 ? 195 : 0;
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    data[i]=Math.min(255,signal+(seed/4294967296)*noise);
    headRef[i]=+(rad<71); brainRef[i]=+(rad<57&&!vent);
  }
  return {nx,ny,nz,sx,sy,sz,data,headRef,brainRef};
}
function dice(a,b) {
  let both=0,den=0;
  for(let i=0;i<a.length;i++){den+=a[i]+b[i];both+=a[i]*b[i];}
  return 2*both/den;
}
for(const sp of [[2,2,2],[2,2,4],[4,2,2],[2,4,2],[1,1,1]]) {
  const v=phantom(sp,sp[0]===4?30:6),start=performance.now(),r=segmentMRI(v);
  const dh=dice(v.headRef,r.head),db=dice(v.brainRef,r.brain);
  console.log(sp,Math.round(performance.now()-start)+'ms',r.settings,r.warnings,dh,db);
  assert.ok(dh>.95&&db>.95);
  assert.ok(r.brain.every((val,i)=>val>=0&&val<=r.head[i]&&r.head[i]<=1));
  if(sp[0]===sp[1]&&sp[1]===sp[2]&&sp[0]===2) {
    assert.deepEqual(segmentMRI(v),r);
    const x=segmentMRI(v,{headThreshold:55,brainThreshold:252,erosionMM:5});
    assert.equal(x.settings.headThreshold,55);
    assert.equal(x.settings.erosionMM,5);
    assert.ok(!x.brain.some(Boolean)&&x.warnings.length);
    v.data.fill(0);
    assert.ok(!segmentMRI(v).head.some(Boolean));
  }
}
assert.throws(()=>segmentMRI({nx:1,ny:1,nz:0,sx:0,sy:1,sz:1,data:new Uint8Array()}));
