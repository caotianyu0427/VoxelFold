// Educational atlas estimator. Image-dependent masks and signal features plus
// a small learned spatial prior. This is not an individual cortical parcellation.
(() => {
  'use strict';
  const fail=m=>{throw new VFInputError(m);};
  function network(){
    const net=VFWeights.map(l=>({w:new Float32Array(l.w),b:new Float32Array(l.b),out:new Float32Array(l.b.length)}));
    const input=new Float32Array(5);
    return (x,y,z,s,t)=>{
      input[0]=Math.abs(x);input[1]=y;input[2]=z;input[3]=s-1;input[4]=t-1;
      let a=input;
      for(let k=0;k<net.length;k++){
        const {w,b,out}=net[k];
        for(let j=0,o=0;j<b.length;j++){
          let n=b[j];
          for(let i=0;i<a.length;i++)n+=w[o++]*a[i];
          out[j]=k<2?Math.max(0,n):n;
        }
        a=out;
      }
      let best=0;
      for(let k=1;k<8;k++)if(a[k]>a[best])best=k;
      const side=x<0?1:0; // positive LPS x is the patient's left
      return best===6?13:best===7?14+side:1+2*best+side;
    };
  }
  function prerequisites(v){
    if(!v.geometry||!v.spacingKnown)return 'AI needs orientation, position and physical spacing. Open a complete 3D brain MRI.';
    if(Math.min(v.nx,v.ny,v.nz)<16||Math.min(v.nx*v.sx,v.ny*v.sy,v.nz*v.sz)<85||Math.max(v.sx,v.sy,v.sz)>7)
      return 'This scan may be partial or too sparse. Use a full adult brain volume.';
    if(/DWI|ADC|SWI/.test(v.source))return 'Select a structural brain MRI for automatic regions.';
    if(v.displayInverted)return 'AI does not support inverted grayscale.';
    return '';
  }
  function lite(v,g,data,progress){
    const {nx,ny,nz,sx,sy,sz}=g, plane=nx*ny;
    let mask=segmentMRI({...g,data});
    // A bright rim may bridge to the face in low-contrast T1 scans. Retry once
    // only for an unusually large candidate, then apply the same shape checks.
    if(mask.brain.reduce((n,x)=>n+x,0)*sx*sy*sz>1900000){
      progress('Checking for tissue outside the brain');
      const r=segmentMRI({...g,data},{brainThreshold:Math.min(255,mask.settings.brainThreshold*1.65)});
      if(r.brain.some(Boolean))mask=r;
    }
    const {brain,head,warnings}=mask;
    const dir=v.dirs.map((r,i)=>r.map(q=>q*[sx,sy,sz][i]));
    const [dx,dy,dz]=dir,mean=[0,0,0],sd=[0,0,0],hist=new Uint32Array(256);
    let n=0;
    for(let z=0,i=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,i++)if(brain[i]){
      n++;hist[data[i]]++;
      for(let j=0;j<3;j++){
        const q=dx[j]*x+dy[j]*y+dz[j]*z;
        mean[j]+=q;sd[j]+=q*q;
      }
    }
    for(let j=0;j<3;j++){mean[j]/=n;sd[j]=Math.sqrt(sd[j]/n-mean[j]**2);}
    const vol=n*sx*sy*sz;
    if(!(vol>=650000&&vol<=2050000&&sd[0]>22&&sd[0]<42&&sd[1]>29&&sd[1]<51&&sd[2]>21&&sd[2]<38)){
      return {reason:'The brain mask failed the coverage check. Try SynthSeg or import a registered label map.'};
    }
    let mid=0,total=0;
    while(mid<255&&(total+=hist[mid])<n/2)mid++;
    if(!mid)return {reason:'Insufficient intensity contrast for the portable model.'};
    const predict=network(), lab=new Uint8Array(data.length);
    const steps=[Math.max(1,Math.round(2/sx)),Math.max(1,Math.round(2/sy)),Math.max(1,Math.round(2/sz))];
    const [rx,ry,rz]=steps, oy=ry*nx,oz=rz*plane;
    for(let z=0,i=0;z<nz;z++){
      if(z%12===0)progress('Estimating major regions locally · '+Math.floor(100*z/nz)+'%');
      for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,i++){
        if(!head[i])continue;
        const a=(dx[0]*x+dy[0]*y+dz[0]*z-mean[0])/sd[0];
        const b=(dx[1]*x+dy[1]*y+dz[1]*z-mean[1])/sd[1];
        const c=(dx[2]*x+dy[2]*y+dz[2]*z-mean[2])/sd[2];
        if(!brain[i]&&(Math.abs(a)>.95||Math.abs(b) >1.3||Math.abs(c)>1.1))continue;
        const signal=Math.min(1.6,data[i]/mid);
        let local=signal;
        if(x>=rx&&x+rx<nx&&y>=ry&&y+ry<ny&&z>=rz&&z+rz<nz){
          local=Math.min(1.6,(data[i-rx]+data[i+rx]+data[i-oy]+data[i+oy]+data[i-oz]+data[i+oz]+2*data[i])/(8*mid));
        }
        const q=predict(a,b,c,signal,local);
        if(q>=14){if(signal<.64&&local<.77)lab[i]=q;}
        else if(brain[i])lab[i]=q;
      }
    }
    // Remove isolated islands, including small dark foci in the fluid estimates.
    const queue=new Int32Array(lab.length);
    const seen=new Uint8Array(lab.length),counts=new Uint32Array(16);
    for(let start=0;start<lab.length;start++){
      const id=lab[start];
      if(!id||seen[start])continue;
      queue[0]=start;seen[start]=1;
      let len=1;
      function visit(i){if(lab[i]===id&&!seen[i]){seen[i]=1;queue[len++]=i;}}
      for(let k=0;k<len;k++){
        const i=queue[k],x=i%nx,j=i%plane;
        if(x)visit(i-1);if(x+1<nx)visit(i+1);
        if(j>=nx)visit(i-nx);if(j+nx<plane)visit(i+nx);
        if(i>=plane)visit(i-plane);if(i+plane<lab.length)visit(i+plane);
      }
      if(len*sx*sy*sz<(id>=14?180:55)){for(let k=0;k<len;k++)lab[queue[k]]=0;}
      else counts[id]+=len;
    }
    if(counts.slice(1,9).some(q=>q<.008*n))return {reason:'Incomplete lobe coverage. Review scan orientation or choose another volume.'};
    const expanded=new Uint8Array(v.data.length);
    const ix=Int32Array.from({length:v.nx},(_,k)=>Math.floor((k+.5)*nx/v.nx));
    for(let z=0,i=0;z<v.nz;z++)for(let y=0;y<v.ny;y++){
      const base=nx*(Math.floor((y+.5)*ny/v.ny)+ny*Math.floor((z+.5)*nz/v.nz));
      for(let x=0;x<v.nx;x++,i++)expanded[i]=lab[base+ix[x]];
    }
    return {labels:expanded,warnings};
  }
  async function synth(v,connection,progress){
    const {token,endpoint}=connection||{};
    if(!token||!/^http:\/\/127\.0\.0\.1:\d+\/segment$/.test(endpoint))fail('Launch the desktop edition for SynthSeg.');
    const dims=[v.nx,v.ny,v.nz],sp=[v.sx,v.sy,v.sz];
    const matrix=sp.map((_,i)=>sp.map((s,j)=>v.dirs[j][i]*s));
    progress('Running SynthSeg on this computer · This can take several minutes');
    let res;
    try{
      res=await fetch(endpoint,{method:'POST',mode:'same-origin',referrerPolicy:'same-origin',credentials:'omit',redirect:'error',cache:'no-store',
        headers:{'Content-Type':'application/octet-stream','X-VoxelFold':token,'X-Grid':JSON.stringify({dims,matrix})},body:v.data});
    }catch{fail('Local inference is unavailable. Restart the desktop launcher or select Portable AI.');}
    if(res.status===409)fail('SynthSeg is finishing another scan. Wait for it to finish, then retry.');
    if(!res.ok)fail('SynthSeg stopped. Check local memory, weights and scan coverage, or select Portable AI.');
    const labels=new Uint8Array(await res.arrayBuffer()),seen=new Set(labels);
    if(labels.length!==v.data.length||[...seen].some(k=>k&&!anatomy.synth[k])||!seen.has(3)||!seen.has(42))
      fail('SynthSeg returned an incomplete or invalid label grid. No regions were applied.');
    return labels;
  }
  Object.assign(globalThis,{vfPrerequisites:prerequisites,vfLite:lite,vfSynth:synth});
})();
