// Small helpers shared by the collector, the site build and the API. Plain Node, no dependencies.

export const DAY = 86400000;
export const SITE = (process.env.SITE_URL || 'https://scout.solutionwing.pk').replace(/\/+$/, '');
export const UA = 'agentscout/1.0 (+https://scout.solutionwing.pk/about/)';

export const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Text from the web, made safe to keep: no control characters, one line, at most n characters. */
export function clean(s, n = 240) {
  const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
}

/** HTML escape for text and attribute values. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** An http(s) URL or ''. */
export function webUrl(u) {
  try { const x = new URL(String(u || '').trim()); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; }
}

/** "owner/name" if s is a valid GitHub repo name or a github.com URL to one, else ''. */
export function repoName(s) {
  const t = String(s || '').trim().replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\.git$/i, '').replace(/[?#].*$/, '');
  const m = t.match(/^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})(?:\/.*)?$/);
  if (!m || m[2] === '.' || m[2] === '..') return '';
  return `${m[1]}/${m[2]}`;
}

/** Run fn over items with at most n at a time; stops starting new work once stop() says so. */
export async function pool(items, n, fn, stop = () => false) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => {
    while (i < items.length && !stop()) { const k = i++; out[k] = await fn(items[k], k); }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

export const num = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '–');
export const short = (n) => {
  if (typeof n !== 'number') return '–';
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
};
