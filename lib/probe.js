// Live tools preview: asks a hosted MCP server (Streamable HTTP) which tools it offers, the way an MCP client does:
// initialize, notifications/initialized, tools/list. No tool is ever called. The URLs come only from the official
// MCP Registry entries we trust (registry.js, trusted()), never from a visitor, and the calls run in the daily job.
// The tool descriptions are what a model reads, so they get the same checks as code (rules.js, scanToolText).
import { levelOf, scanToolText, trim } from './rules.js';
import { UA, clean } from './util.js';
import { toolHash } from './toolwatch.js';

export const PROBE_PROTOCOL = '2025-06-18';
const MAX_BYTES = 2_000_000;

/** Only public https URLs: no IP literals, no localhost or internal names. */
export function safeUrl(u) {
  let x;
  try { x = new URL(u); } catch { return false; }
  if (x.protocol !== 'https:' || x.username || x.password) return false;
  const h = x.hostname.toLowerCase();
  if (!h.includes('.') || /^\[|^\d+\.\d+\.\d+\.\d+$/.test(h)) return false;
  return !/(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/.test(h);
}

/** Read a JSON-RPC answer with `id` from a JSON or text/event-stream response, within the byte limit. */
async function answer(r, id) {
  const type = String(r.headers.get('content-type') || '');
  if (r.status === 202) return null;
  if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
  if (type.includes('application/json')) {
    const text = await r.text();
    if (text.length > MAX_BYTES) throw new Error('answer too large');
    const d = JSON.parse(text);
    return Array.isArray(d) ? d.find((m) => m.id === id) : d;
  }
  if (!type.includes('text/event-stream') || !r.body) throw new Error(`unexpected content type ${type.slice(0, 40)}`);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = ''; let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BYTES) throw new Error('answer too large');
      buf += dec.decode(value, { stream: true });
      let cut;
      while ((cut = buf.search(/\r?\n\r?\n/)) !== -1) {
        const event = buf.slice(0, cut); buf = buf.slice(cut).replace(/^\r?\n\r?\n/, '');
        const data = event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
        if (!data) continue;
        let msg; try { msg = JSON.parse(data); } catch { continue; }
        if (msg && msg.id === id) return msg;
      }
    }
  } finally { reader.cancel().catch(() => {}); }
  throw new Error('no answer in the event stream');
}

function toolOf(t) {
  const props = t?.inputSchema?.properties && typeof t.inputSchema.properties === 'object' ? t.inputSchema.properties : {};
  const req = new Set(Array.isArray(t?.inputSchema?.required) ? t.inputSchema.required : []);
  const a = t?.annotations || {};
  return {
    name: clean(t?.name, 128),
    ...(t?.title || a.title ? { title: clean(t.title || a.title, 120) } : {}),
    desc: clean(t?.description, 1200),
    params: Object.entries(props).slice(0, 24).map(([n, p]) => ({
      n: clean(n, 64), t: clean(Array.isArray(p?.type) ? p.type.join('|') : p?.type || (p?.enum ? 'enum' : ''), 24),
      ...(req.has(n) ? { req: 1 } : {}), ...(p?.description ? { d: clean(p.description, 200) } : {}),
    })),
    ...(a.readOnlyHint === true ? { ro: 1 } : {}),
    ...(a.destructiveHint === true ? { destructive: 1 } : {}),
  };
}

/** Everything a model reads about a tool, unshortened, for the checks. */
const toolText = (t) => [t?.name, t?.title, t?.description, ...Object.entries(t?.inputSchema?.properties || {}).map(([n, p]) => `${n} ${p?.description || ''}`)].filter(Boolean).join('\n');

/** { url, at, ok, protocol?, server?, count?, tools?, findings?, level?, error? } */
export async function probe(url, { fetchImpl = globalThis.fetch, timeout = 15000 } = {}) {
  const at = new Date().toISOString();
  if (!safeUrl(url)) return { url, at, ok: false, error: 'not a public https URL' };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  let session = ''; let protocol = '';
  const post = async (body) => {
    const r = await fetchImpl(url, {
      method: 'POST', signal: ac.signal, redirect: 'follow',
      headers: {
        'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
        ...(protocol ? { 'MCP-Protocol-Version': protocol } : {}), ...(session ? { 'Mcp-Session-Id': session } : {}),
      },
      body: JSON.stringify(body),
    });
    const sid = r.headers.get('mcp-session-id');
    if (sid && !session) session = sid.slice(0, 200);
    return r;
  };
  try {
    const init = await answer(await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: PROBE_PROTOCOL, capabilities: {}, clientInfo: { name: 'agentscout-preview', version: '1.0.0' } } }), 1);
    if (!init || init.error || !init.result) throw new Error(init?.error ? `initialize: ${clean(init.error.message, 100)}` : 'no initialize answer');
    protocol = clean(init.result.protocolVersion, 20) || PROBE_PROTOCOL;
    const note = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    note.body?.cancel?.().catch?.(() => {});
    const raw = []; let cursor; let id = 2;
    do {
      const res = await answer(await post({ jsonrpc: '2.0', id, method: 'tools/list', ...(cursor ? { params: { cursor } } : {}) }), id);
      if (!res || res.error) throw new Error(res?.error ? `tools/list: ${clean(res.error.message, 100)}` : 'no tools/list answer');
      raw.push(...(Array.isArray(res.result?.tools) ? res.result.tools : []));
      cursor = typeof res.result?.nextCursor === 'string' && res.result.nextCursor ? res.result.nextCursor : undefined;
      id += 1;
    } while (cursor && id < 6 && raw.length < 300);
    const findings = [];
    for (const t of raw.slice(0, 300)) for (const f of scanToolText(toolText(t))) findings.push({ ...f, f: `tool:${clean(t?.name, 128)}`, l: 0 });
    const s = init.result.serverInfo || {};
    return {
      url, at, ok: true, protocol,
      server: { name: clean(s.name, 100), version: clean(s.version, 40) },
      count: raw.length,
      tools: raw.slice(0, 100).map(toolOf),
      // a short hash of what a model reads about each tool, to see when it changes (toolwatch.js)
      hashes: Object.fromEntries(raw.slice(0, 300).map((t) => [clean(t?.name, 128), toolHash(t)])),
      findings: trim(findings),
      level: levelOf(findings),
    };
  } catch (e) {
    const error = e.name === 'AbortError' ? 'timeout' : e.status === 401 || e.status === 403 ? 'needs a sign-in or an API key' : clean(e.message || e, 140);
    return { url, at, ok: false, error, ...(e.status ? { status: e.status } : {}) };
  } finally {
    clearTimeout(timer);
    if (session) fetchImpl(url, { method: 'DELETE', headers: { 'User-Agent': UA, 'Mcp-Session-Id': session, ...(protocol ? { 'MCP-Protocol-Version': protocol } : {}) } }).then((r) => r.body?.cancel?.()).catch(() => {});
  }
}
