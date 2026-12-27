// Finds MCP servers and Agent Skills on GitHub with the search API, and turns each repo into one item.
// Search qualifiers cannot be joined with OR, so OR runs over words inside the topics (in:topics).
import { DAY, clean, sleep, webUrl, ymd } from './util.js';
import { KNOWN } from './known.js';

const MCP_WORDS = 'mcp-server OR model-context-protocol OR mcp-servers';
const SKILL_WORDS = 'agent-skills OR claude-skills OR claude-code-skills OR skill-md';
const PLUGIN_WORDS = 'claude-code-plugin OR claude-code-plugins OR agent-skill';

/** The searches of one run. `total` marks searches whose total_count is shown ("new this week"). */
export function searches(now) {
  const t = Date.parse(now);
  const d7 = ymd(t - 7 * DAY); const d60 = ymd(t - 60 * DAY); const d2 = ymd(t - 2 * DAY);
  return [
    { id: 'mcp', q: `${MCP_WORDS} in:topics`, pages: 4 },
    { id: 'skills', q: `${SKILL_WORDS} in:topics`, pages: 3 },
    { id: 'plugins', q: `${PLUGIN_WORDS} in:topics`, pages: 1 },
    { id: 'newMcp', q: `${MCP_WORDS} in:topics created:>${d7}`, pages: 2, total: true },
    { id: 'newSkills', q: `${SKILL_WORDS} in:topics created:>${d7}`, pages: 2, total: true },
    { id: 'risingMcp', q: `${MCP_WORDS} in:topics created:>${d60}`, pages: 2 },
    { id: 'risingSkills', q: `${SKILL_WORDS} in:topics created:>${d60}`, pages: 2 },
    { id: 'active', q: `${MCP_WORDS} OR agent-skills in:topics stars:>200 pushed:>${d2}`, pages: 1, sort: 'updated' },
    // popular repos with only the plain "mcp" topic (playwright-mcp, mcp-redis, kubernetes-mcp-server …)
    { id: 'popularMcp', q: 'mcp in:topics stars:>1000', pages: 2 },
    // popular servers with no MCP topic at all, only the name (mcp-chrome, GhidraMCP, git-mcp, mcp-go …)
    { id: 'namedMcp', q: 'mcp in:name stars:>500', pages: 5 },
  ];
}

const SKILL_TOPICS = ['agent-skills', 'agent-skill', 'claude-skills', 'claude-skill', 'claude-code-skills', 'claude-code-skill', 'skill-md', 'skills'];
const PLUGIN_TOPICS = ['claude-code-plugin', 'claude-code-plugins'];
const MCP_TOPICS = ['mcp-server', 'mcp-servers', 'model-context-protocol', 'mcp'];

/** 'skill', 'mcp-server' or null (not one of ours). Skills and plugins come first: a skill pack that also ships an
 *  MCP server is installed like a skill. */
export function kindOf({ name = '', desc = '', topics = [] }) {
  const n = name.toLowerCase().split('/').pop(); const d = desc.toLowerCase();
  const has = (list) => topics.some((t) => list.includes(t));
  if (has(SKILL_TOPICS) || has(PLUGIN_TOPICS) || /(^|[-_.])skills?([-_.]|$)/.test(n) || /skill\.md|agent skills?\b|claude (code )?skills?\b/.test(d)) return 'skill';
  if (has(MCP_TOPICS) || /(^|[-_.])mcp([-_.]|$)|fastmcp/.test(n) || /\bmcp server|model context protocol/.test(d)) return 'mcp-server';
  return null;
}

/** True when nothing but the plain "mcp" GitHub topic says a repo is an MCP server: no MCP word in its name, no "MCP"
 *  or "Model Context Protocol" in its description, no MCP-server topic. Big apps and libraries carry that topic because
 *  they support MCP (n8n, open-webui, netdata), so the catalog shows them as "App with MCP support", not as MCP
 *  servers, unless the MCP Registry, a live tool list or a server.json in the repo shows a server (catalog.js). */
export function onlyMcpTopic({ kind = '', repo = '', desc = '', topics = [] }) {
  if (kind !== 'mcp-server') return false;
  const n = repo.toLowerCase().split('/').pop();
  if (/mcp/.test(n)) return false;
  if (/\bmcp\b|model context protocol|modelcontextprotocol/i.test(desc || '')) return false;
  return !topics.some((t) => ['mcp-server', 'mcp-servers', 'model-context-protocol', 'mcp-tools', 'mcp-tool'].includes(t));
}

// adult and jailbreak repos never make it into the catalog
export const blocked = (...texts) => /uncensored|abliterat|nsfw|jailbreak|porn|hentai|lewd|erotic|nude|undress/i.test(texts.join(' '));

const licenseOf = (l) => (!l ? '' : l.spdx_id && l.spdx_id !== 'NOASSERTION' ? l.spdx_id : 'Other');

/** One GitHub repo (search item or /repos answer) as a catalog item, or null if it is not an MCP server or skill. */
export function fromRepo(r, { force = false } = {}) {
  if (!r || !r.full_name || r.private) return null;
  const topics = (r.topics || []).slice(0, 12);
  const desc = clean(r.description, 300);
  const kind = kindOf({ name: r.full_name, desc, topics }) || (force ? 'other' : null);
  if (!kind || blocked(r.full_name, desc, topics.join(' '))) return null;
  const item = {
    repo: r.full_name,
    kind,
    desc,
    topics: topics.slice(0, 8),
    stars: r.stargazers_count ?? 0,
    forks: r.forks_count ?? 0,
    issues: r.open_issues_count ?? 0,
    license: licenseOf(r.license),
    lang: r.language || '',
    created: r.created_at || '',
    pushed: r.pushed_at || '',
    branch: r.default_branch || 'main',
  };
  const home = webUrl(r.homepage);
  if (home && !home.startsWith('https://github.com/')) item.home = home;
  if (r.archived) item.archived = true;
  if (r.fork) item.fork = true;
  if (/(^|\/)awesome[-_]/i.test(r.full_name) || topics.includes('awesome-list') || topics.includes('awesome')) item.list = true;
  return item;
}

/** Run every search. Returns the items found, the "new this week" totals and how many searches answered.
 *  `gap` keeps under GitHub's search limit (30 a minute with a token, 10 without). */
export async function discover(gh, now, { gap = gh.hasToken ? 2200 : 6500, log = () => {} } = {}) {
  const items = new Map();
  const totals = {};
  let asked = 0; let answered = 0;
  for (const s of searches(now)) {
    for (let page = 1; page <= s.pages; page++) {
      if (asked) await sleep(gap);
      asked += 1;
      const res = await gh.search(s.q, { sort: s.sort || 'stars', page });
      if (!res) break;
      answered += 1;
      if (page === 1 && s.total) totals[s.id] = { v: res.total_count, at: new Date().toISOString(), q: s.q };
      for (const r of res.items || []) {
        if (r.fork) continue;
        const it = fromRepo(r);
        if (it && !items.has(it.repo.toLowerCase())) items.set(it.repo.toLowerCase(), it);
      }
      log(`search ${s.id} p${page}: ${(res.items || []).length} (catalog ${items.size})`);
      if ((res.items || []).length < 100) break;
    }
  }
  const known = await addKnown(gh, items, { log });
  return { items, totals, asked, answered, known };
}

/** The well-known repos (known.js) the searches did not bring back, asked one by one (core API, not search).
 *  Returns how many were added. A repo that is gone, private, archived or a fork is left out. */
export async function addKnown(gh, items, { list = KNOWN, log = () => {} } = {}) {
  let added = 0;
  for (const k of list) {
    if (items.has(k.repo.toLowerCase())) continue;
    const r = await gh.repo(k.repo);
    if (!r || r.fork || r.archived) continue;
    const it = fromRepo(r, { force: true });
    if (!it) continue;
    if (it.kind === 'other') it.kind = k.kind;
    if (items.has(it.repo.toLowerCase())) continue; // renamed to one the searches found
    items.set(it.repo.toLowerCase(), it);
    added += 1;
  }
  log(`known repos: ${added} added that the searches did not bring back`);
  return added;
}
