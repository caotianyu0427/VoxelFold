// Bounded, in-memory ZIP and gzip import. No disk paths are created.
(() => {
  'use strict';
  const MiB = 1024 * 1024, maxSize = 256 * MiB, maxEntries = 4096;
  const bad = 'Invalid or incomplete ZIP. Export a fresh archive.';
  const large = 'Archive or expanded data exceeds the limit. Split into files of at most 256 MiB and 4096 entries.';
  const unsupported = 'Only single-volume ZIP with stored or Deflate entries is supported. Unpack locally first.';
  const damaged = 'Could not decompress the file. Check the data or unpack locally first.';
  class ImportError extends (globalThis.VFInputError || Error) {}
  function check(condition, reason = bad) {
    if (!condition) throw new ImportError(reason);
  }
  function checkBlob(blob) {
    check(Number.isSafeInteger(blob?.size) && blob.size >= 0 && typeof blob.slice === 'function');
    check(blob.size <= maxSize, large);
  }

  // Stream small input chunks and stop as soon as the output budget is exceeded.
  // Never use a gzip trailer as a trustworthy allocation size.
  async function inflateLimited(blob, format, maxBytes = maxSize) {
    let reader;
    try {
      checkBlob(blob);
      check(Number.isSafeInteger(maxBytes) && maxBytes >= 0, large);
      const limit = Math.min(maxBytes, maxSize);
      check(format === 'deflate-raw' || format === 'gzip', unsupported);
      let decoder;
      try {
        decoder = new DecompressionStream(format);
      } catch {
        throw new ImportError('This browser does not support the compression format. Unpack locally first.');
      }
      let offset = 0;
      const stream = new ReadableStream({
        async pull(controller) {
          if (offset >= blob.size) { controller.close(); return; }
          const end = Math.min(offset + 16384, blob.size);
          const bytes = new Uint8Array(await blob.slice(offset, end).arrayBuffer());
          check(bytes.length === end - offset, damaged);
          offset = end;
          controller.enqueue(bytes);
        }
      });
      reader = stream.pipeThrough(decoder).getReader();
      const parts = [];
      let total = 0;
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.byteLength;
        check(total <= limit, large);
        parts.push(value);
      }
      const out = new Uint8Array(total);
      let p = 0;
      for (const part of parts) { out.set(part, p); p += part.byteLength; }
      return out.buffer;
    } catch (e) {
      if (reader) { try { await reader.cancel(); } catch {} }
      throw e instanceof ImportError ? e : new ImportError(damaged);
    } finally {
      reader?.releaseLock();
    }
  }

  const crcTable = Uint32Array.from({length: 256}, (_, n) => {
    let c = n;
    for (let i = 0; i < 8; ++i) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
    return c;
  });
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; ++i) c = (c >>> 8) ^ crcTable[(c ^ bytes[i]) & 255];
    return (~c) >>> 0;
  }
  function view(buffer) {
    const dv = new DataView(buffer);
    return {
      bytes: new Uint8Array(buffer),
      u16: p => dv.getUint16(p, true),
      u32: p => dv.getUint32(p, true)
    };
  }
  async function range(blob, a, b) {
    check(0 <= a && a <= b && b <= blob.size);
    const data = await blob.slice(a, b).arrayBuffer();
    check(data.byteLength === b - a);
    return view(data);
  }
  function validateExtras(v, start, end) {
    for (let i = start; i < end;) {
      check(i + 4 <= end);
      check(v.u16(i) !== 1, unsupported); // ZIP64
      i += 4 + v.u16(i + 2);
      check(i <= end);
    }
  }
  function imageName(raw, directory) {
    const path = new TextDecoder().decode(raw).replace(/\\/g, '/');
    const parts = path.split('/'), name = parts[parts.length - 1];
    check(!path.startsWith('/') && !/^[a-z]:/i.test(path) && !parts.includes('..') && !path.includes('\0'));
    if (directory || !name || parts.some(p => /^__MACOSX$/i.test(p) || (p.startsWith('.') && p !== '.'))) return '';
    if (/^(DICOMDIR|README|LICENSE|AUTORUN|thumbs\.db|desktop\.ini)$/i.test(name)) return '';
    // Some scanners use opaque extensionless or numeric filenames.
    return !name.includes('.') || /\.(?:dcm|dicom|ima|dic|nii(?:\.gz)?|\d+)$/i.test(name) ? name : '';
  }
  async function readDirectory(blob) {
    checkBlob(blob);
    check(blob.size >= 22);
    const start = Math.max(0, blob.size - 65557);
    const tail = await range(blob, start, blob.size);
    let e = tail.bytes.length - 22;
    for (; e >= 0; --e) {
      if (tail.u32(e) === 0x06054b50 && e + 22 + tail.u16(e + 20) === tail.bytes.length) break;
    }
    check(e >= 0);
    const count = tail.u16(e + 10), size = tail.u32(e + 12), base = tail.u32(e + 16);
    check(!tail.u16(e + 4) && !tail.u16(e + 6) && tail.u16(e + 8) === count &&
          count !== 0xffff && base !== 0xffffffff && size !== 0xffffffff, unsupported);
    check(count <= maxEntries && size <= 16 * MiB, large);
    check(base + size === start + e && count * 46 <= size);
    const dir = await range(blob, base, base + size);
    const entries = [];
    let p = 0, total = 0;
    for (let i = 0; i < count; ++i) {
      check(p + 46 <= size && dir.u32(p) === 0x02014b50);
      const flags = dir.u16(p + 8), method = dir.u16(p + 10);
      const crc = dir.u32(p + 16), packed = dir.u32(p + 20), length = dir.u32(p + 24);
      const n = dir.u16(p + 28), extra = dir.u16(p + 30), comment = dir.u16(p + 32);
      const offset = dir.u32(p + 42), attrs = dir.u32(p + 38);
      check(!(flags & ~0x080e) && (method === 0 || method === 8) && !dir.u16(p + 34), unsupported);
      check(n > 0 && n <= 4096 && p + 46 + n + extra + comment <= size);
      check(offset + 30 + n + packed <= base && (method !== 0 || packed === length));
      total += length;
      check(total <= maxSize, large);
      const platform = dir.bytes[p + 5], type = (platform === 3 || platform === 19) ? attrs >>> 28 : 0;
      check(type === 0 || type === 4 || type === 8, unsupported);
      const raw = dir.bytes.subarray(p + 46, p + 46 + n);
      validateExtras(dir, p + 46 + n, p + 46 + n + extra);
      const name = imageName(raw, type === 4 || (attrs & 16));
      entries.push({offset, name, raw, flags, method, crc, packed, length});
      p += 46 + n + extra + comment;
    }
    check(p === size);
    entries.sort((a, b) => a.offset - b.offset);
    // Check every local record against the central directory before inflating.
    for (let i = 0; i < entries.length; ++i) {
      const entry = entries[i], {offset, raw, flags, method, crc, packed, length} = entry;
      const limit = entries[i + 1]?.offset ?? base;
      check(offset + 30 + raw.length + packed <= limit);
      const h = await range(blob, offset, offset + 30);
      check(h.u32(0) === 0x04034b50 && h.u16(6) === flags && h.u16(8) === method && h.u16(26) === raw.length);
      const descriptor = (flags & 8) !== 0;
      const fields = [crc, packed, length];
      check(fields.every((v, j) => h.u32(14 + 4 * j) === v || (descriptor && h.u32(14 + 4 * j) === 0)));
      entry.start = offset + 30 + raw.length + h.u16(28);
      const end = entry.start + packed;
      check(end <= limit);
      const nameExtra = await range(blob, offset + 30, entry.start);
      check(raw.every((v, j) => nameExtra.bytes[j] === v));
      validateExtras(nameExtra, raw.length, nameExtra.bytes.length);
      if (descriptor) {
        check(end + 12 <= limit);
        const d = await range(blob, end, Math.min(end + 16, limit));
        const match = at => fields.every((v, j) => d.u32(at + j * 4) === v);
        check(match(0) || (d.bytes.length === 16 && d.u32(0) === 0x08074b50 && match(4)));
      }
    }
    return entries;
  }

  async function unpackZip(blob) {
    try {
      const entries = await readDirectory(blob);
      const files = [];
      for (const {name, start, length, packed, method, crc} of entries) {
        if (!name) continue;
        const part = blob.slice(start, start + packed);
        const buffer = method === 0 ? await part.arrayBuffer() : await inflateLimited(part, 'deflate-raw', length);
        check(buffer.byteLength === length && crc32(new Uint8Array(buffer)) === crc);
        files.push(new File([buffer], name, {lastModified: 0}));
      }
      check(files.length, 'No supported image files found in the ZIP.');
      return files;
    } catch (e) {
      throw e instanceof ImportError ? e : new ImportError(bad);
    }
  }
  Object.assign(globalThis, {unpackZip, inflateLimited});
})();
