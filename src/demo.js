// Synthetic sshd logs for demos and tests. Deterministic: same persona, same output.
// The source networks are real ranges of hosting providers that show up a lot in
// real-world SSH brute forcing, but every address and event in here is made up.

import { endOfYear } from './pipeline.js';

const DAY = 86400000;

const NETWORKS = {
  banatsync: ['5.175.137.0', 256],
  techoff: ['45.148.10.0', 256],
  unmanaged: ['2.57.120.0', 768],
  zorntech: ['37.230.48.0', 256],
  alibaba: ['8.128.32.0', 4096],
  tencent: ['1.12.0.0', 4096],
  chinanet: ['27.0.204.0', 2048],
  digitalocean: ['5.101.96.0', 4096],
  ovh: ['2.26.132.0', 256],
  contabo: ['2.58.80.0', 1024],
  vnpt: ['14.160.0.0', 65536],
  kt: ['1.96.0.0', 65536],
  huawei: ['1.94.0.0', 65536],
  scaleway: ['51.15.0.0', 65536],
  kaopu: ['38.54.0.0', 1024],
  likenet: ['177.74.108.0', 1024],
  aeza: ['45.146.131.0', 256],
  pfcloud: ['31.57.185.0', 256],
  techties: ['45.153.34.0', 256],
  frantech: ['23.183.81.0', 768],
  unicom: ['1.119.178.0', 512],
  alibabaintl: ['8.208.0.0', 8192],
};

// Private ranges, used by the "everything is local" scenarios.
const LOCAL_NETWORKS = {
  lan: ['192.168.1.0', 256],
  vpn: ['10.8.0.0', 256],
  docker: ['172.17.0.0', 256],
  tailscale: ['100.101.0.0', 65536],
};

const USERS = {
  root: [['root', 92], ['admin', 3], ['ubuntu', 2], ['user', 1], ['test', 1]],
  dict: [
    ['admin', 30], ['ubuntu', 26], ['user', 18], ['test', 16], ['oracle', 9], ['postgres', 9], ['git', 8], ['deploy', 7],
    ['pi', 6], ['ftpuser', 6], ['guest', 5], ['debian', 4], ['centos', 3], ['ec2-user', 4], ['hadoop', 3], ['minecraft', 3],
    ['steam', 2], ['mysql', 4], ['www-data', 2], ['jenkins', 3], ['ansible', 2], ['docker', 3], ['support', 3], ['dev', 3],
    ['devops', 2], ['test1', 2], ['user1', 2], ['ubnt', 2], ['orangepi', 1], ['nginx', 1], ['tomcat', 1], ['odoo', 1],
    ['es', 1], ['elastic', 1], ['server', 1], ['123', 1], ['administrator', 2], ['teamspeak', 1], ['zabbix', 1],
  ],
  crypto: [['sol', 30], ['solana', 25], ['validator', 15], ['node', 10], ['eth', 5], ['geth', 4], ['trader', 3], ['bitcoin', 3], ['miner', 2], ['firedancer', 3]],
  iot: [['admin', 40], ['pi', 20], ['root', 15], ['ubnt', 10], ['support', 5], ['default', 5], ['guest', 5]],
  weird: [['admin123', 1], ['P@ssw0rd', 1], ['root;', 1], ['support_team_backup_service_account', 1], ['$(id)', 1], ['   ', 1], ['', 2]],
};

const PERSONAS = {
  empty: {
    title: 'No SSH activity at all',
    host: 'quiet-box',
    format: 'iso',
    tz: '+00:00',
    start: [2026, 0, 1, 0, 0],
    end: [2026, 11, 16, 12, 0],
    base: 0,
    rotate: { kind: 'monthly', file: 'auth.log' },
    own: null,
    personal: [],
    scanPerDay: 0,
    strays: false,
    seed: 11,
    actors: [],
  },
  perfect: {
    title: 'Only successful logins, nothing else',
    host: 'workstation',
    format: 'iso',
    tz: '+02:00',
    start: [2026, 2, 2, 8, 30],
    end: [2026, 11, 16, 19, 5],
    base: 0,
    rotate: { kind: 'monthly', file: 'auth.log' },
    own: { user: 'sam', ips: ['192.168.0.12', '100.101.7.9'], perDay: 5, method: 'publickey' },
    personal: ['sam'],
    scanPerDay: 0,
    strays: false,
    seed: 5,
    actors: [],
  },
  friendly: {
    title: 'Mostly your own logins, a few typos',
    host: 'devbox',
    format: 'syslog',
    logYear: 2026,
    start: [2026, 0, 5, 9, 12],
    end: [2026, 11, 16, 17, 40],
    base: 0.35,
    rotate: { kind: 'monthly-date', file: 'secure' },
    own: { user: 'sam', ips: ['192.168.1.10', '192.168.1.24', '100.101.7.9'], perDay: 9, method: [['publickey', 8], ['password', 2]] },
    personal: ['sam', 'devbox'],
    scanPerDay: 0.3,
    strays: false,
    seed: 9,
    actors: [
      { net: 'lan', ips: 2, share: 0.8, users: 'own', peak: 9 },
      { net: 'tailscale', ips: 1, share: 0.2, users: 'own', peak: 22 },
    ],
  },
  lan: {
    title: 'Only local IPs, something in the house wants in',
    host: 'pihole',
    format: 'iso',
    tz: '+01:00',
    start: [2026, 8, 14, 10, 0],
    end: [2026, 11, 16, 22, 30],
    base: 70,
    rotate: { kind: 'weekly', file: 'auth.log' },
    own: { user: 'pi', ips: ['192.168.1.20'], perDay: 1.5, method: 'publickey' },
    personal: ['pi', 'pihole'],
    scanPerDay: 3,
    scanLocal: true,
    strays: false,
    seed: 13,
    actors: [
      { net: 'lan', ips: 1, share: 0.62, users: 'iot', peak: 3, from: '2026-10-02', storms: ['2026-11-11'] },
      { net: 'docker', ips: 2, share: 0.28, users: 'root', peak: 14 },
      { net: 'vpn', ips: 2, share: 0.1, users: 'dict' },
    ],
  },
  homelab: {
    title: 'Homelab NAS',
    host: 'nas',
    format: 'iso',
    tz: '+01:00',
    start: [2026, 7, 31, 14, 12],
    end: [2026, 11, 16, 21, 48],
    base: 230,
    rotate: { kind: 'weekly', file: 'auth.log' },
    own: { user: 'alex', ips: ['192.168.1.23', '10.8.0.2'], perDay: 2.5, method: 'publickey' },
    personal: ['alex', 'nas'],
    scanPerDay: 40,
    seed: 7,
    actors: [
      { net: 'banatsync', ips: 4, share: 0.42, from: '2026-09-04', to: '2026-11-22', users: 'root', peak: 20, storms: ['2026-10-19', '2026-10-20', '2026-09-27'] },
      { net: 'techoff', ips: 2, share: 0.08, users: 'dict', peak: 3 },
      { net: 'unmanaged', ips: 6, share: 0.05, users: 'root', peak: 22 },
      { net: 'zorntech', ips: 3, share: 0.05, users: 'dict', peak: 21, from: '2026-09-20' },
      { net: 'alibaba', ips: 30, share: 0.05, users: 'dict' },
      { net: 'digitalocean', ips: 40, share: 0.04, users: 'dict' },
      { net: 'likenet', ips: 2, share: 0.03, users: 'root', peak: 1 },
      { net: 'techties', ips: 5, share: 0.02, users: 'crypto', peak: 13 },
      { net: 'kt', ips: 40, share: 0.02, users: 'root' },
      { net: 'vnpt', ips: 60, share: 0.02, users: 'dict' },
      { net: 'tencent', ips: 25, share: 0.02, users: 'dict' },
      { net: 'scaleway', ips: 15, share: 0.02, users: 'root' },
      { net: 'chinanet', ips: 30, share: 0.03, users: 'root' },
      { net: 'contabo', ips: 12, share: 0.02, users: 'crypto' },
      { net: 'frantech', ips: 6, share: 0.01, users: 'weird' },
    ],
  },
  fortress: {
    title: 'Key-only bastion on port 2222',
    host: 'bastion',
    format: 'syslog',
    logYear: 2026,
    start: [2026, 0, 1, 0, 4],
    end: [2026, 11, 16, 18, 2],
    base: 1.6,
    passwordAuth: false,
    rotate: { kind: 'monthly-date', file: 'secure' },
    own: { user: 'kim', ips: ['203.0.113.40', '198.51.100.7'], perDay: 4, method: 'publickey' },
    personal: ['kim'],
    scanPerDay: 9,
    seed: 3,
    actors: [
      { net: 'scaleway', ips: 3, share: 0.35, users: 'root', peak: 4 },
      { net: 'ovh', ips: 2, share: 0.2, users: 'dict', peak: 16 },
      { net: 'huawei', ips: 6, share: 0.2, users: 'dict' },
      { net: 'aeza', ips: 1, share: 0.15, users: 'root', peak: 9, storms: ['2026-06-12'] },
      { net: 'pfcloud', ips: 1, share: 0.1, users: 'weird' },
    ],
  },
  siege: {
    title: 'Busy public VPS',
    host: 'web-prod-01',
    format: 'iso',
    tz: '+00:00',
    start: [2026, 0, 1, 0, 0],
    end: [2026, 11, 16, 23, 10],
    base: 105,
    rotate: { kind: 'monthly', file: 'auth.log' },
    own: { user: 'deploy', ips: ['198.51.100.20'], perDay: 6, method: 'publickey' },
    personal: ['deploy', 'web-prod-01', 'web'],
    scanPerDay: 28,
    fail2ban: true,
    seed: 42,
    breach: { net: 'alibabaintl', user: 'deploy', fails: 46, day: '2026-11-03', method: 'password' },
    actors: [
      { net: 'alibaba', ips: 120, share: 0.16, users: 'dict', peak: 2 },
      { net: 'tencent', ips: 80, share: 0.13, users: 'dict', peak: 3 },
      { net: 'chinanet', ips: 90, share: 0.12, users: 'root', peak: 4 },
      { net: 'digitalocean', ips: 70, share: 0.1, users: 'dict' },
      { net: 'unicom', ips: 40, share: 0.06, users: 'root', peak: 1 },
      { net: 'huawei', ips: 50, share: 0.06, users: 'dict', peak: 5 },
      { net: 'vnpt', ips: 120, share: 0.06, users: 'dict', peak: 6 },
      { net: 'kt', ips: 60, share: 0.05, users: 'root' },
      { net: 'contabo', ips: 20, share: 0.06, users: 'crypto', from: '2026-03-01', to: '2026-07-15' },
      { net: 'kaopu', ips: 10, share: 0.05, users: 'dict', storms: ['2026-02-14', '2026-07-04'] },
      { net: 'ovh', ips: 10, share: 0.04, users: 'dict' },
      { net: 'alibabaintl', ips: 30, share: 0.05, users: 'dict', peak: 8 },
      { net: 'frantech', ips: 8, share: 0.03, users: 'weird' },
      { net: 'aeza', ips: 4, share: 0.03, users: 'root', from: '2026-08-01' },
    ],
  },
};

export const PERSONA_NAMES = Object.keys(PERSONAS);

export function personaInfo(name) {
  const p = PERSONAS[name];
  return p ? { name, title: p.title, logYear: p.logYear } : null;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ipFromNet([start, size], offset) {
  const parts = start.split('.').map(Number);
  let n = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  n += offset % size;
  if ((n & 255) === 0) n += 1;
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

const pad = (n, w = 2) => String(n).padStart(w, '0');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Generates a persona. Returns { files: [{ name, kind: 'ssh'|'fail2ban', lines }], logYear }.
 */
export function generatePersona(name) {
  const p = PERSONAS[name];
  if (!p) throw new Error(`Unknown demo "${name}". Try one of: ${PERSONA_NAMES.join(', ')}`);
  const R = mulberry32(p.seed);
  const rand = () => R();
  const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const weighted = (pairs) => {
    let total = 0;
    for (const [, w] of pairs) total += w;
    let r = rand() * total;
    for (const [v, w] of pairs) if ((r -= w) <= 0) return v;
    return pairs[pairs.length - 1][0];
  };
  const gauss = () => {
    let u = 0, v = 0;
    while (!u) u = rand();
    while (!v) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  const startTs = Date.UTC(...p.start);
  const endTs = Date.UTC(...p.end);
  const dayOf = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY);

  // Each actor gets a fixed pool of addresses with skewed popularity.
  const actors = p.actors.map((a) => {
    const net = NETWORKS[a.net] || LOCAL_NETWORKS[a.net];
    const base = int(0, net[1]);
    const pool = [];
    for (let i = 0; i < a.ips; i++) pool.push([ipFromNet(net, base + i * int(1, 37)), 1 / Math.pow(i + 1, 1.1)]);
    return {
      ...a,
      pool,
      from: a.from ? dayOf(a.from) : -Infinity,
      to: a.to ? dayOf(a.to) : Infinity,
      storms: new Set((a.storms || []).map(dayOf)),
      users: a.users === 'own' ? [[p.own.user, 1]] : [...USERS[a.users], ...(a.users === 'dict' ? p.personal.map((u) => [u, 0.6]) : [])],
    };
  });

  let pid = int(1000, 5000);
  const nextPid = () => {
    pid += int(1, 40);
    if (pid > 4194000) pid = 1000;
    return pid;
  };
  const port = () => int(1024, 65535);
  const passwordAuth = p.passwordAuth !== false;

  const events = []; // [ts, prog, pid, msg]
  const bans = [];
  const ev = (ts, prog, id, msg) => events.push([ts, prog, id, msg]);

  function attackSession(ts, ip, user, nPw) {
    const id = nextPid();
    const pt = port();
    let t = ts;
    const valid = user === 'root' || p.personal.includes(user) || user === p.own?.user;
    if (!valid) ev(t, 'sshd', id, `Invalid user ${user} from ${ip} port ${pt}`);
    if (!passwordAuth) {
      t += int(200, 1500);
      ev(t, 'sshd', id, valid ? `Connection closed by authenticating user ${user} ${ip} port ${pt} [preauth]` : `Connection closed by invalid user ${user} ${ip} port ${pt} [preauth]`);
      return;
    }
    if (valid && rand() < 0.08) {
      // Key-only probe, no password tried.
      ev(t + int(100, 900), 'sshd', id, `Connection closed by authenticating user ${user} ${ip} port ${pt} [preauth]`);
      return;
    }
    if (valid) ev(t + 300, 'sshd', id, `pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=${ip}  user=${user}`);
    for (let k = 0; k < nPw; k++) {
      t += int(1200, 3500);
      ev(t, 'sshd', id, `Failed password for ${valid ? '' : 'invalid user '}${user} from ${ip} port ${pt} ssh2`);
    }
    t += int(100, 700);
    if (rand() < 0.75) {
      ev(t, 'sshd', id, `Received disconnect from ${ip} port ${pt}:11: Bye Bye [preauth]`);
      ev(t + 1, 'sshd', id, `Disconnected from ${valid ? 'authenticating' : 'invalid'} user ${user} ${ip} port ${pt} [preauth]`);
    } else {
      ev(t, 'sshd', id, `Connection closed by ${valid ? 'authenticating' : 'invalid'} user ${user} ${ip} port ${pt} [preauth]`);
    }
  }

  function scanSession(ts, ip) {
    const id = nextPid();
    const pt = port();
    const kind = rand();
    if (kind < 0.45) {
      ev(ts, 'sshd', id, 'error: kex_exchange_identification: Connection closed by remote host');
      ev(ts + 1, 'sshd', id, `Connection closed by ${ip} port ${pt}`);
    } else if (kind < 0.7) {
      ev(ts, 'sshd', id, `Did not receive identification string from ${ip} port ${pt}`);
    } else if (kind < 0.85) {
      ev(ts, 'sshd', id, `banner exchange: Connection from ${ip} port ${pt}: invalid format`);
    } else {
      ev(ts, 'sshd', id, `Unable to negotiate with ${ip} port ${pt}: no matching key exchange method found. Their offer: diffie-hellman-group14-sha1,diffie-hellman-group-exchange-sha1,diffie-hellman-group1-sha1 [preauth]`);
    }
  }

  function ownSession(ts, ip, user, method) {
    const id = nextPid();
    const pt = port();
    const fp = Array.from({ length: 43 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'[int(0, 63)]).join('');
    ev(ts, 'sshd', id, `Accepted ${method} for ${user} from ${ip} port ${pt} ssh2${method === 'publickey' ? `: ED25519 SHA256:${fp}` : ''}`);
    ev(ts + 40, 'sshd', id, `pam_unix(sshd:session): session opened for user ${user}(uid=1000) by (uid=0)`);
    ev(ts + 90, 'systemd-logind', 712, `New session ${int(2, 900)} of user ${user}.`);
    if (rand() < 0.4) ev(ts + int(30, 600) * 1000, 'sudo', null, `${user} : TTY=pts/0 ; PWD=/home/${user} ; USER=root ; COMMAND=/usr/bin/${pick(['apt update', 'systemctl restart nginx', 'docker compose pull', 'journalctl -f', 'htop'])}`);
    const end = ts + int(2, 90) * 60000;
    ev(end, 'sshd', id, `Received disconnect from ${ip} port ${pt}:11: disconnected by user`);
    ev(end + 1, 'sshd', id, `Disconnected from user ${user} ${ip} port ${pt}`);
    ev(end + 2, 'sshd', id, `pam_unix(sshd:session): session closed for user ${user}`);
  }

  const d0 = Math.floor(startTs / DAY);
  const d1 = Math.floor(endTs / DAY);
  const breachDay = p.breach ? dayOf(p.breach.day) : null;
  let breachIp = null;
  if (p.breach) breachIp = ipFromNet(NETWORKS[p.breach.net], 4242);

  for (let d = d0; d <= d1; d++) {
    const dayStart = d * DAY;
    const lo = Math.max(dayStart, startTs);
    const hi = Math.min(dayStart + DAY, endTs);
    const frac = (hi - lo) / DAY;
    // Slow drift over the year plus weekly wobble.
    const season = 1 + 0.35 * Math.sin((d - d0) / 23) + 0.15 * Math.sin((d - d0) / 3.1);
    const timeIn = (hour) => {
      const t = dayStart + Math.floor(hour * 3600000 + rand() * 3600000);
      return t < lo ? lo + int(0, 60000) : t >= hi ? hi - int(1000, 60000) : t;
    };
    const perIpDay = new Map();

    for (const a of actors) {
      if (d < a.from || d > a.to) continue;
      let n = p.base * a.share * season * Math.exp(gauss() * 0.45) * frac;
      // Ramp up and fade out at the edges of a campaign
      if (Number.isFinite(a.from)) n *= Math.min(1, (d - a.from + 1) / 6);
      if (Number.isFinite(a.to)) n *= Math.min(1, (a.to - d + 1) / 8);
      if (a.share >= 0.3 && rand() < 0.06) n *= 2.2; // occasional bad day for the main act
      let count = Math.floor(n) + (rand() < n % 1 ? 1 : 0);
      const storm = a.storms.has(d);
      if (storm) count += Math.round(p.base * (p.base > 50 ? 3.2 : 25));
      for (let i = 0; i < count; i++) {
        let hour;
        if (a.peak !== undefined && rand() < 0.55) hour = (a.peak + Math.round(gauss() * 1.6) + 24) % 24;
        else hour = int(0, 23);
        let ts = timeIn(hour);
        if (storm && i >= count - Math.round(p.base * (p.base > 50 ? 3.2 : 25)) && rand() < 0.3) {
          // A burst of traffic squeezed into a few minutes
          ts = dayStart + (a.peak ?? 3) * 3600000 + 14 * 60000 + int(0, 59999);
        }
        const ip = weighted(a.pool);
        const user = weighted(a.users);
        const nPw = user === 'root' ? weighted([[1, 5], [2, 3], [3, 2], [6, 1]]) : weighted([[1, 8], [2, 2], [3, 1]]);
        attackSession(ts, ip, user, nPw);
        if (p.fail2ban) {
          const c = (perIpDay.get(ip) || 0) + 1;
          perIpDay.set(ip, c);
          if (c % 5 === 0) bans.push([ts + 4000, ip]);
        }
      }
    }

    // Lone drive-by attackers from all over the place
    const strays = p.strays === false ? 0 : Math.round(p.base * 0.06 * frac * Math.exp(gauss() * 0.3));
    for (let i = 0; i < strays; i++) {
      const net = NETWORKS[pick(Object.keys(NETWORKS))];
      attackSession(timeIn(int(0, 23)), ipFromNet(net, int(0, net[1])), weighted(USERS.dict), 1);
    }

    const scanN = p.scanPerDay * frac * Math.exp(gauss() * 0.4);
    const scans = Math.floor(scanN) + (rand() < scanN % 1 ? 1 : 0);
    const scanNets = p.scanLocal ? LOCAL_NETWORKS : NETWORKS;
    for (let i = 0; i < scans; i++) {
      const net = scanNets[pick(Object.keys(scanNets))];
      scanSession(timeIn(int(0, 23)), ipFromNet(net, int(0, net[1])));
    }

    if (p.own) {
      const mine = Math.floor(p.own.perDay * frac * (rand() + 0.5));
      const method = () => (Array.isArray(p.own.method) ? weighted(p.own.method) : p.own.method);
      for (let i = 0; i < mine; i++) ownSession(timeIn(int(8, 23)), pick(p.own.ips), p.own.user, method());
    }

    if (breachIp && d >= breachDay - 20 && d <= breachDay) {
      // The plot twist: someone hammers "deploy" for weeks and eventually gets in.
      const tries = d === breachDay ? 4 : Math.round(p.breach.fails / 20);
      for (let i = 0; i < tries; i++) attackSession(timeIn(int(1, 4)), breachIp, p.breach.user, 2);
      if (d === breachDay) ownSession(dayStart + 4 * 3600000 + 17 * 60000, breachIp, p.breach.user, p.breach.method);
    }

    ev(dayStart + 17 * 60000 + int(0, 3000), 'CRON', nextPid(), 'pam_unix(cron:session): session opened for user root(uid=0) by (uid=0)');
  }

  events.sort((a, b) => a[0] - b[0]);
  bans.sort((a, b) => a[0] - b[0]);

  const fmtTs = (ts) => {
    const dt = new Date(ts);
    if (p.format === 'iso') {
      const us = pad(dt.getUTCMilliseconds(), 3) + pad(int(0, 999), 3);
      return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}:${pad(dt.getUTCSeconds())}.${us}${p.tz}`;
    }
    return `${MON[dt.getUTCMonth()]} ${String(dt.getUTCDate()).padStart(2, ' ')} ${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}:${pad(dt.getUTCSeconds())}`;
  };
  const line = ([ts, prog, id, msg]) => `${fmtTs(ts)} ${p.host} ${prog}${id ? `[${id}]` : ''}: ${msg}`;

  // Split into rotated files, oldest first
  const files = [];
  const boundaries = rotationBoundaries(p.rotate.kind, startTs, endTs);
  const nFiles = boundaries.length + 1;
  const buckets = Array.from({ length: nFiles }, () => []);
  let bi = 0;
  for (const e of events) {
    while (bi < boundaries.length && e[0] >= boundaries[bi]) bi++;
    buckets[bi].push(line(e));
  }
  buckets.forEach((lines, i) => {
    const age = nFiles - 1 - i; // 0 = current file
    let fname;
    if (p.rotate.kind === 'monthly-date') {
      fname = age === 0 ? p.rotate.file : `${p.rotate.file}-${new Date(boundaries[i]).toISOString().slice(0, 10).replace(/-/g, '')}.gz`;
    } else {
      fname = age === 0 ? p.rotate.file : `${p.rotate.file}.${age}.gz`;
    }
    files.push({ name: fname, kind: 'ssh', lines });
  });

  if (p.fail2ban) {
    const f2b = [];
    for (const [ts, ip] of bans) {
      const dt = new Date(ts).toISOString().replace('T', ' ').replace('Z', '').replace('.', ',');
      f2b.push(`${dt} fail2ban.actions        [811]: NOTICE  [sshd] Ban ${ip}`);
      const un = new Date(ts + 600000).toISOString().replace('T', ' ').replace('Z', '').replace('.', ',');
      f2b.push(`${un} fail2ban.actions        [811]: NOTICE  [sshd] Unban ${ip}`);
    }
    f2b.sort();
    files.push({ name: 'fail2ban.log', kind: 'fail2ban', lines: f2b });
  }

  return { files, logYear: p.logYear, title: p.title };
}

function rotationBoundaries(kind, startTs, endTs) {
  const out = [];
  const s = new Date(startTs);
  if (kind === 'weekly') {
    // Rotate every Sunday at 00:00
    let t = Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate() + ((7 - s.getUTCDay()) % 7 || 7));
    for (; t < endTs; t += 7 * DAY) out.push(t);
  } else {
    for (let k = 1; ; k++) {
      const t = Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + k, 1);
      if (t >= endTs) break;
      out.push(t);
    }
  }
  return out;
}

/** Readers for the analysis pipeline, straight from a generated persona. */
export function demoReaders(name) {
  const gen = generatePersona(name);
  const refTs = endOfYear(gen.logYear || 2026);
  const readers = gen.files.map((f) => ({
    label: `demo:${name}/${f.name}`,
    kind: f.kind,
    run: async (an) => {
      for (const line of f.lines) f.kind === 'ssh' ? an.addLine(line, { refTs }) : an.addFail2banLine(line);
    },
  }));
  return { gen, readers };
}
