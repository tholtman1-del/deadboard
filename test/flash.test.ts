// Flash images (src/device/flash.ts): MD5 agrees with Node's, CRC-32 with its published check values
// and zlib's chaining rule, and the ESP-IDF formats (partition table, NVS, app image) read back what
// was written, with their checksums found good, and found bad after a byte changes.
import { appImage, buildFlash, crc32, md5, nvsBin, parseNvs, parsePartitionTable, partitionTableBin, partitionLogLines, readAppHeader, sizeText, type Partition } from '../src/device/flash';

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }

// node:crypto without Node's type definitions (the project has none), like the other tests
interface Crypto { createHash(a: string): { update(d: Uint8Array): { digest(e: 'hex'): string } } }
const cryptoName = 'node:crypto';
const { createHash } = (await import(/* @vite-ignore */ cryptoName)) as Crypto;
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const te = new TextEncoder();

// ---- checksums ----
for (const s of ['', 'abc', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(64), 'q'.repeat(1000)]) {
  const d = te.encode(s);
  assert(hex(md5(d)) === createHash('md5').update(d).digest('hex'), `md5 of ${d.length} bytes`);
}
// CRC-32 (IEEE): published check values (not Node's zlib.crc32: on the CI's Node 22 it disagreed with Node 26)
assert(crc32(new Uint8Array()) === 0 && crc32(te.encode('123456789')) === 0xcbf43926 && crc32(te.encode('The quick brown fox jumps over the lazy dog')) === 0x414fa339, 'crc32 check values');
// zlib's rule for a starting value: continuing from the CRC of a gives the CRC of a + b (NVS seeds with 0xFFFFFFFF)
const ab = te.encode('hello, flash'), a8 = ab.subarray(0, 5), b8 = ab.subarray(5);
assert(crc32(b8, crc32(a8)) === crc32(ab) && crc32(new Uint8Array(), 0xffffffff) === 0xffffffff, 'crc32 continues from a starting value as zlib does');

// ---- partition table ----
const parts: Partition[] = [
  { name: 'nvs', type: 'data', subtype: 'nvs', offset: 0x9000, size: 0x6000 },
  { name: 'phy_init', type: 'data', subtype: 'phy', offset: 0xf000, size: 0x1000 },
  { name: 'factory', type: 'app', subtype: 'factory', offset: 0x10000, size: 0x100000 },
];
const tbin = partitionTableBin(parts);
assert(tbin.length === 0xc00 && tbin[0] === 0xaa && tbin[1] === 0x50 && tbin[96] === 0xeb && tbin[97] === 0xeb, 'table: magic, MD5 entry after 3 entries');
const t = parsePartitionTable(tbin);
assert(t.md5ok === true && JSON.stringify(t.parts.map((p) => [p.name, p.type, p.subtype, p.offset, p.size])) === JSON.stringify(parts.map((p) => [p.name, p.type, p.subtype, p.offset, p.size])), 'table reads back');
const bad = tbin.slice(); bad[4] ^= 1;
assert(parsePartitionTable(bad).md5ok === false, 'a changed byte breaks the MD5');
assert(parsePartitionTable(new Uint8Array(0xc00).fill(0)).error, 'not a table: magic error');
assert(sizeText(0x6000) === '24K' && sizeText(0x100000) === '1M' && sizeText(0x1001) === '0x1001', 'sizes as gen_esp32part.py prints them');
assert(partitionLogLines(parts)[2].includes(' 0 nvs              WiFi data        01 02 00009000 00006000'), 'boot log line format');

// ---- NVS ----
const nvs = parseNvs(nvsBin({ wifi: { ssid: { str: 'HomeNet' }, pass: { str: 'p'.repeat(70) } }, cloud: { port: { u32: 8883 }, on: { u8: 1 } } }, 0x6000));
assert(nvs.pages.length === 1 && nvs.pages[0].state === 'Active' && nvs.pages[0].crcOk && nvs.pages[0].version === 2, 'one active v2 page, header CRC good');
const val = (ns: string, k: string) => nvs.entries.find((e) => e.ns === ns && e.key === k);
assert(val('wifi', 'ssid')?.value === 'HomeNet' && val('wifi', 'pass')?.value === 'p'.repeat(70) && val('cloud', 'port')?.value === 8883 && val('cloud', 'on')?.value === 1, 'values read back (a string spanning entries too)');
assert(nvs.entries.every((e) => e.crcOk), 'every entry CRC good');
const nbin = nvsBin({ a: { k: { str: 'value' } } }, 0x2000);
nbin[64 + 32 + 32] ^= 1; // the string's first byte
assert(parseNvs(nbin).entries.find((e) => e.key === 'k')?.crcOk === false, 'a changed string byte fails its data CRC');
const many = Object.fromEntries(Array.from({ length: 140 }, (_, i) => [`k${i}`, { u8: i }]));
const two = parseNvs(nvsBin({ big: many }, 0x3000));
assert(two.pages.length === 2 && two.entries.filter((e) => e.ns === 'big').length === 140, 'entries continue on the next page');

// ---- app image ----
const img = appImage({ project: 'plug', version: '2.4.2', idf: 'v5.1.2', date: 'Mar 14 2025', time: '10:12:41', strings: ['hello world'], size: 0x20000, seed: 1 });
const h = readAppHeader(img)!;
assert(h && h.chipId === 5 && h.segments.length === 3 && h.segments[0].addr === 0x3c000020, 'header: ESP32-C3, three segments, DROM first');
assert(h.project === 'plug' && h.version === '2.4.2' && h.idf === 'v5.1.2' && h.date === 'Mar 14 2025' && h.checksumOk, 'app description and checksum');
assert((img.length) % 16 === 0, 'image padded to 16 bytes with the checksum last');
const img2 = img.slice(); img2[200] ^= 0xff;
assert(readAppHeader(img2)!.checksumOk === false, 'a changed byte breaks the checksum');
assert(readAppHeader(new Uint8Array(64).fill(0xff)) === null, 'erased flash is no image');

// ---- the whole flash ----
const flash = buildFlash({ size: 0x400000, jedec: { manufacturer: 0x20, device: 0x4016 }, regions: [
  { at: 0x0, bootloader: { size: 0x5000, strings: ['ESP-IDF v5.1.2 2nd stage bootloader'] } },
  { at: 0x8000, partitionTable: parts },
  { at: 0x9000, nvs: { wifi: { ssid: { str: 'HomeNet' } } }, size: 0x6000 },
  { at: 0x10000, app: { project: 'plug', version: '2.4.2', idf: 'v5.1.2', date: 'Mar 14 2025', time: '10:12:41', strings: [], size: 0x8000, seed: 3 } },
] });
assert(flash.length === 0x400000 && flash[0] === 0xe9 && flash[0x8000] === 0xaa && flash[0x3fffff] === 0xff, 'regions in place, erased flash reads 0xFF');
assert(parsePartitionTable(flash.subarray(0x8000, 0x8c00)).md5ok && readAppHeader(flash.subarray(0x10000, 0x110000))!.checksumOk, 'table and app read from the whole image');

console.log('flash: all tests passed');
