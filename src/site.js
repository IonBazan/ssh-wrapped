// The landing page and browser version, as a map of URL paths to files.
// `ssh-wrapped --serve` answers requests from it, and scripts/build-site.js
// writes it out for GitHub Pages, so both always serve the same thing.

import fs from 'node:fs';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { analyze, buildMeta } from './pipeline.js';
import { demoReaders, generatePersona, personaInfo, PERSONA_NAMES } from './demo.js';
import { GEO_NAMES, loadGeo } from './geo.js';
import { renderHtml } from './render.js';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');
const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));

// Everything under src/ the browser needs. Nothing here may import Node modules.
const BROWSER_SRC = [
  'analyzer.js', 'parser.js', 'pipeline.js', 'mmdb.js', 'geocore.js', 'assemble.js', 'archive.js', 'logfiles.js',
  'web/template.html', 'web/app.css', 'web/app.js', 'web/slides.js',
];

const TYPES = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  woff2: 'font/woff2',
  gz: 'application/gzip',
  tgz: 'application/gzip',
  svg: 'image/svg+xml',
  png: 'image/png',
  txt: 'text/plain; charset=utf-8',
};

function contentType(p) {
  return TYPES[p.split('.').pop()] || 'application/octet-stream';
}

export function createSite() {
  const routes = new Map();
  const file = (p, src = p, transform) =>
    routes.set(p, () => (transform ? transform(fs.readFileSync(root(src), 'utf8')) : fs.readFileSync(root(src))));

  file('index.html', 'site/index.html', (s) => s.replaceAll('__VERSION__', pkg.version));
  for (const f of fs.readdirSync(root('site'))) if (f !== 'index.html') file(`site/${f}`);
  for (const f of BROWSER_SRC) file(`src/${f}`);
  file('assets/montserrat-latin.woff2');
  file('assets/MONTSERRAT-OFL.txt');
  file('LICENSE');

  let geo;
  const sharedGeo = () => (geo === undefined ? (geo = loadGeo()) : geo);
  for (const name of GEO_NAMES) file(`geo/${name}.mmdb.gz`);
  file('geo/manifest.json');
  routes.set('examples/index.json', () =>
    JSON.stringify(PERSONA_NAMES.map((name) => ({ name, title: personaInfo(name).title }))));
  for (const name of PERSONA_NAMES) {
    routes.set(`examples/${name}.html`, () => renderDemo(name, sharedGeo()));
    routes.set(`samples/${name}.tgz`, () => sampleArchive(name));
  }

  const cache = new Map();
  return {
    paths: () => [...routes.keys()],
    has: (p) => routes.has(p),
    async get(p) {
      if (!routes.has(p)) return null;
      // Generated files are slow to make, so they're kept. Plain files are read fresh each time.
      if (cache.has(p)) return { body: cache.get(p), type: contentType(p) };
      let body = await routes.get(p)();
      body = Buffer.isBuffer(body) ? body : Buffer.from(body);
      if (/^(examples|samples)\//.test(p)) cache.set(p, body);
      return { body, type: contentType(p) };
    },
  };
}

async function renderDemo(name, geo) {
  const { readers } = demoReaders(name);
  const { analyzer, range } = await analyze(readers, null);
  const stats = analyzer.finish(geo, { redact: true });
  return renderHtml(stats, buildMeta({ range, stats, geo, demo: name, tool: `ssh-wrapped ${pkg.version}` }));
}

/** The persona's logs as a .tgz, the same shape `tar czf` gives you on a server. */
function sampleArchive(name) {
  const gen = generatePersona(name);
  const mtime = Math.floor(Date.UTC(gen.logYear || 2026, 11, 17, 12) / 1000);
  const files = gen.files.map((f) => {
    const body = Buffer.from(f.lines.length ? f.lines.join('\n') + '\n' : '');
    return { name: `var/log/${f.name}`, body: f.name.endsWith('.gz') ? zlib.gzipSync(body, { level: 9, mtime }) : body };
  });
  return zlib.gzipSync(tar(files, mtime), { level: 9 });
}

function tar(files, mtime) {
  const blocks = [];
  for (const f of files) {
    const h = Buffer.alloc(512);
    h.write(f.name, 0, 100);
    h.write('0000644\0', 100);
    h.write('0000000\0', 108);
    h.write('0000000\0', 116);
    h.write(f.body.length.toString(8).padStart(11, '0') + '\0', 124);
    h.write(mtime.toString(8).padStart(11, '0') + '\0', 136);
    h.write('        ', 148);
    h.write('0', 156);
    h.write('ustar\0', 257);
    h.write('00', 263);
    let sum = 0;
    for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    blocks.push(h, f.body, Buffer.alloc((512 - (f.body.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}
