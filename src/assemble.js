// Builds the self-contained report page. Pure string work, so the CLI and the
// browser version produce byte-for-byte the same kind of file.
// parts: { template, css, js, slidesJs, font (base64 woff2) }
// renderSlides: the SSHWrappedSlides.renderSlides function from src/web/slides.js

export function assembleHtml(parts, payload, renderSlides) {
  const slides = renderSlides(JSON.parse(JSON.stringify(payload))).html;
  const data = JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const title = `SSH Wrapped ${payload.meta.label}`.replace(/[<>&]/g, '');
  const values = {
    TITLE: title,
    CSS: parts.css.replace('__FONT__', () => parts.font),
    SLIDES: slides,
    DATA: data,
    SLIDESJS: parts.slidesJs,
    JS: parts.js,
  };
  // One pass, so text coming from the logs can never be mistaken for a placeholder.
  return parts.template.replace(/__(TITLE|CSS|SLIDES|DATA|SLIDESJS|JS)__/g, (m, key) => values[key]);
}
