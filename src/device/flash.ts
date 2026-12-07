// A chip's flash as bytes, built from a readable description (scenario data): the ESP-IDF
// partition table, NVS key-value partitions and application images, in the binary formats
// Espressif documents, so that the laptop's tools read them the way the real tools do.
//
// Formats (ESP-IDF v5.1 documentation):
// - Partition table: "Partition Tables" (32-byte entries, magic 0xAA50, an MD5 entry 0xEBEB, at
//   0x8000 by default, at most 0xC00 bytes).
// - NVS: "NVS Partition Internals"/"NVS internals" (4096-byte pages: 32-byte header, 32-byte entry
//   state bitmap, 126 entries of 32 bytes; CRC32 as zlib's crc32(data, 0xFFFFFFFF)).
// - App image: "App Image Format" (esp_image_header_t, segments, checksum; esp_app_desc_t at the
//   start of the first DROM segment, magic 0xABCD5432).
// The code bytes inside the images are filler (not instructions): only the layout, the headers
// and the strings are real-format. Nothing here comes from a real product's firmware.

// ---- checksums ----

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 like zlib's `crc32(data, value)`: `value` is a previous CRC (0 for a fresh one). */
export function crc32(data: Uint8Array, value = 0): number {
  let c = ~value >>> 0;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

/** MD5 (RFC 1321) of `data`, 16 bytes. */
export function md5(data: Uint8Array): Uint8Array {
  const s = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  const len = data.length;
  const padded = new Uint8Array(((len + 8) >> 6) * 64 + 64);
  padded.set(data);
  padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, (len * 8) >>> 0, true);
  dv.setUint32(padded.length - 4, Math.floor(len / 0x20000000), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let off = 0; off < padded.length; off += 64) {
    const M = Array.from({ length: 16 }, (_, i) => dv.getUint32(off + i * 4, true));
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((F << s[i]) | (F >>> (32 - s[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((w, i) => ov.setUint32(i * 4, w, true));
  return out;
}

const ascii = (s: string) => new TextEncoder().encode(s);
const hex = (n: number, w = 0) => '0x' + n.toString(16).padStart(w, '0');

/** A deterministic pseudo-random sequence (mulberry32), for filler bytes. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Filler that looks like compiled code to `strings` and an entropy view: 16-bit words whose high
 * byte comes from a small set (as instruction opcodes do), so printable runs are rare and the
 * entropy is near 6 bits per byte rather than the 8 of random or encrypted data.
 */
function codeFiller(n: number, seed: number): Uint8Array {
  const r = rng(seed), out = new Uint8Array(n);
  const hi = [0x00, 0x01, 0x05, 0x11, 0x41, 0x85, 0x8a, 0x95, 0xc1, 0xc4, 0xe0, 0xe4, 0xf5, 0xff, 0x40, 0x46];
  for (let i = 0; i < n; i += 2) {
    out[i] = Math.floor(r() * 256);
    if (i + 1 < n) out[i + 1] = hi[Math.floor(r() * hi.length)];
  }
  return out;
}

// ---- partition table ----

export const PART_TYPES: Record<string, number> = { app: 0x00, data: 0x01 };
export const PART_SUBTYPES: Record<string, Record<string, number>> = {
  app: { factory: 0x00, ota_0: 0x10, ota_1: 0x11, test: 0x20 },
  data: { ota: 0x00, phy: 0x01, nvs: 0x02, coredump: 0x03, nvs_keys: 0x04, efuse: 0x05, undefined: 0x06, fat: 0x81, spiffs: 0x82 },
};

export interface Partition { name: string; type: 'app' | 'data'; subtype: string; offset: number; size: number; encrypted?: boolean }

/** The binary partition table (0xC00 bytes, 0xFF-padded), with the MD5 entry gen_esp32part.py writes. */
export function partitionTableBin(parts: Partition[]): Uint8Array {
  const out = new Uint8Array(0xc00).fill(0xff);
  const dv = new DataView(out.buffer);
  parts.forEach((p, i) => {
    const o = i * 32;
    out[o] = 0xaa; out[o + 1] = 0x50;
    out[o + 2] = PART_TYPES[p.type];
    out[o + 3] = PART_SUBTYPES[p.type][p.subtype];
    dv.setUint32(o + 4, p.offset, true);
    dv.setUint32(o + 8, p.size, true);
    out.fill(0, o + 12, o + 28);
    out.set(ascii(p.name).slice(0, 16), o + 12);
    dv.setUint32(o + 28, p.encrypted ? 1 : 0, true);
  });
  const o = parts.length * 32;
  out[o] = 0xeb; out[o + 1] = 0xeb;
  out.set(md5(out.slice(0, o)), o + 16);
  return out;
}

export interface ParsedTable { parts: Partition[]; md5ok: boolean | null; error?: string }

/** Reads a binary partition table, as gen_esp32part.py does (stops at the MD5 entry or 0xFF). */
export function parsePartitionTable(bin: Uint8Array): ParsedTable {
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const parts: Partition[] = [];
  let md5ok: boolean | null = null;
  for (let o = 0; o + 32 <= bin.length; o += 32) {
    if (bin[o] === 0xff && bin[o + 1] === 0xff) break;
    if (bin[o] === 0xeb && bin[o + 1] === 0xeb) {
      const want = md5(bin.slice(0, o)), got = bin.slice(o + 16, o + 32);
      md5ok = want.every((b, i) => b === got[i]);
      break;
    }
    if (bin[o] !== 0xaa || bin[o + 1] !== 0x50) return { parts, md5ok, error: `Invalid magic bytes (${hex(bin[o], 2)} ${hex(bin[o + 1], 2)}) for partition definition` };
    const type = Object.keys(PART_TYPES).find((k) => PART_TYPES[k] === bin[o + 2]) as Partition['type'] | undefined;
    const subs = type ? PART_SUBTYPES[type] : {};
    const subtype = Object.keys(subs).find((k) => subs[k] === bin[o + 3]) ?? hex(bin[o + 3], 2);
    const nameBytes = bin.slice(o + 12, o + 28);
    const end = nameBytes.indexOf(0);
    const name = new TextDecoder().decode(nameBytes.slice(0, end < 0 ? 16 : end));
    parts.push({ name, type: type ?? 'data', subtype, offset: dv.getUint32(o + 4, true), size: dv.getUint32(o + 8, true), encrypted: (dv.getUint32(o + 28, true) & 1) === 1 });
  }
  return { parts, md5ok };
}

/** A size as gen_esp32part.py prints it (24K, 1M). */
export function sizeText(n: number): string {
  if (n % 0x100000 === 0) return `${n / 0x100000}M`;
  if (n % 0x400 === 0) return `${n / 0x400}K`;
  return hex(n);
}

// ---- NVS ----

export type NvsValue = { u8: number } | { u32: number } | { str: string };

/** One NVS partition's contents: namespace → key → value, in write order. */
export type NvsData = Record<string, Record<string, NvsValue>>;

const NVS = { page: 4096, entries: 126, U8: 0x01, U32: 0x04, STR: 0x21, ACTIVE: 0xfffffffe, VERSION2: 0xfe };

function entryCrc(e: Uint8Array): number {
  const b = new Uint8Array(28);
  b.set(e.subarray(0, 4), 0);
  b.set(e.subarray(8, 32), 4);
  return crc32(b, 0xffffffff);
}

/** An NVS partition of `size` bytes holding `data` (all on the first pages, in order). */
export function nvsBin(data: NvsData, size: number): Uint8Array {
  const out = new Uint8Array(size).fill(0xff);
  type Item = { ns: number; type: number; key: string; data: Uint8Array; payload?: Uint8Array };
  const items: Item[] = [];
  let nsIndex = 0;
  for (const [ns, keys] of Object.entries(data)) {
    nsIndex++;
    const d = new Uint8Array(8).fill(0xff); d[0] = nsIndex;
    items.push({ ns: 0, type: NVS.U8, key: ns, data: d });
    for (const [key, v] of Object.entries(keys)) {
      const d = new Uint8Array(8).fill(0xff);
      const dv = new DataView(d.buffer);
      if ('u8' in v) { d[0] = v.u8; items.push({ ns: nsIndex, type: NVS.U8, key, data: d }); }
      else if ('u32' in v) { dv.setUint32(0, v.u32, true); items.push({ ns: nsIndex, type: NVS.U32, key, data: d }); }
      else {
        const bytes = new Uint8Array([...ascii(v.str), 0]);
        dv.setUint16(0, bytes.length, true);
        dv.setUint16(2, 0xffff, true);
        dv.setUint32(4, crc32(bytes, 0xffffffff), true);
        items.push({ ns: nsIndex, type: NVS.STR, key, data: d, payload: bytes });
      }
    }
  }
  let page = 0, slot = 0;
  const pageStart = (p: number) => p * NVS.page;
  const header = (p: number) => {
    const o = pageStart(p), dv = new DataView(out.buffer, o, 32);
    dv.setUint32(0, NVS.ACTIVE, true);
    dv.setUint32(4, p, true);
    out[o + 8] = NVS.VERSION2;
    dv.setUint32(28, crc32(out.slice(o + 4, o + 28), 0xffffffff), true);
  };
  header(0);
  const mark = (p: number, i: number) => { const b = pageStart(p) + 32 + (i >> 2); out[b] &= ~(1 << ((i % 4) * 2)) & 0xff; }; // 0b11 → 0b10 written
  for (const it of items) {
    const span = 1 + (it.payload ? Math.ceil(it.payload.length / 32) : 0);
    if (slot + span > NVS.entries) { page++; slot = 0; header(page); }
    const o = pageStart(page) + 64 + slot * 32;
    const e = new Uint8Array(32).fill(0xff);
    e[0] = it.ns; e[1] = it.type; e[2] = span; e[3] = 0xff;
    e.fill(0, 8, 24); e.set(ascii(it.key).slice(0, 15), 8);
    e.set(it.data, 24);
    new DataView(e.buffer).setUint32(4, entryCrc(e), true);
    out.set(e, o);
    if (it.payload) out.set(it.payload, o + 32);
    for (let i = 0; i < span; i++) mark(page, slot + i);
    slot += span;
  }
  return out;
}

export interface NvsRead {
  pages: { index: number; state: string; seq: number; version: number; crcOk: boolean }[];
  /** Entries in order: namespace (by name, '' for the namespace table), key, type, value. */
  entries: { ns: string; key: string; type: string; value: string | number; crcOk: boolean }[];
}

/** Reads an NVS partition the way ESP-IDF's nvs_tool.py does (written entries only). */
export function parseNvs(bin: Uint8Array): NvsRead {
  const res: NvsRead = { pages: [], entries: [] };
  const names = new Map<number, string>();
  const STATES: Record<number, string> = { 0xffffffff: 'Empty', 0xfffffffe: 'Active', 0xfffffffc: 'Full', 0xfffffff8: 'Freeing', 0xfffffff0: 'Corrupt' };
  for (let p = 0; (p + 1) * NVS.page <= bin.length; p++) {
    const o = p * NVS.page, dv = new DataView(bin.buffer, bin.byteOffset + o, NVS.page);
    const state = STATES[dv.getUint32(0, true)] ?? 'Invalid';
    if (state === 'Empty') continue;
    const crcOk = dv.getUint32(28, true) === crc32(bin.slice(o + 4, o + 28), 0xffffffff);
    res.pages.push({ index: p, state, seq: dv.getUint32(4, true), version: bin[o + 8] === NVS.VERSION2 ? 2 : 1, crcOk });
    for (let i = 0; i < NVS.entries; i++) {
      const st = (bin[o + 32 + (i >> 2)] >> ((i % 4) * 2)) & 3;
      if (st !== 0b10) continue;
      const e = bin.slice(o + 64 + i * 32, o + 96 + i * 32);
      const edv = new DataView(e.buffer);
      const kEnd = e.subarray(8, 24).indexOf(0);
      const key = new TextDecoder().decode(e.subarray(8, 8 + (kEnd < 0 ? 16 : kEnd)));
      const ok = edv.getUint32(4, true) === entryCrc(e);
      const ns = e[0] === 0 ? '' : names.get(e[0]) ?? `#${e[0]}`;
      if (e[1] === NVS.U8) {
        if (e[0] === 0) names.set(e[24], key);
        res.entries.push({ ns, key, type: 'uint8_t', value: e[24], crcOk: ok });
      } else if (e[1] === NVS.U32) {
        res.entries.push({ ns, key, type: 'uint32_t', value: edv.getUint32(24, true), crcOk: ok });
      } else if (e[1] === NVS.STR) {
        const n = edv.getUint16(24, true);
        const s = bin.slice(o + 96 + i * 32, o + 96 + i * 32 + n);
        const z = s.indexOf(0);
        res.entries.push({ ns, key, type: 'string', value: new TextDecoder().decode(s.slice(0, z < 0 ? n : z)), crcOk: ok && edv.getUint32(28, true) === crc32(s, 0xffffffff) });
        i += e[2] - 1;
      } else {
        res.entries.push({ ns, key, type: hex(e[1], 2), value: '', crcOk: ok });
        i += Math.max(0, e[2] - 1);
      }
    }
  }
  return res;
}

// ---- application image ----

export interface AppSpec {
  project: string;
  version: string;
  idf: string;
  date: string;
  time: string;
  /** Read-only strings the program holds (log formats, URLs, paths… and its mistakes). */
  strings: string[];
  /** Total image size (bytes, before the partition's 0xFF tail). */
  size: number;
  seed: number;
}

/** ESP32-C3 chip id in the image header (esp_chip_id_t). */
const CHIP_ID_ESP32C3 = 0x0005;

/** An ESP-IDF application image: header, a DROM segment (app description + strings), code segments, checksum. */
export function appImage(a: AppSpec): Uint8Array {
  const desc = new Uint8Array(256).fill(0);
  const ddv = new DataView(desc.buffer);
  ddv.setUint32(0, 0xabcd5432, true);
  const put = (s: string, at: number, n: number) => desc.set(ascii(s).slice(0, n - 1), at);
  put(a.version, 16, 32); put(a.project, 48, 32); put(a.time, 80, 16); put(a.date, 96, 16); put(a.idf, 112, 32);
  desc.set(codeFiller(32, a.seed + 7).map((b) => b), 144); // app_elf_sha256 (filler)
  const rodata = ascii(a.strings.join('\0') + '\0');
  const drom = new Uint8Array(desc.length + rodata.length + ((4 - ((desc.length + rodata.length) % 4)) % 4));
  drom.set(desc); drom.set(rodata, desc.length);
  const headerLen = 24, segHdr = 8;
  const rest = Math.max(0x1000, a.size - headerLen - 3 * segHdr - drom.length - 16);
  const iram = codeFiller(Math.floor(rest * 0.2) & ~3, a.seed + 1);
  const irom = codeFiller((rest - iram.length) & ~3, a.seed + 2);
  const segs: [number, Uint8Array][] = [[0x3c000020, drom], [0x40380000, iram], [0x42000020, irom]];
  const body = headerLen + segs.reduce((n, [, d]) => n + segHdr + d.length, 0);
  const total = body + (16 - ((body + 1) % 16)) % 16 + 1;
  const out = new Uint8Array(total).fill(0);
  const dv = new DataView(out.buffer);
  out[0] = 0xe9; out[1] = segs.length; out[2] = 0x02; /* DIO */ out[3] = 0x2f; /* 4 MB, 80 MHz */
  dv.setUint32(4, 0x40380080, true);
  out[8] = 0xee; dv.setUint16(12, CHIP_ID_ESP32C3, true); dv.setUint16(15, 3, true); dv.setUint16(17, 199, true);
  let o = headerLen, sum = 0xef;
  for (const [addr, d] of segs) {
    dv.setUint32(o, addr, true); dv.setUint32(o + 4, d.length, true);
    out.set(d, o + segHdr);
    for (const b of d) sum ^= b;
    o += segHdr + d.length;
  }
  out[total - 1] = sum;
  return out;
}

export interface AppHeader { magicOk: boolean; segments: { addr: number; len: number }[]; chipId: number; version: string; project: string; idf: string; date: string; time: string; checksumOk: boolean }

/** Reads an app image's header and description (what `esptool.py image_info` shows). */
export function readAppHeader(img: Uint8Array): AppHeader | null {
  if (img.length < 36 || img[0] !== 0xe9) return null;
  const dv = new DataView(img.buffer, img.byteOffset, img.byteLength);
  const n = img[1];
  const segments: AppHeader['segments'] = [];
  let o = 24, sum = 0xef;
  for (let i = 0; i < n && o + 8 <= img.length; i++) {
    const addr = dv.getUint32(o, true), len = dv.getUint32(o + 4, true);
    segments.push({ addr, len });
    for (let j = o + 8; j < Math.min(img.length, o + 8 + len); j++) sum ^= img[j];
    o += 8 + len;
  }
  const end = o + (16 - ((o + 1) % 16)) % 16;
  const str = (at: number, len: number) => { const s = img.slice(24 + 8 + at, 24 + 8 + at + len); const z = s.indexOf(0); return new TextDecoder().decode(s.slice(0, z < 0 ? len : z)); };
  const descOk = dv.getUint32(32, true) === 0xabcd5432;
  return {
    magicOk: true, segments, chipId: dv.getUint16(12, true),
    version: descOk ? str(16, 32) : '', project: descOk ? str(48, 32) : '', time: descOk ? str(80, 16) : '', date: descOk ? str(96, 16) : '', idf: descOk ? str(112, 32) : '',
    checksumOk: end < img.length && img[end] === (sum & 0xff),
  };
}

// ---- the whole chip ----

export type FlashRegion =
  | { at: number; bootloader: { size: number; strings: string[] } }
  | { at: number; partitionTable: Partition[] }
  | { at: number; nvs: NvsData; size: number }
  | { at: number; app: AppSpec };

export interface FlashSpec {
  /** Bytes (4 MB on the ESP32-C3-MINI-1's in-package flash). */
  size: number;
  /** JEDEC ID the chip answers (manufacturer, device), as esptool flash_id prints them. */
  jedec: { manufacturer: number; device: number };
  regions: FlashRegion[];
}

/** The flash's bytes (erased flash reads 0xFF). */
export function buildFlash(f: FlashSpec): Uint8Array {
  const out = new Uint8Array(f.size).fill(0xff);
  for (const r of f.regions) {
    let bytes: Uint8Array;
    if ('bootloader' in r) {
      const strs = ascii(r.bootloader.strings.join('\0') + '\0');
      bytes = codeFiller(r.bootloader.size, 99);
      bytes[0] = 0xe9; bytes[1] = 3; bytes[2] = 0x02; bytes[3] = 0x2f;
      bytes.set(strs, Math.min(r.bootloader.size - strs.length, 0x3000));
    } else if ('partitionTable' in r) bytes = partitionTableBin(r.partitionTable);
    else if ('nvs' in r) bytes = nvsBin(r.nvs, r.size);
    else bytes = appImage(r.app);
    out.set(bytes.subarray(0, Math.max(0, f.size - r.at)), r.at);
  }
  return out;
}

/** The second-stage bootloader's partition listing, as ESP-IDF prints it at boot. */
export function partitionLogLines(parts: Partition[], t0 = 50): string[] {
  const usage = (p: Partition) => p.type === 'app' ? (p.subtype === 'factory' ? 'factory app' : `OTA app`) : p.subtype === 'nvs' ? 'WiFi data' : p.subtype === 'phy' ? 'RF data' : p.subtype === 'ota' ? 'OTA data' : 'Unknown data';
  const lines = [`I (${t0}) boot: Partition Table:`, `I (${t0 + 3}) boot: ## Label            Usage          Type ST Offset   Length`];
  parts.forEach((p, i) => lines.push(`I (${t0 + 11 + i * 7}) boot: ${String(i).padStart(2)} ${p.name.padEnd(16)} ${usage(p).padEnd(16)} ${PART_TYPES[p.type].toString(16).padStart(2, '0')} ${PART_SUBTYPES[p.type][p.subtype].toString(16).padStart(2, '0')} ${p.offset.toString(16).padStart(8, '0')} ${p.size.toString(16).padStart(8, '0')}`));
  return lines;
}
