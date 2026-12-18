(() => {
  'use strict';

  const DATA = JSON.parse(document.getElementById('wrapped-data').textContent);
  const M = DATA.meta;
  const { renderSlides, defaultSeed } = window.SSHWrappedSlides;
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const pad = (n) => String(n).padStart(2, '0');

  const state = {
    seed: defaultSeed(DATA),
    index: 0,
    mask: false,
    slides: [],
  };

  // ---------- rendering ----------
  const slidesEl = document.getElementById('slides');
  const progressEl = document.getElementById('progress');

  function build(reuse) {
    // The first render is already in the page (pre-rendered by the CLI); later ones come from Remix / IP masking.
    if (!reuse || !slidesEl.children.length) slidesEl.innerHTML = renderSlides(DATA, { seed: state.seed, mask: state.mask }).html;
    const total = slidesEl.children.length;
    state.slides = [...slidesEl.children];
    state.slides.forEach(fit);
    progressEl.innerHTML = state.slides.map(() => '<i></i>').join('');
    if (state.index >= total) state.index = total - 1;
    show(state.index, true);
  }

  // Safety net: shrink a slide's content if unusual data (very long names etc.) makes it overflow.
  function fit(slide) {
    const inner = slide.querySelector('.inner');
    if (!inner) return;
    inner.style.transform = '';
    const kids = [...inner.children].filter((k) => k.offsetHeight > 0);
    if (!kids.length) return;
    const cs = getComputedStyle(inner);
    const avail = inner.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const first = kids[0];
    const last = kids[kids.length - 1];
    const used = last.offsetTop + last.offsetHeight - first.offsetTop;
    if (used > avail + 1) {
      const k = Math.max(0.6, (avail / used) * 0.98);
      inner.style.transformOrigin = inner.classList.contains('top') ? '50% 0' : '50% 50%';
      if (inner.classList.contains('top')) inner.style.transformOrigin = `50% ${parseFloat(cs.paddingTop)}px`;
      inner.style.transform = `scale(${k.toFixed(3)})`;
    }
  }
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => state.slides.forEach(fit), 150); });

  function show(i, instant) {
    const n = state.slides.length;
    i = Math.max(0, Math.min(n - 1, i));
    state.index = i;
    state.slides.forEach((el, k) => {
      el.classList.toggle('active', k === i);
      el.classList.toggle('before', k < i);
      if (instant) el.style.transition = 'none';
    });
    if (instant) requestAnimationFrame(() => state.slides.forEach((el) => (el.style.transition = '')));
    [...progressEl.children].forEach((el, k) => {
      el.classList.toggle('done', k < i);
      el.classList.toggle('on', k === i);
    });
    const active = state.slides[i];
    const glow = getComputedStyle(active).getPropertyValue('--accent').trim();
    document.body.style.setProperty('--stage-glow', glow && glow !== '#fff' ? glow : '#22c55e');
    runCounters(active);
    if (history.replaceState) history.replaceState(null, '', '#' + (i + 1));
    if (i > 0) document.getElementById('hint').classList.add('gone');
  }

  function runCounters(slide) {
    const els = slide.querySelectorAll('.count');
    els.forEach((el) => {
      const to = +el.dataset.to;
      if (!to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(to); return; }
      const start = performance.now() + 250;
      const dur = Math.min(1800, 700 + Math.log10(to + 1) * 220);
      el.textContent = '0';
      const tick = (now) => {
        if (!slide.classList.contains('active')) { el.textContent = fmt(to); return; }
        const t = Math.max(0, Math.min(1, (now - start) / dur));
        const e = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
        el.textContent = fmt(to * e);
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  const next = () => show(state.index + 1);
  const prev = () => show(state.index - 1);

  document.getElementById('tapNext').addEventListener('click', next);
  document.getElementById('tapPrev').addEventListener('click', prev);
  document.getElementById('btnNext').addEventListener('click', next);
  document.getElementById('btnPrev').addEventListener('click', prev);

  let touchX = null, touchY = null;
  const card = document.getElementById('card');
  card.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; }, { passive: true });
  card.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    const dy = e.changedTouches[0].clientY - touchY;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      e.preventDefault();
      dx < 0 ? next() : prev();
    }
    touchX = null;
  });

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); next(); }
    else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); prev(); }
    else if (e.key === 'Home') show(0);
    else if (e.key === 'End') show(state.slides.length - 1);
    else if (e.key === 'r' || e.key === 'R') remix();
    else if (e.key === 'm' || e.key === 'M') toggleMask();
    else if (e.key === 's' || e.key === 'S') saveCurrent();
    else if (e.key === 'a' || e.key === 'A') saveAll();
  });

  function remix() {
    state.seed = (state.seed + 0x9e3779b9) >>> 0;
    build();
    toast('Fresh jokes, same data');
  }
  function toggleMask() {
    state.mask = !state.mask;
    document.getElementById('btnMask').setAttribute('aria-pressed', String(state.mask));
    build();
    toast(state.mask ? 'IP addresses hidden' : 'IP addresses visible');
  }
  document.getElementById('btnShuffle').addEventListener('click', remix);
  document.getElementById('btnMask').addEventListener('click', toggleMask);

  let toastTimer;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
  }

  // ---------- image export (all in the browser, nothing leaves the device) ----------
  const W = 1080, H = 1920, CW = 360, CH = 640;
  const cssText = document.getElementById('wrapped-css').textContent;

  async function slideToBlob(slide) {
    const clone = slide.cloneNode(true);
    clone.classList.add('active', 'capture');
    clone.classList.remove('before');
    clone.removeAttribute('style');
    clone.style.width = CW + 'px';
    clone.style.height = CH + 'px';
    clone.querySelectorAll('.count').forEach((el) => (el.textContent = fmt(+el.dataset.to)));
    const html = new XMLSerializer().serializeToString(clone);
    const css = cssText.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${CW} ${CH}"><foreignObject x="0" y="0" width="${CW}" height="${CH}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${CW}px;height:${CH}px;overflow:hidden"><style>${css}</style>${html}</div></foreignObject></svg>`;
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    const img = new Image();
    img.decoding = 'sync';
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    // Draw twice: some browsers only pick up the embedded font on the second pass.
    ctx.drawImage(img, 0, 0, W, H);
    await new Promise((r) => setTimeout(r, 60));
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(img, 0, 0, W, H);
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
  }

  const fileBase = `ssh-wrapped-${String(M.label).replace(/[^\w-]+/g, '-')}`;
  const nameFor = (i) => `${fileBase}-${pad(i + 1)}.png`;
  const isTouch = matchMedia('(pointer: coarse)').matches;

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  async function shareFiles(files) {
    if (!isTouch || !navigator.canShare || !navigator.canShare({ files })) return false;
    try {
      await navigator.share({ files, title: 'SSH Wrapped' });
      return true;
    } catch (e) {
      return e && e.name === 'AbortError';
    }
  }

  async function busy(btn, fn) {
    btn.disabled = true;
    try { await fn(); } catch (e) {
      console.error(e);
      toast('Could not create the image in this browser. A screenshot works too!');
    } finally { btn.disabled = false; }
  }

  function saveCurrent() {
    const btn = document.getElementById('btnSave');
    if (btn.disabled) return;
    busy(btn, async () => {
      const i = state.index;
      const blob = await slideToBlob(state.slides[i]);
      const file = new File([blob], nameFor(i), { type: 'image/png' });
      if (!(await shareFiles([file]))) { download(blob, file.name); toast('Saved ' + file.name); }
    });
  }

  function saveAll() {
    const btn = document.getElementById('btnSaveAll');
    if (btn.disabled) return;
    busy(btn, async () => {
      const files = [];
      for (let i = 0; i < state.slides.length; i++) {
        toast(`Rendering ${i + 1} of ${state.slides.length}…`);
        const blob = await slideToBlob(state.slides[i]);
        files.push(new File([blob], nameFor(i), { type: 'image/png' }));
      }
      if (await shareFiles(files)) return;
      const zip = await makeZip(files);
      download(zip, fileBase + '.zip');
      toast(`Saved ${files.length} slides as ${fileBase}.zip`);
    });
  }
  document.getElementById('btnSave').addEventListener('click', saveCurrent);
  document.getElementById('btnSaveAll').addEventListener('click', saveAll);

  // Tiny "store only" zip writer, so no library is needed.
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  async function makeZip(files) {
    const parts = [];
    const central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of files) {
      const data = new Uint8Array(await f.arrayBuffer());
      const name = new TextEncoder().encode(f.name);
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(10, dosTime, true);
      local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      parts.push(local, name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(12, dosTime, true);
      c.setUint16(14, dosDate, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true);
      c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(c, name);
      offset += 30 + name.length + data.length;
    }
    const size = central.reduce((s, p) => s + p.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, size, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  }

  // Exposed for automation (e.g. rendering screenshots in a headless browser).
  window.sshWrapped = { show, slideToBlob: (i) => slideToBlob(state.slides[i]), count: () => state.slides.length, remix, toggleMask };

  const fromHash = parseInt(location.hash.slice(1), 10);
  state.index = Number.isFinite(fromHash) ? fromHash - 1 : 0;
  build(true);
})();
