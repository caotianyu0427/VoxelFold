(() => {
'use strict';
const $=id=>document.getElementById(id), all=s=>Array.from(document.querySelectorAll(s));
const nativeToken = '';
const desktop=!!nativeToken && location.protocol==='http:' && location.hostname==='127.0.0.1';
const methods={
  lite:'Estimates up to 15 broad regions from adult T1 or dark-fluid FLAIR. Runs offline in the browser. Boundaries are approximate and strongly influenced by the atlas.',
  synth:'Estimates up to 32 structures and tissues with a local CPU model. Use a full structural brain MRI. This can take several minutes.',
  head:'Estimates the head surface and an inner region from signal intensity. No anatomical AI labels.',
  signal:'Creates an intensity surface. Suitable for exploring other anatomy.'
};
const tr=s=>s||'';
const text=(id,value)=>$(id).textContent=tr(value);
const icons={
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'M6 6l12 12M6 18 18 6',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  down:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 2.8q-1 .4-1 2M12 17v.1',
  stack:'m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  trash:'M4 6h16M7 6l1 15h8l1-15M10 6V3h4v3M10.5 11v6M13.5 11v6',
  sliders:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z',
  label:'M3 3h9l9 9-9 9-9-9zM8 8h1v1H8z',play:'m6 4 13 8-13 8z',pause:'M8 5v14M16 5v14',
  fit:'M9 4H4v5M15 4h5v5M4 15v5h5M15 20h5v-5M9 12h6M12 9v6',
  expand:'M14 4h6v6M4 14v6h6M20 4l-6 6M4 20l6-6',
  slice:'M3 3h18v18H3zM12 3v18M3 12h18M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  back:'m15 5-7 7 7 7',next:'m9 5 7 7-7 7',cut:'m2 8 10-5 10 5-10 5zM3 12v5l9 5 9-5v-5M12 13v9',
  file:'M6 3h8l5 5v13H6zM14 3v6h5M9 14h7M9 17h5',warn:'M12 3 2 21h20zM12 10v4M12 17v.2',
  eye:'M2 12q10-14 20 0-10 14-20 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hide:'M3 3l18 18M5 7q-2 2-3 5 6 9 15 5M9 5q8-2 13 7l-2 3'
};
const svg=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>';
all('[data-i]').forEach(a=>a.outerHTML=svg(a.dataset.i));
function caption(el,s){el.title=tr(s);el.setAttribute('aria-label',tr(s));}
function fill(el){el.style.setProperty('--p',100*(+el.value-el.min)/Math.max(.00001,el.max-el.min)+'%');}
const rgb=hex=>hex.slice(1).match(/../g).map(s=>parseInt(s,16)/255);
const swatches=['#83b5f8','#f8a690','#6bdebe','#ba9af8','#ffd078','#cbd7eb','#67d7e8','#e9a4dc','#cdd685','#99a5fa'];
const demoNames=['Right cerebrum','Left cerebrum','Cerebellum','Brainstem','Ventricles','Head envelope'];
const titles={inner:'Brain candidate',outer:'Head envelope',signal:'Intensity surface'};
const model=$('model'),sheet=$('slice');
let st=null,b,p,plane,cur,axis=2,cut=false,spin=false,scheduled=false,prior=0,zoom=1,center=[0,0,0],size=1,yaw=-.9,pitch=.32;
let solo=null,saved=[],worker=null,timeout=0,workerURL,activeJob=0;
let gpu=null;
try{gpu=makeGPU(model);}catch{gpu=null;}
let canvas=model;
if(!gpu && !model.getContext('2d')){
  canvas=model.cloneNode(false);model.replaceWith(canvas);
}
const visible=()=>st?.parts.filter(l=>l.visible&&l.opacity>0).sort((a,b)=>b.opacity-a.opacity||a.order-b.order)||[];
const current=()=>st?.volume;
function open(id){if(!$(id).open)$(id).showModal();}
function closeDialogs(){all('dialog[open]').forEach(d=>d.close());}
function notice(title,body){
  closeDialogs();text('noticeTitle',title);$('noticeBody').textContent=body;
  $('choices').replaceChildren();open('notice');
}
function translate(){
  all('[data-t]').forEach(el=>el.textContent=tr(el.dataset.t));
  all('[data-a]').forEach(el=>caption(el,el.dataset.a));
  refresh();
}
function addLayer(l,i){
  const row=document.createElement('div');row.className='layer';
  row.innerHTML='<div class="layer-title"><input type="color"><button class="name"></button><button class="solo"></button><button class="icon eye"></button></div><div class="barline"><input type="range" min="0" max="100"><output></output></div>';
  const [color,name,one,eye,opacity]=row.querySelectorAll('input,button'), out=row.querySelector('output');
  caption(color,tr(l.title)+tr(' color'));caption(opacity,tr(l.title)+tr(' opacity'));
  color.value=l.hex;name.textContent=tr(l.title);caption(name,l.title);
  function set(){
    row.style.setProperty('--c',l.hex);row.classList.toggle('off',!l.visible);
    opacity.value=Math.round(l.opacity*100);fill(opacity);out.textContent=opacity.value+'%';
    eye.innerHTML=svg(l.visible?'eye':'hide');eye.setAttribute('aria-pressed',String(l.visible));
    caption(eye,tr('Toggle ')+tr(l.title));
    one.classList.toggle('on',solo===i);
    one.textContent=tr(solo===i?'Back':'Solo');
  }
  eye.onclick=name.onclick=()=>{
    solo=null;l.visible=!l.visible;if(l.visible&&!l.opacity)l.opacity=1;updateRows();sync();
  };
  color.oninput=()=>{l.hex=color.value;l.color=rgb(l.hex);set();sync();};
  opacity.oninput=()=>{l.opacity=+opacity.value/100;l.visible=l.opacity>0;set();sync();};
  one.onclick=()=>{
    if(solo===i){
      st.parts.forEach((q,j)=>Object.assign(q,saved[j]));solo=null;
    }else{
      if(solo===null)saved=st.parts.map(q=>({visible:q.visible,opacity:q.opacity}));
      solo=i;st.parts.forEach((q,j)=>q.visible=i===j);l.opacity=1;
    }
    cut=false;home();updateRows();sync();
  };
  row.updateLayer=set;set();$('layers').append(row);
}
function updateRows(){for(const row of $('layers').children)row.updateLayer();}
function info(){
  const v=current();
  text('source',v?(v.demo?'Synthetic demo':v.source):'No study');
  $('dims').textContent=v?b.dims.join(' × '):'';
  text('space',v?(v.spacingKnown?b.sp.map(x=>+x.toPrecision(4)).join(' × ')+' mm':'Scale unverified'):'');
  $('tryAI').hidden=!v?.demo;
  $('atlasControls').hidden=!v?.ai;
  for(const node of all('[data-preset]'))node.disabled=!st?.parts.some(l=>inGroup(l,node.dataset.preset));
  text('summary',v?.ai?(v.ai==='lite'?'Portable AI':'SynthSeg 2.0')+' · '+st.parts.length+' regions':!v?'':v.demo?'Simulated, no patient data':v.labels?'Imported labels':st.settings.kind==='head'?'Intensity and connectivity':'Intensity threshold');
  text('kind',v?.simulated?'AI · Simulation':v?.ai==='lite'?'AI · Approximate':v?.ai==='synth'?'AI · SynthSeg':v?.demo?'Synthetic demo':v?.labels?'Label map':'Estimated');
  text('hint',v?.ai?methods[v.ai]+' Check boundaries against the original slices.':!v?'':v.demo?'Explore these simulated shapes, or open your own MRI for local AI estimates.':v.labels?'IDs come from the label map. Click a dot to change color.':st.settings.kind==='head'?'The inner estimate can include other tissue. Compare with grayscale slices and adjust the settings.':'This surface represents a signal range. It does not establish organ boundaries.');
  $('map').hidden=!v||v.demo||v.simulated||!v.geometry||Math.min(...b.dims)<3;
  $('unmap').hidden=!v||!v.labels||!!v.demo||!!v.ai;
  $('adjust').disabled=!v||Math.min(...b.dims)<3;
  $('showall').disabled=!st?.parts.length;$('clear').hidden=!v;
  $('noLayers').hidden=!v||st.parts.length>0;
  $('warn').hidden=!st?.warnings.length;
  text('warnText',st?.warnings.length?tr(st.warnings[0])+(st.warnings.length>1?'  +'+(st.warnings.length-1):''):'');
  $('warnButton').title=st?.warnings?.map(tr).join('\n')||'';
  $('empty').hidden=!!v;
  for(const key of ['nav','active','tools','compass'])$(key).hidden=!v;
  const viewNames=v?.geometry?['Front','Right','Left','Back','Top']:['−Y','−X','+X','+Y','+Z'];
  all('[data-v]').forEach((el,i)=>el.textContent=tr(viewNames[i]));
  all('.right button,.right input').forEach(el=>el.disabled=!v);
  $('clip').disabled=!st?.parts.length;
  $('overlay').disabled=!st?.parts.length;
  all('[data-axis]').forEach(el=>{
    const k=+el.dataset.axis;
    el.textContent=v?.geometry?tr(['Sagittal','Coronal','Axial'][k]):['X','Y','Z'][k];
    el.disabled=!v||(Math.min(...b.dims)<2 && b.perm[k]!==b.dims.indexOf(1));
  });
}
function refresh(){
  info();$('layers').replaceChildren();st?.parts.forEach(addLayer);$('filter').value='';filterRows();
  if(st)sync();
  else{
    $('save').disabled=true;
    for(const key of ['region','xyz','widthOut','levelOut','facts','num','tip','top','bottom','west','east'])text(key,'');
    $('hiddenModel').hidden=true;sheet.width=sheet.height=1;sheet.style.width='1px';sheet.style.height='1px';
    for(const id of ['win','level','position']){$(id).value=0;fill($(id));}
    $('position').max=1;$('region').onclick=null;
    $('clip').classList.remove('on');text('clipText','Clip at slice');
    paint();
  }
}
function sync(){
  if(!st)return;
  const list=visible();
  $('save').disabled=!list.length;
  const triangles=list.reduce((n,x)=>n+x.mesh.indices.length/3,0);
  text('facts',list.length+' / '+st.parts.length+' · '+triangles.toLocaleString('en-US')+tr(' triangles')+' · '+(gpu?'WebGL 2':'CPU'));
  $('hiddenModel').hidden=!!list.length||cut;
  text('hiddenModel',st.parts.length?'All layers hidden':'Slice view only');
  $('clip').classList.toggle('on',cut);
  text('clipText',cut?'Close cutaway':'Clip at slice');
  text('gesture',cut?'Far side retained · Scroll slice to move plane':'Drag to orbit · Scroll to zoom · Right-drag to pan');
  slice();paint();
}
function sliceLayout(){
  if(!st||!p)return;
  const box=$('frame'),s=Math.min(box.clientWidth/p.width,box.clientHeight/p.height);
  sheet.style.width=Math.max(1,Math.round(p.width*s))+'px';sheet.style.height=Math.max(1,Math.round(p.height*s))+'px';
}
const off=document.createElement('canvas');
function slice(){
  if(!st)return;
  p=planeSpec(b,axis);
  const v=current(),[mn,mx]=v.range,win=+$('win').value*(mx-mn)/100,level=mn+(mx-mn)*+$('level').value/100;
  plane=paintPlane(st,b,p,cur,win,level,$('overlay').checked);
  const {img}=plane;
  const flat=new ImageData(new Uint8ClampedArray(img.data),p.w,p.h);
  for(let j=3;j<flat.data.length;j+=4)flat.data[j]=255;
  off.width=p.w;off.height=p.h;off.getContext('2d').putImageData(flat,0,0);
  // Canvas pixels are drawable pixels. Preserve physical aspect independently from image matrix size.
  const res=clamp(Math.max(p.w,p.h),620,1780)/Math.max(p.width,p.height);
  sheet.width=Math.max(1,Math.round(p.width*res));sheet.height=Math.max(1,Math.round(p.height*res));
  const ctx=sheet.getContext('2d');
  ctx.drawImage(off,0,0,sheet.width,sheet.height);
  if($('cross').checked){
    const x=(p.fx>0?cur[p.i]+.5:p.w-cur[p.i]-.5)*sheet.width/p.w;
    const y=(p.fy>0?cur[p.j]+.5:p.h-cur[p.j]-.5)*sheet.height/p.h;
    const unit=Math.max(sheet.width,sheet.height)/430,gap=6*unit;
    ctx.strokeStyle='#76ffe2d4';ctx.lineWidth=unit;ctx.beginPath();
    for(const [a,d,e,f] of [[0,y,Math.max(0,x-gap),y],[x+gap,y,sheet.width,y],[x,0,x,Math.max(0,y-gap)],[x,y+gap,x,sheet.height]]){ctx.moveTo(a,d);ctx.lineTo(e,f);}
    ctx.stroke();
  }
  sliceLayout();
  all('[data-axis]').forEach(el=>el.classList.toggle('on',+el.dataset.axis===axis));
  const id=labelAt(st,b,cur),l=st.parts.find(a=>a.id===id);
  const shown=cur[p.k]+1;
  $('position').max=b.dims[p.k];$('position').value=shown;
  $('prev').disabled=shown===1;$('next').disabled=shown===b.dims[p.k];
  $('num').textContent=shown+' / '+b.dims[p.k];
  $('xyz').textContent=cur.map(x=>x+1).join(' · ');
  $('region').replaceChildren();
  if(l){const dot=document.createElement('i');dot.style.setProperty('--c',l.hex);$('region').append(dot,tr(l.title));}
  else text('region',id?(anatomy[v.ai]?.[id]?.[0]||'Region '+id)+' (slice only)':'Unlabeled');
  $('region').disabled=!l;
  $('region').onclick=l?()=>$('layers').children[st.parts.indexOf(l)].querySelector('.solo').click():null;
  for(const [i,key] of ['top','bottom','west','east'].entries())text(key,!v.geometry?'':[['S','I','A','P'],['S','I','R','L'],['A','P','R','L']][axis][i]);
  text('tip',(p.k===2?tr('Native plane'):tr('Reformatted'))+tr('. Scroll to browse and click to locate. Disable overlay and crosshair for grayscale.'));
  const num=x=>Math.abs(x)>=1e5?x.toExponential(1):String(+x.toPrecision(4));
  text('widthOut',num(win));text('levelOut',num(level));
  for(const id of ['position','win','level'])fill($(id));
  if(cut)paint();
}
function move(n){if(st){cur[p.k]=clamp(n,0,b.dims[p.k]-1);slice();}}
function pick(e){
  if(!st)return;
  const r=sheet.getBoundingClientRect();
  pixelAt(cur,p,clamp(Math.floor((e.clientX-r.left)*p.w/r.width),0,p.w-1),clamp(Math.floor((e.clientY-r.top)*p.h/r.height),0,p.h-1));
  slice();
}
function compass(view){
  const c=$('compass').getContext('2d');c.clearRect(0,0,192,192);
  c.font='bold 23px sans-serif';c.textAlign='center';c.textBaseline='middle';
  const lines=[];
  for(let i=0;i<3;i++)for(const k of [1,-1])lines.push({
    x:k*view.right[i],y:-k*view.up[i],z:k*view.eye[i],
    s:current().geometry?['LR','PA','SI'][i][k<0?1:0]:(k>0?'+':'−')+'XYZ'[i],color:['#ffb997','#85bdf5','#80e7ce'][i]});
  for(const {x,y,z,s,color} of lines.sort((a,b)=>a.z-b.z)){
    if(z<-.93)continue;
    c.globalAlpha=z<0?.5:1;c.strokeStyle=c.fillStyle=color;c.lineWidth=2.4;c.beginPath();c.moveTo(96,96);c.lineTo(96+54*x,96+54*y);c.stroke();c.fillText(s,96+74*x,96+74*y);
  }
  c.globalAlpha=1;
}
function paint(){if(!scheduled){scheduled=true;requestAnimationFrame(draw);}}
function scale(w,h,r){return Math.min(w*.88,(h-Math.min(155*r,.33*h))*.94)*zoom/size;}
function draw(time){
  scheduled=false;
  if(spin&&st){if(prior)yaw+=Math.min(100,time-prior)*.00042;prior=time;paint();}
  const w0=canvas.clientWidth,h0=canvas.clientHeight;
  if(!w0||!h0)return;
  const ratio=Math.min(gpu?2:1,devicePixelRatio||1,2300/Math.max(w0,h0));
  const w=Math.max(1,Math.round(w0*ratio)),h=Math.max(1,Math.round(h0*ratio));
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  const view=camera(yaw,pitch,center,scale(w,h,ratio));
  if(st)compass(view);
  if(cut && st){
    const axis=b.dirs[p.k],n=mul(axis,dot(axis,view.eye)<0?-1:1);
    view.cut=[...n,dot(plane.o,n)];
  }
  if(gpu)gpu(visible(),view,w,h,cut?plane:null);else drawCPU(canvas,visible(),view,w,h,cut?plane:null);
}
function rotate(on){
  spin=on;prior=0;$('spin').innerHTML=svg(on?'pause':'play');$('spin').classList.toggle('on',on);paint();
}
function fit(){
  const list=visible();
  if(list.length){({size,center}=bounds(list));size=Math.max(size,.01);}
  else{size=b?Math.max(...b.lengths):200;center=[0,0,0];}
  zoom=1;
}
function home(){yaw=-.92;pitch=.28;fit();rotate(false);if(cut)align();}
function align(){({yaw,pitch}=clipPose(p));paint();}
function magnify(f){zoom=clamp(zoom*f,.29,7);paint();}
function gray(){ $('win').value=100;$('level').value=50;slice(); }
function release(){
  stop();solo=null;saved=[];st=b=p=plane=cur=null;axis=2;cut=false;
  off.width=off.height=1;
  document.body.classList.remove('big');
  $('choices').replaceChildren();$('compass').width=192;
  home();refresh();
}
function accept(result,keep){
  const old=st;
  st=result;
  const v=current();b=basis(v);
  const hasInner=st.parts.some(l=>l.kind==='inner');
  st.parts.forEach((l,i)=>{
    const before=keep&&old?.parts.find(q=>q.kind===l.kind&&q.id===l.id);
    const record=anatomy[l.kind]?.[l.id];
    l.group=record?.[2];l.side=record?.[3];
    l.title=record?record[0]:l.kind==='demo'?demoNames[l.id-1]:titles[l.kind]||('Region '+l.id);
    l.name=l.kind==='region'?'Region '+l.id:l.title;
    const color=record?record[1]:l.kind==='outer'?'#c1d6e6':l.kind==='inner'?'#efaa93':l.kind==='signal'?'#88d6d2':swatches[i%swatches.length];
    l.hex=before?before.hex:color;l.color=rgb(l.hex);
    l.opacity=l.kind==='outer'&&hasInner?.19:l.kind==='demo'&&l.id===6?.24:1;
    l.visible=l.group!=='csf'&&!(l.kind==='demo'&&l.id===6);l.order=st.parts.length-i;
  });
  if(v.ai){
    const groups=['surface','lower','deep','fluid','white','csf'];
    st.parts.sort((a,b)=>groups.indexOf(a.group)-groups.indexOf(b.group)||a.id-b.id);
  }
  if(!keep){
    cur=b.dims.map(x=>Math.floor(x/2));
    if(v.demo)cur=[Math.floor(v.nx*.62),Math.floor(v.ny*.5),Math.floor(v.nz*.60)];
    axis=b.perm.indexOf(b.dims.includes(1)?b.dims.indexOf(1):2);
    $('win').value=100;$('level').value=50;$('overlay').checked=true;$('cross').checked=true;
  }
  cut=false;solo=null;saved=[];home();refresh();
  if(!keep&&!v.demo&&matchMedia('(max-width:1030px)').matches)$('stage').scrollIntoView({block:'start'});
}
function stop(){
  activeJob++;clearTimeout(timeout);
  if(worker){worker.terminate();worker=null;}
  if(workerURL){URL.revokeObjectURL(workerURL);workerURL=null;}
  $('progress').close();
}
function failed(message){
  stop();
  notice('Import or reconstruction stopped',tr(message)+(st?'\n'+tr('The previous result is still displayed.'):''));
}
function run(job){
  stop();closeDialogs();rotate(false);
  text('activity','Preparing local processing');open('progress');
  const ticket=activeJob;
  const native=desktop&&job.options?.kind==='synth'&&!job.map;
  $('inferenceNote').hidden=!native;
  if(native)job.connection={token:nativeToken,endpoint:new URL('/segment',location.origin).href};
  try{
    workerURL=URL.createObjectURL(new Blob([$('workerSource').textContent],{type:'text/javascript'}));
    worker=new Worker(workerURL);
    timeout=setTimeout(()=>failed('Timed out. Reduce input size or detail.'),native?3600000:300000);
    worker.onerror=e=>{e.preventDefault();if(ticket===activeJob)failed('Local worker failed. Download the complete HTML and use a recent browser.');};
    worker.onmessage=({data})=>{
      if(ticket!==activeJob)return;
      if(data.message){text('activity',data.message);return;}
      if(data.error){failed(data.error);return;}
      stop();
      if(data.choices){
        const details=tr('Select a series and verify the slice count.');
        notice('Choose series',details+(data.skipped?'\n'+tr('Skipped files ')+data.skipped:'')+(data.problem?'\n'+tr(data.problem):''));
        data.choices.forEach((c,i)=>{
          const btn=document.createElement('button');btn.className='outline block';
          btn.textContent='#'+(i+1)+' · '+c.desc+' · '+c.cols+' × '+c.rows+' × '+c.frames;
          btn.onclick=()=>run({...job,choice:i});$('choices').append(btn);
        });
        return;
      }
      accept(data.result,!!job.volume);
    };
    worker.postMessage(job);
  }catch{failed('This task needs a recent desktop browser.');}
}
function importFiles(list){
  const files=Array.from(list);
  if(files.length)run({files,options:{kind:$('method').value}});
}
function choose(input,cb){
  const el=$(input);el.value='';
  el.onchange=()=>{const files=[...el.files];el.value='';if(files.length)cb(files);};el.click();
}
function inGroup(l,key){
  return key==='deep'?['deep','fluid','lower'].includes(l.group):
    key==='fluid'?['fluid','csf'].includes(l.group):l.side===key;
}
function filterRows(){
  const query=$('filter').value.toLowerCase().trim();
  let matches=0;
  Array.from($('layers').children).forEach((row,i)=>{
    row.hidden=!st.parts[i].title.toLowerCase().includes(query);
    if(!row.hidden)matches++;
  });
  $('noMatch').hidden=!query||!!matches;
}
function showSettings(defaults){
  const opts=defaults?{}:st.settings;
  $('detail').value=opts.detail??1;
  $('mode').value=opts.kind||(defaults?st.settings.kind:'head');
  $('modeRow').hidden=!!current().simulated||!!current().labels&&!current().ai;
  for(const [key,value] of Object.entries({outer:opts.headThreshold||0,inner:opts.brainThreshold||0,erosion:opts.erosionMM||3.5,signal:opts.signal||105})){
    const el=$(key);el.value=value;
    el.oninput=()=>{fill(el);el.nextElementSibling.textContent=el.value;};el.oninput();
  }
  $('mode').onchange=()=>{
    text('modeNote',$('modeRow').hidden?'':methods[$('mode').value]);
    $('headControls').hidden=$('modeRow').hidden||$('mode').value!=='head';
    $('signalControls').hidden=$('modeRow').hidden||$('mode').value!=='signal';
  };
  $('mode').onchange();open('settings');
}
function download(ext){
  try{
    const bytes=ext==='nii'?writeLabels(current()):ext==='tsv'?writeLegend(current(),st.parts):ext==='glb'?writeGLB(visible()):writeSTL(visible());
    const url=URL.createObjectURL(new Blob([bytes],{type:ext==='nii'?'application/octet-stream':ext==='tsv'?'text/tab-separated-values':ext==='glb'?'model/gltf-binary':'model/stl'}));
    const el=document.createElement('a');
    el.href=url;el.download=((current().demo||current().simulated)?'VoxelFold-Demo':current().ai?'VoxelFold-'+current().ai:'VoxelFold-Model')+'.'+ext;
    document.body.append(el);el.click();el.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
    $('exportDialog').close();
  }catch(e){notice('Export failed','Try reducing model detail or the number of visible surfaces.');}
}
function bind(){
  for(const id of ['method','mode']){
    if(!desktop)$(id).querySelector('[value=synth]').remove();
    $(id).value=desktop?'synth':'lite';
  }
  $('method').onchange=()=>text('methodNote',methods[$('method').value]);
  $('method').onchange();
  $('filter').oninput=filterRows;
  for(const node of all('[data-preset]'))node.onclick=()=>{
    solo=null;
    for(const l of st.parts){l.visible=inGroup(l,node.dataset.preset);if(l.visible&&!l.opacity)l.opacity=1;}
    cut=false;updateRows();home();sync();
  };
  $('help').onclick=()=>open('guide');
  $('open').onclick=$('emptyOpen').onclick=()=>open('importDialog');
  $('tryAI').onclick=()=>run({simulate:true,options:{kind:'lite'}});
  $('demo').onclick=$('emptyDemo').onclick=()=>run({demo:true});
  $('choose').onclick=()=>choose('files',importFiles);
  $('folder').onclick=()=>choose('directory',importFiles);
  $('clear').onclick=release;
  $('cancel').onclick=stop;
  $('progress').oncancel=e=>{e.preventDefault();stop();};
  $('notice').onclose=()=>{if(!$('notice').open)$('choices').replaceChildren();};
  all('.close').forEach(el=>el.onclick=()=>el.closest('dialog').close());
  $('warnButton').onclick=()=>notice('Data and model notes',st.warnings.map(tr).join('\n\n'));
  $('showall').onclick=()=>{
    $('filter').value='';filterRows();solo=null;st.parts.forEach(l=>{l.visible=true;if(l.opacity===0)l.opacity=1;});
    updateRows();fit();sync();
  };
  $('map').onclick=()=>choose('labelFile',files=>{
    if(st&&!current().demo&&!current().simulated)run({volume:current(),map:files[0],options:st.settings});
  });
  $('unmap').onclick=()=>run({volume:current(),remove:true,options:{...st.settings,kind:'head'}});
  $('adjust').onclick=()=>showSettings(false);$('auto').onclick=()=>showSettings(true);
  $('apply').onclick=()=>run({volume:current(),options:{
    detail:+$('detail').value,kind:$('mode').value,headThreshold:+$('outer').value,
    brainThreshold:+$('inner').value,erosionMM:+$('erosion').value,signal:+$('signal').value
  }});
  $('save').onclick=()=>{
    const v=current();
    $('exportInfo').textContent=visible().length+tr(' surfaces')+((v.demo||v.simulated)?tr(' · Synthetic demo'):'')+
      (!v.geometry||!v.spacingKnown?'\n'+tr('Orientation or scale is unverified. Export uses the current approximate grid.'):'')+
      (st.warnings.length?'\n'+st.warnings.map(tr).join('\n'):'');
    $('labelExport').hidden=!v.ai;
    open('exportDialog');
  };
  $('nii').onclick=()=>download('nii');$('tsv').onclick=()=>download('tsv');
  $('glb').onclick=()=>download('glb');$('stl').onclick=()=>download('stl');
  $('win').oninput=$('level').oninput=$('cross').onchange=$('overlay').onchange=slice;
  $('defaultGray').onclick=gray;
  $('position').oninput=e=>move(+e.target.value-1);
  $('prev').onclick=()=>move(cur[p.k]-1);$('next').onclick=()=>move(cur[p.k]+1);
  $('clip').onclick=()=>{cut=!cut;rotate(false);fit();if(cut)align();else home();sync();};
  all('[data-axis]').forEach(el=>el.onclick=()=>{
    axis=+el.dataset.axis;slice();if(cut){rotate(false);align();}
  });
  $('expand').onclick=()=>{
    document.body.classList.toggle('big');sliceLayout();paint();
    if(matchMedia('(max-width:1030px)').matches)$('frame').scrollIntoView({block:'center'});
  };
  let scroll=0;
  $('frame').addEventListener('wheel',e=>{
    if(!st)return;
    e.preventDefault();scroll+=e.deltaY*(e.deltaMode?16:1);
    if(Math.abs(scroll)>14){move(cur[p.k]+Math.sign(scroll));scroll=0;}
  },{passive:false});
  sheet.onpointerdown=e=>{sheet.setPointerCapture(e.pointerId);pick(e);};
  sheet.onpointermove=e=>{if(sheet.hasPointerCapture(e.pointerId))pick(e);};
  sheet.onkeydown=e=>{if(st&&e.key.startsWith('Arrow')){e.preventDefault();move(cur[p.k]+(['ArrowRight','ArrowUp'].includes(e.key)?1:-1));}};
  $('home').onclick=canvas.ondblclick=home;
  $('more').onclick=()=>magnify(1.2);$('less').onclick=()=>magnify(1/1.2);
  $('spin').onclick=()=>rotate(!spin);
  all('[data-v]').forEach(el=>el.onclick=()=>{
    [yaw,pitch]=[[0,0],[-Math.PI/2,0],[Math.PI/2,0],[Math.PI,0],[0,Math.PI/2]][+el.dataset.v];rotate(false);
  });
  canvas.oncontextmenu=e=>e.preventDefault();
  const touch=new Map();
  canvas.onpointerdown=e=>{
    if(!st)return;
    rotate(false);canvas.setPointerCapture(e.pointerId);
    touch.set(e.pointerId,[e.clientX,e.clientY,e.button===2||e.shiftKey]);
  };
  canvas.onpointermove=e=>{
    if(!st||!touch.has(e.pointerId))return;
    const [x,y,pan]=touch.get(e.pointerId),dx=e.clientX-x,dy=e.clientY-y;
    touch.set(e.pointerId,[e.clientX,e.clientY,pan]);
    if(touch.size===2){
      const other=[...touch].find(([id])=>id!==e.pointerId)[1];
      const dst=(a,b)=>Math.max(3,Math.hypot(a-other[0],b-other[1]));
      magnify(dst(e.clientX,e.clientY)/dst(x,y));return;
    }
    if(pan){
      const {right,up}=camera(yaw,pitch),s=scale(canvas.clientWidth,canvas.clientHeight,1);
      center=center.map((k,i)=>k+(dy*up[i]-dx*right[i])/s);
    }else{yaw-=dx*.008;pitch=clamp(pitch+dy*.008,-Math.PI/2,Math.PI/2);}
    paint();
  };
  canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>touch.delete(e.pointerId);
  canvas.addEventListener('wheel',e=>{if(st){e.preventDefault();magnify(Math.exp(-e.deltaY*.0017));}},{passive:false});
  canvas.onkeydown=e=>{
    if(!st)return;
    if(e.key.startsWith('Arrow')){
      e.preventDefault();yaw+=(e.key==='ArrowLeft'?1:e.key==='ArrowRight'?-1:0)*.14;
      pitch=clamp(pitch+(e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0)*.14,-Math.PI/2,Math.PI/2);paint();
    }
    if(e.key==='0')home();
    if(e.key==='+'||e.key==='=')magnify(1.13);if(e.key==='-')magnify(.88);
  };
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();rotate(false);});
  canvas.addEventListener('webglcontextrestored',()=>{gpu=makeGPU(canvas);paint();});
  window.addEventListener('dragover',e=>{
    e.preventDefault();
    if(e.dataTransfer.types.includes('Files')&&!worker)$('dropzone').hidden=false;
  });
  window.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('dropzone').hidden=true;});
  window.addEventListener('drop',e=>{
    e.preventDefault();$('dropzone').hidden=true;
    if(!worker&&e.dataTransfer.files.length)importFiles(e.dataTransfer.files);
  });
  const observer=new ResizeObserver(()=>{sliceLayout();paint();});
  observer.observe($('stage'));observer.observe($('frame'));
}
bind();translate();run({demo:true});
})();
