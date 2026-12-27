import assert from 'node:assert/strict';
import { test } from 'node:test';
import { factsOf, ghRepoOf, installChecks, installLevel, mergeFacts, packageSources, pypiName, readmePackages, sourcesOf } from '../lib/consistency.js';
import { makeCatalog } from '../lib/catalog.js';
import { callTool } from '../lib/mcp.js';

const item = { repo: 'acme/weather-mcp', kind: 'mcp-server' };
const reg = (pkgs, extra = {}) => ({ repo: 'acme/weather-mcp', name: 'io.github.acme/weather', version: '1.2.0', packages: pkgs, remotes: [], ...extra });
const npm = (id, v = '1.2.0') => ({ t: 'npm', id, v, tr: 'stdio', env: [], args: [] });

test('ghRepoOf reads the forms package pages use', () => {
  for (const u of ['git+https://github.com/acme/weather-mcp.git', 'https://github.com/acme/weather-mcp', 'git://github.com/acme/weather-mcp.git', 'github:acme/weather-mcp', 'git@github.com:acme/weather-mcp.git', 'acme/weather-mcp']) assert.equal(ghRepoOf(u), 'acme/weather-mcp', u);
  assert.equal(ghRepoOf('https://gitlab.com/acme/x'), '');
  assert.equal(pypiName('Weather_MCP.Server'), 'weather-mcp-server');
});

test('sourcesOf: the declared npm repository wins; PyPI project URLs; none', () => {
  assert.deepEqual(sourcesOf('npm', { repository: { url: 'git+https://github.com/other/fork.git' }, homepage: 'https://github.com/acme/weather-mcp' }), { repos: ['other/fork'] });
  assert.deepEqual(sourcesOf('npm', { homepage: 'https://github.com/acme/weather-mcp#readme' }), { repos: ['acme/weather-mcp'] });
  assert.deepEqual(sourcesOf('pypi', { info: { project_urls: { Source: 'https://github.com/acme/weather-mcp', Docs: 'https://acme.dev' } } }), { repos: ['acme/weather-mcp'] });
  assert.deepEqual(sourcesOf('npm', { name: 'x' }), { repos: [], none: true });
});

test('readmePackages: only what code runs, not installers, paths or URLs', () => {
  const r = readmePackages('Run it:\n```bash\nnpx -y @acme/weather-mcp@1.2.0\nnpx @modelcontextprotocol/inspector npx @acme/weather-mcp\npip install dist/x.whl\nuvx --from "weather-mcp[all]" weather\n```\n```json\n{"command": "npx", "args": ["-y", "@acme/old-weather"]}\n```\nIn prose: npx not-code');
  assert.deepEqual(r.npm.sort(), ['@acme/old-weather', '@acme/weather-mcp']);
  assert.deepEqual(r.pypi, ['weather-mcp']);
});

test('factsOf and mergeFacts: package files, server.json, README, skill names, missing marketplace folders', () => {
  const facts = [
    factsOf('package.json', JSON.stringify({ name: '@acme/weather-mcp', version: '1.3.0' })),
    factsOf('pyproject.toml', '[project]\nname = "weather_mcp"\nversion = "0.4"\n'),
    factsOf('server.json', JSON.stringify({ name: 'io.github.acme/weather', version: '1.2.0', packages: [{ identifier: '@acme/weather-mcp' }] })),
    factsOf('README.md', '```\nnpx -y @acme/weather-mcp\n```'),
    factsOf('skills/forecast/SKILL.md', '---\nname: weather-forecast\ndescription: d\n---\nbody'),
  ];
  const m = mergeFacts(facts, { marketplace: JSON.stringify({ plugins: [{ name: 'a', source: './plugins/a' }, { name: 'b', source: './plugins/b' }, { name: 'c', source: { source: 'github', repo: 'x/y' } }] }), tree: ['plugins/a/.claude-plugin/plugin.json', 'README.md'] });
  assert.equal(m.npm[0].version, '1.3.0');
  assert.equal(m.pypi[0].name, 'weather_mcp');
  assert.equal(m.server.name, 'io.github.acme/weather');
  assert.deepEqual(m.readme.npm, ['@acme/weather-mcp']);
  assert.deepEqual(m.skills, [{ dir: 'skills/forecast', name: 'weather-forecast' }]);
  assert.deepEqual(m.missing, [{ plugin: 'b', source: './plugins/b' }]);
  assert.equal(mergeFacts([{}, {}]), null);
});

test('installChecks: the package naming another repo is medium; README, names, server.json, skills, marketplace low; versions are notes', () => {
  const scan = { install: {
    npm: [{ name: '@acme/weather', version: '1.3.0', path: 'package.json' }],
    server: { name: 'io.github.acme/weather-old', version: '1.0.0' },
    readme: { npm: ['@acme/old-weather'] },
    skills: [{ dir: 'skills/forecast', name: 'weather-forecast' }],
    missing: [{ plugin: 'b', source: './plugins/b' }],
  } };
  const r = reg([npm('@acme/weather-mcp')], { src: { 'npm:@acme/weather-mcp': { repos: ['someone/else'], v: '1.2.0', at: '2026-12-27T00:00:00Z' } } });
  const c = installChecks(item, r, scan);
  const by = Object.fromEntries(c.map((x) => [x.r, x]));
  assert.equal(c[0].r, 'pkg-repo-other');
  assert.equal(by['pkg-repo-other'].s, 'medium');
  assert.match(by['pkg-repo-other'].text, /github\.com\/someone\/else/);
  for (const k of ['readme-other-package', 'name-differs', 'server-json-differs', 'skill-name-folder', 'marketplace-missing']) assert.equal(by[k]?.s, 'low', k);
  assert.equal(installLevel(c), 'medium');
  // everything agrees: nothing; a moved repo is the same repo; a newer repo version is a note
  const good = { install: { npm: [{ name: '@acme/weather-mcp', version: '1.3.0', path: 'packages/mcp/package.json' }], readme: { npm: ['@acme/weather-mcp'] }, server: { name: 'io.github.acme/weather', version: '1.2.0' } } };
  const ok = installChecks(item, reg([npm('@acme/weather-mcp')], { src: { 'npm:@acme/weather-mcp': { repos: ['acme-old/weather-mcp'], moved: ['acme-old/weather-mcp'] } } }), good);
  assert.deepEqual(ok.map((x) => [x.r, x.s]), [['version-differs', 'note']]);
  assert.equal(installLevel(ok), '');
  // a private monorepo root or workspaces root is not a package name
  assert.deepEqual(installChecks(item, reg([npm('@acme/weather-mcp')]), { install: { npm: [{ name: 'root', private: true, path: 'package.json' }] } }), []);
  // PyPI names compare as PyPI does; a container image under another account; a bundle from another repo
  assert.deepEqual(installChecks(item, reg([{ t: 'pypi', id: 'Weather_MCP', v: '0.4', env: [], args: [] }]), { install: { pypi: [{ name: 'weather-mcp', version: '0.4', path: 'pyproject.toml' }], readme: { pypi: ['weather.mcp'] } } }), []);
  assert.equal(installChecks(item, reg([{ t: 'oci', id: 'ghcr.io/stranger/weather:1', env: [], args: [] }]), null)[0].r, 'oci-other-owner');
  assert.equal(installChecks(item, reg([{ t: 'mcpb', id: 'https://github.com/stranger/weather/releases/download/v1/w.mcpb', env: [], args: [] }]), null)[0].r, 'pkg-repo-other');
});

test('packageSources: asks npm and PyPI, keeps answers a week, keeps the old one when a page does not answer', async () => {
  const calls = [];
  const fetchImpl = async (u) => { calls.push(u); if (u.includes('pypi.org')) return new Response('down', { status: 503 }); return new Response(JSON.stringify({ repository: 'github:other/fork' }), { status: 200 }); };
  const e = reg([npm('@acme/weather-mcp'), { t: 'pypi', id: 'weather-mcp', v: '1.0', env: [], args: [] }, { t: 'oci', id: 'docker.io/acme/w', env: [], args: [] }]);
  const prev = { 'pypi:weather-mcp': { repos: ['acme/weather-mcp'], v: '1.0', at: '2026-01-01T00:00:00Z' } };
  const now = Date.parse('2026-12-27T00:00:00Z');
  const src = await packageSources(e, prev, { fetchImpl, now, resolve: async (r) => (r === 'other/fork' ? 'other/fork' : '') });
  assert.deepEqual(src['npm:@acme/weather-mcp'].repos, ['other/fork']);
  assert.ok(calls[0].startsWith('https://registry.npmjs.org/@acme%2Fweather-mcp/1.2.0'));
  assert.equal(src['pypi:weather-mcp'], prev['pypi:weather-mcp'], 'not answered: the old answer stays');
  assert.equal(Object.keys(src).length, 2, 'containers are not asked');
  // a fresh answer for the same version is not asked again
  calls.length = 0;
  await packageSources(e, src, { fetchImpl, now: now + 864e5 });
  assert.ok(!calls.some((u) => u.includes('registry.npmjs.org')));
  // a moved repo
  const moved = await packageSources(reg([npm('@acme/weather-mcp')]), {}, { fetchImpl, now, resolve: async () => 'acme/weather-mcp' });
  assert.deepEqual(moved['npm:@acme/weather-mcp'].moved, ['other/fork']);
});

test('the repo page data and the MCP tools carry the install checks', async () => {
  const it = { repo: 'acme/weather-mcp', kind: 'mcp-server', stars: 10, desc: 'Weather', created: '2026-01-01T00:00:00Z', pushed: '2026-12-20T00:00:00Z' };
  const scans = { 'acme/weather-mcp': { v: 7, at: '2026-12-27T00:00:00Z', level: 'clean', total: 0, findings: [], caps: [], skillPaths: [], files: 3, install: { readme: { npm: ['@acme/old-weather'] } } } };
  const registry = { 'acme/weather-mcp': reg([npm('@acme/weather-mcp')], { src: { 'npm:@acme/weather-mcp': { repos: ['someone/else'], v: '1.2.0', at: '2026-12-27T00:00:00Z' } } }) };
  const data = { meta: {}, items: [it], scans, registry, history: { days: [], stars: {} }, tools: {} };
  const c = makeCatalog(data);
  assert.equal(c.installFlagged().length, 1);
  const v = c.view(it, { full: true });
  assert.equal(v.install.checks.length, 2);
  assert.equal(v.install.compared, true);
  const d = JSON.parse((await callTool('tool_details', { repo: 'acme/weather-mcp' }, { data })).content[0].text);
  assert.equal(d.install.installChecks[0].severity, 'medium');
  const s = JSON.parse((await callTool('check_safety', { repo: 'acme/weather-mcp' }, { data })).content[0].text);
  assert.equal(s.installChecks.length, 2);
  const b = JSON.parse((await callTool('search_tools', { query: 'weather' }, { data })).content[0].text);
  assert.equal(b.results[0].installChecks, 'the package names another source repo');
});

const statement = (name, version, repo, extra = {}) => ({ attestations: [
  { predicateType: 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1', bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify({ subject: [{ name: `pkg:npm/${encodeURIComponent(name).replace('%2F', '/')}@${version}` }] })).toString('base64') } } },
  { predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify({ subject: [{ name: `pkg:npm/${name.replace('@', '%40')}@${version}` }], predicate: { buildDefinition: { externalParameters: { workflow: { repository: `https://github.com/${repo}`, path: '.github/workflows/publish.yml', ref: `refs/tags/v${version}` } } } }, ...extra })).toString('base64') } } },
] });

test('provenanceOf reads the SLSA statement for this package and version only', async () => {
  const { provenanceOf } = await import('../lib/consistency.js');
  assert.deepEqual(provenanceOf(statement('@acme/weather-mcp', '1.2.0', 'acme/weather-mcp'), '@acme/weather-mcp', '1.2.0'), { repo: 'acme/weather-mcp', workflow: '.github/workflows/publish.yml', ref: 'refs/tags/v1.2.0' });
  assert.equal(provenanceOf(statement('@acme/weather-mcp', '1.2.0', 'acme/weather-mcp'), '@acme/weather-mcp', '1.3.0'), null, 'another version');
  assert.equal(provenanceOf(statement('@evil/weather-mcp', '1.2.0', 'acme/weather-mcp'), '@acme/weather-mcp', '1.2.0'), null, 'another package');
  assert.equal(provenanceOf({ attestations: [{ predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload: 'not json' } } }] }, 'x', '1'), null);
  assert.equal(provenanceOf(null, 'x', '1'), null);
});

test('packageSources: npm provenance from another repo is medium; maintainers and publisher changes between versions are low', async () => {
  const { peopleChange, provenanceFacts } = await import('../lib/consistency.js');
  const now = Date.parse('2026-12-27T00:00:00Z');
  const doc = (v, maint, by, prov = true) => ({ version: v, repository: 'github:acme/weather-mcp', maintainers: maint.map((name) => ({ name, email: `${name}@example.com` })), _npmUser: { name: by }, ...(prov ? { dist: { attestations: { url: `https://registry.npmjs.org/-/npm/v1/attestations/@acme%2fweather-mcp@${v}`, provenance: { predicateType: 'https://slsa.dev/provenance/v1' } } } } : {}) });
  let built = 'acme/weather-mcp'; let current = doc('1.2.0', ['alice', 'bob'], 'GitHub Actions');
  const fetchImpl = async (u) => new Response(JSON.stringify(u.includes('/attestations/') ? statement('@acme/weather-mcp', current.version, built) : current), { status: 200 });
  const e = (v) => reg([npm('@acme/weather-mcp', v)]);
  const first = await packageSources(e('1.2.0'), {}, { fetchImpl, now });
  const s1 = first['npm:@acme/weather-mcp'];
  assert.deepEqual(s1.prov, { repo: 'acme/weather-mcp', workflow: '.github/workflows/publish.yml', ref: 'refs/tags/v1.2.0' });
  assert.deepEqual(s1.maint, ['alice', 'bob']);
  assert.ok(!JSON.stringify(s1).includes('example.com'), 'no e-mail addresses are kept');
  assert.equal(s1.people, undefined, 'nothing to compare with yet');
  assert.deepEqual(installChecks(item, reg([npm('@acme/weather-mcp')], { src: first }), null), []);
  assert.match(provenanceFacts(item, reg([npm('@acme/weather-mcp')], { src: first }))[0].text, /built by GitHub Actions from this repo \(\.github\/workflows\/publish\.yml at refs\/tags\/v1\.2\.0\)/);
  // a new version, built elsewhere, with a new maintainer who published it
  built = 'stranger/weather-mcp'; current = doc('1.3.0', ['alice', 'mallory'], 'mallory');
  const second = await packageSources(e('1.3.0'), first, { fetchImpl, now: now + 864e5 });
  const s2 = second['npm:@acme/weather-mcp'];
  assert.deepEqual(s2.people, { added: ['mallory'], removed: ['bob'], by: 'mallory', from: '1.2.0', to: '1.3.0', at: '2026-12-28T00:00:00.000Z' });
  const c = installChecks(item, reg([npm('@acme/weather-mcp', '1.3.0')], { src: second }), null);
  assert.deepEqual(c.map((x) => [x.r, x.s]), [['provenance-other-repo', 'medium'], ['maintainers-changed', 'low'], ['publisher-new', 'low']]);
  assert.match(c[0].text, /github\.com\/stranger\/weather-mcp/);
  assert.match(c[1].text, /added mallory; removed bob/);
  // the change is shown for 30 days, then dropped
  const later = await packageSources(e('1.3.0'), second, { fetchImpl, now: now + 10 * 864e5 });
  assert.ok(later['npm:@acme/weather-mcp'].people);
  const gone = await packageSources(e('1.3.0'), second, { fetchImpl, now: now + 40 * 864e5 });
  assert.equal(gone['npm:@acme/weather-mcp'].people, undefined);
  // trusted publishing names the CI, which is never a new account
  assert.equal(peopleChange({ maint: ['a'], by: 'a' }, { maint: ['a'], by: 'GitHub Actions' }), null);
});
