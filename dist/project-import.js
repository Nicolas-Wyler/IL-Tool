import { crc32 } from './export-data.js';

const MAX_PROJECT = 10 * 1024 * 1024;
const decoder = new TextDecoder();
const invalidZip = () => new Error('This ZIP file is invalid or damaged.');
const bytesAt = async (file, start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer());
const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const U32_MAX = 0xffffffff;
function uint64(view, at) {
  if (at + 8 > view.byteLength) throw invalidZip();
  const value = Number(view.getBigUint64(at, true));
  if (!Number.isSafeInteger(value)) throw invalidZip();
  return value;
}

// Read the fixed-size ZIP64 footer only. Its directory and local offsets
// can exceed 4 GiB even when the project itself is just a few kilobytes.
async function directoryInfo(file, end, offset, limit) {
  let count = end.getUint16(offset + 10, true), size = end.getUint32(offset + 12, true);
  let start = end.getUint32(offset + 16, true);
  if (end.getUint16(offset + 4, true) || end.getUint16(offset + 6, true)
      || end.getUint16(offset + 8, true) !== count) throw invalidZip();
  if (count === 0xffff || size === U32_MAX || start === U32_MAX || limit - start - size >= 76) {
    if (limit < 20) throw invalidZip();
    const locator = viewOf(await bytesAt(file, limit - 20, limit));
    if (locator.getUint32(0, true) === 0x07064b50) {
      if (locator.getUint32(4, true) || locator.getUint32(16, true) !== 1) throw invalidZip();
      const record = uint64(locator, 8);
      if (record > limit - 76) throw invalidZip();
      const zip64 = viewOf(await bytesAt(file, record, record + 56));
      if (zip64.getUint32(0, true) !== 0x06064b50 || uint64(zip64, 4) !== limit - record - 32
          || zip64.getUint32(16, true) || zip64.getUint32(20, true)
          || uint64(zip64, 24) !== uint64(zip64, 32)) throw invalidZip();
      const expanded = (at, classic, sentinel) => {
        const value = uint64(zip64, at);
        if (classic !== sentinel && classic !== value) throw invalidZip();
        return value;
      };
      count = expanded(32, count, 0xffff);
      size = expanded(40, size, U32_MAX);
      start = expanded(48, start, U32_MAX);
      limit = record;
    } else if (size === U32_MAX || start === U32_MAX) throw invalidZip();
  }
  // At 10,001 steps a ZIP64 export can have over 200,000 directory entries.
  if (size > 32 * 1024 * 1024 || count > size / 46 || start > limit - size) throw invalidZip();
  return { count, size, start };
}

// ZIP64 extra field 0x0001 contains only values whose regular slots were
// saturated, in the order size, compressed size, local header offset.
function projectLocation(directory, cursor, extraStart, extraLength) {
  let size = directory.getUint32(cursor + 24, true), compressedSize = directory.getUint32(cursor + 20, true);
  let offset = directory.getUint32(cursor + 42, true);
  if (directory.getUint16(cursor + 34, true)) throw invalidZip();
  if ([size, compressedSize, offset].includes(U32_MAX)) {
    const end = extraStart + extraLength;
    for (let i = extraStart; i + 4 <= end;) {
      const id = directory.getUint16(i, true), length = directory.getUint16(i + 2, true);
      i += 4;
      if (i + length > end) throw invalidZip();
      if (id === 1) {
        const extra = new DataView(directory.buffer, directory.byteOffset + i, length);
        let pos = 0;
        if (size === U32_MAX) { size = uint64(extra, pos); pos += 8; }
        if (compressedSize === U32_MAX) { compressedSize = uint64(extra, pos); pos += 8; }
        if (offset === U32_MAX) offset = uint64(extra, pos);
        return { size, compressedSize, offset };
      }
      i += length;
    }
    throw invalidZip();
  }
  return { size, compressedSize, offset };
}

async function projectEntries(file) {
  if (file.size < 22) throw invalidZip();
  const tailStart = Math.max(0, file.size - 65557);
  const tail = await bytesAt(file, tailStart, file.size), end = viewOf(tail);
  let offset = tail.length - 22;
  for (; offset >= 0; offset--) {
    if (end.getUint32(offset, true) === 0x06054b50 && offset + 22 + end.getUint16(offset + 20, true) === tail.length) break;
  }
  if (offset < 0) throw invalidZip();
  const { count, size, start } = await directoryInfo(file, end, offset, tailStart + offset);
  const bytes = await bytesAt(file, start, start + size), directory = viewOf(bytes), entries = [];
  let cursor = 0;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > bytes.length || directory.getUint32(cursor, true) !== 0x02014b50) throw invalidZip();
    const nameLength = directory.getUint16(cursor + 28, true), extraLength = directory.getUint16(cursor + 30, true), commentLength = directory.getUint16(cursor + 32, true);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    if (next > bytes.length) throw invalidZip();
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength)).replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
    if (/\.iltool$/i.test(name) && !name.split('/').some(part => part === '__MACOSX' || part.startsWith('._'))) {
      entries.push({ name, flags: directory.getUint16(cursor + 8, true), method: directory.getUint16(cursor + 10, true),
        crc: directory.getUint32(cursor + 16, true), directoryStart: start,
        ...projectLocation(directory, cursor, cursor + 46 + nameLength, extraLength) });
    }
    cursor = next;
  }
  return entries;
}

async function extractProject(file, entry) {
  if (entry.flags & 1 || entry.offset > entry.directoryStart - 30 || entry.size > MAX_PROJECT || entry.compressedSize > 2 * MAX_PROJECT || ![0, 8].includes(entry.method)) throw invalidZip();
  const header = await bytesAt(file, entry.offset, entry.offset + 30), local = viewOf(header);
  if (header.length !== 30 || local.getUint32(0, true) !== 0x04034b50 || local.getUint16(6, true) & 1
      || local.getUint16(8, true) !== entry.method) throw invalidZip();
  const start = entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  if (start + entry.compressedSize > entry.directoryStart) throw invalidZip();
  const data = file.slice(start, start + entry.compressedSize);
  let bytes;
  if (entry.method === 0) bytes = new Uint8Array(await data.arrayBuffer());
  else {
    // Only decompress the small project, never the exported images or matrices.
    const reader = data.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    bytes = new Uint8Array(entry.size); let position = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (position + value.length > bytes.length) throw invalidZip();
        bytes.set(value, position); position += value.length;
      }
      if (position !== bytes.length) throw invalidZip();
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  }
  if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) throw invalidZip();
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export async function readProjectFile(file, parseProject) {
  const signature = viewOf(await bytesAt(file, 0, 4));
  const zip = /\.zip$/i.test(file.name) || /zip/i.test(file.type)
    || signature.byteLength === 4 && [0x04034b50, 0x06054b50].includes(signature.getUint32(0, true));
  const name = file.name.replace(/\.(zip|iltool|json)$/i, '');
  if (!zip) {
    if (file.size > MAX_PROJECT) throw new Error('The project file is too large.');
    return { name, settings: parseProject(await file.text()) };
  }
  const entries = await projectEntries(file);
  if (!entries.length) throw new Error('This ZIP contains no .iltool project file.');
  const preferred = `${name}.iltool`.toLowerCase();
  // A renamed sweep archive should still open its top-level project before
  // any individual frames, even if a frame matches the new filename.
  const priority = entry => Number(entry.name.includes('/')) * 2
    + Number(entry.name.split('/').at(-1).toLowerCase() !== preferred);
  entries.sort((a, b) => priority(a) - priority(b));
  for (const entry of entries) {
    try { return { name, settings: parseProject(await extractProject(file, entry)) }; }
    catch { /* Another project in the archive may still be compatible. */ }
  }
  throw new Error('No compatible .iltool project could be loaded from this ZIP. The project may be damaged or from an unsupported version.');
}
