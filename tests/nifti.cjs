'use strict';
const assert = require('node:assert/strict');
require('../src/nifti.js');
const {parse,checkGrid} = globalThis.Nifti;
let checks=0;
function valid(cond) {assert.ok(cond); checks++;}
function equal(a,b) {assert.deepEqual(a,b);checks++;}
function close(a,b) {valid(a.length===b.length && a.every((x,i)=>Math.abs(x-b[i])<1e-5));}
function fails(fn) {assert.throws(fn, e=>e instanceof Error && /^[a-zA-Z][^|]*$/.test(e.message)); checks++;}
function sample(options={}) {
  const {le=true, type=4, bits=16, bytes=bits/8, method='setInt16', q=1, s=0,
         spacing=[0.8,1,2], origin=[1,2,3], units=2, rotation=[0,0,0], qfac=1,
         slope=1, intercept=0, offset=352, val=i=>i%4, shape=[4,3,2], rank=3,
         affine=[0.8,0,0,1, 0,1,0,2, 0,0,2,3]} = options;
  const b=new ArrayBuffer(offset+24*bytes), dv=new DataView(b);
  dv.setInt32(0,348,le);
  dv.setUint32(344,0x6e2b3100,false);
  const i=(p,x)=>dv.setInt16(p,x,le), f=(p,x)=>dv.setFloat32(p,x,le);
  [rank,...shape].forEach((x,j)=>i(40+2*j,x));
  i(70,type); i(72,bits); f(76,qfac);
  spacing.forEach((x,j)=>f(80+4*j,x));
  f(108,offset); f(112,slope); f(116,intercept); dv.setUint8(123,units);
  i(252,q); i(254,s);
  [...rotation,...origin].forEach((x,j)=>f(256+4*j,x));
  affine.forEach((x,j)=>f(280+j*4,x));
  for(let j=0;j<24;j++) dv[method](offset+j*bytes,val(j),le);
  return b;
}
const vol=parse(sample());
equal([vol.nx,vol.ny,vol.nz],[4,3,2]);
close([vol.sx,vol.sy,vol.sz],[0.8,1,2]);
equal(vol.origin,[-1,-2,3]);
equal(vol.dirs,[[-1,0,0],[0,-1,0],[0,0,1]]);
valid(vol.geometry && vol.spacingKnown && vol.data instanceof Float32Array);
equal(vol.warnings,[]);
for(const le of [true,false]) {
  const types = [
    [2,8,'setUint8',240], [4,16,'setInt16',-312], [8,32,'setInt32',-100000],
    [16,32,'setFloat32',-1.5],[64,64,'setFloat64',13.125],[256,8,'setInt8',-85],
    [512,16,'setUint16',53000],[768,32,'setUint32',2147483648],
    [1024,64,'setBigInt64',-4521n],[1280,64,'setBigUint64',52781n]
  ];
  for(const [type,bits,method,x] of types) {
    const b=sample({le,type,bits,method,offset:400,val:i=>i===23?x:(typeof x==='bigint'?0n:0)});
    const v=parse(b);equal(v.data[23],Number(x));equal(v.data[0],0);
  }
}
const padded=new Uint8Array(512);
padded.set(new Uint8Array(sample()),4);
equal(parse(padded.subarray(4)).data,vol.data);
equal(parse(sample({slope:2,intercept:-10})).data[3],-4);
equal(parse(sample({slope:0,intercept:42})).data[3],3);
equal(parse(sample({slope:NaN,intercept:NaN})).data[3],3);
equal(parse(sample({rank:4,shape:[4,3,2,1]})).data,vol.data);
const rz=parse(sample({rotation:[0,0,Math.SQRT1_2],qfac:-1}));
close(rz.dirs.flat(),[0,-1,0,1,0,0,0,0,-1]);
const rx=parse(sample({rotation:[1,0,0],qfac:-1}));
close(rx.dirs.flat(),[-1,0,0,0,1,0,0,0,1]);
equal(parse(sample({qfac:0})).dirs,vol.dirs);
const sf=parse(sample({q:0,s:2,spacing:[9,9,9],affine:[0,-2,0,4, 1,0,0,-8, 0,0,-3,9]}));
equal(sf.origin,[-4,8,9]);equal(sf.dirs,rz.dirs.map(a=>a.map(x=>Math.abs(x)<0.00001?0:Math.sign(x))));
equal([sf.sx,sf.sy,sf.sz],[1,2,3]);
const fallback=parse(sample({q:0,s:0}));
valid(!fallback.geometry && fallback.spacingKnown && fallback.warnings.length===1);
const micro=parse(sample({units:3|8,spacing:[800,1000,2000],origin:[1000,2000,3000]}));
equal(micro.origin,vol.origin);close([micro.sx,micro.sy,micro.sz],[.8,1,2]);
const metres=parse(sample({units:1,s:1,affine:[.0008,0,0,.001,0,.001,0,.002,0,0,.002,.003]}));
close(metres.origin,vol.origin); close([metres.sx,metres.sy,metres.sz],[.8,1,2]);
const unknown=parse(sample({units:0}));
valid(!unknown.spacingKnown && unknown.geometry && unknown.warnings.length===1);
for(const buf of [null,{},sample().slice(0,350),sample().slice(0,-1),new ArrayBuffer(400)]) fails(()=>parse(buf));
for(const opts of [
  {type:128}, {rank:2}, {rank:8}, {rank:4, shape:[4,3,2,10]},
  {shape:[4,3,0]}, {shape:[4096,4096,4]}, {shape:[9000,2,2]}, {rotation:[0,NaN,0]},
  {rotation:[2,0,0]}, {qfac:2}, {units:7}, {spacing:[0,1,2]}, {spacing:[Infinity,1,1]},
  {s:1, affine:[0,0,0,0, 0,1,0,0, 0,0,1,0]},
  {s:1, affine:[1,.3,0,0, 0,1,0,0, 0,0,1,0]}, {s:1,qfac:-1},
  {origin:[NaN,2,3]}, {slope:Infinity}, {intercept:NaN},
  {bits:32,type:16,method:'setFloat32',val:()=>NaN},
  {bits:64,type:64,method:'setFloat64',val:()=>1e120}
]) fails(()=>parse(sample(opts)));
for(const corrupt of [
  v=>v.setUint32(344,0x6e693100),v=>v.setInt16(72,32,true),v=>v.setFloat32(108,1.3,true),
  v=>v.setFloat32(108,352.25,true),v=>v.setFloat32(108,4096,true)
]) {
  const b=sample();corrupt(new DataView(b));fails(()=>parse(b));
}
valid(checkGrid(vol,micro));
valid(checkGrid(vol,metres));
valid(checkGrid(unknown,unknown));
fails(()=>checkGrid({...unknown,niftiUnitsMissing:undefined},unknown));
fails(()=>checkGrid(vol,parse(sample({rotation:[0,0,.0001]}))));
valid(checkGrid(vol,parse(sample({q:0,s:2}))));
valid(checkGrid(vol,parse(sample({type:512,bits:16,method:'setUint16',val:()=>65535}))));
for(const l of [
  null, fallback, unknown, rx, rz, sf, parse(sample({qfac:-1})),
  parse(sample({origin:[1.02,2,3]})),parse(sample({spacing:[0.9,1,2]})),
  parse(sample({shape:[3,4,2]})), parse(sample({val:()=>0})), parse(sample({val:()=>-1})),
  parse(sample({slope:.5})), parse(sample({val:()=>8192,slope:8})),
  parse(sample({type:64,bits:64,method:'setFloat64',val:()=>1.00000000001})),
  {...vol,origin:null}, {...vol,data:new Float32Array(4)}, {...vol,dirs:[[],[],[]]},
  {...vol, data:Float32Array.from(vol.data,()=>NaN)}
]) fails(()=>checkGrid(vol,l));
console.log('NIfTI and label grid tests passed ('+checks+' assertions).');
