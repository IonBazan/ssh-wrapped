// The lookup wrapper shared by the CLI and the browser. `country` and `asn` are
// anything with a get(ip) method (an MmdbReader, or a router over several).

export function createGeo({ country, asn, attribution }) {
  const cache = new Map();
  return {
    attribution,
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

/** Sends IPv4 lookups to one reader and IPv6 lookups to another. */
export function splitByVersion(v4, v6) {
  return {
    get(ip) {
      const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
      if (mapped) ip = mapped[1];
      const db = ip.includes(':') ? v6 : v4;
      return db ? db.get(ip) : null;
    },
  };
}

export const DBIP_ATTRIBUTION = 'DB-IP Lite (CC BY 4.0)';
