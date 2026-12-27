// "Works with": which agents an item is made for, from what was seen in the repo, never guessed. Each label
// carries the evidence: a file in the repo's file list, a SKILL.md layout, a GitHub topic or a README mention.
// Files that only say how to work ON the repo (AGENTS.md, .cursor/, .cursorrules) count for skills, where the
// repo's files are the product, not for MCP servers, which say "Any MCP client" instead.

export const AGENTS = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  'gemini-cli': 'Gemini CLI',
  mcp: 'Any MCP client',
};
export const AGENT_BITS = { 'claude-code': 1, codex: 2, cursor: 4, 'gemini-cli': 8, mcp: 16 };

const TOPICS = {
  'claude-code': /^claude-code(-.+)?$/,
  codex: /^(openai-)?codex(-.+)?$/,
  cursor: /^cursor(-.+)?$/,
  'gemini-cli': /^gemini-cli(-.+)?$/,
};
const MCP_TOPICS = /^(mcp|mcp-servers?|model-context-protocol)$/;
// repo files that describe the item itself, for any kind; the others count for skills only
const PRODUCT_FILE = /(^|\/)\.claude-plugin\/|^\.claude\/skills\/|^\.codex-plugin\/|^\.cursor-plugin\/|gemini-extension\.json$/;

/** [{ id, label, seen }] in a fixed order. `scan`: the code check; `extra`: { registry, liveTools } of the item. */
export function worksWith(item, scan, { registry = null, liveTools = null } = {}) {
  const seen = {};
  const set = (id, why) => { if (!seen[id]) seen[id] = why; };
  const topics = item.topics || [];
  const files = scan?.agents || {};
  const skill = item.kind === 'skill';
  if (scan?.plugin) set('claude-code', '.claude-plugin/plugin.json');
  if (scan?.marketplace) set('claude-code', '.claude-plugin/marketplace.json');
  const claudeDir = (scan?.skillPaths || []).find((p) => p.startsWith('.claude/skills'));
  if (claudeDir) set('claude-code', `${claudeDir}/SKILL.md`);
  for (const [id, path] of Object.entries(files)) {
    if (id === 'codex' && path === 'README.md') continue; // a mention comes after files and topics
    if (skill || PRODUCT_FILE.test(path)) set(id, path);
  }
  if (skill && scan?.skillPaths?.length) set('claude-code', 'SKILL.md files');
  for (const [id, re] of Object.entries(TOPICS)) { const t = topics.find((x) => re.test(x)); if (t) set(id, `topic ${t}`); }
  if (files.codex === 'README.md') set('codex', 'README mentions Codex');
  if (item.kind === 'mcp-server') set('mcp', 'an MCP server');
  else if (registry) set('mcp', 'in the MCP Registry');
  else if (liveTools?.ok) set('mcp', 'a hosted MCP server');
  else { const t = topics.find((x) => MCP_TOPICS.test(x)); if (t) set('mcp', `topic ${t}`); }
  return Object.keys(AGENTS).filter((id) => seen[id]).map((id) => ({ id, label: AGENTS[id], seen: seen[id] }));
}
