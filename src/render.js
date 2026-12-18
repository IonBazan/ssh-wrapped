import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { assembleHtml } from './assemble.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
let cached = null;

function load() {
  if (cached) return cached;
  const parts = {
    template: fs.readFileSync(here('./web/template.html'), 'utf8'),
    css: fs.readFileSync(here('./web/app.css'), 'utf8'),
    js: fs.readFileSync(here('./web/app.js'), 'utf8'),
    slidesJs: fs.readFileSync(here('./web/slides.js'), 'utf8'),
    font: fs.readFileSync(here('../assets/montserrat-latin.woff2')).toString('base64'),
  };
  // The slides are rendered once here, so the page shows something even where JavaScript doesn't run.
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(parts.slidesJs, sandbox);
  cached = { parts, renderSlides: sandbox.SSHWrappedSlides.renderSlides };
  return cached;
}

export function renderHtml(stats, meta) {
  const { parts, renderSlides } = load();
  return assembleHtml(parts, { meta, stats }, renderSlides);
}
