(() => {
  'use strict';
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  function displayRange(data){
    let min=Infinity,max=-Infinity;
    for(let i=0;i<data.length;i++){
      const x=data[i];
      if(!Number.isFinite(x))throw new (globalThis.VFInputError || Error)('Non-finite intensity.');
      if(x<min)min=x;
      if(x>max)max=x;
    }
    if(min===max)return [min,max];
    const h=new Uint32Array(4096), scale=4095/(max-min);
    for(let i=0;i<data.length;i++)h[Math.round((data[i]-min)*scale)]++;
    let a=0,b=4095,low=data.length*.001,high=data.length*.0005;
    while(a<b && low>h[a])low-=h[a++];
    while(b>a && high>h[b])high-=h[b--];
    return a===b?[min,max]:[min+a/scale,min+b/scale];
  }
  function grid(v,detail){
    const dims=[v.nx,v.ny,v.nz], sp=[v.sx,v.sy,v.sz];
    if(!dims.every(x=>Number.isInteger(x)&&x>0&&x<=4096)||
       !sp.every(x=>Number.isFinite(x)&&x>0&&x<=500)||
       Math.max(...sp.map((x,i)=>x*dims[i]))>5000)
      throw new (globalThis.VFInputError || Error)('Unsupported dimensions or physical spacing.');
    const cap=[136,200,264][detail]||200;
    const target=Math.max(...sp.map((x,i)=>x*dims[i]))/cap;
    const n=dims.map((x,i)=>Math.min(x,cap,Math.max(3,Math.round(x*sp[i]/target))));
    const [nx,ny,nz]=n, [sx,sy,sz]=sp.map((x,i)=>x*dims[i]/n[i]);
    return {nx,ny,nz,sx,sy,sz};
  }
  function sample(v,g){
    const {nx,ny,nz}=g, dims=[v.nx,v.ny,v.nz], n=[nx,ny,nz];
    const [mx,my,mz]=dims.map((size,i)=>Array.from({length:n[i]},(_,k)=>{
      const r=(k+.5)*size/n[i]-.5;
      return [Math.floor(r),Math.min(size-1,Math.ceil(r)),r-Math.floor(r),Math.round(r)];
    }));
    const result=new Uint8Array(nx*ny*nz), labels=v.labels?new Uint16Array(result.length):null;
    const raw=v.data, row=v.nx, slice=row*v.ny;
    const [lo,hi]=v.range, scale=255/(hi-lo);
    for(let z=0,j=0;z<nz;z++){
      const [za,zb,tz,zn]=mz[z];
      for(let y=0;y<ny;y++){
        const [ya,yb,ty,yn]=my[y],base=zn*slice+yn*row;
        const a=za*slice+ya*row,b=za*slice+yb*row,c=zb*slice+ya*row,d=zb*slice+yb*row;
        for(let x=0;x<nx;x++,j++){
          const rel=mx[x], i=rel[0], k=rel[1], f=rel[2],h=1-f;
          const u=(raw[a+i]*h+raw[a+k]*f)*(1-ty)+(raw[b+i]*h+raw[b+k]*f)*ty;
          const w=(raw[c+i]*h+raw[c+k]*f)*(1-ty)+(raw[d+i]*h+raw[d+k]*f)*ty;
          result[j]=clamp(Math.round(((u*(1-tz)+w*tz)-lo)*scale),0,255);
          if(labels)labels[j]=v.labels[base+rel[3]];
        }
      }
    }
    return {data:result,labels};
  }
  function surface(mask,g,dirs){
    const mesh=makeMesh(mask,g);
    const {positions:p,normals:n,indices:t}=mesh;
    const [a,b,c]=dirs, det=a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0]);
    if(!Number.isFinite(det)||Math.abs(Math.abs(det)-1)>.01)
      throw new (globalThis.VFInputError || Error)('Invalid spatial axes.');
    if(det<0)for(let j=0;j<t.length;j+=3){
      const tmp=t[j+1];t[j+1]=t[j+2];t[j+2]=tmp;
    }
    const ao=mesh.ao=new Uint8Array(p.length/3);
    // Local solid fraction sampled just beyond the surface darkens creases.
    const {nx,ny,nz,sx,sy,sz}=g;
    const step=Math.max(2.1,1.3*Math.min(sx,sy,sz));
    for(let j=0;j<p.length;j+=3){
      let occ=0;
      const x=(p[j]+n[j]*step*.7)/sx+(nx-1)/2;
      const y=(p[j+1]+n[j+1]*step*.7)/sy+(ny-1)/2;
      const z=(p[j+2]+n[j+2]*step*.7)/sz+(nz-1)/2;
      for(let k=-1;k<=1;k++){
        const iz=Math.round(z+k*step/sz);if(iz<0||iz>=nz)continue;
        for(let h=-1;h<=1;h++){
          const iy=Math.round(y+h*step/sy);if(iy<0||iy>=ny)continue;
          const base=nx*(iy+ny*iz);
          for(let m=-1;m<=1;m++){
            const ix=Math.round(x+m*step/sx);if(ix>=0&&ix<nx)occ+=mask[base+ix];
          }
        }
      }
      ao[j/3]=clamp(255-10*(occ-6),109,255);
      for(const vec of [p,n]){
        const u=vec[j],v=vec[j+1],w=vec[j+2];
        for(let h=0;h<3;h++)vec[j+h]=a[h]*u+b[h]*v+c[h]*w;
      }
      const r=Math.hypot(n[j],n[j+1],n[j+2])||1;
      n[j]/=r;n[j+1]/=r;n[j+2]/=r;
    }
    return mesh;
  }
  function estimateRegions(v,progress){
    v.range=displayRange(v.data);
    if(v.range[0]===v.range[1])return {reason:'Constant image intensity.'};
    const g=grid(v,1);
    return vfLite(v,g,sample(v,g).data,progress);
  }
  function reconstruct(v,opts={},progress=()=>{}){
    if(!v.geometry)v.dirs=[[1,0,0],[0,1,0],[0,0,1]];
    const settings={detail:1,kind:'head',...opts};
    const g=grid(v,settings.detail), warnings=[...v.warnings], parts=[];
    v.range=displayRange(v.data);
    const view={volume:v,g,warnings,parts,settings,mask:null};
    if(v.range[0]===v.range[1]){
      const width=Math.max(1,Math.abs(v.range[0])*.1);
      v.range=[v.range[0]-width,v.range[0]+width];
      warnings.push('Constant intensity.');
      if(!v.labels)return view;
    }
    if(Math.min(v.nx,v.ny,v.nz)<3){
      warnings.push('Fewer than three samples on one axis. Slice view only.');
      return view;
    }
    const {data,labels}=sample(v,g);
    let count=0;
    function add(mask,id,kind,box=g,offset=null){
      if(!mask.some(Boolean))return;
      const mesh=surface(mask,box,v.dirs);
      if(offset){
        const p=mesh.positions;
        for(let k=0;k<3;k++){
          const delta=v.dirs[0][k]*offset[0]+v.dirs[1][k]*offset[1]+v.dirs[2][k]*offset[2];
          for(let j=k;j<p.length;j+=3)p[j]+=delta;
        }
      }
      count+=mesh.indices.length/3;
      if(count>3000000) throw new (globalThis.VFInputError || Error)('Too many triangles. Reduce mesh detail or the number of labels.');
      parts.push({id,kind,mesh});
    }
    if(labels){
      const ids=new Set();
      for(let i=0;i<v.labels.length;i++)if(v.labels[i]){
        ids.add(v.labels[i]);
        if(ids.size>128)throw new (globalThis.VFInputError || Error)('At most 128 non-zero region IDs are supported.');
      }
      const active=new Map();
      for(let z=0,i=0;z<g.nz;z++)for(let y=0;y<g.ny;y++)for(let x=0;x<g.nx;x++,i++){
        const id=labels[i]; if(!id)continue;
        if(!active.has(id))active.set(id,[x,y,z,x,y,z]);
        const b=active.get(id);
        b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.min(b[2],z);
        b[3]=Math.max(b[3],x);b[4]=Math.max(b[4],y);b[5]=Math.max(b[5],z);
      }
      if(active.size!==ids.size)warnings.push('Some small labels were lost during resampling. Increase detail.');
      let visited=0;
      for(const id of [...active.keys()].sort((a,b)=>a-b)){
        progress('Building region '+(parts.length+1)+' / '+active.size);
        const [x0,y0,z0,x1,y1,z1]=active.get(id);
        const nx=x1-x0+1,ny=y1-y0+1,nz=z1-z0+1;
        visited+=nx*ny*nz;
        if(visited>660000000)throw new (globalThis.VFInputError || Error)('Too many regions at this resolution. Use lower detail.');
        const mask=new Uint8Array(nx*ny*nz);
        for(let z=z0,j=0;z<=z1;z++)for(let y=y0;y<=y1;y++)
          for(let i=x0+g.nx*(y+z*g.ny),end=i+x1-x0;i<=end;i++)mask[j++]=+(labels[i]===id);
        const offset=[(x0+x1+1-g.nx)*g.sx/2,(y0+y1+1-g.ny)*g.sy/2,(z0+z1+1-g.nz)*g.sz/2];
        add(mask,id,v.demo?'demo':v.ai||'region',{...g,nx,ny,nz},offset);
      }
    }else if(settings.kind==='signal'){
      const threshold=settings.signal||105, mask=new Uint8Array(data.length);
      for(let j=0;j<mask.length;j++)mask[j]=+(data[j]>=threshold);
      settings.signal=threshold; view.mask=mask;
      add(mask,1,'signal');
    }else{
      progress('Estimating outer and inner surfaces');
      const r=segmentMRI({...g,data},settings);
      warnings.push(...r.warnings);
      Object.assign(settings,r.settings);
      view.mask=r.head;
      add(r.head,1,'outer');add(r.brain,2,'inner');
      for(let j=0;j<r.head.length;j++)if(r.brain[j])r.head[j]=2;
    }
    if(!parts.length) warnings.push('No surface. Try intensity mode or adjust the thresholds.');
    return view;
  }
  Object.assign(globalThis,{reconstruct,displayRange,estimateRegions});
})();
