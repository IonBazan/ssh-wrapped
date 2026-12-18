import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { Analyzer } from './analyzer.js';
import { loadGeo } from './geo.js';
import { renderHtml } from './render.js';
import { generatePersona, PERSONA_NAMES } from './demo.js';
import {
  canRead, expandFail2ban, expandPath, findDefaultFail2banLogs, findDefaultSshLogs,
  hasJournalctl, readFileLines, readJournal, readStreamLines,
} from './sources.js';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');
const DAY = 86400000;

const HELP = `
ssh-wrapped ${pkg.version}
Your year of failed SSH logins, wrapped into a shareable page.

Usage: ssh-wrapped [options]

Where to read from (default: /var/log/auth.log* or /var/log/secure*, then journald)
  -f, --file <path>       Log file, directory or wildcard. Repeatable. .gz is fine.
  -j, --journal           Read sshd entries from journalctl instead of files
      --stdin             Read log lines from stdin (or pass "-" as a file)
      --fail2ban <path>   fail2ban log to count bans from (default: /var/log/fail2ban.log*)
      --no-fail2ban       Skip fail2ban even if its log is there
      --log-year <yyyy>   Year to assume for classic syslog lines that have none

Time frame (default: the calendar year of your most recent log entry)
  -y, --year <yyyy>       A calendar year
      --since <date>      Start date, YYYY-MM-DD or YYYY-MM-DDTHH:MM (inclusive)
      --until <date>      End date (inclusive for plain dates)
      --last <n><d|w|m|y> A rolling window, e.g. 90d, 12w, 6m, 1y
      --all               Everything in the logs

Geo lookups (offline, bundled DB-IP Lite databases)
      --geo-country <f>   Use a different country .mmdb (GeoLite2 works)
      --geo-asn <f>       Use a different ASN .mmdb
      --no-geo            Skip countries and ISPs entirely

Output
  -o, --out <file>        Output path (default: ./ssh-wrapped-<period>.html)
      --json              Also write the raw stats next to the page as .json
      --open              Open the page in your browser when done
      --no-redact         Show your own usernames and hostname instead of hiding them
      --demo [name]       Use generated sample logs: ${PERSONA_NAMES.join(', ')}
  -q, --quiet             Less chatter
  -h, --help              This help
  -v, --version           Print the version

Examples
  sudo npx ssh-wrapped --open
  npx ssh-wrapped -f ./logs/auth.log* --year 2026
  journalctl -u ssh --since 2026-01-01 | npx ssh-wrapped --stdin
  npx ssh-wrapped --demo siege --open
`;

function parseArgs(argv) {
  const o = { files: [], fail2ban: [], geo: true, redact: true, f2bEnabled: true };
  const need = (i, flag) => {
    if (i >= argv.length || argv[i].startsWith('--')) throw new Error(`${flag} needs a value`);
    return argv[i];
  };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let inline = null;
    if (a.startsWith('--') && a.includes('=')) {
      inline = a.slice(a.indexOf('=') + 1);
      a = a.slice(0, a.indexOf('='));
    }
    const val = () => (inline !== null ? inline : need(++i, a));
    switch (a) {
      case '-f': case '--file': case '--log': o.files.push(val()); break;
      case '-': o.stdin = true; break;
      case '-j': case '--journal': o.journal = true; break;
      case '--stdin': o.stdin = true; break;
      case '--fail2ban': o.fail2ban.push(val()); break;
      case '--no-fail2ban': o.f2bEnabled = false; break;
      case '--log-year': o.logYear = +val(); break;
      case '-y': case '--year': o.year = +val(); break;
      case '--since': o.since = val(); break;
      case '--until': o.until = val(); break;
      case '--last': o.last = val(); break;
      case '--all': o.all = true; break;
      case '--geo-country': o.geoCountry = val(); break;
      case '--geo-asn': o.geoAsn = val(); break;
      case '--no-geo': o.geo = false; break;
      case '-o': case '--out': o.out = val(); break;
      case '--json': o.json = true; break;
      case '--open': o.open = true; break;
      case '--no-redact': o.redact = false; break;
      case '--demo':
        if (inline !== null) o.demo = inline;
        else if (argv[i + 1] && !argv[i + 1].startsWith('-')) o.demo = argv[++i];
        else o.demo = 'homelab';
        break;
      case '-q': case '--quiet': o.quiet = true; break;
      case '-h': case '--help': o.help = true; break;
      case '-v': case '--version': o.version = true; break;
      default:
        if (a.startsWith('-')) throw new Error(`Unknown option: ${a} (see --help)`);
        o.files.push(a);
    }
  }
  if (o.year !== undefined && !(o.year > 1970 && o.year < 3000)) throw new Error('--year expects something like 2026');
  if (o.logYear !== undefined && !(o.logYear > 1970 && o.logYear < 3000)) throw new Error('--log-year expects something like 2026');
  return o;
}

function parseDate(s, endOfDay) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s.trim());
  if (!m) throw new Error(`Could not understand the date "${s}". Use YYYY-MM-DD or YYYY-MM-DDTHH:MM.`);
  const ts = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return endOfDay && !m[4] ? ts + DAY : ts;
}

/** "Now" as wall clock milliseconds, matching how log timestamps are stored. */
function wallNow() {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
}

function resolveRange(o) {
  if (o.all) return { since: -Infinity, until: Infinity, kind: 'all' };
  if (o.year) return { since: Date.UTC(o.year, 0, 1), until: Date.UTC(o.year + 1, 0, 1), kind: 'year', year: o.year };
  if (o.last) {
    const m = /^(\d+)\s*([dwmy])$/i.exec(o.last);
    if (!m) throw new Error('--last expects something like 30d, 12w, 6m or 1y');
    const mult = { d: 1, w: 7, m: 30.44, y: 365.25 }[m[2].toLowerCase()];
    const until = wallNow() + 60000;
    return { since: until - Math.round(+m[1] * mult * DAY), until, kind: 'last' };
  }
  if (o.since || o.until) {
    return { since: o.since ? parseDate(o.since) : -Infinity, until: o.until ? parseDate(o.until, true) : Infinity, kind: 'custom' };
  }
  return null; // decided after reading the logs
}

function periodLabel(range, span) {
  if (range.kind === 'year') return String(range.year);
  if (!span) return String(new Date().getFullYear());
  const y1 = span.from.slice(0, 4);
  const y2 = span.to.slice(0, 4);
  return y1 === y2 ? y1 : `${y1}/${y2.slice(2)}`;
}

const tty = process.stderr.isTTY;
const c = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = (s) => c(1, s);
const dim = (s) => c(2, s);
const green = (s) => c(32, s);
const yellow = (s) => c(33, s);

export async function main(argv) {
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  if (o.help) { process.stdout.write(HELP); return 0; }
  if (o.version) { console.log(pkg.version); return 0; }
  const log = (...a) => { if (!o.quiet) console.error(...a); };

  let range;
  try {
    range = resolveRange(o);
  } catch (e) {
    console.error(e.message);
    return 2;
  }

  // ----- figure out what to read -----
  let readers = []; // { label, kind, run(analyzer) }
  let demoInfo = null;

  if (o.demo) {
    let gen;
    try {
      gen = generatePersona(o.demo);
    } catch (e) {
      console.error(e.message);
      return 2;
    }
    demoInfo = { name: o.demo, title: gen.title };
    const refTs = Date.UTC(gen.logYear || 2026, 11, 31, 23, 59);
    for (const f of gen.files) {
      readers.push({
        label: `demo:${o.demo}/${f.name}`,
        kind: f.kind,
        run: async (an) => {
          for (const line of f.lines) f.kind === 'ssh' ? an.addLine(line, { refTs }) : an.addFail2banLine(line);
        },
      });
    }
  } else {
    const stdinBuffer = [];
    if (o.stdin) {
      await readStreamLines(process.stdin, (l) => stdinBuffer.push(l));
      const refTs = o.logYear ? Date.UTC(o.logYear, 11, 31, 23, 59) : wallNow();
      readers.push({ label: 'stdin', kind: 'ssh', run: async (an) => stdinBuffer.forEach((l) => an.addLine(l, { refTs })) });
    }

    let files = [];
    for (const f of o.files) files.push(...expandPath(f));
    if (!o.stdin && !o.journal && !files.length) {
      files = findDefaultSshLogs();
      if (!files.length) {
        if (hasJournalctl()) {
          log(dim('No auth.log or secure file found, reading from journald.'));
          o.journal = true;
        } else {
          console.error('Could not find any SSH logs. Point me at them with --file, or use --journal / --stdin.');
          return 1;
        }
      }
    }

    const missing = files.filter((f) => !fs.existsSync(f));
    if (missing.length) {
      console.error(`File not found: ${missing.join(', ')}`);
      return 1;
    }
    const unreadable = files.filter((f) => !canRead(f));
    if (unreadable.length) {
      console.error(`Permission denied reading ${unreadable.join(', ')}.`);
      console.error('Auth logs are usually root-only. Try: sudo npx ssh-wrapped');
      return 1;
    }

    for (const file of files) {
      const refTs = o.logYear ? Date.UTC(o.logYear, 11, 31, 23, 59) : fs.statSync(file).mtimeMs;
      readers.push({ label: file, kind: 'ssh', run: (an) => readFileLines(file, (l) => an.addLine(l, { refTs })) });
    }
    if (o.journal) {
      readers.push({ label: 'journald', kind: 'ssh', journal: true, run: (an) => readJournal((l) => an.addLine(l, { refTs: wallNow() }), { since: an.since, until: an.until }) });
    }

    if (o.f2bEnabled) {
      let f2b = [];
      for (const f of o.fail2ban) f2b.push(...expandFail2ban(f));
      if (!o.fail2ban.length) f2b = findDefaultFail2banLogs().filter(canRead);
      for (const file of f2b.filter((f) => fs.existsSync(f))) {
        readers.push({ label: file, kind: 'fail2ban', run: (an) => readFileLines(file, (l) => an.addFail2banLine(l)) });
      }
    }
  }

  if (!readers.length) {
    console.error('Nothing to read.');
    return 1;
  }

  // ----- read & analyze -----
  const run = async (r, announce) => {
    const an = new Analyzer({ since: r.since, until: r.until });
    for (const reader of readers) {
      if (announce) log(dim(`  reading ${reader.label}`));
      try {
        await reader.run(an);
      } catch (e) {
        console.error(yellow(`  could not read ${reader.label}: ${e.message}`));
      }
    }
    return an;
  };

  if (!o.quiet) log(bold('SSH Wrapped') + dim(` ${pkg.version}${demoInfo ? ` · demo "${demoInfo.name}": ${demoInfo.title}` : ''}`));

  let analyzer;
  if (range) {
    analyzer = await run(range, true);
  } else {
    // Default: the calendar year of the latest entry. In early January, look back at last year instead.
    const probe = await run({ since: -Infinity, until: Infinity }, true);
    let yr;
    if (Number.isFinite(probe.latestTs)) {
      const latest = new Date(probe.latestTs);
      yr = latest.getUTCFullYear();
      if (latest.getUTCMonth() === 0 && latest.getUTCDate() < 8 && probe.yearCounts.get(yr - 1)) yr -= 1;
    } else {
      yr = new Date().getFullYear();
    }
    range = { since: Date.UTC(yr, 0, 1), until: Date.UTC(yr + 1, 0, 1), kind: 'year', year: yr };
    analyzer = await run(range, false);
  }

  let geo = null;
  if (o.geo) {
    try {
      geo = loadGeo({ country: o.geoCountry, asn: o.geoAsn });
    } catch (e) {
      console.error(yellow(`  geo lookups disabled: ${e.message}`));
    }
  }

  const stats = analyzer.finish(geo, { redact: o.redact });
  const label = periodLabel(range, stats.span);
  const meta = {
    label,
    year: range.kind === 'year' ? range.year : stats.span ? +stats.span.to.slice(0, 4) : new Date().getFullYear(),
    range: range.kind,
    attribution: geo && stats.totals.uniqueIps ? geo.attribution : null,
    generatedAt: new Date().toISOString(),
    demo: demoInfo ? demoInfo.name : null,
    tool: `ssh-wrapped ${pkg.version}`,
  };

  if (!stats.span && analyzer.sshdLines > 0) {
    const years = [...analyzer.yearCounts.keys()].sort();
    log(yellow(`  No SSH activity in this time frame. Your logs cover ${years.join(', ')}. Try --year ${years[years.length - 1]} or --all.`));
  } else if (!analyzer.sshdLines) {
    log(yellow('  No sshd entries found in these logs. The page will be a very short one.'));
  }

  const out = path.resolve(o.out || `ssh-wrapped-${label.replace('/', '-')}${demoInfo ? '-demo-' + demoInfo.name : ''}.html`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, renderHtml(stats, meta));
  let jsonOut = null;
  if (o.json) {
    jsonOut = out.replace(/\.html?$/i, '') + '.json';
    fs.writeFileSync(jsonOut, JSON.stringify({ meta, stats }, null, 2));
  }
  fixOwnership([out, jsonOut].filter(Boolean));

  const t = stats.totals;
  log('');
  log(`  ${bold(t.attempts.toLocaleString('en-US'))} failed logins from ${bold(t.uniqueIps.toLocaleString('en-US'))} hosts` +
    (stats.geo && t.countries ? ` in ${bold(t.countries)} countries` : '') +
    (stats.span ? dim(` (${stats.span.from} to ${stats.span.to})`) : ''));
  if (t.breaches) log(yellow(`  Heads up: ${t.breaches} address(es) failed a lot and then logged in. Check the "Plot twist" slide.`));
  log(`  ${green('✔')} ${out}`);
  if (jsonOut) log(`  ${green('✔')} ${jsonOut}`);
  if (!o.open) log(dim('  Open it in a browser. Everything stays on this machine.'));

  if (o.open) openInBrowser(out);
  return 0;
}

function fixOwnership(files) {
  // When run through sudo, or in Docker with PUID/PGID set, hand the output back to the real user.
  const uid = Number(process.env.PUID || process.env.SUDO_UID);
  const gid = Number(process.env.PGID || process.env.SUDO_GID);
  if (!process.getuid || process.getuid() !== 0 || !uid) return;
  for (const f of files) {
    try {
      fs.chownSync(f, uid, gid || uid);
    } catch {
      /* not fatal */
    }
  }
}

function openInBrowser(file) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', file] : [file];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => console.error(dim(`  Could not open a browser. Open ${file} yourself.`)));
    child.unref();
  } catch {
    console.error(dim(`  Could not open a browser. Open ${file} yourself.`));
  }
}
