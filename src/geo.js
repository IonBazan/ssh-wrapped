// Offline IP lookups. Uses the DB-IP Lite databases in geo/ by default, or any
// MaxMind-format .mmdb file you point it at (GeoLite2 works too).
// Nothing is ever sent over the network.

import fs from 'node:fs';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MmdbReader } from './mmdb.js';
import { createGeo, splitByVersion, DBIP_ATTRIBUTION } from './geocore.js';

const GEO_DIR = fileURLToPath(new URL('../geo/', import.meta.url));
export const GEO_NAMES = ['dbip-country-ipv4', 'dbip-country-ipv6', 'dbip-asn-ipv4', 'dbip-asn-ipv6'];

function open(file) {
  let bytes = fs.readFileSync(file);
  if (file.endsWith('.gz')) bytes = zlib.gunzipSync(bytes);
  return new MmdbReader(bytes);
}

/** Opens a bundled database the first time it's needed (IPv6 ones often never are). */
function bundled(name) {
  const file = `${GEO_DIR}${name}.mmdb.gz`;
  if (!fs.existsSync(file)) return null;
  let reader;
  return { get: (ip) => (reader ||= open(file)).get(ip) };
}

/**
 * Loads the geo databases. Returns null when nothing is available.
 * opts.country / opts.asn: custom .mmdb (or .mmdb.gz) paths.
 */
export function loadGeo(opts = {}) {
  const pick = (custom, kind) => {
    if (custom) return open(custom);
    const v4 = bundled(`dbip-${kind}-ipv4`);
    const v6 = bundled(`dbip-${kind}-ipv6`);
    return v4 || v6 ? splitByVersion(v4, v6) : null;
  };
  const country = pick(opts.country, 'country');
  const asn = pick(opts.asn, 'asn');
  if (!country && !asn) return null;

  const sources = [];
  if (!opts.country || !opts.asn) sources.push(DBIP_ATTRIBUTION);
  if (opts.country || opts.asn) sources.push('custom MMDB');
  return createGeo({ country, asn, attribution: sources.join(' + ') });
}
