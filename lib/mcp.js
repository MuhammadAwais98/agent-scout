// The AgentScout MCP server: JSON-RPC 2.0 over Streamable HTTP, stateless (no session, no server-sent stream).
// Every request is answered with one JSON body; notifications get 202 and no body. Written without the SDK because
// it needs only initialize, ping, tools/list, tools/call, prompts/list and prompts/get, and it keeps the deployment free of dependencies.
import { makeCatalog } from './catalog.js';
import { cached } from './rpccache.js';
import { SITE, repoName } from './util.js';
import { CATEGORIES, CATEGORY_IDS, categoryById } from './categories.js';
import { RULES } from './rules.js';
import { changeText } from './toolwatch.js';
import { PROVENANCE_NOTE, installLevel } from './consistency.js';
import { VULN_NOTE } from './vulns.js';
import { getPrompt, listPrompts } from './prompts.js';

export const SERVER_INFO = { name: 'agentscout', title: 'AgentScout', version: '1.0.0', websiteUrl: SITE };
export const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26'];

const INSTRUCTIONS = `AgentScout tracks MCP servers and Agent Skills on GitHub every day: what is new, what gains the most stars, how to install each one, and what an automated check of its code found.
Use it when the user asks which MCP server or skill to use for a task, what is new or trending, how to install one, or whether one is safe to install. Your own knowledge stops at your training cutoff; this data is refreshed daily.
Safety results come from pattern checks (hidden instructions, invisible characters, keys in code, install scripts). A finding means "look at this line", not "malicious"; "no issues found" is not a guarantee. Always show the user the page link.
When a result has "fakeRepo", the repo shows the signs of a fake look-alike repo (a copied name from many new accounts, stars in a batch, a download outside the repo): tell the user plainly, and never suggest downloading or running anything from it. Search results, new and trending never include such repos.`;

const KIND = { type: 'string', enum: ['any', 'mcp-server', 'skill'], default: 'any', description: 'Only MCP servers, only Agent Skills, or both.' };
const LIMIT = { type: 'integer', minimum: 1, maximum: 25, default: 10, description: 'How many results.' };
const REPO = { type: 'string', description: 'A GitHub repo as owner/name, or its github.com link.' };
const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const TOOLS = [
  {
    name: 'search_tools',
    title: 'Search MCP servers and skills',
    description: 'Find MCP servers and Agent Skills for a task, by words in their name, description, GitHub topics or live tool names (for example "postgres", "pdf", "figma", "screenshot"), optionally only those in one category or made for one agent. Each result has stars, stars gained this week, a safety level, the agents it works with (worksWith, only where the repo shows it), its categories and a page link. Big apps and libraries that only support MCP (kind app-with-mcp-support) come only when words are given, after the servers and skills.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to look for. Leave empty to list everything in the chosen order.' },
        kind: KIND,
        sort: { type: 'string', enum: ['rising', 'stars', 'new', 'updated'], description: 'rising: most stars gained per day lately; stars: most stars; new: newest repos; updated: latest commits. Default: stars when there is a query, rising when there is none.' },
        safe_only: { type: 'boolean', default: false, description: 'Only repos whose code check found no issues.' },
        works_with: { type: 'string', enum: ['any', 'claude-code', 'codex', 'cursor', 'gemini-cli', 'mcp'], default: 'any', description: 'Only items the repo shows are made for this agent (a plugin or extension file, a SKILL.md layout, a GitHub topic or a README mention); mcp: MCP servers, for any MCP client.' },
        category: { type: 'string', enum: CATEGORY_IDS, description: `Only one category, from words in the name, description, topics and tool names (not a judgement): ${CATEGORIES.map((x) => `${x.id} (${x.label})`).join(', ')}.` },
        limit: LIMIT,
      },
      additionalProperties: false,
    },
    annotations: { title: 'Search MCP servers and skills', ...READ },
  },
  {
    name: 'whats_new',
    title: 'New MCP servers and skills',
    description: 'Use this for "what came out this week": MCP servers and Agent Skills created on GitHub in the last few days (7 by default), most starred first, each with stars, its code check level and a page link. For what grows fastest at any age, use trending.',
    inputSchema: { type: 'object', properties: { kind: KIND, days: { type: 'integer', minimum: 1, maximum: 60, default: 7, description: 'How many days back to look.' }, limit: LIMIT }, additionalProperties: false },
    annotations: { title: 'New MCP servers and skills', ...READ },
  },
  {
    name: 'trending',
    title: 'Trending MCP servers and skills',
    description: 'Use this for "what is popular right now": the MCP servers and Agent Skills that gained the most stars per day over the last measured week, at any age, from AgentScout\'s own daily star history (not GitHub\'s total stars). For only the newest repos, use whats_new.',
    inputSchema: { type: 'object', properties: { kind: KIND, limit: LIMIT }, additionalProperties: false },
    annotations: { title: 'Trending MCP servers and skills', ...READ },
  },
  {
    name: 'tool_details',
    title: 'Details and install steps',
    description: 'Use this before installing one MCP server or skill from the catalog, to get the exact install command and the facts around it. Returns the install commands for Claude Code and mcp.json (from the official MCP Registry when the owner listed it there, with the version pinned), the install checks (whether the package comes from this repo, npm provenance, known vulnerabilities in that version, the check of the commit the package was built from), stars and weekly gain, licence, last commit, the agents it works with, the live tool list of a hosted server and its recent changes, what the code can do and a summary of the code check. For the code findings line by line, or for a repo that is not in the catalog, use check_safety.',
    inputSchema: { type: 'object', properties: { repo: REPO }, required: ['repo'], additionalProperties: false },
    annotations: { title: 'Details and install steps', ...READ },
  },
  {
    name: 'check_safety',
    title: 'Check a repo before installing',
    description: 'Use this when the user wants to know whether to trust a repo before installing it. Gives the automated code check of any public GitHub repo, line by line (repos not in the catalog are read live): instructions aimed at the AI (tool poisoning), invisible characters, API keys in the code, install scripts, download-and-run commands and the signs of a fake look-alike repo. Also what the code can do (shell, files, network, browser), the Claude Code hooks that run by themselves (runsAutomatically) and the tools a skill asks for (asksForTools); for repos in the catalog also whether it can do more than its job needs, the install checks, known vulnerabilities (OSV.dev) and the check of the commit the npm package was built from. Findings are hints for a person, not a verdict. For install commands, use tool_details.',
    inputSchema: { type: 'object', properties: { repo: REPO, fresh: { type: 'boolean', default: false, description: 'Read the repo again now instead of using the daily result.' } }, required: ['repo'], additionalProperties: false },
    annotations: { title: 'Check a repo before installing', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'compare',
    title: 'Compare MCP servers or skills',
    description: 'Put 2 to 4 MCP servers or skills side by side, as facts from the catalog: kind, description, stars and stars gained, created and last commit, licence, archived or no commit for a year, the agents it works with, categories, the code check result (findings and the top checks that matched), what the code can do, hooks that run by themselves, the tools a skill asks for, hosted live tools and when they last changed, whether it is in the MCP Registry and where the install steps come from, and the signs of a fake look-alike repo. Adds a short list of plain differences. It never picks a winner. Repos not in the catalog are named as such: use check_safety for them.',
    inputSchema: { type: 'object', properties: { repos: { type: 'array', items: REPO, minItems: 2, maxItems: 4, description: '2 to 4 GitHub repos, each as owner/name or its github.com link.' } }, required: ['repos'], additionalProperties: false },
    annotations: { title: 'Compare MCP servers or skills', ...READ },
  },
];

const fakeOut = (l) => (l ? { fakeRepo: { verdict: l.verdict, campaign: l.campaign, signs: l.signs, advice: l.advice, list: `${SITE}/fakes/` } } : {});

const clampInt = (v, lo, hi, d) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : d);
// an app or library that supports MCP is named as such, not as an MCP server (catalog.js appOf)
const kindOut = (v) => (v.app ? 'app-with-mcp-support' : v.kind);
const appOut = (v) => (v.app ? { appNote: 'An app or library that supports MCP, not listed as an MCP server: only its plain "mcp" GitHub topic says MCP, and neither the MCP Registry, a live tool list nor a server.json in the repo shows a server.' } : {});
const pickKind = (k) => (['mcp-server', 'skill'].includes(k) ? k : 'any');

/** The short form of an item in a list. */
function brief(c, it) {
  const v = c.view(it);
  return {
    repo: v.repo, kind: kindOut(v), description: v.desc, stars: v.stars,
    ...(v.gain ? { starsGained: v.gain.v, overDays: v.gain.days } : {}),
    created: v.created?.slice(0, 10), lastCommit: v.pushed?.slice(0, 10),
    safety: v.safety?.label || 'not checked yet', inMcpRegistry: v.inRegistry, page: v.page,
    ...(v.worksWith?.length ? { worksWith: v.worksWith.map((w) => w.label) } : {}),
    ...(v.categories?.length ? { categories: v.categories } : {}),
    ...(v.liveTools?.ok ? { liveTools: v.liveTools.count } : {}),
    ...(v.liveTools?.changes?.length ? { toolsLastChanged: v.liveTools.changes[0].at.slice(0, 10) } : {}),
    ...(() => { const l = installLevel(c.installChecksOf(it)); return l ? { installChecks: l === 'medium' ? 'the package names another source repo' : 'registry, package and repo disagree somewhere' } : {}; })(),
    ...(() => { const n = c.vulnsOf(it).filter((x) => x.severity === 'high' || x.severity === 'medium').length; return n ? { knownVulnerabilities: n } : {}; })(),
    ...(v.stale ? { note: 'no commit for over a year' } : {}),
  };
}

function detail(c, it) {
  const v = c.view(it, { full: true });
  const out = {
    repo: v.repo, ...fakeOut(v.lure), kind: kindOut(v), ...appOut(v), description: v.desc, topics: v.topics, license: v.license || 'none found', language: v.lang,
    stars: v.stars, forks: v.forks, openIssues: v.issues,
    ...(v.gain ? { starsGained: { stars: v.gain.v, days: v.gain.days, since: v.gain.since } } : {}),
    created: v.created?.slice(0, 10), lastCommit: v.pushed?.slice(0, 10),
    ...(v.archived ? { archived: true } : {}), ...(v.stale ? { stale: 'no commit for over a year' } : {}),
    ...(v.worksWith?.length ? { worksWith: v.worksWith.map((w) => ({ agent: w.label, seen: w.seen })) } : {}),
    install: v.lure ? { note: 'No install steps: this repo looks like a fake look-alike. Do not install or download anything from it.' } : { source: v.install.source, note: v.install.note, ...installCheck(v), steps: v.install.blocks.map((b) => ({ label: b.label, code: b.code, ...(b.tpl ? { template: true } : {}) })), ...(v.install.env.length ? { variables: v.install.env.map((e) => `${e.n}${e.req ? ' (required)' : ''}${e.sec ? ' (secret)' : ''}`) } : {}), ...installChecksOut(v.install.checks), ...releaseOut(v.install.release), ...vulnsOut(v.install.vulns), ...(v.install.vulnScope ? { vulnerabilityLookup: v.install.vulnScope } : {}), ...(v.install.provenance ? { npmProvenance: v.install.provenance.map(({ text, ...x }) => ({ ...x, what: text })), npmProvenanceNote: PROVENANCE_NOTE } : {}) },
    safety: v.safety ? safetyOut(v.safety) : 'not checked yet: call check_safety',
    ...(v.liveTools?.ok ? { liveTools: { askedAt: v.liveTools.at, url: v.liveTools.url, count: v.liveTools.count, tools: v.liveTools.tools.map((t) => ({ name: t.name, description: t.desc.slice(0, 300), parameters: t.params.map((p) => `${p.n}${p.req ? '*' : ''}`).join(', '), ...(t.ro ? { readOnly: true } : {}), ...(t.destructive ? { destructive: true } : {}) })), ...toolChangesOut(v.liveTools) } } : {}),
    ...accessOut(v.access),
    links: { page: v.page, github: v.github, ...(v.home ? { home: v.home } : {}) },
  };
  return out;
}

/** The check of the commit an npm package was built from, when it is not the commit the daily check read. */
const releaseOut = (r) => (r ? { releaseCheck: { package: r.package, version: r.version, commit: r.commit, commitUrl: r.commitUrl, result: r.label, findings: r.findings, checkedAt: r.at, canDo: r.canDo, details: r.items.map((f) => ({ check: f.title, severity: f.severity, where: `${f.file}:${f.line}`, link: f.link })), note: 'The commit npm provenance says the package was built from: the code you install. The main result above is for the default branch.' } } : {});

/** What the code can touch, and where that is more than its job needs (access.js). */
const accessOut = (a) => (a ? { access: { canDo: a.canDo.map((c) => (c.where ? `${c.label} (${c.where})` : c.label)), ...(a.checks.length ? { checks: a.checks.map((x) => ({ check: x.title, severity: x.s, what: x.text, ...(x.where ? { where: x.where } : {}), why: x.why })) } : {}), note: 'Can it do more than its job needs? From the code check (what the code can do) set against its categories, the read-only claims of its live tools and the tools a skill asks for. A hint for a person, not a verdict; only your client (permissions, a sandbox) can limit what runs.' } } : {});

/** Known advisories in the package version the install command runs (vulns.js). */
const vulnsOut = (list) => (list?.length ? { knownVulnerabilities: list.slice(0, 20), knownVulnerabilitiesNote: VULN_NOTE } : {});

/** Where the registry entry, the package and the repo disagree (consistency.js). */
function installChecksOut(list) {
  if (!list?.length) return {};
  return {
    installChecks: list.map((x) => ({ check: x.title, severity: x.s, what: x.text, ...(x.where ? { where: x.where } : {}), why: x.why })),
    installChecksNote: 'Does the registry entry, the package and the repo agree? medium: the package names another source repo, so the code you install may not be the code that was checked. note: a fact to know, not a flag.',
  };
}

/** The changes AgentScout saw in a hosted server's tool list (toolwatch.js). */
function toolChangesOut(t) {
  if (!t?.ok || !t.since) return {};
  return {
    watchedSince: String(t.since).slice(0, 10),
    changes: (t.changes || []).map((c) => ({ on: c.at.slice(0, 10), what: changeText(c), ...(c.added ? { added: c.added } : {}), ...(c.removed ? { removed: c.removed } : {}), ...(c.changed ? { changed: c.changed } : {}), ...(c.was ? { descriptionBefore: c.was } : {}), ...(c.flagged ? { nowFlagged: c.flagged } : {}), ...(c.version ? { serverVersion: `${c.version[0]} -> ${c.version[1]}` } : {}) })),
    changesNote: 'A hosted server can change its tools after you install it. A changed description is worth reading again; nowFlagged lists changed tools the checks flag.',
  };
}

/** Next to the install steps: the version pinned and what the code check read, so the two are never confused. */
function installCheck(v) {
  const p = v.install.pin; const ck = v.safety?.checked;
  return {
    ...(p?.type === 'git' ? { pinned: { repo: p.package, type: 'git', commit: p.version, as: p.ref } } : p ? { pinned: p.version ? { package: p.package, type: p.type, version: p.version, as: p.ref } : { package: p.package, type: p.type, version: null, note: 'The registry gives no fixed version. Pin one yourself.' } } : {}),
    codeCheck: ck ? { summary: ck.text, at: ck.date, ...(ck.commit ? { commit: ck.commit, commitUrl: ck.commitUrl } : {}) } : 'not checked yet: call check_safety',
    ...(p?.type === 'git' && ck ? { whatWasChecked: 'The git commands fetch the same commit the code check read.' } : p && ck ? { whatWasChecked: "The code check read the repo's source on GitHub, not the package. The pinned version is the one the MCP Registry lists: it usually matches that source, but this is not guaranteed." } : {}),
  };
}

function safetyOut(s) {
  return {
    result: s.label, findings: s.findings, checkedAt: s.scanned, filesRead: s.filesRead,
    ...(s.checked ? { checked: s.checked.text, checkedSource: s.checked.source, ...(s.checked.commit ? { checkedCommit: s.checked.commit, commitUrl: s.checked.commitUrl } : {}) } : {}),
    canDo: s.caps,
    ...(s.runs ? { runsAutomatically: { note: 'Claude Code hooks: these commands run by themselves on these events, without asking.', total: s.runs.total, hooks: s.runs.hooks.map((h) => ({ on: h.on, ...(h.matcher ? { forTools: h.matcher } : {}), command: h.command, where: `${h.file}:${h.line}`, link: h.link })) } } : {}),
    ...(s.tools ? { asksForTools: s.tools } : {}),
    ...(s.scripts ? { shipsScripts: s.scripts } : {}),
    details: (s.items || []).map((f) => ({ check: f.title, severity: f.severity, where: f.file.startsWith('tool:') ? `live tool ${f.file.slice(5)}` : `${f.file}:${f.line}`, ...(f.match ? { text: f.match } : {}), why: f.why, link: f.link })),
    note: 'Automated pattern checks. A finding means a person should look at that line; no findings is not a guarantee.',
  };
}

const listText = (xs) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const SEV = { high: 3, medium: 2, low: 1, note: 0 };

/** The install checks of a repo (consistency.js), in short: { count, worst }. */
function installChecksBrief(list) {
  if (!Array.isArray(list) || !list.length) return null;
  return { count: list.length, worst: list.map((x) => x.s).filter(Boolean).sort((p, q) => (SEV[q] ?? 0) - (SEV[p] ?? 0))[0] || null };
}

/** One repo of a comparison: facts only, never a verdict. */
function compareOne(c, it) {
  const v = c.view(it, { full: true });
  const s = v.safety;
  const ic = installChecksBrief(v.install?.checks);
  return {
    repo: v.repo, inCatalog: true, ...fakeOut(v.lure), kind: kindOut(v), ...appOut(v), description: v.desc, stars: v.stars,
    ...(v.gain ? { starsGained: v.gain.v, overDays: v.gain.days } : {}),
    created: v.created?.slice(0, 10), lastCommit: v.pushed?.slice(0, 10), license: v.license || 'none found',
    ...(v.archived ? { archived: true } : {}), ...(v.stale ? { stale: 'no commit for over a year' } : {}),
    worksWith: v.worksWith.map((w) => w.label),
    categories: v.categories.map((id) => ({ id, label: categoryById(id).label, page: `${SITE}/c/${id}/` })),
    codeCheck: s ? {
      result: s.label, level: s.level, findings: s.findings, checkedAt: String(s.scanned || '').slice(0, 10),
      topChecks: [...new Set((s.items || []).map((f) => f.title))].slice(0, 3),
      canDo: s.caps || [],
      hooksThatRunByThemselves: s.runs?.total || 0,
      ...(s.tools ? { asksForTools: s.tools } : {}),
    } : 'not checked yet: call check_safety',
    ...(v.liveTools?.ok ? { liveTools: { count: v.liveTools.count, ...(v.liveTools.changes?.length ? { toolsLastChanged: v.liveTools.changes[0].at.slice(0, 10) } : {}) } } : {}),
    inMcpRegistry: v.inRegistry,
    install: v.lure ? 'none: this repo looks like a fake look-alike. Do not install or download anything from it.' : { source: v.install.source, ...(ic ? { checks: ic } : {}) },
    page: v.page,
  };
}

/** Plain facts that differ between the repos compared. Never a ranking. */
function differences(c, rows) {
  const out = [];
  const n = (x) => x.toLocaleString('en-US');
  const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  for (const r of rows) if (!r.inCatalog) out.push(`${r.repo} is not in the AgentScout catalog`);
  for (const r of rows) if (r.fakeRepo) out.push(`${r.repo} looks like a fake look-alike repo: do not install it`);
  const inCat = rows.filter((r) => r.inCatalog && !r.fakeRepo); // a fake's stars and claims are left out of the rest
  if (new Set(inCat.map((r) => r.kind)).size > 1) out.push(inCat.map((r) => `${r.repo} is ${r.kind === 'skill' ? 'an Agent Skill' : r.kind === 'mcp-server' ? 'an MCP server' : r.kind === 'app-with-mcp-support' ? 'an app with MCP support' : 'a repo'}`).join('; '));
  for (const r of inCat) if (r.archived) out.push(`${r.repo} is archived`);
  for (const r of inCat) if (r.stale && !r.archived) out.push(`${r.repo} has no commit for over a year (last ${r.lastCommit})`);
  const most = [...inCat].sort((p, q) => q.stars - p.stars);
  if (most.length > 1 && most[0].stars !== most[1].stars) out.push(`${most[0].repo} has the most stars (${n(most[0].stars)})`);
  const gained = inCat.filter((r) => r.starsGained > 0).sort((p, q) => q.starsGained / q.overDays - p.starsGained / p.overDays);
  if (gained.length && inCat.length > 1) out.push(`${gained[0].repo} gained the most stars per day lately (+${n(gained[0].starsGained)} in ${gained[0].overDays} days)`);
  const reg = inCat.filter((r) => r.inMcpRegistry).map((r) => r.repo);
  if (reg.length && reg.length < inCat.length) out.push(`only ${listText(reg)} ${reg.length === 1 ? 'is' : 'are'} in the MCP Registry`);
  for (const r of inCat) {
    if (typeof r.codeCheck === 'string') out.push(`${r.repo} has no code check yet`);
    else if (r.codeCheck.level === 'attention') out.push(`${r.repo} needs attention in the code check (${plural(r.codeCheck.findings, 'finding')})`);
    else if (r.codeCheck.level === 'review') out.push(`${r.repo} has a review suggested in the code check (${plural(r.codeCheck.findings, 'finding')})`);
  }
  for (const r of inCat) if (typeof r.codeCheck === 'object' && r.codeCheck.hooksThatRunByThemselves) out.push(`${r.repo} has ${plural(r.codeCheck.hooksThatRunByThemselves, 'Claude Code hook')} that run by themselves`);
  for (const r of inCat) if (r.install?.checks) out.push(`${r.repo}: ${plural(r.install.checks.count, 'install check')} matched (the registry entry, the package and the repo do not fully agree; worst: ${r.install.checks.worst})`);
  for (const r of inCat) if (r.license === 'none found') out.push(`${r.repo} has no licence found`);
  const live = inCat.filter((r) => r.liveTools).map((r) => r.repo);
  if (live.length && live.length < inCat.length) out.push(`only ${listText(live)} ${live.length === 1 ? 'has' : 'have'} a hosted server with a live tool list`);
  for (const r of inCat) if (r.liveTools?.toolsLastChanged) out.push(`${r.repo}'s live tool list last changed on ${r.liveTools.toolsLastChanged}`);
  for (const l of [...new Set(inCat.flatMap((r) => r.worksWith))].filter((x) => x !== 'Any MCP client')) { // every MCP server has that one
    const has = inCat.filter((r) => r.worksWith.includes(l)).map((r) => r.repo);
    if (has.length < inCat.length) out.push(`only ${listText(has)} ${has.length === 1 ? 'shows' : 'show'} it works with ${l}`);
  }
  const now = Date.parse(c.now);
  for (const r of inCat) if (r.created && now - Date.parse(r.created) < 30 * 86400000) out.push(`${r.repo} is less than a month old (created ${r.created})`);
  return out;
}

function compareOut(c, names) {
  const rows = names.map((x) => {
    const it = c.get(x);
    return it ? compareOne(c, it) : { repo: x, inCatalog: false, note: 'Not in the AgentScout catalog. Call check_safety to read its code live.', check: `${SITE}/check/?repo=${encodeURIComponent(x)}` };
  });
  return {
    compared: rows.length,
    repos: rows,
    differences: differences(c, rows),
    note: 'Facts side by side, not a ranking: AgentScout does not pick a winner. The code check is automated pattern matching: a finding means a person should look at that line, and "no issues found" is not a guarantee. Categories come from words in the name, description, topics and tool names. Read each README before you install anything.',
    page: `${SITE}/compare/?repos=${names.join(',')}`,
  };
}

/** Run one tool. `ctx` = { data, gh?, liveScan? }. Returns a CallToolResult. */
export async function callTool(name, args, ctx) {
  const c = ctx.catalog || makeCatalog(ctx.data);
  const a = args && typeof args === 'object' ? args : {};
  const ok = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 1) }] });
  const fail = (msg) => ({ content: [{ type: 'text', text: msg }], isError: true });
  const updated = c.meta.updated || null;

  if (name === 'search_tools') {
    const sort = ['rising', 'stars', 'new', 'updated'].includes(a.sort) ? a.sort : String(a.query || '').trim() ? 'stars' : 'rising';
    const list = c.search({ query: String(a.query || '').slice(0, 200), kind: pickKind(a.kind), sort, safeOnly: a.safe_only === true, agent: ['claude-code', 'codex', 'cursor', 'gemini-cli', 'mcp'].includes(a.works_with) ? a.works_with : '', category: categoryById(a.category) ? a.category : '', limit: clampInt(a.limit, 1, 25, 10) });
    return ok({ dataUpdated: updated, count: list.length, results: list.map((it) => brief(c, it)), ...(list.length ? {} : { hint: 'Nothing matched. Try fewer or more general words.' }) });
  }
  if (name === 'whats_new') {
    const days = clampInt(a.days, 1, 60, 7);
    const list = c.newest({ kind: pickKind(a.kind), days, limit: clampInt(a.limit, 1, 25, 10) });
    const t = c.meta.totals || {};
    return ok({ dataUpdated: updated, createdInLastDays: days, ...(days === 7 ? { githubTotalsThisWeek: { mcpServers: t.newMcp?.v ?? null, skills: t.newSkills?.v ?? null } } : {}), results: list.map((it) => brief(c, it)) });
  }
  if (name === 'trending') {
    const list = c.trending({ kind: pickKind(a.kind), limit: clampInt(a.limit, 1, 25, 10) });
    return ok({ dataUpdated: updated, measure: 'stars gained per day, from daily measurements', results: list.map((it) => brief(c, it)) });
  }
  if (name === 'tool_details') {
    const it = c.get(String(a.repo || '').replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\/+$/, ''));
    if (!it) return fail(`${a.repo} is not in the AgentScout catalog. Use search_tools to find it, or check_safety to check any public repo.`);
    return ok({ dataUpdated: updated, ...detail(c, it) });
  }
  if (name === 'check_safety') {
    const key = String(a.repo || '').replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\/+$/, '');
    const it = c.get(key);
    if (it && c.scanOf(it) && a.fresh !== true) { const v = c.view(it, { full: true }); const tc = toolChangesOut(v.liveTools); return ok({ repo: it.repo, page: v.page, ...fakeOut(v.lure), ...safetyOut(v.safety), ...(tc.watchedSince ? { liveToolChanges: tc } : {}), ...(v.lure ? {} : { ...installChecksOut(v.install?.checks), ...vulnsOut(v.install?.vulns), ...releaseOut(v.install?.release), ...accessOut(v.access) }) }); }
    if (!ctx.liveScan) return fail('Live checks are not available here.');
    const out = await ctx.liveScan(a.repo);
    if (out.error) return fail(out.error);
    const one = makeCatalog({ ...ctx.data, items: [out.item], scans: { [out.item.repo.toLowerCase()]: out.scan } });
    const v = one.view(out.item, { full: true });
    return ok({ repo: v.repo, page: `${SITE}/check/?repo=${encodeURIComponent(v.repo)}`, ...fakeOut(c.lureFor(out.item, out.scan)), ...safetyOut(v.safety), ...installChecksOut(v.install?.checks) });
  }
  if (name === 'compare') {
    const asked = Array.isArray(a.repos) ? a.repos : null;
    if (!asked || asked.length < 2 || asked.length > 4) return fail('Give 2 to 4 repos to compare, each as owner/name or a github.com link.');
    const names = [];
    for (const r of asked) {
      const n = typeof r === 'string' ? repoName(r) : '';
      if (!n) return fail(`Not a GitHub repo: ${String(r).slice(0, 100)}. Use owner/name or a github.com link.`);
      if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
    }
    if (names.length < 2) return fail('Give at least 2 different repos to compare.');
    return ok({ dataUpdated: updated, ...compareOut(c, names) });
  }
  return null;
}

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** One JSON-RPC message in, one response out (null for a notification or a response sent to us). Read-only answers
 *  come from the cache in rpccache.js when they can; the id is always the request's own. */
export async function handleMessage(msg, ctx) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || !msg.method || msg.id === undefined) return answer(msg, ctx);
  const out = await cached(msg, ctx, (c) => answer(msg, c));
  return { jsonrpc: '2.0', id: msg.id, ...(out.error ? { error: out.error } : { result: out.result }) };
}

async function answer(msg, ctx) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return rpcError(msg?.id, -32600, 'Invalid Request');
  const { id, method, params } = msg;
  const isNote = id === undefined;
  if (!method) return null; // a response from the client: nothing to answer
  if (isNote) return null; // notifications/initialized, notifications/cancelled, ...
  if (method === 'initialize') {
    const asked = params?.protocolVersion;
    return {
      jsonrpc: '2.0', id,
      result: { protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0], capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'prompts/list') return { jsonrpc: '2.0', id, result: listPrompts() };
  if (method === 'prompts/get') { const p = getPrompt(params); return p.error ? rpcError(id, p.error.code, p.error.message) : { jsonrpc: '2.0', id, result: p.result }; }
  if (method === 'tools/call') {
    const name = params?.name;
    if (!TOOLS.some((t) => t.name === name)) return rpcError(id, -32602, `Unknown tool: ${String(name).slice(0, 60)}`);
    try {
      return { jsonrpc: '2.0', id, result: await callTool(name, params.arguments, ctx) };
    } catch (e) {
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `The tool failed: ${String(e.message || e).slice(0, 200)}` }], isError: true } };
    }
  }
  return rpcError(id, -32601, `Method not found: ${String(method).slice(0, 60)}`);
}

/** A whole POST body (one message or a batch). { status, body } with body null for 202. */
export async function handleBody(body, ctx) {
  if (Array.isArray(body)) {
    if (!body.length) return { status: 400, body: rpcError(null, -32600, 'Invalid Request') };
    const out = (await Promise.all(body.map((m) => handleMessage(m, ctx)))).filter(Boolean);
    return out.length ? { status: 200, body: out } : { status: 202, body: null };
  }
  const out = await handleMessage(body, ctx);
  return out ? { status: 200, body: out } : { status: 202, body: null };
}
