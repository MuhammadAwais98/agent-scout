// Access checks: can the thing do more than its job needs? The code check says what a repo's code can do (run shell
// commands, write or delete files, use the network, drive a browser; rules.js). Here that is set against the job its
// own description, topics and tool names give it (its categories, categories.js), the read-only claims of its live
// tools, and, for a skill, the tools it asks for. Facts and a hint for a person, not a verdict: the capability can sit
// in a build script or an optional feature, and only the client (permissions, a sandbox) can limit what runs.
// These never change the code check's level.

export const ACCESS_RULES = {
  'more-than-job': { title: 'Can do more than its job needs', why: 'Its description, topics and tool names put it in categories that do not usually need this. It may be a build script or an optional feature; look at the line, and limit what it can do in your client (permissions, a sandbox) if it is not needed.' },
  'readonly-tools-write': { title: 'Tools say read-only, the code writes', why: 'Every tool of the hosted server says it is read-only (readOnlyHint), but the repo\'s code can write or delete files or run shell commands. Clients may run read-only tools without asking.' },
  'skill-tools-broad': { title: 'Skill asks for more tools than its job', why: 'The skill describes a job that reads or reviews, but its allowed-tools let the agent change files or run shell commands without asking while the skill is in use.' },
};

/** What each category usually needs. A repo in several categories may do what any of them needs. */
export const NEEDS = {
  databases: ['network', 'files'],
  browser: ['browser', 'network', 'files', 'shell'],
  search: ['network', 'browser', 'files'],
  git: ['shell', 'files', 'network'],
  docs: ['files', 'network'],
  cloud: ['shell', 'network', 'files'],
  memory: ['files', 'network'],
  design: ['network', 'files', 'browser'],
  data: ['network', 'files'],
  messaging: ['network', 'files'],
  business: ['network', 'files'],
  security: ['shell', 'network', 'files', 'browser'],
  'ai-dev': ['shell', 'files', 'network', 'browser'],
};

const CAP_TEXT = { shell: 'runs shell commands', files: 'writes or deletes files', network: 'talks to the network', browser: 'drives a web browser' };
const SEV = { shell: 'low', files: 'note', network: 'note', browser: 'note' };
const BROAD_TOOL = /\b(Write|Edit|MultiEdit|NotebookEdit)\b|\bBash\b(?!\()/;
const READS = /\b(review|audit|analy[sz]e|explain|summari[sz]e|inspect|search|find|look up|lint|report)/i;
const CHANGES = /\b(writ|creat|generat|fix|edit|refactor|build|implement|deploy|commit|scaffold|convert|format|update|install|automat|manag)/i;

const at = (scan, cap) => (scan?.capAt?.[cap] ? `${scan.capAt[cap].f}:${scan.capAt[cap].l}` : '');

/** [{ r, s ('low' | 'note'), title, why, text, where? }] for one repo. `categories`: its category ids with labels
 *  ({ id, label }); `live`: its live tool list (probe.js) or null. Apps with MCP support and fakes are not checked. */
export function accessChecks(item, scan, { categories = [], live = null } = {}) {
  const out = [];
  if (!scan || scan.toolsOnly) return out;
  const add = (r, s, text, where = '') => out.push({ r, s, title: ACCESS_RULES[r].title, why: ACCESS_RULES[r].why, text, ...(where ? { where } : {}) });
  const caps = scan.caps || [];
  if (categories.length) {
    const ok = new Set(categories.flatMap((c) => NEEDS[c.id] || []));
    for (const cap of caps.filter((x) => !ok.has(x)).sort((a, b) => (SEV[a] === 'low' ? -1 : 0) - (SEV[b] === 'low' ? -1 : 0))) {
      const w = at(scan, cap);
      add('more-than-job', SEV[cap], `It is in ${categories.map((c) => c.label).join(', ')}, and its code also ${CAP_TEXT[cap]}${w ? ` (first seen at ${w})` : ''}.`, w);
    }
  }
  if (live?.ok && live.count && Array.isArray(live.tools) && live.tools.length && live.tools.every((t) => t.ro)) {
    const w = caps.filter((c) => c === 'files' || c === 'shell');
    if (w.length) add('readonly-tools-write', 'low', `All ${live.tools.length} live tools say they are read-only; the code ${w.map((c) => `${CAP_TEXT[c]}${at(scan, c) ? ` (${at(scan, c)})` : ''}`).join(' and ')}.`, at(scan, w[0]));
  }
  if (item.kind === 'skill' && scan.tools?.length) {
    const broad = scan.tools.filter((t) => BROAD_TOOL.test(t));
    if (broad.length && READS.test(item.desc || '') && !CHANGES.test(item.desc || '')) add('skill-tools-broad', 'low', `Its description is about reading or reviewing; its allowed-tools include ${broad.slice(0, 4).join(', ')}.`);
  }
  return out;
}

/** The worst level of a list of access checks: 'low', 'note' or ''. */
export const accessLevel = (list) => (list.some((x) => x.s === 'low') ? 'low' : list.length ? 'note' : '');
