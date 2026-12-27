import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeCatalog } from '../lib/catalog.js';
import { handleMessage } from '../lib/mcp.js';
import { MAX, clear, size, stats } from '../lib/rpccache.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const item = (repo, stars) => ({ repo, kind: 'mcp-server', desc: `${repo} server`, topics: ['mcp-server'], stars, forks: 0, issues: 0, license: 'MIT', lang: 'Go', created: '2026-12-20T00:00:00Z', pushed: '2026-12-23T00:00:00Z', branch: 'main' });
const scan = { v: 1, at: '2026-12-24T01:00:00Z', level: 'clean', total: 0, findings: [], caps: [], files: 3, skillPaths: [] };
function makeCtx(updated = '2026-12-24T01:00:00.000Z') {
  const data = {
    meta: { v: 1, updated },
    items: [item('acme/one-mcp', 50), item('acme/two-mcp', 40)],
    scans: { 'acme/one-mcp': scan },
    registry: {}, history: { days: ['2026-12-17', '2026-12-24'], stars: { 'acme/one-mcp': [10, 50], 'acme/two-mcp': [30, 40] } }, tools: {},
  };
  return { data, catalog: makeCatalog(data) };
}
const rpc = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
const tool = (id, name, args) => rpc(id, 'tools/call', { name, arguments: args });

test('cache: the same result again, always with the request\'s own id; arguments in any key order hit', async () => {
  clear(); const ctx = makeCtx();
  const a = await handleMessage(tool(1, 'search_tools', { query: 'acme', limit: 5 }), ctx);
  const b = await handleMessage(tool('two', 'search_tools', { limit: 5, query: 'acme' }), ctx);
  const c = await handleMessage({ ...tool(3, 'search_tools', { query: 'acme', limit: 5 }), params: { name: 'search_tools', arguments: { query: 'acme', limit: 5 }, _meta: { progressToken: 9 } } }, ctx);
  assert.equal(a.id, 1); assert.equal(b.id, 'two'); assert.equal(c.id, 3);
  assert.deepEqual(b.result, a.result); assert.deepEqual(c.result, a.result);
  assert.equal(stats.hits, 2); assert.equal(stats.misses, 1);
  for (const m of [rpc(4, 'initialize', { protocolVersion: '2025-06-18' }), rpc(5, 'tools/list'), tool(6, 'trending', {}), tool(7, 'whats_new', { days: 30 }), tool(8, 'tool_details', { repo: 'acme/one-mcp' })]) {
    const first = await handleMessage(m, ctx);
    const again = await handleMessage({ ...m, id: m.id + 100 }, ctx);
    assert.equal(again.id, m.id + 100); assert.equal(again.jsonrpc, '2.0'); assert.deepEqual(again.result, first.result);
  }
  assert.equal(stats.hits, 7);
  // different arguments are a different answer
  const d = await handleMessage(tool(9, 'search_tools', { query: 'two' }), ctx);
  assert.deepEqual(JSON.parse(d.result.content[0].text).results.map((x) => x.repo), ['acme/two-mcp']);
});

test('cache: errors, isError results and pings are never kept', async () => {
  clear(); const ctx = makeCtx();
  await handleMessage(tool(1, 'tool_details', { repo: 'nobody/here' }), ctx);
  const r = await handleMessage(tool(2, 'tool_details', { repo: 'nobody/here' }), ctx);
  assert.equal(r.result.isError, true); assert.equal(r.id, 2);
  await handleMessage(tool(3, 'no_such_tool', {}), ctx);
  const e = await handleMessage(rpc(4, 'resources/list'), ctx);
  assert.equal(e.error.code, -32601); assert.equal(e.id, 4);
  await handleMessage(rpc(5, 'ping'), ctx);
  assert.equal(size(), 0); assert.equal(stats.hits, 0);
});

test('cache: emptied when the data version changes or another catalog is loaded', async () => {
  clear(); const ctx = makeCtx();
  await handleMessage(tool(1, 'trending', {}), ctx);
  await handleMessage(tool(2, 'trending', {}), ctx);
  assert.equal(stats.hits, 1); assert.equal(size(), 1);
  ctx.data.meta.updated = '2026-12-25T01:00:00.000Z'; // a new day of data (catalog.meta is the same object)
  const r = await handleMessage(tool(3, 'trending', {}), ctx);
  assert.equal(stats.hits, 1); assert.equal(size(), 1);
  assert.equal(JSON.parse(r.result.content[0].text).dataUpdated, '2026-12-25T01:00:00.000Z');
  const other = makeCtx('2026-12-25T01:00:00.000Z'); // same version, other data: never the old answers
  await handleMessage(tool(4, 'trending', {}), other);
  assert.equal(stats.hits, 1);
});

test('cache: check_safety for a repo outside the catalog, or fresh=true, is read live every time and never kept', async () => {
  clear(); const ctx = makeCtx();
  let live = 0;
  ctx.liveScan = async (repo) => { live++; return { item: item(String(repo), 1), scan: { ...scan, at: `2026-12-24T01:00:0${live}Z` } }; };
  const a = await handleMessage(tool(1, 'check_safety', { repo: 'someone/else' }), ctx);
  const b = await handleMessage(tool(2, 'check_safety', { repo: 'someone/else' }), ctx);
  assert.equal(live, 2); assert.equal(a.id, 1); assert.equal(b.id, 2);
  assert.notEqual(JSON.parse(a.result.content[0].text).checkedAt, JSON.parse(b.result.content[0].text).checkedAt);
  await handleMessage(tool(3, 'check_safety', { repo: 'acme/one-mcp', fresh: true }), ctx);
  await handleMessage(tool(4, 'check_safety', { repo: 'acme/one-mcp', fresh: true }), ctx);
  assert.equal(live, 4);
  await handleMessage(tool(5, 'check_safety', { repo: 'acme/two-mcp' }), ctx); // in the catalog but not checked yet: live
  assert.equal(live, 5);
  assert.equal(size(), 0);
  // the daily check of a catalog repo is a pure lookup, kept
  await handleMessage(tool(6, 'check_safety', { repo: 'acme/one-mcp' }), ctx);
  const k = await handleMessage(tool(7, 'check_safety', { repo: 'acme/one-mcp' }), ctx);
  assert.equal(live, 5); assert.equal(stats.hits, 1); assert.equal(k.id, 7);
});

test('cache: bounded, the least recently used answer goes first', async () => {
  clear(); const ctx = makeCtx();
  for (let i = 0; i <= MAX; i++) await handleMessage(tool(i, 'search_tools', { query: `q${i}` }), ctx);
  assert.equal(size(), MAX);
  await handleMessage(tool(1, 'search_tools', { query: 'q1' }), ctx);
  assert.equal(stats.hits, 1);
  await handleMessage(tool(0, 'search_tools', { query: 'q0' }), ctx); // evicted
  assert.equal(stats.hits, 1);
});

// The path patterns of vercel.json, as Vercel reads them (path-to-regexp; here only literal paths and (.*) groups)
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const matches = (source, path) => new RegExp(`^${source.split('(.*)').map(reEsc).join('(.*)')}$`).test(path);
test('vercel.json: pages and the sitemap 5 minutes (stale up to a day), count.js a day, assets immutable, MCP and API untouched', () => {
  const v = JSON.parse(readFileSync(`${ROOT}vercel.json`, 'utf8'));
  const cc = (path) => v.headers.filter((h) => matches(h.source, path)).flatMap((h) => h.headers).filter((h) => h.key === 'Cache-Control').map((h) => h.value);
  const PAGE = 'public, max-age=300, stale-while-revalidate=86400';
  for (const p of ['/', '/safety/', '/t/Orkosi/orkosi-mcp/', '/connect/', '/sitemap.xml']) assert.deepEqual(cc(p), [PAGE], p);
  assert.deepEqual(cc('/count.js'), ['public, max-age=86400']);
  assert.deepEqual(cc('/assets/style.css'), ['public, max-age=31536000, immutable']);
  for (const p of ['/mcp', '/api/mcp', '/api/scan', '/mcp/.well-known/glama.json', '/llms.txt']) assert.deepEqual(cc(p), [], p);
  // MCP answers say no-store themselves
  assert.match(readFileSync(`${ROOT}api/mcp.js`, 'utf8'), /'Cache-Control': 'no-store'/);
  const csp = v.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value;
  assert.match(csp, /style-src 'self' 'unsafe-inline'/);
});
