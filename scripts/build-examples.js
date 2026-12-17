#!/usr/bin/env node
// Regenerates the dummy logs in examples/logs and builds an example page from each set,
// going through the normal CLI code path (files on disk, .gz, rotation, fail2ban).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { generatePersona, personaInfo, PERSONA_NAMES } from '../src/demo.js';
import { main } from '../src/cli.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const only = process.argv.slice(2);
const names = only.length ? only : PERSONA_NAMES;

const rows = [];
for (const name of names) {
  const gen = generatePersona(name);
  const dir = path.join(root, 'examples', 'logs', name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const f of gen.files) {
    const body = f.lines.length ? f.lines.join('\n') + '\n' : '';
    const file = path.join(dir, f.name);
    fs.writeFileSync(file, f.name.endsWith('.gz') ? zlib.gzipSync(body, { level: 9 }) : body);
  }
  const args = ['--file', dir, '--fail2ban', dir, '-q', '-o', path.join(root, 'examples', `${name}.html`)];
  if (gen.logYear) args.push('--log-year', String(gen.logYear));
  const code = await main(args);
  if (code !== 0) process.exit(code);
  rows.push({ name, title: personaInfo(name).title, args: args.filter((a, i) => i < 4 || a === '--log-year' || args[i - 1] === '--log-year') });
  console.log(`built examples/${name}.html`);
}

if (!only.length) {
  const list = rows
    .map((r) => `<a href="${r.name}.html"><b>${r.name}</b><span>${r.title}</span></a>`)
    .join('\n      ');
  fs.writeFileSync(path.join(root, 'examples', 'index.html'), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SSH Wrapped examples</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0d0f12; color: #fff; font: 16px/1.4 system-ui, sans-serif; }
  main { width: min(520px, 100% - 32px); padding: 40px 0; }
  h1 { font-size: 28px; margin: 0 0 6px; }
  p { color: #9aa3ad; margin: 0 0 24px; }
  a { display: block; padding: 14px 18px; margin-bottom: 10px; border-radius: 14px; background: #171a1f; color: #fff; text-decoration: none; border: 1px solid #23272e; }
  a:hover { border-color: #22c55e; }
  b { display: block; font-size: 18px; }
  span { color: #9aa3ad; font-size: 14px; }
</style>
</head>
<body>
  <main>
    <h1>SSH Wrapped examples</h1>
    <p>Built from the made-up logs in <code>examples/logs</code>.</p>
      ${list}
  </main>
</body>
</html>
`);
}
