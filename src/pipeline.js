// The part of a run that doesn't care where the logs come from: time frames,
// picking the default year, running the analyzer and describing the result.
// Shared by the CLI and the browser version.

import { Analyzer } from './analyzer.js';

export const DAY = 86400000;

function parseDate(s, endOfDay) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(s).trim());
  if (!m) throw new Error(`Could not understand the date "${s}". Use YYYY-MM-DD or YYYY-MM-DDTHH:MM.`);
  const ts = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return endOfDay && !m[4] ? ts + DAY : ts;
}

/** "Now" as wall clock milliseconds, matching how log timestamps are stored. */
export function wallNow() {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
}

/** Reference time for classic syslog lines when the user says which year the logs are from. */
export const endOfYear = (year) => Date.UTC(year, 11, 31, 23, 59);

/** o: { all, year, last, since, until }. Returns null when the year should be picked from the logs. */
export function resolveRange(o) {
  if (o.all) return { since: -Infinity, until: Infinity, kind: 'all' };
  if (o.year) return { since: Date.UTC(o.year, 0, 1), until: Date.UTC(o.year + 1, 0, 1), kind: 'year', year: o.year };
  if (o.last) {
    const m = /^(\d+)\s*([dwmy])$/i.exec(o.last);
    if (!m) throw new Error('--last expects something like 30d, 12w, 6m or 1y');
    const mult = { d: 1, w: 7, m: 30.44, y: 365.25 }[m[2].toLowerCase()];
    const until = wallNow() + 60000;
    return { since: until - Math.round(+m[1] * mult * DAY), until, kind: 'last' };
  }
  if (o.since || o.until) {
    return { since: o.since ? parseDate(o.since) : -Infinity, until: o.until ? parseDate(o.until, true) : Infinity, kind: 'custom' };
  }
  return null;
}

function periodLabel(range, span) {
  if (range.kind === 'year') return String(range.year);
  if (!span) return String(new Date().getFullYear());
  const y1 = span.from.slice(0, 4);
  const y2 = span.to.slice(0, 4);
  return y1 === y2 ? y1 : `${y1}/${y2.slice(2)}`;
}

/** The calendar year of the latest entry. In early January, look back at last year instead. */
function pickYear(probe) {
  if (!Number.isFinite(probe.latestTs)) return new Date().getFullYear();
  const latest = new Date(probe.latestTs);
  let yr = latest.getUTCFullYear();
  if (latest.getUTCMonth() === 0 && latest.getUTCDate() < 8 && probe.yearCounts.get(yr - 1)) yr -= 1;
  return yr;
}

/**
 * Runs every reader through an Analyzer. readers: [{ label, kind, run(analyzer) }].
 * Without a range, reads everything once to pick the year, then again for real.
 * hooks.onRead(label, firstPass), hooks.onError(label, error)
 */
export async function analyze(readers, range, hooks = {}) {
  const run = async (r, first) => {
    const an = new Analyzer({ since: r.since, until: r.until });
    for (const reader of readers) {
      hooks.onRead?.(reader.label, first);
      try {
        await reader.run(an);
      } catch (e) {
        hooks.onError?.(reader.label, e);
      }
    }
    return an;
  };
  if (range) return { analyzer: await run(range, true), range };
  const probe = await run({ since: -Infinity, until: Infinity }, true);
  const yr = pickYear(probe);
  range = { since: Date.UTC(yr, 0, 1), until: Date.UTC(yr + 1, 0, 1), kind: 'year', year: yr };
  return { analyzer: await run(range, false), range };
}

export function buildMeta({ range, stats, geo, demo = null, tool }) {
  return {
    label: periodLabel(range, stats.span),
    year: range.kind === 'year' ? range.year : stats.span ? +stats.span.to.slice(0, 4) : new Date().getFullYear(),
    range: range.kind,
    attribution: geo && stats.totals.uniqueIps ? geo.attribution : null,
    generatedAt: new Date().toISOString(),
    demo,
    tool,
  };
}

/** A friendly hint when the logs had nothing for the chosen time frame, or null. */
export function emptyHint(analyzer, stats) {
  if (!stats.span && analyzer.sshdLines > 0) {
    const years = [...analyzer.yearCounts.keys()].sort();
    return { kind: 'range', years, text: `No SSH activity in this time frame. Your logs cover ${years.join(', ')}.` };
  }
  if (!analyzer.sshdLines) return { kind: 'none', text: 'No sshd entries found in these logs.' };
  return null;
}
