// A cache of MCP answers in each running copy. The data changes at most once a day and every read-only method and
// tool is a pure lookup over it, so the same question gets the same answer until the data changes.
//  - The key is the method and a canonical JSON of its params (keys sorted, the client's _meta left out). The value is
//    the result only: the caller wraps it with the request's own id.
//  - A bounded LRU (500 answers). It is emptied when the catalog object or its data version (meta v/updated/ran)
//    changes.
//  - Never kept: errors, results with isError, check_safety unless it answered from the daily check of a repo in the
//    catalog, and anything that called GitHub live (the cache sees ctx.liveScan being called).
export const MAX = 500;

/** Only these are pure lookups over the catalog. */
const METHODS = new Set(['initialize', 'tools/list', 'resources/list', 'resources/templates/list', 'resources/read', 'prompts/list', 'prompts/get']);
const TOOLS = new Set(['search_tools', 'whats_new', 'trending', 'tool_details', 'check_safety', 'compare']);

const canon = (v) => {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
};
const repoKey = (r) => String(r || '').replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\/+$/, '');

let store = new Map();
let owner = null;
let version = null;
export const stats = { hits: 0, misses: 0 };

export const versionOf = (catalog) => { const m = catalog?.meta || {}; return m.updated || m.ran ? `${m.v ?? ''}|${m.updated ?? ''}|${m.ran ?? ''}` : null; };

/** The key for a message, or null when it must not be cached. */
export function keyOf(msg, ctx) {
  const { method, params } = msg;
  const { _meta, ...p } = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
  if (METHODS.has(method)) return `${method}\n${canon(p)}`;
  if (method !== 'tools/call' || !TOOLS.has(p.name)) return null;
  const a = p.arguments && typeof p.arguments === 'object' ? p.arguments : {};
  if (p.name === 'check_safety') {
    // only the daily check of a repo in the catalog; fresh=true or a repo outside it is read live from GitHub
    const c = ctx.catalog; const it = c?.get(repoKey(a.repo));
    if (a.fresh === true || !it || !c.scanOf(it)) return null;
  }
  return `${method}\n${canon({ name: p.name, arguments: a })}`;
}

function sync(ctx) {
  const v = versionOf(ctx.catalog);
  if (owner !== ctx.catalog || v !== version) { store = new Map(); owner = ctx.catalog; version = v; }
  return v !== null;
}

/** Answer `msg` from the cache or by running `run(ctx)`, which gives the result (never the envelope). Returns
 *  { result } or { error } exactly as run gave it. */
export async function cached(msg, ctx, run) {
  if (!ctx?.catalog || !sync(ctx)) return run(ctx);
  const key = keyOf(msg, ctx);
  if (key === null) return run(ctx);
  if (store.has(key)) { const r = store.get(key); store.delete(key); store.set(key, r); stats.hits++; return { result: r }; }
  stats.misses++;
  let live = false;
  const watched = ctx.liveScan ? { ...ctx, liveScan: (...x) => { live = true; return ctx.liveScan(...x); } } : ctx;
  const out = await run(watched);
  if (live || out.error || !out.result || out.result.isError || owner !== ctx.catalog) return out;
  store.set(key, out.result); // shared by every later hit: callers only serialize it, never change it
  if (store.size > MAX) store.delete(store.keys().next().value);
  return out;
}

export const size = () => store.size;
export function clear() { store = new Map(); owner = null; version = null; stats.hits = 0; stats.misses = 0; }
