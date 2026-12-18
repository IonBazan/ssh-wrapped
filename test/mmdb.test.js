import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIp } from '../src/mmdb.js';
import { loadGeo } from '../src/geo.js';

test('parses IPv4 and IPv6 addresses', () => {
  assert.deepEqual([...parseIp('1.2.3.4')], [1, 2, 3, 4]);
  assert.deepEqual([...parseIp('::ffff:1.2.3.4')], [1, 2, 3, 4]);
  assert.equal(parseIp('2001:db8::1').length, 16);
  assert.deepEqual([...parseIp('2001:db8::1')], [0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual([...parseIp('::')], new Array(16).fill(0));
  assert.deepEqual([...parseIp('fe80::1%eth0')].slice(0, 2), [0xfe, 0x80]);
  assert.deepEqual([...parseIp('64:ff9b::10.0.0.1')].slice(12), [10, 0, 0, 1]);
  for (const bad of ['1.2.3', '256.1.1.1', '1::2::3', 'nope', '1:2:3:4:5:6:7:8:9', '']) assert.equal(parseIp(bad), null, bad);
});

test('bundled databases answer known lookups', () => {
  const geo = loadGeo();
  assert.ok(geo, 'geo/ databases are present');
  assert.deepEqual(geo.lookup('8.8.8.8'), { cc: 'US', asn: 15169, org: 'Google LLC' });
  assert.equal(geo.lookup('2001:4860:4860::8888').asn, 15169);
  assert.equal(geo.lookup('::ffff:1.1.1.1').asn, 13335);
  assert.deepEqual(geo.lookup('192.168.1.1'), {});
  assert.deepEqual(geo.lookup('not an ip'), {});
});
