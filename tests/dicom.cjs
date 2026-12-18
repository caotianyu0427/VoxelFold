'use strict';
const assert=require('node:assert/strict');
require('../src/dicom.js');
const {parse,stack}=globalThis.Dcm;
const join=(...arr)=>Buffer.concat(arr);
function codec(implicit=false,be=false){
 const b16=n=>{const b=Buffer.alloc(2);b[be?'writeUInt16BE':'writeUInt16LE'](n);return b};
 const b32=n=>{const b=Buffer.alloc(4);b[be?'writeUInt32BE':'writeUInt32LE'](n);return b};
 const tag=n=>join(b16(n>>>16),b16(n&65535));
 const e=(n,vr,data,unknown=false)=>{
  let v=Buffer.isBuffer(data)?data:vr==='US'?b16(data):vr==='UL'?b32(data):Buffer.from(String(data));
  if(v.length%2)v=join(v,Buffer.from([vr==='UI'?0:32]));
  const size=unknown?0xffffffff:v.length;
  return join(tag(n),implicit?b32(size):join(Buffer.from(vr),['OB','OW','SQ'].includes(vr)?join(b16(0),b32(size)):b16(size)),v);
 };
 const item=(data,unknown=false)=>join(tag(0xfffee000),b32(unknown?0xffffffff:data.length),data,unknown?join(tag(0xfffee00d),b32(0)):Buffer.alloc(0));
 const seq=(n,items,unknown=false)=>e(n,'SQ',join(...items.map(i=>item(i,unknown)),unknown?join(tag(0xfffee0dd),b32(0)):Buffer.alloc(0)),unknown);
 return {e,seq,tag,b32,b16,item};
}
function create({modality="MR",sop="",implicit=false,be=false,enc='',z=0,coords=true,signed=0,bits=16,stored=bits,high=stored-1,extra=Buffer.alloc(0),enh=false,mosaic=false,rle=false,uid='1.2.3.1',data=[1,2,3,4],ori='1\\0\\0\\0\\1\\0',inst=1,offsetX=0,frames=1,part10=true,
 desc='3D_FLAIR',spacing='0.5\\0.4',stepMM='2',times=[1,1],width=2,height=2,photo='MONOCHROME2'}={}){
 const {e,seq,b16,b32,item,tag}=codec(implicit,be);
 const ts=enc||('1.2.840.10008.1.2'+(be?'.2':rle?'.5':implicit?'':'.1'));
 const sp=e(0x280030,'DS',spacing),step=e(0x180088,'DS',stepMM);
 const orientation=ori?e(0x200037,'DS',ori):Buffer.alloc(0);
 const at=zz=>e(0x200032,'DS',offsetX+'\\2\\'+zz);
 const groups=enh?join(
  seq(0x52009229,[join(seq(0x289110,[join(sp,step)]),seq(0x209116,[orientation]),seq(0x289145,[join(e(0x281053,'DS','2'),e(0x281052,'DS','1'))]))],true),
  seq(0x52009230,[join(seq(0x209113,[at(2)],true),seq(0x209111,[join(e(0x209057,'UL',2),e(0x209128,'UL',times[0]))])),join(seq(0x209113,[at(0)],true),seq(0x209111,[join(e(0x209057,'UL',1),e(0x209128,'UL',times[1]))]))],true)
 ):join(sp,step,coords?join(at(z),orientation):Buffer.alloc(0));
 const mosaicFields=mosaic?join(e(0x80008,'CS','ORIGINAL\\MOSAIC'),e(0x190010,'LO','SIEMENS MR HEADER'),e(0x19100a,'US',4)):Buffer.alloc(0);
 const pixel=rle?e(0x7fe00010,'OB',join(item(Buffer.alloc(0)),item(join(b32(2),b32(64),b32(66),Buffer.alloc(52),Buffer.from([253,0,3,1,2,3,4,128]))),tag(0xfffee0dd),b32(0)),true):e(0x7fe00010,'OW',bits===8?Buffer.from(data):join(...data.map(bits===16?b16:b32)));
 return join(part10?join(Buffer.alloc(128),Buffer.from('DICM'),codec().e(0x20010,'UI',ts)):Buffer.alloc(0),
 e(0x80060,'CS',modality),e(0x80016,'UI',sop),e(0x8103e,'LO',desc),e(0x100010,'PN','DO_NOT_PROPAGATE'),mosaicFields,e(0x20000e,'UI',uid),e(0x200013,'IS',inst),
 e(0x280002,'US',1),e(0x280004,'CS',photo),e(0x280008,'IS',frames),
 e(0x280010,'US',mosaic?4:height),e(0x280011,'US',mosaic?4:width),e(0x280100,'US',bits),e(0x280101,'US',stored),e(0x280102,'US',high),e(0x280103,'US',signed),
 groups,extra,pixel);
}
const p=o=>parse(create(o));
const one=o=>stack([p(o)]);
for(const format of [{},{be:true},{implicit:true},{implicit:true,part10:false},{part10:false},{be:true,part10:false},{rle:true},{bits:8},{bits:32}]){
 const v=one(format);
 assert.deepEqual([...v.data],[1,2,3,4]);
 assert.deepEqual([v.sx,v.sy,v.sz],[.4,.5,2]);
 assert.equal(v.geometry,true);
 assert.deepEqual(v.dirs,[[1,0,0],[0,1,0],[0,0,1]]);
 assert.deepEqual(v.origin,[0,2,0]);
 assert.equal(v.nz,1);
 assert.ok(v.warnings.length);
}
const p1=p({z:5,data:[5,6,7,8]}),p2=p({z:3}),p3=p({z:8});
assert.equal(p1.desc,'FLAIR');
assert.ok(!JSON.stringify(p1).includes('DO_NOT_PROPAGATE'));
const v=stack([p1,p2]);
assert.deepEqual([...v.data],[1,2,3,4,5,6,7,8]);
assert.equal(v.sz,2);
assert.deepEqual(v.origin,[0,2,3]);
assert.deepEqual(v.warnings,[]);
assert.deepEqual([...one({stored:12,high:14,signed:1,data:[0,8,0x4000,0x7ff8]}).data],[0,1,-2048,-1]);
assert.deepEqual([...one({bits:32,signed:1,data:[0,1,0x80000000,0xffffffff]}).data],[0,1,-2147483648,-1]);
for(const format of [{},{be:true},{implicit:true}]){
 const z=one({...format,enh:true,frames:2,data:[5,6,7,8,1,2,3,4]});
 assert.deepEqual([...z.data],[3,5,7,9,11,13,15,17]);
 assert.deepEqual(z.origin,[0,2,0]);
 assert.equal(z.geometry,true);
 assert.equal(z.sz,2);
 assert.equal(z.sx,.4);
}
const mm=one({mosaic:true,data:Array.from({length:16},(_,i)=>i)});
assert.equal(mm.nz,4);
assert.equal(mm.geometry,false);
assert.deepEqual([...mm.data],[0,1,4,5,2,3,6,7,8,9,12,13,10,11,14,15]);
const u=stack([p({coords:false,inst:4}),p({coords:false,inst:3,data:[5,6,7,8]})]);
assert.deepEqual([...u.data],[5,6,7,8,1,2,3,4]);
assert.equal(u.geometry,false);
assert.ok(u.warnings.length>=1);
assert.throws(()=>stack([p1,p1]),/Duplicate/i);
assert.throws(()=>stack([p1,p2,p3]),/spacing/i);
assert.throws(()=>stack([p1,p({z:3,offsetX:2})]),/drift/i);
assert.throws(()=>stack([p1,p({z:3,ori:'1\\0\\0\\0\\0\\1'})]),/orientations|direction/i);
assert.throws(()=>stack([p1,p({uid:'123456'})]),/series/i);
assert.throws(()=>stack([p1,p({coords:false})]),/spatial coordinates|orientations/i);
assert.throws(()=>one({enc:'1.2.840.10008.1.2.4.90'}),/transfer syntax/i);
assert.throws(()=>one({frames:2}),/length/i);
assert.throws(()=>parse(create().subarray(0,-1)),/length/i);
assert.throws(()=>parse(new ArrayBuffer(2)),/too short/i);
// Descending scans and a sagittal acquisition must sort by the plane normal.
const sagittal='0\\1\\0\\0\\0\\1';
const sagittalStack=stack([p({ori:sagittal,offsetX:2,data:[9,9,9,9]}),p({ori:sagittal})]);
assert.deepEqual(sagittalStack.dirs,[[0,1,0],[0,0,1],[1,0,0]]);
assert.equal(sagittalStack.data[0],1);
assert.equal(sagittalStack.sz,2);
const reverse='1\\0\\0\\0\\-1\\0';
const reversed=stack([p({ori:reverse}),p({ori:reverse,z:2,data:[9,9,9,9]})]);
assert.deepEqual(reversed.origin,[0,2,2]);
assert.equal(reversed.data[0],9);
const noIOP=stack([p({ori:null,z:6}),p({ori:null,z:4})]);
assert.equal(noIOP.geometry,false);
assert.equal(noIOP.sz,2);
assert.ok(noIOP.warnings.every(w=>/^[A-Za-z][^|]*$/.test(w)));
assert.throws(()=>stack([p({ori:null,inst:1}),p({ori:null,inst:2})]),/Duplicate/i);
const mrClass='1.2.840.10008.5.1.4.1.1.4';
for(const sop of [mrClass,mrClass+'.1',mrClass+'.4'])assert.equal(one({modality:'',sop}).data[0],1);
assert.equal(p({photo:'MONOCHROME1'}).displayInverted,true);
assert.equal(p({desc:'DO_NOT_PROPAGATE'}).desc,'MRI');
assert.equal(p({desc:'DO_NOT_PROPAGATE T1'}).desc,'T1');
assert.equal(p1.raw.buffer.byteLength,p1.raw.length);
assert.ok(!JSON.stringify(v).includes('1.2.3.1'));
assert.throws(()=>one({enh:true,frames:2,times:[1,2],data:[1,2,3,4,5,6,7,8]}),/time point/i);
const {e}=codec();
const badCases=[
 [{modality:'CT'},/MR/],[{modality:'',sop:''},/MR/],[{sop:mrClass+'.2'},/MR/],
 [{photo:'RGB'},/grayscale|intensity/i],[{uid:'NOT_A_UID'},/field/i],[{width:8192,height:6145},/dimensions/i],
 [{spacing:'0\\1'},/spatial/i],[{spacing:'1\\NaN'},/spatial/i],[{stepMM:'-2'},/spatial/i],
 [{ori:'X\\0\\0\\0\\1\\0'},/spatial/i],[{ori:'1\\0\\0\\1\\0\\0'},/orientations|direction/i],
 [{z:'NaN'},/spatial/i],[{extra:e(0x281053,'DS','1e300')},/grayscale|intensity/i],
 [{extra:e(0x80008,'CS','SCOUT')},/Scout/i],
 [{extra:e(0x200105,'IS','4')},/time series/i],
 [{extra:e(0x80060,'CS','CT')},/field/i],
 [{extra:e(0x181063,'DS','10'),frames:2,data:[1,2,3,4,5,6,7,8]},/time series/i],
 [{stored:20},/bit depth/i],[{bits:8,stored:8,data:[1,2,3,4,5]},/length/i]
];
for(const [opts,re] of badCases)assert.throws(()=>one(opts),e=>
  e instanceof globalThis.VFInputError && /^[A-Za-z][^|]*$/.test(e.message)&&re.test(e.message)&&!e.message.includes('DO_NOT_PROPAGATE'));
const wrongRle=create({rle:true});
wrongRle.writeUInt32LE(100000,wrongRle.length-8-8-64+4);
assert.throws(()=>stack([parse(wrongRle)]),/RLE/);
assert.throws(()=>stack([p1,p({z:3,bits:8})]),/series/i);
assert.throws(()=>stack([p1,p({z:3,spacing:'0.4\\0.5'})]),/spacing/i);
assert.throws(()=>stack([p1,p({z:3,extra:e(0x200052,'UI','1.2.3')})]),/reference frame/i);
assert.throws(()=>stack([p1,p({z:3,extra:e(0x180086,'IS','2')})]),/echo/i);
assert.throws(()=>stack([{...p1,cols:4096,rows:4096,frames:4}]),/too large/i);
// The series chooser must not expose names, free text or grouping UIDs.
async function integration(){
 require('../src/io.js');
 function file(z,uid,modality='MR'){
  const b=create({z,uid,modality,desc:'DO_NOT_PROPAGATE'});
  return {name:'DO_NOT_PROPAGATE.dcm',size:b.length,arrayBuffer:async()=>Uint8Array.from(b).buffer};
 }
 const files=[file(4,'2.25.100'),file(0,'2.25.100'),file(2,'2.25.100'),
              file(2,'2.25.200'),file(0,'2.25.200'),file(4,'2.25.300','CT')];
 const choice=await readStudy(files);
 assert.deepEqual(choice.choices.map(c=>c.frames),[3,2]);
 assert.equal(choice.skipped,1);
 assert.match(choice.problem,/MR/);
 // A platform exception must never reach the chooser or the no-files failure.
 const unreadable={name:'test.dcm',size:90,arrayBuffer:async()=>{throw Error('DO_NOT_PROPAGATE')}};
 const selection=await readStudy([files[0],unreadable]);
 assert.equal(selection.problem,'');
 assert.equal(selection.skipped,1);
 await assert.rejects(()=>readStudy([unreadable]),e=>e instanceof globalThis.VFInputError &&
   /No readable/.test(e.message)&&!e.message.includes('DO_NOT_PROPAGATE'));
 const volume=await readStudy(files,0);
 assert.equal(volume.nz,3);
 assert.equal(volume.sz,2);
 assert.deepEqual(volume.origin,[0,2,0]);
 assert.equal(volume.geometry,true);
 assert.doesNotMatch(JSON.stringify([choice,volume]),/2\.25\.|DO_NOT_PROPAGATE/);
 await assert.rejects(()=>readStudy([file(4,'2.25.100','CT')]),/MR/);
}
integration().then(()=>console.log('All synthetic DICOM checks passed.')).catch(err=>{
 console.error(err);
 process.exitCode=1;
});
