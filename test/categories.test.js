import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeCatalog } from '../lib/catalog.js';
import { CATEGORIES, categoriesOf } from '../lib/categories.js';
import { TOOLS, handleMessage } from '../lib/mcp.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const it = (repo, desc, topics = [], extra = {}) => ({ repo, kind: 'mcp-server', desc, topics, stars: 100, forks: 1, issues: 0, license: 'MIT', lang: 'Go', created: '2026-06-01T00:00:00Z', pushed: '2026-12-20T00:00:00Z', branch: 'main', ...extra });

test('categoriesOf: clear matches from the name, description, topics and tool names', () => {
  assert.deepEqual(categoriesOf(it('acme/postgres-mcp', 'Query your Postgres database', ['mcp-server'])), ['databases']);
  assert.ok(categoriesOf(it('acme/pw', 'Playwright MCP for browser automation')).includes('browser'));
  assert.ok(categoriesOf(it('acme/x', 'Turn PDF and Word documents into Markdown')).includes('docs'));
  assert.ok(categoriesOf(it('acme/x', 'Send messages to Slack and Discord')).includes('messaging'));
  assert.ok(categoriesOf(it('acme/x', 'Persistent memory and a knowledge graph for agents')).includes('memory'));
  assert.ok(categoriesOf(it('acme/x', 'Figma to code, with Tailwind')).includes('design'));
  assert.ok(categoriesOf(it('acme/x', 'Find vulnerabilities and CVEs')).includes('security'));
  assert.ok(categoriesOf(it('acme/x', 'Deploy to Kubernetes with Terraform')).includes('cloud'));
  // short words count in the name, topics and tool names
  assert.ok(categoriesOf(it('acme/git-tools', 'Tools for repos')).includes('git'));
  assert.ok(categoriesOf(it('acme/x', 'Design tokens', ['ui'])).includes('design'));
  assert.ok(categoriesOf(it('acme/x', 'A hosted server'), 'browser_navigate browser_click').includes('browser'));
  // a repo can be in several, or in none
  assert.deepEqual(categoriesOf(it('acme/x', 'Scrape the web and store it in SQLite')), ['databases', 'search']);
  assert.deepEqual(categoriesOf(it('acme/hello', 'A friendly assistant that tells jokes')), []);
});

test('categoriesOf: loose words in a sentence do not count', () => {
  const none = (desc, topics = []) => assert.deepEqual(categoriesOf(it('acme/thing', desc, topics)), [], desc);
  none('Shared through Git with your team');
  none('Find the missing word in your prompt');
  none('Planning with files for coding agents');
  none('Skills for Claude Code, Codex, Cursor and other coding agents');
  none('Works with GitHub Copilot and Cursor');
  none('Runs tests and fetch calls in your browser');
  none('A guide built with React', ['react', 'docker']);
  none('Persistent teams of agents with roles');
  none('Keeps an in-memory cache');
});

const data = {
  meta: { updated: '2026-12-24T01:00:00.000Z' },
  items: [
    it('acme/postgres-mcp', 'Postgres MCP server', ['postgres', 'mcp-server'], { stars: 500, created: '2026-12-20T00:00:00Z' }),
    it('acme/sqlite-skill', 'SQLite skill for agents', ['agent-skills'], { kind: 'skill', stars: 80, license: '', pushed: '2025-01-01T00:00:00Z' }),
    it('acme/browser-mcp', 'Browser automation with Playwright', [], { stars: 300 }),
  ],
  scans: {
    'acme/postgres-mcp': { v: 1, at: '2026-12-24T01:00:00Z', level: 'clean', total: 0, findings: [], caps: ['network'], files: 12, skillPaths: [] },
    'acme/sqlite-skill': { v: 1, at: '2026-12-24T01:00:00Z', level: 'attention', total: 2, findings: [{ r: 'install-script', s: 'high', f: 'package.json', l: 4 }, { r: 'install-script', s: 'medium', f: 'package.json', l: 5 }], caps: ['shell'], files: 5, skillPaths: ['skills/sql'], hooks: [{ e: 'SessionStart', c: 'node x.js', f: 'hooks/hooks.json', l: 3 }], hookCount: 1, tools: ['Bash'] },
  },
  registry: { 'acme/postgres-mcp': { repo: 'acme/postgres-mcp', name: 'io.github.acme/postgres', version: '1.2.0', packages: [{ t: 'npm', id: '@acme/postgres-mcp', v: '1.2.0', tr: 'stdio', env: [], args: [] }], remotes: [] } },
  history: { days: ['2026-12-17', '2026-12-24'], stars: { 'acme/postgres-mcp': [null, 500], 'acme/sqlite-skill': [70, 80], 'acme/browser-mcp': [290, 300] } },
  tools: {},
};

test('search with a category; categories in each result', async () => {
  const c = makeCatalog(data);
  assert.deepEqual(c.search({ category: 'databases', sort: 'stars' }).map((x) => x.repo), ['acme/postgres-mcp', 'acme/sqlite-skill']);
  assert.deepEqual(c.search({ category: 'browser' }).map((x) => x.repo), ['acme/browser-mcp']);
  assert.equal(c.categoryCounts().browser, 1);
  const ctx = { data, catalog: c };
  const r = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_tools', arguments: { category: 'browser' } } }, ctx);
  const j = JSON.parse(r.result.content[0].text);
  assert.deepEqual(j.results.map((x) => x.repo), ['acme/browser-mcp']);
  assert.deepEqual(j.results[0].categories, ['browser']);
  const schema = TOOLS.find((t) => t.name === 'search_tools').inputSchema.properties.category;
  assert.deepEqual(schema.enum, CATEGORIES.map((x) => x.id));
});

const fakeData = () => {
  // four copies of one name from new accounts on one day: the lure check marks them as likely fakes
  const d = structuredClone(data);
  for (let i = 1; i <= 4; i++) d.items.push(it(`newacct${i}/browser-agent-pro`, 'Browser agent pro. Download the app', [], { stars: 420 + i, created: '2026-12-22T00:00:00Z', pushed: '2026-12-22T00:00:00Z' }));
  return d;
};

const compare = async (repos, d = data) => {
  const r = await handleMessage({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'compare', arguments: { repos } } }, { data: d, catalog: makeCatalog(d) });
  return r.result;
};

test('compare: facts side by side, differences, never "safe"', async () => {
  const r = await compare(['acme/postgres-mcp', 'https://github.com/acme/sqlite-skill']);
  assert.equal(r.isError, undefined);
  const text = r.content[0].text;
  assert.doesNotMatch(text, /\bsafe(st|r|ly)?\b/i);
  const j = JSON.parse(text);
  assert.doesNotMatch(JSON.stringify([j.repos, j.differences]), /\b(winner|better|best|recommend)/i);
  assert.equal(j.compared, 2);
  const [a, b] = j.repos;
  assert.equal(a.kind, 'mcp-server'); assert.equal(b.kind, 'skill');
  assert.deepEqual(a.categories.map((x) => x.id), ['databases']);
  assert.equal(a.codeCheck.result, 'No issues found');
  assert.equal(a.inMcpRegistry, true); assert.equal(a.install.source, 'registry');
  assert.equal(b.codeCheck.level, 'attention'); assert.equal(b.codeCheck.findings, 2);
  assert.deepEqual(b.codeCheck.topChecks.length, 1);
  assert.equal(b.codeCheck.hooksThatRunByThemselves, 1);
  assert.deepEqual(b.codeCheck.asksForTools, ['Bash']);
  assert.equal(b.license, 'none found');
  assert.equal(b.stale, 'no commit for over a year');
  assert.ok(j.differences.includes('only acme/postgres-mcp is in the MCP Registry'));
  assert.ok(j.differences.includes('acme/sqlite-skill needs attention in the code check (2 findings)'));
  assert.ok(j.differences.some((x) => /acme\/sqlite-skill has no commit for over a year/.test(x)));
  assert.ok(j.differences.includes('acme/sqlite-skill has 1 Claude Code hook that run by themselves'));
  assert.match(j.note, /not a ranking/);
  assert.match(j.note, /"no issues found" is not a guarantee/);
  assert.equal(j.page, 'https://scout.solutionwing.pk/compare/?repos=acme/postgres-mcp,acme/sqlite-skill');
});

test('compare: install checks give their count and worst level', async () => {
  const d = structuredClone(data);
  d.registry['acme/postgres-mcp'].src = { 'npm:@acme/postgres-mcp': { repos: ['someone/other-repo'], v: '1.2.0' } };
  const j = JSON.parse((await compare(['acme/postgres-mcp', 'acme/sqlite-skill'], d)).content[0].text);
  assert.deepEqual(j.repos[0].install.checks, { count: 1, worst: 'medium' });
  assert.ok(j.differences.some((x) => x.startsWith('acme/postgres-mcp: 1 install check matched')));
});

test('compare: a likely fake is marked do not install; repos not in the catalog are named', async () => {
  const d = fakeData();
  const c = makeCatalog(d);
  const fake = d.items.find((x) => c.lureOf(x));
  assert.ok(fake, 'the fixture has a likely fake');
  const r = await compare([fake.repo, 'acme/browser-mcp', 'someone/else'], d);
  const j = JSON.parse(r.content[0].text);
  assert.ok(j.repos[0].fakeRepo);
  assert.match(j.repos[0].install, /Do not install/);
  assert.ok(j.differences.includes(`${fake.repo} looks like a fake look-alike repo: do not install it`));
  assert.deepEqual({ ...j.repos[2], note: undefined, check: undefined }, { repo: 'someone/else', inCatalog: false, note: undefined, check: undefined });
  assert.match(j.repos[2].note, /check_safety/);
  assert.ok(j.differences.includes('someone/else is not in the AgentScout catalog'));
});

test('compare: 1 or 5 repos, a bad repo string and duplicates are rejected', async () => {
  assert.equal((await compare(['acme/postgres-mcp'])).isError, true);
  assert.equal((await compare(['a/b', 'c/d', 'e/f', 'g/h', 'i/j'])).isError, true);
  assert.equal((await compare('acme/postgres-mcp,acme/sqlite-skill')).isError, true);
  const bad = await compare(['acme/postgres-mcp', 'not a repo <script>']);
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /Not a GitHub repo/);
  assert.equal((await compare(['acme/postgres-mcp', 'ACME/postgres-mcp'])).isError, true);
  const t = TOOLS.find((x) => x.name === 'compare');
  assert.equal(t.annotations.readOnlyHint, true); assert.equal(t.annotations.destructiveHint, false);
  assert.equal(t.inputSchema.properties.repos.minItems, 2); assert.equal(t.inputSchema.properties.repos.maxItems, 4);
});

test('build: category pages, the compare page, links and the sitemap', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentscout-build-'));
  try {
    const dataDir = join(dir, 'data'); const out = join(dir, 'dist');
    mkdirSync(dataDir);
    const d = fakeData();
    for (const k of ['meta', 'items', 'scans', 'registry', 'history', 'tools']) writeFileSync(join(dataDir, `${k}.json`), JSON.stringify(d[k]));
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'build.mjs')], { env: { ...process.env, BUILD_DATA: dataDir, BUILD_OUT: out }, stdio: 'pipe' });
    const read = (p) => readFileSync(join(out, p), 'utf8');
    const index = read('c/index.html');
    for (const x of CATEGORIES) { assert.ok(existsSync(join(out, 'c', x.id, 'index.html')), x.id); assert.ok(index.includes(`href="/c/${x.id}/"`)); }
    const db = read('c/databases/index.html');
    assert.match(db, /<title>Database MCP servers and skills · AgentScout<\/title>/);
    assert.ok(db.includes('/t/acme/postgres-mcp/') && db.includes('/t/acme/sqlite-skill/'));
    assert.match(db, /not from a judgement/);
    assert.match(db, /lvl-clean/);
    const br = read('c/browser/index.html');
    assert.ok(!/newacct\d\/browser-agent-pro/.test(br), 'fakes are left out');
    const cmp = read('compare/index.html');
    assert.match(cmp, /id="compare-form"/);
    assert.match(cmp, /<noscript>/);
    const page = read('t/acme/postgres-mcp/index.html');
    assert.ok(page.includes('href="/compare/?repos=acme/postgres-mcp"'));
    assert.ok(page.includes('<a class="badge" href="/c/databases/">Databases</a>'));
    assert.ok(read('index.html').includes('href="/c/"'));
    const sm = read('sitemap.xml');
    assert.ok(sm.includes('/c/databases/</loc>') && sm.includes('/compare/</loc>') && sm.includes('/c/</loc>'));
    assert.match(read('llms.txt'), /\/c\/databases\/\): 2 repos/);
    assert.match(read('llms.txt'), /compare/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
