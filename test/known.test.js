import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addKnown, discover, searches } from '../lib/discover.js';
import { KNOWN } from '../lib/known.js';

const repo = (full, extra = {}) => ({ full_name: full, description: '', topics: [], stargazers_count: 1000, created_at: '2025-01-01T00:00:00Z', pushed_at: '2026-12-20T00:00:00Z', default_branch: 'main', ...extra });

test('the known list: owner/name, a kind each, no repeats', () => {
  const seen = new Set();
  for (const k of KNOWN) {
    assert.match(k.repo, /^[\w.-]+\/[\w.-]+$/, k.repo);
    assert.ok(['mcp-server', 'skill'].includes(k.kind), k.repo);
    assert.ok(!seen.has(k.repo.toLowerCase()), `twice: ${k.repo}`);
    seen.add(k.repo.toLowerCase());
  }
  for (const r of ['microsoft/playwright-mcp', 'modelcontextprotocol/servers']) assert.ok(seen.has(r), r);
});

test('addKnown brings in the repos the searches missed, under their current name, and skips forks and archived repos', async () => {
  const asked = [];
  const answers = {
    'microsoft/playwright-mcp': repo('microsoft/playwright-mcp', { topics: ['mcp', 'playwright'], stargazers_count: 41509 }),
    'modelcontextprotocol/servers': repo('modelcontextprotocol/servers', { description: 'Model Context Protocol Servers' }),
    'old/name': repo('new-owner/new-name'),
    'acme/archived': repo('acme/archived', { archived: true }),
    'acme/forked': repo('acme/forked', { fork: true }),
    'acme/plain': repo('acme/plain'),
  };
  const gh = { repo: async (r) => { asked.push(r); return answers[r] || null; } };
  const items = new Map([['github/github-mcp-server', { repo: 'github/github-mcp-server', kind: 'mcp-server' }]]);
  const list = [
    { repo: 'github/github-mcp-server', kind: 'mcp-server' },
    { repo: 'microsoft/playwright-mcp', kind: 'mcp-server' },
    { repo: 'modelcontextprotocol/servers', kind: 'mcp-server' },
    { repo: 'old/name', kind: 'skill' },
    { repo: 'acme/archived', kind: 'mcp-server' },
    { repo: 'acme/forked', kind: 'mcp-server' },
    { repo: 'acme/plain', kind: 'skill' },
    { repo: 'acme/gone', kind: 'mcp-server' },
  ];
  const added = await addKnown(gh, items, { list });
  assert.ok(!asked.includes('github/github-mcp-server'), 'already found: not asked again');
  assert.equal(added, 4);
  assert.equal(items.get('microsoft/playwright-mcp').kind, 'mcp-server');
  assert.equal(items.get('microsoft/playwright-mcp').stars, 41509);
  assert.equal(items.get('modelcontextprotocol/servers').kind, 'mcp-server');
  assert.equal(items.get('new-owner/new-name').kind, 'skill', 'a moved repo comes in under its new name, with the kind from the list');
  assert.equal(items.get('acme/plain').kind, 'skill', 'no topic or name hint: the list says what it is');
  for (const k of ['acme/archived', 'acme/forked', 'acme/gone', 'old/name']) assert.ok(!items.has(k), k);
});

test('a run asks the known repos after the searches, and the popular "mcp" search is in it', async () => {
  const ss = searches('2026-12-27T00:00:00Z');
  assert.ok(ss.some((s) => s.id === 'popularMcp' && /stars:>1000/.test(s.q)));
  assert.ok(ss.some((s) => s.id === 'namedMcp' && /in:name/.test(s.q)));
  const gh = {
    hasToken: true,
    search: async () => ({ total_count: 1, items: [repo('microsoft/playwright-mcp', { topics: ['mcp'] })] }),
    repo: async (r) => repo(r, { description: 'an MCP server' }),
  };
  const r = await discover(gh, '2026-12-27T00:00:00Z', { gap: 0 });
  assert.equal(r.known, KNOWN.length - 1, 'playwright-mcp came from a search');
  for (const k of KNOWN) assert.ok(r.items.has(k.repo.toLowerCase()), k.repo);
});

test('apps that only carry the plain "mcp" topic are labelled, left out of MCP server lists, and still found by search', async () => {
  const { onlyMcpTopic } = await import('../lib/discover.js');
  const { makeCatalog } = await import('../lib/catalog.js');
  const { callTool } = await import('../lib/mcp.js');
  const base = { stars: 100, created: '2025-01-01T00:00:00Z', pushed: '2026-12-20T00:00:00Z' };
  const n8n = { ...base, repo: 'n8n-io/n8n', kind: 'mcp-server', desc: 'Workflow automation platform', topics: ['mcp', 'workflow'], stars: 200000 };
  const server = { ...base, repo: 'acme/workflow-mcp', kind: 'mcp-server', desc: 'Workflow tools', topics: ['mcp'] };
  const byDesc = { ...base, repo: 'acme/flows', kind: 'mcp-server', desc: 'An MCP server for workflow runs', topics: ['mcp'] };
  const inReg = { ...base, repo: 'acme/flowkit', kind: 'mcp-server', desc: 'Workflow kit', topics: ['mcp'] };
  const known = { ...base, repo: 'stripe/ai', kind: 'mcp-server', desc: 'Workflow and payments for agents', topics: ['mcp'] };
  assert.equal(onlyMcpTopic(n8n), true);
  for (const x of [server, byDesc, inReg, known]) assert.equal(onlyMcpTopic(x), x === inReg || x === known, x.repo);
  assert.equal(onlyMcpTopic({ ...n8n, topics: ['mcp-server'] }), false);
  assert.equal(onlyMcpTopic({ ...n8n, kind: 'skill' }), false);
  const data = { meta: {}, items: [n8n, server, byDesc, inReg, known], scans: {}, registry: { 'acme/flowkit': { repo: 'acme/flowkit', name: 'io.github.acme/flowkit', packages: [], remotes: [] } }, history: { days: [], stars: {} }, tools: {} };
  const c = makeCatalog(data);
  assert.deepEqual(c.items.filter(c.appOf).map((x) => x.repo), ['n8n-io/n8n'], 'the registry and the known list show a server');
  assert.equal(c.view(n8n).app, true);
  assert.equal(c.stats().apps, 1);
  assert.equal(c.stats().mcp, 4);
  assert.ok(!c.search({ sort: 'stars', limit: 10 }).includes(n8n), 'no words: not listed');
  const hits = c.search({ query: 'workflow', sort: 'stars', limit: 10 });
  assert.equal(hits.at(-1), n8n, 'found by words, after the servers, even with the most stars');
  assert.ok(!c.search({ query: 'workflow', kind: 'mcp-server', limit: 10 }).includes(n8n), 'not an MCP server');
  const r = JSON.parse((await callTool('search_tools', { query: 'n8n' }, { data })).content[0].text);
  assert.equal(r.results[0].kind, 'app-with-mcp-support');
  const d = JSON.parse((await callTool('tool_details', { repo: 'n8n-io/n8n' }, { data })).content[0].text);
  assert.match(d.appNote, /not listed as an MCP server/);
});
