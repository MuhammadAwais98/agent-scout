import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkInfo, makeCatalog } from '../lib/catalog.js';
import { installFor, pinned } from '../lib/install.js';
import { scanRepo } from '../lib/scan.js';

const item = { repo: 'acme/weather-mcp', kind: 'mcp-server' };
const reg = (pkg, remotes = []) => ({ name: 'io.github.acme/weather', version: '1.2.3', remotes, packages: [{ tr: 'stdio', env: [], args: [], ...pkg }] });
const SHA = '719bc4d770751e89b8937629f83a2f87bcdef070';

test('pin: npm, unscoped and scoped, in the command and in mcp.json', () => {
  assert.deepEqual(pinned({ t: 'npm', id: 'weather-mcp', v: '1.2.3' }), { ref: 'weather-mcp@1.2.3', version: '1.2.3' });
  const r = installFor(item, reg({ t: 'npm', id: '@acme/weather', v: '2.0.1' }));
  assert.equal(r.blocks[0].code, 'claude mcp add --transport stdio weather -- npx -y @acme/weather@2.0.1');
  assert.deepEqual(JSON.parse(r.blocks[1].code).mcpServers.weather.args, ['-y', '@acme/weather@2.0.1']);
  assert.deepEqual(r.pin, { type: 'npm', package: '@acme/weather', version: '2.0.1', ref: '@acme/weather@2.0.1' });
  assert.match(r.note, /pins npm package @acme\/weather@2\.0\.1: the version the registry lists/);
  // a version already in the id is kept, not doubled
  assert.equal(pinned({ t: 'npm', id: '@acme/weather@2.0.0', v: '2.0.1' }).ref, '@acme/weather@2.0.0');
});

test('pin: PyPI uses uvx pkg@version, with the arguments after it', () => {
  const r = installFor(item, reg({ t: 'pypi', id: 'swarmcns', v: '2.7.3', args: ['mcp', 'serve'] }));
  assert.equal(r.blocks[0].code, 'claude mcp add --transport stdio weather -- uvx swarmcns@2.7.3 mcp serve');
  assert.deepEqual(JSON.parse(r.blocks[1].code).mcpServers.weather.args, ['swarmcns@2.7.3', 'mcp', 'serve']);
  assert.equal(r.pin.version, '2.7.3');
});

test('pin: Docker keeps a tag or digest, adds the version when there is none', () => {
  assert.deepEqual(pinned({ t: 'oci', id: 'ghcr.io/didroai/sap-ui-mcp:0.8.4' }), { ref: 'ghcr.io/didroai/sap-ui-mcp:0.8.4', version: '0.8.4' });
  assert.deepEqual(pinned({ t: 'oci', id: 'ghcr.io/acme/w:1.0', v: '2.0' }), { ref: 'ghcr.io/acme/w:1.0', version: '1.0' });
  assert.deepEqual(pinned({ t: 'oci', id: 'ghcr.io/acme/w', v: '2.0' }), { ref: 'ghcr.io/acme/w:2.0', version: '2.0' });
  const d = `ghcr.io/acme/w@sha256:${'a'.repeat(64)}`;
  assert.deepEqual(pinned({ t: 'oci', id: d, v: '2.0' }), { ref: d, version: `sha256:${'a'.repeat(64)}` });
  // a registry port is not a tag
  assert.deepEqual(pinned({ t: 'oci', id: 'localhost:5000/acme/w', v: '3' }), { ref: 'localhost:5000/acme/w:3', version: '3' });
  // no tag and no version: left as it is
  assert.deepEqual(pinned({ t: 'oci', id: 'ghcr.io/d4vinci/scrapling' }), { ref: 'ghcr.io/d4vinci/scrapling', version: '' });
  assert.equal(pinned({ t: 'oci', id: 'ghcr.io/fastcrw/crw:latest' }).version, '');
  const r = installFor(item, reg({ t: 'oci', id: 'ghcr.io/acme/w', v: '2.0', env: [{ n: 'KEY', sec: 1 }] }));
  assert.equal(r.blocks[0].code, 'claude mcp add --transport stdio --env KEY=<secret> weather -- docker run -i --rm -e KEY ghcr.io/acme/w:2.0');
});

test('pin: no version or "latest" is never made up, and the note says so', () => {
  for (const v of [undefined, '', 'latest', 'LATEST', '^1.2.0']) {
    const r = installFor(item, reg({ t: 'npm', id: 'weather-mcp', v }));
    assert.equal(r.blocks[0].code, 'claude mcp add --transport stdio weather -- npx -y weather-mcp', String(v));
    assert.equal(r.pin.version, null);
    assert.match(r.note, /no fixed version for the npm package weather-mcp.*Pin a version yourself/);
  }
  assert.equal(pinned({ t: 'pypi', id: 'tool' }).ref, 'tool');
});

test('pin: hosted servers and bundles have nothing to pin; hosted ones may change', () => {
  const hosted = installFor(item, { name: 'n', version: '1', packages: [], remotes: [{ t: 'streamable-http', url: 'https://w.dev/mcp', hdr: [] }] });
  assert.equal(hosted.pin, undefined);
  assert.match(hosted.note, /hosted server can change at any time; the code check covers the repo's source only/);
  const bundle = installFor(item, { name: 'n', version: '1', remotes: [], packages: [{ t: 'mcpb', id: 'https://github.com/acme/w/releases/download/v1/w.mcpb', tr: 'stdio', env: [], args: [] }] });
  assert.equal(bundle.pin, undefined);
  assert.doesNotMatch(bundle.note, /pin/i);
});

test('check info: a commit link only when a commit sha is on file', () => {
  const s = { at: '2026-12-23T19:29:00Z', level: 'clean', sha: SHA, files: 12 };
  const a = checkInfo(s, 'acme/w', 'main');
  assert.equal(a.text, 'Code check: No issues found on 2026-12-23, GitHub source at commit 719bc4d.');
  assert.equal(a.commitUrl, `https://github.com/acme/w/commit/${SHA}`);
  const b = checkInfo({ ...s, sha: undefined }, 'acme/w', 'main');
  assert.equal(b.commit, null); assert.equal(b.commitUrl, null);
  assert.equal(b.text, 'Code check: No issues found on 2026-12-23, GitHub source of the default branch (main), commit not recorded.');
  assert.equal(checkInfo({ ...s, sha: 'not-a-sha' }, 'acme/w').commit, null);
  assert.equal(checkInfo(null, 'acme/w'), null);
});

test('check info: only a live tool list, no code check yet', () => {
  const c = makeCatalog({ items: [{ ...item, branch: 'main' }], scans: {}, tools: { 'acme/weather-mcp': { ok: true, at: '2026-12-23T10:00:00Z', level: 'clean', findings: [], tools: [], count: 0 } } });
  const ck = c.view(c.get('acme/weather-mcp')).safety.checked;
  assert.equal(ck.toolsOnly, true); assert.equal(ck.commit, null);
  assert.match(ck.text, /^Tool list check: No issues found on 2026-12-23\. The repo's code is not checked yet\.$/);
});

test('scan: records the commit and reads every file at it; no commit when that fails', async () => {
  const asked = [];
  const gh = (fileOk) => ({
    tree: async () => ({ sha: SHA, tree: [{ type: 'blob', path: 'index.js', size: 10 }, { type: 'blob', path: 'README.md', size: 10 }] }),
    file: async (repo, ref, path) => { asked.push(ref); return fileOk(ref) ? `// ${path}` : null; },
  });
  const it = { repo: 'acme/w', kind: 'mcp-server', branch: 'main' };
  const a = await scanRepo(gh(() => true), it);
  assert.equal(a.sha, SHA); assert.equal(a.files, 2);
  assert.deepEqual([...new Set(asked)], [SHA]);
  asked.length = 0;
  const b = await scanRepo(gh((ref) => ref === 'main'), it);
  assert.equal(b.sha, undefined); assert.equal(b.files, 2);
  assert.deepEqual([...new Set(asked)], [SHA, 'main']);
});

test('skills: the git commands fetch the commit the check read', () => {
  const sha = 'a'.repeat(40);
  const root = installFor({ repo: 'o/my-skill', kind: 'skill' }, null, { sha, skillPaths: [''] });
  assert.equal(root.pin.type, 'git');
  assert.equal(root.pin.ref, 'aaaaaaa');
  assert.match(root.blocks[0].code, new RegExp(`^git init -q ~/.claude/skills/my-skill && git -C ~/.claude/skills/my-skill fetch -q --depth 1 https://github.com/o/my-skill.git ${sha} && git -C ~/.claude/skills/my-skill checkout -q FETCH_HEAD$`));
  assert.match(root.note, /fetch commit aaaaaaa/);
  const sub = installFor({ repo: 'o/skills', kind: 'skill' }, null, { sha, skillPaths: ['skills/a', 'skills/b'], marketplace: true });
  assert.equal(sub.blocks[0].code, '/plugin marketplace add o/skills');
  assert.equal(sub.blocks[1].code, `git init -q skills && git -C skills fetch -q --depth 1 https://github.com/o/skills.git ${sha} && git -C skills checkout -q FETCH_HEAD\ncp -r skills/skills/a ~/.claude/skills/`);
  assert.match(sub.note, /marketplace follows the repo's default branch/);
});

test('skills: without a recorded commit, a plain clone and no pin', () => {
  const r = installFor({ repo: 'o/my-skill', kind: 'skill' }, null, { sha: 'not-a-sha', skillPaths: [''] });
  assert.equal(r.pin, undefined);
  assert.equal(r.blocks[0].code, 'git clone --depth 1 https://github.com/o/my-skill.git ~/.claude/skills/my-skill');
  const sub = installFor({ repo: 'o/skills', kind: 'skill' }, null, { skillPaths: ['x'] });
  assert.equal(sub.blocks[0].code, 'git clone --depth 1 https://github.com/o/skills.git\ncp -r skills/x ~/.claude/skills/');
});
