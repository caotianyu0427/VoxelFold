// Binary surface nets on voxel centres. Everything in this file runs offline.
(() => {
  'use strict';
  // Bit 0..7 of a case is the corner at (bitIndex & 1, bitIndex >> 1 & 1, bitIndex >> 2).
  const center = new Float32Array(256 * 3), crossing = new Uint8Array(256);
  for (let m = 1; m < 255; ++m) {
    let n = 0;
    for (let start = 0; start < 8; ++start) {
      for (let d = 1; d <= 4; d *= 2) {
        if (start & d || !(((m >> start) ^ (m >> (start + d))) & 1)) continue;
        for (let k = 0; k < 3; ++k) center[3*m+k] += d === 1<<k ? 0.5 : (start>>k)&1;
        ++n;
        if (start === 0) crossing[m] |= d;
      }
    }
    for (let k = 0; k < 3; ++k) center[3*m+k] /= n;
  }

  function makeMesh(mask, v) {
    const {nx, ny, nz, sx, sy, sz} = v;
    if (![nx,ny,nz].every(n=>Number.isSafeInteger(n)&&n>0) ||
        ![sx,sy,sz].every(s=>Number.isFinite(s)&&s>0) ||
        mask.length !== nx*ny*nz || (nx+2)*(ny+2)*(nz+2)>180000000)
      throw new (globalThis.VFInputError || Error)('Invalid model dimensions or spacing.');
    // A 1-voxel zero halo closes contours touching the array edges.
    const w=nx+2, wh=w*(ny+2), a=new Uint8Array(wh*(nz+2));
    for (let z=0,i=0; z<nz; ++z) for (let y=0; y<ny; ++y) {
      let q=(z+1)*wh+(y+1)*w+1;
      for (let x=0; x<nx; ++x) a[q++] = mask[i++] ? 1 : 0;
    }
    // In forward order each source voxel can be overwritten with its cube's case.
    let nv = 0, nq = 0;
    for (let z=0; z<=nz; ++z) for (let y=0; y<=ny; ++y) {
      let q=z*wh+y*w;
      for (let x=0; x<=nx; ++x,++q) {
        const m=a[q] | a[q+1]<<1 | a[q+w]<<2 | a[q+w+1]<<3 |
                a[q+wh]<<4 | a[q+wh+1]<<5 | a[q+wh+w]<<6 | a[q+wh+w+1]<<7;
        a[q]=m;
        if (m===0 || m===255) continue;
        ++nv;
        const e=crossing[m];
        nq += (e&1)+((e>>1)&1)+(e>>2);
      }
    }
    if (nv>780000 || nq>1050000) throw new (globalThis.VFInputError || Error)('Surface too complex. Increase threshold or reduce 3D resolution.');
    const positions = new Float32Array(nv*3), normals = new Float32Array(nv*3);
    if (!nv) return {positions, normals, indices:new Uint32Array(0)};
    const quad=new Uint32Array(nq*4), row=nx+1, plane=row*(ny+1), last=new Uint32Array(plane*2);
    let iv=0, iq=0;
    for (let z=0; z<=nz; ++z) {
      const zback = z%2 ? plane : -plane;
      for (let y=0; y<=ny; ++y) {
        let q=z*wh+y*w, l=(z%2)*plane+y*row;
        for (let x=0; x<=nx; ++x, ++q, ++l) {
          const m=a[q];
          if (m===0 || m===255) continue;
          const id=iv++;
          last[l]=id;
          positions[3*id]   = (x+center[3*m]  -(nx+1)*0.5)*sx;
          positions[3*id+1] = (y+center[3*m+1]-(ny+1)*0.5)*sy;
          positions[3*id+2] = (z+center[3*m+2]-(nz+1)*0.5)*sz;
          // Each sign-changing edge emits exactly one quad facing away from the solid.
          for (let d=1; d<=4; d*=2) {
            if (!(crossing[m]&d)) continue;
            const u=d===1?row:d===2?zback:1, t=d===1?zback:d===2?1:row;
            quad[iq++]=id;
            quad[iq++]=last[l-((m&1)?u:t)];
            quad[iq++]=last[l-u-t];
            quad[iq++]=last[l-((m&1)?t:u)];
          }
        }
      }
    }
    // Taubin smoothing using quad neighbours to avoid diagonal-dependent bias.
    const deg=new Uint8Array(nv);
    for (let j=0; j<quad.length; ++j) deg[quad[j]]+=2;
    const p=positions, sum=normals;
    for (const factor of [0.45,-0.47,0.45,-0.47,0.45,-0.47]) {
      sum.fill(0);
      for (let j=0; j<quad.length; j+=4) {
        const a=3*quad[j], b=3*quad[j+1], c=3*quad[j+2], d=3*quad[j+3];
        for (let k=0; k<3; ++k) {
          const bd=p[b+k]+p[d+k], ac=p[a+k]+p[c+k];
          sum[a+k]+=bd; sum[b+k]+=ac; sum[c+k]+=bd; sum[d+k]+=ac;
        }
      }
      for (let j=0; j<nv; ++j) for (let k=3*j; k<3*j+3; ++k)
        p[k]+=factor*(sum[k]/deg[j]-p[k]);
    }
    const indices=new Uint32Array(nq*6);
    function dist(i,j) {
      const x=p[3*i]-p[3*j], y=p[3*i+1]-p[3*j+1], z=p[3*i+2]-p[3*j+2];
      return x*x+y*y+z*z;
    }
    for (let i=0,j=0; i<quad.length; i+=4) {
      let a=quad[i],b=quad[i+1],c=quad[i+2],d=quad[i+3];
      if (dist(a,c)>dist(b,d)) {const t=a; a=b; b=c; c=d; d=t;}
      indices[j++]=a; indices[j++]=b; indices[j++]=c;
      indices[j++]=a; indices[j++]=c; indices[j++]=d;
    }
    normals.fill(0);
    for (let j=0; j<indices.length; j+=3) {
      const a=3*indices[j], b=3*indices[j+1], c=3*indices[j+2];
      const ax=p[b]-p[a],ay=p[b+1]-p[a+1],az=p[b+2]-p[a+2];
      const bx=p[c]-p[a],by=p[c+1]-p[a+1],bz=p[c+2]-p[a+2];
      const x=ay*bz-az*by, y=az*bx-ax*bz, z=ax*by-ay*bx;
      for (let k=j; k<j+3; ++k) {
        const h=3*indices[k];
        normals[h]+=x; normals[h+1]+=y; normals[h+2]+=z;
      }
    }
    for (let j=0; j<normals.length; j+=3) {
      const x=normals[j], y=normals[j+1], z=normals[j+2], n=Math.sqrt(x*x+y*y+z*z);
      if (n>1e-15) {normals[j]=x/n; normals[j+1]=y/n; normals[j+2]=z/n;}
      else normals[j+2]=1;
    }
    return {positions,normals,indices};
  }

  function writeGLB(layers) {
    const gltf={
      asset:{version:'2.0',generator:'MRI surface nets'},
      scene:0, scenes:[{nodes:[]}], nodes:[], meshes:[], materials:[],
      buffers:[{byteLength:0}], bufferViews:[], accessors:[]
    };
    const streams=[];
    function accessor(data, type, extra={}) {
      const i=streams.length, index=type==='SCALAR';
      const view={buffer:0,byteOffset:gltf.buffers[0].byteLength,byteLength:data.byteLength,
                  target:index?34963:34962};
      gltf.bufferViews.push(view);
      gltf.buffers[0].byteLength+=data.byteLength;
      const a={bufferView:i,componentType:index?5125:5126,count:index?data.length:data.length/3,type,...extra};
      gltf.accessors.push(a);
      streams.push(new Uint8Array(data.buffer,data.byteOffset,data.byteLength));
      return i;
    }
    function unit(x) {
      if (!Number.isFinite(x)) throw new (globalThis.VFInputError || Error)('Invalid color or opacity.');
      return Math.max(0,Math.min(1,x));
    }
    function linear(x) {x=unit(x);return x<=0.04045?x/12.92:Math.pow((x+0.055)/1.055,2.4);}
    for (const {mesh,name,color=[1,1,1],opacity=1} of layers) {
      if (!mesh || !mesh.indices.length) continue;
      const {positions,normals,indices,colors}=mesh, i=gltf.meshes.length;
      if (!positions.length || positions.length%3 || normals.length!==positions.length ||
          indices.length%3 || (colors && colors.length!==positions.length))
        throw new (globalThis.VFInputError || Error)('Incomplete mesh.');
      const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
      const p=new Float32Array(positions.length),n=new Float32Array(positions.length);
      // LPS mm -> glTF metres. +Y superior, +Z anterior. Determinant +1.
      for (let j=0; j<p.length; j+=3) {
        p[j]=positions[j]/1000; p[j+1]=positions[j+2]/1000; p[j+2]=-positions[j+1]/1000;
        n[j]=normals[j]; n[j+1]=normals[j+2]; n[j+2]=-normals[j+1];
        for (let k=0; k<3; ++k) {
          const a=p[j+k];
          if (!Number.isFinite(a)||!Number.isFinite(n[j+k])) throw new (globalThis.VFInputError || Error)('Invalid mesh coordinates.');
          min[k]=Math.min(min[k],a); max[k]=Math.max(max[k],a);
        }
      }
      const attrs={POSITION:accessor(p,'VEC3',{min,max}),NORMAL:accessor(n,'VEC3')};
      const rgb=colors?[1,1,1]:[linear(color[0]),linear(color[1]),linear(color[2])];
      if (colors) attrs.COLOR_0=accessor(Float32Array.from(colors,linear),'VEC3');
      for (let j=0; j<indices.length; ++j) if (indices[j]>=p.length/3) throw new (globalThis.VFInputError || Error)('Triangle indices out of range.');
      const mat={name,pbrMetallicRoughness:{baseColorFactor:[...rgb,unit(opacity)],metallicFactor:0,roughnessFactor:0.72},
                 alphaMode:opacity<1?'BLEND':'OPAQUE',doubleSided:false};
      gltf.materials.push(mat);
      const primitive={attributes:attrs,indices:accessor(indices instanceof Uint32Array ? indices : new Uint32Array(indices),'SCALAR'),material:i,mode:4};
      gltf.meshes.push({name,primitives:[primitive]});
      gltf.nodes.push({name,mesh:i});
      gltf.scenes[0].nodes.push(i);
    }
    if (!streams.length) throw new (globalThis.VFInputError || Error)('No surfaces to export.');
    const json=new TextEncoder().encode(JSON.stringify(gltf)), jslen=(json.length+3)&~3;
    const out=new Uint8Array(28+jslen+gltf.buffers[0].byteLength), dv=new DataView(out.buffer);
    function u32(off,val){dv.setUint32(off,val,true);}
    u32(0,0x46546c67);u32(4,2);u32(8,out.length);u32(12,jslen);u32(16,0x4e4f534a);
    out.fill(32,20,20+jslen);out.set(json,20);
    u32(20+jslen,gltf.buffers[0].byteLength);u32(24+jslen,0x004e4942);
    let offset=28+jslen;
    for (const s of streams) {out.set(s,offset);offset+=s.length;}
    return out;
  }
  globalThis.makeMesh=makeMesh;
  globalThis.writeGLB=writeGLB;
})();
