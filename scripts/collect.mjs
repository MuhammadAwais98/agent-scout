// The daily run (GitHub Actions, .github/workflows/daily.yml; or by hand: GITHUB_TOKEN=... node scripts/collect.mjs).
// 1. GitHub search: MCP servers and Agent Skills, with stars and dates
// 2. the official MCP Registry: real install data (first run reads it all, later runs only what changed)
// 3. star history: today's stars for every repo found today
// 4. code checks: repos never checked, then repos with new commits, then the oldest checks; within a time budget
// 5. MCP Registry entries we trust, and the live tool list of each hosted server among them (Level 1 preview)
// 6. writes data/*.json, one record per line so the daily git diff stays readable
// Whatever fails is listed in meta.errors and the previous data is kept for it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discover } from '../lib/discover.js';
import { makeGitHub } from '../lib/github.js';
import { addDay } from '../lib/history.js';
import { findLures } from '../lib/lure.js';
import { probe } from '../lib/probe.js';
import { trackChanges } from '../lib/toolwatch.js';
import { packageSources } from '../lib/consistency.js';
import { knownVulns } from '../lib/vulns.js';
import { syncRegistry, trusted } from '../lib/registry.js';
import { SCAN_VERSION, scanRepo } from '../lib/scan.js';
import { DAY, pool, ymd } from '../lib/util.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');
const CACHE = join(ROOT, 'cache'); // used by the collector only, not deployed with the functions
const env = (k, d) => (process.env[k] ? Number(process.env[k]) : d);
const MAX_SCANS = env('MAX_SCANS', 220);
const MAX_RELEASES = env('MAX_RELEASES', 40); // release commits checked a day (see step 5)
const BUDGET_MIN = env('TIME_BUDGET_MIN', 22);
const REGISTRY_MIN = env('REGISTRY_MIN', 9);
const DROP_AFTER_DAYS = 14; // a repo no search brought back for two weeks leaves the catalog

const started = Date.now();
const deadline = started + BUDGET_MIN * 60e3;
const log = (...a) => console.log(`[${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s]`, ...a);
const read = (f, d) => { try { return JSON.parse(readFileSync(join(DATA, f), 'utf8')); } catch { return d; } };

/** JSON with one record per line. */
function lines(value) {
  if (Array.isArray(value)) return `[\n${value.map((v) => JSON.stringify(v)).join(',\n')}\n]\n`;
  return `{\n${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}\n`;
}
const write = (f, v) => writeFileSync(join(DATA, f), lines(v));

const now = new Date().toISOString();
const today = ymd(Date.parse(now));
const prevMeta = read('meta.json', {});
const prevItems = read('items.json', []);
const prevScans = read('scans.json', {});
const prevHistory = read('history.json', { days: [], stars: {} });
const registryAll = (() => { try { return JSON.parse(readFileSync(join(CACHE, 'registry-all.json'), 'utf8')); } catch { return {}; } })();
const errors = [];

const gh = makeGitHub({ token: process.env.GITHUB_TOKEN || '' });
log(`start ${now} (token: ${gh.hasToken ? 'yes' : 'no'})`);

// ---- 1. GitHub search
const found = await discover(gh, now, { log });
const searchOk = found.answered >= Math.ceil(found.asked / 2);
if (!searchOk) errors.push({ what: 'github search', error: `only ${found.answered} of ${found.asked} searches answered: kept the previous catalog` });
const items = new Map();
for (const it of prevItems) {
  const seenAgo = (Date.parse(now) - Date.parse(it.seen || now)) / DAY;
  if (seenAgo <= DROP_AFTER_DAYS) items.set(it.repo.toLowerCase(), it);
}
if (searchOk) for (const [k, it] of found.items) items.set(k, { ...it, seen: today });
log(`catalog: ${items.size} items (${found.items.size} found today)`);

// ---- 2. MCP Registry
const reg = prevMeta.registry || {};
const resume = !reg.complete || !reg.syncedAt;
const r = await syncRegistry({
  prev: registryAll,
  since: resume ? '' : new Date(Date.parse(reg.syncedAt) - 3600e3).toISOString(),
  cursor: resume ? reg.cursor || '' : '',
  deadline: Math.min(deadline, Date.now() + REGISTRY_MIN * 60e3),
  log,
});
errors.push(...r.errors);
const registryMeta = {
  complete: resume ? r.complete : true,
  cursor: r.cursor || '',
  // an unfinished first read keeps the start time of that read, so the next incremental pass misses nothing
  syncedAt: resume ? (r.complete ? reg.startedAt || r.startedAt : reg.syncedAt || '') : r.complete ? r.startedAt : reg.syncedAt,
  startedAt: resume ? reg.startedAt || r.startedAt : r.startedAt,
  servers: Object.keys(r.map).length,
  pages: r.pages,
};
log(`registry: ${r.pages} pages read, ${registryMeta.servers} servers with a GitHub repo, ${registryMeta.complete ? 'complete' : 'to be continued'}`);

// ---- 3. star history (only numbers measured today)
const measured = searchOk ? [...items.values()].filter((i) => i.seen === today) : [];
const history = measured.length ? addDay(prevHistory, today, measured) : prevHistory;

// ---- 4. code checks
const scans = { ...prevScans };
// repos with any sign of a fake look-alike are checked first, so the README check reaches them soon
const suspect = findLures([...items.values()], (it) => scans[it.repo.toLowerCase()], { any: true, now });
const need = (it) => {
  const s = scans[it.repo.toLowerCase()];
  if (suspect.has(it.repo.toLowerCase()) && (!s || s.v !== SCAN_VERSION || s.pushed !== it.pushed)) return -1;
  if (!s) return 0; // never checked
  // new commits, or checked by older rules: a new SCAN_VERSION refreshes the catalog over a few days without making
  // never-checked repos wait
  if (s.pushed !== it.pushed || s.v !== SCAN_VERSION) return 1;
  if (Date.parse(now) - Date.parse(s.at) > 14 * DAY) return 2; // old check
  return 9;
};
const queue = [...items.values()]
  .filter((it) => suspect.has(it.repo.toLowerCase()) || (!it.archived && !it.list && (it.stars >= 10 || Date.parse(now) - Date.parse(it.created) < 7 * DAY)))
  .map((it) => [need(it), it]).filter(([p]) => p < 9)
  .sort((a, b) => a[0] - b[0] || b[1].stars - a[1].stars)
  .slice(0, MAX_SCANS).map(([, it]) => it);
log(`checks: ${queue.length} to run (${suspect.size} with a sign of a fake repo)`);
let done = 0;
await pool(queue, 4, async (it) => {
  const s = await scanRepo(gh, it);
  if (s) { scans[it.repo.toLowerCase()] = s; done += 1; }
  if (done && done % 25 === 0) log(`checks: ${done} done`);
}, () => Date.now() > deadline - 60e3 || gh.stats.limited.core);
log(`checks: ${done} done, ${Object.keys(scans).length} on file`);

// ---- 5. registry entries we trust (the owner's own namespace), and the live tool lists of their hosted servers
const registry = {};
let untrusted = 0;
for (const [k, e] of Object.entries(r.map)) {
  const it = items.get(k);
  if (!it) continue;
  if (trusted(e, it)) registry[k] = e; else untrusted += 1;
}
// the source repo each npm and PyPI package names on its own page (kept a week; consistency.js), to see when the
// package the command installs says it comes from another repo
const prevRegistry = read('registry.json', {});
const resolve = async (full) => (await gh.repo(full))?.full_name || '';
let srcAsked = 0;
await pool(Object.entries(registry), 6, async ([k, e]) => {
  const src = await packageSources(e, prevRegistry[k]?.src, { resolve });
  if (src) { registry[k] = { ...e, src }; srcAsked += 1; }
}, () => Date.now() > deadline);
// not asked today (out of time): keep yesterday's answers
for (const [k, e] of Object.entries(registry)) if (!e.src && prevRegistry[k]?.src) registry[k] = { ...e, src: prevRegistry[k].src };
log(`package sources: ${srcAsked} registry entries with an npm or PyPI package`);
// known vulnerabilities in the package version the command runs (OSV.dev, one batch query; vulns.js)
const prevVulns = Object.fromEntries(Object.entries(prevRegistry).filter(([, e]) => e.vulns).map(([k, e]) => [k, e.vulns]));
const vulns = await knownVulns(registry, prevVulns, { log });
for (const [k, v] of Object.entries(vulns)) if (registry[k]) registry[k] = { ...registry[k], vulns: v };

// "we installed what we reviewed": when npm provenance says the package was built from a commit of this repo that the
// code check did not read (the check reads the default branch, a release is built from its tag), that commit is
// checked too, once per commit. Kept with the registry entry, so a new code check of the branch does not drop it.
const releaseQueue = [];
for (const [k, e] of Object.entries(registry)) {
  const found = Object.entries(e.src || {}).find(([pk, x]) => pk.startsWith('npm:') && /^[0-9a-f]{40}$/.test(x.prov?.commit || '') && (x.prov.repo.toLowerCase() === k || x.prov.moved));
  if (!found) continue;
  const [pk, x] = found;
  const old = prevRegistry[k]?.release;
  if (old?.sha === x.prov.commit) { registry[k] = { ...registry[k], release: old }; continue; }
  if (scans[k]?.sha === x.prov.commit) continue; // the code check read that commit
  releaseQueue.push([k, pk.slice(4), x]);
  if (old) registry[k] = { ...registry[k], release: old }; // until the new release commit is checked
}
let releasesDone = 0;
await pool(releaseQueue.slice(0, MAX_RELEASES), 3, async ([k, pkg, x]) => {
  const it = items.get(k);
  if (!it) return;
  const s = await scanRepo(gh, it, { at: x.prov.commit });
  if (!s) return;
  registry[k] = { ...registry[k], release: { sha: x.prov.commit, pkg, version: x.pv || '', at: s.at, v: s.v, level: s.level, total: s.total, findings: s.findings.slice(0, 15), caps: s.caps, ...(s.capAt ? { capAt: s.capAt } : {}), files: s.files } };
  releasesDone += 1;
}, () => Date.now() > deadline - 60e3 || gh.stats.limited.core);
log(`release commits: ${releasesDone} checked today, ${releaseQueue.length - releasesDone} waiting, ${Object.values(registry).filter((e) => e.release).length} on file`);

const probes = [];
for (const [k, e] of Object.entries(registry)) {
  const remote = e.remotes.find((x) => x.t === 'streamable-http' && !x.hdr.some((h) => h.req));
  if (remote) probes.push([k, remote.url]);
}
const prevTools = read('tools.json', {});
const tools = {};
log(`tools: ${probes.length} hosted servers to ask (${untrusted} registry entries name a repo they do not own: left out)`);
await pool(probes, 6, async ([k, url]) => {
  const p = await probe(url);
  // keep the last good list when a server is down today, and say when it was taken
  // and compare today's tools with the last list (the last 10 changes are kept)
  tools[k] = p.ok ? trackChanges(prevTools[k], p) : !prevTools[k]?.ok ? p : { ...prevTools[k], lastTry: { at: p.at, error: p.error } };
}, () => Date.now() > deadline);
log(`tools: ${Object.values(tools).filter((t) => t.ok).length} answered, ${Object.values(tools).reduce((n, t) => n + (t.count || 0), 0)} tools, ${Object.values(tools).filter((t) => t.changes?.[0]?.at === t.at).length} changed today`);

// ---- 6. write
const keys = new Set(items.keys());
const keptScans = Object.fromEntries(Object.entries(scans).filter(([k]) => keys.has(k)));
const errs = [...errors, ...gh.stats.errors.filter((e) => !/^file /.test(e.what))];
const meta = {
  v: 1,
  updated: searchOk ? now : prevMeta.updated || now,
  ran: now,
  totals: { ...(prevMeta.totals || {}), ...found.totals },
  registry: registryMeta,
  counts: { items: items.size, scans: Object.keys(keptScans).length, inRegistry: Object.keys(registry).length, untrustedRegistry: untrusted, liveTools: Object.values(tools).filter((t) => t.ok).length, historyDays: history.days.length },
  run: { seconds: Math.round((Date.now() - started) / 1000), searches: `${found.answered}/${found.asked}`, known: found.known, apiCalls: gh.stats.calls, filesRead: gh.stats.raw, checks: done, limited: gh.stats.limited },
  errors: errs.slice(0, 40),
  errorCount: errs.length,
};
write('items.json', [...items.values()].sort((a, b) => b.stars - a.stars));
write('scans.json', keptScans);
write('registry.json', registry);
write('tools.json', tools);
mkdirSync(CACHE, { recursive: true });
writeFileSync(join(CACHE, 'registry-all.json'), lines(r.map));
writeFileSync(join(DATA, 'history.json'), `{"days":${JSON.stringify(history.days)},"stars":${lines(history.stars)}}\n`);
writeFileSync(join(DATA, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
log(`written. ${meta.errorCount} errors.`);
