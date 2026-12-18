// A small MaxMind DB (.mmdb) reader that works on a plain Uint8Array, so the same
// code runs in Node and in the browser. Only reading is supported, which is all
// we need for country and ASN lookups.
// Format: https://maxmind.github.io/MaxMind-DB/

const MARKER = [0xab, 0xcd, 0xef, 0x4d, 0x61, 0x78, 0x4d, 0x69, 0x6e, 0x64, 0x2e, 0x63, 0x6f, 0x6d]; // \xAB\xCD\xEFMaxMind.com
const utf8 = new TextDecoder();

export class MmdbReader {
  constructor(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    this.buf = bytes;
    const metaStart = findMetadata(bytes);
    if (metaStart < 0) throw new Error('Not a MaxMind DB file (metadata marker missing)');
    this.metadata = new Decoder(bytes, metaStart).decode(metaStart).value;
    const m = this.metadata;
    this.nodeCount = m.node_count;
    this.recordSize = m.record_size;
    if (![24, 28, 32].includes(this.recordSize)) throw new Error(`Unsupported record size ${this.recordSize}`);
    this.nodeBytes = this.recordSize / 4;
    this.treeSize = this.nodeBytes * this.nodeCount;
    this.decoder = new Decoder(bytes, this.treeSize + 16);
    this.cache = new Map();
    this.ipv4Start = 0;
    if (m.ip_version === 6) {
      let node = 0;
      for (let i = 0; i < 96 && node < this.nodeCount; i++) node = this.readNode(node, 0);
      this.ipv4Start = node;
    }
  }

  readNode(node, bit) {
    const b = this.buf;
    const o = node * this.nodeBytes;
    switch (this.recordSize) {
      case 24: {
        const p = o + bit * 3;
        return (b[p] << 16) | (b[p + 1] << 8) | b[p + 2];
      }
      case 28:
        if (bit === 0) return (((b[o + 3] & 0xf0) << 20) | (b[o] << 16) | (b[o + 1] << 8) | b[o + 2]) >>> 0;
        return (((b[o + 3] & 0x0f) << 24) | (b[o + 4] << 16) | (b[o + 5] << 8) | b[o + 6]) >>> 0;
      default: {
        const p = o + bit * 4;
        return ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
      }
    }
  }

  /** Returns the record for an IP address string, or null. Throws on malformed input. */
  get(ip) {
    const bytes = parseIp(ip);
    if (!bytes) throw new Error(`Invalid IP address: ${ip}`);
    let node;
    let bits;
    if (bytes.length === 4) {
      node = this.ipv4Start;
      bits = 32;
    } else {
      if (this.metadata.ip_version === 4) return null;
      node = 0;
      bits = 128;
    }
    for (let i = 0; i < bits && node < this.nodeCount; i++) {
      const bit = (bytes[i >> 3] >> (7 - (i & 7))) & 1;
      node = this.readNode(node, bit);
    }
    if (node <= this.nodeCount) return null; // == nodeCount means "no data"; < means we ran out of bits
    const offset = node - this.nodeCount - 16;
    if (this.cache.has(offset)) return this.cache.get(offset);
    const value = this.decoder.decode(this.decoder.base + offset).value;
    this.cache.set(offset, value);
    return value;
  }
}

function findMetadata(b) {
  // The marker sits in the last 128 KiB.
  const stop = Math.max(0, b.length - 128 * 1024);
  outer: for (let i = b.length - MARKER.length; i >= stop; i--) {
    for (let j = 0; j < MARKER.length; j++) if (b[i + j] !== MARKER[j]) continue outer;
    return i + MARKER.length;
  }
  return -1;
}

class Decoder {
  constructor(buf, base) {
    this.buf = buf;
    this.base = base; // pointers are relative to this
  }

  decode(offset) {
    const b = this.buf;
    const ctrl = b[offset++];
    let type = ctrl >> 5;
    if (type === 1) {
      const ss = (ctrl >> 3) & 3;
      const v = ctrl & 7;
      let p;
      if (ss === 0) p = (v << 8) | b[offset];
      else if (ss === 1) p = ((v << 16) | (b[offset] << 8) | b[offset + 1]) + 2048;
      else if (ss === 2) p = ((v << 24) | (b[offset] << 16) | (b[offset + 1] << 8) | b[offset + 2]) + 526336;
      else p = ((b[offset] << 24) | (b[offset + 1] << 16) | (b[offset + 2] << 8) | b[offset + 3]) >>> 0;
      const next = offset + ss + 1;
      return { value: this.decode(this.base + p).value, next };
    }
    if (type === 0) type = 7 + b[offset++];
    let size = ctrl & 0x1f;
    if (size === 29) size = 29 + b[offset++];
    else if (size === 30) { size = 285 + ((b[offset] << 8) | b[offset + 1]); offset += 2; }
    else if (size === 31) { size = 65821 + ((b[offset] << 16) | (b[offset + 1] << 8) | b[offset + 2]); offset += 3; }

    switch (type) {
      case 2: return { value: utf8.decode(b.subarray(offset, offset + size)), next: offset + size };
      case 3: return { value: new DataView(b.buffer, b.byteOffset + offset, 8).getFloat64(0), next: offset + 8 };
      case 4: return { value: b.slice(offset, offset + size), next: offset + size };
      case 5: case 6: case 9: case 10: return { value: uint(b, offset, size), next: offset + size };
      case 7: {
        const out = {};
        for (let i = 0; i < size; i++) {
          const k = this.decode(offset);
          const v = this.decode(k.next);
          out[k.value] = v.value;
          offset = v.next;
        }
        return { value: out, next: offset };
      }
      case 8: {
        let n = 0;
        for (let i = 0; i < size; i++) n = (n << 8) | b[offset + i];
        if (size === 4) n |= 0;
        return { value: n, next: offset + size };
      }
      case 11: {
        const out = [];
        for (let i = 0; i < size; i++) {
          const v = this.decode(offset);
          out.push(v.value);
          offset = v.next;
        }
        return { value: out, next: offset };
      }
      case 14: return { value: size !== 0, next: offset };
      case 15: return { value: new DataView(b.buffer, b.byteOffset + offset, 4).getFloat32(0), next: offset + 4 };
      default: throw new Error(`Unknown MMDB data type ${type}`);
    }
  }
}

function uint(b, offset, size) {
  if (size <= 6) {
    let n = 0;
    for (let i = 0; i < size; i++) n = n * 256 + b[offset + i];
    return n;
  }
  let n = 0n;
  for (let i = 0; i < size; i++) n = (n << 8n) | BigInt(b[offset + i]);
  return n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n;
}

/** Parses an IPv4 or IPv6 address into 4 or 16 bytes. IPv4-mapped IPv6 becomes 4 bytes. */
export function parseIp(ip) {
  ip = String(ip).trim();
  const pct = ip.indexOf('%');
  if (pct >= 0) ip = ip.slice(0, pct);
  if (!ip.includes(':')) return parseV4(ip);

  let tail = [];
  const lastColon = ip.lastIndexOf(':');
  if (ip.slice(lastColon + 1).includes('.')) {
    const v4 = parseV4(ip.slice(lastColon + 1));
    if (!v4) return null;
    tail = [(v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]];
    ip = ip.slice(0, lastColon + 1) + '0';
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const part = (s) => (s === '' ? [] : s.split(':'));
  const head = part(halves[0]);
  const back = halves.length === 2 ? part(halves[1]) : [];
  if (tail.length) (halves.length === 2 ? back : head).pop();
  const groups = [...head, ...back].length + tail.length;
  if (groups > 8 || (halves.length === 1 && groups !== 8)) return null;
  const words = [];
  for (const g of head) words.push(hex(g));
  if (halves.length === 2) for (let i = groups; i < 8; i++) words.push(0);
  for (const g of back) words.push(hex(g));
  words.push(...tail);
  if (words.some((w) => w === null)) return null;
  const out = new Uint8Array(16);
  words.forEach((w, i) => { out[i * 2] = w >> 8; out[i * 2 + 1] = w & 255; });
  // ::ffff:a.b.c.d
  if (out.subarray(0, 10).every((x) => x === 0) && out[10] === 255 && out[11] === 255) return out.slice(12);
  return out;
}

function hex(g) {
  if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
  return parseInt(g, 16);
}

function parseV4(s) {
  const p = s.split('.');
  if (p.length !== 4) return null;
  const out = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(p[i]) || +p[i] > 255) return null;
    out[i] = +p[i];
  }
  return out;
}
