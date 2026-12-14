import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { createZipWriter, crc32, matrixCSV, matrixCSVChunks, zipDirectory } from '../dist/export-data.js';

const csvName = '001-λ/intensity.csv', imageName = '001-λ/intensity.png';
const sample = i => Math.sin(i / 9);
const matrix = matrixCSV(200, 128, sample);
const pixels = Uint8Array.from({ length: 1200 }, (_, i) => i % 256);
const entries = new Map([[csvName, Buffer.from(matrix)], [imageName, Buffer.from(pixels)],
  ['settings.iltool', Buffer.from('{"varValue":0}')], ['empty', Buffer.alloc(0)]]);

// Inspect both sets of headers and decode payloads independently of the app's importer.
function inspect(buffer, deflated) {
  const end = buffer.length - 22;
  assert.equal(buffer.readUInt32LE(end), 0x06054b50);
  assert.equal(buffer.readUInt16LE(end + 10), entries.size);
  let central = buffer.readUInt32LE(end + 16), next = 0;
  assert.equal(buffer.readUInt32LE(end + 12), end - central);
  for (const [name, expected] of entries) {
    assert.equal(buffer.readUInt32LE(central), 0x02014b50);
    const local = buffer.readUInt32LE(central + 42);
    assert.equal(local, next);
    assert.equal(buffer.readUInt32LE(local), 0x04034b50);
    const length = buffer.readUInt16LE(central + 28);
    const method = buffer.readUInt16LE(central + 10);
    const flags = buffer.readUInt16LE(central + 8);
    const packed = buffer.readUInt32LE(central + 20);
    assert.equal(method, name === csvName && deflated ? 8 : 0);
    assert.equal(flags, method ? 0x808 : 0x800);
    assert.equal(buffer.readUInt16LE(local + 6), flags);
    assert.equal(buffer.readUInt16LE(local + 8), method);
    assert.equal(buffer.readUInt16LE(local + 26), length);
    assert.equal(buffer.toString('utf8', central + 46, central + 46 + length), name);
    assert.equal(buffer.toString('utf8', local + 30, local + 30 + length), name);
    assert.equal(buffer.readUInt32LE(central + 24), expected.length);
    assert.equal(buffer.readUInt32LE(central + 16), crc32(expected));
    const start = local + 30 + length, data = buffer.subarray(start, start + packed);
    assert.deepEqual(method ? inflateRawSync(data) : data, expected);
    next = start + packed;
    if (method) {
      assert.equal(buffer.readUInt32LE(next), 0x08074b50);
      assert.deepEqual(buffer.subarray(next + 4, next + 16), buffer.subarray(central + 16, central + 28));
      next += 16;
    } else assert.deepEqual(buffer.subarray(local + 14, local + 26), buffer.subarray(central + 16, central + 28));
    central += 46 + length;
  }
  assert.equal(next, buffer.readUInt32LE(end + 16));
  assert.equal(central, end);
}

async function archive(compress, disk) {
  const chunks = [];
  let writing = false;
  const write = async bytes => {
    assert.ok(bytes instanceof Uint8Array);
    assert.equal(writing, false);
    writing = true;
    await Promise.resolve();
    chunks.push(Buffer.from(bytes));
    writing = false;
  };
  const writer = createZipWriter({ compress, write: disk ? write : undefined });
  await writer.add(csvName, matrixCSVChunks(200, 128, sample));
  if (disk) assert.ok(chunks.length > 0);
  await writer.add(imageName, new Blob([pixels]));
  await writer.add('settings.iltool', '{"varValue":0}');
  await writer.add('empty', new Uint8Array());
  const blob = await writer.close();
  await assert.rejects(writer.add('late', 'x'), /closed/);
  await assert.rejects(writer.close(), /closed/);
  if (disk) {
    assert.equal(blob, undefined);
    return Buffer.concat(chunks);
  }
  assert.equal(blob.type, 'application/zip');
  return Buffer.from(await blob.arrayBuffer());
}
let supported = false;
try { new CompressionStream('deflate-raw'); supported = true; } catch {}
for (const compress of [false, true]) {
  const download = await archive(compress, false);
  inspect(download, compress && supported);
  assert.deepEqual(await archive(compress, true), download);
}
const originalCompression = globalThis.CompressionStream;
try {
  globalThis.CompressionStream = class { constructor() { throw new TypeError('unsupported format'); } };
  inspect(await archive(true, false), false);
} finally { globalThis.CompressionStream = originalCompression; }

// A matrix can be generated a few rows at a time instead of one very large string.
let evaluated = 0;
const chunks = matrixCSVChunks(200, 128, i => { evaluated++; return sample(i); });
assert.equal(evaluated, 0);
const first = chunks.next().value;
assert.ok(evaluated > 0 && evaluated < 200 * 128);
assert.equal(first + [...chunks].join(''), matrix);
const broken = createZipWriter({ write: async () => { throw new Error('disk full'); } });
await assert.rejects(broken.add('a', 'data'), /disk full/);
await assert.rejects(broken.close(), /closed/);

// Generate only the central directory, with synthetic large offsets.
const offset = 2 ** 32 + 33, start = offset + 31;
const one = { name: Buffer.from('a'), offset, method: 0, crc: 0, packed: 0, size: 0 };
const [header, footer] = [...zipDirectory([one], start)].map(bytes => Buffer.from(bytes));
assert.equal(header.readUInt32LE(42), 0xffffffff);
assert.equal(header.readUInt16LE(30), 12);
assert.equal(header.readUInt16LE(47), 1);
assert.equal(header.readUInt16LE(49), 8);
assert.equal(header.readBigUInt64LE(51), BigInt(offset));
assert.equal(footer.readUInt32LE(0), 0x06064b50);
assert.equal(footer.readBigUInt64LE(40), BigInt(header.length));
assert.equal(footer.readBigUInt64LE(48), BigInt(start));
assert.equal(footer.readUInt32LE(56), 0x07064b50);
assert.equal(footer.readBigUInt64LE(64), BigInt(start + header.length));
assert.equal(footer.readUInt32LE(76), 0x06054b50);
assert.equal(footer.readUInt32LE(92), 0xffffffff);
let countEnd;
for (const bytes of zipDirectory(Array(65536).fill({ ...one, offset: 0 }), 31 * 65536)) countEnd = bytes;
const counts = Buffer.from(countEnd);
assert.equal(counts.readBigUInt64LE(24), 65536n);
assert.equal(counts.readBigUInt64LE(32), 65536n);
assert.equal(counts.readUInt16LE(84), 65535);
assert.equal(counts.readUInt16LE(86), 65535);
console.log('Passed: incremental CSV, ZIP streaming and Blob parity, DEFLATE fallback, disk failure, UTF-8, CRC and ZIP64.');
