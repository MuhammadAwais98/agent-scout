// The official MCP Registry (registry.modelcontextprotocol.io): the real install data of a server (npm, PyPI or
// Docker package, or a hosted URL, with the environment variables it needs). We keep one entry per GitHub repo.
// The first run reads the whole registry (40,000+ servers, ~10 minutes); later runs ask only for what changed
// since the last run (updated_since).
import { UA, clean, repoName, sleep, webUrl } from './util.js';

const BASE = 'https://registry.modelcontextprotocol.io/v0.1/servers';

/** A registry server as our compact entry, keyed by its GitHub repo, or null if it has no GitHub repo or no way
 *  to install it. */
export function toEntry(s) {
  const repo = repoName(s?.repository?.source === 'github' || /github\.com/i.test(s?.repository?.url || '') ? s.repository.url : '');
  if (!repo) return null;
  const packages = (s.packages || [])
    .filter((p) => ['npm', 'pypi', 'oci', 'mcpb', 'nuget'].includes(p.registryType) && p.identifier)
    .slice(0, 3)
    .map((p) => ({
      t: p.registryType,
      id: clean(p.identifier, 200),
      ...(p.version ? { v: clean(p.version, 40) } : {}),
      tr: p.transport?.type || 'stdio',
      ...(p.runtimeHint ? { rt: clean(p.runtimeHint, 20) } : {}),
      env: (p.environmentVariables || []).slice(0, 12).map((e) => ({ n: clean(e.name, 60), ...(e.isRequired ? { req: 1 } : {}), ...(e.isSecret ? { sec: 1 } : {}) })).filter((e) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.n)),
      args: (p.packageArguments || []).filter((a) => a.type === 'positional' && (a.value || a.default)).slice(0, 6).map((a) => clean(a.value || a.default, 80)),
    }));
  const remotes = (s.remotes || []).filter((r) => webUrl(r.url) && /^(streamable-http|sse)$/.test(r.type)).slice(0, 2).map((r) => ({
    t: r.type, url: webUrl(r.url),
    hdr: (r.headers || []).slice(0, 6).map((h) => ({ n: clean(h.name, 60), ...(h.isRequired ? { req: 1 } : {}), ...(h.isSecret ? { sec: 1 } : {}) })),
  }));
  if (!packages.length && !remotes.length) return null;
  return { repo, name: clean(s.name, 200), title: clean(s.title, 120), version: clean(s.version, 40), packages, remotes };
}

/** Which entry wins when several registry names point to one repo: the owner's own namespace first, then one
 *  with a package (runs locally), then the newest version seen. */
function better(a, b) {
  const owner = a.repo.split('/')[0].toLowerCase();
  const own = (e) => (e.name.toLowerCase().startsWith(`io.github.${owner}/`) ? 2 : 0) + (e.packages.length ? 1 : 0);
  return own(b) > own(a) ? b : a;
}

/** Bring `prev` (repo key -> entry) up to date. Stops at `deadline` (ms timestamp) and says so (`complete`);
 *  an unfinished read returns the `cursor` to go on from next time. */
export async function syncRegistry({ prev = {}, since = '', cursor: from = '', fetchImpl = globalThis.fetch, deadline = Infinity, log = () => {} } = {}) {
  const map = { ...prev };
  const errors = [];
  const startedAt = new Date().toISOString();
  let cursor = from; let pages = 0; let seen = 0; let complete = false;
  while (Date.now() < deadline) {
    const qs = new URLSearchParams({ limit: '100', version: 'latest' });
    if (cursor) qs.set('cursor', cursor);
    if (since) qs.set('updated_since', since);
    let d = null;
    for (let attempt = 0; attempt < 3 && !d; attempt++) {
      try {
        const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 20000);
        const r = await fetchImpl(`${BASE}?${qs}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ac.signal });
        clearTimeout(t);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        d = await r.json();
      } catch (e) {
        if (attempt === 2) errors.push({ what: `registry page ${pages + 1}`, error: String(e.message || e).slice(0, 120) });
        else await sleep(1500 * (attempt + 1));
      }
    }
    if (!d) break;
    pages += 1;
    for (const { server, _meta: meta } of d.servers || []) {
      seen += 1;
      if (meta?.['io.modelcontextprotocol.registry/official']?.status === 'deleted') continue;
      const e = toEntry(server);
      if (!e) continue;
      const key = e.repo.toLowerCase();
      map[key] = map[key] && map[key].name !== e.name ? better(map[key], e) : e;
    }
    if (pages % 50 === 0) log(`registry: ${pages} pages, ${seen} servers, ${Object.keys(map).length} with a GitHub repo`);
    cursor = d.metadata?.nextCursor || '';
    if (!cursor) { complete = true; break; }
  }
  return { map, pages, seen, complete, cursor: complete ? '' : cursor, startedAt, errors };
}

/** Is this registry entry really the repo owner's? Anyone can name any repo as their server's repository, so an
 *  entry counts only when its namespace was verified for the same owner: io.github.<owner>/... (the registry
 *  checks GitHub login for those), or a domain namespace (com.example/...) whose domain is the repo's homepage. */
export function trusted(entry, item) {
  if (!entry || !item) return false;
  const name = String(entry.name || '').toLowerCase();
  const owner = item.repo.split('/')[0].toLowerCase();
  if (name.startsWith(`io.github.${owner}/`)) return true;
  const ns = name.split('/')[0];
  if (!ns || ns.startsWith('io.github.')) return false;
  const domain = ns.split('.').reverse().join('.');
  let host = '';
  try { host = new URL(item.home || '').hostname.toLowerCase().replace(/^www\./, ''); } catch { return false; }
  return !!host && (host === domain || host.endsWith(`.${domain}`));
}
