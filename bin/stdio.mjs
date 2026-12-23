#!/usr/bin/env node
// AgentScout over stdio, for clients that start a local process instead of calling https://scout.solutionwing.pk/mcp.
// Same tools and the same data/ as the hosted server, read from this copy of the repo (git pull to refresh it).
//   claude mcp add --transport stdio agentscout -- node /path/to/agent-scout/bin/stdio.mjs
// One JSON-RPC message (or batch) per line on stdin, one answer per line on stdout. Logs go to stderr only.
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { handleBody } from '../lib/mcp.js';
import { context } from '../lib/server.js';

const ctx = context(join(dirname(fileURLToPath(import.meta.url)), '..', 'data'));
const write = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
console.error(`agentscout: ${ctx.data.items.length} repos loaded, data from ${ctx.data.meta.updated || 'unknown date'}`);

let pending = 0;
let closed = false;
const done = () => { if (closed && !pending) process.exit(0); };

createInterface({ input: process.stdin, crlfDelay: Infinity })
  .on('line', async (line) => {
    if (!line.trim()) return;
    pending++;
    try {
      let body;
      try { body = JSON.parse(line); } catch { return write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
      const out = await handleBody(body, ctx);
      if (out.body) write(out.body);
    } catch (e) {
      console.error('agentscout:', e?.stack || e);
    } finally { pending--; done(); }
  })
  .on('close', () => { closed = true; done(); });
