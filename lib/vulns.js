// Known vulnerabilities in the package version the install command runs, and in its dependencies, from OSV.dev (the
// open vulnerability database that collects the GitHub, PyPI and other advisory databases). Each day, for every npm
// and PyPI package of the trusted registry entries: its dependency tree from deps.dev (Google's open package data, as
// deps.dev resolved it for that version), then one OSV.dev batch query for the package and every dependency, and the
// details of each advisory not seen before. Facts with their advisory id; nothing here calls a version safe, and no
// advisory found means only that OSV.dev lists none for those versions.
import { UA, clean } from './util.js';

const OSV = 'https://api.osv.dev/v1';
const DEPS = 'https://api.deps.dev/v3/systems';
const ECO = { npm: 'npm', pypi: 'PyPI' };
const SYS = { npm: 'npm', pypi: 'pypi' };
const SEV = { CRITICAL: 'high', HIGH: 'high', MODERATE: 'medium', MEDIUM: 'medium', LOW: 'low' };
const MAX_DEPS = 20; // dependencies with advisories kept per package
const MAX_IDS = 6; // advisories kept per package or dependency

export const VULN_NOTE = 'From OSV.dev, for the package version the install command runs and its dependencies as deps.dev resolved them for that version (a fresh install can pick newer dependency versions, which may be fixed). An advisory may not matter for how you use the server. No advisory listed does not mean the package is safe.';

/** The concrete version a registry package is installed at: the one the registry pins, else the one npm gave as latest. */
export function versionOf(p, src) {
  if (p.v && !/^latest$/i.test(p.v)) return p.v;
  return src?.pv || '';
}

const norm = (eco, n) => (eco === 'PyPI' ? String(n || '').toLowerCase().replace(/[-_.]+/g, '-') : String(n || ''));

/** The fixed versions an OSV advisory gives for one package. */
export function fixedIn(v, eco, name) {
  const out = [];
  for (const a of v?.affected || []) {
    if (a?.package?.ecosystem !== eco || norm(eco, a.package.name) !== norm(eco, name)) continue;
    for (const r of a.ranges || []) for (const e of r.events || []) if (e.fixed) out.push(String(e.fixed));
  }
  return [...new Set(out)].slice(0, 3);
}

/** One advisory as kept: { id, s ('high' | 'medium' | 'low' | ''), sum, fixed, cve? }. */
export function slim(v, eco, name) {
  const cve = (v.aliases || []).find((a) => /^CVE-/.test(a));
  return { id: v.id, s: SEV[String(v.database_specific?.severity || '').toUpperCase()] || '', sum: clean(v.summary || v.details || '', 160), fixed: fixedIn(v, eco, name), ...(cve ? { cve } : {}) };
}

const RANK = { high: 0, medium: 1, low: 2, '': 3 };
const worstFirst = (a, b) => RANK[a.s || ''] - RANK[b.s || ''];

async function call(url, body, fetchImpl, timeout = 20000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeout);
  try {
    const r = await fetchImpl(url, { method: body ? 'POST' : 'GET', headers: { 'User-Agent': UA, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: ac.signal });
    return r.ok ? await r.json() : { httpStatus: r.status };
  } catch { return null; } finally { clearTimeout(t); }
}

async function pool(list, n, fn) {
  const q = [...list];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { for (let x; (x = q.shift()) !== undefined;) await fn(x); }));
}

/** The dependencies deps.dev resolved for a package version: [{ name, v, d (direct) }], or null when it has none. */
export function depsOf(answer) {
  if (!Array.isArray(answer?.nodes)) return null;
  return answer.nodes.filter((n) => n.relation !== 'SELF' && n.versionKey?.name && n.versionKey?.version).map((n) => ({ name: n.versionKey.name, v: n.versionKey.version, d: n.relation === 'DIRECT' }));
}

/** { [registry key]: { 'npm:id': { v, at, tree, list, deps } } } for every registry entry with an npm or PyPI package.
 *  tree: deps.dev had a dependency tree for the version; list: advisories of the package itself; deps: dependencies
 *  with advisories [{ n, v, d, list }]. `prev`: yesterday's answers, the same shape: kept when OSV.dev does not answer,
 *  and their advisory details reused. */
export async function knownVulns(registry, prev = {}, { fetchImpl = globalThis.fetch, now = Date.now(), maxDetails = 300, log = () => {} } = {}) {
  const want = []; // { k, pk, t, eco, name, v }
  for (const [k, e] of Object.entries(registry)) {
    for (const p of e.packages || []) {
      if (!ECO[p.t]) continue;
      const v = versionOf(p, e.src?.[`${p.t}:${p.id}`]);
      if (v) want.push({ k, pk: `${p.t}:${p.id}`, t: p.t, eco: ECO[p.t], name: p.id, v });
    }
  }
  // 1. the dependency trees (deps.dev); a package deps.dev has no tree for is looked up alone
  await pool(want, 6, async (w) => {
    const a = await call(`${DEPS}/${SYS[w.t]}/packages/${encodeURIComponent(w.name)}/versions/${encodeURIComponent(w.v)}:dependencies`, null, fetchImpl);
    w.deps = a && !a.httpStatus ? depsOf(a) : null;
  });
  // 2. one OSV.dev batch query for every package and dependency version
  const key = (eco, name, v) => `${eco}|${norm(eco, name)}|${v}`;
  const queries = new Map();
  for (const w of want) {
    queries.set(key(w.eco, w.name, w.v), [w.eco, w.name, w.v]);
    for (const d of w.deps || []) queries.set(key(w.eco, d.name, d.v), [w.eco, d.name, d.v]);
  }
  const ids = new Map(); // key → [advisory id] (only answered keys)
  const list = [...queries.entries()];
  for (let i = 0; i < list.length; i += 1000) {
    const part = list.slice(i, i + 1000);
    const res = await call(`${OSV}/querybatch`, { queries: part.map(([, [eco, name, version]]) => ({ package: { name, ecosystem: eco }, version })) }, fetchImpl, 40000);
    if (!Array.isArray(res?.results)) continue;
    part.forEach(([k], j) => ids.set(k, (res.results[j]?.vulns || []).map((x) => x.id)));
  }
  // 3. the details of each advisory, once: from yesterday's answers, else from OSV.dev
  const details = new Map(); // `${eco}|${name}|${id}` → slim
  const remember = (eco, name, a) => { if (a?.id && (a.sum || a.s)) details.set(`${eco}|${norm(eco, name)}|${a.id}`, a); };
  for (const byPkg of Object.values(prev || {})) for (const [pk, x] of Object.entries(byPkg || {})) {
    const [t, ...rest] = pk.split(':'); const eco = ECO[t];
    for (const a of x.list || []) remember(eco, rest.join(':'), a);
    for (const d of x.deps || []) for (const a of d.list || []) remember(eco, d.n, a);
  }
  const need = new Map(); // id → [[eco, name]]
  for (const [k, l] of ids) { const [eco, name] = k.split('|'); for (const id of l) if (!details.has(`${eco}|${name}|${id}`)) need.set(id, [...(need.get(id) || []), [eco, name]]); }
  let asked = 0;
  await pool([...need.keys()].slice(0, maxDetails), 6, async (id) => {
    asked += 1;
    const v = await call(`${OSV}/vulns/${encodeURIComponent(id)}`, null, fetchImpl);
    if (!v || v.httpStatus) return;
    for (const [eco, name] of need.get(id)) details.set(`${eco}|${name}|${id}`, v.withdrawn ? { id, withdrawn: true } : slim(v, eco, name));
  });
  const adv = (eco, name, v) => (ids.get(key(eco, name, v)) || []).map((id) => details.get(`${eco}|${norm(eco, name)}|${id}`) || { id, s: '', sum: '', fixed: [] }).filter((a) => !a.withdrawn).sort(worstFirst).slice(0, MAX_IDS);
  // 4. per registry entry and package
  const out = {};
  const at = new Date(now).toISOString();
  for (const w of want) {
    if (!ids.has(key(w.eco, w.name, w.v))) { const old = prev?.[w.k]?.[w.pk]; if (old) (out[w.k] ||= {})[w.pk] = old; continue; } // not answered: keep what we had
    const deps = (w.deps || []).map((d) => ({ n: d.name, v: d.v, d: d.d, list: adv(w.eco, d.name, d.v) })).filter((d) => d.list.length)
      .sort((a, b) => worstFirst(a.list[0], b.list[0]) || Number(b.d) - Number(a.d)).slice(0, MAX_DEPS);
    (out[w.k] ||= {})[w.pk] = { v: w.v, at, tree: !!w.deps, ...(w.deps ? { depCount: w.deps.length } : {}), list: adv(w.eco, w.name, w.v), deps };
  }
  log(`known vulnerabilities: ${want.length} packages, ${want.filter((w) => w.deps).length} with a deps.dev tree, ${queries.size} versions asked, ${asked} advisories read`);
  return out;
}

/** The known advisories of a repo's packages and their dependencies, worst first:
 *  [{ package, version, dep?: { name, version, direct }, id, severity, summary, fixed, cve?, link }]. */
export function vulnsOf(reg) {
  const out = [];
  const row = (name, x, a, dep) => ({ package: name, version: x.v, ...(dep ? { dep } : {}), id: a.id, severity: a.s || 'unknown', summary: a.sum || '', fixed: a.fixed || [], ...(a.cve ? { cve: a.cve } : {}), link: `https://osv.dev/vulnerability/${encodeURIComponent(a.id)}` });
  for (const [pk, x] of Object.entries(reg?.vulns || {})) {
    const name = pk.split(':').slice(1).join(':');
    for (const a of x.list || []) out.push(row(name, x, a, null));
    for (const d of x.deps || []) for (const a of d.list || []) out.push(row(name, x, a, { name: d.n, version: d.v, direct: !!d.d }));
  }
  const r = (s) => RANK[s === 'unknown' ? '' : s];
  return out.sort((a, b) => r(a.severity) - r(b.severity) || Number(!!a.dep) - Number(!!b.dep));
}

/** What was looked up for a repo: [{ package, version, tree, depCount? }]. */
export const vulnScope = (reg) => Object.entries(reg?.vulns || {}).map(([pk, x]) => ({ package: pk.split(':').slice(1).join(':'), version: x.v, tree: !!x.tree, ...(x.depCount != null ? { depCount: x.depCount } : {}), at: x.at }));
