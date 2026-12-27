// POST /mcp: the AgentScout MCP server (Streamable HTTP, stateless). vercel.json rewrites /mcp to this function.
//   claude mcp add --transport http agentscout https://scout.solutionwing.pk/mcp
// GET from a browser goes to the page that explains how to connect; GET for a server-sent stream is 405, as the
// spec allows for servers that do not offer one. Read-only and public, so any origin may call it (CORS open).
import { handleBody } from '../lib/mcp.js';
import { performance } from 'node:perf_hooks';
import { stats } from '../lib/rpccache.js';
import { context, readJson, send, serverTiming } from '../lib/server.js';

export const config = { maxDuration: 30 };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version, Server-Timing',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
};

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return send(res, 204, null, CORS);
  if (req.method === 'GET') {
    if (String(req.headers.accept || '').includes('text/html')) return send(res, 302, null, { ...CORS, Location: '/connect/' });
    return send(res, 405, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'This server answers POST only (no server-sent stream).' } }, { ...CORS, Allow: 'POST, OPTIONS' });
  }
  if (req.method !== 'POST') return send(res, 405, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Method not allowed.' } }, { ...CORS, Allow: 'POST, OPTIONS' });
  let body;
  try { body = await readJson(req); } catch (e) {
    return send(res, e.status || 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, CORS);
  }
  const start = performance.now();
  const hits = stats.hits; const misses = stats.misses;
  const out = await handleBody(body, context());
  const cache = stats.hits > hits ? (stats.misses > misses ? 'mixed' : 'hit') : stats.misses > misses ? 'miss' : '';
  return send(res, out.status, out.body, { ...CORS, 'Server-Timing': serverTiming(start, cache && `cache;desc=${cache}`) });
}
