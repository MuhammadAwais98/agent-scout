// The AgentScout MCP server: JSON-RPC 2.0 over Streamable HTTP, stateless (no session, no server-sent stream).
// Every request is answered with one JSON body; notifications get 202 and no body. Written without the SDK because
// it needs only initialize, ping, tools/list, tools/call, prompts/list and prompts/get, and it keeps the deployment free of dependencies.
import { makeCatalog } from './catalog.js';
import { cached } from './rpccache.js';
import { SITE } from './util.js';
import { changeText } from './toolwatch.js';
import { installLevel } from './consistency.js';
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
    description: 'Find MCP servers and Agent Skills for a task, by words in their name, description, GitHub topics or live tool names (for example "postgres", "pdf", "figma", "screenshot"), optionally only those made for one agent. Each result has stars, stars gained this week, a safety level, the agents it works with (worksWith, only where the repo shows it) and a page link.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to look for. Leave empty to list everything in the chosen order.' },
        kind: KIND,
        sort: { type: 'string', enum: ['rising', 'stars', 'new', 'updated'], description: 'rising: most stars gained per day lately; stars: most stars; new: newest repos; updated: latest commits. Default: stars when there is a query, rising when there is none.' },
        safe_only: { type: 'boolean', default: false, description: 'Only repos whose code check found no issues.' },
        works_with: { type: 'string', enum: ['any', 'claude-code', 'codex', 'cursor', 'gemini-cli', 'mcp'], default: 'any', description: 'Only items the repo shows are made for this agent (a plugin or extension file, a SKILL.md layout, a GitHub topic or a README mention); mcp: MCP servers, for any MCP client.' },
        limit: LIMIT,
      },
      additionalProperties: false,
    },
    annotations: { title: 'Search MCP servers and skills', ...READ },
  },
  {
    name: 'whats_new',
    title: 'New MCP servers and skills',
    description: 'MCP servers and Agent Skills created on GitHub in the last few days, most starred first. Use this for "what came out this week".',
    inputSchema: { type: 'object', properties: { kind: KIND, days: { type: 'integer', minimum: 1, maximum: 60, default: 7 }, limit: LIMIT }, additionalProperties: false },
    annotations: { title: 'New MCP servers and skills', ...READ },
  },
  {
    name: 'trending',
    title: 'Trending MCP servers and skills',
    description: 'The MCP servers and Agent Skills that gained the most stars per day over the last measured week (from AgentScout\'s daily star history, not GitHub\'s total).',
    inputSchema: { type: 'object', properties: { kind: KIND, limit: LIMIT }, additionalProperties: false },
    annotations: { title: 'Trending MCP servers and skills', ...READ },
  },
  {
    name: 'tool_details',
    title: 'Details and install steps',
    description: 'Everything about one MCP server or skill: description, stars and weekly gain, licence, last commit, the agents it works with and what showed it (worksWith), exact install commands for Claude Code and mcp.json (from the official MCP Registry when the owner listed it there, with the package version the registry lists pinned), the live list of tools of hosted servers, and the code check result with the date and the GitHub commit it read, the Claude Code hooks that run by themselves and the tools a skill asks for, install checks (whether the registry entry, the npm or PyPI package and the repo agree: the package naming another source repo, the README running another package, another name or version in the repo, a skill named unlike its folder), and for hosted servers the changes seen in their tool list (the last 10, with what a changed description said before).',
    inputSchema: { type: 'object', properties: { repo: REPO }, required: ['repo'], additionalProperties: false },
    annotations: { title: 'Details and install steps', ...READ },
  },
  {
    name: 'check_safety',
    title: 'Check a repo before installing',
    description: 'Check the code of an MCP server or skill before installing it: instructions aimed at the AI (tool poisoning), invisible characters, API keys in the code, install scripts, download-and-run commands, what the code can do (shell, files, network), the Claude Code hooks that run by themselves (runsAutomatically), the tools a skill asks for (asksForTools) and how many scripts it ships, install checks (whether the registry entry, the package and the repo agree), and the signs of a fake look-alike repo (the same name from many new accounts, stars in a batch, a download outside the repo). Works for any public GitHub repo; repos not in the catalog are read live.',
    inputSchema: { type: 'object', properties: { repo: REPO, fresh: { type: 'boolean', default: false, description: 'Read the repo again now instead of using the daily result.' } }, required: ['repo'], additionalProperties: false },
    annotations: { title: 'Check a repo before installing', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
];

const fakeOut = (l) => (l ? { fakeRepo: { verdict: l.verdict, campaign: l.campaign, signs: l.signs, advice: l.advice, list: `${SITE}/fakes/` } } : {});

const clampInt = (v, lo, hi, d) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : d);
const pickKind = (k) => (['mcp-server', 'skill'].includes(k) ? k : 'any');

/** The short form of an item in a list. */
function brief(c, it) {
  const v = c.view(it);
  return {
    repo: v.repo, kind: v.kind, description: v.desc, stars: v.stars,
    ...(v.gain ? { starsGained: v.gain.v, overDays: v.gain.days } : {}),
    created: v.created?.slice(0, 10), lastCommit: v.pushed?.slice(0, 10),
    safety: v.safety?.label || 'not checked yet', inMcpRegistry: v.inRegistry, page: v.page,
    ...(v.worksWith?.length ? { worksWith: v.worksWith.map((w) => w.label) } : {}),
    ...(v.liveTools?.ok ? { liveTools: v.liveTools.count } : {}),
    ...(v.liveTools?.changes?.length ? { toolsLastChanged: v.liveTools.changes[0].at.slice(0, 10) } : {}),
    ...(() => { const l = installLevel(c.installChecksOf(it)); return l ? { installChecks: l === 'medium' ? 'the package names another source repo' : 'registry, package and repo disagree somewhere' } : {}; })(),
    ...(v.stale ? { note: 'no commit for over a year' } : {}),
  };
}

function detail(c, it) {
  const v = c.view(it, { full: true });
  const out = {
    repo: v.repo, ...fakeOut(v.lure), kind: v.kind, description: v.desc, topics: v.topics, license: v.license || 'none found', language: v.lang,
    stars: v.stars, forks: v.forks, openIssues: v.issues,
    ...(v.gain ? { starsGained: { stars: v.gain.v, days: v.gain.days, since: v.gain.since } } : {}),
    created: v.created?.slice(0, 10), lastCommit: v.pushed?.slice(0, 10),
    ...(v.archived ? { archived: true } : {}), ...(v.stale ? { stale: 'no commit for over a year' } : {}),
    ...(v.worksWith?.length ? { worksWith: v.worksWith.map((w) => ({ agent: w.label, seen: w.seen })) } : {}),
    install: v.lure ? { note: 'No install steps: this repo looks like a fake look-alike. Do not install or download anything from it.' } : { source: v.install.source, note: v.install.note, ...installCheck(v), steps: v.install.blocks.map((b) => ({ label: b.label, code: b.code, ...(b.tpl ? { template: true } : {}) })), ...(v.install.env.length ? { variables: v.install.env.map((e) => `${e.n}${e.req ? ' (required)' : ''}${e.sec ? ' (secret)' : ''}`) } : {}), ...installChecksOut(v.install.checks) },
    safety: v.safety ? safetyOut(v.safety) : 'not checked yet: call check_safety',
    ...(v.liveTools?.ok ? { liveTools: { askedAt: v.liveTools.at, url: v.liveTools.url, count: v.liveTools.count, tools: v.liveTools.tools.map((t) => ({ name: t.name, description: t.desc.slice(0, 300), parameters: t.params.map((p) => `${p.n}${p.req ? '*' : ''}`).join(', '), ...(t.ro ? { readOnly: true } : {}), ...(t.destructive ? { destructive: true } : {}) })), ...toolChangesOut(v.liveTools) } } : {}),
    links: { page: v.page, github: v.github, ...(v.home ? { home: v.home } : {}) },
  };
  return out;
}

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

/** Run one tool. `ctx` = { data, gh?, liveScan? }. Returns a CallToolResult. */
export async function callTool(name, args, ctx) {
  const c = ctx.catalog || makeCatalog(ctx.data);
  const a = args && typeof args === 'object' ? args : {};
  const ok = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 1) }] });
  const fail = (msg) => ({ content: [{ type: 'text', text: msg }], isError: true });
  const updated = c.meta.updated || null;

  if (name === 'search_tools') {
    const sort = ['rising', 'stars', 'new', 'updated'].includes(a.sort) ? a.sort : String(a.query || '').trim() ? 'stars' : 'rising';
    const list = c.search({ query: String(a.query || '').slice(0, 200), kind: pickKind(a.kind), sort, safeOnly: a.safe_only === true, agent: ['claude-code', 'codex', 'cursor', 'gemini-cli', 'mcp'].includes(a.works_with) ? a.works_with : '', limit: clampInt(a.limit, 1, 25, 10) });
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
    if (it && c.scanOf(it) && a.fresh !== true) { const v = c.view(it, { full: true }); const tc = toolChangesOut(v.liveTools); return ok({ repo: it.repo, page: v.page, ...fakeOut(v.lure), ...safetyOut(v.safety), ...(tc.watchedSince ? { liveToolChanges: tc } : {}), ...(v.lure ? {} : installChecksOut(v.install?.checks)) }); }
    if (!ctx.liveScan) return fail('Live checks are not available here.');
    const out = await ctx.liveScan(a.repo);
    if (out.error) return fail(out.error);
    const one = makeCatalog({ ...ctx.data, items: [out.item], scans: { [out.item.repo.toLowerCase()]: out.scan } });
    const v = one.view(out.item, { full: true });
    return ok({ repo: v.repo, page: `${SITE}/check/?repo=${encodeURIComponent(v.repo)}`, ...fakeOut(c.lureFor(out.item, out.scan)), ...safetyOut(v.safety), ...installChecksOut(v.install?.checks) });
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
