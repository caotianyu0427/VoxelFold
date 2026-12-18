/* Grayscale MR subset of DICOM Part 10, plus native data sets. DICOM PS3.3
   C.7.6.2 and C.7.6.16, PS3.4 B.5, PS3.5 Annex G.
   Keep the parse result local to the loader. Series and acquisition keys
   are for grouping only. stack() does not return any identifiers. */
(function (g) {
'use strict';
// Only errors constructed by the local readers carry messages suitable for display.
globalThis.VFInputError = class VFInputError extends Error {};
const fail=m=>{throw new (globalThis.VFInputError || Error)(m)}, undef=0xffffffff, maxVox=48*1024*1024;
const dot=(a,b)=>a.reduce((r,v,i)=>r+v*b[i],0);
const cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d];
const unit=a=>a.map(v=>v/Math.hypot(...a));
const same=(a,b,tol=1e-4)=>a?.length===b?.length && a.every((v,i)=>Math.abs(v-b[i])<=tol);
const finite=(a,n)=>a?.length===n && a.every(Number.isFinite);
const good=n=>Number.isFinite(n)&&n>0;
const spacing=n=>good(n)&&n>=.001&&n<1000;
const isMR=uid=>/^1\.2\.840\.10008\.5\.1\.4\.1\.1\.4(?:\.[14])?$/.test(uid);
const safeUID=uid=>uid.length<=64&&/^\d+(?:\.\d+)*$/.test(uid);
const decimal=s=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s.trim())?Number(s):NaN;
const dimensionsError=()=>fail('Invalid DICOM spatial parameters.');
const longVR=new Set('OB OD OF OL OV OW SQ SV UC UN UR UT UV'.split(' '));
const fields=new Map();
for(const [kind,str] of Object.entries({
 text:'00080008 00080016 00080060 0008103e 00180050 00180081 00180086 00180088 00181063 00181065 00190010 0020000d 0020000e 00200013 00200032 00200037 00200052 00200100 00200105 00201041 00209056 00280004 00280008 00280030 00281052 00281053',
 US:'0019100a 00280002 00280010 00280011 00280100 00280101 00280102 00280103',
 UL:'00209057 00209128',FD:'00189082 00189087',
 seq:'52009229 52009230 00289110 00209113 00209116 00289145 00209111 00189114 00189117',
 csa:'00291010 00291110'
}))for(const k of str.split(' '))fields.set(parseInt(k,16),kind);
function parse(buffer){
 if(ArrayBuffer.isView(buffer))buffer=buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength);
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<16)fail('The file is too short to contain a DICOM image.');
 const b=new Uint8Array(buffer),dv=new DataView(buffer),end=b.length;
 const text=(p,n)=>String.fromCharCode(...b.subarray(p,p+n)).replace(/\0.*$/s,'').trim();
 let little=true,explicit=true,count=0,raw=null,rle=false;
 const u16=p=>dv.getUint16(p,little),u32=p=>dv.getUint32(p,little);
 const bad=()=>fail('The DICOM data are truncated or a field has an invalid length.');
 const bounds=(p,n,limit=end)=>{if(p<0||p+n>limit)bad()};
 function head(p,limit=end){
  bounds(p,8,limit);
  if(++count>1500000)fail('Too many DICOM fields.');
  const group=u16(p),key=group*65536+u16(p+2);
  let vr='',n,off=p+8;
  if(group===65534||!explicit)n=u32(p+4);
  else {
   vr=text(p+4,2);if(!/^[A-Z]{2}$/.test(vr))fail('Unsupported DICOM encoding or value representation.');
   if(longVR.has(vr)){bounds(p,12,limit);n=u32(p+8);off+=4}else n=u16(p+6);
  }
  if(n!==undef)bounds(off,n,limit);
  return {key,off,n,vr};
 }
 let p=end>=132&&text(128,4)==='DICM'?132:0,ts='',fileClass='';
 while(p+8<=end&&u16(p)===2){
  const h=head(p);if(h.n===undef)bad();
  if(h.key===0x20010)ts=text(h.off,Math.min(h.n,128));
  if(h.key===0x20002)fileClass=text(h.off,Math.min(h.n,128));
  p=h.off+h.n;
 }
 if(!ts){
  if(p+8>end)bad();
  explicit=/^[A-Z]{2}$/.test(text(p+4,2));
  if(explicit&&b[p]===0&&b[p+1]!==0)little=false;
 }else if(ts==='1.2.840.10008.1.2')explicit=false;
 else if(ts==='1.2.840.10008.1.2.2')little=false;
 else if(ts==='1.2.840.10008.1.2.5')rle=true;
 else if(ts!=='1.2.840.10008.1.2.1')fail('Unsupported DICOM transfer syntax. Export the original uncompressed DICOM series.');
 const root={},shared={},per=[],csa={};
 let sharedCount=0;
 function readCSA(t,n){
  // Siemens CSA2, item lengths are 4-byte padded. Do not retain free text.
  if(n<16||text(t,4)!=='SV10')return;
  const stop=t+n,nt=dv.getUint32(t+8,true);if(nt>256)return;t+=16;
  for(let i=0;i<nt;i++){
   if(t+84>stop)return;
   const name=text(t,64),ni=dv.getUint32(t+76,true);t+=84;
   if(ni>8192)return;
   const nums=[];
   for(let j=0;j<ni;j++){
    if(t+16>stop)return;
    const len=dv.getUint32(t+4,true);t+=16;
    if(t+len>stop)return;
    if(len>0&&len<=32&&nums.length<=3&&(name==='NumberOfImagesInMosaic'||name==='SliceNormalVector'))nums.push(Number(text(t,len)));
    t+=Math.ceil(len/4)*4;
   }
   if(nums.length)csa[name]=nums;
  }
 }
 function fragments(t,limit){
  const parts=[];let first=true;
  while(t<limit){
   const h=head(t,limit);
   if(h.key===0xfffee0dd){if(h.n!==0||first)bad();return parts;}
   if(h.key!==0xfffee000||h.n===undef||parts.length>=8192)bad();
   if(!first)parts.push(b.slice(h.off,h.off+h.n));
   first=false;t=h.off+h.n;
  }bad();
 }
 function walk(t,limit,out,depth,seq,delimiter){
  if(depth>24)fail('The DICOM structure is nested too deeply.');
  while(t<limit){
   const {key,off,n,vr}=head(t,limit),kind=fields.get(key);
   if(key===0xfffee00d||key===0xfffee0dd){if(key!==delimiter||n!==0)bad();return off}
   if(key===0x7fe00010&&depth===0){
    if(n===undef&&rle)raw=fragments(off,limit);
    else if(n!==undef&&!rle)raw=b.subarray(off,off+n);
    else fail('The image encoding and DICOM transfer syntax disagree.');
    return limit;
   }
   if(key===0xfffee000||kind==='seq'||n===undef||vr==='SQ'){
    const item=key===0xfffee000;
    if(item&&!seq)bad();
    if(!item&&!kind&&n!==undef){t=off+n;continue}
    let dest=out;
    if(item&&seq===0x52009230&&out){if(per.length>=8192)fail('Too many DICOM frames.');per.push(dest={})}
    else if(item&&seq===0x52009229&&out){if(++sharedCount>1)bad();dest=shared;}
    else if(!item&&kind!=='seq')dest=null;
    t=walk(off,n===undef?limit:off+n,dest,depth+1,item?0:key,n===undef?(item?0xfffee00d:0xfffee0dd):0);
    continue;
   }
   if(out&&kind&&n){
    if(kind==='csa')readCSA(off,n);
    else if(key===0x19100a&&n!==2){ /* Other private vendor block. */ }
    else if(key===0x181065)out[key]=true; // a time vector can be long
    else if(Object.hasOwn(out,key))bad();
    else if(kind==='text'&&n<=2048)out[key]=text(off,n);
    else if(kind==='US'&&n===2)out[key]=u16(off);
    else if(kind==='UL'&&n===4)out[key]=u32(off);
    else if(kind==='FD'&&n===8)out[key]=dv.getFloat64(off,little);
    else bad();
   }
   t=off+n;
  }
  if(delimiter)bad();
  return t;
 }
 walk(p,end,root,0,0,0);
 if(!raw)fail('No DICOM pixel data found.');
 const modality=root[0x80060],sop=root[0x80016]||fileClass;
 if((modality&&modality!=='MR')||(!modality&&!sop)||(sop&&!isMR(sop))||(fileClass&&sop!==fileClass))
  fail('Select grayscale MR images with an MR modality or MR storage class.');
 for(const tag of [0x20000d,0x20000e,0x200052])if(root[tag]&&!safeUID(root[tag]))bad();
 const R=root,rows=R[0x280010],cols=R[0x280011],frames=R[0x280008]===undefined?1:decimal(R[0x280008]),bits=R[0x280100],stored=R[0x280101]??bits,high=R[0x280102]??(stored-1),signed=R[0x280103]||0;
 const photo=R[0x280004]||'MONOCHROME2',total=rows*cols*frames;
 if(!rows||!cols||!Number.isInteger(frames)||frames<1||frames>8192||rows>8192||cols>8192||total>maxVox)fail('Image dimensions are missing or exceed the viewer limits.');
 if(![8,16,32].includes(bits)||stored<1||stored>bits||high>=bits||high<stored-1||signed>1)fail('Unsupported DICOM bit depth.');
 if((R[0x280002]??1)!==1||!/^MONOCHROME[12]$/.test(photo))fail('Select one original grayscale MRI series.');
 if(per.length&&per.length!==frames)fail('The number of frame descriptions differs from the pixel frame count.');
 const payload=total*(bits/8);
 if(rle?raw.length!==frames:raw.length<payload||raw.length>payload+(payload%2))bad();
 // Keep pixel bytes without a backing buffer that exposes the DICOM header.
 if(!rle)raw=raw.slice(0,payload);
 const imageType=R[0x80008]||'',desc=['FLAIR','T1','T2','DWI','SWI','ADC','MPRAGE','PD'].find(k=>new RegExp(k,'i').test(R[0x8103e]||''))||'MRI';
 if(/LOCALIZER|SCOUT/i.test(imageType))fail('Scout or localizer images cannot be reconstructed as a volume.');
 const mosaicN=csa.NumberOfImagesInMosaic?.[0]||(/SIEMENS/i.test(R[0x190010]||'')?R[0x19100a]:0);
 const mosaic=/MOSAIC/i.test(imageType)||mosaicN>1;
 const grid=mosaic?Math.ceil(Math.sqrt(mosaicN)):1;
 if(mosaic&&(rle||frames!==1||!Number.isInteger(mosaicN)||mosaicN<2||mosaicN>8192||cols%grid||rows%grid))fail('Unsupported Siemens mosaic. Export one DICOM file per slice.');
 if((frames>1&&(R[0x181063]||R[0x181065])&&(!per.length||per.some(d=>!d[0x200032])))||
    (Number(R[0x200105])>1&&!R[0x200100]&&(!per.length||per.some(d=>!d[0x209128]))))
  fail('Possible time series. Select a single 3D acquisition.');
 const meta=[];
 for(let i=0;i<(mosaic?mosaicN:frames);i++){
  const x=k=>per[i]?.[k]??shared[k]??R[k];
  const arr=k=>x(k)?.split('\\').map(decimal);
  const num=(k,fallback=NaN)=>x(k)==null?fallback:decimal(x(k));
  const pos=arr(0x200032),ori=arr(0x200037),sp=arr(0x280030);
  if(pos&&(!finite(pos,3)||pos.some(c=>Math.abs(c)>1e7))||ori&&!finite(ori,6)||
     sp&&(!finite(sp,2)||!sp.every(spacing)))dimensionsError();
  const slope=num(0x281053,1),intercept=num(0x281052,0);
  const bound=Math.abs(slope)*2**stored+Math.abs(intercept);
  if(!Math.fround(slope)||!Number.isFinite(Math.fround(bound)))fail('Invalid DICOM intensity scaling.');
  const step=num(0x180088),thick=num(0x180050);
  if((x(0x180088)!=null&&!spacing(step))||(x(0x180050)!=null&&!spacing(thick)))dimensionsError();
  const fixed=frames>1&&!per[i]?.[0x200032]||mosaic;
  const group=[0x20000d,0x200052,0x200100,0x209128,0x209056,0x180086,0x180081,0x189082,0x189087].map(k=>x(k)??'');
  if(group.some(a=>typeof a==='string'?a.length>64:!Number.isFinite(a)))bad();
  meta.push({pos:fixed?null:(pos||null),base:pos||null,ori:ori||null,sp:sp||null,
    step,thick,slope,intercept,i,loc:fixed?NaN:num(0x201041),index:x(0x209057)??(fixed?i+1:num(0x200013)),
    key:JSON.stringify([sop, ...group])});
 }
 return {series:R[0x20000e]||'',desc,frames:meta.length,rows:rows/grid,cols:cols/grid,meta,raw,bits,stored,high,signed,little,rle,grid,normal:csa.SliceNormalVector,displayInverted:photo==='MONOCHROME1'};
}
function unrle(src,n,bytes){
 if(src.length<64)fail('Truncated RLE data.');
 const h=new DataView(src.buffer,src.byteOffset,src.byteLength);
 if(h.getUint32(0,true)!==bytes)fail('Invalid RLE segment count.');
 const dst=new Uint8Array(n*bytes);
 for(let i=0;i<bytes;i++){
  let j=h.getUint32(4+4*i,true),u=0;
  const end=i+1===bytes?src.length:h.getUint32(8+4*i,true);
  if(j<64||j>=end||end>src.length)fail('Invalid RLE offset.');
  while(j<end&&u<n){
   const c=src[j++];
   if(c===128)continue;
   const count=c<128?c+1:257-c;
   if(u+count>n||j+(c<128?count:1)>end)fail('Incomplete RLE segment.');
   for(let r=0;r<count;r++)dst[bytes*(u++)+bytes-1-i]=c<128?src[j++]:src[j];
   if(c>128)j++;
  }
  if(u!==n)fail('Incomplete RLE pixels.');
 }
 return dst;
}
function stack(input){
 if(!Array.isArray(input)||!input.length)fail('Select one DICOM series.');
 const f=input[0],nx=f.cols,ny=f.rows,nz=input.reduce((n,h)=>n+h.frames,0);
 if(nx*ny*nz>maxVox||nz>8192)fail('The series is too large. Select a smaller volume.');
 if(input.some(h=>h.cols!==nx||h.rows!==ny||h.series!==f.series||h.displayInverted!==f.displayInverted||
     h.bits!==f.bits||h.stored!==f.stored||h.signed!==f.signed||h.grid!==f.grid)||
    input.length>1&&(!f.series||f.grid!==1))fail('Image dimensions, series or intensity encodings disagree. Select one series.');
 const a=input.flatMap(h=>h.meta.map(m=>({...m,h}))),m=a[0],warnings=[];
 if(a.some(s=>s.key!==m.key))fail('Different acquisition groups or coordinate systems detected. Select one time point, echo and reference frame.');
 if(a.some(s=>!!s.ori!==!!m.ori||s.ori&&!same(s.ori,m.ori,0.001)))fail('Inconsistent slice orientations.');
 if(a.some(s=>!!s.sp!==!!m.sp||s.sp&&!same(s.sp,m.sp)))fail('Inconsistent pixel spacing.');
 if(m.ori&&(Math.abs(Math.hypot(...m.ori.slice(0,3))-1)>.002||Math.abs(Math.hypot(...m.ori.slice(3))-1)>.002||Math.abs(dot(m.ori.slice(0,3),m.ori.slice(3)))>.002))fail('Invalid image direction cosines.');
 // DICOM first row goes along increasing column index, with spacing sp[1].
 // Round-off in direction cosines must not shear orthogonal slice overlays.
 const x=m.ori?unit(m.ori.slice(0,3)):[1,0,0];
 const z=m.ori?unit(cross(x,m.ori.slice(3))):[0,0,1],y=unit(cross(z,x));
 const sx=m.sp?.[1]||1,sy=m.sp?.[0]||1;
 let sz=good(m.step)?m.step:good(m.thick)?m.thick:1;
 let geometry=!!m.ori&&a.every(s=>s.pos),spacingKnown=!!m.sp&&(nz===1||good(m.step));
 if(!m.sp)warnings.push('Missing pixel spacing. Square pixels are assumed and scale is unknown.');
 if(nz>1){
  if(a.some(s=>!!s.pos!==!!m.pos))fail('Some slices lack spatial coordinates.');
  const byLoc=!geometry&&a.every(s=>Number.isFinite(s.loc));
  // Do not invent anatomical axes from a series of positions without IOP.
  // If all positions are available, still detect repeated frames and drift.
  let axis=z;
  if(!geometry&&m.pos){
   const delta=a[1].pos.map((v,i)=>v-m.pos[i]);
   if(Math.hypot(...delta)<.001)fail('Duplicate slice positions.');
   axis=unit(delta);
   const k=axis.map(Math.abs).indexOf(Math.max(...axis.map(Math.abs)));
   if(axis[k]<0)axis=axis.map(x=>-x);
  }
  if(m.pos||byLoc){
   for(const s of a)s.order=m.pos?dot(axis,s.pos):s.loc;
   a.sort((u,v)=>u.order-v.order);
   const gaps=a.slice(1).map((s,i)=>s.order-a[i].order),sorted=gaps.slice().sort((u,v)=>u-v);
   sz=sorted[sorted.length>>1];
   if(sorted[0]<.001)fail('Duplicate slice positions. Check for repeated images or multiple time points.');
   if(!spacing(sz))dimensionsError();
   // Use the endpoint mean to limit cumulative drift from rounded positions.
   const mean=(a[nz-1].order-a[0].order)/(nz-1);
   const tol=Math.max(.002,sz*.025);
   if(gaps.some(d=>Math.abs(d-sz)>tol)||a.some((s,i)=>Math.abs(s.order-a[0].order-i*mean)>2*tol))
    fail('Nonuniform spacing or missing slices. Check the series for gaps.');
   sz=mean;
   if(m.pos&&a.some(s=>Math.hypot(...s.pos.map((v,i)=>v-a[0].pos[i]-(s.order-a[0].order)*axis[i]))>Math.max(.05,.1*Math.min(sx,sy))))
    fail('In-plane drift detected. Correct the alignment before import.');
   spacingKnown=!!m.sp;
   if(good(m.step)&&Math.abs(m.step-sz)>.05*sz)warnings.push('Slice spacing differs from the header. Using measured positions.');
  }else{
   if(a.some(s=>!Number.isSafeInteger(s.index)))fail('Missing positions or indices needed for slice order.');
   a.sort((u,v)=>u.index-v.index);
   if(a.slice(1).some((s,i)=>s.index!==a[i].index+1))fail('Duplicate or missing slice indices. Cannot determine slice order.');
   if(a.some(s=>good(s.step)!==good(m.step)||(good(s.step)?Math.abs(s.step-m.step)>.01:
        good(s.thick)!==good(m.thick)||Math.abs(s.thick-m.thick)>.01)))fail('Inconsistent slice spacing in DICOM headers.');
   if(!good(m.step))warnings.push(good(m.thick)?'Estimating slice spacing from slice thickness.':'Missing slice spacing. Through-plane scale is unknown.');
   if(f.grid>1&&finite(f.normal,3)&&dot(f.normal,z)<-.99)a.reverse();
   warnings.push(f.grid>1?'Siemens mosaic unpacked. Spatial positions are unverified.':'No per-slice coordinates. The order is based on indices or storage order and is unverified.');
  }
 }else warnings.push('Only one slice is available. No volume can be reconstructed.');
 if(!geometry)warnings.push('Orientation or position metadata are incomplete. Do not infer anatomical sides.');
 const data=new Float32Array(nx*ny*nz);
 for(let k=0;k<nz;k++){
  const {i,h,slope,intercept}=a[k],{bits,stored,high,signed,little,grid}=h,bytes=bits/8;
  const raw=h.rle?unrle(h.raw[i],nx*ny,bytes):h.raw;
  const dv=new DataView(raw.buffer,raw.byteOffset,raw.length);
  const shift=high+1-stored,mask=2**stored-1,sign=2**(stored-1),stride=nx*grid;
  let p=bytes*(grid>1?Math.floor(i/grid)*ny*stride+(i%grid)*nx:h.rle?0:i*nx*ny),j=nx*ny*k;
  for(let r=0;r<ny;r++){
   for(let c=0;c<nx;c++,p+=bytes){
    let val=bytes===2?dv.getUint16(p,little):bytes===1?raw[p]:dv.getUint32(p,little);
    val=((val>>>shift)&mask)>>>0;if(signed&&val>=sign)val-=sign*2;
    data[j++]=val*slope+intercept;
   }
   p+=bytes*(stride-nx);
  }
 }
 return {nx,ny,nz,sx,sy,sz,data,dirs:[x,y,z],origin:a[0].pos||[0,0,0],geometry,spacingKnown,warnings,displayInverted:f.displayInverted};
}
g.Dcm={parse,stack};
})(globalThis);
