#!/usr/bin/env node
// Fetches the latest DB-IP Lite country and ASN databases from the ip-location-db
// releases on GitHub, checks them against the published SHA-256 sums and stores
// them gzipped in geo/. Run by hand or by the monthly workflow.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MmdbReader } from '../src/mmdb.js';

const BASE = 'https://github.com/sapics/ip-location-db/releases/download';
const FILES = ['dbip-country-ipv4', 'dbip-country-ipv6', 'dbip-asn-ipv4', 'dbip-asn-ipv6'];
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../geo');

async function get(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

const manifest = {};
let changed = false;
for (const name of FILES) {
  const file = `${name}.mmdb`;
  const [body, sum] = await Promise.all([get(`${BASE}/latest/${file}`), get(`${BASE}/checksum/${file}.sha256`)]);
  const expected = sum.toString().trim().split(/\s+/)[0].toLowerCase();
  const actual = crypto.createHash('sha256').update(body).digest('hex');
  if (expected !== actual) throw new Error(`${file}: checksum mismatch (expected ${expected}, got ${actual})`);
  const meta = new MmdbReader(body).metadata; // also proves the file parses
  const built = new Date(meta.build_epoch * 1000).toISOString().slice(0, 10);
  manifest[name] = { built, sha256: actual, size: body.length };

  const out = path.join(dir, `${file}.gz`);
  const prev = fs.existsSync(out) ? crypto.createHash('sha256').update(zlib.gunzipSync(fs.readFileSync(out))).digest('hex') : null;
  if (prev === actual) {
    console.log(`${file}: unchanged (${built})`);
    continue;
  }
  fs.writeFileSync(out, zlib.gzipSync(body, { level: 9 }));
  changed = true;
  console.log(`${file}: updated, built ${built}`);
}
if (changed || !fs.existsSync(path.join(dir, 'manifest.json'))) {
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}
console.log(changed ? 'Databases updated.' : 'Already up to date.');
