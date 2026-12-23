// How to install an item, from facts only:
// - MCP servers in the official MCP Registry: the package or hosted URL and the variables the registry lists.
// - Skills we scanned: the real folders that hold a SKILL.md, and the plugin marketplace if the repo has one.
// Anything else gets a template, marked `tpl`, with the README as the place to look.

export const nameFor = (repo) => {
  const base = String(repo).split('/').pop().toLowerCase()
    .replace(/^mcp[-_.]?server[-_.]|^mcp[-_.]|[-_.]mcp[-_.]server$|[-_.]mcp$|[-_.]server$/g, '');
  return base.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'server';
};

const q = (s) => (/^[A-Za-z0-9@%+=:,./_-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`);

// A version we can pin: what the registry lists, unless it is missing, "latest" or not a plain version.
const realVersion = (v) => (typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(v) && !/^latest$/i.test(v) ? v : '');

/** The package as the command runs it, with the registry's version pinned: { ref, version }.
 *  version is '' when nothing fixed could be pinned (no version, or "latest"); we never make one up. */
export function pinned(p) {
  const id = String(p.id || ''); const v = realVersion(p.v);
  if (p.t === 'npm') {
    const m = id.match(/^(@?[^@]+)@(.+)$/); // a version already in the id: pkg@1.2.3, @scope/pkg@1.2.3
    if (m) return { ref: id, version: realVersion(m[2]) };
    return v ? { ref: `${id}@${v}`, version: v } : { ref: id, version: '' };
  }
  if (p.t === 'pypi') {
    // uv's form for an exact version: uvx pkg@1.2.3 (https://docs.astral.sh/uv/guides/tools/)
    if (/[@=<>~!\s]/.test(id)) return { ref: id, version: '' };
    return v ? { ref: `${id}@${v}`, version: v } : { ref: id, version: '' };
  }
  if (p.t === 'oci') {
    const digest = id.match(/@(sha256:[0-9a-f]{64})$/i);
    if (digest) return { ref: id, version: digest[1] };
    const tag = id.split('/').pop().match(/:([^:]+)$/); // a tag is after the last "/" (a ":" before it is a port)
    if (tag) return { ref: id, version: realVersion(tag[1]) };
    return v ? { ref: `${id}:${v}`, version: v } : { ref: id, version: '' };
  }
  return { ref: id, version: '' };
}

function stdioCommand(p) {
  const { ref } = pinned(p);
  if (p.t === 'npm') return { command: 'npx', args: ['-y', ref, ...p.args] };
  if (p.t === 'pypi') return { command: 'uvx', args: [ref, ...p.args] };
  if (p.t === 'oci') return { command: 'docker', args: ['run', '-i', '--rm', ...p.env.flatMap((e) => ['-e', e.n]), ref, ...p.args] };
  return null;
}

function mcpBlocks(item, reg) {
  const name = nameFor(item.repo);
  const blocks = []; let remote = null; let pkg = null;
  for (const r of reg.remotes) {
    remote = r;
    // only the headers the registry marks as required go in the command; the others are listed under the steps
    const need = r.hdr.filter((h) => h.req);
    const hdr = need.map((h) => ` --header ${q(`${h.n}: <${h.sec ? 'secret' : 'value'}>`)}`).join('');
    const conf = { type: r.t === 'sse' ? 'sse' : 'http', url: r.url, ...(need.length ? { headers: Object.fromEntries(need.map((h) => [h.n, `<${h.sec ? 'secret' : 'value'}>`])) } : {}) };
    blocks.push({ label: 'Claude Code (hosted server)', code: `claude mcp add --transport ${r.t === 'sse' ? 'sse' : 'http'} ${name} ${r.url}${hdr}` });
    blocks.push({ label: 'mcp.json (Claude Desktop, Cursor, VS Code)', code: JSON.stringify({ mcpServers: { [name]: conf } }, null, 2) });
    break;
  }
  for (const p of reg.packages) {
    if (p.t === 'mcpb') { blocks.push({ label: 'Claude Desktop bundle (.mcpb): download and open it', code: p.id }); continue; }
    const cmd = stdioCommand(p);
    if (!cmd || p.tr !== 'stdio') continue;
    pkg = p;
    const env = p.env.map((e) => ` --env ${e.n}=<${e.sec ? 'secret' : 'value'}>`).join('');
    blocks.push({ label: `Claude Code (${p.t === 'oci' ? 'Docker' : p.t})`, code: `claude mcp add --transport stdio${env} ${name} -- ${[cmd.command, ...cmd.args].map(q).join(' ')}` });
    const conf = { command: cmd.command, args: cmd.args };
    if (p.env.length) conf.env = Object.fromEntries(p.env.map((e) => [e.n, `<${e.sec ? 'secret' : 'value'}>`]));
    blocks.push({ label: 'mcp.json (Claude Desktop, Cursor, VS Code)', code: JSON.stringify({ mcpServers: { [name]: conf } }, null, 2) });
    break;
  }
  return { blocks, remote, pkg };
}

const TYPE = { npm: 'npm package', pypi: 'PyPI package', oci: 'Docker image' };

/** What the commands pin, said plainly. The code check reads the repo on GitHub, not the package, so we say which is which. */
function pinNote(pkg, remote) {
  const out = []; let pin = null;
  if (pkg) {
    const { ref, version } = pinned(pkg);
    pin = { type: pkg.t, package: pkg.id, version: version || null, ref };
    out.push(version
      ? `The command pins ${TYPE[pkg.t]} ${ref}: the version the registry lists.`
      : `The registry gives no fixed version for the ${TYPE[pkg.t]} ${pkg.id}, so the command gets whatever is newest when it runs. Pin a version yourself.`);
  }
  if (remote) out.push('The hosted server can change at any time; the code check covers the repo\'s source only.');
  return { pin, text: out.join(' ') };
}

/** { source: 'registry' | 'repo' | 'template', blocks: [{ label, code, tpl? }], env: [...], note, pin? }
 *  pin, for a registry package: { type, package, version (null when the registry fixes none), ref (as in the command) } */
export function installFor(item, reg, scan) {
  const gh = `https://github.com/${item.repo}`;
  const repoDir = item.repo.split('/')[1];
  if (item.kind === 'mcp-server' && reg) {
    const { blocks, remote, pkg } = mcpBlocks(item, reg);
    if (blocks.length) {
      const env = [...new Map([...reg.packages.flatMap((p) => p.env), ...reg.remotes.flatMap((r) => r.hdr)].map((e) => [e.n, e])).values()];
      const { pin, text } = pinNote(pkg, remote);
      return { source: 'registry', registryName: reg.name, version: reg.version, ...(pin ? { pin } : {}), blocks, env, note: `From the official MCP Registry. ${text ? `${text} ` : ''}Replace each <value> with your own.` };
    }
  }
  if (item.kind === 'mcp-server') {
    const name = nameFor(item.repo);
    return {
      source: 'template', env: [],
      note: 'Not in the official MCP Registry. Take the exact command from the README.',
      blocks: [
        { label: 'Claude Code', code: `claude mcp add ${name} -- <command and arguments from the README>`, tpl: true },
        { label: 'mcp.json (Claude Desktop, Cursor, VS Code)', code: JSON.stringify({ mcpServers: { [name]: { command: '<command from the README>', args: ['<arguments from the README>'] } } }, null, 2), tpl: true },
      ],
    };
  }
  // skills: fetch the exact commit the code check read, when we know it, so the files you install are the files we checked
  const sha = /^[0-9a-f]{40}$/i.test(scan?.sha || '') ? scan.sha.toLowerCase() : '';
  const get = (dir) => (sha
    ? `git init -q ${dir} && git -C ${dir} fetch -q --depth 1 ${gh}.git ${sha} && git -C ${dir} checkout -q FETCH_HEAD`
    : `git clone --depth 1 ${gh}.git${dir === repoDir ? '' : ` ${dir}`}`);
  const blocks = [];
  if (scan?.marketplace) blocks.push({ label: 'Claude Code plugin marketplace', code: `/plugin marketplace add ${item.repo}` });
  const paths = scan?.skillPaths || [];
  if (paths.length === 1 && paths[0] === '') {
    blocks.push({ label: 'Personal skill (all your projects)', code: get(`~/.claude/skills/${repoDir}`) });
    blocks.push({ label: 'Project skill (this project only)', code: get(`.claude/skills/${repoDir}`) });
  } else if (paths.length) {
    const first = paths.find((p) => p) || paths[0];
    blocks.push({ label: 'Personal skill (all your projects)', code: `${get(repoDir)}\ncp -r ${repoDir}/${first} ~/.claude/skills/` });
    blocks.push({ label: 'Project skill (this project only)', code: `cp -r ${repoDir}/${first} .claude/skills/` });
  } else {
    blocks.push({ label: 'Personal skill', code: `${get(repoDir)}\ncp -r ${repoDir}/<skill-folder> ~/.claude/skills/`, tpl: true });
  }
  const pin = sha && paths.length ? { type: 'git', package: item.repo, version: sha, ref: sha.slice(0, 7) } : null;
  const notes = [paths.length > 1
    ? `This repo has ${paths.length} skills. The example copies the first one; the others: ${paths.filter((p) => p).slice(0, 12).join(', ')}${paths.length > 13 ? ', …' : ''}.`
    : paths.length ? 'A skill is a folder with a SKILL.md file.' : "We have not listed this repo's files yet: find the folder with the SKILL.md file."];
  if (pin) notes.push(`The git commands fetch commit ${pin.ref}, the exact code the check read, not the newest commit.`);
  if (pin && scan?.marketplace) notes.push("The plugin marketplace follows the repo's default branch, so it can be newer than that commit.");
  return { source: paths.length || scan?.marketplace ? 'repo' : 'template', ...(pin ? { pin } : {}), blocks, env: [], skillPaths: paths, note: notes.join(' ') };
}
