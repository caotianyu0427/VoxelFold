'use strict';
// Smoke-test the shipped bundle without browser dependencies or network access.
// This small DOM supports only markup, selectors and canvas calls used by VoxelFold.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {File}=require('node:buffer');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const scripts=[...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length,2);
assert.match(scripts[0][1],/id="workerSource"/);
const noop=()=>{}, frames=[], blobs=new Map(), downloads=new Map();
let serial=0, pending, demo;
class ImageData{
  constructor(a,b,c){
    this.width=c?b:a;this.height=c||b;
    this.data=c?a:new Uint8ClampedArray(a*b*4);
    assert.equal(this.data.length,this.width*this.height*4);
  }
}
class Element{
  constructor(tag){
    this.tag=tag;this.dataset={};this.children=[];this.attrs={};this.style={setProperty:noop};
    this.clientWidth=240;this.clientHeight=200;this.textContent='';this.value='';
    this.classList={toggle:(key,on)=>{const s=new Set((this.className||'').split(' '));
      if(on??!s.has(key))s.add(key);else s.delete(key);this.className=[...s].join(' ');},
      remove:key=>this.classList.toggle(key,false)};
  }
  setAttribute(k,v){
    this.attrs[k]=v;
    if(k.startsWith('data-'))this.dataset[k.slice(5)]=v;
    else if(k==='class')this.className=v;
    else if(!k.includes('-'))this[k]=v;
  }
  set innerHTML(s){this.replaceChildren();if(!s.startsWith('<svg'))parse(this,s);}
  append(...nodes){for(const n of nodes){if(typeof n==='string')this.textContent+=n;
    else{n.parent=this;this.children.push(n);}}}
  replaceChildren(){this.children=[];this.textContent='';}
  remove(){this.parent.children.splice(this.parent.children.indexOf(this),1);}
  get nextElementSibling(){return this.parent.children[this.parent.children.indexOf(this)+1];}
  closest(sel){return this.matches(sel)?this:this.parent?.closest(sel);}
  matches(sel){
    if(sel.includes(' ')){const [parent,child]=sel.split(' ');return this.matches(child)&&this.parent?.closest(parent);}
    if(sel.startsWith('.'))return (this.className||'').split(' ').includes(sel.slice(1));
    if(sel==='dialog[open]')return this.tag==='dialog'&&this.open;
    if(sel.startsWith('[')){const [k,v]=sel.slice(1,-1).split('=');return v?this.attrs[k]===v:k in this.attrs;}
    return this.tag===sel;
  }
  querySelectorAll(sel){
    const matches=[],selectors=sel.split(',');
    function visit(el){for(const child of el.children){
      if(selectors.some(s=>child.matches(s)))matches.push(child);
      visit(child);
    }}
    visit(this);return matches;
  }
  querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
  click(){if(this.disabled)return;
    if(this.tag==='a')downloads.set(this.download,blobs.get(this.href));
    else this.onclick?.({target:this});
  }
  showModal(){this.open=true;}
  close(){if(this.open){this.open=false;this.onclose?.();}}
  addEventListener(){}
  setPointerCapture(){}
  getBoundingClientRect(){return {left:0,top:0,width:this.clientWidth,height:this.clientHeight};}
  getContext(kind){if(kind!=='2d')return null;
    return {beginPath:noop,moveTo:noop,lineTo:noop,stroke:noop,fillText:noop,clearRect:noop,
      putImageData:img=>this.image=img,drawImage:src=>this.image=src.image};}
}
const ids=new Map();
function parse(root,markup){
  const stack=[root];
  for(const [,close,tag,attrs] of markup.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>/gi)){
    if(close){assert.equal(stack.pop().tag,tag);continue;}
    const el=new Element(tag);
    for(const [,k,v] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g))el.setAttribute(k,v??true);
    if(el.id){assert(!ids.has(el.id),'Duplicate ID '+el.id);ids.set(el.id,el);}
    stack.at(-1).append(el);
    if(!['input','br','hr','img'].includes(tag)&&!attrs.endsWith('/'))stack.push(el);
  }
  assert.equal(stack.length,1);
}
const body=new Element('body');
function resetPage(){
  ids.clear();body.replaceChildren();frames.length=0;
  parse(body,html.slice(html.indexOf('<body>')+6,scripts[0].index));
  ids.set('workerSource',{textContent:scripts[0][2]});
}
const $=id=>{assert(ids.has(id),'Missing element '+id);return ids.get(id);};
const document={body,getElementById:$,querySelectorAll:s=>body.querySelectorAll(s),createElement:t=>new Element(t)};
const globals={Blob,File,TextEncoder,TextDecoder,ArrayBuffer,DataView,Uint8Array,Uint8ClampedArray,
  Uint16Array,Uint32Array,Float32Array,Float64Array,ReadableStream,DecompressionStream};
// Avoid proxy overhead in the per-voxel loops on recent Node versions.
const context=bindings=>Object.assign(vm.createContext(vm.constants?.DONT_CONTEXTIFY),bindings);
class Worker{
  constructor(url){this.script=blobs.get(url);assert(this.script);}
  terminate(){this.stopped=true;}
  postMessage(job){
    const data={...job};
    if(data.volume)data.volume=structuredClone(data.volume);
    pending=this.script.text().then(async source=>{
      if(this.stopped)return;
      const messages=[];
      const self={postMessage:(msg,transfer=[])=>messages.push(structuredClone(msg,{transfer}))};
      vm.runInContext(source,context({...globals,self,fetch:mockFetch}));
      await self.onmessage({data});
      for(const msg of messages){
        if(this.stopped)break;
        if(data.demo&&msg.result)demo=msg.result.volume;
        this.onmessage({data:msg});
      }
    });
  }
}
// Simulate the native protocol only. No ONNX inference, HTTP or real scan.
let mockFetch;
class LocalURL extends URL{
  static createObjectURL(blob){const url='blob:local-'+(++serial);blobs.set(url,blob);return url;}
  static revokeObjectURL(url){blobs.delete(url);}
}
function boot(native=false){
  resetPage();
  const app=context({...globals,document,ImageData,Worker,devicePixelRatio:1,
  window:{addEventListener:noop},matchMedia:()=>({matches:false}),ResizeObserver:class{observe(){}},
  URL:LocalURL,location:new URL(native?'http://127.0.0.1:4567/':'file:///index.html'),
  requestAnimationFrame:cb=>frames.push(cb),setTimeout:noop,clearTimeout:noop});
  const script=scripts[1][2];
  vm.runInContext(native?script.replace("const nativeToken = '';", "const nativeToken = 'test-only';"):script,app);
  return app;
}
const draw=()=>frames.splice(0).forEach(cb=>cb(10));
async function finish(){
  assert(pending,'No worker was started');await pending;pending=null;
  assert(!$('notice').open,$('noticeBody').textContent);
  assert(!$('progress').open,'Worker did not finish');
  draw();
}
const rows=()=>$('layers').children;
const visible=row=>row.querySelector('.eye').attrs['aria-pressed']==='true';
const name=row=>row.querySelector('.name').textContent;
const change=(el,value)=>{el.value=value;el.oninput({target:el});};
function save(ext){
  $('save').click();assert($('exportDialog').open);
  $(ext).click();assert(!$('exportDialog').open,$('noticeBody').textContent);
  return [...downloads.values()].at(-1);
}
async function main(){
  const app=boot();
  assert.equal($('method').value,'lite');
  for(const key of ['method','mode'])assert.equal($(key).querySelector('[value=synth]'),null);
  await finish();
  assert.equal($('source').textContent,'Synthetic demo');
  assert.equal(rows().length,6);assert.equal(rows().filter(visible).length,5);
  assert($('model').image.data.some(Boolean));assert($('slice').image.data.some(Boolean));
  const first=rows()[0],solo=first.querySelector('.solo');
  first.querySelector('.eye').click();assert(!visible(first));
  solo.click();assert.deepEqual(rows().filter(visible),[first]);
  solo.click();assert(!visible(first));assert.equal(rows().filter(visible).length,4);
  $('showall').click();assert(rows().every(visible));
  const n=+$('position').value;$('next').click();assert.equal(+$('position').value,n+1);
  $('prev').click();assert.equal(+$('position').value,n);
  $('slice').onpointerdown({pointerId:1,clientX:120,clientY:100});
  $('clip').click();draw();assert.equal($('clipText').textContent,'Close cutaway');
  $('clip').click();$('adjust').click();assert($('settings').open&&$('modeRow').hidden);
  $('detail').value='0';$('apply').click();await finish();assert.equal(rows().length,6);
  const glb=save('glb');assert.equal(await glb.slice(0,4).text(),'glTF');
  $('tryAI').click();await finish();
  assert.equal($('kind').textContent,'AI · Simulation');
  assert.equal(rows().length,15);
  assert($('map').hidden);
  $('clear').click();draw();assert.equal(rows().length,0);
  assert($('save').disabled&&!$('empty').hidden&&$('clear').hidden);
  assert.equal($('source').textContent,'No study');

  // Feed only synthetic intensities back through the NIfTI file picker, with no labels.
  const {nx,ny,nz,sx,sy,sz}=demo;
  const voxels=new Uint8Array(nx*ny*nz/8);
  for(let z=0,i=0;z<nz;z+=2)for(let y=0;y<ny;y+=2)for(let x=0;x<nx;x+=2){
    voxels[i++]=Math.max(0,Math.min(255,Math.round(demo.data[x+nx*(y+ny*z)])));
  }
  const input=app.writeLabels({...demo,nx:nx/2,ny:ny/2,nz:nz/2,sx:2*sx,sy:2*sy,sz:2*sz,ai:'lite',labels:voxels});
  input[68]=input[69]=0; // remove the NIfTI label intent
  $('open').click();assert($('importDialog').open);assert.equal($('method').value,'lite');
  $('choose').click();$('files').files=[new File([input],'synthetic.nii')];$('files').onchange();
  await finish();
  assert(!$('atlasControls').hidden,$('warnText').textContent);
  assert(rows().some(r=>name(r)==='Left frontal lobe'));
  change($('filter'),'frontal');assert.equal(rows().filter(r=>!r.hidden).length,2);
  $('presets').querySelector('[data-preset=left]').click();
  assert(rows().some(visible)&&rows().filter(visible).every(r=>name(r).startsWith('Left ')));
  $('showall').click();assert(rows().every(r=>!r.hidden&&visible(r)));
  change(rows()[0].querySelector('input'),'#123456');
  const legend=await save('tsv').text();assert.match(legend,/#123456/);
  const grid=await save('nii').arrayBuffer();assert.equal(grid.byteLength,input.length);
  assert(new Uint8Array(grid,352).some(Boolean));
  $('clear').click();assert($('atlasControls').hidden&&$('save').disabled);
  boot(true);
  for(const key of ['method','mode'])assert.equal($(key).value,'synth');
  $('cancel').click();await finish();assert.equal(rows().length,0);
  let request;
  mockFetch=async(url,opts)=>{
    request={url,opts};
    const labels=Uint8Array.from(opts.body,(v,i)=>v>135?(i%(nx/2)>=nx/4?3:42):0);
    return {ok:true,status:200,arrayBuffer:async()=>labels.buffer};
  };
  $('open').click();$('choose').click();
  $('files').files=[new File([input],'synthetic.nii')];$('files').onchange();
  assert(!$('inferenceNote').hidden);await finish();
  assert.equal(request.url,'http://127.0.0.1:4567/segment');
  assert.equal(request.opts.headers['X-VoxelFold'],'test-only');
  assert.equal(request.opts.method,'POST');assert.equal(request.opts.mode,'same-origin');
  assert.deepEqual(JSON.parse(request.opts.headers['X-Grid']).dims,[nx/2,ny/2,nz/2]);
  assert.deepEqual(rows().map(name),['Left cerebral cortex','Right cerebral cortex']);
  assert.match(await save('tsv').text(),/SynthSeg 2[.]0/);
  $('adjust').click();assert.equal($('mode').value,'synth');assert(!$('modeRow').hidden);
  console.log('Interface passed: demo, CPU pixels, layers, slice, cutaway, rebuild, clear, synthetic MRI, AI presets, GLB, TSV, NIfTI, cancellation and mock desktop bridge.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
