'use strict';
const assert=require('node:assert/strict');
require('../src/demo.js');
const v=makeDemo(),again=makeDemo();
const {nx,ny,nz,sx,sy,sz,data,labels}=v;
const n=nx*ny*nz,plane=nx*ny;
assert(data instanceof Float32Array && labels instanceof Uint16Array);
assert.equal(data.length,n);
assert.equal(labels.length,n);
assert.deepEqual(v.origin,[-(nx-1)*sx/2,-(ny-1)*sy/2,-(nz-1)*sz/2]);
assert.deepEqual(v.dirs,[[1,0,0],[0,1,0],[0,0,1]]);
assert(v.geometry&&v.spacingKnown&&!v.displayInverted);
const equalBytes=(a,b)=>Buffer.from(a.buffer).equals(Buffer.from(b.buffer));
assert(equalBytes(data,again.data)&&equalBytes(labels,again.labels),'deterministic signal and labels');
const sizes=new Uint32Array(7);
for(let p=0;p<n;p++){
  const k=labels[p],x=p%nx,y=(p%plane/nx)|0;
  if(!Number.isFinite(data[p])||data[p]<0||data[p]>255||k>6)throw Error('invalid sample');
  if(k!==0){
    if(x===0||x===nx-1||y===0||y===ny-1||p<plane||p>=n-plane)throw Error('clipped region');
    if((k===1&&x>=nx/2)||(k===2&&x<nx/2))throw Error('LPS side mismatch');
    sizes[k]++;
  }
}
assert(sizes.slice(1).every(n=>n>1000));
const regions=labels.slice(),queue=new Uint32Array(Math.max(...sizes)),components=Array(7).fill(0);
const offsets=[-1,1,-nx,nx,-plane,plane];
for(let i=0;i<n;i++) {
  const k=regions[i];
  if(!k)continue;
  components[k]++;
  let count=1;
  queue[0]=i;regions[i]=0;
  for(let j=0;j<count;j++)for(const off of offsets) {
    const p=queue[j]+off;
    if(regions[p]===k){regions[p]=0;queue[count++]=p;}
  }
}
// Two separated cavities, five other regions each with one component.
assert.deepEqual(components,[0,1,1,1,1,2,1]);
console.log('Synthetic phantom: deterministic signal, orientation, margins, six labeled regions and connectivity passed.');
