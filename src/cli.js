import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { analyze, buildMeta, emptyHint, endOfYear, resolveRange, wallNow } from './pipeline.js';
import { loadGeo } from './geo.js';
import { renderHtml } from './render.js';
import { serve } from './serve.js';
import { demoReaders, PERSONA_NAMES } from './demo.js';
import {
  canRead, expandFail2ban, expandPath, findDefaultFail2banLogs, findDefaultSshLogs,
  hasJournalctl, readFileLines, readJournal, readStreamLines,
} from './sources.js';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');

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

Browser version
      --serve             Run the landing page and in-browser generator locally
      --port <n>          Port for --serve (default 8022)
      --host <addr>       Address for --serve (default 127.0.0.1, 0.0.0.0 for your LAN)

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
  npx ssh-wrapped --serve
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
      case '--serve': o.serve = true; break;
      case '--port': o.port = Number(val()); o.portFixed = true; break;
      case '--host': o.host = val(); break;
      case '-q': case '--quiet': o.quiet = true; break;
      case '-h': case '--help': o.help = true; break;
      case '-v': case '--version': o.version = true; break;
      default:
        if (a.startsWith('-')) throw new Error(`Unknown option: ${a} (see --help)`);
        o.files.push(a);
    }
  }
  if (o.year !== undefined && !(o.year > 1970 && o.year < 3000)) throw new Error('--year expects something like 2026');
  if (o.port !== undefined && !(Number.isInteger(o.port) && o.port > 0 && o.port < 65536)) throw new Error('--port expects a number like 8022');
  if (o.logYear !== undefined && !(o.logYear > 1970 && o.logYear < 3000)) throw new Error('--log-year expects something like 2026');
  return o;
}

class CliError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

/** Works out what to read: a demo, stdin, files, journald, fail2ban. Returns { readers, demoInfo }. */
async function collectReaders(o, log) {
  if (o.demo) {
    try {
      const { gen, readers } = demoReaders(o.demo);
      return { readers, demoInfo: { name: o.demo, title: gen.title } };
    } catch (e) {
      throw new CliError(e.message, 2);
    }
  }

  const readers = []; // { label, kind, run(analyzer) }
  const refFor = (fallback) => (o.logYear ? endOfYear(o.logYear) : fallback);
  if (o.stdin) {
    const lines = [];
    await readStreamLines(process.stdin, (l) => lines.push(l));
    const refTs = refFor(wallNow());
    readers.push({ label: 'stdin', kind: 'ssh', run: async (an) => lines.forEach((l) => an.addLine(l, { refTs })) });
  }

  let files = o.files.flatMap((f) => expandPath(f));
  if (!o.stdin && !o.journal && !files.length) {
    files = findDefaultSshLogs();
    if (!files.length) {
      if (!hasJournalctl()) throw new CliError('Could not find any SSH logs. Point me at them with --file, or use --journal / --stdin.');
      log(dim('No auth.log or secure file found, reading from journald.'));
      o.journal = true;
    }
  }

  const missing = files.filter((f) => !fs.existsSync(f));
  if (missing.length) throw new CliError(`File not found: ${missing.join(', ')}`);
  const unreadable = files.filter((f) => !canRead(f));
  if (unreadable.length) {
    throw new CliError(`Permission denied reading ${unreadable.join(', ')}.\nAuth logs are usually root-only. Try: sudo npx ssh-wrapped`);
  }

  for (const file of files) {
    const refTs = refFor(fs.statSync(file).mtimeMs);
    readers.push({ label: file, kind: 'ssh', run: (an) => readFileLines(file, (l) => an.addLine(l, { refTs })) });
  }
  if (o.journal) {
    readers.push({ label: 'journald', kind: 'ssh', run: (an) => readJournal((l) => an.addLine(l, { refTs: wallNow() }), { since: an.since, until: an.until }) });
  }

  if (o.f2bEnabled) {
    const f2b = o.fail2ban.length ? o.fail2ban.flatMap((f) => expandFail2ban(f)) : findDefaultFail2banLogs().filter(canRead);
    for (const file of f2b.filter((f) => fs.existsSync(f))) {
      readers.push({ label: file, kind: 'fail2ban', run: (an) => readFileLines(file, (l) => an.addFail2banLine(l)) });
    }
  }

  if (!readers.length) throw new CliError('Nothing to read.');
  return { readers, demoInfo: null };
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
  if (o.serve) return runServer(o, log);

  let range;
  try {
    range = resolveRange(o);
  } catch (e) {
    console.error(e.message);
    return 2;
  }

  let readers;
  let demoInfo;
  try {
    ({ readers, demoInfo } = await collectReaders(o, log));
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    console.error(e.message);
    return e.code;
  }

  // ----- read & analyze -----
  log(bold('SSH Wrapped') + dim(` ${pkg.version}${demoInfo ? ` · demo "${demoInfo.name}": ${demoInfo.title}` : ''}`));

  let analyzer;
  ({ analyzer, range } = await analyze(readers, range, {
    onRead: (label, first) => { if (first) log(dim(`  reading ${label}`)); },
    onError: (label, e) => console.error(yellow(`  could not read ${label}: ${e.message}`)),
  }));

  let geo = null;
  if (o.geo) {
    try {
      geo = loadGeo({ country: o.geoCountry, asn: o.geoAsn });
    } catch (e) {
      console.error(yellow(`  geo lookups disabled: ${e.message}`));
    }
  }

  const stats = analyzer.finish(geo, { redact: o.redact });
  const meta = buildMeta({ range, stats, geo, demo: demoInfo ? demoInfo.name : null, tool: `ssh-wrapped ${pkg.version}` });
  const label = meta.label;

  const hint = emptyHint(analyzer, stats);
  if (hint?.kind === 'range') log(yellow(`  ${hint.text} Try --year ${hint.years[hint.years.length - 1]} or --all.`));
  else if (hint) log(yellow(`  ${hint.text} The page will be a very short one.`));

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

async function runServer(o, log) {
  const host = o.host || '127.0.0.1';
  let srv;
  try {
    srv = await serve({ host, port: o.port || 8022, portFixed: !!o.portFixed, log: (m) => console.error(yellow(m)) });
  } catch (e) {
    console.error(e.message);
    return 1;
  }
  log(bold('SSH Wrapped') + dim(` ${pkg.version} · browser version`));
  log('');
  for (const u of srv.urls) log(`  ${green('➜')} ${u}`);
  log('');
  if (host === '0.0.0.0' || host === '::') log(dim('  Reachable from your network. Logs you drop in are still only read by the browser that opened the page.'));
  log(dim('  Drop your logs into the page. Nothing is uploaded, not even to this server. Ctrl+C to stop.'));
  if (o.open) openInBrowser(srv.urls[0]);
  return new Promise((resolve) => {
    const stop = () => srv.close().then(() => resolve(0));
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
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
