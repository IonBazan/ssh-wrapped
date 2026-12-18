import { parseEnvelope, classifySshd, isSshd, parseFail2banLine } from './parser.js';

const DAY = 86400000;
const SESSION_GAP = 10 * 60 * 1000;
const BREACH_MIN_FAILS = 10;

const dayKey = (ts) => Math.floor(ts / DAY);

/** Private, loopback, link-local and CGNAT (Tailscale etc.) addresses. */
export function isLocalIp(ip) {
  if (ip.includes(':')) {
    const l = ip.toLowerCase();
    if (l === '::1' || l.startsWith('fe80:') || /^f[cd][0-9a-f]{2}:/.test(l)) return true;
    const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(l);
    return m ? isLocalIp(m[1]) : false;
  }
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !(n >= 0 && n <= 255))) return false;
  return p[0] === 10 || p[0] === 127 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) ||
    (p[0] === 169 && p[1] === 254) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
}
const isoDay = (d) => new Date(d * DAY).toISOString().slice(0, 10);

function inc(map, key, by = 1) {
  map.set(key, (map.get(key) || 0) + by);
}

function top(map, n) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

/**
 * Streaming aggregator. Feed it lines with addLine(), then call finish().
 * Only aggregates are kept in memory, never the raw log lines.
 */
export class Analyzer {
  constructor({ since = -Infinity, until = Infinity } = {}) {
    this.since = since;
    this.until = until;
    this.sessions = new Map();
    this.lineCount = 0;
    this.sshdLines = 0;
    this.yearCounts = new Map();
    this.latestTs = -Infinity;

    this.attempts = 0;
    this.passwords = 0;
    this.scanners = 0;
    this.firstTs = Infinity;
    this.lastTs = -Infinity;
    this.ips = new Map(); // ip -> { n, days:Set, first, last }
    this.users = new Map();
    this.days = new Map();
    this.hours = new Array(24).fill(0);
    this.weekdays = new Array(7).fill(0);
    this.minutes = new Map();
    this.firstAttempt = null;
    this.hosts = new Set();

    this.successes = 0;
    this.successMethods = new Map();
    this.successUsers = new Set();
    this.successIps = new Map(); // ip -> { n, user, method, first }
    this.successHours = new Array(24).fill(0);

    this.bans = 0;
    this.banIps = new Map();
    this.hasFail2ban = false;
  }

  addLine(line, ctx) {
    this.lineCount++;
    const env = parseEnvelope(line, ctx);
    if (!env || !isSshd(env.prog)) return;
    const ev = classifySshd(env.msg);
    if (!ev) return;
    this.sshdLines++;
    const year = new Date(env.ts).getUTCFullYear();
    inc(this.yearCounts, year);
    if (env.ts > this.latestTs) this.latestTs = env.ts;
    this.hosts.add(env.host);
    this.handle(env, ev);
    if (this.sshdLines % 50000 === 0) this.sweep(env.ts);
  }

  addFail2banLine(line) {
    const ev = parseFail2banLine(line);
    if (!ev || !/ssh/i.test(ev.jail)) return;
    this.hasFail2ban = true;
    if (ev.ts < this.since || ev.ts >= this.until) return;
    this.bans++;
    inc(this.banIps, ev.ip);
  }

  handle(env, ev) {
    const key = env.pid ? `${env.host}|${env.pid}` : `${env.host}|ip:${ev.ip}`;
    let s = this.sessions.get(key);
    if (s && ((ev.ip && s.ip && s.ip !== ev.ip) || env.ts - s.last > SESSION_GAP)) {
      this.finalize(s);
      s = null;
    }
    if (!s) {
      s = { ip: ev.ip, start: env.ts, last: env.ts, user: null, fails: 0, auth: false, accepted: null, scan: false };
      this.sessions.set(key, s);
    }
    s.last = env.ts;
    if (ev.ip && !s.ip) s.ip = ev.ip;

    switch (ev.type) {
      case 'fail':
        s.auth = true;
        if (s.user === null) s.user = ev.user;
        if (ev.password) s.fails += ev.count;
        break;
      case 'invalid':
        s.auth = true;
        if (s.user === null) s.user = ev.user;
        break;
      case 'touch':
        if (ev.user !== undefined) {
          s.auth = true;
          if (s.user === null) s.user = ev.user;
        }
        break;
      case 'accept':
        s.accepted = { method: ev.method, user: ev.user };
        break;
      case 'scan':
        s.scan = true;
        this.finalize(s);
        this.sessions.delete(key);
        break;
      case 'close':
        if (ev.authenticating) {
          s.auth = true;
          if (s.user === null) s.user = ev.user;
        } else if (ev.plain && !s.auth && !s.accepted) {
          s.scan = true;
        }
        this.finalize(s);
        this.sessions.delete(key);
        break;
      default:
        break;
    }
  }

  sweep(now) {
    for (const [key, s] of this.sessions) {
      if (now - s.last > SESSION_GAP) {
        this.finalize(s);
        this.sessions.delete(key);
      }
    }
  }

  finalize(s) {
    if (s.done) return;
    s.done = true;
    const ts = s.start;
    if (ts < this.since || ts >= this.until || !s.ip) return;

    if (s.accepted) {
      this.touchSpan(ts);
      this.successes++;
      inc(this.successMethods, s.accepted.method);
      this.successUsers.add(s.accepted.user);
      this.successHours[new Date(ts).getUTCHours()]++;
      const e = this.successIps.get(s.ip);
      if (e) e.n++;
      else this.successIps.set(s.ip, { n: 1, user: s.accepted.user, method: s.accepted.method, first: ts });
      return;
    }

    if (s.auth || s.fails > 0) {
      this.touchSpan(ts);
      this.attempts++;
      this.passwords += s.fails;
      const d = dayKey(ts);
      const date = new Date(ts);
      inc(this.days, d);
      this.hours[date.getUTCHours()]++;
      this.weekdays[date.getUTCDay()]++;
      inc(this.minutes, Math.floor(ts / 60000));
      const user = s.user ?? '';
      inc(this.users, user);
      let ip = this.ips.get(s.ip);
      if (!ip) {
        ip = { n: 0, days: new Set(), first: ts, last: ts };
        this.ips.set(s.ip, ip);
      }
      ip.n++;
      ip.days.add(d);
      if (ts < ip.first) ip.first = ts;
      if (ts > ip.last) ip.last = ts;
      if (!this.firstAttempt || ts < this.firstAttempt.ts) this.firstAttempt = { ts, ip: s.ip, user };
      return;
    }

    if (s.scan) {
      this.touchSpan(ts);
      this.scanners++;
    }
  }

  touchSpan(ts) {
    if (ts < this.firstTs) this.firstTs = ts;
    if (ts > this.lastTs) this.lastTs = ts;
  }

  /**
   * Builds the final, compact stats object.
   * geo: optional { lookup(ip) -> { cc, asn, org } }
   * opts.redact: hide your own usernames / hostnames in the output.
   */
  /** True when any outside address is IPv6, so the browser knows to fetch the IPv6 databases. */
  hasPublicIpv6() {
    for (const map of [this.ips, this.successIps]) {
      for (const ip of map.keys()) if (ip.includes(':') && !/^::ffff:\d/i.test(ip) && !isLocalIp(ip)) return true;
    }
    return false;
  }

  finish(geo, opts = {}) {
    for (const s of this.sessions.values()) this.finalize(s);
    this.sessions.clear();

    const redact = opts.redact !== false;
    const countryName = makeCountryNamer();

    // Geo enrichment
    const countries = new Map();
    const asns = new Map(); // asn -> { n, org, cc: Map }
    const geoOf = new Map();
    if (geo) {
      for (const [ip, e] of this.ips) {
        const g = isLocalIp(ip) ? {} : geo.lookup(ip) || {};
        geoOf.set(ip, g);
        if (g.cc) inc(countries, g.cc, e.n);
        if (g.asn) {
          let a = asns.get(g.asn);
          if (!a) asns.set(g.asn, (a = { n: 0, org: g.org, ccs: new Map() }));
          a.n += e.n;
          if (g.cc) inc(a.ccs, g.cc, e.n);
        }
      }
    }
    const ipInfo = (ip) => {
      if (isLocalIp(ip)) return { local: true, cc: null, country: null, asn: null, org: null };
      const g = geoOf.get(ip) || (geo ? geo.lookup(ip) || {} : {});
      return { cc: g.cc || null, country: g.cc ? countryName(g.cc) : null, asn: g.asn || null, org: g.org || null };
    };

    // Daily series across the span of data we actually have
    let daily = [];
    let span = null;
    if (this.firstTs <= this.lastTs) {
      const d0 = dayKey(this.firstTs);
      const d1 = dayKey(this.lastTs);
      for (let d = d0; d <= d1; d++) daily.push(this.days.get(d) || 0);
      span = { from: isoDay(d0), to: isoDay(d1), days: d1 - d0 + 1, fromTs: this.firstTs, toTs: this.lastTs };
    }

    // Streaks / quiet days
    let streak = 0, best = 0, zeroDays = 0;
    for (const n of daily) {
      if (n > 0) best = Math.max(best, ++streak);
      else { streak = 0; zeroDays++; }
    }

    const dayList = daily.map((n, i) => ({ date: isoDay(dayKey(this.firstTs) + i), n }));
    const worstDay = dayList.length ? dayList.reduce((a, b) => (b.n > a.n ? b : a)) : null;
    // Ignore the (usually partial) first and last day when picking the quietest one.
    const inner = dayList.length > 3 ? dayList.slice(1, -1) : dayList;
    const quietestDay = inner.length ? inner.reduce((a, b) => (b.n < a.n ? b : a)) : null;

    // Months
    const monthMap = new Map();
    for (const d of dayList) {
      const k = d.date.slice(0, 7);
      inc(monthMap, k, d.n);
    }
    const months = [...monthMap.entries()].map(([m, n]) => {
      const [y, mo] = m.split('-').map(Number);
      const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const days = dayList.filter((d) => d.date.startsWith(m));
      const from = +days[0].date.slice(8);
      const to = +days[days.length - 1].date.slice(8);
      return { month: m, n, partialFrom: from > 1 ? from : null, partialTo: to < lastDay ? to : null };
    });

    // Busiest minute
    let busiestMinute = null;
    for (const [m, n] of this.minutes) {
      if (!busiestMinute || n > busiestMinute.n) busiestMinute = { ts: m * 60000, n };
    }

    // Personal touches: did they try your own username or hostname?
    const ownUsers = new Set([...this.successUsers].map((u) => u.toLowerCase()));
    const hostNames = new Set();
    for (const h of this.hosts) {
      hostNames.add(h.toLowerCase());
      hostNames.add(h.toLowerCase().split('.')[0]);
    }
    const tag = (u) => {
      const l = u.toLowerCase();
      if (ownUsers.has(l)) return 'you';
      if (hostNames.has(l)) return 'host';
      return null;
    };
    const label = (u, t) => {
      if (!redact || !t) return u;
      return t === 'you' ? 'your username' : 'your hostname';
    };

    const topUsers = top(this.users, 10).map(([u, n]) => {
      const t = tag(u);
      return { user: label(u, t), n, personal: t, empty: u === '' };
    });
    const personalHits = [];
    for (const [u, n] of this.users) {
      const t = tag(u);
      if (t) personalHits.push({ user: label(u, t), kind: t, n });
    }
    personalHits.sort((a, b) => b.n - a.n);

    let longestUser = null;
    for (const u of this.users.keys()) {
      if (tag(u)) continue;
      if (!longestUser || u.length > longestUser.length) longestUser = u;
    }

    // Top attackers
    const topIps = top(new Map([...this.ips].map(([ip, e]) => [ip, e.n])), 10).map(([ip, n]) => {
      const e = this.ips.get(ip);
      return { ip, n, days: e.days.size, first: e.first, last: e.last, ...ipInfo(ip) };
    });

    let loyal = null;
    for (const [ip, e] of this.ips) {
      if (!loyal || e.days.size > loyal.days || (e.days.size === loyal.days && e.n > loyal.n)) loyal = { ip, days: e.days.size, n: e.n };
    }
    if (loyal) Object.assign(loyal, ipInfo(loyal.ip));

    const topAsns = [...asns.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 10)
      .map(([asn, a]) => {
        const cc = top(a.ccs, 1)[0]?.[0] || null;
        return { asn, org: a.org, n: a.n, cc, country: cc ? countryName(cc) : null };
      });
    const topCountries = top(countries, 10).map(([cc, n]) => ({ cc, country: countryName(cc), n }));

    // Possible break-ins: an IP that failed a lot and also logged in successfully.
    const breaches = [];
    for (const [ip, s] of this.successIps) {
      const f = this.ips.get(ip);
      if (f && f.n >= BREACH_MIN_FAILS && !isLocalIp(ip)) {
        breaches.push({ ip, user: label(s.user, tag(s.user) === 'host' ? 'host' : null), method: s.method, fails: f.n, logins: s.n, ts: s.first, ...ipInfo(ip) });
      }
    }
    breaches.sort((a, b) => b.fails - a.fails);

    let localAttempts = 0;
    let topLocal = null;
    for (const [ip, e] of this.ips) {
      if (!isLocalIp(ip)) continue;
      localAttempts += e.n;
      if (!topLocal || e.n > topLocal.n) topLocal = { ip, n: e.n };
    }

    let banTop = null;
    for (const [ip, n] of this.banIps) if (!banTop || n > banTop.n) banTop = { ip, n };

    return {
      version: 1,
      span,
      totals: {
        attempts: this.attempts,
        passwords: this.passwords,
        uniqueIps: this.ips.size,
        uniqueUsers: this.users.size,
        countries: countries.size,
        asns: asns.size,
        successes: this.successes,
        scanners: this.scanners,
        bans: this.bans,
        breaches: breaches.length,
      },
      daily,
      hours: this.hours,
      weekdays: this.weekdays,
      months,
      worstDay,
      quietestDay,
      streak: best,
      zeroDays,
      busiestMinute,
      firstAttempt: this.firstAttempt ? { ...this.firstAttempt, user: label(this.firstAttempt.user, tag(this.firstAttempt.user)) } : null,
      topIps,
      topAsns,
      topCountries,
      topUsers,
      personalHits,
      longestUser,
      loyal,
      breaches: breaches.slice(0, 3),
      successMethods: Object.fromEntries(this.successMethods),
      fail2ban: this.hasFail2ban ? { bans: this.bans, uniqueIps: this.banIps.size, top: banTop } : null,
      successHours: this.successHours,
      localAttempts,
      allLocal: this.attempts > 0 && localAttempts === this.attempts,
      topLocal,
      geo: !!geo,
    };
  }
}

function makeCountryNamer() {
  let dn = null;
  try {
    dn = new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    /* older runtimes without full ICU */
  }
  const cache = new Map();
  return (cc) => {
    if (!cache.has(cc)) {
      let name = cc;
      try {
        name = dn?.of(cc) || cc;
      } catch {
        /* unknown code */
      }
      cache.set(cc, name);
    }
    return cache.get(cc);
  };
}
