'use strict';
// Offline integration test. All File objects, images and labels are generated here.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {gzipSync} = require('node:zlib');
const {File} = require('node:buffer');
const src = name => fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8');
const bundle = names => new vm.Script(names.map(src).join('\n;\n'));
const worker = bundle(['dicom','nifti','zip','io','demo','mask','mesh','volume','worker']);
const globals = {
  ArrayBuffer,DataView,Uint8Array,Uint16Array,Uint32Array,Float32Array,Float64Array,
  Blob,File,TextEncoder,TextDecoder,ReadableStream,DecompressionStream
};
const app = vm.createContext({...globals});
bundle(['mesh','export','cpu']).runInContext(app);
const token='PRIVATE_TEST_MARKER',uid='2.25.5730123456';
const safe = s => {
  assert.ok(!s.includes(token) && !s.includes(uid),'Input filename or header metadata leaked');
};
let jobs=0;
async function run(job){
  // One isolated context per invocation. Transfer the original ArrayBuffers, so
  // duplicate entries and detached buffers produce real structured clone errors.
  const messages=[];
  const self={postMessage(msg,transfer=[]){messages.push(structuredClone(msg,{transfer}));}};
  worker.runInNewContext({...globals,self});
  const data={...job};
  if (job.volume) data.volume=structuredClone(job.volume);
  await self.onmessage({data});
  jobs++;
  const last=messages.pop();
  assert.ok(last && (last.error || last.choices || last.result),'No final worker response');
  for (const {message} of messages) {
    assert.match(message,/^[A-Za-z][^|]*$/);
    safe(message);
  }
  safe(JSON.stringify(last,(_k,value)=>ArrayBuffer.isView(value)?null:value));
  return last;
}
async function load(job){
  const {result,error}=await run(job);
  assert.ok(result,error||'Unexpected series chooser');
  assert.ok(result.volume.data instanceof Float32Array);
  assert.ok(result.volume.range[0]<result.volume.range[1]);
  for(const warning of result.warnings)assert.match(warning,/^[A-Za-z][^|]*$/);
  return result;
}
async function fails(job,pattern){
  const msg=await run(job);
  assert.deepEqual(Object.keys(msg),['error']);
  assert.match(msg.error,/^[A-Za-z][^|]*$/);
  assert.match(msg.error,pattern);
}

// Same anisotropic object in two encodings. Distinct off-centre solids expose
// incorrect affine signs even when the outer silhouette looks symmetrical.
const nx=48, ny=44, nz=28, sx=1.5, sy=1.25, sz=2;
const count=nx*ny*nz;
const pixels=new Uint16Array(count), labels=new Uint16Array(count);
for(let k=0,i=0;k<nz;k++)for(let j=0;j<ny;j++)for(let h=0;h<nx;h++,i++){
  const x=(h-(nx-1)/2)*sx,y=(j-(ny-1)/2)*sy,z=(k-(nz-1)/2)*sz;
  const r=(x/26)**2+(y/22)**2+(z/20)**2;
  pixels[i]=r<.6?850:r<.8?40:r<1?640:0;
  labels[i]=(x+10)**2+y*y+(z+2)**2<7**2?9:(x-9)**2+(y-3)**2+z*z<6**2?305:0;
}
function dicom(k,group=1,modality='MR'){
  function us(n){ const b=Buffer.alloc(2); b.writeUInt16LE(n); return b; }
  function tag(n,vr,value){
    let b=vr==='US'?us(value):Buffer.from(value);
    if(b.length%2)b=Buffer.concat([b,Buffer.of(vr==='UI'?0:32)]);
    let len=us(b.length);
    if(vr==='OW'){ len=Buffer.alloc(6); len.writeUInt32LE(b.length,2); }
    return Buffer.concat([us(n>>>16),us(n&65535),Buffer.from(vr),len,b]);
  }
  const plane=Buffer.alloc(2*nx*ny);
  for(let j=0;j<nx*ny;j++)plane.writeUInt16LE(pixels[k*nx*ny+j],2*j);
  return new File([
    Buffer.alloc(128),'DICM',tag(0x20010,'UI','1.2.840.10008.1.2.1'),
    tag(0x80060,'CS',modality),tag(0x8103e,'LO',token+' T1'),tag(0x100010,'PN',token),
    tag(0x180088,'DS',String(sz)),tag(0x20000e,'UI',uid+'.'+group),
    tag(0x200013,'IS',String(nz-k)),tag(0x200032,'DS',[11,-5,13+k*sz].join('\\')),
    tag(0x200037,'DS','1\\0\\0\\0\\1\\0'),
    tag(0x280002,'US',1),tag(0x280004,'CS','MONOCHROME2'),
    tag(0x280010,'US',ny),tag(0x280011,'US',nx),tag(0x280030,'DS',[sy,sx].join('\\')),
    tag(0x280100,'US',16),tag(0x280101,'US',16),tag(0x280102,'US',15),
    tag(0x280103,'US',0),tag(0x7fe00010,'OW',plane)
  ],token+(nz-k)+'.dcm');
}
function nifti(data,{flip=false,shift=0,gzip=true,slope=1}={}){
  const b=Buffer.alloc(352+count*2);
  b.writeInt32LE(348,0);
  [3,nx,ny,nz,1,1,1,1].forEach((x,i)=>b.writeInt16LE(x,40+i*2));
  b.writeInt16LE(512,70); b.writeInt16LE(16,72);
  [1,sx,sy,sz].forEach((x,i)=>b.writeFloatLE(x,76+4*i));
  b.writeFloatLE(352,108); b.writeFloatLE(slope,112); b[123]=2;
  b.write(token,148); b.writeInt16LE(1,254);
  [flip?sx:-sx,0,0,-11+shift, 0,-sy,0,5, 0,0,sz,13].forEach((x,i)=>b.writeFloatLE(x,280+4*i));
  b.write('n+1\0',344);
  data.forEach((x,i)=>b.writeUInt16LE(x,352+2*i));
  return new File([gzip?gzipSync(b):b],token+(gzip?'.nii.gz':'.nii'));
}

function signedVolume({positions:p,indices:t}){
  let sum=0;
  for(let i=0;i<t.length;i+=3){
    const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3;
    sum+=p[a]*(p[b+1]*p[c+2]-p[b+2]*p[c+1])+p[a+1]*(p[b+2]*p[c]-p[b]*p[c+2])+p[a+2]*(p[b]*p[c+1]-p[b+1]*p[c]);
  }
  return sum/6;
}
function exported(parts){
  const layers=parts.map(({id,mesh},i)=>({
    name:'Region '+id,mesh,color:i%2?[1,0,0]:[0,1,0],opacity:i%2?.45:1
  }));
  const glb=Buffer.from(app.writeGLB(layers)),stl=Buffer.from(app.writeSTL(layers));
  safe(glb);safe(stl);
  assert.equal(glb.toString('ascii',0,4),'glTF');
  assert.equal(glb.readUInt32LE(4),2);
  assert.equal(glb.readUInt32LE(8),glb.length);
  const jsonEnd=20+glb.readUInt32LE(12),bin=jsonEnd+8;
  assert.equal(glb.toString('ascii',16,20),'JSON');
  const doc=JSON.parse(glb.toString('utf8',20,jsonEnd));
  assert.equal(glb.readUInt32LE(jsonEnd),glb.length-bin);
  assert.equal(glb.readUInt32LE(jsonEnd+4),0x004e4942);
  assert.deepEqual(doc.buffers,[{byteLength:glb.length-bin}]);
  assert.equal(doc.nodes.length,layers.length);
  assert.equal(doc.meshes.length,layers.length);
  assert.equal(doc.materials.length,layers.length);
  assert.equal(doc.images,undefined);
  assert.equal(doc.textures,undefined);
  const count=layers.reduce((n,l)=>n+l.mesh.indices.length/3,0);
  assert.equal(stl.readUInt32LE(80),count);
  assert.equal(stl.length,84+50*count);
  assert.match(stl.toString('ascii',0,80),/\bmm\b/);
  let offset=84;
  layers.forEach(({name,mesh,color,opacity},i)=>{
    const {positions:p,indices:t,normals:n}=mesh;
    assert.ok(signedVolume(mesh)>0,'Surface winding must be outward in LPS');
    assert.deepEqual(doc.nodes[i],{name,mesh:i});
    const prim=doc.meshes[i].primitives[0];
    assert.equal(prim.mode,4);
    assert.deepEqual(doc.materials[prim.material].pbrMetallicRoughness.baseColorFactor,[...color,opacity]);
    const pos=doc.accessors[prim.attributes.POSITION],idx=doc.accessors[prim.indices];
    const start=bin+doc.bufferViews[pos.bufferView].byteOffset;
    const ti=bin+doc.bufferViews[idx.bufferView].byteOffset;
    assert.equal(pos.count,p.length/3);
    assert.equal(idx.count,t.length);
    assert.equal(idx.componentType,5125);
    for(let j=0;j<p.length;j+=3){
      const a=start+4*j;
      assert.equal(glb.readFloatLE(a),Math.fround(p[j]/1000));
      assert.equal(glb.readFloatLE(a+4),Math.fround(p[j+2]/1000));
      assert.equal(glb.readFloatLE(a+8),Math.fround(-p[j+1]/1000));
    }
    for(let j=0;j<t.length;j+=3,offset+=50){
      let alignment=0;
      for(let k=0;k<3;k++){
        assert.equal(glb.readUInt32LE(ti+4*(j+k)),t[j+k]);
        const normal=stl.readFloatLE(offset+4*k);
        alignment+=normal*n[t[j]*3+k];
        for(let h=0;h<3;h++)assert.equal(stl.readFloatLE(offset+12+12*k+4*h),p[t[j+k]*3+h]);
      }
      assert.ok(alignment>0,'STL winding disagrees with transformed normals');
    }
  });
  assert.equal(offset,stl.length);
  return {glb,stl};
}

async function main(){
  const stack=Array.from({length:nz},(_,j)=>dicom(nz-j-1));
  const files=[...stack,dicom(0,2),dicom(1,2),dicom(2,2),dicom(0,3,'CT')];
  const chooser=await run({files});
  assert.deepEqual(chooser.choices.map(c=>c.frames),[nz,3]);
  assert.equal(chooser.skipped,1);
  assert.match(chooser.problem,/MR/);
  const d=await load({files,choice:0});
  assert.ok(d.warnings.some(w=>w.includes('Skipped')));
  assert.deepEqual(d.volume.origin,[11,-5,13]);
  assert.deepEqual([d.volume.sx,d.volume.sy,d.volume.sz],[sx,sy,sz]);
  assert.deepEqual(d.volume.data,Float32Array.from(pixels));
  assert.deepEqual(d.parts.map(p=>p.kind),['outer','inner']);
  const n=await load({files:[nifti(pixels)]});
  assert.deepEqual(n.volume.data,d.volume.data);
  assert.deepEqual(n.mask,d.mask);
  const map=nifti(labels,{gzip:false});
  const mapped=await load({volume:d.volume,map});
  assert.deepEqual(mapped.parts.map(p=>p.id),[9,305]);
  assert.deepEqual(mapped.volume.labels,labels);
  const ref=exported(mapped.parts);
  const again=await load({volume:n.volume,map:nifti(labels)});
  assert.deepEqual(exported(again.parts),ref,'The same grid and labels must produce identical models');
  const restored=await load({volume:mapped.volume,remove:true,options:{kind:'signal',signal:155}});
  assert.equal(restored.volume.labels,null);
  assert.deepEqual(restored.parts.map(p=>p.kind),['signal']);
  assert.ok(restored.mask.some(Boolean));
  const reflected=await load({files:[nifti(pixels,{flip:true})],map:nifti(labels,{flip:true})});
  assert.equal(reflected.volume.dirs[0][0],-1);
  const mirror=exported(reflected.parts);
  assert.ok(!mirror.glb.equals(ref.glb) && !mirror.stl.equals(ref.stl));
  reflected.parts.forEach(({mesh},i)=>{
    const orig=mapped.parts[i].mesh;
    assert.ok(Math.abs(signedVolume(mesh)-signedVolume(orig))<1e-3);
    for(let j=0;j<mesh.positions.length;j++){
      const sign=j%3===0?-1:1;
      assert.ok(mesh.positions[j]===sign*orig.positions[j]);
      assert.ok(mesh.normals[j]===sign*orig.normals[j]);
    }
  });
  await fails({files,choice:99},/series/i);
  await fails({files:[...stack,stack[0]]},/Duplicate/);
  await fails({files:stack.filter((_,i)=>i!==6)},/spacing/);
  await fails({files:[map,nifti(pixels)]},/NIfTI/);
  await fails({files:[new File(['bad'],token+'.nii.gz')]},/decompress/);
  for(const opts of [{shift:.5},{flip:true},{slope:.5}]){
    await fails({volume:n.volume,map:nifti(labels,opts)},/label/i);
  }
  await fails({volume:n.volume,map:nifti(new Uint16Array(count))},/background/);
  await fails({volume:n.volume,map:nifti(Uint16Array.from(labels,(_,i)=>i%130))},/128/);
  assert.throws(()=>app.writeGLB([]));
  assert.throws(()=>app.writeSTL([]));
  assert.throws(()=>app.writeGLB([{mesh:mapped.parts[0].mesh,color:[1,NaN,0]}]));
  const flat=await load({files:[dicom(0)]});
  assert.equal(flat.parts.length,0);
  assert.equal(flat.volume.nz,1);
  assert.ok(flat.warnings.some(w=>w.includes('slice')));
  assert.ok(flat.volume.data.every(x=>x===0));
  console.log('Pipeline passed ('+jobs+' worker jobs, synthetic DICOM, NIfTI, labels, GLB, STL).');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
