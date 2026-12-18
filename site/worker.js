// Runs in a Web Worker: unpacks the dropped files, reads the logs, looks up
// countries and ISPs and builds the finished report page. Nothing here talks to
// anything except this same site (for the geo databases and page template).

import { expandInputs, selectLogs, forEachLine } from '../src/archive.js';
import { analyze, buildMeta, emptyHint, endOfYear, resolveRange } from '../src/pipeline.js';
import { MmdbReader } from '../src/mmdb.js';
import { createGeo, splitByVersion, DBIP_ATTRIBUTION } from '../src/geocore.js';
import { assembleHtml } from '../src/assemble.js';

const asset = (p) => new URL(`../${p}`, import.meta.url);
const post = (msg) => self.postMessage(msg);
const progress = (stage, detail, pct) => post({ type: 'progress', stage, detail, pct });

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (msg.type !== 'run') return;
  try {
    post({ type: 'done', ...(await run(msg)) });
  } catch (e) {
    post({ type: 'error', message: e?.message || String(e) });
  }
};

let unpacked = null; // kept between runs, so changing an option doesn't unpack again
let unpackedKey = null;

async function run({ files, options, version }) {
  const key = files.map((f) => `${f.path}:${f.data.size}:${f.mtime}`).join('|');
  if (key !== unpackedKey) {
    progress('unpack', 'Unpacking', 0);
    const entries = await expandInputs(files, (p) => progress('unpack', `Unpacking ${p}`));
    unpacked = selectLogs(entries);
    unpackedKey = key;
  }
  const { ssh, fail2ban, skipped } = unpacked;
  if (!ssh.length && !fail2ban.length) {
    const why = skipped.length ? ` Skipped: ${skipped.slice(0, 6).map((s) => `${s.path} (${s.reason})`).join(', ')}.` : '';
    throw new Error(`No SSH logs in there. Look for auth.log* or secure* (or a journalctl export).${why}`);
  }

  const logYear = options.logYear ? Number(options.logYear) : null;
  const refFor = (e) => (logYear ? endOfYear(logYear) : e.mtime || Date.now());
  const readers = [
    ...ssh.map((e) => ({ label: e.path, run: (an) => forEachLine(e.bytes, (l) => an.addLine(l, { refTs: refFor(e) })) })),
    ...fail2ban.map((e) => ({ label: e.path, run: (an) => forEachLine(e.bytes, (l) => an.addFail2banLine(l)) })),
  ];
  const errors = [];
  const range = resolveRange(options.range || {});
  const steps = range ? readers.length : readers.length * 2; // without a range, the logs are read twice
  let step = 0;
  const { analyzer, range: used } = await analyze(readers, range, {
    onRead: (label) => progress('read', `Reading ${label}`, Math.round((step++ / steps) * 100)),
    onError: (label, e) => errors.push(`${label}: ${e.message}`),
  });

  let geo = null;
  if (options.geo) {
    try {
      geo = await loadGeo(analyzer.hasPublicIpv6());
    } catch (e) {
      errors.push(`Countries and ISPs skipped: ${e.message}`);
    }
  }

  progress('render', 'Building your page');
  const stats = analyzer.finish(geo, { redact: options.redact !== false });
  const meta = buildMeta({ range: used, stats, geo, tool: `ssh-wrapped web ${version}` });
  const html = assembleHtml(await templateParts(), { meta, stats }, self.SSHWrappedSlides.renderSlides);
  return {
    html,
    label: meta.label,
    totals: stats.totals,
    span: stats.span,
    hint: emptyHint(analyzer, stats),
    used: [...ssh, ...fail2ban].map((e) => ({ path: e.path, size: e.bytes.length })),
    skipped,
    errors,
  };
}

// ---------- geo ----------

const geoCache = {};

async function loadGeo(needV6) {
  const want = ['dbip-country-ipv4', 'dbip-asn-ipv4', ...(needV6 ? ['dbip-country-ipv6', 'dbip-asn-ipv6'] : [])];
  const missing = want.filter((k) => !geoCache[k]);
  if (missing.length) {
    const sizes = {};
    const got = {};
    const update = () => {
      const loaded = Object.values(got).reduce((a, b) => a + b, 0);
      const all = Object.values(sizes).reduce((a, b) => a + b, 0);
      progress('geo', `Downloading the country and ISP databases from this site (${(loaded / 1e6).toFixed(1)} MB, once per visit)`, all ? Math.round((loaded / all) * 100) : undefined);
    };
    await Promise.all(missing.map(async (k) => {
      const res = await fetch(asset(`geo/${k}.mmdb.gz`));
      if (!res.ok) throw new Error(`could not load geo/${k}.mmdb.gz (${res.status})`);
      sizes[k] = Number(res.headers.get('content-length')) || 0;
      got[k] = 0;
      const reader = res.body.getReader();
      const chunks = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got[k] += value.length;
        update();
      }
      const blob = new Blob(chunks);
      // Some servers send .gz files with Content-Encoding: gzip, and the browser has unpacked it already.
      const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
      const gzipped = head[0] === 0x1f && head[1] === 0x8b;
      const raw = gzipped ? await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : await blob.arrayBuffer();
      geoCache[k] = new MmdbReader(new Uint8Array(raw));
    }));
  }
  return createGeo({
    country: splitByVersion(geoCache['dbip-country-ipv4'], geoCache['dbip-country-ipv6']),
    asn: splitByVersion(geoCache['dbip-asn-ipv4'], geoCache['dbip-asn-ipv6']),
    attribution: DBIP_ATTRIBUTION,
  });
}

// ---------- page template ----------

let parts = null;

async function templateParts() {
  if (parts) return parts;
  const text = async (p) => {
    const r = await fetch(asset(p));
    if (!r.ok) throw new Error(`could not load ${p} (${r.status})`);
    return r.text();
  };
  const [template, css, js, slidesJs, fontBuf] = await Promise.all([
    text('src/web/template.html'),
    text('src/web/app.css'),
    text('src/web/app.js'),
    text('src/web/slides.js'),
    fetch(asset('assets/montserrat-latin.woff2')).then((r) => r.arrayBuffer()),
    import('../src/web/slides.js'), // sets self.SSHWrappedSlides
  ]);
  parts = { template, css, js, slidesJs, font: base64(new Uint8Array(fontBuf)) };
  return parts;
}

function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
