// Landing page: tabs, copy buttons, the examples gallery and the in-browser generator.
// The heavy lifting happens in worker.js, so the page stays responsive.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const version = document.querySelector('meta[name="ssh-wrapped-version"]')?.content || 'dev';

// ---------- small bits ----------

$$('.tabs').forEach((tabs) => {
  const step = tabs.closest('.step');
  tabs.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    $$('button', tabs).forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
    $$('.tab-panel', step).forEach((p) => { p.hidden = p.dataset.panel !== btn.dataset.tab; });
  });
});

$$('.copy').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const text = btn.parentElement.querySelector('code').textContent;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const r = document.createRange();
      r.selectNodeContents(btn.parentElement.querySelector('code'));
      getSelection().removeAllRanges();
      getSelection().addRange(r);
      document.execCommand('copy');
    }
    btn.textContent = 'Copied';
    btn.classList.add('done');
    setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('done'); }, 1600);
  });
});

// ---------- examples ----------

const TINTS = {
  empty: 'rgba(120,130,150,.18)',
  perfect: 'rgba(34,212,98,.22)',
  friendly: 'rgba(80,170,255,.2)',
  lan: 'rgba(255,170,60,.2)',
  homelab: 'rgba(160,90,255,.22)',
  fortress: 'rgba(60,200,200,.2)',
  siege: 'rgba(255,70,70,.24)',
};
const ORDER = ['homelab', 'siege', 'fortress', 'friendly', 'lan', 'perfect', 'empty'];

async function setupExamples() {
  const list = $('#exList');
  let items;
  try {
    items = await (await fetch('examples/index.json')).json();
  } catch {
    items = ORDER.map((name) => ({ name, title: '' }));
  }
  items.sort((a, b) => ORDER.indexOf(a.name) - ORDER.indexOf(b.name));
  list.innerHTML = items
    .map((it) => `<button class="ex-item" role="tab" data-name="${it.name}" style="--tint:${TINTS[it.name] || ''}"><b>${it.name}</b><span>${it.title}</span></button>`)
    .join('');
  list.addEventListener('click', (e) => {
    const btn = e.target.closest('.ex-item');
    if (btn) selectExample(btn.dataset.name);
  });
  selectExample(items[0].name);
}

let currentExample = null;
function selectExample(name) {
  currentExample = name;
  $$('.ex-item').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.name === name)));
  $('#exFrame').src = `examples/${name}.html`;
  $('#exOpen').href = `examples/${name}.html`;
}
$('#exTry').addEventListener('click', () => runSample(currentExample));

// ---------- generator ----------

const els = {
  result: $('#result'),
  placeholder: $('#placeholder'),
  working: $('#working'),
  title: $('#workTitle'),
  bar: $('#workBar'),
  detail: $('#workDetail'),
  frame: $('#resultFrame'),
  actions: $('#resultActions'),
  open: $('#btnOpen'),
  download: $('#btnDownload'),
  note: $('#reportNote'),
};

let worker = null;
let lastFiles = null;
let lastUrl = null;
let busy = false;
let queued = false; // an option changed while a run was going

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = onWorkerMessage;
  worker.onerror = (e) => {
    e.preventDefault?.();
    showError(`The generator could not start in this browser${e.message ? ` (${e.message})` : ''}. A recent Chrome, Firefox, Safari or Edge should work, or run it locally.`);
    worker = null;
  };
  return worker;
}

function readOptions() {
  const kind = $('#optRange').value;
  const year = Number($('#optYear').value);
  const range = kind === 'last' ? { last: '12m' } : kind === 'all' ? { all: true } : kind === 'year' && year ? { year } : {};
  return {
    range,
    logYear: Number($('#optLogYear').value) || null,
    geo: $('#optGeo').checked,
    redact: $('#optRedact').checked,
  };
}

$('#optRange').addEventListener('change', () => {
  const isYear = $('#optRange').value === 'year';
  $('#optYearWrap').hidden = !isYear;
  if (isYear && !$('#optYear').value) $('#optYear').value = new Date().getFullYear();
  rerun();
});
['#optYear', '#optLogYear', '#optGeo', '#optRedact'].forEach((s) => $(s).addEventListener('change', rerun));

function rerun() {
  if (!lastFiles) return;
  if (busy) queued = true;
  else generate(lastFiles);
}

function setState(state) {
  els.result.dataset.state = state;
  els.placeholder.hidden = state !== 'idle';
  els.working.hidden = state !== 'working';
  els.frame.hidden = state !== 'done';
  els.actions.hidden = state !== 'done';
}

function generate(files) {
  lastFiles = files;
  queued = false;
  busy = true;
  setState('working');
  els.note.classList.add('stale'); // kept visible, so a click on it mid-run still lands
  progress('Reading logs', '', undefined);
  getWorker().postMessage({ type: 'run', files, options: readOptions(), version });
  if (matchMedia('(max-width: 980px)').matches) els.result.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

const STAGES = { unpack: 'Unpacking', read: 'Reading logs', geo: 'Looking up IPs', render: 'Building your page' };
function progress(title, detail, pct) {
  els.title.textContent = title;
  els.detail.textContent = detail || '';
  const bar = els.bar.parentElement;
  bar.classList.toggle('indeterminate', pct === undefined || pct === null);
  if (pct !== undefined && pct !== null) els.bar.style.width = `${Math.max(2, Math.min(100, pct))}%`;
}

function onWorkerMessage(ev) {
  const m = ev.data;
  if (m.type === 'progress') return progress(STAGES[m.stage] || m.stage, m.detail, m.pct);
  busy = false;
  if (queued) {
    queued = false;
    return generate(lastFiles);
  }
  if (m.type === 'error') return showError(m.message);
  if (m.type === 'done') showResult(m);
}

function showError(message) {
  busy = false;
  setState('idle');
  note('error', `<b>That didn't work.</b> ${esc(message)}`);
}

function showResult(r) {
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  lastUrl = URL.createObjectURL(new Blob([r.html], { type: 'text/html' }));
  els.frame.src = lastUrl;
  els.open.href = lastUrl;
  els.download.href = lastUrl;
  els.download.download = `ssh-wrapped-${r.label.replace('/', '-')}.html`;
  setState('done');

  const mb = r.used.reduce((a, f) => a + f.size, 0) / 1e6;
  const t = r.totals;
  let html = `<b>${t.attempts.toLocaleString('en-US')}</b> failed logins from <b>${t.uniqueIps.toLocaleString('en-US')}</b> addresses`;
  if (r.span) html += ` between ${r.span.from} and ${r.span.to}`;
  html += `. Read ${r.used.length} file${r.used.length === 1 ? '' : 's'} (${mb < 0.1 ? '<0.1' : mb.toFixed(1)} MB).`;
  html += details('Files used', r.used.map((f) => f.path));
  if (r.skipped.length) html += details(`Skipped ${r.skipped.length}`, r.skipped.map((s) => `${s.path}: ${s.reason}`));
  if (r.errors.length) html += details('Problems', r.errors);
  let kind = 'info';
  if (r.hint?.kind === 'range') {
    kind = 'warn';
    html = `<b>${esc(r.hint.text)}</b> Pick one: ${r.hint.years.map((y) => `<button class="chip" data-year="${y}">${y}</button>`).join('')}<button class="chip" data-all>everything</button>` + html.replace(/^<b>0<\/b>[^.]*\./, '');
  } else if (r.hint?.kind === 'none') {
    kind = 'warn';
    html = `<b>${esc(r.hint.text)}</b> Check that the archive has auth.log or secure files in it.` + details('Files used', r.used.map((f) => f.path)) + (r.skipped.length ? details(`Skipped ${r.skipped.length}`, r.skipped.map((s) => `${s.path}: ${s.reason}`)) : '');
  }
  note(kind, html);
}

els.note.addEventListener('click', (e) => {
  const y = e.target.closest('[data-year]');
  const all = e.target.closest('[data-all]');
  if (!y && !all) return;
  $('#optRange').value = y ? 'year' : 'all';
  $('#optYearWrap').hidden = !y;
  if (y) $('#optYear').value = y.dataset.year;
  $('.options').open = true;
  rerun();
});

function note(kind, html) {
  els.note.className = `report-note ${kind}`;
  els.note.innerHTML = html;
  els.note.hidden = false;
}

function details(title, lines) {
  if (!lines.length) return '';
  const shown = lines.slice(0, 50).map((l) => `<li>${esc(l)}</li>`).join('');
  const more = lines.length > 50 ? `<li>and ${lines.length - 50} more</li>` : '';
  return `<details><summary>${esc(title)}</summary><ul>${shown}${more}</ul></details>`;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

$('#btnReset').addEventListener('click', () => {
  queued = false;
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  lastUrl = null;
  lastFiles = null;
  els.frame.removeAttribute('src');
  els.note.hidden = true;
  $('#fileInput').value = '';
  setState('idle');
  $('#make').scrollIntoView({ behavior: 'smooth' });
});

// ---------- getting files in ----------

const drop = $('#drop');
const toInputs = (files) => files.map((f) => ({ path: f.webkitRelativePath || f.name, data: f, mtime: f.lastModified }));

$('#fileInput').addEventListener('change', (e) => {
  if (e.target.files.length) generate(toInputs([...e.target.files]));
});
$('#folderInput').addEventListener('change', (e) => {
  if (e.target.files.length) generate(toInputs([...e.target.files]));
});
$('#pickFolder').addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  $('#folderInput').click();
});

let dragDepth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; drop.classList.add('over'); });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; drop.classList.remove('over'); } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  drop.classList.remove('over');
  const items = [...(e.dataTransfer?.items || [])];
  const entries = items.map((it) => it.webkitGetAsEntry?.()).filter(Boolean);
  let files;
  if (entries.length) {
    files = [];
    for (const entry of entries) await walk(entry, '', files);
  } else {
    files = toInputs([...(e.dataTransfer?.files || [])]);
  }
  if (files.length) {
    $('#make').scrollIntoView({ behavior: 'smooth' });
    generate(files);
  }
});

async function walk(entry, prefix, out) {
  if (entry.isFile) {
    const file = await new Promise((res, rej) => entry.file(res, rej));
    out.push({ path: prefix + file.name, data: file, mtime: file.lastModified });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      for (const child of batch) await walk(child, `${prefix}${entry.name}/`, out);
    }
  }
}

// ---------- samples ----------

$$('[data-sample]').forEach((b) => b.addEventListener('click', () => runSample(b.dataset.sample)));

async function runSample(name) {
  if (busy) return;
  $('#make').scrollIntoView({ behavior: 'smooth' });
  setState('working');
  progress('Fetching sample', `samples/${name}.tgz`);
  try {
    const res = await fetch(`samples/${name}.tgz`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    generate([{ path: `${name}-logs.tgz`, data: blob, mtime: Date.UTC(2026, 11, 17, 12) }]);
  } catch (e) {
    showError(`Could not load the sample (${e.message}).`);
  }
}

setupExamples();
