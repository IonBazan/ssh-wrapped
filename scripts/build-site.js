#!/usr/bin/env node
// Writes the landing page and browser version to _site/ for GitHub Pages.
// It is the same set of files `ssh-wrapped --serve` answers with.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSite } from '../src/site.js';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', process.argv[2] || '_site');
fs.rmSync(out, { recursive: true, force: true });

const site = createSite();
let bytes = 0;
for (const p of site.paths()) {
  const { body } = await site.get(p);
  const file = path.join(out, p);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  bytes += body.length;
}
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`Wrote ${site.paths().length} files (${(bytes / 1e6).toFixed(1)} MB) to ${path.relative(process.cwd(), out) || '.'}`);
