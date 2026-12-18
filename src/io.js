/* Local, bounded readers. Only synthetic identifiers and numerical grids leave this module. */
(() => {
  'use strict';
  const maxBytes = 256 * 1024**2, maxCount = 4096;
  const isInputError = err => typeof globalThis.VFInputError==='function' && err instanceof globalThis.VFInputError;
  const fail = msg => { throw new (globalThis.VFInputError || Error)(msg); };
  const suffix = f => /\.nii(?:\.gz)?$/i.test(f.name);
  const tooBig='Select at most 4,096 files and 256 MiB per import. Choose a single series.';
  const check = files => {
    if (!files.length) fail('No readable files.');
    if (files.length>maxCount || files.reduce((n,f)=>n+f.size,0)>maxBytes) fail(tooBig);
  };
  async function nii(file){
    check([file]);
    if (!suffix(file)) fail('Select a .nii or .nii.gz file.');
    return Nifti.parse(/\.gz$/i.test(file.name) ?
      await inflateLimited(file,'gzip',maxBytes) : await file.arrayBuffer());
  }
  async function readStudy(files, choice, progress=()=>{}){
    check(files);
    if(files.length===1 && /\.zip$/i.test(files[0].name)){
      progress('Checking archive');
      files=await unpackZip(files[0]);
      check(files);
    }
    if(files.some(suffix)){
      if(files.length!==1) fail('Choose one NIfTI at a time. Add the label map after loading.');
      const v=await nii(files[0]);
      return {...v,source:'NIfTI'};
    }
    const groups = new Map();
    let skipped=0, problem, frames=0;
    for(let i=0;i<files.length;i++){
      const f=files[i];
      if(!(i%16))progress('Reading slices '+(i+1)+' / '+files.length);
      if(/^(?:\.|DICOMDIR$)|\.(?:json|txt|xml|bvec|bval|gif|png|jpeg|jpg|pdf|rtf|csv|html?|ini|exe|dll|md)$/i.test(f.name)){
        skipped++; continue;
      }
      let d;
      try { d=Dcm.parse(await f.arrayBuffer()); }
      catch(err){ problem ??= err; skipped++; continue; }
      const key=d.series ? JSON.stringify([d.series,d.meta[0].key]) : '#'+i;
      if(!groups.has(key)) groups.set(key,{items:[],frames:0,desc:d.desc,rows:d.rows,cols:d.cols});
      const g=groups.get(key);
      frames+=d.frames;
      if(frames>32768 || g.frames+d.frames>8192)
        fail('Too many frames. Select a single series.');
      g.items.push(d);
      g.frames+=d.frames;
    }
    if(!groups.size) {
      if(isInputError(problem)) throw problem;
      fail('No readable MRI files found. Check the format and file permissions.');
    }
    const sorted=[...groups.values()].sort((a,b)=>b.frames-a.frames);
    if((sorted.length>1 || problem) && choice==null){
      return {choices:sorted.map(({frames,desc,rows,cols})=>({frames,desc,rows,cols})),skipped,
        problem:isInputError(problem)?problem.message:''};
    }
    const group=sorted[choice??0];
    if(!group)fail('Please reselect the series.');
    const v=Dcm.stack(group.items);
    if(skipped)v.warnings.push('Skipped '+skipped+(skipped===1?' file.':' files.')+' Check series completeness.');
    return {...v,source:group.desc==='MRI'?'DICOM':'DICOM · '+group.desc};
  }
  async function readMap(file,v){
    const m=await nii(file);
    Nifti.checkGrid(v,m);
    return Uint16Array.from(m.data);
  }
  Object.assign(globalThis,{readStudy,readMap});
})();
