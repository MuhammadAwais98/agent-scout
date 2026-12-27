import assert from 'node:assert/strict';
import { test } from 'node:test';
import { worksWith } from '../lib/agents.js';
import { makeCatalog } from '../lib/catalog.js';
import { callTool } from '../lib/mcp.js';
import { agentFiles, pickFiles } from '../lib/scan.js';

const blob = (path, size = 100) => ({ type: 'blob', path, size });
const ids = (list) => list.map((w) => w.id);
const item = (repo, kind, topics = [], extra = {}) => ({ repo, kind, desc: '', topics, stars: 10, forks: 0, issues: 0, created: '2026-12-01T00:00:00Z', pushed: '2026-12-20T00:00:00Z', branch: 'main', ...extra });

test('the file list shows which agents a repo is made for, at no extra cost', () => {
  const tree = [blob('.claude-plugin/plugin.json'), blob('AGENTS.md'), blob('.cursor/rules/a.mdc'), blob('ext/gemini-extension.json'), blob('node_modules/x/.claude-plugin/plugin.json'), blob('src/index.ts')];
  assert.deepEqual(agentFiles(tree), { 'claude-code': '.claude-plugin/plugin.json', codex: 'AGENTS.md', cursor: '.cursor/rules/a.mdc', 'gemini-cli': 'ext/gemini-extension.json' });
  assert.deepEqual(pickFiles(tree, 'skill').agents, agentFiles(tree));
  assert.deepEqual(agentFiles([blob('docs/AGENTS.md'), blob('src/cursor.ts'), blob('.cursorrules.bak')]), {}, 'only the real places count');
});

test('skills: plugin files, SKILL.md layout, topics and a README mention, each with what was seen', () => {
  const scan = { skillPaths: ['.claude/skills/pdf'], agents: { codex: 'README.md', cursor: '.cursorrules' } };
  const w = worksWith(item('a/pdf-skill', 'skill', ['gemini-cli']), scan);
  assert.deepEqual(ids(w), ['claude-code', 'codex', 'cursor', 'gemini-cli']);
  assert.equal(w[0].seen, '.claude/skills/pdf/SKILL.md');
  assert.equal(w[1].seen, 'README mentions Codex');
  assert.equal(w[3].seen, 'topic gemini-cli');
  assert.deepEqual(ids(worksWith(item('a/b', 'skill', ['codex-skills']), null)), ['codex']);
  assert.deepEqual(worksWith(item('a/b', 'skill'), { plugin: true })[0], { id: 'claude-code', label: 'Claude Code', seen: '.claude-plugin/plugin.json' });
});

test('no label without evidence; contributor files do not label an MCP server', () => {
  assert.deepEqual(worksWith(item('a/notes', 'skill'), null), []);
  assert.deepEqual(worksWith(item('a/notes', 'skill', ['claude', 'ai-agents', 'cursorless']), { skillPaths: [] }), [], 'claude, ai-agents and cursorless are not agent topics');
  const mcp = worksWith(item('a/db-mcp', 'mcp-server'), { agents: { codex: 'AGENTS.md', cursor: '.cursor/rules/dev.mdc' } });
  assert.deepEqual(ids(mcp), ['mcp'], 'AGENTS.md and .cursor/ say how to work on the repo');
  assert.equal(mcp[0].label, 'Any MCP client');
  assert.deepEqual(ids(worksWith(item('a/db-mcp', 'mcp-server'), { agents: { 'gemini-cli': 'gemini-extension.json' } })), ['gemini-cli', 'mcp']);
  assert.deepEqual(ids(worksWith(item('a/pack', 'skill'), { skillPaths: ['x'] }, { registry: { name: 'io.github.a/pack' } })), ['claude-code', 'mcp']);
});

test('worksWith is in the views, the MCP answers and the search filter', async () => {
  const data = {
    meta: { updated: '2026-12-24T00:00:00Z' },
    items: [item('a/claude-skill', 'skill', ['claude-code']), item('b/cursor-skill', 'skill', ['cursor-rules']), item('c/pg-mcp', 'mcp-server', ['postgres'])],
    scans: {}, registry: {}, history: { days: [], stars: {} }, tools: {},
  };
  const c = makeCatalog(data);
  assert.deepEqual(c.search({ agent: 'cursor' }).map((x) => x.repo), ['b/cursor-skill']);
  assert.deepEqual(c.search({ agent: 'mcp' }).map((x) => x.repo), ['c/pg-mcp']);
  const ctx = { data, catalog: c };
  const s = JSON.parse((await callTool('search_tools', { works_with: 'claude-code' }, ctx)).content[0].text);
  assert.deepEqual(s.results.map((r) => [r.repo, r.worksWith]), [['a/claude-skill', ['Claude Code']]]);
  const all = JSON.parse((await callTool('search_tools', { works_with: 'nonsense' }, ctx)).content[0].text);
  assert.equal(all.count, 3, 'an unknown value filters nothing');
  const d = JSON.parse((await callTool('tool_details', { repo: 'c/pg-mcp' }, ctx)).content[0].text);
  assert.deepEqual(d.worksWith, [{ agent: 'Any MCP client', seen: 'an MCP server' }]);
});
