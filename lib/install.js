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

function stdioCommand(p) {
  if (p.t === 'npm') return { command: 'npx', args: ['-y', p.id, ...p.args] };
  if (p.t === 'pypi') return { command: 'uvx', args: [p.id, ...p.args] };
  if (p.t === 'oci') return { command: 'docker', args: ['run', '-i', '--rm', ...p.env.flatMap((e) => ['-e', e.n]), p.id, ...p.args] };
  return null;
}

function mcpBlocks(item, reg) {
  const name = nameFor(item.repo);
  const blocks = [];
  for (const r of reg.remotes) {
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
    const env = p.env.map((e) => ` --env ${e.n}=<${e.sec ? 'secret' : 'value'}>`).join('');
    blocks.push({ label: `Claude Code (${p.t === 'oci' ? 'Docker' : p.t})`, code: `claude mcp add --transport stdio${env} ${name} -- ${[cmd.command, ...cmd.args].map(q).join(' ')}` });
    const conf = { command: cmd.command, args: cmd.args };
    if (p.env.length) conf.env = Object.fromEntries(p.env.map((e) => [e.n, `<${e.sec ? 'secret' : 'value'}>`]));
    blocks.push({ label: 'mcp.json (Claude Desktop, Cursor, VS Code)', code: JSON.stringify({ mcpServers: { [name]: conf } }, null, 2) });
    break;
  }
  return blocks;
}

/** { source: 'registry' | 'repo' | 'template', blocks: [{ label, code, tpl? }], env: [...], note } */
export function installFor(item, reg, scan) {
  const gh = `https://github.com/${item.repo}`;
  const repoDir = item.repo.split('/')[1];
  if (item.kind === 'mcp-server' && reg) {
    const blocks = mcpBlocks(item, reg);
    if (blocks.length) {
      const env = [...new Map([...reg.packages.flatMap((p) => p.env), ...reg.remotes.flatMap((r) => r.hdr)].map((e) => [e.n, e])).values()];
      return { source: 'registry', registryName: reg.name, version: reg.version, blocks, env, note: 'From the official MCP Registry. Replace each <value> with your own.' };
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
  // skills
  const blocks = [];
  if (scan?.marketplace) blocks.push({ label: 'Claude Code plugin marketplace', code: `/plugin marketplace add ${item.repo}` });
  const paths = scan?.skillPaths || [];
  if (paths.length === 1 && paths[0] === '') {
    blocks.push({ label: 'Personal skill (all your projects)', code: `git clone --depth 1 ${gh}.git ~/.claude/skills/${repoDir}` });
    blocks.push({ label: 'Project skill (this project only)', code: `git clone --depth 1 ${gh}.git .claude/skills/${repoDir}` });
  } else if (paths.length) {
    const first = paths.find((p) => p) || paths[0];
    blocks.push({ label: 'Personal skill (all your projects)', code: `git clone --depth 1 ${gh}.git\ncp -r ${repoDir}/${first} ~/.claude/skills/` });
    blocks.push({ label: 'Project skill (this project only)', code: `cp -r ${repoDir}/${first} .claude/skills/` });
  } else {
    blocks.push({ label: 'Personal skill', code: `git clone --depth 1 ${gh}.git\ncp -r ${repoDir}/<skill-folder> ~/.claude/skills/`, tpl: true });
  }
  const note = paths.length > 1
    ? `This repo has ${paths.length} skills. The example copies the first one; the others: ${paths.filter((p) => p).slice(0, 12).join(', ')}${paths.length > 13 ? ', …' : ''}.`
    : paths.length ? 'A skill is a folder with a SKILL.md file.' : 'We have not listed this repo\'s files yet: find the folder with the SKILL.md file.';
  return { source: paths.length || scan?.marketplace ? 'repo' : 'template', blocks, env: [], skillPaths: paths, note };
}
