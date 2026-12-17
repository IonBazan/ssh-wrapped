// Offline IP lookups. Uses the DB-IP Lite databases shipped as npm packages by
// default, or any MaxMind-format .mmdb file you point it at (GeoLite2 works too).
// Nothing is ever sent over the network.

import fs from 'node:fs';
import { createRequire } from 'node:module';
import { Reader } from 'mmdb-lib';

const require = createRequire(import.meta.url);

const DEFAULT_COUNTRY = '@ip-location-db/dbip-country-mmdb/dbip-country.mmdb';
const DEFAULT_ASN = '@ip-location-db/dbip-asn-mmdb/dbip-asn.mmdb';

function openDb(file) {
  return new Reader(fs.readFileSync(file));
}

function resolveDefault(spec) {
  try {
    return require.resolve(spec);
  } catch {
    return null;
  }
}

/**
 * Loads the geo databases. Returns null when nothing is available.
 * opts.country / opts.asn: custom .mmdb paths.
 */
export function loadGeo(opts = {}) {
  const countryFile = opts.country || resolveDefault(DEFAULT_COUNTRY);
  const asnFile = opts.asn || resolveDefault(DEFAULT_ASN);
  const country = countryFile ? openDb(countryFile) : null;
  const asn = asnFile ? openDb(asnFile) : null;
  if (!country && !asn) return null;

  const isDbip = (f) => !!f && /dbip/i.test(f);
  const sources = [];
  if (isDbip(countryFile) || isDbip(asnFile)) sources.push('DB-IP Lite (CC BY 4.0)');
  if ((countryFile && !isDbip(countryFile)) || (asnFile && !isDbip(asnFile))) sources.push('custom MMDB');

  const cache = new Map();
  return {
    attribution: sources.join(' + '),
    files: { country: countryFile, asn: asnFile },
    lookup(ip) {
      if (cache.has(ip)) return cache.get(ip);
      const out = {};
      try {
        const c = country?.get(ip);
        if (c) out.cc = c.country_code || c.country?.iso_code || c.registered_country?.iso_code;
        const a = asn?.get(ip);
        if (a) {
          out.asn = a.autonomous_system_number;
          out.org = a.autonomous_system_organization;
        }
        // Some databases (GeoLite2-City etc.) carry ASN fields alongside country data.
        if (!out.asn && c?.autonomous_system_number) {
          out.asn = c.autonomous_system_number;
          out.org = c.autonomous_system_organization;
        }
      } catch {
        /* malformed IP, ignore */
      }
      if (out.cc === 'ZZ') delete out.cc;
      cache.set(ip, out);
      return out;
    },
  };
}
