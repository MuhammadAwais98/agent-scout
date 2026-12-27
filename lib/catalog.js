// The catalog: the collected data and every question asked of it, by the site build, the MCP server and the API.
// Pure functions over plain data; loadData() is the only part that reads files.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gainOf, seriesOf } from './history.js';
import { worksWith } from './agents.js';
import { CATEGORIES, categoriesOf, categoryById } from './categories.js';
import { accessChecks, accessLevel } from './access.js';
import { installFor } from './install.js';
import { installChecks, installLevel, provenanceFacts } from './consistency.js';
import { LURE_ADVICE, LURE_VERDICT, findLures } from './lure.js';
import { CAPABILITIES, RULES, SEVERITY } from './rules.js';
import { DAY, SITE } from './util.js';
import { onlyMcpTopic } from './discover.js';
import { vulnScope, vulnsOf } from './vulns.js';
import { KNOWN } from './known.js';

const KNOWN_REPOS = new Set(KNOWN.map((k) => k.repo.toLowerCase()));

export const FILES = ['meta', 'items', 'scans', 'registry', 'history', 'tools'];

export function loadData(dir = join(process.cwd(), 'data')) {
  const read = (f, d) => { try { return JSON.parse(readFileSync(join(dir, `${f}.json`), 'utf8')); } catch { return d; } };
  return { meta: read('meta', {}), items: read('items', []), scans: read('scans', {}), registry: read('registry', {}), history: read('history', { days: [], stars: {} }), tools: read('tools', {}) };
}

export const LEVELS = {
  clean: 'No issues found',
  review: 'Review suggested',
  attention: 'Needs attention',
};

/** What the code check read, said plainly. A commit is named only when a real commit sha is on file; scans keep it
 *  in `sha` (GitHub's tree API, asked for a branch, gives the commit's sha). Otherwise: the date and the default branch. */
export function checkInfo(s, repo, branch = '') {
  if (!s) return null;
  const date = String(s.at || '').slice(0, 10);
  const label = LEVELS[s.level] || s.level;
  if (s.toolsOnly) return { date, label, toolsOnly: true, commit: null, commitUrl: null, source: 'the live tool list only', text: `Tool list check: ${label} on ${date}. The repo's code is not checked yet.` };
  const commit = /^[0-9a-f]{40}$/.test(s.sha || '') ? s.sha : null;
  const source = commit ? `GitHub source at commit ${commit.slice(0, 7)}` : `GitHub source of the default branch${branch ? ` (${branch})` : ''}, commit not recorded`;
  return { date, label, commit, commitUrl: commit ? `https://github.com/${repo}/commit/${commit}` : null, source, text: `Code check: ${label} on ${date}, ${source}.` };
}

const words = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function makeCatalog(data) {
  const items = data.items || [];
  const byKey = new Map(items.map((i) => [i.repo.toLowerCase(), i]));
  const now = data.meta?.updated || new Date().toISOString();
  const gains = new Map();
  const gain = (it) => {
    const k = it.repo.toLowerCase();
    if (!gains.has(k)) gains.set(k, gainOf(data.history, it.repo, { created: it.created, window: 7 }));
    return gains.get(k);
  };
  const toolsOf = (it) => data.tools?.[it.repo.toLowerCase()] || null;
  const worst = (...lv) => lv.filter(Boolean).sort((a, b) => ({ attention: 3, review: 2, clean: 1 }[b] - { attention: 3, review: 2, clean: 1 }[a]))[0] || null;
  // the code check and the live tool list together: the worse level wins, the tool findings come first
  const merged = new Map();
  const scanOf = (it) => {
    const k = it.repo.toLowerCase();
    if (merged.has(k)) return merged.get(k);
    const s = data.scans?.[k] || null;
    const t = toolsOf(it);
    const tf = t?.ok ? t.findings || [] : [];
    let out = s;
    if (tf.length || (!s && t?.ok)) {
      const base = s || { at: t.at, files: 0, caps: [], findings: [], total: 0, level: 'clean', toolsOnly: true };
      out = { ...base, level: worst(base.level, t.level), total: (base.total || 0) + tf.length, findings: [...tf, ...base.findings].sort((a, b) => SEVERITY[b.s] - SEVERITY[a.s]).slice(0, 30) };
    }
    merged.set(k, out);
    return out;
  };
  // fake look-alike repos, from signs across the whole catalog (see lure.js); computed once, on first use
  let lures = null;
  const luresAll = () => lures || (lures = findLures(items, scanOf, { now }));
  const lureOf = (it) => luresAll().get(it.repo.toLowerCase()) || null;
  const lureView = (l) => (l ? { verdict: LURE_VERDICT, advice: LURE_ADVICE, campaign: l.campaign.label, signs: l.signs.map((x) => ({ sign: x.title, why: x.text })) } : null);
  const toolNames = (it) => { const t = toolsOf(it); return t?.ok ? t.tools.map((x) => x.name).join(' ') : ''; };
  // categories, from words in the name, description, topics and live tool names (categories.js); kept per repo
  const cats = new Map();
  const categoriesOfIt = (it) => { const k = it.repo.toLowerCase(); if (!cats.has(k)) cats.set(k, categoriesOf(it, toolNames(it))); return cats.get(k); };
  const regOf = (it) => data.registry?.[it.repo.toLowerCase()] || null;
  const worksWithOf = (it) => worksWith(it, scanOf(it), { registry: regOf(it), liveTools: toolsOf(it) });
  const ageDays = (iso) => (iso ? Math.floor((Date.parse(now) - Date.parse(iso)) / DAY) : Infinity);
  // an app or library that supports MCP, not an MCP server: only its plain "mcp" topic says MCP (discover.js), and
  // neither the MCP Registry, a live tool list, a server.json in the repo nor the known list shows a server
  // can it do more than its job needs? (access.js) Not for fakes or apps with MCP support
  const accessOf = (it) => (lureOf(it) || appOf(it) ? [] : accessChecks(it, scanOf(it), { categories: categoriesOfIt(it).map((id) => ({ id, label: categoryById(id)?.label || id })), live: toolsOf(it) }));
  const appOf = (it) => onlyMcpTopic(it) && !regOf(it) && !toolsOf(it)?.ok && !data.scans?.[it.repo.toLowerCase()]?.install?.server && !KNOWN_REPOS.has(it.repo.toLowerCase());

  /** The public shape of an item; `full` adds install steps, findings and the star series. */
  function view(it, { full = false } = {}) {
    const s = scanOf(it);
    const g = gain(it);
    const v = {
      repo: it.repo,
      page: `${SITE}/t/${it.repo}/`,
      github: `https://github.com/${it.repo}`,
      kind: it.kind,
      desc: it.desc,
      stars: it.stars,
      gain: g,
      forks: it.forks,
      issues: it.issues,
      license: it.license || '',
      lang: it.lang || '',
      created: it.created,
      pushed: it.pushed,
      inRegistry: !!regOf(it),
      worksWith: worksWithOf(it),
      categories: categoriesOfIt(it),
      // commitTree: the old name of commit, kept for API users
      safety: s ? { level: s.level, label: LEVELS[s.level], findings: s.total, scanned: s.at, commitTree: s.sha, checked: checkInfo(s, it.repo, it.branch) } : null,
    };
    if (it.home) v.home = it.home;
    if (it.archived) v.archived = true;
    if (it.list) v.list = true;
    if (appOf(it)) v.app = true;
    const lure = lureOf(it);
    if (lure) v.lure = lureView(lure);
    if (ageDays(it.pushed) > 365) v.stale = true;
    const t = toolsOf(it);
    if (t) v.liveTools = t.ok ? { ok: true, at: t.at, url: t.url, count: t.count, server: t.server, ...(t.lastTry ? { lastTry: t.lastTry } : {}), ...(t.since ? { since: t.since } : {}), ...(t.changes?.length ? { changes: t.changes } : {}) } : { ok: false, at: t.at, url: t.url, error: t.error };
    if (full && t?.ok) v.liveTools.tools = t.tools;
    if (full) {
      v.topics = it.topics || [];
      v.install = installFor(it, regOf(it), s);
      // do the registry entry, the package and the repo agree? (consistency.js)
      const checks = installChecks(it, regOf(it), s);
      if (checks.length) v.install.checks = checks;
      if (regOf(it)?.src || s?.install) v.install.compared = true;
      const prov = provenanceFacts(it, regOf(it), s);
      if (prov.length) v.install.provenance = prov;
      const vul = vulnsOf(regOf(it));
      if (vul.length) v.install.vulns = vul;
      const scope = vulnScope(regOf(it));
      if (scope.length) v.install.vulnScope = scope;
      // the release commit an npm package was built from, checked too (collect.mjs, step 5)
      const rel = regOf(it)?.release;
      if (rel && !lureOf(it)) v.install.release = { package: rel.pkg, version: rel.version, commit: rel.sha, commitUrl: `https://github.com/${it.repo}/commit/${rel.sha}`, level: rel.level, label: LEVELS[rel.level] || rel.level, findings: rel.total, at: rel.at, filesRead: rel.files, canDo: (rel.caps || []).map((x) => CAPABILITIES[x] || x),
        items: (rel.findings || []).map((f) => ({ rule: f.r, title: RULES[f.r]?.title || f.r, severity: f.s, file: f.f, line: f.l, ...(f.m ? { match: f.m } : {}), link: `https://github.com/${it.repo}/blob/${rel.sha}/${f.f.split('/').map(encodeURIComponent).join('/')}#L${f.l}` })) };
      const acc = accessOf(it);
      if (s && !s.toolsOnly) v.access = { canDo: (s.caps || []).map((c) => ({ id: c, label: CAPABILITIES[c] || c, ...(s.capAt?.[c] ? { where: `${s.capAt[c].f}:${s.capAt[c].l}` } : {}) })), checks: acc };
      v.series = seriesOf(data.history, it.repo);
      if (s) {
        v.safety.caps = (s.caps || []).map((c) => CAPABILITIES[c] || c);
        v.safety.filesRead = s.files;
        v.safety.items = s.findings.map((f) => ({
          rule: f.r, title: RULES[f.r]?.title || f.r, why: RULES[f.r]?.why || '', severity: f.s,
          file: f.f, line: f.l, ...(f.m ? { match: f.m } : {}),
          link: f.f.startsWith('tool:') ? `${SITE}/t/${it.repo}/#tools`
            : `https://github.com/${it.repo}/blob/${v.safety.checked.commit || encodeURIComponent(it.branch || 'HEAD')}/${f.f.split('/').map(encodeURIComponent).join('/')}#L${f.l}`,
        }));
        // what runs by itself and what a skill asks for (hooks, allowed-tools, scripts/; see rules.js)
        const at = (f, l) => `https://github.com/${it.repo}/blob/${v.safety.checked.commit || encodeURIComponent(it.branch || 'HEAD')}/${f.split('/').map(encodeURIComponent).join('/')}#L${l}`;
        if (s.hooks?.length) v.safety.runs = { total: s.hookCount || s.hooks.length, hooks: s.hooks.map((h) => ({ on: h.e, ...(h.m ? { matcher: h.m } : {}), command: h.c, file: h.f, line: h.l, link: at(h.f, h.l) })) };
        if (s.tools?.length) v.safety.tools = s.tools;
        if (s.scripts) v.safety.scripts = s.scripts;
      }
    }
    return v;
  }

  // fakes are never suggested; asked for MCP servers, apps with MCP support are left out
  const kindOk = (it, kind) => !lureOf(it) && (!kind || kind === 'any' || it.kind === kind) && !(kind === 'mcp-server' && appOf(it));
  const safeOk = (it, safe) => !safe || scanOf(it)?.level === 'clean';
  const rate = (it) => { const g = gain(it); return g && g.v > 0 ? g.v / g.days : 0; };
  const sorters = {
    stars: (a, b) => b.stars - a.stars,
    rising: (a, b) => rate(b) - rate(a) || b.stars - a.stars,
    new: (a, b) => Date.parse(b.created || 0) - Date.parse(a.created || 0),
    updated: (a, b) => Date.parse(b.pushed || 0) - Date.parse(a.pushed || 0),
  };

  return {
    meta: data.meta || {},
    now,
    items,
    get: (repo) => byKey.get(String(repo || '').toLowerCase()) || null,
    lureOf,
    appOf,
    /** The fake-repo signs of a repo checked live (not in the catalog), against the catalog: { verdict, … } or null. */
    lureFor(item, scan) {
      const k = item.repo.toLowerCase();
      const all = findLures([...items.filter((x) => x.repo.toLowerCase() !== k), item], (x) => (x.repo.toLowerCase() === k ? scan : scanOf(x)), { now });
      return lureView(all.get(k));
    },
    /** The fake repos, by campaign, biggest first: [{ label, items }]. */
    lureCampaigns() {
      const by = new Map();
      for (const it of items) { const l = lureOf(it); if (!l) continue; if (!by.has(l.campaign.id)) by.set(l.campaign.id, { id: l.campaign.id, label: l.campaign.label, items: [] }); by.get(l.campaign.id).items.push(it); }
      return [...by.values()].map((g) => ({ ...g, items: g.items.sort((a, b) => b.stars - a.stars) })).sort((a, b) => b.items.length - a.items.length);
    },
    view,
    scanOf,
    toolsOf,
    worksWithOf,
    categoriesOf: categoriesOfIt,
    gain,
    rate,

    /** Every word must appear in the name, description or topics. `agent`: only items that work with it (agents.js).
     *  Apps with MCP support come only when words are asked for, after the servers and skills. */
    search({ query = '', kind = 'any', sort = 'rising', safeOnly = false, limit = 10, includeLists = false, agent = '', category = '' } = {}) {
      const ws = words(query);
      const list = items.filter((it) => kindOk(it, kind) && safeOk(it, safeOnly) && (includeLists || !it.list) && !it.archived && (ws.length || !appOf(it))
        && (!agent || worksWithOf(it).some((w) => w.id === agent))
        && (!category || categoriesOfIt(it).includes(category))
        && ws.every((w) => `${it.repo} ${it.desc} ${(it.topics || []).join(' ')} ${toolNames(it)}`.toLowerCase().includes(w)));
      // name matches first when searching
      const nameHit = (it) => (ws.length && ws.every((w) => it.repo.toLowerCase().includes(w)) ? 1 : 0);
      list.sort((a, b) => appOf(a) - appOf(b) || nameHit(b) - nameHit(a) || (sorters[sort] || sorters.rising)(a, b));
      return list.slice(0, limit);
    },

    /** How many repos each category has, counted as search counts them (no fakes, lists, apps or archived repos). */
    categoryCounts() {
      const n = Object.fromEntries(CATEGORIES.map((x) => [x.id, 0]));
      for (const it of items) if (!lureOf(it) && !it.list && !it.archived && !appOf(it)) for (const id of categoriesOfIt(it)) n[id]++;
      return n;
    },

    /** Created in the last `days` days, most stars first. */
    newest({ kind = 'any', days = 7, limit = 10 } = {}) {
      return items.filter((it) => kindOk(it, kind) && !it.list && !appOf(it) && ageDays(it.created) <= days).sort(sorters.stars).slice(0, limit);
    },

    /** Most stars gained per day over the last measured week. */
    trending({ kind = 'any', limit = 10 } = {}) {
      return items.filter((it) => kindOk(it, kind) && !it.list && !appOf(it) && rate(it) > 0).sort(sorters.rising).slice(0, limit);
    },

    /** Hosted servers whose live tool list changed in the last `days` days, newest change first. */
    toolChanges({ days = 30 } = {}) {
      return items.filter((it) => { const t = toolsOf(it); return t?.ok && t.changes?.length && ageDays(t.changes[0].at) <= days; })
        .sort((a, b) => String(toolsOf(b).changes[0].at).localeCompare(String(toolsOf(a).changes[0].at)) || b.stars - a.stars);
    },

    /** Repos whose registry entry, package and repo disagree (consistency.js), worst first, then by stars. Notes alone
     *  do not count; likely fakes are left out (they have their own page). */
    installFlagged() {
      const rank = { medium: 0, low: 1 };
      return items.map((it) => [it, installLevel(installChecks(it, regOf(it), scanOf(it)))]).filter(([it, l]) => l && !lureOf(it))
        .sort((a, b) => rank[a[1]] - rank[b[1]] || b[0].stars - a[0].stars).map(([it]) => it);
    },
    installChecksOf: (it) => installChecks(it, regOf(it), scanOf(it)),
    vulnsOf: (it) => vulnsOf(regOf(it)),
    accessOf,
    /** Repos that can do more than their job needs (access.js): low first, then by stars. */
    accessFlagged() {
      return items.map((it) => [it, accessLevel(accessOf(it))]).filter(([, l]) => l === 'low').sort((a, b) => b[0].stars - a[0].stars).map(([it]) => it);
    },
    /** Repos whose installed package version has a known high or medium advisory (OSV.dev), most stars first; no fakes. */
    vulnFlagged() {
      return items.filter((it) => !lureOf(it) && vulnsOf(regOf(it)).some((x) => x.severity === 'high' || x.severity === 'medium')).sort(sorters.stars);
    },

    /** Scanned items, by level and stars. */
    scanned({ kind = 'any', level = '' } = {}) {
      return items.filter((it) => kindOk(it, kind) && scanOf(it) && (!level || scanOf(it).level === level)).sort(sorters.stars);
    },

    stats() {
      const scans = items.map(scanOf).filter(Boolean);
      const count = (lv) => scans.filter((s) => s.level === lv).length;
      return {
        tracked: items.length,
        mcp: items.filter((i) => i.kind === 'mcp-server' && !appOf(i)).length,
        apps: items.filter(appOf).length,
        skills: items.filter((i) => i.kind === 'skill').length,
        scanned: scans.length,
        clean: count('clean'), review: count('review'), attention: count('attention'),
        inRegistry: items.filter((i) => regOf(i)).length,
        registrySize: data.meta?.registry?.servers || 0,
        newWeek: { mcp: data.meta?.totals?.newMcp?.v ?? null, skills: data.meta?.totals?.newSkills?.v ?? null },
        liveTools: items.filter((i) => toolsOf(i)?.ok).length,
        toolChanges: items.filter((i) => toolsOf(i)?.ok && toolsOf(i).changes?.length && ageDays(toolsOf(i).changes[0].at) <= 30).length,
        fakes: luresAll().size,
        fakeCampaigns: new Set([...luresAll().values()].map((l) => l.campaign.id)).size,
        historyDays: data.history?.days?.length || 0,
        firstDay: data.history?.days?.[0] || null,
      };
    },
  };
}
