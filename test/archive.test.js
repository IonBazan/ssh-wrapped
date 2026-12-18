import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { expandInputs, selectLogs, forEachLine } from '../src/archive.js';
import { createSite } from '../src/site.js';

const LINE = 'Dec  1 10:00:00 host sshd[1]: Failed password for root from 1.2.3.4 port 1 ssh2\n';

function tar(files) {
  const parts = [];
  for (const [name, body] of files) {
    const h = Buffer.alloc(512);
    h.write(name, 0);
    h.write('0000644\0', 100);
    h.write(body.length.toString(8).padStart(11, '0') + '\0', 124);
    h.write('00000000000\0', 136);
    h.write('0', 156);
    h.write('ustar\0', 257);
    parts.push(h, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

function zip(files) {
  // Minimal writer: deflate, no data descriptors.
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, body] of files) {
    const data = zlib.deflateRawSync(body);
    const n = Buffer.from(name);
    const crc = zlib.crc32 ? zlib.crc32(body) : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(8, 10);
    c.writeUInt16LE((56 << 9) | (12 << 5) | 1, 14); // 2036-12-01
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(body.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    central.push(c, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const input = (path, buf) => ({ path, data: new Uint8Array(buf), mtime: 0 });

test('unpacks .tgz with gzipped rotated logs inside', async () => {
  const archive = zlib.gzipSync(tar([
    ['var/log/auth.log', Buffer.from(LINE)],
    ['var/log/auth.log.2.gz', zlib.gzipSync(LINE)],
    ['var/log/auth.log.1', Buffer.from(LINE)],
    ['var/log/fail2ban.log', Buffer.from('2026-12-01 10:00:00,000 fail2ban.actions [1]: NOTICE [sshd] Ban 1.2.3.4\n')],
  ]));
  const sel = selectLogs(await expandInputs([input('logs.tgz', archive)]));
  assert.deepEqual(sel.ssh.map((e) => e.path), ['logs/var/log/auth.log.2.gz', 'logs/var/log/auth.log.1', 'logs/var/log/auth.log']);
  assert.deepEqual(sel.fail2ban.map((e) => e.path), ['logs/var/log/fail2ban.log']);
  assert.equal(new TextDecoder().decode(sel.ssh[0].bytes), LINE);
});

test('unpacks .zip, skips junk and avoids double counting syslog', async () => {
  const archive = zip([
    ['logs/auth.log', Buffer.from(LINE)],
    ['logs/syslog', Buffer.from(LINE)],
    ['logs/notes.txt', Buffer.from('hello\n')],
    ['logs/system.journal', Buffer.from('LPKSHHRH\0\0\0binary')],
    ['__MACOSX/logs/._auth.log', Buffer.from('junk')],
  ]);
  const entries = await expandInputs([input('logs.zip', archive)]);
  assert.equal(entries[0].mtime, Date.UTC(2036, 11, 1));
  const sel = selectLogs(entries);
  assert.deepEqual(sel.ssh.map((e) => e.path), ['logs/logs/auth.log']);
  const reasons = Object.fromEntries(sel.skipped.map((s) => [s.path.split('/').pop(), s.reason]));
  assert.match(reasons.syslog, /already there/);
  assert.match(reasons['notes.txt'], /no sshd/);
  assert.match(reasons['system.journal'], /binary/);
});

test('uses a plain file with sshd lines when nothing is named auth.log', async () => {
  const sel = selectLogs(await expandInputs([input('export.gz', zlib.gzipSync(LINE + LINE))]));
  assert.equal(sel.ssh.length, 1);
  const lines = [];
  forEachLine(sel.ssh[0].bytes, (l) => lines.push(l));
  assert.equal(lines.length, 2);
});

test('forEachLine handles CRLF and lines split across chunks', () => {
  const big = 'x'.repeat(5 * 1024 * 1024);
  const lines = [];
  forEachLine(new TextEncoder().encode(`a\r\n${big}\nlast`), (l) => lines.push(l.length));
  assert.deepEqual(lines, [1, big.length, 4]);
});

test('the site serves only what the browser needs', async () => {
  const site = createSite();
  const paths = site.paths();
  for (const p of ['index.html', 'site/worker.js', 'src/archive.js', 'src/web/slides.js', 'geo/dbip-asn-ipv4.mmdb.gz', 'examples/siege.html', 'samples/homelab.tgz']) {
    assert.ok(paths.includes(p), p);
  }
  for (const p of ['src/cli.js', 'src/sources.js', 'src/serve.js', 'package.json']) assert.ok(!paths.includes(p), p);
  const index = (await site.get('index.html')).body.toString();
  assert.doesNotMatch(index, /__VERSION__/);
  // Every module the worker imports must be on the list.
  for (const p of ['site/worker.js', 'src/archive.js', 'src/pipeline.js', 'src/analyzer.js', 'src/geocore.js']) {
    const src = (await site.get(p)).body.toString();
    for (const [, rel] of src.matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) {
      const target = new URL(rel, `http://x/${p}`).pathname.slice(1);
      assert.ok(site.has(target), `${p} imports ${target}`);
    }
  }
});

test('sample archives go through the browser path', async () => {
  const site = createSite();
  const { body } = await site.get('samples/friendly.tgz');
  const sel = selectLogs(await expandInputs([input('friendly.tgz', body)]));
  assert.ok(sel.ssh.length > 5);
  assert.ok(sel.ssh.at(-1).path.endsWith('secure'));
});
