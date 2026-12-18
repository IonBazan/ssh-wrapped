// Recognising log files by name, and putting rotated ones in order.
// Shared by the CLI (files on disk) and the browser (files from an archive).

export const SSH_LOG_RE = /^(auth\.log|secure)(?:\.(\d+)|-(\d{8}))?(\.gz)?$/;
export const F2B_LOG_RE = /^(fail2ban\.log)(?:\.(\d+)|-(\d{8}))?(\.gz)?$/;

const baseName = (p) => String(p).split(/[\\/]/).pop();

/** 'ssh', 'fail2ban' or null, from the file name alone. */
export function logKind(p) {
  const name = baseName(p);
  if (SSH_LOG_RE.test(name)) return 'ssh';
  if (F2B_LOG_RE.test(name)) return 'fail2ban';
  return null;
}

/** Sort comparator for rotated logs, oldest first: name.12.gz, ..., name.1, name-20260101, name */
export function rotationOrder(re = SSH_LOG_RE) {
  const key = (p) => {
    const name = baseName(p);
    const m = re.exec(name);
    if (!m) return { base: name, order: 0 };
    if (m[2]) return { base: m[1], order: -Number(m[2]) };
    if (m[3]) return { base: m[1], order: Number(m[3]) - 1e9 };
    return { base: m[1], order: 1 };
  };
  return (a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka.base.localeCompare(kb.base) || ka.order - kb.order;
  };
}

/** Same ordering for any mix of names: known log names by rotation, everything else by path. */
export function sortLogPaths(paths) {
  const ssh = rotationOrder(SSH_LOG_RE);
  const f2b = rotationOrder(F2B_LOG_RE);
  return [...paths].sort((a, b) => {
    const ka = logKind(a);
    const kb = logKind(b);
    if (ka && ka === kb) return (ka === 'ssh' ? ssh : f2b)(a, b) || a.localeCompare(b);
    return a.localeCompare(b);
  });
}
