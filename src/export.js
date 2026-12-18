/* LPS orientation, grid centered at the origin. STL convention: millimetres. */
(() => {
  'use strict';
  globalThis.writeSTL = layers => {
    const count = layers.reduce((n,l)=>n+l.mesh.indices.length/3,0);
    if(!count||count>3200000)throw new (globalThis.VFInputError || Error)('Select fewer surfaces for export.');
    const bytes=new Uint8Array(84+50*count), dv=new DataView(bytes.buffer);
    bytes.set(new TextEncoder().encode('VoxelFold | mm | model coordinates | visualization only'));
    dv.setUint32(80,count,true);
    let offset=84;
    const put=x=>{if(!Number.isFinite(x))throw new (globalThis.VFInputError || Error)('Invalid vertex.');dv.setFloat32(offset,x,true);offset+=4;};
    for(const {mesh:{indices:t,positions:p}} of layers){
      for(let i=0;i<t.length;i+=3){
        const a=3*t[i], b=3*t[i+1], c=3*t[i+2];
        const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
        const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
        const l=y*w-z*v, m=z*u-x*w, n=x*v-y*u, norm=Math.sqrt(l*l+m*m+n*n)||1;
        put(l/norm);put(m/norm);put(n/norm);
        for(let k=i;k<i+3;k++){let j=t[k]*3;put(p[j]);put(p[j+1]);put(p[j+2]);}
        offset+=2;
      }
    }
    return bytes;
  };
})();
// Reconstruct a minimal NIfTI header. Never copy a source header or extension.
function writeLabels(v){
  if(!v.ai||!v.geometry||!v.spacingKnown||!(v.labels instanceof Uint8Array))throw Error('No AI label grid');
  const result=new Uint8Array(352+v.labels.length),d=new DataView(result.buffer);
  const i16=(k,n)=>d.setInt16(k,n,true),f=(k,n)=>d.setFloat32(k,n,true);
  d.setInt32(0,348,true);
  [3,v.nx,v.ny,v.nz,1,1,1,1].forEach((x,i)=>i16(40+2*i,x));
  i16(68,1002);i16(70,2);i16(72,8);
  const sp=[v.sx,v.sy,v.sz];
  [1,...sp,1,1,1,1].forEach((x,i)=>f(76+4*i,x));
  f(108,352);f(112,1);result[123]=2;i16(254,1);
  for(let i=0;i<3;i++){
    const s=i===2?1:-1;
    for(let j=0;j<3;j++)f(280+16*i+4*j,s*v.dirs[j][i]*sp[j]);
    f(292+16*i,s*v.origin[i]);
  }
  result.set([110,43,49,0],344);
  result.set(v.labels,352);
  return result;
}
function writeLegend(v,parts){
  const rows=['id\tname\tcolor\tmethod\tsurface'];
  for(const id of [...new Set(v.labels)].sort((a,b)=>a-b)){
    if(!id)continue;
    const layer=parts.find(p=>p.id===id),[title,color]=anatomy[v.ai][id];
    rows.push([id,title,layer?.hex||color,v.ai==='synth'?'SynthSeg 2.0':'Portable AI (atlas estimate)',layer?'yes':'no'].join('\t'));
  }
  return new TextEncoder().encode(rows.join('\n')+'\n');
}
