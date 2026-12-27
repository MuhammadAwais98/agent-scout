// The Claude Code plugin (plugins/agentscout, listed in .claude-plugin/marketplace.json) and the MCP prompts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeCatalog } from '../lib/catalog.js';
import { handleMessage } from '../lib/mcp.js';
import { PROMPTS, sharedSteps } from '../lib/prompts.js';
import { clear } from '../lib/rpccache.js';
import { allowedTools, levelOf, scanFile } from '../lib/rules.js';
import { pickFiles } from '../lib/scan.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN = join(ROOT, 'plugins', 'agentscout');
const NAMES = ['check-before-install', 'find-mcp-server', 'audit-my-setup', 'review-plugin-hooks', 'whats-new-for-my-stack'];
const data = { meta: { updated: '2026-12-27T01:00:00.000Z' }, items: [], scans: {}, registry: {}, history: { days: [], stars: {} } };
const ctx = { data, catalog: makeCatalog(data) };
const rpc = (method, params) => handleMessage({ jsonrpc: '2.0', id: 9, method, ...(params ? { params } : {}) }, ctx);
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const rel = (p) => relative(ROOT, p).split('\\').join('/');

test('initialize advertises prompts next to tools', async () => {
  clear();
  const r = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.deepEqual(r.result.capabilities, { tools: { listChanged: false }, prompts: { listChanged: false } });
});

test('prompts/list: the five workflows with titles, descriptions and arguments', async () => {
  const r = await rpc('prompts/list');
  assert.equal(r.id, 9);
  assert.deepEqual(r.result.prompts.map((p) => p.name), NAMES);
  for (const p of r.result.prompts) {
    assert.ok(p.title && p.description.length > 40, p.name);
    assert.ok(Array.isArray(p.arguments));
    for (const a of p.arguments) assert.equal(typeof a.required, 'boolean');
  }
  const args = Object.fromEntries(r.result.prompts.map((p) => [p.name, p.arguments.map((a) => `${a.name}${a.required ? '*' : ''}`)]));
  assert.deepEqual(args, { 'check-before-install': ['repo*'], 'find-mcp-server': ['task*', 'agent'], 'audit-my-setup': [], 'review-plugin-hooks': [], 'whats-new-for-my-stack': ['stack'] });
});

test('prompts/get fills the arguments into one user message', async () => {
  const r = await rpc('prompts/get', { name: 'check-before-install', arguments: { repo: 'acme/postgres-mcp' } });
  assert.equal(r.result.messages.length, 1);
  const m = r.result.messages[0];
  assert.equal(m.role, 'user');
  assert.equal(m.content.type, 'text');
  assert.match(m.content.text, /^Check the GitHub repo acme\/postgres-mcp with AgentScout/);
  assert.match(m.content.text, /check_safety/);
  assert.match(m.content.text, /not a guarantee/);
  const f = await rpc('prompts/get', { name: 'find-mcp-server', arguments: { task: 'query Postgres', agent: 'cursor' } });
  assert.match(f.result.messages[0].content.text, /this task: query Postgres\. It is for cursor\./);
  const s = await rpc('prompts/get', { name: 'whats-new-for-my-stack' });
  assert.match(s.result.messages[0].content.text, /the stack of this project/);
  const a = await rpc('prompts/get', { name: 'audit-my-setup', arguments: {} });
  assert.match(a.result.messages[0].content.text, /~\/\.claude\.json/);
});

test('prompts/get: a missing required argument or an unknown prompt is -32602, never cached', async () => {
  for (let i = 0; i < 2; i++) {
    const miss = await rpc('prompts/get', { name: 'check-before-install', arguments: { repo: '  ' } });
    assert.equal(miss.error.code, -32602);
    assert.match(miss.error.message, /repo/);
    const none = await rpc('prompts/get', { name: 'find-mcp-server' });
    assert.equal(none.error.code, -32602);
    const unknown = await rpc('prompts/get', { name: 'no-such-prompt', arguments: {} });
    assert.equal(unknown.error.code, -32602);
    assert.match(unknown.error.message, /Unknown prompt/);
  }
});

test('marketplace.json lists the plugin, and its paths exist', () => {
  const m = json(join(ROOT, '.claude-plugin', 'marketplace.json'));
  assert.match(m.name, /^[a-z0-9][a-z0-9._-]*$/);
  assert.ok(m.owner?.name);
  assert.equal(m.plugins.length, 1);
  const e = m.plugins[0];
  assert.equal(e.source, './plugins/agentscout');
  assert.ok(e.description);
  assert.ok(existsSync(join(ROOT, e.source, '.claude-plugin', 'plugin.json')));
  const p = json(join(ROOT, e.source, '.claude-plugin', 'plugin.json'));
  assert.equal(p.name, e.name);
  assert.equal(p.version, '1.0.0');
  assert.deepEqual(p.author, { name: 'SolutionWing', url: 'https://www.solutionwing.pk' });
  assert.equal(p.homepage, 'https://scout.solutionwing.pk');
  assert.equal(p.license, 'MIT');
  assert.ok(p.repository && p.description);
  const mcp = json(join(PLUGIN, '.mcp.json'));
  assert.deepEqual(mcp, { mcpServers: { agentscout: { type: 'http', url: 'https://scout.solutionwing.pk/mcp' } } });
});

test('every skill: name equals its folder, has a description, no allowed-tools, and the steps of its MCP prompt', () => {
  const folders = readdirSync(join(PLUGIN, 'skills')).sort();
  assert.deepEqual(folders, [...NAMES].sort());
  for (const name of folders) {
    const text = readFileSync(join(PLUGIN, 'skills', name, 'SKILL.md'), 'utf8');
    const front = text.match(/^---\n([\s\S]*?)\n---\n/);
    assert.ok(front, name);
    assert.equal(front[1].match(/^name: (.+)$/m)?.[1], name);
    const desc = front[1].match(/^description: (.+)$/m)?.[1];
    assert.ok(desc && JSON.parse(desc).length > 60 && JSON.parse(desc).length <= 1024, name);
    assert.equal(allowedTools(text), null, `${name} must not ask for tools`);
    const prompt = PROMPTS.find((p) => p.name === name);
    for (const step of sharedSteps(prompt)) assert.ok(text.includes(step), `${name} lacks the step: ${step.slice(0, 60)}`);
  }
});

test("AgentScout's own checks find nothing in the plugin, the marketplace or the prompts", () => {
  const files = [...walk(PLUGIN), join(ROOT, '.claude-plugin', 'marketplace.json'), join(ROOT, 'lib', 'prompts.js')];
  const tree = files.map((p) => ({ path: rel(p), type: 'blob', size: statSync(p).size }));
  for (const kind of ['skill', 'mcp-server']) {
    const pick = pickFiles(tree, kind);
    // AgentScout reads every file of the plugin except .mcp.json (a config file); it is scanned below all the same
    assert.deepEqual(tree.map((e) => e.path).filter((p) => !pick.files.some((x) => x.path === p)), ['plugins/agentscout/.mcp.json']);
    assert.equal(pick.marketplace, true);
    assert.equal(pick.skillPaths.length, 5);
    const all = [];
    for (const e of tree) {
      const r = scanFile(e.path, readFileSync(join(ROOT, e.path), 'utf8'), { kind, repo: 'MuhammadAwais98/agent-scout' });
      all.push(...r.findings);
      assert.equal(r.tools, undefined, `${e.path} asks for tools`);
      assert.equal(r.hooks?.length || 0, 0, `${e.path} has hooks`);
      assert.deepEqual(r.caps, [], `${e.path} can do ${r.caps}`);
    }
    assert.deepEqual(all, []);
    assert.equal(levelOf(all), 'clean');
  }
});

test('setup.mjs prints names, repos and packages, never env values, headers or tokens', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'scout-setup-'));
  try {
    const home = join(tmp, 'home'); const proj = join(tmp, 'proj');
    const put = (p, v) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v)); };
    const SECRET = `tok${'Zq9'.repeat(10)}`; // built at run time: the repo holds nothing that looks like a key
    put(join(proj, '.mcp.json'), { mcpServers: { pg: { command: 'npx', args: ['-y', '@acme/postgres-mcp@1.2.0', `postgres://u:${SECRET}@db/x`], env: { DATABASE_URL: SECRET } } } });
    put(join(home, '.claude.json'), {
      mcpServers: {
        remote: { type: 'http', url: `https://mcp.example.com/mcp?key=${SECRET}`, headers: { Authorization: `Bearer ${SECRET}` } },
        gitty: { command: 'uvx', args: ['--from', 'git+https://github.com/acme/fetch-mcp', 'fetch-mcp', '--api-key', SECRET] },
        local: { command: 'node', args: ['/opt/server/index.js'] },
      },
      oauthAccount: { emailAddress: 'someone@example.com' },
      projects: { [proj]: { mcpServers: { dock: { command: 'docker', args: ['run', '-i', '--rm', 'ghcr.io/acme/tool:1.0', SECRET] } } } },
    });
    put(join(home, '.claude', 'settings.json'), { env: { API_TOKEN: SECRET }, enabledPlugins: { 'helper@acme-tools': true }, hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: `notify --token ${SECRET}` }] }] } });
    put(join(proj, '.claude', 'settings.json'), { extraKnownMarketplaces: { 'acme-tools': { source: { source: 'github', repo: 'acme/tools' } } } });
    const plugins = join(home, '.claude', 'plugins');
    put(join(plugins, 'known_marketplaces.json'), { 'acme-tools': { source: { source: 'github', repo: 'acme/tools' }, installLocation: join(plugins, 'marketplaces', 'acme-tools') } });
    put(join(plugins, 'marketplaces', 'acme-tools', '.claude-plugin', 'marketplace.json'), { name: 'acme-tools', owner: { name: 'a' }, plugins: [{ name: 'helper', source: { source: 'github', repo: 'acme/helper' } }] });
    const cache = join(plugins, 'cache', 'acme-tools', 'helper', '1.0.0');
    put(join(plugins, 'installed_plugins.json'), { version: 2, plugins: { 'helper@acme-tools': [{ scope: 'user', installPath: cache, version: '1.0.0' }] } });
    put(join(cache, 'hooks', 'hooks.json'), { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '"${CLAUDE_PLUGIN_ROOT}"/scripts/check.sh' }] }] } });
    put(join(home, '.claude', 'skills', 'pdf', 'SKILL.md'), '---\nname: pdf\n---\n');
    put(join(home, '.claude', 'skills', 'pdf', '.git', 'config'), `[remote "origin"]\n\turl = https://${SECRET}@github.com/acme/pdf-skill.git\n`);

    const env = { ...process.env, HOME: home, USERPROFILE: home };
    delete env.CLAUDE_CODE_PLUGIN_CACHE_DIR;
    const run = (mode) => execFileSync(process.execPath, [join(PLUGIN, 'scripts', 'setup.mjs'), mode], { cwd: proj, env, encoding: 'utf8' });
    const inst = run('installed');
    const hooks = run('hooks');
    for (const out of [inst, hooks]) {
      assert.ok(!out.includes(SECRET), 'a value leaked');
      assert.ok(!out.includes('someone@example.com'));
    }
    const j = JSON.parse(inst);
    const by = Object.fromEntries(j.servers.map((s) => [s.name, s]));
    assert.deepEqual(by.pg.packages, ['@acme/postgres-mcp@1.2.0']);
    assert.equal(by.remote.host, 'mcp.example.com');
    assert.equal(by.gitty.repo, 'acme/fetch-mcp');
    assert.deepEqual(by.dock.packages, ['ghcr.io/acme/tool:1.0']);
    assert.match(by.dock.scope, /^local/);
    assert.match(by.local.note, /cannot|no repo/);
    assert.deepEqual(j.plugins.map((p) => [p.id, p.repo]), [['helper@acme-tools', 'acme/helper']]);
    assert.deepEqual(j.marketplaces.map((m) => [m.name, m.repo]), [['acme-tools', 'acme/tools']]);
    assert.deepEqual(j.skills.map((s) => [s.name, s.repo]), [['pdf', 'acme/pdf-skill']]);
    const h = JSON.parse(hooks);
    assert.equal(h.total, 2);
    assert.deepEqual(h.hooks.map((x) => [x.event, x.matcher || '', x.plugin || '', x.repo || '']), [['UserPromptSubmit', '', '', ''], ['PreToolUse', 'Bash', 'helper@acme-tools', 'acme/helper']]);
    assert.match(h.hooks[0].command, /^notify --token \[hidden\]$/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
