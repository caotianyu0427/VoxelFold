'use strict';
const assert = require('node:assert/strict');
const {deflateRawSync, gzipSync} = require('node:zlib');
require('../src/zip.js');

// A tiny, deterministic test archive writer. Test payloads use the standard
// CRC32 test vector or the empty string, independent of the reader's logic.
const original = Buffer.from('123456789');
function archive(items, comment = '') {
  const payload = [], directory = [], offsets = [];
  let cursor = 0;
  for (const {name, store = false, descriptor = 0, empty = false} of items) {
    const text = Buffer.from(name), raw = empty ? Buffer.alloc(0) : original;
    const compressed = store ? raw : deflateRawSync(raw);
    const crc = empty ? 0 : 0xcbf43926;
    const local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(2048 | (descriptor ? 8 : 0), 6);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt16LE(text.length, 26);
    central.writeUInt32LE(0x02014b50);
    central[5] = 3;
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt32LE(cursor, 42);
    if (!descriptor) central.copy(local, 14, 16, 28);
    const suffix = Buffer.alloc(descriptor);
    if (descriptor === 16) suffix.writeUInt32LE(0x08074b50);
    if (descriptor) central.copy(suffix, descriptor - 12, 16, 28);
    offsets.push(cursor);
    payload.push(local, text, compressed, suffix);
    directory.push(central, text);
    cursor += local.length + text.length + compressed.length + descriptor;
  }
  const dir = Buffer.concat(directory), end = Buffer.alloc(22), tail = Buffer.from(comment);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(items.length, 8);
  end.writeUInt16LE(items.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(cursor, 16);
  end.writeUInt16LE(tail.length, 20);
  return {data: Buffer.concat([...payload, dir, end, tail]), base: cursor, offsets};
}
const toBlob = data => new Blob([data]);
function safeMessage(error) {
  return error instanceof Error && /^[a-zA-Z][^|]*$/.test(error.message) && !error.message.includes('PRIVATE');
}
async function test() {
  const entries = [
    {name:'__MACOSX/foo.dcm'}, {name:'foo/', empty:true}, {name:'./foo/000001', store:true},
    {name:'./foo/000002.DCM', descriptor:16}, {name:'MRI-\u03b1/a.ima', descriptor:12},
    {name:'foo/.DS_Store'}, {name:'foo/DICOMDIR'}, {name:'foo/._foo.dcm'}, {name:'report.pdf'},
    {name:'scan.nii.gz'}, {name:'scan.nii'}, {name:'foo/bar.0003'}, {name:'foo/scan.dicom'}
  ];
  const result = await unpackZip(toBlob(archive(entries, 'ZIP comment').data));
  assert.deepEqual(result.map(f => f.name), ['000001','000002.DCM','a.ima','scan.nii.gz','scan.nii','bar.0003','scan.dicom']);
  for (const file of result) {
    assert.equal(file.size, original.length);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), original);
    assert.equal(await file.slice(2,5).text(), '345');
  }
  const compressed = gzipSync(original);
  assert.deepEqual(Buffer.from(await inflateLimited(toBlob(compressed), 'gzip', 9)), original);
  await assert.rejects(inflateLimited(toBlob(compressed), 'gzip', 8), safeMessage);
  await assert.rejects(inflateLimited(toBlob(compressed.subarray(0, -3)), 'gzip', 100), safeMessage);
  await assert.rejects(inflateLimited(toBlob(gzipSync(Buffer.alloc(500000))), 'gzip', 5000), safeMessage);
  await assert.rejects(inflateLimited(toBlob(compressed), 'deflate', 9), safeMessage);
  await assert.rejects(unpackZip({size: 256 * 1024 * 1024 + 1, slice(){throw Error('should not read');}}), /256 MiB/);
  for (const name of ['../PRIVATE.dcm','/PRIVATE.dcm','C:\\PRIVATE.dcm','a/../PRIVATE.dcm','a/PRIVATE\0.dcm','PRIVATE.pdf']) {
    await assert.rejects(unpackZip(toBlob(archive([{name}]).data)), safeMessage);
  }
  for (const change of [
    (b,p)=>b.writeUInt32LE(0, p), // signature
    (b,p)=>b.writeUInt16LE(2049, p+8), // encryption
    (b,p)=>b.writeUInt16LE(12, p+10), // unknown method
    (b,p)=>b.writeUInt32LE(0xa0000000,p+38), // symlink
    (b,p)=>b.writeUInt32LE(0xffffffff,p+24), // expanded size
    (b,p)=>b.writeUInt32LE(1,p+42), // local offset
    (b,p)=>b.writeUInt32LE(0,p+16), // central CRC
    (b,p)=>b.writeUInt32LE(0,p-12), // descriptor CRC
    b=>b.writeUInt16LE(65535,28), // local extra
    b=>b.writeUInt16LE(4097,b.length-14) && b.writeUInt16LE(4097,b.length-12),
    b=>b[30]^=1, // local name
    b=>b[30+11]^=1 // stored content, with both CRC fields intact
  ]) {
    const {data,base} = archive([{name:'PRIVATE.dcm',descriptor:16,store:true}]);
    change(data,base);
    await assert.rejects(unpackZip(toBlob(data)), safeMessage);
  }
  const small = archive([{name:'A.dcm'},{name:'B.dcm'}]);
  small.data.writeUInt32LE(0, small.base + 46 + 5 + 42);
  await assert.rejects(unpackZip(toBlob(small.data)), safeMessage);
  const large = archive([{name:'A.dcm'},{name:'B.dcm'}]);
  for (const n of [0, 51]) large.data.writeUInt32LE(160 * 1024 * 1024, large.base + n + 24);
  await assert.rejects(unpackZip(toBlob(large.data)), /256 MiB/);
  for (const n of [0, 17, 30, 90, small.data.length - 1]) {
    await assert.rejects(unpackZip(toBlob(small.data.subarray(0, n))), safeMessage);
  }
  console.log('ZIP and gzip tests passed (stored, Deflate, descriptors, filtering, CRC, bounds, limits, UTF-8).');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
