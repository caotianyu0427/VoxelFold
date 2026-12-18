/* Anatomical *candidates* for visual exploration. No learned atlas, no diagnosis.
   Coordinates follow the input grid. Setting a threshold to 0 selects auto. */
(function (root) {
  'use strict';
  const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
  const quantile = (h,p) => {
    let n=0;
    for(let i=0;i<h.length;i++) n+=h[i];
    if(!n) return 0;
    let k=Math.ceil(n*p);
    for(let i=0;i<h.length;i++) if((k-=h[i])<=0) return i;
    return h.length-1;
  };
  function otsu(h) {
    let n=0,sum=0,cnt=0,s=0,best=0,a=0,b=0;
    for(let i=0;i<256;i++){n+=h[i];sum+=i*h[i];}
    for(let i=0;i<255;i++) {
      cnt+=h[i]; s+=i*h[i]; if(!cnt || cnt===n) continue;
      const e=(s*n-sum*cnt)**2/(cnt*(n-cnt));
      if(e>best) {best=e; a=b=i;}
      else if(e===best) b=i;
    }
    return (a+b)/2;
  }

  root.segmentMRI=function segmentMRI(v,options={}) {
    const {nx,ny,nz,sx,sy,sz,data}=v, dims=[nx,ny,nz], sp=[sx,sy,sz],
          strides=[1,nx,nx*ny], plane=nx*ny, N=nx*ny*nz;
    if(!dims.every(a=>Number.isSafeInteger(a)&&a>0) || N>32000000 ||
       !sp.every(a=>Number.isFinite(a)&&a>0&&a<1000) || !data || data.length!==N)
      throw new (globalThis.VFInputError || Error)('Invalid volume dimensions or spacing.');
    const settings={headThreshold:0,brainThreshold:0,erosionMM:clamp(Number(options.erosionMM)||3.5,0.5,12)};
    const head=new Uint8Array(N),brain=new Uint8Array(N),warnings=[];
    const result={head,brain,warnings,settings};
    if(Math.min(...dims)<3) {warnings.push('Too few slices to estimate surfaces.');return result;}

    const all=new Uint32Array(256),corner=new Uint32Array(256);
    let upper=0,lower=255;
    for(let z=0,i=0;z<nz;z++)for(let y=0;y<ny;y++){
      const edge=(z<nz*.15||z>=nz*.85)&&(y<ny*.15||y>=ny*.85);
      for(let x=0;x<nx;x++,i++) {
        const t=data[i]; all[t]++; if(t>upper) upper=t; if(t<lower) lower=t;
        if(edge&&(x<nx*.15||x>=nx*.85)) corner[t]++;
      }
    }
    if(upper===lower) {warnings.push('No intensity variation.');return result;}
    const hi=quantile(all,.995)||upper, noise=quantile(corner,.90);
    const a=clamp(Math.max(hi*.10,otsu(all)*.60,noise*1.35+1),1,Math.max(1,hi*.32));
    const th=settings.headThreshold=clamp(Math.round(+options.headThreshold||a),1,255);
    let fg=0;
    for(let i=0;i<N;i++) fg+=(head[i]=+(data[i]>=th));
    if(fg<8||fg>N*.95) {head.fill(0);warnings.push('The threshold could not separate background from tissue. Try a different value.');return result;}

    // A separable lower envelope of parabolas yields exact squared distances
    // between voxel centres in physical mm. Z spacing can differ from X and Y.
    const queue=new Int32Array(N),d=new Float32Array(N),m=Math.max(...dims),
          sites=new Int32Array(m),cuts=new Float64Array(m+1),cost=new Float64Array(m);
    const INF=1e18;
    function line(start,step,n,w) {
      let k=-1;
      for(let j=0,p=start;j<n;j++,p+=step) {
        const cj=d[p]; if(cj>=INF/2) continue;
        let cut=-Infinity;
        while(k>=0) {
          const b=sites[k];
          cut=(j+b+(cj-cost[k])/(w*(j-b)))/2;
          if(cut>cuts[k]) break;
          k--;
        }
        k++; sites[k]=j;cost[k]=cj;cuts[k]=k?cut:-Infinity;
      }
      if(k<0) return;
      cuts[k+1]=Infinity;
      k=0;
      for(let j=0,p=start;j<n;j++,p+=step) {
        while(cuts[k+1]<j) k++;
        const t=j-sites[k];
        d[p]=cost[k]+w*t*t;
      }
    }
    function edt(mask,target) {
      for(let i=0;i<N;i++) d[i]=mask[i]===target?0:INF;
      for(let i=0;i<N;i+=nx)line(i,1,nx,sx*sx);
      for(let z=0;z<N;z+=plane)for(let x=0;x<nx;x++)line(z+x,nx,ny,sy*sy);
      for(let i=0;i<plane;i++)line(i,plane,nz,sz*sz);
    }

    // Fill only voids cut off from the plane's exterior. Use three directions
    // so a gap on a sagittal or axial plane need not open the entire shell.
    function fillVoids(axis) {
      const j=(axis+1)%3,k=(axis+2)%3,W=dims[j],H=dims[k],u=strides[j],w=strides[k];
      for(let s=0;s<dims[axis];s++) {
        const base=s*strides[axis];
        let count=0;
        function exterior(x,y) {
          const i=base+x*u+y*w;
          if(!head[i]) {head[i]=2;queue[count++]=x+y*W;}
        }
        for(let x=0;x<W;x++){exterior(x,0);exterior(x,H-1);}
        for(let y=1;y<H-1;y++){exterior(0,y);exterior(W-1,y);}
        for(let c=0;c<count;c++) {
          const q=queue[c],x=q%W,y=(q/W)|0;
          if(x) exterior(x-1,y);
          if(x+1<W) exterior(x+1,y);
          if(y) exterior(x,y-1);
          if(y+1<H) exterior(x,y+1);
        }
        for(let y=0;y<H;y++)for(let x=0,i=base+y*w;x<W;x++,i+=u) head[i]=+(head[i]!==2);
      }
    }
    // Keep a 6-connected solid component. The selected one is the largest by
    // voxel count, without assigning a particular structure to a fixed location.
    function largest(mask) {
      let peak=0,id=-1;
      function walk(index,from,to) {
        let count=1;
        queue[0]=index; mask[index]=to;
        for(let c=0;c<count;c++) {
          const i=queue[c],x=i%nx,p=i%plane;
          if(x&&mask[i-1]===from){mask[i-1]=to;queue[count++]=i-1;}
          if(x+1<nx&&mask[i+1]===from){mask[i+1]=to;queue[count++]=i+1;}
          if(p>=nx&&mask[i-nx]===from){mask[i-nx]=to;queue[count++]=i-nx;}
          if(p<plane-nx&&mask[i+nx]===from){mask[i+nx]=to;queue[count++]=i+nx;}
          if(i>=plane&&mask[i-plane]===from){mask[i-plane]=to;queue[count++]=i-plane;}
          if(i<N-plane&&mask[i+plane]===from){mask[i+plane]=to;queue[count++]=i+plane;}
        }
        return count;
      }
      for(let i=0;i<N;i++) if(mask[i]===1){
        const size=walk(i,1,2);
        if(size>peak){peak=size;id=i;}
      }
      if(id>=0) walk(id,2,1);
      for(let i=0;i<N;i++) if(mask[i]===2) mask[i]=0;
      return peak;
    }

    const close=Math.max(3.5,1.55*Math.min(...sp));
    edt(head,1);
    for(let i=0;i<N;i++) head[i]=+(d[i]<=close*close+1e-5);
    fillVoids(2);fillVoids(1);fillVoids(0);
    largest(head);
    edt(head,0);
    const inner=new Uint32Array(256);
    let volume=0,clipped=0;
    for(let i=0;i<N;i++) {
      if((head[i]=+(d[i]>close*close+1e-5))) {
        volume++;
        if(i<plane||i>=N-plane||i%nx===0||i%nx===nx-1||i%plane<nx||i%plane>=plane-nx) clipped++;
        if(d[i]>(close+12)**2&&data[i]>=th) inner[data[i]]++;
      }
    }
    if(!volume||volume>N*.93) {
      head.fill(0); warnings.push('No reliable envelope. Try adjusting the outer threshold.');return result;
    }
    if(clipped>Math.pow(volume,2/3)*.10) warnings.push('Surface intersects the scan boundary. Edges may be capped.');
    if(Math.max(...sp)>4) warnings.push('Wide spacing limits surface detail.');
    const mid=quantile(inner,.50)||hi*.65;
    const auto=Math.max(th,mid*.52);
    const tb=settings.brainThreshold=clamp(Math.round(+options.brainThreshold||auto),1,255);
    const inset=close+4;
    for(let i=0;i<N;i++) brain[i]=+(d[i]>inset*inset&&data[i]>=tb);
    const r=settings.erosionMM;
    edt(brain,0);
    for(let i=0;i<N;i++) brain[i]=+(d[i]>r*r+1e-5);
    const core=largest(brain);
    if(core<Math.max(6,volume*.006)) {
      brain.fill(0); warnings.push('No stable inner candidate. Try another threshold or erosion radius.');return result;
    }
    edt(brain,1);
    const limit=(r+Math.min(.8,.5*Math.min(...sp)))**2;
    let kept=0;
    for(let i=0;i<N;i++) kept+=(brain[i]=+(d[i]<=limit+1e-5&&head[i]&&data[i]>=tb));
    if(kept<volume*.05||kept>volume*.92) {
      brain.fill(0); warnings.push('Unstable inner volume fraction. Candidate hidden.');
    } else if(kept<volume*.18||kept>volume*.70) warnings.push('The inner estimate may omit tissue or include adjacent structures. Compare with the slices.');
    return result;
  };
})(globalThis);
