// Tool change watch: the tool list of a hosted MCP server is what a model reads, and a server can change it after you
// installed it (a "rug pull": a harmless description today, new instructions next week). Each day the probe keeps a
// short hash of everything a model reads about each tool (name, title, description, input schema, hints); this file
// compares today's hashes with the last ones and keeps the last 10 changes, with what a changed description said before.
import { createHash } from 'node:crypto';

export const MAX_CHANGES = 10;
const MAX_NAMES = 20; // per kind of change in one entry
const MAX_WAS = 5; // changed tools whose old description is kept

/** 16 hex characters over everything a model reads about one tool, as the server gave it. */
export function toolHash(t) {
  const x = t && typeof t === 'object' ? t : {};
  return createHash('sha256').update(JSON.stringify([x.name ?? '', x.title ?? '', x.description ?? '', x.inputSchema ?? null, x.annotations ?? null])).digest('hex').slice(0, 16);
}

/** { added, removed, changed } tool names between two { name: hash } maps. */
export function diffTools(before, after) {
  const a = before || {}; const b = after || {};
  const added = Object.keys(b).filter((n) => !(n in a)).sort();
  const removed = Object.keys(a).filter((n) => !(n in b)).sort();
  const changed = Object.keys(b).filter((n) => n in a && a[n] !== b[n]).sort();
  return { added, removed, changed };
}

/** Today's probe result `cur` with `since` (the day hashes were first kept) and `changes` (newest first) carried over
 *  from yesterday's `prev`. A first list, or one from before hashes were kept, is only a starting point: no change. */
export function trackChanges(prev, cur) {
  if (!cur?.ok) return cur;
  const old = prev?.ok && prev.hashes ? prev : null;
  const keep = Array.isArray(prev?.changes) ? prev.changes.slice(0, MAX_CHANGES) : [];
  if (!old || !cur.hashes) return { ...cur, since: old?.since || cur.at, ...(keep.length ? { changes: keep } : {}) };
  const d = diffTools(old.hashes, cur.hashes);
  if (!d.added.length && !d.removed.length && !d.changed.length) return { ...cur, since: old.since || old.at, ...(keep.length ? { changes: keep } : {}) };
  const oldDesc = new Map((old.tools || []).map((t) => [t.name, t.desc || '']));
  const newDesc = new Map((cur.tools || []).map((t) => [t.name, t.desc || '']));
  const was = d.changed.filter((n) => oldDesc.has(n) && newDesc.has(n) && oldDesc.get(n) !== newDesc.get(n)).slice(0, MAX_WAS).map((n) => ({ name: n, desc: oldDesc.get(n).slice(0, 400) }));
  // tools added or changed today that the checks now flag (rules.js, scanToolText)
  const touched = new Set([...d.added, ...d.changed]);
  const flagged = [...new Set((cur.findings || []).map((f) => String(f.f || '').replace(/^tool:/, '')).filter((n) => touched.has(n)))].slice(0, MAX_NAMES);
  const entry = {
    at: cur.at, from: old.at,
    ...(d.added.length ? { added: d.added.slice(0, MAX_NAMES) } : {}),
    ...(d.removed.length ? { removed: d.removed.slice(0, MAX_NAMES) } : {}),
    ...(d.changed.length ? { changed: d.changed.slice(0, MAX_NAMES) } : {}),
    ...(was.length ? { was } : {}),
    ...(flagged.length ? { flagged } : {}),
    ...(old.server?.version && cur.server?.version && old.server.version !== cur.server.version ? { version: [old.server.version, cur.server.version] } : {}),
  };
  return { ...cur, since: old.since || old.at, changes: [entry, ...keep].slice(0, MAX_CHANGES) };
}

/** One line for a change: "2 added (a, b), 1 changed (c)". */
export function changeText(c) {
  const part = (list, word) => (list?.length ? `${list.length} ${word} (${list.join(', ')})` : '');
  return [part(c.added, 'added'), part(c.removed, 'removed'), part(c.changed, 'changed')].filter(Boolean).join(', ');
}
