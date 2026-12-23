import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDay, gainOf } from '../lib/history.js';
import { installFor, nameFor } from '../lib/install.js';
import { toEntry } from '../lib/registry.js';
import { repoName } from '../lib/util.js';

test('addDay inserts columns in date order and keeps rows aligned', () => {
  let h = addDay(null, '2026-12-20', [{ repo: 'A/b', stars: 10 }]);
  h = addDay(h, '2026-12-14', [{ repo: 'a/b', stars: 4 }, { repo: 'c/d', stars: 1 }]);
  h = addDay(h, '2026-12-24', [{ repo: 'a/b', stars: 30 }]);
  assert.deepEqual(h.days, ['2026-12-14', '2026-12-20', '2026-12-24']);
  assert.deepEqual(h.stars['a/b'], [4, 10, 30]);
  assert.deepEqual(h.stars['c/d'], [1, null, null]);
});

test('gainOf compares with the newest day at least a week back', () => {
  const h = { days: ['2026-12-10', '2026-12-16', '2026-12-17', '2026-12-24'], stars: { 'a/b': [100, 150, 160, 200] } };
  assert.deepEqual(gainOf(h, 'a/b', { created: '2025-01-01T00:00:00Z' }), { v: 40, days: 7, since: '2026-12-17' });
});

test('gainOf with less than a week of history uses the oldest day', () => {
  const h = { days: ['2026-12-20', '2026-12-24'], stars: { 'a/b': [100, 130] } };
  assert.deepEqual(gainOf(h, 'a/b', { created: '2025-01-01T00:00:00Z' }), { v: 30, days: 4, since: '2026-12-20' });
});

test('gainOf: a repo created after the comparison day counts from zero', () => {
  const h = { days: ['2026-12-14', '2026-12-24'], stars: { 'a/b': [null, 90] } };
  const g = gainOf(h, 'a/b', { created: '2026-12-21T10:00:00Z' });
  assert.equal(g.v, 90); assert.equal(g.days, 3); assert.equal(g.fromZero, true);
});

test('gainOf: an old repo with no earlier number has no gain', () => {
  const h = { days: ['2026-12-14', '2026-12-24'], stars: { 'a/b': [null, 90] } };
  assert.equal(gainOf(h, 'a/b', { created: '2020-01-01T00:00:00Z' }), null);
});

test('repoName accepts owner/name and github links only', () => {
  assert.equal(repoName('https://github.com/Acme/my-mcp.git'), 'Acme/my-mcp');
  assert.equal(repoName('acme/x/tree/main/src'), 'acme/x');
  assert.equal(repoName('https://evil.example/acme/x'), '');
  assert.equal(repoName('../etc'), '');
});

test('registry entries: GitHub repo, package and variables', () => {
  const e = toEntry({ name: 'io.github.acme/pg', version: '1.0.0', repository: { url: 'https://github.com/acme/pg-mcp', source: 'github' }, packages: [{ registryType: 'pypi', identifier: 'pg-mcp', transport: { type: 'stdio' }, environmentVariables: [{ name: 'PG_URL', isRequired: true }, { name: 'bad name' }] }] });
  assert.equal(e.repo, 'acme/pg-mcp');
  assert.deepEqual(e.packages[0].env, [{ n: 'PG_URL', req: 1 }]);
  assert.equal(toEntry({ name: 'x', remotes: [{ type: 'streamable-http', url: 'https://x.dev/mcp' }] }), null); // no repo
});

test('install: hosted servers, Docker, skills and templates', () => {
  const item = { repo: 'acme/mcp-server-weather', kind: 'mcp-server' };
  assert.equal(nameFor(item.repo), 'weather');
  const hosted = installFor(item, { name: 'n', version: '1', packages: [], remotes: [{ t: 'streamable-http', url: 'https://w.dev/mcp', hdr: [] }] });
  assert.equal(hosted.blocks[0].code, 'claude mcp add --transport http weather https://w.dev/mcp');
  const docker = installFor(item, { name: 'n', version: '1', remotes: [], packages: [{ t: 'oci', id: 'ghcr.io/acme/weather:1', tr: 'stdio', env: [{ n: 'KEY', sec: 1 }], args: [] }] });
  assert.equal(docker.blocks[0].code, 'claude mcp add --transport stdio --env KEY=<secret> weather -- docker run -i --rm -e KEY ghcr.io/acme/weather:1');
  const tpl = installFor(item, null);
  assert.equal(tpl.source, 'template'); assert.ok(tpl.blocks.every((b) => b.tpl));
  const skill = installFor({ repo: 'acme/skills', kind: 'skill' }, null, { skillPaths: ['skills/pdf', 'skills/docx'], marketplace: true });
  assert.equal(skill.blocks[0].code, '/plugin marketplace add acme/skills');
  assert.equal(skill.blocks[1].code, 'git clone --depth 1 https://github.com/acme/skills.git\ncp -r skills/skills/pdf ~/.claude/skills/');
});
