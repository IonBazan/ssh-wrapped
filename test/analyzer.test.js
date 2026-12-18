import test from 'node:test';
import assert from 'node:assert/strict';
import { Analyzer } from '../src/analyzer.js';
import { generatePersona, PERSONA_NAMES } from '../src/demo.js';
import { loadGeo } from '../src/geo.js';
import { renderHtml } from '../src/render.js';

const geo = loadGeo();

function analyze(name, range) {
  const gen = generatePersona(name);
  const an = new Analyzer(range);
  const refTs = Date.UTC(gen.logYear || 2026, 11, 31);
  for (const f of gen.files) for (const l of f.lines) (f.kind === 'ssh' ? an.addLine(l, { refTs }) : an.addFail2banLine(l));
  return an.finish(geo);
}

test('one session with several passwords counts as one attempt', () => {
  const an = new Analyzer();
  const lines = [
    '2026-03-01T10:00:00+00:00 h sshd[10]: Invalid user bob from 203.0.113.5 port 4000',
    '2026-03-01T10:00:02+00:00 h sshd[10]: Failed password for invalid user bob from 203.0.113.5 port 4000 ssh2',
    '2026-03-01T10:00:04+00:00 h sshd[10]: Failed password for invalid user bob from 203.0.113.5 port 4000 ssh2',
    '2026-03-01T10:00:05+00:00 h sshd[10]: Connection closed by invalid user bob 203.0.113.5 port 4000 [preauth]',
    '2026-03-01T10:05:00+00:00 h sshd[11]: Accepted publickey for alex from 192.168.1.2 port 4001 ssh2',
    '2026-03-01T10:06:00+00:00 h sshd[12]: Connection closed by 198.51.100.9 port 4002 [preauth]',
  ];
  lines.forEach((l) => an.addLine(l));
  const s = an.finish(null);
  assert.equal(s.totals.attempts, 1);
  assert.equal(s.totals.passwords, 2);
  assert.equal(s.totals.successes, 1);
  assert.equal(s.totals.scanners, 1);
  assert.equal(s.topUsers[0].user, 'bob');
});

test('time range filters events', () => {
  const s = analyze('homelab', { since: Date.UTC(2026, 9, 1), until: Date.UTC(2026, 10, 1) });
  assert.equal(s.span.from, '2026-10-01');
  assert.equal(s.span.to, '2026-10-31');
  assert.equal(s.months.length, 1);
});

test('empty logs produce an empty but valid result', () => {
  const s = analyze('empty');
  assert.equal(s.totals.attempts, 0);
  assert.equal(s.totals.successes, 0);
  assert.equal(s.span, null);
  assert.ok(renderHtml(s, { label: '2026', year: 2026 }).includes('wrapped-data'));
});

test('only successful logins', () => {
  const s = analyze('perfect');
  assert.equal(s.totals.attempts, 0);
  assert.ok(s.totals.successes > 100);
  assert.equal(s.totals.breaches, 0);
});

test('mostly successful logins with a few local typos', () => {
  const s = analyze('friendly');
  assert.ok(s.totals.successes > s.totals.attempts * 5);
  assert.ok(s.allLocal);
  assert.equal(s.totals.breaches, 0, 'typos from the LAN are not a break-in');
  assert.equal(s.topUsers[0].personal, 'you');
});

test('only local addresses: no geo, no false alarms', () => {
  const s = analyze('lan');
  assert.ok(s.allLocal);
  assert.equal(s.totals.countries, 0);
  assert.equal(s.topAsns.length, 0);
  assert.ok(s.topIps.every((x) => x.local));
});

test('break-in after many failures is flagged', () => {
  const s = analyze('siege');
  assert.equal(s.totals.breaches, 1);
  assert.equal(s.breaches[0].user, 'deploy');
  assert.ok(s.fail2ban.bans > 0);
});

test('own usernames and hostnames are hidden by default', () => {
  const s = analyze('homelab');
  const names = s.topUsers.map((u) => u.user).concat(s.personalHits.map((p) => p.user));
  assert.ok(!names.includes('alex'));
  assert.ok(!names.includes('nas'));
});

test('geo lookups use the bundled databases', () => {
  const s = analyze('homelab');
  assert.ok(s.topCountries.length > 3);
  assert.ok(s.topAsns[0].org);
});

test('usernames cannot inject template placeholders', () => {
  const s = analyze('homelab');
  s.topUsers[1].user = '__JS__ __DATA__ <script>alert(1)</script>';
  const html = renderHtml(s, { label: '2026', year: 2026 });
  assert.ok(html.includes('__JS__ __DATA__ &lt;script&gt;'));
  assert.equal(html.split('<script>alert(1)').length, 1);
});

test('every demo builds', () => {
  for (const name of PERSONA_NAMES) {
    const s = analyze(name);
    const html = renderHtml(s, { label: '2026', year: 2026 });
    assert.ok(html.startsWith('<!DOCTYPE html>'), name);
    assert.ok(!html.includes('__DATA__') && !html.includes('__FONT__') && !html.includes('__SLIDES__'), name);
    // Slides are pre-rendered so viewers without JavaScript (iOS Files preview) still show them.
    assert.ok(/<div class="slides" id="slides">\s*<section class="slide/.test(html), name);
  }
});
