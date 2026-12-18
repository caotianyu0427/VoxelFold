// Single-file scalar NIfTI-1. The buffer has already been decompressed by the caller.
// Voxel order is unchanged. dirs are columns of the unit voxel-to-LPS transform.
// Field reference: NIMH NIfTI-1 header (nifti1.h), including methods 2 and 3.
(() => {
  'use strict';
  const maxVoxels = 48 * 1024 * 1024;
  const error = message => { throw new (globalThis.VFInputError || Error)(message); };
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const spacing = v => [v.sx, v.sy, v.sz];
  const dims = v => [v.nx, v.ny, v.nz];
  const lps = ([x,y,z]) => [x === 0 ? 0 : -x, y === 0 ? 0 : -y, z === 0 ? 0 : z];
  const codes = new Map([
    [2,[1,'getUint8']], [4,[2,'getInt16']], [8,[4,'getInt32']],
    [16,[4,'getFloat32']], [64,[8,'getFloat64']], [256,[1,'getInt8']],
    [512,[2,'getUint16']], [768,[4,'getUint32']],
    [1024,[8,'getBigInt64']], [1280,[8,'getBigUint64']]
  ]);

  function geometryOf(i16, f32, units, warnings) {
    if (units > 3) error('Invalid NIfTI spatial units.');
    const mm = [1,1000,1,0.001][units], spacingKnown = units !== 0;
    if (!spacingKnown) warnings.push('Spatial units missing. Assuming mm. Check the physical scale.');
    const q = i16(252), s = i16(254);
    const bad = () => error('Invalid NIfTI spatial transform. Check the original file.');
    if (q < 0 || s < 0 || q > 5 || s > 5) bad();
    const geometry = !!(s || q);
    let dirs = [[1,0,0],[0,1,0],[0,0,1]], origin = [0,0,0], sp;
    const qfac = f32(76);
    if (s) {
      // Use the sform columns, including their scale, in preference to pixdim.
      const col = j => lps([280,296,312].map(row => f32(row + 4*j)*mm));
      origin = col(3);
      const axes = [col(0),col(1),col(2)];
      sp = axes.map(a => Math.hypot(...a));
      dirs = axes.map((a,j) => a.map(k => k/sp[j]));
      if (Math.max(Math.abs(dot(dirs[0],dirs[1])),Math.abs(dot(dirs[1],dirs[2])),
                   Math.abs(dot(dirs[2],dirs[0]))) > 1e-4)
        error('Sheared NIfTI grid. Resample to orthogonal axes before importing.');
      // A second transform may describe a separate space, but not the opposite handedness.
      if (q) {
        const [x,y,z] = dirs;
        const sign = x[0]*(y[1]*z[2]-y[2]*z[1]) + x[1]*(y[2]*z[0]-y[0]*z[2]) + x[2]*(y[0]*z[1]-y[1]*z[0]);
        if (![0,1,-1].includes(qfac) || (sign < 0) !== (qfac < 0))
          error('Conflicting NIfTI qform and sform handedness. Check orientation before importing.');
      }
    } else {
      sp = [80,84,88].map(p => f32(p)*mm);
      if (q) {
        let b = f32(256), c = f32(260), d = f32(264);
        const sq = b*b+c*c+d*d;
        if (![0,1,-1].includes(qfac) || !Number.isFinite(sq) || sq > 1.00001) bad();
        let a = Math.sqrt(Math.max(0,1-sq));
        if (1-sq < 1e-7) {
          // Float32 storage of a half-turn may leave a tiny nonzero scalar part.
          const len = Math.sqrt(sq);
          a = 0; b /= len; c /= len; d /= len;
        }
        const k = qfac < 0 ? -1 : 1;
        dirs = [
          lps([1-2*(c*c+d*d), 2*(b*c+a*d), 2*(b*d-a*c)]),
          lps([2*(b*c-a*d), 1-2*(b*b+d*d), 2*(c*d+a*b)]),
          lps([2*(b*d+a*c)*k, 2*(c*d-a*b)*k, (1-2*(b*b+c*c))*k])
        ];
        origin = lps([268,272,276].map(p => f32(p)*mm));
      } else {
        warnings.push('No coded NIfTI orientation. Using storage axes. Anatomical sides are unknown.');
      }
    }
    if (!sp.every(v => v > 0 && v < 1000) || !dirs.flat().every(Number.isFinite) ||
        !origin.every(v => Number.isFinite(v) && Math.abs(v) < 1e7)) bad();
    return {sx:sp[0], sy:sp[1], sz:sp[2], dirs, origin, geometry, spacingKnown, niftiUnitsMissing:!spacingKnown};
  }

  function parse(buffer) {
    const bad = () => error('Choose a complete single-file NIfTI-1 image (.nii or .nii.gz).');
    if (!(buffer instanceof ArrayBuffer || ArrayBuffer.isView(buffer)) || buffer.byteLength < 352) bad();
    const dv = ArrayBuffer.isView(buffer) ? new DataView(buffer.buffer,buffer.byteOffset,buffer.byteLength) : new DataView(buffer);
    const le = dv.getInt32(0,true) === 348;
    if ((!le && dv.getInt32(0,false) !== 348) || dv.getUint32(344,false) !== 0x6e2b3100) bad();
    const i16 = p => dv.getInt16(p,le), f32 = p => dv.getFloat32(p,le);
    const rank = i16(40), nx = i16(42), ny = i16(44), nz = i16(46);
    if (rank < 3 || rank > 7 || [4,5,6,7].some(j => j<=rank && i16(40+2*j)!==1))
      error('Choose one 3D volume. Split time series or multichannel images first.');
    const count = nx*ny*nz;
    if (Math.min(nx,ny,nz)<1 || Math.max(nx,ny,nz)>8192 || count > maxVoxels)
      error('Invalid or oversized NIfTI volume. Maximum 50,331,648 voxels.');
    const code = codes.get(i16(70));
    if (!code || i16(72) !== 8*code[0] || typeof dv[code[1]] !== 'function')
      error('Unsupported NIfTI data type. Export a real scalar image.');
    const [bytes, method] = code;
    const offset = f32(108);
    if (!Number.isInteger(offset) || offset < 352 || offset + count*bytes > dv.byteLength) bad();
    let slope = f32(112), intercept = f32(116);
    if (slope === 0 || Number.isNaN(slope)) { slope=1; intercept=0; }
    if (!Number.isFinite(slope) || !Number.isFinite(intercept))
      error('Invalid NIfTI intensity scaling.');
    const warnings = [], geo = geometryOf(i16, f32, dv.getUint8(123)&7, warnings);
    const data = new Float32Array(count);
    // Check integer labels *before* rounding doubles/scaled values to Float32.
    let exactLabels = true;
    for (let i=0, p=offset; i<count; i++,p+=bytes) {
      const value = Number(dv[method](p,le))*slope + intercept;
      data[i] = value;
      if (!Number.isFinite(data[i]))
        error('Non-finite or overflowing voxel value. Clean the input image first.');
      if (value !== data[i] || !Number.isInteger(value)) exactLabels = false;
    }
    return {nx, ny, nz, ...geo, data, warnings, displayInverted:false, exactLabels};
  }

  function checkGrid(v, label) {
    const invalid = () => error('Label grid does not match image dimensions, spacing, orientation or origin. Register and resample labels with nearest-neighbor interpolation first.');
    // An unknown unit on both NIfTI grids permits numeric matching. A DICOM
    // stack with missing PixelSpacing, however, has no numeric grid to match.
    if (!v?.geometry || !label?.geometry || v.spacingKnown !== label.spacingKnown ||
        (!v.spacingKnown && !(v.niftiUnitsMissing && label.niftiUnitsMissing)))
      error('Cannot verify transforms or spatial units for both image and labels.');
    const n = dims(v), s = spacing(v), t = spacing(label);
    if (n.some((x,j)=>!Number.isInteger(x) || x<2 || x!==dims(label)[j]) ||
        label.data?.length !== n[0]*n[1]*n[2]) invalid();
    if (s.some((x,j)=> !(x>0 && t[j]>0 && Math.abs(x-t[j]) <= Math.min(x,t[j])*1e-4))) invalid();
    for (let j=0;j<3;j++) for (let i=0;i<3;i++)
      if (!(Math.abs(v.dirs?.[j]?.[i]-label.dirs?.[j]?.[i]) <= 1e-4)) invalid();
    // Allow header round-off, but reject cumulative shifts even at the far corners.
    const tol = Math.min(0.01,0.01*Math.min(...s));
    for (let k=0;k<8;k++) {
      const delta = [0,1,2].map(i => {
        let d = v.origin?.[i] - label.origin?.[i];
        for (let j=0;j<3;j++) if (k & (1<<j))
          d += (n[j]-1)*(v.dirs?.[j]?.[i]*s[j]-label.dirs?.[j]?.[i]*t[j]);
        return d;
      });
      if (!(Math.hypot(...delta) <= tol)) invalid();
    }
    const badLabels = () => error('Labels must be integers from 0 to 65535, with 0 as background.');
    if (label.exactLabels === false) badLabels();
    let any = false;
    for (const x of label.data) {
      if (!Number.isInteger(x) || x<0 || x>65535) badLabels();
      if (x) any = true;
    }
    if (!any) error('The label map contains only background.');
    return true;
  }
  globalThis.Nifti = Object.freeze({parse,checkGrid});
})();
