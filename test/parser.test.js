import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEnvelope, classifySshd, isSshd, parseFail2banLine } from '../src/parser.js';
import { isLocalIp } from '../src/analyzer.js';

test('parses rsyslog high precision timestamps', () => {
  const e = parseEnvelope('2026-10-19T20:01:02.123456+01:00 nas sshd[1234]: Invalid user admin from 1.2.3.4 port 5555');
  assert.equal(new Date(e.ts).toISOString(), '2026-10-19T20:01:02.000Z');
  assert.equal(e.host, 'nas');
  assert.equal(e.prog, 'sshd');
  assert.equal(e.pid, '1234');
  assert.match(e.msg, /^Invalid user/);
});

test('parses journalctl short-iso output', () => {
  const e = parseEnvelope('2026-10-19T20:01:02+0100 nas sshd-session[99]: Accepted publickey for alex from 10.0.0.2 port 1 ssh2');
  assert.equal(e.prog, 'sshd-session');
  assert.ok(isSshd(e.prog));
});

test('guesses the year for classic syslog lines', () => {
  const ref = Date.UTC(2027, 0, 10);
  const dec = parseEnvelope('Dec 31 23:59:59 box sshd[1]: x', { refTs: ref });
  const jan = parseEnvelope('Jan  9 08:00:00 box sshd[1]: x', { refTs: ref });
  assert.equal(new Date(dec.ts).getUTCFullYear(), 2026);
  assert.equal(new Date(jan.ts).getUTCFullYear(), 2027);
});

test('classifies the usual sshd messages', () => {
  assert.deepEqual(classifySshd('Failed password for invalid user test from 1.2.3.4 port 22 ssh2'), {
    type: 'fail', method: 'password', invalid: true, user: 'test', ip: '1.2.3.4', count: 1, password: true,
  });
  assert.equal(classifySshd('Failed password for root from 1.2.3.4 port 22 ssh2').user, 'root');
  assert.equal(classifySshd('Invalid user  from 1.2.3.4 port 22').user, '');
  assert.equal(classifySshd('Accepted publickey for alex from 10.0.0.2 port 51234 ssh2: ED25519 SHA256:abc').type, 'accept');
  assert.equal(classifySshd('Connection closed by authenticating user root 1.2.3.4 port 3 [preauth]').authenticating, true);
  assert.equal(classifySshd('Disconnected from invalid user oracle 1.2.3.4 port 3 [preauth]').user, 'oracle');
  assert.equal(classifySshd('Did not receive identification string from 1.2.3.4 port 5').type, 'scan');
  assert.equal(classifySshd('Connection closed by 1.2.3.4 port 5 [preauth]').plain, true);
  assert.equal(classifySshd('pam_unix(sshd:session): session opened for user alex(uid=1000) by (uid=0)'), null);
});

test('expands "message repeated" lines', () => {
  const e = classifySshd('message repeated 3 times: [ Failed password for root from 1.2.3.4 port 22 ssh2]');
  assert.equal(e.count, 3);
  assert.equal(e.user, 'root');
});

test('parses fail2ban bans', () => {
  const b = parseFail2banLine('2026-12-16 20:01:02,123 fail2ban.actions        [811]: NOTICE  [sshd] Ban 1.2.3.4');
  assert.equal(b.ip, '1.2.3.4');
  assert.equal(b.jail, 'sshd');
  assert.equal(parseFail2banLine('2026-12-16 20:11:02,123 fail2ban.actions        [811]: NOTICE  [sshd] Unban 1.2.3.4'), null);
});

test('knows which addresses are local', () => {
  for (const ip of ['10.1.2.3', '192.168.1.1', '172.20.0.5', '127.0.0.1', '100.101.7.9', 'fd12:3456::1', 'fe80::1', '::1']) assert.ok(isLocalIp(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2a01:4f8::1']) assert.ok(!isLocalIp(ip), ip);
});
