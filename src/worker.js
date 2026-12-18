/* One job per worker. No persisted study, filenames or unfiltered exceptions. */
self.onmessage=async ({data:job})=>{
  const progress=message=>self.postMessage({message});
  try{
    let v=job.volume;
    if(job.demo){v=makeDemo();v.demo=true;v.source='DEMO';}
    else if(job.simulate){
      v=makeDemo();v.labels=null;v.simulated=true;v.source='Synthetic MRI';
    }
    else if(job.files){
      v=await readStudy(job.files,job.choice,progress);
      if(v.choices){self.postMessage(v);return;}
    }
    const options={kind:'head',...job.options};
    const notes=[];
    if(job.map||job.remove||(v.ai&&v.ai!==options.kind)){
      v.labels=null;delete v.ai;delete v.aiWarnings;
    }
    if(job.map)v.labels=await readMap(job.map,v);
    if(!v.labels&&!v.demo&&['lite','synth'].includes(options.kind)){
      let reason=vfPrerequisites(v);
      if(!reason&&options.kind==='lite'&&/T2|PD/.test(v.source))
        reason='Portable AI expects a T1 or dark-fluid FLAIR scan. Use the desktop edition for this contrast.';
      if(!reason&&options.kind==='synth'){
        v.labels=await vfSynth(v,job.connection,progress);
        v.ai='synth';
      }else if(!reason){
        progress('Finding the brain mask');
        const a=estimateRegions(v,progress);
        reason=a.reason;
        if(a.labels){
          v.labels=a.labels;v.ai='lite';v.aiWarnings=a.warnings||[];
        }
      }
      if(reason){
        notes.push('AI skipped. '+reason+' Showing unlabelled estimates or slices only.');
        options.kind='head';
      }
    }
    progress('Preparing the 3D grid');
    let result;
    try{result=reconstruct(v,options,progress);}
    catch(err){
      if(!v.ai||options.detail===0||!(err instanceof VFInputError)||!/complex|triangles/.test(err.message))throw err;
      progress('Reducing surface complexity');
      result=reconstruct(v,{...options,detail:0},progress);
      notes.push('Mesh detail was reduced. The underlying label grid is unchanged.');
    }
    result.warnings.unshift(...notes,...(v.aiWarnings||[]));
    const buffers=[v.data.buffer];
    if(v.labels)buffers.push(v.labels.buffer);
    if(result.mask)buffers.push(result.mask.buffer);
    for(const {mesh} of result.parts)for(const a of Object.values(mesh))buffers.push(a.buffer);
    self.postMessage({result},buffers);
  }catch(e){
    self.postMessage({error:e instanceof globalThis.VFInputError?e.message:'Could not process the study. Check format, geometry and available memory.'});
  }
};
