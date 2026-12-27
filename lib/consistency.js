// Install checks: do the registry entry, the package and the repo agree? AgentScout gives the install command from the
// official MCP Registry (only when the registry namespace is verified for the repo's owner), and the code check reads
// the repo on GitHub. Those are three places that can quietly disagree:
//   - the npm / PyPI package (or the bundle) says its source is another GitHub repo: the code you run may not be the
//     code that was checked;
//   - the README runs another package than the registry entry installs;
//   - the repo's own package.json / pyproject.toml / server.json names another package or registry entry, or another
//     version;
//   - for skills: a SKILL.md whose name is not its folder's name (the Agent Skills spec asks for the same name), and a
//     plugin marketplace that points to a folder that is not in the repo.
// Facts only, each with where it was seen. "pkg-repo-other" is medium, the others low; a "note" is a fact to know, not
// a flag. Nothing here runs or downloads a package: the package's public page on npm or PyPI is read once a week.
import { UA, clean, repoName } from './util.js';

export const INSTALL_RULES = {
  'pkg-repo-other': { title: 'Package source is another repo', why: 'The package the install command runs names a different GitHub repo as its source. The code you install may not be the code AgentScout checked.' },
  'readme-other-package': { title: 'README runs another package', why: 'The README tells you to run a different package than the registry entry installs. One of them is out of date, or one is not the project\'s own.' },
  'name-differs': { title: 'Repo names another package', why: 'The package file in the repo names a different package than the registry entry installs.' },
  'server-json-differs': { title: 'server.json names another entry', why: 'The repo\'s server.json (the file the MCP Registry is published from) names a different registry entry than the one the command comes from.' },
  'skill-name-folder': { title: 'Skill name and folder differ', why: 'A SKILL.md names itself differently from its folder. The Agent Skills spec asks for the same name; some agents skip or rename such a skill.' },
  'marketplace-missing': { title: 'Marketplace points to a missing folder', why: 'The plugin marketplace lists a plugin folder that is not in the repo, so that plugin cannot install as listed.' },
  'oci-other-owner': { title: 'Container image under another account', why: 'The registry entry runs a container image published under a different account than the repo\'s owner.' },
  'version-differs': { title: 'Versions differ', why: 'The repo and the registry give different versions. Often the registry is simply behind; the command pins the registry\'s version.' },
  'pkg-no-repo': { title: 'Package names no source repo', why: 'The package\'s page does not say where its source code is, so it cannot be matched to this repo.' },
};
const SEV = { 'pkg-repo-other': 'medium', 'version-differs': 'note', 'pkg-no-repo': 'note' };

// ---------------------------------------------------------------- names
const lc = (s) => String(s || '').toLowerCase();
/** PyPI names compare as PEP 503 does: case and runs of - _ . do not matter. */
export const pypiName = (s) => lc(s).replace(/[-_.]+/g, '-');
const same = (type, a, b) => (type === 'pypi' ? pypiName(a) === pypiName(b) : lc(a) === lc(b));
/** owner/name from the forms package pages use: git+https://github.com/o/n.git, git://, github:o/n, o/n, ssh. */
export function ghRepoOf(u) {
  const s = String(u || '').trim().replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/^ssh:\/\/git@github\.com[/:]/i, 'https://github.com/').replace(/^git@github\.com:/i, 'https://github.com/').replace(/^github:/i, 'https://github.com/');
  if (/^https?:\/\/(www\.)?github\.com\//i.test(s)) return repoName(s);
  return /^[\w.-]+\/[\w.-]+$/.test(s) ? repoName(s) : '';
}

// ---------------------------------------------------------------- what the repo says (from the files the check reads)
const ROOT_FILE = /^(package\.json|pyproject\.toml|server\.json|readme\.md)$/i;
const tomlName = (text, table) => {
  const lines = String(text).split(/\r?\n/); let inT = false; const out = {};
  for (const l of lines) {
    const h = l.match(/^\s*\[([^\]]+)\]\s*$/);
    if (h) { inT = h[1].trim() === table; continue; }
    if (!inT) continue;
    const m = l.match(/^\s*(name|version)\s*=\s*["']([^"']+)["']/);
    if (m && !out[m[1]]) out[m[1]] = m[2];
  }
  return out.name ? out : null;
};

/** The facts one file adds: { npm?: [{ name, version, private, workspaces, path }], pypi?: [...], server?: { name,
 *  version }, readme?: { npm, pypi }, skill?: { dir, name } }. */
export function factsOf(path, text) {
  const name = path.split('/').pop();
  const depth = path.split('/').length - 1;
  try {
    if (/^package\.json$/i.test(name) && depth <= 2) {
      const d = JSON.parse(text);
      if (d && typeof d.name === 'string') return { npm: [{ name: clean(d.name, 120), ...(d.version ? { version: clean(d.version, 40) } : {}), ...(d.private ? { private: true } : {}), ...(d.workspaces ? { workspaces: true } : {}), path }] };
    }
    if (/^pyproject\.toml$/i.test(name) && depth <= 2) {
      const p = tomlName(text, 'project') || tomlName(text, 'tool.poetry');
      if (p) return { pypi: [{ name: clean(p.name, 120), ...(p.version ? { version: clean(p.version, 40) } : {}), path }] };
    }
    if (/^server\.json$/i.test(name) && depth === 0) {
      const d = JSON.parse(text);
      if (d && typeof d.name === 'string') return { server: { name: clean(d.name, 200), ...(d.version ? { version: clean(d.version, 40) } : {}), packages: (Array.isArray(d.packages) ? d.packages : []).slice(0, 4).map((p) => clean(p?.identifier, 200)).filter(Boolean) } };
    }
  } catch { return {}; }
  if (/^readme\.md$/i.test(name) && depth === 0) { const r = readmePackages(text); return r.npm.length || r.pypi.length ? { readme: r } : {}; }
  if (/^skill\.md$/i.test(name) && depth > 0) {
    const m = String(text).replace(/^﻿/, '').match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
    const n = m && m[1].match(/^name\s*:\s*["']?([^"'\r\n#]+?)["']?\s*$/m);
    if (n) return { skill: { dir: path.split('/').slice(0, -1).join('/'), name: clean(n[1], 80) } };
  }
  return {};
}

// installers and tools a README runs that are not the server itself
const NOT_THE_SERVER = new Set(['@modelcontextprotocol/inspector', 'mcp-remote', '@smithery/cli', 'smithery', 'install-mcp', 'add-mcp', '@anthropic-ai/claude-code', 'skills', 'typescript', 'tsc', 'tsx', 'ts-node', 'playwright', '@playwright/test', 'prettier', 'eslint', 'vitest', 'jest', 'http-server', 'serve', 'degit', 'tiged', 'nodemon', 'rimraf', 'cross-env', 'concurrently', 'wrangler', 'vercel', 'supabase', 'shadcn', 'npm', 'pnpm', 'yarn', 'bun', 'node', 'mcp-inspector', '@modelcontextprotocol/create-server', 'uv', 'pip', 'pipx', 'poetry', 'hatch', 'pytest', 'build', 'twine', 'setuptools', 'wheel', 'mcp', 'fastmcp', 'requests', 'python-dotenv', 'mcp-proxy']);
const ok = (n) => n && !n.startsWith('-') && !/^create-|^\.|[/\\]$/.test(n.replace(/^@[\w.-]+\//, '')) && !NOT_THE_SERVER.has(lc(n)) && n.length <= 120;
const npmBare = (s) => s.replace(/^(@[\w.-]+\/[\w.-]+|[\w.-]+)@.*$/, '$1');
const pyBare = (s) => s.replace(/\[.*$/, '').replace(/[<>=!~;].*$/, '');

/** The packages a README's code runs: { npm: [names], pypi: [names] }. Only code (fenced blocks and `inline`), not prose. */
export function readmePackages(text) {
  const code = [...String(text || '').matchAll(/```[^\n]*\n([\s\S]*?)```|`([^`\n]+)`/g)].map((m) => m[1] ?? m[2]).join('\n');
  const npm = new Set(); const pypi = new Set();
  // a name followed by / : or + is a path, a URL or git+https, not a package
  const whole = (m) => !/^[/:+]/.test(code.charAt(m.index + m[0].length));
  for (const m of code.matchAll(/\b(?:npx|bunx|pnpm\s+dlx|yarn\s+dlx)\s+((?:(?:-y|--yes|-q|--quiet)\s+)*)(?:(?:-p|--package)[=\s]+)?((?:@[\w.-]+\/)?[\w.-]+(?:@[\w.^~<>=*-]+)?)/g)) { const n = npmBare(m[2]); if (ok(n) && whole(m)) npm.add(n); }
  for (const m of code.matchAll(/\bnpm\s+(?:i|install)\s+(?:-g|--global)\s+((?:@[\w.-]+\/)?[\w.-]+)/g)) { const n = npmBare(m[1]); if (ok(n) && whole(m)) npm.add(n); }
  for (const m of code.matchAll(/"command"\s*:\s*"(npx|bunx|uvx)"\s*,\s*"args"\s*:\s*\[([^\]]*)\]/g)) {
    const first = [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]).find((x) => !x.startsWith('-'));
    if (!first) continue;
    if (m[1] === 'uvx') { const n = pyBare(first); if (ok(n)) pypi.add(n); } else { const n = npmBare(first); if (ok(n)) npm.add(n); }
  }
  for (const m of code.matchAll(/\b(?:uvx|pipx\s+run)\s+(?:--from\s+(\S+)\s+)?([A-Za-z0-9][\w.\-[\],]*)/g)) {
    const from = m[1] ? m[1].replace(/^["']|["']$/g, '') : '';
    if (from && /^(git\+|https?:|\.|\/)/.test(from)) continue; // run from a git URL or a folder: not a package name
    if (!from && !whole(m)) continue;
    const n = pyBare(from || m[2]); if (ok(n)) pypi.add(n);
  }
  for (const m of code.matchAll(/\bpip3?\s+install\s+((?:(?:-U|--upgrade|--user|-q|--quiet)\s+)*)([A-Za-z0-9][\w.\-[\],]*(?:[<>=!~]=?[\w.*]+)?)/g)) { const n = pyBare(m[2]); if (ok(n) && whole(m)) pypi.add(n); }
  return { npm: [...npm].slice(0, 12), pypi: [...pypi].slice(0, 12) };
}

/** Merge per-file facts into the scan's `install` record; `tree` paths find marketplace folders that are missing. */
export function mergeFacts(list, { marketplace = null, tree = [] } = {}) {
  const out = {};
  for (const f of list) {
    if (f.npm) (out.npm ||= []).push(...f.npm);
    if (f.pypi) (out.pypi ||= []).push(...f.pypi);
    if (f.server) out.server = f.server;
    if (f.readme) out.readme = f.readme;
    if (f.skill) (out.skills ||= []).push(f.skill);
  }
  if (marketplace) {
    let d = null; try { d = JSON.parse(marketplace); } catch { /* not JSON: nothing to say */ }
    const dirs = new Set(); for (const p of tree) { const parts = p.split('/'); for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/')); }
    const missing = [];
    for (const p of Array.isArray(d?.plugins) ? d.plugins : []) {
      const src = typeof p?.source === 'string' ? p.source : '';
      if (!src.startsWith('./')) continue; // a GitHub source or a URL: another place
      const dir = src.replace(/^\.\/+/, '').replace(/\/+$/, '');
      if (dir && !dirs.has(dir)) missing.push({ plugin: clean(p.name, 80), source: clean(src, 120) });
    }
    if (missing.length) out.missing = missing.slice(0, 10);
  }
  if (out.npm) out.npm = out.npm.slice(0, 8);
  if (out.pypi) out.pypi = out.pypi.slice(0, 8);
  if (out.skills) out.skills = out.skills.slice(0, 40);
  return Object.keys(out).length ? out : null;
}

// ---------------------------------------------------------------- the package's own page (npm, PyPI), in the daily run

/** { repos: [owner/name], none?: true } from an npm version document or a PyPI JSON answer. */
export function sourcesOf(type, d) {
  if (!d || typeof d !== 'object') return null;
  const urls = [];
  if (type === 'npm') {
    const r = d.repository; urls.push(typeof r === 'string' ? r : r?.url);
    urls.push(d.homepage, typeof d.bugs === 'string' ? d.bugs : d.bugs?.url);
  } else if (type === 'pypi') {
    const i = d.info || {};
    urls.push(i.home_page, i.download_url, ...Object.values(i.project_urls || {}));
  }
  const repos = [...new Set(urls.map(ghRepoOf).filter(Boolean).map((x) => x.replace(/\/(issues|tree|blob)$/, '')))];
  // npm "repository" is the declared source; homepage and bugs only count when no repository is declared
  if (type === 'npm') { const decl = ghRepoOf(typeof d.repository === 'string' ? d.repository : d.repository?.url); if (decl) return { repos: [decl] }; }
  return repos.length ? { repos: repos.slice(0, 4) } : { repos: [], none: true };
}

const TTL = 7 * 864e5;
async function getJson(url, fetchImpl, timeout = 12000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeout);
  try { const r = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ac.signal }); return r.ok ? await r.json() : { httpStatus: r.status }; } catch { return null; } finally { clearTimeout(t); }
}

/** The declared source repos of each npm and PyPI package of a registry entry: { 'npm:id': { repos, none?, v, at } }.
 *  Kept a week, or until the registry lists another version. `resolve`: owner/name → its current full name on GitHub
 *  (a renamed or moved repo redirects), asked only when the package names another repo. */
export async function packageSources(entry, prev = {}, { fetchImpl = globalThis.fetch, now = Date.now(), resolve = async () => '' } = {}) {
  const out = {};
  for (const p of entry.packages || []) {
    if (p.t !== 'npm' && p.t !== 'pypi') continue;
    const key = `${p.t}:${p.id}`;
    const old = prev?.[key];
    if (old && old.v === (p.v || '') && now - Date.parse(old.at) < TTL) { out[key] = old; continue; }
    const ver = p.v && !/^latest$/i.test(p.v) ? p.v : '';
    const url = p.t === 'npm' ? `https://registry.npmjs.org/${p.id.startsWith('@') ? `@${encodeURIComponent(p.id.slice(1))}` : encodeURIComponent(p.id)}/${ver ? encodeURIComponent(ver) : 'latest'}`
      : `https://pypi.org/pypi/${encodeURIComponent(p.id)}/${ver ? `${encodeURIComponent(ver)}/` : ''}json`;
    const d = await getJson(url, fetchImpl);
    if (!d || d.httpStatus) { if (old) out[key] = old; continue; } // not answered today: keep what we had
    const s = sourcesOf(p.t, d);
    if (!s) continue;
    const self = lc(entry.repo);
    if (s.repos.length && !s.repos.some((r) => lc(r) === self)) {
      // a moved or renamed repo: GitHub answers for the old name with the new one
      const now2 = await Promise.all(s.repos.map((r) => resolve(r)));
      if (now2.some((r) => lc(r) === self)) s.moved = s.repos.filter((r, i) => lc(now2[i]) === self);
    }
    out[key] = { ...s, v: p.v || '', at: new Date(now).toISOString() };
  }
  return Object.keys(out).length ? out : null;
}

// ---------------------------------------------------------------- the checks

/** [{ r, s ('medium' | 'low' | 'note'), title, why, text, where? }] for one repo. `reg`: its trusted registry entry (with
 *  `src` from packageSources), `scan`: its code check (with `install` from mergeFacts). */
export function installChecks(item, reg, scan) {
  const out = [];
  const add = (r, text, where = '') => out.push({ r, s: SEV[r] || 'low', title: INSTALL_RULES[r].title, why: INSTALL_RULES[r].why, text, ...(where ? { where } : {}) });
  const f = scan?.install || {};
  const self = lc(item.repo);
  const [owner] = self.split('/');
  if (reg) {
    for (const p of reg.packages || []) {
      const src = reg.src?.[`${p.t}:${p.id}`];
      if (src && src.repos?.length && !src.repos.some((r) => lc(r) === self) && !src.moved?.length) add('pkg-repo-other', `The ${p.t === 'npm' ? 'npm' : 'PyPI'} package ${p.id}${src.v ? ` ${src.v}` : ''} names ${src.repos.map((r) => `github.com/${r}`).join(', ')} as its source, not this repo.`, p.t === 'npm' ? `npmjs.com/package/${p.id}` : `pypi.org/project/${p.id}`);
      else if (src?.none) add('pkg-no-repo', `The ${p.t === 'npm' ? 'npm' : 'PyPI'} package ${p.id} does not name a source repo.`, p.t === 'npm' ? `npmjs.com/package/${p.id}` : `pypi.org/project/${p.id}`);
      if (p.t === 'mcpb') { const r = ghRepoOf(String(p.id).replace(/\/releases\/.*$/, '')); if (r && lc(r) !== self) add('pkg-repo-other', `The bundle the registry installs comes from github.com/${r}, not this repo.`, clean(p.id, 120)); }
      if (p.t === 'oci') { const m = String(p.id).match(/^(?:ghcr\.io)\/([^/]+)\//i); if (m && lc(m[1]) !== owner) add('oci-other-owner', `The registry runs ${p.id}, an image under ghcr.io/${m[1]}, not ${owner}.`); }
      // the repo's own package file for this kind of package
      const files = p.t === 'npm' ? f.npm : p.t === 'pypi' ? f.pypi : null;
      if (files?.length) {
        const match = files.find((x) => same(p.t, x.name, p.id));
        const root = files.find((x) => !x.path.includes('/'));
        if (!match && root && !root.private && !root.workspaces) add('name-differs', `${root.path} names the package ${root.name}; the registry entry installs ${p.id}.`, root.path);
        if (match && match.version && p.v && match.version !== p.v && !/^latest$/i.test(p.v)) add('version-differs', `${match.path} says ${match.version}; the registry lists ${p.v} (the command pins ${p.v}).`, match.path);
      }
      // the README's commands
      const said = p.t === 'npm' ? f.readme?.npm : p.t === 'pypi' ? f.readme?.pypi : null;
      if (said?.length && !said.some((n) => same(p.t, n, p.id))) add('readme-other-package', `The README runs ${said.slice(0, 3).join(', ')}; the registry entry installs ${p.id}.`, 'README.md');
    }
    if (f.server?.name && reg.name && lc(f.server.name) !== lc(reg.name)) add('server-json-differs', `server.json in the repo is ${f.server.name}; the command comes from the registry entry ${reg.name}.`, 'server.json');
    else if (f.server?.version && reg.version && f.server.version !== reg.version) add('version-differs', `server.json in the repo says ${f.server.version}; the registry lists ${reg.version}.`, 'server.json');
  }
  for (const s of f.skills || []) {
    const folder = s.dir.split('/').pop();
    if (folder && lc(s.name) !== lc(folder)) add('skill-name-folder', `${s.dir}/SKILL.md is named "${s.name}", its folder "${folder}".`, `${s.dir}/SKILL.md`);
    if (out.filter((x) => x.r === 'skill-name-folder').length >= 5) break;
  }
  for (const m of f.missing || []) add('marketplace-missing', `.claude-plugin/marketplace.json lists the plugin ${m.plugin || '(no name)'} at ${m.source}, which is not in the repo.`, '.claude-plugin/marketplace.json');
  const order = { medium: 0, low: 1, note: 2 };
  return out.sort((a, b) => order[a.s] - order[b.s]);
}

/** The worst level of a list of install checks: 'medium', 'low' or ''. Notes do not count. */
export const installLevel = (list) => (list.some((x) => x.s === 'medium') ? 'medium' : list.some((x) => x.s === 'low') ? 'low' : '');
export const isRootFile = (p) => ROOT_FILE.test(p) && !p.includes('/');
