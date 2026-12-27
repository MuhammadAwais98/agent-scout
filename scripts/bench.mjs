// Local benchmark of the MCP server: `node scripts/bench.mjs`.
//  1. cold: in fresh Node processes, the time to import the code, read data/ and build the catalog, then the first
//     call of each tool (which also builds the catalog's lazy indexes);
//  2. warm: starts scripts/serve.mjs and times initialize, tools/list and each tool over HTTP on localhost.
// Prints medians in ms. Reads the Server-Timing header when the server sends one.
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUNS = Number(process.env.RUNS || 5);
const REPEAT = Number(process.env.REPEAT || 30);
const ms = (x) => Math.round(x * 100) / 100;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };

function calls(items, scans) {
  const repo = (items.find((i) => scans[i.repo.toLowerCase()]) || items[0]).repo;
  return [
    ['trending', {}], ['trending', { kind: 'mcp-server', limit: 5 }], ['whats_new', {}], ['search_tools', { query: 'postgres' }],
    ['search_tools', {}], ['tool_details', { repo }], ['check_safety', { repo }],
  ];
}

if (process.argv[2] === '--cold') {
  // one cold start, in this process
  const t0 = performance.now();
  const { loadData, makeCatalog } = await import(pathToFileURL(join(ROOT, 'lib', 'catalog.js')));
  const { handleMessage } = await import(pathToFileURL(join(ROOT, 'lib', 'mcp.js')));
  const t1 = performance.now();
  const data = loadData(join(ROOT, 'data'));
  const t2 = performance.now();
  const catalog = makeCatalog(data);
  const t3 = performance.now();
  const ctx = { data, catalog };
  const first = {};
  for (const [name, args] of calls(data.items, data.scans)) {
    const s = performance.now();
    await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, ctx);
    first[`${name} ${JSON.stringify(args)}`] = performance.now() - s;
  }
  process.stdout.write(JSON.stringify({ import: t1 - t0, load: t2 - t1, makeCatalog: t3 - t2, first }));
  process.exit(0);
}

// 1. cold starts
const cold = [];
for (let i = 0; i < RUNS; i++) {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--cold'], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  cold.push(JSON.parse(r.stdout));
}
console.log(`cold start (median of ${RUNS} fresh processes, ms)`);
for (const k of ['import', 'load', 'makeCatalog']) console.log(`  ${k.padEnd(44)} ${ms(median(cold.map((c) => c[k])))}`);
console.log(`  ${'load + makeCatalog'.padEnd(44)} ${ms(median(cold.map((c) => c.load + c.makeCatalog)))}`);
for (const k of Object.keys(cold[0].first)) console.log(`  first ${k.padEnd(38)} ${ms(median(cold.map((c) => c.first[k])))}`);

// 2. warm, over HTTP through serve.mjs
const PORT = 3900 + Math.floor(Math.random() * 90);
const srv = spawn(process.execPath, [join(ROOT, 'scripts', 'serve.mjs')], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => srv.stdout.on('data', (d) => { if (String(d).includes('http://')) ok(); }));
const url = `http://localhost:${PORT}/mcp`;
let id = 0;
async function rpc(method, params) {
  const s = performance.now();
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
  const body = await r.json();
  const t = performance.now() - s;
  if (body.id !== id) throw new Error(`wrong id ${body.id} for ${id}`);
  return { t, timing: r.headers.get('server-timing') || '' };
}
const app = (h) => { const m = /(?:^|,)\s*app;dur=([\d.]+)/.exec(h); return m ? Number(m[1]) : NaN; };
const { loadData } = await import(pathToFileURL(join(ROOT, 'lib', 'catalog.js')));
const d = loadData(join(ROOT, 'data'));
const reqs = [['initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bench', version: '1' } }], ['tools/list', {}],
  ...calls(d.items, d.scans).map(([name, args]) => ['tools/call', { name, arguments: args }])];
console.log(`\nHTTP on localhost via serve.mjs (first request, then median of ${REPEAT}; ms; app = Server-Timing app;dur)`);
const firstReq = await rpc('ping', {});
console.log(`  ${'first request (ping, loads data/)'.padEnd(44)} ${ms(firstReq.t)}${firstReq.timing ? `   [${firstReq.timing}]` : ''}`);
for (const [method, params] of reqs) {
  const label = method === 'tools/call' ? `${params.name} ${JSON.stringify(params.arguments)}` : method;
  const f = await rpc(method, params);
  const rest = [];
  for (let i = 0; i < REPEAT; i++) rest.push(await rpc(method, params));
  const a = median(rest.map((x) => app(x.timing)));
  console.log(`  ${label.padEnd(44)} first ${String(ms(f.t)).padEnd(7)} warm ${String(ms(median(rest.map((x) => x.t)))).padEnd(6)}${Number.isNaN(a) ? '' : ` app ${ms(app(f.timing))} -> ${ms(a)}`}`);
}
srv.kill();
