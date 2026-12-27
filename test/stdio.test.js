import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TOOLS } from '../lib/mcp.js';

const BIN = fileURLToPath(new URL('../bin/stdio.mjs', import.meta.url));

test('stdio: initialize, a notification, tools/list and a tool call, one answer per line', async () => {
  const p = spawn(process.execPath, [BIN], { cwd: '/', stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  const msgs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'trending', arguments: { limit: 1 } } },
  ];
  p.stdin.end(`${msgs.map((m) => JSON.stringify(m)).join('\n')}\nnot json\n`);
  const code = await new Promise((r) => p.on('close', r));
  assert.equal(code, 0);
  const lines = out.trim().split('\n').map((l) => JSON.parse(l));
  const byId = Object.fromEntries(lines.map((l) => [l.id, l]));
  assert.equal(lines.length, 4); // no answer to the notification
  assert.equal(byId[1].result.serverInfo.name, 'agentscout');
  assert.equal(byId[2].result.tools.length, TOOLS.length);
  assert.ok(!byId[3].result.isError);
  assert.equal(byId.null.error.code, -32700);
});
