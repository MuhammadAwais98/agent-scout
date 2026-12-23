// GitHub REST client: JSON API calls and raw file reads, each with a timeout. Every failure is recorded in
// `stats.errors` and returns null, so one bad call never stops a run. When GitHub says the limit is used up, later
// calls of that kind are skipped (`limited`) instead of being sent and refused.
import { UA } from './util.js';

const API = 'https://api.github.com';

export function makeGitHub({ token = '', fetchImpl = globalThis.fetch, timeout = 15000 } = {}) {
  const stats = { calls: 0, raw: 0, errors: [], limited: { core: false, search: false } };
  const auth = token ? { Authorization: `Bearer ${token}` } : {};

  async function get(url, { kind = 'core', what = url, raw = false } = {}) {
    if (!raw && stats.limited[kind]) { stats.errors.push({ what, error: 'skipped: rate limit reached' }); return null; }
    raw ? (stats.raw += 1) : (stats.calls += 1);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout);
    try {
      const headers = raw
        ? { 'User-Agent': UA }
        : { 'User-Agent': UA, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...auth };
      const r = await fetchImpl(url, { headers, signal: ac.signal, redirect: 'follow' });
      if (!r.ok) {
        const out = r.headers.get('x-ratelimit-remaining') === '0';
        if (!raw && (r.status === 429 || (r.status === 403 && out))) stats.limited[kind] = true;
        const e = new Error(r.status === 429 || out ? 'rate limited' : `HTTP ${r.status}`); e.status = r.status; throw e;
      }
      return raw ? await r.text() : await r.json();
    } catch (e) {
      stats.errors.push({ what: String(what).slice(0, 160), error: e.name === 'AbortError' ? 'timeout' : String(e.message || e).slice(0, 120) });
      return null;
    } finally { clearTimeout(timer); }
  }

  return {
    stats,
    hasToken: !!token,
    repo: (full) => get(`${API}/repos/${full}`, { what: `repo ${full}` }),
    tree: (full, ref) => get(`${API}/repos/${full}/git/trees/${encodeURIComponent(ref)}?recursive=1`, { what: `tree ${full}` }),
    search: (q, { sort = 'stars', page = 1, per = 100 } = {}) =>
      get(`${API}/search/repositories?q=${encodeURIComponent(q)}&sort=${sort}&order=desc&per_page=${per}&page=${page}`, { kind: 'search', what: `search ${q} p${page}` }),
    file: (full, ref, path) =>
      get(`https://raw.githubusercontent.com/${full}/${encodeURIComponent(ref)}/${path.split('/').map(encodeURIComponent).join('/')}`, { raw: true, what: `file ${full}/${path}` }),
  };
}
