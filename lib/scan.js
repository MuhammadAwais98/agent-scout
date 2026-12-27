// Scans one repo: lists its files (one GitHub API call), reads the ones that matter (raw files, not counted against
// the API limit) and runs the checks in rules.js. Also notes how a skill repo is installed (where its SKILL.md files
// are, and whether it is a Claude Code plugin marketplace).
import { hookFindings, hooksIn, isHookFile, levelOf, scanFile, trim } from './rules.js';
import { pool } from './util.js';
import { factsOf, mergeFacts } from './consistency.js';

// 6: hooks, allowed-tools, scripts/ and the "works with" files; 7: what the repo says about installing it
// (package names and versions, server.json, the README's commands, skill names, marketplace folders: consistency.js)
export const SCAN_VERSION = 7;
const MAX_HOOK_FILES = 8; // of the 30 files: a marketplace can hold many plugins
const MAX_EXTRA = 6; // files a hook names (a script it runs, a hooks file plugin.json points to), read on top of the 30
const SKIP_DIR = /(^|\/)(node_modules|dist|build|out|vendor|third[_-]party|\.git|__pycache__|coverage|\.next|\.nuxt|target|site-packages|venv|\.venv|env|bower_components|\.yarn|public\/assets|static\/vendor)\//i;
const SKIP_FILE = /(\.min\.js|\.bundle\.js|\.map|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|uv\.lock|Cargo\.lock|go\.sum|\.d\.ts)$/i;
const TEXT = /\.(m?js|cjs|ts|tsx|jsx|py|go|rs|rb|sh|bash|zsh|ps1|java|kt|cs|php|swift|lua|md|mdx|txt|markdown|json|toml|ya?ml|cfg)$/i;
const MAX_FILE = 400_000;

/** The files worth reading, most important first, within `max` files and `budget` bytes. */
export function pickFiles(tree, kind, { max = 30, budget = 1_500_000 } = {}) {
  const blobs = (tree || []).filter((e) => e.type === 'blob' && e.size <= MAX_FILE && TEXT.test(e.path) && !SKIP_DIR.test(e.path) && !SKIP_FILE.test(e.path));
  const skillDirs = new Set(blobs.filter((e) => /(^|\/)SKILL\.md$/i.test(e.path)).map((e) => e.path.replace(/\/?SKILL\.md$/i, '')));
  const depth = (p) => p.split('/').length - 1;
  const inSkill = (p) => [...skillDirs].some((d) => (d ? p.startsWith(`${d}/`) : true));
  const score = (e) => {
    const p = e.path; const name = p.split('/').pop().toLowerCase();
    if (isHookFile(p)) return -1; // hooks run by themselves: read them first
    if (/^skill\.md$/i.test(name)) return 0;
    if (/^(package\.json|pyproject\.toml|setup\.py|server\.json|manifest\.json|plugin\.json|marketplace\.json|smithery\.yaml)$/.test(name) && depth(p) <= 2) return 1;
    if (/^readme\.md$/.test(name) && depth(p) === 0) return 2;
    if (/\.(md|mdx|txt|markdown)$/i.test(name)) return kind === 'skill' && inSkill(p) ? 3 : 9;
    if (/\.(json|toml|ya?ml|cfg)$/i.test(name)) return 9;
    let s = 4 + depth(p) * 0.5;
    if (/^(index|server|main|cli|app|tools?|mcp|handler|__main__|__init__|run|install|setup)\.[a-z]+$/.test(name)) s -= 1;
    if (/(^|\/)(src|lib|server|scripts|skills|tools|bin|cmd|app)\//.test(p)) s -= 0.5;
    if (/\.(sh|bash|ps1)$/i.test(name)) s -= 0.5;
    return s;
  };
  const sorted = blobs.map((e) => [score(e), e]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0] || a[1].size - b[1].size).map(([, e]) => e);
  const out = []; let bytes = 0; let hookFiles = 0;
  for (const e of sorted) {
    if (out.length >= max) break;
    if (bytes + e.size > budget) continue;
    if (isHookFile(e.path) && ++hookFiles > MAX_HOOK_FILES) continue;
    out.push(e); bytes += e.size;
  }
  // the files a skill ships in its scripts/ folder, from the file list (any type, read or not)
  const scriptDirs = [...skillDirs].map((d) => `${d ? `${d}/` : ''}scripts/`);
  const scripts = (tree || []).filter((e) => e.type === 'blob' && !SKIP_DIR.test(e.path) && scriptDirs.some((d) => e.path.startsWith(d))).length;
  return {
    files: out,
    bytes,
    scripts,
    skillPaths: [...skillDirs].sort((a, b) => depth(a) - depth(b) || a.localeCompare(b)).slice(0, 40),
    marketplace: blobs.some((e) => /^\.claude-plugin\/marketplace\.json$/.test(e.path)),
    plugin: blobs.some((e) => /^\.claude-plugin\/plugin\.json$/.test(e.path)),
    serverJson: blobs.some((e) => /^server\.json$/.test(e.path)),
    agents: agentFiles(tree),
  };
}

// The files that show which agents a repo is made for: the first path seen for each (see catalog.js worksWith).
const AGENT_FILES = [
  ['claude-code', /^(.*\/)?\.claude-plugin\/|^\.claude\/skills\//],
  ['codex', /^AGENTS\.md$|^\.codex(-plugin)?\//],
  ['cursor', /^\.cursor(-plugin)?\/|^\.cursorrules$/],
  ['gemini-cli', /^(.*\/)?gemini-extension\.json$/],
];
/** { agent: path } from the repo's file list; free, the list is read anyway. */
export function agentFiles(tree) {
  const out = {};
  for (const e of tree || []) {
    if (e.type !== 'blob' || SKIP_DIR.test(e.path) || e.path.split('/').length > 4) continue;
    for (const [id, re] of AGENT_FILES) if (!out[id] && re.test(e.path)) out[id] = e.path;
  }
  return out;
}

/** Scan `item` ({ repo, kind, branch }). Returns the scan result, or null when the file list could not be read.
 *  `at`: a commit sha to read instead of the default branch (the commit an npm package was built from). */
export async function scanRepo(gh, item, { concurrency = 6, at = '' } = {}) {
  const fixed = /^[0-9a-f]{40}$/i.test(at) ? at.toLowerCase() : '';
  const ref = fixed || item.branch || 'HEAD';
  const t = await gh.tree(item.repo, ref);
  if (!t || !Array.isArray(t.tree)) return null;
  const pick = pickFiles(t.tree, item.kind);
  // Asked for a branch (or HEAD), GitHub's tree API answers with the sha of the commit that branch points to, not the
  // tree's own sha. So `sha` is the commit we checked, and the files are read at that commit too: the file list and
  // every file come from one commit, even when a push lands during the scan. If nothing can be read at that sha, it
  // was not a commit: read the branch instead and record no commit.
  let commit = fixed || (/^[0-9a-f]{40}$/.test(t.sha || '') ? t.sha : '');
  const readAll = (at) => pool(pick.files, concurrency, (e) => gh.file(item.repo, at, e.path));
  let texts = await readAll(commit || ref);
  if (commit && pick.files.length && !texts.some((x) => typeof x === 'string')) { commit = ''; texts = await readAll(ref); }
  const all = []; const caps = new Set(); const capAt = {}; let read = 0;
  const agents = { ...pick.agents };
  const hooks = []; const tools = new Set(); const texts2 = new Map(); const wanted = new Set(); const facts = [];
  const take = (path, text, hookList = false) => {
    texts2.set(path, text);
    read += 1;
    if (!agents.codex && /^readme\.md$/i.test(path) && /\bcodex\b/i.test(text)) agents.codex = 'README.md';
    const r = scanFile(path, text, { kind: item.kind, repo: item.repo });
    facts.push(factsOf(path, text));
    const h = hookList && !r.hooks ? hooksIn(path, text) : r;
    all.push(...r.findings);
    r.caps.forEach((c) => { caps.add(c); if (!capAt[c] && r.capAt?.[c]) capAt[c] = { f: path, l: r.capAt[c] }; });
    (r.tools || []).forEach((x) => tools.add(x));
    for (const x of h.hooks || []) { hooks.push(x); (x.run || []).forEach((p) => wanted.add(p)); }
    (h.refs || []).forEach((p) => wanted.add(`hooks:${p}`));
  };
  pick.files.forEach((e, i) => { if (typeof texts[i] === 'string') take(e.path, texts[i]); });
  // what the hooks name: the scripts they run and other hook files, if they are in the repo (two rounds at most)
  const inTree = new Map(t.tree.filter((e) => e.type === 'blob' && e.size <= MAX_FILE).map((e) => [e.path, e]));
  let extra = 0;
  for (let round = 0; round < 2 && extra < MAX_EXTRA; round++) {
    const next = [...wanted].map((w) => [w, w.replace(/^hooks:/, '')]).filter(([, p]) => inTree.has(p) && !texts2.has(p)).slice(0, MAX_EXTRA - extra);
    wanted.clear();
    if (!next.length) break;
    extra += next.length;
    const got = await pool(next, concurrency, ([, p]) => gh.file(item.repo, commit || ref, p));
    next.forEach(([w, p], i) => { if (typeof got[i] === 'string') take(p, got[i], w.startsWith('hooks:')); });
  }
  all.push(...hookFindings(hooks, texts2));
  const install = mergeFacts(facts, { marketplace: texts2.get('.claude-plugin/marketplace.json') || null, tree: t.tree.filter((e) => e.type === 'blob').map((e) => e.path) });
  const findings = trim(all);
  return {
    v: SCAN_VERSION,
    at: new Date().toISOString(),
    ...(commit ? { sha: commit } : {}), // the commit checked (see above); older scans have it in the same field
    pushed: item.pushed || '',
    files: read,
    listed: t.tree.length,
    ...(t.truncated ? { truncated: true } : {}),
    level: levelOf(all),
    total: all.length,
    findings,
    caps: [...caps].sort(),
    ...(Object.keys(capAt).length ? { capAt } : {}), // where each capability was first seen
    skillPaths: pick.skillPaths,
    ...(pick.marketplace ? { marketplace: true } : {}),
    ...(pick.plugin ? { plugin: true } : {}),
    ...(Object.keys(agents).length ? { agents } : {}),
    ...(hooks.length ? { hooks: hooks.slice(0, 12).map(({ run, ...h }) => h) } : {}),
    ...(hooks.length > 12 ? { hookCount: hooks.length } : {}),
    ...(tools.size ? { tools: [...tools].slice(0, 20) } : {}),
    ...(pick.scripts ? { scripts: pick.scripts } : {}),
    ...(install ? { install } : {}),
  };
}
