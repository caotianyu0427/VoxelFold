'use strict';
// Exercise the built-in classifier, including transfer semantics. Native network
// transport is stubbed in this test and is never claimed as a real inference.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const worker=html.split('id="workerSource">')[1].split('</script>')[0];
assert(!/[\u3400-\u9FFF]/.test(html));
assert.equal(html.split("const nativeToken = '';").length,2);
assert.match(html,/connect-src 'none'/);
assert(!/localStorage|sessionStorage|indexedDB|sendBeacon|WebSocket/.test(html));
const ids=Array.from(html.matchAll(/\sid="([^"]+)"/g),m=>m[1]);
assert.equal(ids.length,new Set(ids).size);
for(const [,id] of html.matchAll(/\$\('([a-zA-Z0-9]+)'\)/g))assert(ids.includes(id),id);
let last,requests=0,client;
globalThis.self={postMessage(message,transfer=[]){
  if(!message.message)last=structuredClone(message,{transfer});
}};
globalThis.fetch=async (...args)=>{requests++;return client(...args);};
vm.runInThisContext(worker+'\nglobalThis.tables=anatomy;');
vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../src/export.js'),'utf8'));
async function job(data){
  last=null;
  await self.onmessage({data:structuredClone(data)});
  assert(last);
  return last;
}
async function main(){
  const input=makeDemo();
  input.labels=null;input.source='NIfTI';
  const j={volume:input,options:{kind:'lite'}};
  const {result:r,error}=await job(j);
  assert(r,error);assert.equal(r.volume.ai,'lite');
  assert.equal(r.parts.length,15);
  assert(r.parts.every(p=>p.kind==='lite'));
  assert.equal(Object.keys(tables.synth).length,32);
  const engine=fs.readFileSync(path.join(__dirname,'../native/engine.py'),'utf8');
  const vocabulary=engine.match(/IDS = \(([^)]+)\)/)[1].split(',').map(Number);
  assert.deepEqual(vocabulary,[0,...Object.keys(tables.synth).map(Number)]);
  assert.equal(new Set(Object.values(tables.synth).map(a=>a[1])).size,32);
  for(const p of r.parts){
    const [name,hex]=tables.lite[p.id],xyz=p.mesh.positions;
    let x=0;
    for(let k=0;k<xyz.length;k+=3)x+=xyz[k];
    assert(!name.startsWith('Left')||x>0);
    assert(!name.startsWith('Right')||x<0);
    p.name=name;p.hex=hex;p.color=hex.slice(1).match(/../g).map(q=>parseInt(q,16)/255);
  }
  const model=Buffer.from(writeGLB(r.parts)),json=JSON.parse(model.toString('utf8',20,20+model.readUInt32LE(12)));
  assert.deepEqual(json.nodes.map(n=>n.name),r.parts.map(p=>p.name));
  assert.equal(json.materials.length,15);
  const table=Buffer.from(writeLegend(r.volume,r.parts)).toString();
  assert.match(table,/Left frontal lobe/);assert.equal(table.trim().split('\n').length,16);
  const bytes=writeLabels(r.volume),m=Nifti.parse(bytes.buffer);
  Nifti.checkGrid(r.volume,m);assert.deepEqual(Uint8Array.from(m.data),r.volume.labels);
  const rebuilt=await job({volume:r.volume,options:{kind:'lite',detail:0}});
  assert.deepEqual(rebuilt.result.volume.labels,r.volume.labels);
  const external=await job({...j,volume:r.volume,map:new File([bytes],'labels.nii')});
  assert(!external.result.volume.ai);assert(external.result.parts.every(p=>p.kind==='region'));
  const skipped=await job({...j,volume:{...input,geometry:false}});
  assert(!skipped.result.volume.ai);assert.match(skipped.result.warnings[0],/AI skipped/);
  assert.equal(requests,0);
  const bad=await job({volume:input,options:{kind:'synth'},connection:{token:'test',endpoint:'https://host.invalid/segment'}});
  assert.match(bad.error,/desktop/);assert.equal(requests,0);
  const native={volume:input,options:{kind:'synth'},connection:{token:'test',endpoint:'http://127.0.0.1:8000/segment'}};
  client=async()=>({status:409,ok:false});assert.match((await job(native)).error,/finishing/);
  client=async()=>({status:200,ok:true,arrayBuffer:()=>new ArrayBuffer(12)});
  assert.match((await job(native)).error,/invalid/);
  client=async(endpoint,params)=>{
    assert.equal(params.mode,'same-origin');assert.equal(params.redirect,'error');
    assert.deepEqual(JSON.parse(params.headers['X-Grid']),{dims:[input.nx,input.ny,input.nz],
      matrix:[[input.sx,0,0],[0,input.sy,0],[0,0,input.sz]]});
    assert.deepEqual(params.body,input.data);
    const out=Uint8Array.from(r.volume.labels,id=>[0,3,42,17,53][id]||0);
    return {status:200,ok:true,arrayBuffer:()=>out.buffer};
  };
  const advanced=(await job(native)).result;
  assert.equal(advanced.volume.ai,'synth');
  assert.deepEqual(advanced.parts.map(p=>tables.synth[p.id][0]),['Left cerebral cortex','Left hippocampus','Right cerebral cortex','Right hippocampus']);
  assert.equal(requests,3);
  console.log('Portable AI passed on a synthetic scan. GLB, NIfTI, TSV, side checks, provenance and mocked desktop transport passed.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
