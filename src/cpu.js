// Orthographic CPU fallback. Output is straight-alpha, ready for ImageData.
(() => {
  'use strict';
  let xyz=new Float32Array(0), clip=new Float32Array(0);
  let depth=new Float32Array(0), face=new Uint32Array(0), uBuf=new Float32Array(0), vBuf=new Float32Array(0);
  const lightLength=Math.hypot(-.42,.58,.7), lx=-.42/lightLength, ly=.58/lightLength, lz=.7/lightLength;
  const halfLength=Math.hypot(lx,ly,1+lz), hx=lx/halfLength, hy=ly/halfLength, hz=(1+lz)/halfLength;

  function cpuRender(layers,view,w,h) {
    const count=w*h;
    if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||count>16777216)
      throw new (globalThis.VFInputError || Error)('Reduce the viewport size.');
    const rgba=new Uint8ClampedArray(4*count);
    if(depth.length<count) {
      depth=new Float32Array(count); face=new Uint32Array(count);
      uBuf=new Float32Array(count); vBuf=new Float32Array(count);
    }
    depth.fill(-Infinity,0,count);
    const {right,up,eye,center,scale,cut=[0,0,0,1]}=view;
    const [rx,ry,rz]=right,[ux,uy,uz]=up,[ex,ey,ez]=eye,[cx,cy,cz]=center,[qx,qy,qz,qd]=cut;
    const cutting=qx!==0||qy!==0||qz!==0;
    if(!cutting && qd<0) return rgba;
    const ox=(w-1)*.5,oy=(h-1)*.5;
    for (let layer=0;layer<layers.length;layer++) {
      const {mesh,color,opacity=1}=layers[layer];
      if(!mesh||opacity<=0||!mesh.indices.length) continue;
      const {positions:p,normals:n,indices:t,ao}=mesh;
      const nv=p.length/3, alphaBase=Math.min(1,opacity), glaze=alphaBase<.35;
      const cr=color[0],cg=color[1],cb=color[2];
      if(xyz.length<p.length) xyz=new Float32Array(p.length);
      if(cutting&&clip.length<nv) clip=new Float32Array(nv);
      face.fill(0,0,count);
      for(let j=0;j<p.length;j+=3) {
        const x=p[j]-cx,y=p[j+1]-cy,z=p[j+2]-cz;
        xyz[j]=ox+scale*(rx*x+ry*y+rz*z);
        xyz[j+1]=oy-scale*(ux*x+uy*y+uz*z);
        xyz[j+2]=ex*x+ey*y+ez*z;
        if(cutting) clip[j/3]=qx*p[j]+qy*p[j+1]+qz*p[j+2]-qd;
      }
      // Rasterise both windings. Keep just the closest triangle per layer and store
      // barycentrics for deferred shading. Before an outer layer, depth already
      // contains the nearest surviving inner surface.
      for(let it=0;it<t.length;it+=3) {
        const ia=t[it],ib=t[it+1],ic=t[it+2];
        let ca=0,db=0,dc=0,mixed=false;
        if(cutting) {
          ca=clip[ia];
          const b=clip[ib],c=clip[ic];
          if(ca>0&&b>0&&c>0)continue;
          mixed=ca>0||b>0||c>0; db=b-ca; dc=c-ca;
        }
        const a=3*ia,b=3*ib,c=3*ic;
        const ax=xyz[a],ay=xyz[a+1],bx=xyz[b],by=xyz[b+1],cx=xyz[c],cy=xyz[c+1];
        const left=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),right=Math.min(w-1,Math.floor(Math.max(ax,bx,cx)));
        if(left>right) continue;
        const top=Math.max(0,Math.ceil(Math.min(ay,by,cy))),bottom=Math.min(h-1,Math.floor(Math.max(ay,by,cy)));
        if(top>bottom) continue;
        const dx1=bx-ax,dx2=cx-ax,dy1=by-ay,dy2=cy-ay;
        const det=dx1*dy2-dx2*dy1;
        if(Math.abs(det)<1e-10)continue;
        const inv=1/det,du=dy2*inv,dv=-dy1*inv;
        const z0=xyz[a+2],dz1=xyz[b+2]-z0,dz2=xyz[c+2]-z0;
        const du0=(left-ax)*dy2,dv0=-(left-ax)*dy1;
        for(let y=top;y<=bottom;y++) {
          let u=(du0-(y-ay)*dx2)*inv,v=(dv0+(y-ay)*dx1)*inv;
          for(let x=left,s=y*w+left;x<=right;x++,s++,u+=du,v+=dv) {
            if(u< -1e-7 || v< -1e-7 || u+v>1.0000001)continue;
            const z=z0+u*dz1+v*dz2;
            if(z<depth[s]||(mixed&&ca+u*db+v*dc>1e-7))continue;
            depth[s]=z; face[s]=it+1; uBuf[s]=u; vBuf[s]=v;
          }
        }
      }
      for(let s=0;s<count;s++) {
        const it=face[s]-1;
        if(it<0)continue;
        const u=uBuf[s],v=vBuf[s],r=1-u-v,ia=t[it],ib=t[it+1],ic=t[it+2],a=3*ia,b=3*ib,c=3*ic;
        const x=r*n[a]+u*n[b]+v*n[c],y=r*n[a+1]+u*n[b+1]+v*n[c+1],z=r*n[a+2]+u*n[b+2]+v*n[c+2];
        const facing=ex*x+ey*y+ez*z, len=Math.sqrt(x*x+y*y+z*z);
        const invLen=(facing<0?-1:1)/(len||1);
        const nx=(rx*x+ry*y+rz*z)*invLen,ny=(ux*x+uy*y+uz*z)*invLen,nz=facing*invLen;
        const occ=ao?(r*ao[ia]+u*ao[ib]+v*ao[ic])/255:1;
        const edge=(1-nz)*(1-nz), D=Math.max(0,nx*lx+ny*ly+nz*lz);
        const v1=Math.max(0,nx*hx+ny*hy+nz*hz),v2=v1*v1,v4=v2*v2,v8=v4*v4;
        const spec=.17*v8*v8*v8*v4,base=.36+.57*D+.09*nz;
        const alpha=glaze?Math.min(1,alphaBase*(.35+2.2*edge)):alphaBase;
        const j=4*s,keep=(rgba[j+3]/255)*(1-alpha),combined=alpha+keep;
        const old=keep/combined, lit=255*alpha/combined;
        rgba[j]  =old*rgba[j]  +lit*Math.min(1,(cr*base+spec+.10*edge)*occ);
        rgba[j+1]=old*rgba[j+1]+lit*Math.min(1,(cg*base+spec+.15*edge)*occ);
        rgba[j+2]=old*rgba[j+2]+lit*Math.min(1,(cb*base+spec+.19*edge)*occ);
        rgba[j+3]=255*combined;
      }
    }
    return rgba;
  }
  globalThis.cpuRender=cpuRender;
})();
