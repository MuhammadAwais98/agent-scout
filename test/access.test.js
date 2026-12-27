import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accessChecks, accessLevel } from '../lib/access.js';
import { provenanceFacts, provenanceOf } from '../lib/consistency.js';
import { scanFile } from '../lib/rules.js';

const design = [{ id: 'design', label: 'Design and frontend' }];

test('the code check keeps the first line of each capability', () => {
  const r = scanFile('src/run.js', 'const a = 1;\nconst { execSync } = require("child_process");\nawait fetch(url);\n');
  assert.deepEqual(r.capAt, { shell: 2, network: 3 });
});

test('access: shell outside the job is low, other capabilities are notes; no category, no comparison', () => {
  const scan = { caps: ['browser', 'network', 'shell'], capAt: { shell: { f: 'src/x.ts', l: 9 } } };
  const c = accessChecks({ repo: 'a/figma', kind: 'mcp-server' }, scan, { categories: design });
  assert.deepEqual(c.map((x) => [x.r, x.s]), [['more-than-job', 'low']]);
  assert.match(c[0].text, /It is in Design and frontend, and its code also runs shell commands \(first seen at src\/x\.ts:9\)\./);
  assert.equal(c[0].where, 'src/x.ts:9');
  assert.equal(accessLevel(c), 'low');
  assert.deepEqual(accessChecks({ repo: 'a/b', kind: 'mcp-server' }, scan, { categories: [] }), []);
  assert.deepEqual(accessChecks({ repo: 'a/b', kind: 'mcp-server' }, scan, { categories: [{ id: 'git', label: 'GitHub and Git' }, { id: 'browser', label: 'Browser automation' }] }), [], 'git needs the shell, browser the browser');
  const notes = accessChecks({ repo: 'a/b', kind: 'mcp-server' }, { caps: ['files'] }, { categories: [{ id: 'business', label: 'Payments' }, { id: 'search', label: 'Web search' }] });
  assert.deepEqual(notes, []);
  assert.equal(accessLevel(accessChecks({ repo: 'a/b' }, { caps: ['browser'] }, { categories: [{ id: 'messaging', label: 'Messaging' }] })), 'note');
});

test('access: read-only tools while the code writes; a reviewing skill that asks for Write or Bash', () => {
  const live = { ok: true, count: 2, tools: [{ name: 'get', ro: 1 }, { name: 'list', ro: 1 }] };
  const c = accessChecks({ repo: 'a/b', kind: 'mcp-server' }, { caps: ['files', 'network'], capAt: { files: { f: 'server.py', l: 40 } } }, { categories: [], live });
  assert.deepEqual(c.map((x) => x.r), ['readonly-tools-write']);
  assert.match(c[0].text, /All 2 live tools say they are read-only; the code writes or deletes files \(server\.py:40\)\./);
  assert.deepEqual(accessChecks({ repo: 'a/b', kind: 'mcp-server' }, { caps: ['files'] }, { live: { ...live, tools: [{ name: 'get', ro: 1 }, { name: 'set' }] } }), [], 'not every tool says read-only');
  const skill = (desc, tools) => accessChecks({ repo: 'a/s', kind: 'skill', desc }, { caps: [], tools });
  assert.equal(skill('Reviews pull requests and reports problems', ['Read', 'Grep', 'Write'])[0].r, 'skill-tools-broad');
  assert.deepEqual(skill('Reviews pull requests', ['Read', 'Grep', 'Bash(git diff:*)']), [], 'a limited Bash is not broad');
  assert.deepEqual(skill('Generates and fixes tests', ['Write', 'Bash']), [], 'its job changes files');
  assert.deepEqual(accessChecks({ repo: 'a/b' }, { toolsOnly: true, caps: ['shell'] }, { categories: design }), [], 'no code read: nothing to compare');
});

test('"we installed what we reviewed": the commit npm provenance names against the commit the code check read', () => {
  const sha = (c) => c.repeat(40);
  const statement = { attestations: [{ predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify({ subject: [{ name: 'pkg:npm/%40acme/w@1.0.0' }], predicate: { buildDefinition: { externalParameters: { workflow: { repository: 'https://github.com/acme/w', path: '.github/workflows/p.yml', ref: 'refs/tags/v1.0.0' } }, resolvedDependencies: [{ uri: 'git+https://github.com/acme/w@refs/tags/v1.0.0', digest: { gitCommit: sha('a') } }] } } })).toString('base64') } } }] };
  assert.equal(provenanceOf(statement, '@acme/w', '1.0.0').commit, sha('a'));
  const reg = { packages: [{ t: 'npm', id: '@acme/w' }], src: { 'npm:@acme/w': { pv: '1.0.0', prov: provenanceOf(statement, '@acme/w', '1.0.0') } } };
  const same = provenanceFacts({ repo: 'acme/w' }, reg, { sha: sha('a') })[0];
  assert.equal(same.checkedCommit, 'same');
  assert.match(same.text, /That is the commit AgentScout's code check read \(aaaaaaa\)\./);
  const other = provenanceFacts({ repo: 'acme/w' }, reg, { sha: sha('b') })[0];
  assert.equal(other.checkedCommit, 'other');
  assert.match(other.text, /built from commit aaaaaaa; AgentScout's code check read bbbbbbb, a different commit: compare them at github\.com\/acme\/w\/compare\/bbbbbbb\.\.\.aaaaaaa\./);
  assert.equal(provenanceFacts({ repo: 'acme/w' }, reg, null)[0].checkedCommit, 'unknown');
});

test('the release commit, checked too, closes the gap: the page says what it found', async () => {
  const { makeCatalog } = await import('../lib/catalog.js');
  const { callTool } = await import('../lib/mcp.js');
  const built = 'a'.repeat(40); const branch = 'b'.repeat(40);
  const it = { repo: 'acme/w', kind: 'mcp-server', stars: 5, desc: 'Weather MCP server', created: '2026-01-01T00:00:00Z', pushed: '2026-12-20T00:00:00Z' };
  const release = { sha: built, pkg: '@acme/w', version: '1.0.0', at: '2026-12-27T00:00:00Z', v: 7, level: 'review', total: 1, findings: [{ r: 'install-script', s: 'medium', f: 'package.json', l: 7 }], caps: ['network'], files: 9 };
  const reg = { repo: 'acme/w', name: 'io.github.acme/w', version: '1.0.0', packages: [{ t: 'npm', id: '@acme/w', v: '1.0.0', env: [], args: [] }], remotes: [], src: { 'npm:@acme/w': { pv: '1.0.0', repos: ['acme/w'], prov: { repo: 'acme/w', commit: built } } }, release };
  const data = { meta: {}, items: [it], scans: { 'acme/w': { v: 7, at: '2026-12-27T00:00:00Z', sha: branch, level: 'clean', total: 0, findings: [], caps: [], skillPaths: [], files: 3 } }, registry: { 'acme/w': reg }, history: { days: [], stars: {} }, tools: {} };
  const v = makeCatalog(data).view(it, { full: true });
  assert.equal(v.install.provenance[0].checkedCommit, 'release');
  assert.match(v.install.provenance[0].text, /AgentScout checked that commit \(aaaaaaa\) too: Review suggested, 1 finding, on 2026-12-27\./);
  assert.equal(v.install.release.items[0].link, `https://github.com/acme/w/blob/${built}/package.json#L7`);
  const s = JSON.parse((await callTool('check_safety', { repo: 'acme/w' }, { data })).content[0].text);
  assert.equal(s.releaseCheck.commit, built);
  assert.equal(s.releaseCheck.result, 'Review suggested');
  assert.equal(s.result, 'No issues found', 'the main result stays the default branch');
});
