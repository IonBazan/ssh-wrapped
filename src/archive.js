// Unpacks whatever the user drops into the browser version: plain logs, .gz,
// .zip, .tar, .tar.gz/.tgz, nested any way. Only uses web standard APIs
// (Blob, DecompressionStream, TextDecoder), so it runs in browsers and in Node 22.

import { logKind, sortLogPaths } from './logfiles.js';

const MAX_TOTAL = 2 * 1024 ** 3; // stop before a zip bomb eats the tab
const MAX_DEPTH = 4;

/**
 * inputs: [{ path, data: Blob | Uint8Array, mtime }]
 * Returns [{ path, bytes, mtime }] with every archive and .gz expanded.
 */
export async function expandInputs(inputs, onProgress) {
  const out = [];
  const state = { total: 0 };
  for (const input of inputs) {
    onProgress?.(input.path);
    const bytes = input.data instanceof Uint8Array ? input.data : new Uint8Array(await input.data.arrayBuffer());
    await expand({ path: input.path, bytes, mtime: input.mtime }, out, 0, state);
  }
  return out;
}

async function expand(entry, out, depth, state) {
  const skip = (reason) => out.push({ path: entry.path, bytes: new Uint8Array(), mtime: entry.mtime, skipped: reason });
  const children = async (list) => {
    for (const e of list) {
      const child = { ...e, path: join(entry.path, e.path) };
      if (e.skipped) out.push(child);
      else await expand(child, out, depth + 1, state);
    }
  };
  let { bytes } = entry;

  if (depth > MAX_DEPTH) return skip('nested too deep');
  if (isGzip(bytes)) {
    try {
      bytes = await inflate(bytes, 'gzip');
    } catch (e) {
      return skip(`could not decompress (${e.message})`);
    }
    count(state, bytes.length);
    if (isTar(bytes)) return children(parseTar(bytes));
    // Keep the .gz name: rotated logs are recognised and ordered by it.
    return expand({ ...entry, bytes }, out, depth + 1, state);
  }
  if (isZip(bytes)) return children(await parseZip(bytes, state));
  if (isTar(bytes)) return children(parseTar(bytes));
  out.push(entry);
}

function count(state, n) {
  state.total += n;
  if (state.total > MAX_TOTAL) throw new Error('That is more than 2 GB of logs once unpacked. Try a smaller time frame or fewer files.');
}

const join = (outer, inner) => `${outer.replace(/\.(zip|tgz|tar\.gz|tar)$/i, '')}/${inner}`.replace(/\/+/g, '/');

const isGzip = (b) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;
const isZip = (b) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5) && (b[3] === 4 || b[3] === 6);
const isTar = (b) =>
  b.length >= 512 && b[257] === 0x75 && b[258] === 0x73 && b[259] === 0x74 && b[260] === 0x61 && b[261] === 0x72; // "ustar"

async function inflate(bytes, format) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------- zip ----------

async function parseZip(b, state) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Broken zip file (no central directory)');
  let entries = dv.getUint16(eocd + 10, true);
  let cdOffset = dv.getUint32(eocd + 16, true);
  if ((cdOffset === 0xffffffff || entries === 0xffff) && eocd >= 20 && dv.getUint32(eocd - 20, true) === 0x07064b50) {
    const z64 = Number(dv.getBigUint64(eocd - 12, true));
    entries = Number(dv.getBigUint64(z64 + 32, true));
    cdOffset = Number(dv.getBigUint64(z64 + 48, true));
  }

  const out = [];
  let p = cdOffset;
  for (let n = 0; n < entries; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Broken zip file (bad central directory entry)');
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const time = dv.getUint16(p + 12, true);
    const date = dv.getUint16(p + 14, true);
    let compSize = dv.getUint32(p + 20, true);
    let size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    let local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen));
    // zip64 sizes live in an extra field
    let x = p + 46 + nameLen;
    const xEnd = x + extraLen;
    while (x + 4 <= xEnd) {
      const id = dv.getUint16(x, true);
      const len = dv.getUint16(x + 2, true);
      if (id === 1) {
        let q = x + 4;
        if (size === 0xffffffff) { size = Number(dv.getBigUint64(q, true)); q += 8; }
        if (compSize === 0xffffffff) { compSize = Number(dv.getBigUint64(q, true)); q += 8; }
        if (local === 0xffffffff) { local = Number(dv.getBigUint64(q, true)); }
      }
      x += 4 + len;
    }
    p = xEnd + commentLen;

    const base = name.split('/').pop();
    if (name.endsWith('/') || name.startsWith('__MACOSX/') || base.startsWith('._') || base === '.DS_Store') continue;
    const mtime = Date.UTC(((date >> 9) & 127) + 1980, ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2);
    if (flags & 1) { out.push({ path: name, bytes: new Uint8Array(), mtime, skipped: 'encrypted' }); continue; }

    const lNameLen = dv.getUint16(local + 26, true);
    const lExtraLen = dv.getUint16(local + 28, true);
    const start = local + 30 + lNameLen + lExtraLen;
    const raw = b.subarray(start, start + compSize);
    let bytes;
    if (method === 0) bytes = raw;
    else if (method === 8) {
      count(state, size);
      bytes = await inflate(raw, 'deflate-raw');
    } else {
      out.push({ path: name, bytes: new Uint8Array(), mtime, skipped: `unsupported compression (method ${method})` });
      continue;
    }
    out.push({ path: name, bytes, mtime });
  }
  return out;
}

// ---------- tar ----------

function parseTar(b) {
  const out = [];
  const td = new TextDecoder();
  const str = (o, n) => {
    let end = o;
    while (end < o + n && b[end]) end++;
    return td.decode(b.subarray(o, end));
  };
  const num = (o, n) => {
    if (b[o] & 0x80) { // base-256, used for big files
      let v = 0;
      for (let i = o + 1; i < o + n; i++) v = v * 256 + b[i];
      return v;
    }
    return parseInt(str(o, n).trim() || '0', 8);
  };
  let p = 0;
  let longName = null;
  let pax = {};
  while (p + 512 <= b.length) {
    if (b[p] === 0) break; // end of archive
    const size = num(p + 124, 12);
    const type = String.fromCharCode(b[p + 156] || 48);
    let name = str(p, 100);
    const prefix = b[p + 257] === 0x75 ? str(p + 345, 155) : '';
    if (prefix) name = `${prefix}/${name}`;
    const mtime = num(p + 136, 12) * 1000;
    const dataStart = p + 512;
    const data = b.subarray(dataStart, dataStart + size);
    p = dataStart + Math.ceil(size / 512) * 512;

    if (type === 'L') { longName = str(dataStart, size); continue; }
    if (type === 'x') { pax = parsePax(td.decode(data)); continue; }
    if (type === 'g') continue;
    if (type === '0' || type === '7') {
      const path = pax.path || longName || name;
      const base = path.split('/').pop();
      if (!base.startsWith('._')) {
        out.push({ path: path.replace(/^\.?\//, ''), bytes: data, mtime: pax.mtime ? Math.round(+pax.mtime * 1000) : mtime });
      }
    }
    longName = null;
    pax = {};
  }
  return out;
}

function parsePax(s) {
  const out = {};
  for (const line of s.split('\n')) {
    const m = /^\d+ ([^=]+)=(.*)$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

// ---------- picking the logs ----------

function looksBinary(bytes) {
  const n = Math.min(bytes.length, 8192);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
  return false;
}

function sniff(bytes) {
  const head = new TextDecoder().decode(bytes.subarray(0, 256 * 1024));
  if (/fail2ban\.(actions|filter|server)/.test(head)) return 'fail2ban';
  if (/\bsshd(?:-session|-auth)?\[\d+\]:/.test(head)) return 'ssh';
  return null;
}

/**
 * Decides which unpacked files to read. Files named like auth.log, secure or fail2ban.log
 * are always used. Other text files are checked for sshd lines, but only used when no
 * auth.log/secure was found, so a syslog with the same lines doesn't count them twice.
 */
export function selectLogs(entries) {
  const ssh = [];
  const fail2ban = [];
  const sniffed = [];
  const skipped = [];
  for (const e of entries) {
    if (e.skipped) { skipped.push({ path: e.path, reason: e.skipped }); continue; }
    if (!e.bytes.length) { skipped.push({ path: e.path, reason: 'empty' }); continue; }
    if (looksBinary(e.bytes)) { skipped.push({ path: e.path, reason: 'binary (journald files, wtmp and btmp are not supported)' }); continue; }
    const kind = logKind(e.path);
    if (kind === 'ssh') ssh.push(e);
    else if (kind === 'fail2ban') fail2ban.push(e);
    else {
      const s = sniff(e.bytes);
      if (s === 'fail2ban') fail2ban.push(e);
      else if (s === 'ssh') sniffed.push(e);
      else skipped.push({ path: e.path, reason: 'no sshd or fail2ban lines' });
    }
  }
  if (ssh.length) for (const e of sniffed) skipped.push({ path: e.path, reason: 'has sshd lines, but auth.log/secure is already there' });
  else ssh.push(...sniffed);
  const order = (list) => {
    const byPath = new Map(list.map((e) => [e.path, e]));
    return sortLogPaths(list.map((e) => e.path)).map((p) => byPath.get(p));
  };
  return { ssh: order(ssh), fail2ban: order(fail2ban), skipped };
}

/** Calls fn for every line, decoding in chunks so huge files don't become one giant string. */
export function forEachLine(bytes, fn) {
  const td = new TextDecoder();
  const CHUNK = 4 * 1024 * 1024;
  let rest = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const text = rest + td.decode(bytes.subarray(i, i + CHUNK), { stream: i + CHUNK < bytes.length });
    const lines = text.split('\n');
    rest = lines.pop();
    for (const l of lines) fn(l.endsWith('\r') ? l.slice(0, -1) : l);
  }
  if (rest) fn(rest);
}
