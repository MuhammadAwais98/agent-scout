import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeCatalog } from '../lib/catalog.js';
import { PROTOCOLS, TOOLS, handleBody, handleMessage } from '../lib/mcp.js';

const data = {
  meta: { updated: '2026-12-24T01:00:00.000Z', totals: { newMcp: { v: 1200 }, newSkills: { v: 900 } } },
  items: [
    { repo: 'acme/postgres-mcp', kind: 'mcp-server', desc: 'Postgres MCP server', topics: ['postgres', 'mcp-server'], stars: 500, forks: 20, issues: 3, license: 'MIT', lang: 'TypeScript', created: '2026-12-20T00:00:00Z', pushed: '2026-12-23T00:00:00Z', branch: 'main' },
    { repo: 'acme/pdf-skills', kind: 'skill', desc: 'PDF skills for agents', topics: ['agent-skills'], stars: 80, forks: 2, issues: 0, license: '', lang: 'Python', created: '2025-01-01T00:00:00Z', pushed: '2026-12-01T00:00:00Z', branch: 'main' },
  ],
  scans: {
    'acme/postgres-mcp': { v: 1, at: '2026-12-24T01:00:00Z', sha: '27190e142ff46b7795382ebdb54bff916d751726', level: 'clean', total: 0, findings: [], caps: ['network'], files: 12, skillPaths: [] },
    'acme/pdf-skills': { v: 1, at: '2026-12-24T01:00:00Z', level: 'review', total: 1, findings: [{ r: 'install-script', s: 'medium', f: 'package.json', l: 4, m: 'postinstall: node x.js' }], caps: [], files: 5, skillPaths: ['skills/pdf'] },
  },
  registry: { 'acme/postgres-mcp': { repo: 'acme/postgres-mcp', name: 'io.github.acme/postgres', version: '1.2.0', packages: [{ t: 'npm', id: '@acme/postgres-mcp', v: '1.2.0', tr: 'stdio', env: [{ n: 'DATABASE_URL', req: 1, sec: 1 }], args: [] }], remotes: [] } },
  history: { days: ['2026-12-17', '2026-12-24'], stars: { 'acme/postgres-mcp': [null, 500], 'acme/pdf-skills': [60, 80] } },
};
const ctx = { data, catalog: makeCatalog(data) };
const call = async (name, args) => {
  const r = await handleMessage({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } }, ctx);
  assert.equal(r.id, 7);
  return { ...r.result, json: r.result.isError ? null : JSON.parse(r.result.content[0].text) };
};

test('initialize echoes a known protocol version, falls back to the newest', async () => {
  const a = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }, ctx);
  assert.equal(a.result.protocolVersion, '2025-06-18');
  assert.equal(a.result.serverInfo.name, 'agentscout');
  assert.ok(a.result.capabilities.tools);
  const b = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, ctx);
  assert.equal(b.result.protocolVersion, PROTOCOLS[0]);
});

test('notifications get 202 and no body; unknown methods -32601', async () => {
  assert.deepEqual(await handleBody({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), { status: 202, body: null });
  const r = await handleMessage({ jsonrpc: '2.0', id: 3, method: 'resources/list' }, ctx);
  assert.equal(r.error.code, -32601);
  const bad = await handleMessage({ id: 4, method: 'ping' }, ctx);
  assert.equal(bad.error.code, -32600);
});

test('tools/list: every tool has a schema that closes its properties', async () => {
  const r = await handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/list' }, ctx);
  assert.equal(r.result.tools.length, TOOLS.length);
  for (const t of r.result.tools) { assert.equal(t.inputSchema.type, 'object'); assert.equal(t.inputSchema.additionalProperties, false); assert.ok(t.description.length > 40); }
});

test('search_tools finds by topic word and filters by kind and safety', async () => {
  const r = await call('search_tools', { query: 'postgres' });
  assert.equal(r.json.results[0].repo, 'acme/postgres-mcp');
  assert.equal(r.json.results[0].safety, 'No issues found');
  const skills = await call('search_tools', { kind: 'skill' });
  assert.deepEqual(skills.json.results.map((x) => x.repo), ['acme/pdf-skills']);
  const safe = await call('search_tools', { safe_only: true });
  assert.deepEqual(safe.json.results.map((x) => x.repo), ['acme/postgres-mcp']);
});

test('trending uses measured gains; a new repo counts from zero', async () => {
  const r = await call('trending', {});
  assert.equal(r.json.results[0].repo, 'acme/postgres-mcp');
  assert.equal(r.json.results[0].starsGained, 500);
  assert.equal(r.json.results[1].starsGained, 20);
});

test('tool_details gives the registry install command with its variables', async () => {
  const r = await call('tool_details', { repo: 'https://github.com/acme/postgres-mcp' });
  assert.equal(r.json.install.source, 'registry');
  assert.match(r.json.install.steps[0].code, /^claude mcp add --transport stdio --env DATABASE_URL=<secret> postgres -- npx -y @acme\/postgres-mcp@1\.2\.0$/);
  assert.deepEqual(r.json.install.variables, ['DATABASE_URL (required) (secret)']);
});

test('tool_details puts the pinned version and the checked commit next to the install steps', async () => {
  const r = await call('tool_details', { repo: 'acme/postgres-mcp' });
  assert.deepEqual(r.json.install.pinned, { package: '@acme/postgres-mcp', type: 'npm', version: '1.2.0', as: '@acme/postgres-mcp@1.2.0' });
  assert.equal(r.json.install.codeCheck.summary, 'Code check: No issues found on 2026-12-24, GitHub source at commit 27190e1.');
  assert.equal(r.json.install.codeCheck.commitUrl, 'https://github.com/acme/postgres-mcp/commit/27190e142ff46b7795382ebdb54bff916d751726');
  assert.match(r.json.install.whatWasChecked, /source on GitHub, not the package/);
  assert.equal(r.json.safety.checkedCommit, '27190e142ff46b7795382ebdb54bff916d751726');
  // a scan with no commit on file: the date and the default branch, no link
  const s = await call('check_safety', { repo: 'acme/pdf-skills' });
  assert.equal(s.json.checkedCommit, undefined);
  assert.equal(s.json.checked, 'Code check: Review suggested on 2026-12-24, GitHub source of the default branch (main), commit not recorded.');
});

test('check_safety answers from the daily check; unknown repos need the live checker', async () => {
  const r = await call('check_safety', { repo: 'acme/pdf-skills' });
  assert.equal(r.json.result, 'Review suggested');
  assert.equal(r.json.details[0].where, 'package.json:4');
  const miss = await call('check_safety', { repo: 'someone/else' });
  assert.equal(miss.isError, true);
});

test('a batch answers every request and skips notifications', async () => {
  const out = await handleBody([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }], ctx);
  assert.equal(out.status, 200);
  assert.equal(out.body.length, 1);
});
