const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});
export function crc32(bytes, previous = 0) {
  let crc = previous ^ 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const MAX16 = 0xffff, MAX32 = 0xffffffff;
const CHUNK = 256 * 1024;
function record(size, signature) {
  const view = new DataView(new ArrayBuffer(size));
  view.setUint32(0, signature, true);
  return view;
}
const bytesOf = view => new Uint8Array(view.buffer);

function entryHeader(entry, central) {
  const { name, offset, method, crc, packed, size } = entry;
  const extended = offset >= MAX32, extra = central && extended ? 12 : 0;
  const fixed = central ? 46 : 30, base = central ? 6 : 4;
  const view = record(fixed + name.length + extra, central ? 0x02014b50 : 0x04034b50);
  const version = extra ? 45 : 20;
  if (central) view.setUint16(4, version, true);
  view.setUint16(base, version, true);
  view.setUint16(base + 2, 0x800 | (method ? 8 : 0), true); // UTF-8, data descriptor for DEFLATE
  view.setUint16(base + 4, method, true);
  view.setUint16(base + 8, 33, true); // 1980-01-01
  view.setUint32(base + 10, crc, true);
  view.setUint32(base + 14, packed, true);
  view.setUint32(base + 18, size, true);
  view.setUint16(base + 22, name.length, true);
  view.setUint16(base + 24, extra, true);
  const bytes = bytesOf(view);
  bytes.set(name, fixed);
  if (central) view.setUint32(42, Math.min(offset, MAX32), true);
  if (extra) {
    const start = fixed + name.length;
    view.setUint16(start, 1, true); // ZIP64 extra, only the local header offset overflowed
    view.setUint16(start + 2, 8, true);
    view.setBigUint64(start + 4, BigInt(offset), true);
  }
  return bytes;
}

function directoryEnd(count, start, size) {
  const extended = count >= MAX16 || start >= MAX32 || size >= MAX32;
  const end = extended ? 76 : 0;
  const view = record(end + 22, extended ? 0x06064b50 : 0x06054b50);
  if (extended) {
    view.setBigUint64(4, 44n, true);
    view.setUint16(12, 45, true);
    view.setUint16(14, 45, true);
    view.setBigUint64(24, BigInt(count), true);
    view.setBigUint64(32, BigInt(count), true);
    view.setBigUint64(40, BigInt(size), true);
    view.setBigUint64(48, BigInt(start), true);
    view.setUint32(56, 0x07064b50, true);
    view.setBigUint64(64, BigInt(start + size), true);
    view.setUint32(72, 1, true);
    view.setUint32(end, 0x06054b50, true);
  }
  view.setUint16(end + 8, Math.min(count, MAX16), true);
  view.setUint16(end + 10, Math.min(count, MAX16), true);
  view.setUint32(end + 12, Math.min(size, MAX32), true);
  view.setUint32(end + 16, Math.min(start, MAX32), true);
  return bytesOf(view);
}

// Keeping directory generation separate also lets large offsets be checked
// without allocating a multi-gigabyte archive.
export function* zipDirectory(entries, start) {
  let size = 0;
  for (const entry of entries) {
    const bytes = entryHeader(entry, true);
    size += bytes.length;
    yield bytes;
  }
  yield directoryEnd(entries.length, start, size);
}

// Coalesce short DEFLATE blocks and directory records before writing them.
function bufferedSink(emit) {
  let blocks = [], length = 0;
  async function flush() {
    if (!length) return;
    const bytes = blocks.length === 1 ? blocks[0] : new Uint8Array(length);
    if (blocks.length > 1) {
      let cursor = 0;
      for (const block of blocks) { bytes.set(block, cursor); cursor += block.length; }
    }
    blocks = []; length = 0;
    await emit(bytes);
  }
  return {
    write(chunk) {
      blocks.push(chunk); length += chunk.length;
      if (length >= CHUNK) return flush();
    },
    close: flush
  };
}

// Matrix values are generated only when the compressor or disk is ready.
async function* chunksOf(data) {
  if (typeof data === 'string') yield encoder.encode(data);
  else if (data instanceof Uint8Array) yield data;
  else if (data instanceof Blob) {
    for (let i = 0; i < data.size; i += CHUNK) yield new Uint8Array(await data.slice(i, i + CHUNK).arrayBuffer());
  } else {
    for await (const part of data) yield typeof part === 'string' ? encoder.encode(part) : part;
  }
}

function compressorFor(name, data) {
  const size = typeof data === 'string' ? data.length : data.size ?? data.byteLength;
  if (size < 512 || !/\.(csv|json|iltool|txt|svg|xml|html|md)$/i.test(name)) return null;
  try { return new CompressionStream('deflate-raw'); } catch { return null; }
}

// add() calls must be awaited in order. With a sink, ownership of the stream
// (including close/abort) stays with the caller. Otherwise only Blob handles
// and central directory records survive between files.
export function createZipWriter({ write, compress = false } = {}) {
  const parts = [], directory = [];
  let offset = 0, closed = false, busy = false;
  async function emit(bytes) {
    offset += bytes.length;
    if (write) await write(bytes);
    else parts.push(new Blob([bytes]));
  }
  async function add(filename, data) {
    if (closed || busy) throw new Error('ZIP writer is closed or busy.');
    busy = true;
    try {
      const name = encoder.encode(filename);
      if (!name.length || name.length > MAX16) throw new Error('Invalid ZIP entry name.');
      const compressor = compress && compressorFor(filename, data);
      const entry = { name, offset, method: compressor ? 8 : 0, crc: 0, packed: 0, size: 0 };
      const input = chunksOf(data);
      function account(chunk) {
        entry.size += chunk.length;
        if (entry.size >= MAX32) throw new Error('An individual ZIP entry must be smaller than 4 GiB.');
        entry.crc = crc32(chunk, entry.crc);
      }
      if (compressor) {
        await emit(entryHeader(entry, false));
        const packedStart = offset;
        await new ReadableStream({
          async pull(controller) {
            const { value, done } = await input.next();
            if (done) { controller.close(); return; }
            account(value);
            controller.enqueue(value);
          },
          cancel: () => input.return()
        }).pipeThrough(compressor).pipeTo(new WritableStream(bufferedSink(emit)));
        entry.packed = offset - packedStart;
        if (entry.packed >= MAX32) throw new Error('Compressed ZIP entry exceeds the 4 GiB limit.');
        const descriptor = record(16, 0x08074b50);
        descriptor.setUint32(4, entry.crc, true);
        descriptor.setUint32(8, entry.packed, true);
        descriptor.setUint32(12, entry.size, true);
        await emit(bytesOf(descriptor));
      } else {
        // A stored entry needs its length up front for sequential ZIP readers.
        // Reuse immutable blobs, and spool generated CSV chunks as blobs on
        // browsers lacking raw DEFLATE so no complete matrix string is needed.
        let payload = data;
        if (typeof data === 'string') payload = encoder.encode(data);
        if (payload instanceof Uint8Array) account(payload);
        else {
          const spool = payload instanceof Blob ? null : [];
          for await (const chunk of input) {
            account(chunk);
            if (spool) spool.push(new Blob([chunk]));
          }
          if (spool) payload = new Blob(spool);
        }
        entry.packed = entry.size;
        await emit(entryHeader(entry, false));
        if (payload instanceof Uint8Array) await emit(payload);
        else if (write) { for await (const chunk of chunksOf(payload)) await emit(chunk); }
        else { parts.push(payload); offset += payload.size; }
      }
      directory.push(entry);
    } catch (error) {
      closed = true;
      throw error;
    } finally { busy = false; }
  }
  async function close() {
    if (closed || busy) throw new Error('ZIP writer is closed or busy.');
    closed = true;
    const sink = bufferedSink(emit);
    for (const bytes of zipDirectory(directory, offset)) await sink.write(bytes);
    await sink.close();
    directory.length = 0;
    if (!write) {
      const zip = new Blob(parts, { type: 'application/zip' });
      parts.length = 0;
      return zip;
    }
  }
  return { add, close };
}

export async function zipFiles(files) {
  const writer = createZipWriter();
  for (const file of files) await writer.add(file.name, file.data);
  return writer.close();
}

export function* matrixCSVChunks(width, height, value) {
  let lines = [], length = 0;
  for (let y = 0; y < height; y++) {
    const row = [];
    for (let x = 0; x < width; x++) row.push(String(value(y * width + x)));
    const line = row.join(',') + '\n';
    lines.push(line);
    length += line.length;
    if (length >= CHUNK) {
      yield lines.join('');
      lines = []; length = 0;
    }
  }
  if (length) yield lines.join('');
}

export function matrixCSV(width, height, value) {
  return [...matrixCSVChunks(width, height, value)].join('');
}

const side = (point, a, b) => (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
function halfPlane(polygon, a, b, inside) {
  const result = [];
  const epsilon = 64 * Number.EPSILON * Math.max(1, ...polygon.flatMap(p => [Math.abs(p.x), Math.abs(p.y)]));
  const edge = Math.hypot(b.x - a.x, b.y - a.y);
  if (edge <= epsilon) return polygon;
  const distance = p => { const d = side(p, a, b) * inside / edge; return Math.abs(d) <= epsilon ? 0 : d; };
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    const dp = distance(p), dq = distance(q);
    if (dp >= 0) result.push(p);
    if ((dp >= 0) !== (dq >= 0)) {
      const t = dp / (dp - dq);
      result.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  const unique = result.filter((p, i) => {
    const previous = result[(i + result.length - 1) % result.length];
    return Math.hypot(p.x - previous.x, p.y - previous.y) > epsilon;
  });
  return unique.length >= 3 && polygonArea(unique) > epsilon * epsilon ? unique : [];
}
export function polygonArea(polygon) {
  return Math.abs(polygon.reduce((area, p, i) => { const q = polygon[(i + 1) % polygon.length]; return area + p.x * q.y - q.x * p.y; }, 0)) / 2;
}
export function intersectPolygon(polygon, clip) {
  for (let i = 0; i < clip.length && polygon.length; i++) polygon = halfPlane(polygon, clip[i], clip[(i + 1) % clip.length], 1);
  return polygon;
}
function subtractPolygon(polygon, clip) {
  const outside = [];
  for (let i = 0; i < clip.length && polygon.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length], piece = halfPlane(polygon, a, b, -1);
    if (piece.length) outside.push(piece);
    polygon = halfPlane(polygon, a, b, 1);
  }
  return outside;
}
// Disjoint vector regions reproduce linear intensity addition exactly.
export function additiveRegions(squares) {
  let regions = [];
  for (const square of squares) {
    if (!(square.weight > 0)) continue;
    let remaining = [square.polygon]; const next = [];
    for (const region of regions) {
      const intersection = intersectPolygon(region.polygon, square.polygon);
      if (intersection.length) {
        next.push(...subtractPolygon(region.polygon, square.polygon).map(polygon => ({ polygon, weight: region.weight })));
        next.push({ polygon: intersection, weight: region.weight + square.weight });
        remaining = remaining.flatMap(polygon => subtractPolygon(polygon, region.polygon));
      } else next.push(region);
    }
    next.push(...remaining.map(polygon => ({ polygon, weight: square.weight })));
    regions = next;
  }
  return regions;
}
