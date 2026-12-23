// Star history: one column per day the collector ran, one row per repo. This is what GitHub does not give you:
// how many stars a repo gained this week. Every number in it was measured on that day.
// Shape: { days: ['2026-12-14', ...], stars: { 'owner/repo': [123, null, 130, ...] } } (keys in lower case).
import { DAY } from './util.js';

export const KEEP_DAYS = 120;

/** Add (or replace) the column for `day` with the stars of `items`. Returns a new history object. */
export function addDay(history, day, items) {
  const days = [...(history?.days || [])];
  const stars = Object.fromEntries(Object.entries(history?.stars || {}).map(([k, v]) => [k, [...v]]));
  let col = days.indexOf(day);
  if (col === -1) {
    days.push(day); days.sort();
    col = days.indexOf(day);
    for (const k of Object.keys(stars)) stars[k].splice(col, 0, null);
  }
  for (const it of items) {
    const k = it.repo.toLowerCase();
    if (!stars[k]) stars[k] = new Array(days.length).fill(null);
    stars[k][col] = it.stars;
  }
  // keep the last KEEP_DAYS columns, and drop repos with no number left
  const cut = Math.max(0, days.length - KEEP_DAYS);
  const out = { days: days.slice(cut), stars: {} };
  for (const [k, v] of Object.entries(stars)) {
    const row = v.slice(cut);
    if (row.some((x) => x != null)) out.stars[k] = row;
  }
  return out;
}

const dayNum = (s) => Math.floor(Date.parse(s) / DAY);

/** Stars gained over about `window` days, from measured numbers only.
 *  { v, days, since } with `since` the day it is measured from, or null when there is nothing to compare with.
 *  A repo created after the first day we compare with gets all its stars counted from its creation day (it had 0). */
export function gainOf(history, repo, { created = '', window = 7 } = {}) {
  const days = history?.days || [];
  const row = history?.stars?.[repo.toLowerCase()];
  if (!row || days.length < 1) return null;
  const last = days.length - 1;
  const now = row[last];
  if (now == null) return null;
  const today = dayNum(days[last]);
  // the newest earlier day at least `window` days back, else the oldest one there is
  let j = -1;
  for (let i = last - 1; i >= 0; i--) if (today - dayNum(days[i]) >= window) { j = i; break; }
  if (j === -1 && last > 0) j = 0;
  const born = created ? dayNum(created) : NaN;
  if (j >= 0 && born > dayNum(days[j])) {
    return { v: now, days: Math.max(1, today - born), since: created.slice(0, 10), fromZero: true };
  }
  if (j === -1) {
    // first day of history: only a repo created in the window can be compared (with zero)
    return born && today - born <= window ? { v: now, days: Math.max(1, today - born), since: created.slice(0, 10), fromZero: true } : null;
  }
  // the first measured day from j on
  for (let i = j; i < last; i++) {
    if (row[i] != null) return { v: now - row[i], days: Math.max(1, today - dayNum(days[i])), since: days[i] };
  }
  return null;
}

/** The last `n` measured points of a repo, for a small chart: [[day, stars], ...]. */
export function seriesOf(history, repo, n = 90) {
  const row = history?.stars?.[repo.toLowerCase()];
  if (!row) return [];
  return history.days.map((d, i) => [d, row[i]]).filter(([, v]) => v != null).slice(-n);
}
