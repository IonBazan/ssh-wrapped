// Finding and reading log files, journald and stdin.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';

const SSH_LOG_RE = /^(auth\.log|secure)(?:\.(\d+)|-(\d{8}))?(\.gz)?$/;
const F2B_LOG_RE = /^(fail2ban\.log)(?:\.(\d+)|-(\d{8}))?(\.gz)?$/;

/** Sort rotated logs oldest first: name.12.gz, ..., name.1, name-20260101, name */
function rotationOrder(re) {
  return (a, b) => {
    const ka = key(path.basename(a));
    const kb = key(path.basename(b));
    return ka.base.localeCompare(kb.base) || ka.order - kb.order;
  };
  function key(name) {
    const m = re.exec(name);
    if (!m) return { base: name, order: 0 };
    if (m[2]) return { base: m[1], order: -Number(m[2]) };
    if (m[3]) return { base: m[1], order: Number(m[3]) - 1e9 };
    return { base: m[1], order: 1 };
  }
}

function listDir(dir, re) {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => re.test(f))
      .map((f) => path.join(dir, f))
      .filter((f) => fs.statSync(f).isFile())
      .sort(rotationOrder(re));
  } catch {
    return [];
  }
}

/** Expands a user supplied path: a file, a directory, or a simple wildcard in the file name. */
export function expandPath(p, re = SSH_LOG_RE) {
  if (p.includes('*') || p.includes('?')) {
    const dir = path.dirname(p);
    const pattern = new RegExp(
      '^' + path.basename(p).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$',
    );
    let files = [];
    try {
      files = fs.readdirSync(dir).filter((f) => pattern.test(f)).map((f) => path.join(dir, f));
    } catch {
      /* missing dir */
    }
    return files.filter((f) => fs.statSync(f).isFile()).sort(rotationOrder(re));
  }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) return listDir(p, re);
  return [p];
}

export function findDefaultSshLogs(dir = '/var/log') {
  return listDir(dir, SSH_LOG_RE);
}

export function findDefaultFail2banLogs(dir = '/var/log') {
  return listDir(dir, F2B_LOG_RE);
}

export function expandFail2ban(p) {
  return expandPath(p, F2B_LOG_RE);
}

export function canRead(file) {
  try {
    fs.accessSync(file, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export function hasJournalctl() {
  try {
    return spawnSync('journalctl', ['--version'], { stdio: 'ignore' }).status === 0;
  } catch {
    return false;
  }
}

function isGzip(file) {
  if (file.endsWith('.gz')) return true;
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(2);
    fs.readSync(fd, buf, 0, 2, 0);
    fs.closeSync(fd);
    return buf[0] === 0x1f && buf[1] === 0x8b;
  } catch {
    return false;
  }
}

/** Calls onLine(line) for each line in the file, transparently handling .gz */
export async function readFileLines(file, onLine) {
  let stream = fs.createReadStream(file);
  if (isGzip(file)) stream = stream.pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) onLine(line);
}

export async function readStreamLines(input, onLine) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) onLine(line);
}

const fmtJournalDate = (ts) => new Date(ts).toISOString().slice(0, 19).replace('T', ' ');

/** Streams sshd lines out of journald in short-iso format. */
export async function readJournal(onLine, { since, until } = {}) {
  const args = ['-t', 'sshd', '-t', 'sshd-session', '-t', 'sshd-auth', '-o', 'short-iso', '--no-pager', '-q'];
  // Range bounds are wall-clock times, which is also how journalctl reads them.
  if (Number.isFinite(since)) args.push('--since', fmtJournalDate(since));
  if (Number.isFinite(until)) args.push('--until', fmtJournalDate(until));
  const child = spawn('journalctl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  await readStreamLines(child.stdout, onLine);
  const code = await new Promise((resolve) => child.on('close', resolve));
  if (code !== 0 && stderr) throw new Error(`journalctl failed: ${stderr.trim()}`);
}
