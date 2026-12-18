/* Display planes follow the native grid, permuted and flipped for a consistent
   radiological view. Use the same basis for 2D pixels, 3D texture, cut and pointer. */
function dot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
function mul(v,x){return v.map(k=>k*x);}
function clamp(x,a,b){return Math.max(a,Math.min(b,x));}
function basis(v){
  const dims=[v.nx,v.ny,v.nz],sp=[v.sx,v.sy,v.sz],lengths=dims.map((n,i)=>n*sp[i]);
  const dirs=v.geometry?v.dirs:[[1,0,0],[0,1,0],[0,0,1]];
  const score=p=>p.reduce((s,k,j)=>s+Math.abs(dirs[k][j]),0);
  const perm=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]].sort((a,b)=>score(b)-score(a))[0];
  const signs=perm.map((a,j)=>dirs[a][j]<0?-1:1);
  return {dims,sp,lengths,perm,signs,dirs};
}
function planeSpec(b,axis){
  const {perm,signs,dims,dirs,lengths}=b;
  const [x,y]=[[1,2],[0,2],[0,1]][axis];
  const i=perm[x],j=perm[y],k=perm[axis],fx=signs[x],fy=signs[y]*(y===2?-1:1);
  return {i,j,k,fx,fy,w:dims[i],h:dims[j],width:lengths[i],height:lengths[j],
    u:mul(dirs[i],lengths[i]*fx),v:mul(dirs[j],lengths[j]*fy)};
}
function pixelAt(r,p,x,y){
  r[p.i]=p.fx>0?x:p.w-1-x;r[p.j]=p.fy>0?y:p.h-1-y;
}
function maskIndex(g,dims,cur){
  const x=Math.floor((cur[0]+.5)*g.nx/dims[0]);
  const y=Math.floor((cur[1]+.5)*g.ny/dims[1]);
  const z=Math.floor((cur[2]+.5)*g.nz/dims[2]);
  return x+g.nx*(y+g.ny*z);
}
function labelAt(st,b,cur){
  const v=st.volume;
  return v.labels?v.labels[cur[0]+v.nx*(cur[1]+v.ny*cur[2])]:(st.mask?.[maskIndex(st.g,b.dims,cur)]||0);
}
function paintPlane(st,b,p,cur,win,level,overlay){
  const {volume:v,parts}=st;
  const table=[];
  if(overlay)for(const l of parts)if(l.visible && l.opacity>0)table[l.id]=l.color.map(x=>x*255);
  const {w,h,k}=p, img=new ImageData(w,h), s=img.data, r=cur.slice();
  for(let y=0,j=0;y<h;y++)for(let x=0;x<w;x++,j+=4){
    pixelAt(r,p,x,y);
    const signal=v.data[r[0]+v.nx*(r[1]+v.ny*r[2])];
    let t=clamp((signal-level)/win+.5,0,1)*255;
    if(v.displayInverted)t=255-t;
    const id=labelAt(st,b,r),c=table[id];
    if(c){s[j]=.59*t+.41*c[0];s[j+1]=.59*t+.41*c[1];s[j+2]=.59*t+.41*c[2];}
    else s[j]=s[j+1]=s[j+2]=t;
    s[j+3]=(id || t>13)?255:0;
  }
  const off=(cur[k]-(b.dims[k]-1)/2)*b.sp[k];
  return {img,u:p.u,v:p.v,o:mul(b.dirs[k],off)};
}
function camera(yaw,pitch,center,scale){
  const s=Math.sin(yaw),c=Math.cos(yaw),d=Math.cos(pitch),u=Math.sin(pitch);
  return {right:[c,s,0],up:[-s*u,c*u,d],eye:[s*d,-c*d,u],center,scale,cut:[0,0,0,1]};
}
// The horizontal direction of an almost axial slice normal can flip by 180°
// under a tiny tilt. Anchor the view to the displayed pixel axes instead.
function clipPose(p){
  const {u,v}=p;
  const heading=Math.atan2(u[1],u[0]);
  // Project the upward pixel direction (-v) onto the camera's pitch arc.
  const vertical=Math.atan2(Math.sin(heading)*v[0]-Math.cos(heading)*v[1],-v[2]);
  const yaw=heading+.14;
  const pitch=clamp(vertical+(Math.abs(vertical)<.2?.09:0),-1.42,1.42);
  const {right,up}=camera(yaw,pitch);
  const a=dot(right,u),b=dot(right,v),c=-dot(up,u),d=-dot(up,v);
  // Remove the viewing offset when it would strongly foreshorten the slice.
  // Positive diagonal entries and determinant preserve both axes and handedness.
  if(a>.45*p.width && d>.45*p.height && a*d-b*c>.45*p.width*p.height)
    return {yaw,pitch};
  return {yaw:heading,pitch:clamp(vertical,-Math.PI/2,Math.PI/2)};
}
function bounds(parts){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const l of parts){
    const p=l.mesh.positions;
    for(let i=0;i<p.length;i+=3)for(let j=0;j<3;j++){lo[j]=Math.min(lo[j],p[i+j]);hi[j]=Math.max(hi[j],p[i+j]);}
  }
  return {center:hi.map((v,j)=>(v+lo[j])/2),size:Math.max(...hi.map((v,j)=>v-lo[j]))||1};
}
