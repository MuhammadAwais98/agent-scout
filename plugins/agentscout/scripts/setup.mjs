#!/usr/bin/env node
// Lists what is installed in this Claude Code setup, for the AgentScout skills audit-my-setup and review-plugin-hooks.
//   node setup.mjs installed   MCP servers, plugins, marketplaces and skills: names, repos, package names, hosts
//   node setup.mjs hooks       the hooks in the settings files and in installed plugins
// Read only and offline: it opens a few config files, lists a few folders, prints JSON and writes nothing.
// It prints names only. It never prints env values, headers, args that carry values, or the rest of any file; from a
// settings file it reads only the hooks, enabledPlugins and extraKnownMarketplaces keys.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative, resolve, sep } from 'node:path';

const HOME = homedir();
const CWD = process.cwd();
const CLAUDE = join(HOME, '.claude');
const PLUGINS = process.env.CLAUDE_CODE_PLUGIN_CACHE_DIR || join(CLAUDE, 'plugins');
const SETTINGS = [
  ['user', join(CLAUDE, 'settings.json')],
  ['project', join(CWD, '.claude', 'settings.json')],
  ['local', join(CWD, '.claude', 'settings.local.json')],
];

const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const dirs = (p) => { try { return readdirSync(p).filter((n) => !n.startsWith('.') && isDir(join(p, n))); } catch { return []; } };
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const home = (p) => (p.startsWith(HOME) ? `~${p.slice(HOME.length)}`.split(sep).join('/') : p.split(sep).join('/'));

// ---- what may be printed
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
const GITHUB = /github\.com[/:]([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:[/#?\s"'`]|$)/i;
const PKG = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(@[a-z0-9._^~-]+)?$/i;
const IMAGE = /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)+(:[A-Za-z0-9._-]+)?$|^[a-z0-9][a-z0-9._-]*:[A-Za-z0-9._-]+$/;
const TOKENISH = /^[A-Za-z0-9_+/=-]{24,}$|^(sk-|ghp_|gho_|ghs_|github_pat_|xox[abprs]-|AKIA|AIza|glpat-)/;
const VALUE_FLAG = /key|token|secret|pass|auth|cred|cookie|session|bearer/i;
const repoOf = (s) => { const m = String(s || '').match(GITHUB); return m && REPO.test(`${m[1]}/${m[2]}`) ? `${m[1]}/${m[2]}` : null; };
const hostOf = (s) => { try { return new URL(s).hostname; } catch { return null; } };
const RUNNERS = new Set(['npx', 'bunx', 'pnpm', 'dlx', 'yarn', 'uvx', 'uv', 'pipx', 'docker', 'podman', 'deno', 'run', 'tool', 'exec']);

/** One MCP server entry, reduced to what can be checked. */
function server(name, s, scope) {
  const out = { name, scope, type: s.type || (s.url ? 'http' : 'stdio') };
  if (s.url) { out.host = hostOf(s.url); const r = repoOf(s.url); if (r) out.repo = r; return out; }
  const cmd = basename(String(s.command || '')).replace(/\.(exe|cmd|bat)$/i, '');
  out.runs = cmd || null;
  const args = Array.isArray(s.args) ? s.args.map(String) : [];
  const packages = new Set(); const hosts = new Set(); let repo = null; let skip = false;
  for (const a of args) {
    if (skip) { skip = false; continue; }
    if (a.startsWith('-')) { if (VALUE_FLAG.test(a) && !a.includes('=')) skip = true; continue; }
    const r = repoOf(a); if (r) { repo = repo || r; continue; }
    if (/^https?:\/\//i.test(a)) { const h = hostOf(a); if (h) hosts.add(h); continue; }
    if (TOKENISH.test(a) || a.includes('=') || RUNNERS.has(a)) continue;
    if (/^(docker|podman)$/.test(cmd) ? IMAGE.test(a) || PKG.test(a) : PKG.test(a) && !/\.(m?js|cjs|ts|py|sh|exe|jar)$/i.test(a)) packages.add(a);
  }
  if (repo) out.repo = repo;
  if (packages.size) out.packages = [...packages].slice(0, 4);
  if (hosts.size) out.hosts = [...hosts].slice(0, 4);
  if (!repo && !packages.size && !hosts.size) out.note = 'a local command: no repo or package to check';
  return out;
}

/** The repo a marketplace source points to: { repo } or { host } or { local: true }. */
function sourceOf(src) {
  const s = obj(src);
  if (s.source === 'github' && REPO.test(String(s.repo || ''))) return { repo: s.repo };
  if (s.source === 'directory' || s.source === 'file') return { local: true };
  const url = s.url || s.repo || '';
  const r = repoOf(url); if (r) return { repo: r };
  const h = hostOf(url); return h ? { host: h } : {};
}

function marketplaces() {
  const out = new Map();
  for (const [name, m] of Object.entries(obj(readJson(join(PLUGINS, 'known_marketplaces.json'))))) out.set(name, { name, ...sourceOf(obj(m).source), dir: obj(m).installLocation || join(PLUGINS, 'marketplaces', name) });
  for (const [scope, f] of SETTINGS) {
    for (const [name, m] of Object.entries(obj(obj(readJson(f)).extraKnownMarketplaces))) if (!out.has(name)) out.set(name, { name, ...sourceOf(obj(m).source), declaredIn: scope, dir: join(PLUGINS, 'marketplaces', name) });
  }
  return out;
}

/** The repo to check for a plugin: its own GitHub source, or the marketplace's repo for a plugin in a folder of it. */
function pluginRepo(name, mk) {
  if (!mk) return {};
  const list = obj(readJson(join(String(mk.dir || ''), '.claude-plugin', 'marketplace.json'))).plugins;
  const entry = Array.isArray(list) ? list.find((p) => obj(p).name === name) : null;
  if (entry && typeof entry.source === 'object') { const s = sourceOf(entry.source); if (s.repo) return { repo: s.repo }; const sub = repoOf(entry.source.url); if (sub) return { repo: sub }; }
  if (entry && typeof entry.source === 'string' && mk.repo) return { repo: mk.repo, inFolder: entry.source };
  return mk.repo ? { repo: mk.repo } : {};
}

function installedPlugins() {
  const ids = new Map(); // id -> { enabled: { scope: bool }, paths: [] }
  const get = (id) => { if (!ids.has(id)) ids.set(id, { enabled: {}, paths: [] }); return ids.get(id); };
  for (const [scope, f] of SETTINGS) for (const [id, on] of Object.entries(obj(obj(readJson(f)).enabledPlugins))) get(id).enabled[scope] = on === true;
  const rec = obj(readJson(join(PLUGINS, 'installed_plugins.json')));
  const all = obj(rec.plugins && typeof rec.plugins === 'object' ? rec.plugins : rec);
  for (const [id, v] of Object.entries(all)) {
    if (!id.includes('@')) continue;
    for (const x of Array.isArray(v) ? v : [v]) if (obj(x).installPath) get(id).paths.push(String(x.installPath));
  }
  // a cache folder with no install record: cache/<marketplace>/<plugin>/<version>/
  for (const mk of dirs(join(PLUGINS, 'cache'))) for (const p of dirs(join(PLUGINS, 'cache', mk))) {
    const e = get(`${p}@${mk}`);
    if (!e.paths.length) for (const v of dirs(join(PLUGINS, 'cache', mk, p))) e.paths.push(join(PLUGINS, 'cache', mk, p, v));
  }
  return ids;
}

function installed() {
  const servers = [];
  const add = (map, scope) => { for (const [n, s] of Object.entries(obj(map))) servers.push(server(n, obj(s), scope)); };
  add(obj(readJson(join(CWD, '.mcp.json'))).mcpServers, 'project (.mcp.json)');
  const cj = obj(readJson(join(HOME, '.claude.json')));
  add(cj.mcpServers, 'user (~/.claude.json)');
  const norm = (p) => resolve(p).split(sep).join('/').replace(/\/+$/, '').toLowerCase();
  for (const [p, v] of Object.entries(obj(cj.projects))) if (norm(p) === norm(CWD)) add(obj(v).mcpServers, 'local (~/.claude.json, this project)');
  const mks = marketplaces();
  const plugins = [...installedPlugins()].map(([id, e]) => {
    const [name, mk] = [id.slice(0, id.lastIndexOf('@')), id.slice(id.lastIndexOf('@') + 1)];
    return { id, enabled: e.enabled, ...pluginRepo(name, mks.get(mk)), ...(mks.get(mk)?.local ? { note: 'from a local marketplace: no repo to check' } : {}) };
  });
  const skills = [];
  for (const [scope, d] of [['user (~/.claude/skills)', join(CLAUDE, 'skills')], ['project (.claude/skills)', join(CWD, '.claude', 'skills')]]) {
    for (const n of dirs(d)) {
      let repo = null;
      try { repo = repoOf(readFileSync(join(d, n, '.git', 'config'), 'utf8')); } catch { /* not a git checkout */ }
      skills.push({ name: n, scope, hasSkillMd: existsSync(join(d, n, 'SKILL.md')), ...(repo ? { repo } : { note: 'no git remote: find its repo by name, or it cannot be checked' }) });
    }
  }
  return { servers, plugins, marketplaces: [...mks.values()].map(({ dir, ...m }) => m), skills };
}

// ---- hooks
const LONG = /[A-Za-z0-9_+/=-]{32,}/g;
const ASSIGN = /\b([A-Za-z_]*(key|token|secret|pass|auth)[A-Za-z_]*)(\s*[=:]\s*|\s+)("[^"]*"|'[^']*'|\S+)/gi;
const hide = (s) => String(s || '').replace(ASSIGN, '$1$3[hidden]').replace(LONG, (m) => (m.includes('/') ? m : '[hidden]')).slice(0, 400);

function hookList(hooks, where, extra = {}) {
  const out = [];
  for (const [event, groups] of Object.entries(obj(hooks))) {
    for (const g of Array.isArray(groups) ? groups : []) {
      for (const h of Array.isArray(obj(g).hooks) ? g.hooks : []) {
        const x = obj(h);
        out.push({ ...extra, file: where, event, ...(g.matcher ? { matcher: String(g.matcher) } : {}), type: x.type || 'command', ...(x.command ? { command: hide(x.command) } : {}), ...(Array.isArray(x.args) ? { args: x.args.map(hide) } : {}), ...(x.url ? { url: hostOf(x.url) || '' } : {}), ...(x.prompt ? { prompt: String(x.prompt).slice(0, 300) } : {}), ...(x.async ? { async: true } : {}) });
      }
    }
  }
  return out;
}

function hooks() {
  const out = [];
  for (const [scope, f] of SETTINGS) out.push(...hookList(obj(readJson(f)).hooks, `${home(f)} (${scope})`));
  const mks = marketplaces();
  for (const [id, e] of installedPlugins()) {
    const root = e.paths.find((p) => isDir(p));
    if (!root) continue;
    const name = id.slice(0, id.lastIndexOf('@'));
    const info = { plugin: id, ...pluginRepo(name, mks.get(id.slice(id.lastIndexOf('@') + 1))) };
    const files = [join(root, 'hooks', 'hooks.json')];
    const manifest = obj(readJson(join(root, '.claude-plugin', 'plugin.json')));
    for (const h of [manifest.hooks].flat()) {
      if (typeof h === 'string') { const p = resolve(root, h); if (p.startsWith(resolve(root) + sep)) files.push(p); } else if (h && typeof h === 'object') out.push(...hookList(h, `${home(root)}/.claude-plugin/plugin.json`, info));
    }
    for (const f of [...new Set(files)]) if (existsSync(f)) out.push(...hookList(obj(readJson(f)).hooks, `${home(root)}/${relative(root, f).split(sep).join('/')}`, info));
  }
  return { total: out.length, hooks: out, note: 'Long values and values after key, token, secret, pass or auth are shown as [hidden].' };
}

const mode = process.argv[2];
if (mode === 'installed') console.log(JSON.stringify(installed(), null, 1));
else if (mode === 'hooks') console.log(JSON.stringify(hooks(), null, 1));
else { console.error('usage: node setup.mjs installed|hooks'); process.exit(2); }
