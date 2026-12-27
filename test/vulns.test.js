import assert from 'node:assert/strict';
import { test } from 'node:test';
import { depsOf, fixedIn, knownVulns, slim, versionOf, vulnScope, vulnsOf } from '../lib/vulns.js';

const advisory = (id, name, fixed, severity = 'HIGH', eco = 'npm') => ({ id, summary: `Problem in ${name}`, aliases: ['CVE-2026-0001'], database_specific: { severity }, affected: [{ package: { name, ecosystem: eco }, ranges: [{ events: [{ introduced: '0' }, { fixed }] }] }] });

test('versionOf, fixedIn, slim and depsOf read what they should', () => {
  assert.equal(versionOf({ v: '1.2.0' }), '1.2.0');
  assert.equal(versionOf({ v: 'latest' }, { pv: '1.3.0' }), '1.3.0');
  assert.equal(versionOf({}, {}), '');
  assert.deepEqual(fixedIn(advisory('G-1', 'Weather_MCP', '2.0', 'HIGH', 'PyPI'), 'PyPI', 'weather-mcp'), ['2.0']);
  assert.deepEqual(fixedIn(advisory('G-1', 'zod', '3.0'), 'npm', 'other'), []);
  assert.deepEqual(slim(advisory('G-1', 'zod', '3.0', 'MODERATE'), 'npm', 'zod'), { id: 'G-1', s: 'medium', sum: 'Problem in zod', fixed: ['3.0'], cve: 'CVE-2026-0001' });
  assert.deepEqual(depsOf({ nodes: [{ relation: 'SELF', versionKey: { name: 'a', version: '1' } }, { relation: 'DIRECT', versionKey: { name: 'zod', version: '2.0' } }, { relation: 'INDIRECT', versionKey: { name: 'x', version: '1' } }] }), [{ name: 'zod', v: '2.0', d: true }, { name: 'x', v: '1', d: false }]);
  assert.equal(depsOf({ error: 'dependencies not found' }), null);
});

test('knownVulns: the package and its dependencies in one batch, details once, the old answer kept when OSV does not answer', async () => {
  const registry = {
    'acme/weather-mcp': { repo: 'acme/weather-mcp', packages: [{ t: 'npm', id: '@acme/weather-mcp', v: '1.2.0' }], remotes: [] },
    'acme/new-mcp': { repo: 'acme/new-mcp', packages: [{ t: 'npm', id: 'new-mcp' }], remotes: [], src: { 'npm:new-mcp': { pv: '0.1.0' } } },
  };
  const calls = [];
  let osvUp = true;
  const fetchImpl = async (u, o = {}) => {
    calls.push(u);
    if (u.includes('api.deps.dev')) return u.includes('weather-mcp') ? new Response(JSON.stringify({ nodes: [{ relation: 'SELF', versionKey: { name: '@acme/weather-mcp', version: '1.2.0' } }, { relation: 'DIRECT', versionKey: { name: 'zod', version: '2.0' } }, { relation: 'INDIRECT', versionKey: { name: 'ok-lib', version: '1.0' } }] }), { status: 200 }) : new Response('{"error":"dependencies not found"}', { status: 404 });
    if (u.endsWith('/querybatch')) {
      if (!osvUp) return new Response('down', { status: 503 });
      const q = JSON.parse(o.body).queries;
      return new Response(JSON.stringify({ results: q.map((x) => (x.package.name === 'zod' ? { vulns: [{ id: 'GHSA-zod' }] } : x.package.name === 'new-mcp' ? { vulns: [{ id: 'GHSA-new' }] } : {})) }), { status: 200 });
    }
    if (u.includes('/vulns/GHSA-zod')) return new Response(JSON.stringify(advisory('GHSA-zod', 'zod', '3.0')), { status: 200 });
    if (u.includes('/vulns/GHSA-new')) return new Response(JSON.stringify(advisory('GHSA-new', 'new-mcp', '0.2.0', 'LOW')), { status: 200 });
    return new Response('?', { status: 404 });
  };
  const now = Date.parse('2026-12-27T00:00:00Z');
  const v = await knownVulns(registry, {}, { fetchImpl, now });
  assert.equal(calls.filter((u) => u.endsWith('/querybatch')).length, 1, 'one batch for everything');
  const w = v['acme/weather-mcp']['npm:@acme/weather-mcp'];
  assert.equal(w.tree, true);
  assert.equal(w.depCount, 2);
  assert.deepEqual(w.list, []);
  assert.deepEqual(w.deps, [{ n: 'zod', v: '2.0', d: true, list: [{ id: 'GHSA-zod', s: 'high', sum: 'Problem in zod', fixed: ['3.0'], cve: 'CVE-2026-0001' }] }]);
  const n = v['acme/new-mcp']['npm:new-mcp'];
  assert.equal(n.v, '0.1.0', "npm's latest when the registry pins none");
  assert.equal(n.tree, false);
  assert.equal(n.list[0].s, 'low');
  const rows = vulnsOf({ vulns: v['acme/weather-mcp'] });
  assert.deepEqual(rows[0].dep, { name: 'zod', version: '2.0', direct: true });
  assert.equal(rows[0].link, 'https://osv.dev/vulnerability/GHSA-zod');
  assert.deepEqual(vulnScope({ vulns: v['acme/new-mcp'] }).map((s) => [s.package, s.tree]), [['new-mcp', false]]);
  // the next day: details come from yesterday; OSV down: yesterday's answer stays
  calls.length = 0;
  const again = await knownVulns(registry, v, { fetchImpl, now: now + 864e5 });
  assert.ok(!calls.some((u) => u.includes('/vulns/')), 'details are not asked twice');
  assert.equal(again['acme/weather-mcp']['npm:@acme/weather-mcp'].deps[0].list[0].sum, 'Problem in zod');
  osvUp = false;
  const down = await knownVulns(registry, v, { fetchImpl, now: now + 2 * 864e5 });
  assert.deepEqual(down['acme/weather-mcp'], v['acme/weather-mcp'], 'not answered: the old answer stays');
});

test('the repo page data and the MCP tools carry the advisories', async () => {
  const { makeCatalog } = await import('../lib/catalog.js');
  const { callTool } = await import('../lib/mcp.js');
  const it = { repo: 'acme/weather-mcp', kind: 'mcp-server', stars: 10, desc: 'Weather MCP server', created: '2026-01-01T00:00:00Z', pushed: '2026-12-20T00:00:00Z' };
  const vulns = { 'npm:@acme/weather-mcp': { v: '1.2.0', at: '2026-12-27T00:00:00Z', tree: true, depCount: 2, list: [], deps: [{ n: 'zod', v: '2.0', d: true, list: [{ id: 'GHSA-zod', s: 'high', sum: 'Problem in zod', fixed: ['3.0'] }] }] } };
  const data = { meta: {}, items: [it], scans: { 'acme/weather-mcp': { v: 7, at: '2026-12-27T00:00:00Z', level: 'clean', total: 0, findings: [], caps: [], skillPaths: [], files: 3 } }, registry: { 'acme/weather-mcp': { repo: 'acme/weather-mcp', name: 'io.github.acme/weather', version: '1.2.0', packages: [{ t: 'npm', id: '@acme/weather-mcp', v: '1.2.0', env: [], args: [] }], remotes: [], vulns } }, history: { days: [], stars: {} }, tools: {} };
  const c = makeCatalog(data);
  assert.deepEqual(c.vulnFlagged().map((x) => x.repo), ['acme/weather-mcp']);
  const d = JSON.parse((await callTool('tool_details', { repo: 'acme/weather-mcp' }, { data })).content[0].text);
  assert.equal(d.install.knownVulnerabilities[0].dep.name, 'zod');
  assert.equal(d.install.vulnerabilityLookup[0].depCount, 2);
  assert.match(d.install.knownVulnerabilitiesNote, /does not mean the package is safe/);
  const s = JSON.parse((await callTool('check_safety', { repo: 'acme/weather-mcp' }, { data })).content[0].text);
  assert.equal(s.knownVulnerabilities[0].id, 'GHSA-zod');
  const b = JSON.parse((await callTool('search_tools', { query: 'weather' }, { data })).content[0].text);
  assert.equal(b.results[0].knownVulnerabilities, 1);
});
