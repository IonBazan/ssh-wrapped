// Turns raw syslog / journald / fail2ban lines into small event objects.
// Timestamps are kept as "wall clock" milliseconds (built with Date.UTC from the
// local time written in the log), so hours and days match what the server saw.

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

// 2026-12-16T20:01:02.123456+01:00 host sshd[123]: message   (rsyslog high precision, journalctl -o short-iso)
const ISO_RE = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?\s+(\S+)\s+([^\s[:]+)(?:\[(\d+)\])?:\s?(.*)$/;
// Dec 16 20:01:02 host sshd[123]: message   (classic syslog, journalctl default)
const SYSLOG_RE = /^([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d\d):(\d\d):(\d\d)\s+(\S+)\s+([^\s[:]+)(?:\[(\d+)\])?:\s?(.*)$/;
// 2026-12-16 20:01:02,123 fail2ban.actions        [1234]: NOTICE  [sshd] Ban 1.2.3.4
const F2B_RE = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)(?:,\d+)?\s+fail2ban\.actions\s*\[\d+\]:\s+\w+\s+\[([^\]]+)\]\s+(Ban|Restore Ban)\s+(\S+)/;

const SSHD_PROG = /^sshd(?:-session|-auth)?$/;
const DAY = 86400000;

/**
 * Parses the syslog envelope of a line.
 * ctx.refTs is used to guess the year for classic syslog lines that do not carry one.
 */
export function parseEnvelope(line, ctx = {}) {
  let m = ISO_RE.exec(line);
  if (m) {
    return {
      ts: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]),
      host: m[7], prog: m[8], pid: m[9], msg: m[10],
    };
  }
  m = SYSLOG_RE.exec(line);
  if (m) {
    const mon = MONTHS[m[1]];
    if (mon === undefined) return null;
    const ref = ctx.refTs ?? Date.now();
    let year = new Date(ref).getUTCFullYear();
    let ts = Date.UTC(year, mon, +m[2], +m[3], +m[4], +m[5]);
    // A date "in the future" relative to the file means it belongs to the previous year.
    if (ts > ref + 2 * DAY) ts = Date.UTC(year - 1, mon, +m[2], +m[3], +m[4], +m[5]);
    return { ts, host: m[6], prog: m[7], pid: m[8], msg: m[9] };
  }
  return null;
}

const RE = {
  repeated: /^message repeated (\d+) times: \[\s*(.*?)\s*\]$/,
  failed: /^Failed (\S+) for (invalid user )?(.*?) from (\S+) port \d+/,
  invalid: /^Invalid user (.*?) from (\S+)(?: port \d+)?\s*$/,
  accepted: /^Accepted (\S+) for (\S+) from (\S+) port \d+/,
  closedUser: /^(?:Connection closed|Disconnected) (?:by|from) (invalid|authenticating) user (.*?) (\S+) port \d+(?: \[preauth\])?$/,
  closedPlain: /^Connection (?:closed|reset) by (\S+) port \d+(?: \[preauth\])?$/,
  disconnectedUser: /^Disconnected from user (\S+) (\S+) port \d+/,
  received: /^Received disconnect from (\S+) port \d+/,
  noIdent: /^Did not receive identification string from (\S+)/,
  banner: /^banner exchange: Connection from (\S+) port \d+/,
  negotiate: /^Unable to negotiate with (\S+) port \d+/,
  connFrom: /^Connection from (\S+) port \d+ on /,
  maxAuth: /^(?:error: )?maximum authentication attempts exceeded for (invalid user )?(.*?) from (\S+) port \d+/,
  timeout: /^Timeout before authentication for (?:connection from )?(\S+)/,
};

/**
 * Classifies an sshd message. Returns null for lines we do not care about.
 * Types: fail, invalid, accept, close, scan, conn
 */
export function classifySshd(msg) {
  let count = 1;
  let m = RE.repeated.exec(msg);
  if (m) {
    count = +m[1];
    msg = m[2];
  }
  if ((m = RE.failed.exec(msg))) {
    const method = m[1];
    return { type: 'fail', method, invalid: !!m[2], user: m[3], ip: m[4], count, password: method === 'password' || method.startsWith('keyboard-interactive') };
  }
  if ((m = RE.invalid.exec(msg))) return { type: 'invalid', user: m[1], ip: m[2], count };
  if ((m = RE.accepted.exec(msg))) return { type: 'accept', method: m[1], user: m[2], ip: m[3] };
  if ((m = RE.maxAuth.exec(msg))) return { type: 'touch', user: m[2], ip: m[3], invalid: !!m[1] };
  if ((m = RE.closedUser.exec(msg))) return { type: 'close', user: m[2], ip: m[3], invalid: m[1] === 'invalid', authenticating: true };
  if ((m = RE.disconnectedUser.exec(msg))) return { type: 'close', ip: m[2] };
  if ((m = RE.closedPlain.exec(msg))) return { type: 'close', ip: m[1], plain: true };
  if ((m = RE.noIdent.exec(msg)) || (m = RE.banner.exec(msg)) || (m = RE.negotiate.exec(msg)) || (m = RE.timeout.exec(msg))) {
    return { type: 'scan', ip: m[1] };
  }
  if ((m = RE.received.exec(msg))) return { type: 'touch', ip: m[1] };
  if ((m = RE.connFrom.exec(msg))) return { type: 'conn', ip: m[1] };
  return null;
}

export function isSshd(prog) {
  return SSHD_PROG.test(prog);
}

export function parseFail2banLine(line) {
  const m = F2B_RE.exec(line);
  if (!m) return null;
  return {
    ts: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]),
    jail: m[7],
    ip: m[9],
  };
}
