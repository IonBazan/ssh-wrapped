import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

/** Builds the single, self-contained HTML page. No external requests, no tracking. */
export function renderHtml(stats, meta) {
  const template = fs.readFileSync(here('./web/template.html'), 'utf8');
  const css = fs.readFileSync(here('./web/app.css'), 'utf8');
  const js = fs.readFileSync(here('./web/app.js'), 'utf8');
  const slidesJs = fs.readFileSync(here('./web/slides.js'), 'utf8');
  const font = fs.readFileSync(here('../assets/montserrat-latin.woff2')).toString('base64');

  // Pre-render the slides with the exact code the browser uses, so the page also works
  // in viewers that don't run JavaScript (like the iOS Files preview).
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(slidesJs, sandbox);
  const payload = { meta, stats };
  const slides = sandbox.SSHWrappedSlides.renderSlides(JSON.parse(JSON.stringify(payload))).html;

  const data = JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const title = `SSH Wrapped ${meta.label}`.replace(/[<>&]/g, '');

  // One pass over the template, so nothing inside the inserted content gets replaced again.
  const parts = {
    TITLE: title,
    CSS: css.replace('__FONT__', () => font),
    SLIDES: slides,
    DATA: data,
    SLIDESJS: slidesJs,
    JS: js,
  };
  return template.replace(/__(TITLE|CSS|SLIDES|DATA|SLIDESJS|JS)__/g, (m, key) => parts[key]);
}
