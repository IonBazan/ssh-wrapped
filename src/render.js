import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

/** Builds the single, self-contained HTML page. No external requests, no tracking. */
export function renderHtml(stats, meta) {
  const template = fs.readFileSync(here('./web/template.html'), 'utf8');
  const css = fs.readFileSync(here('./web/app.css'), 'utf8');
  const js = fs.readFileSync(here('./web/app.js'), 'utf8');
  const font = fs.readFileSync(here('../assets/montserrat-latin.woff2')).toString('base64');

  const data = JSON.stringify({ meta, stats })
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const title = `SSH Wrapped ${meta.label}`.replace(/[<>&]/g, '');

  // Function replacers so "$" sequences in the content are left alone.
  return template
    .replace('__TITLE__', () => title)
    .replace('__CSS__', () => css.replace('__FONT__', () => font))
    .replace('__DATA__', () => data)
    .replace('__JS__', () => js);
}
