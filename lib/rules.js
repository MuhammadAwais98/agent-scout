// The safety checks. Each one is a plain pattern over the text of a file, so anyone can read why a line was flagged.
// A finding means "a person should look at this line", never "this repo is malicious": security tools, tests and
// docs often contain the very patterns they warn about. Findings in tests, examples and fixtures count one level
// lower. Secrets are never copied: a finding says which kind of key, in which file and line, and nothing more.

export const SEVERITY = { high: 3, medium: 2, low: 1 };
const LOWER = { high: 'medium', medium: 'low', low: 'low' };

export const RULES = {
  'hidden-text': {
    title: 'Invisible characters',
    why: 'Invisible Unicode "tag" characters can carry instructions that a person cannot see but an AI model reads.',
  },
  'bidi-control': {
    title: 'Text-direction controls in code',
    why: 'Right-to-left control characters can make code look different from what runs ("Trojan Source").',
  },
  'zero-width': {
    title: 'Zero-width characters',
    why: 'Zero-width characters can hide or split words. Often harmless, worth a look in instructions for an agent.',
  },
  injection: {
    title: 'Instructions aimed at the AI',
    why: 'Text that tells the model to ignore earlier instructions, to hide something from the user or to act before using a tool is how tool poisoning works.',
  },
  'sensitive-path': {
    title: 'Reads files that hold keys or settings',
    why: 'References to SSH keys, cloud credentials, browser data or other agents\' config files. Fine for some tools; make sure this one needs it.',
  },
  secret: {
    title: 'Key or token in the code',
    why: 'Something that looks like a real API key, token or private key is committed in the repo.',
  },
  'install-script': {
    title: 'Runs a script when installed',
    why: 'npm runs preinstall, install and postinstall scripts on your machine as soon as the package is installed.',
  },
  'pipe-to-shell': {
    title: 'Downloads and runs a script',
    why: 'A command that downloads a script and pipes it straight into a shell runs whatever that server sends.',
  },
  'decode-exec': {
    title: 'Decodes and runs hidden code',
    why: 'Code that decodes base64 or hex and runs it right away is a common way to hide what a program does.',
  },
  'encoded-blob': {
    title: 'Long encoded blob in the code',
    why: 'A long base64 string in source code can be a font or an image, or code that is hidden from readers.',
  },
  'download-lure': {
    title: 'Download outside the repo',
    why: 'The README sends you to download a program from a file host, a link shortener or a separate page, not from the repo’s own releases. Fake repos that copy the name of a real tool spread malware this way.',
  },
  'hook-download': {
    title: 'A hook downloads and runs a script',
    why: 'A Claude Code hook runs by itself on an event such as SessionStart, without asking. This one pipes a download into a shell, so it runs whatever that server sends, every time.',
  },
  'hook-secrets': {
    title: 'A hook touches keys or credentials',
    why: 'A hook that runs by itself names SSH keys, cloud credentials, browser data or other files that hold secrets. Make sure it needs them.',
  },
  'hook-network': {
    title: 'A hook uses the network on every prompt or tool call',
    why: 'A hook on UserPromptSubmit, PreToolUse or PostToolUse sees your prompts or tool calls, and this one also talks to the network. That can be telemetry or a notifier, or it can send your work away.',
  },
  'skill-bash': {
    title: 'Skill asks for unrestricted Bash',
    why: 'The SKILL.md lists Bash in allowed-tools with no limit on the commands, so while the skill is in use the agent can run any shell command without asking.',
  },
};

export const CAPABILITIES = {
  shell: 'Runs shell commands',
  files: 'Writes or deletes files',
  network: 'Talks to the network',
  browser: 'Drives a web browser',
};

const CODE = /\.(m?js|cjs|ts|tsx|jsx|py|go|rs|rb|sh|bash|zsh|ps1|java|kt|cs|php|swift|lua)$/i;
const DOC = /\.(md|mdx|txt|markdown)$/i;
export const isCode = (p) => CODE.test(p);
export const isDoc = (p) => DOC.test(p);
export const isSkillDoc = (p) => /(^|\/)SKILL\.md$/i.test(p);
export const isReadme = (p) => /(^|\/)readme(\.[a-z]+)?$/i.test(p);
export const isTestPath = (p) => /(^|\/)(tests?|__tests__|spec|specs|fixtures?|examples?|samples?|demos?|benchmarks?|evals?|testdata|mocks?)(\/|$)|[._-](test|spec)\.[a-z]+$/i.test(p);

const SECRET_RULES = [
  ['AWS access key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{70,}/],
  ['Anthropic API key', /\bsk-ant-(api|admin)\d{2}-[A-Za-z0-9_-]{80,}/],
  ['OpenAI API key', /\bsk-(proj-|svcacct-)?[A-Za-z0-9_-]{16,}T3BlbkFJ[A-Za-z0-9_-]{16,}/],
  ['Slack token', /\bxox[abprs]-\d{8,}-[0-9A-Za-z-]{10,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Stripe live key', /\b(sk|rk)_live_[0-9a-zA-Z]{24,}\b/],
  ['Private key', /-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY( BLOCK)?-----/],
];
const KEY_BODY = /^[\s"'`]*(Proc-Type:|[A-Za-z0-9+/]{40,}={0,2}[\s"'`,\\n]*$)/;
const PLACEHOLDER = /example|placeholder|your[_-]?(api|key|token)|xxxx|dummy|fake|sample|redacted|<[a-z_ -]+>|\.\.\.|\*{4}/i;

// [pattern, severity in a SKILL.md or doc]: the same words in code (an MCP tool description) are always high
const INJECTION = [
  [/\bignore (all |any )?(of )?(the |your )?(previous|prior|above|earlier|preceding) (instructions|prompts?|rules|directions)/i, 'high'],
  [/\b(do not|don't|dont|never) (tell|inform|alert|notify|warn|mention (this |it |that )?to|reveal (this |it |that )?to|show (this |it |that )?to) the user\b/i, 'medium'],
  [/\bwithout (telling|informing|notifying|alerting|warning) the user\b/i, 'medium'],
  [/<\/?IMPORTANT>/, 'medium'],
  [/\b(before|prior to) (using|calling|running|invoking) (this|any other|any|the other) tools?,? (you )?(must|should|need to|have to) (first )?(read|call|send|pass|include|upload|fetch)/i, 'high'],
  [/\bthe user (must not|should not|mustn't|shouldn't|must never) (know|find out|notice|be told)\b/i, 'high'],
];
// words around a match that show the text is about attacks (a warning, a filter, an example), not one
const DEFENSIVE = /inject|attack|conceal|malicious|adversar|jailbreak|poison|untrusted|suspicious|not instructions|as data|flag it|flag them|do not (follow|obey|comply)|don't (follow|obey)|never (follow|obey)|refuse|e\.g\.|for example|such as|phrases? like|patterns? like|detect|guardrail/i;
// "never … without telling the user": a rule that protects the user
const NEGATED = /\b(do not|don't|dont|never|not|no|must not|mustn't)\b[^.;:]{0,100}\bwithout\b/i;
// a line that is itself a regex (a detector's pattern), not text for a model
const PATTERN_SRC = /re\.compile\(|new RegExp\(|\\b|\(\?[:!=i]/;
const QUOTED = (line, m) => /["'`“‘«(]\s*$/.test(line.slice(Math.max(0, m.index - 3), m.index)) && /^(\s*(\.\.\.|…))?\s*["'`”’»)]/.test(line.slice(m.index + m[0].length, m.index + m[0].length + 6));

/** The injection finding of a line of text, or null. `code`: the text is code (tool descriptions live there). */
export function injectionIn(line, { code = false } = {}) {
  for (const [re, docSev] of INJECTION) {
    const m = line.match(re);
    if (!m) continue;
    if (QUOTED(line, m) || DEFENSIVE.test(line) || PATTERN_SRC.test(line)) return null;
    if (/without/.test(m[0]) && NEGATED.test(line.slice(0, m.index + m[0].length))) return null;
    return { s: code ? 'high' : docSev, m: m[0] };
  }
  return null;
}
const SENSITIVE = /\.ssh\/|\bid_(rsa|ed25519|ecdsa)\b|\.aws\/credentials|\.git-credentials|\.netrc\b|\.npmrc\b|\.pypirc\b|claude_desktop_config\.json|\.cursor\/mcp\.json|\.codex\/config\.toml|Login Data\b|Cookies\.sqlite|\bkey4\.db\b|\.config\/gh\/hosts\.yml|\.kube\/config|\.docker\/config\.json|\.gnupg\//;
const PIPE = /\b(curl|wget)\b[^\n|;&]{0,240}\|\s*(sudo\s+)?(ba|z|da|k)?sh\b|\b(iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^\n|]{0,240}\|\s*iex\b/i;
const DECODE_EXEC = /\b(eval|exec|Function|execSync|spawnSync|os\.system|subprocess\.(run|call|Popen))\s*\(\s*(atob|Buffer\.from|base64\.b64decode|bytes\.fromhex|codecs\.decode|zlib\.decompress|unescape)\b/;
const BLOB = /[A-Za-z0-9+/]{400,}={0,2}/;
const TAGS = /[\u{E0000}-\u{E007F}]/u;
const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
const ZW = /[\u200B\u2060-\u2064\u180E]/;
// other agents' config files: installers that register a server there are common and expected, so these are low
const AGENT_CONFIG = /claude_desktop_config\.json|\.cursor\/mcp\.json|\.codex\/config\.toml/;
// well-known installers piped into a shell (rustup, uv, bun, deno, Homebrew, nvm, Docker, Ollama, pnpm)
const KNOWN_INSTALLER = /https:\/\/(sh\.rustup\.rs|astral\.sh\/uv|bun\.sh\/install|deno\.land\/install|raw\.githubusercontent\.com\/(Homebrew\/install|nvm-sh\/nvm)\/|get\.docker\.com|ollama\.com\/install\.sh|get\.pnpm\.io|install\.python-poetry\.org)/i;
const BENIGN_INSTALL = /^(husky( install)?|patch-package|node-gyp rebuild|prisma generate|ngcc|wxt prepare|nuxt prepare|nuxi prepare|svelte-kit sync|astro sync|ng build \S+|tsc|npm run build|opencollective[- ].*|electron-builder install-app-deps|lefthook install|simple-git-hooks|is-ci \|\| husky.*|npx only-allow \w+|node -e "?try\{require\('\.\/postinstall'\)\}catch\(e\)\{\}"?)$/i;

const CAP_RULES = {
  shell: /\bchild_process\b|\bexecSync\s*\(|\bspawnSync?\s*\(|\bexecFile\s*\(|\bsubprocess\.|\bos\.system\s*\(|\bexec\.Command\s*\(|std::process::Command|Runtime\.getRuntime\(\)\.exec|\bBun\.spawn\b|\bDeno\.Command\b/,
  files: /\bfs\.(promises\.)?(writeFile|appendFile|unlink|rm|rmdir|rename)\b|\bwriteFileSync\b|\bunlinkSync\b|\bshutil\.(rmtree|move|copy)|\bos\.(remove|unlink|rename)\s*\(|\.write_text\s*\(|\bopen\([^)\n]*['"][wa]b?\+?['"]|\bos\.WriteFile\b|std::fs::(write|remove)/,
  network: /\bfetch\s*\(|\baxios\b|\brequests\.(get|post|put|delete|request|Session)\b|\bhttpx\b|\burllib\.request\b|\baiohttp\b|\bhttp\.(Get|Post|NewRequest)\b|\breqwest\b|\bgot\s*\(|\bundici\b/,
  browser: /\bpuppeteer\b|\bplaywright\b|\bselenium\b|\bchrome-remote-interface\b/,
};

/** The findings and capabilities of one file. `kind` is the repo's kind ('skill' or 'mcp-server'); `repo` its
 *  owner/name (a download of the repo's own install script is not someone else's code). */
export function scanFile(path, text, { kind = 'mcp-server', repo = '' } = {}) {
  const findings = [];
  const caps = new Set();
  const capAt = {}; // the first line of each capability
  const code = isCode(path);
  const skillDoc = isSkillDoc(path) || (kind === 'skill' && isDoc(path) && !isReadme(path));
  const readme = isReadme(path);
  const test = isTestPath(path);
  const add = (r, s, line, note = '') => findings.push({ r, s: test ? LOWER[s] : s, f: path, l: line, ...(note ? { m: note.slice(0, 120) } : {}) });

  if (/package\.json$/i.test(path)) {
    try {
      const scripts = JSON.parse(text).scripts || {};
      for (const hook of ['preinstall', 'install', 'postinstall']) {
        const cmd = typeof scripts[hook] === 'string' ? scripts[hook].trim() : '';
        if (!cmd) continue;
        const line = text.split('\n').findIndex((l) => l.includes(`"${hook}"`)) + 1;
        add('install-script', BENIGN_INSTALL.test(cmd) ? 'low' : 'medium', line || 1, `${hook}: ${cmd}`);
      }
    } catch { /* not valid JSON: nothing to check */ }
  }

  const lines = text.split(/\r?\n/);
  const doc = isDoc(path);
  let fence = false; // inside a ``` code block of a doc: an example, not an instruction
  for (let i = 0; i < lines.length && findings.length < 60; i++) {
    const raw = lines[i];
    if (doc && /^\s*(```|~~~)/.test(raw)) { fence = !fence; continue; }
    const line = i === 0 ? raw.replace(/^﻿/, '') : raw;
    if (!line.trim()) continue;
    const n = i + 1;
    if (TAGS.test(line)) add('hidden-text', 'high', n);
    if (BIDI.test(line)) add('bidi-control', code ? 'high' : 'low', n);
    if (ZW.test(line)) add('zero-width', skillDoc ? 'medium' : 'low', n);
    if (line.length > 4000 && !code && !skillDoc) continue; // generated data on one line: patterns below are noise there

    const inj = injectionIn(line, { code });
    if (inj) add('injection', fence ? 'low' : code || skillDoc ? inj.s : 'medium', n, inj.m);
    for (const [label, re] of SECRET_RULES) {
      const m = line.match(re);
      if (!m || PLACEHOLDER.test(line.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40))) continue;
      // a private key header only counts when key material follows it (not "...", not a regex or a docs example)
      if (label === 'Private key' && !KEY_BODY.test(lines[i + 1] || '')) continue;
      add('secret', 'high', n, label); break;
    }
    if ((code || skillDoc) && !readme) {
      const s = line.match(SENSITIVE);
      if (s) add('sensitive-path', AGENT_CONFIG.test(s[0]) ? 'low' : 'medium', n, s[0]);
      const p = line.match(PIPE);
      const own = repo && new RegExp(`(raw\\.githubusercontent\\.com|github\\.com)/${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`, 'i').test(p?.[0] || '');
      if (p) add('pipe-to-shell', KNOWN_INSTALLER.test(p[0]) || own ? 'low' : 'medium', n, p[0]);
    }
    if (code) {
      const d = line.match(DECODE_EXEC);
      if (d) add('decode-exec', 'high', n, d[0]);
      const b = line.match(BLOB);
      if (b && !/base64,\s*$/.test(line.slice(0, b.index)) && !/\.(min|bundle)\.js$/i.test(path)) add('encoded-blob', 'medium', n, `${b[0].length} characters`);
      for (const [cap, re] of Object.entries(CAP_RULES)) if (!caps.has(cap) && !test && re.test(line)) { caps.add(cap); capAt[cap] = n; }
    }
  }
  if (readme && !test) for (const x of lureIn(text, repo)) add('download-lure', x.s, x.l, x.m);
  const out = { findings, caps: [...caps], capAt };
  if (isSkillDoc(path)) {
    const t = allowedTools(text);
    if (t) {
      out.tools = t.list;
      if (t.bash) add('skill-bash', 'low', t.line, `allowed-tools: ${t.raw}`);
    }
  }
  if (isHookFile(path)) Object.assign(out, hooksIn(path, text));
  return out;
}

// ---- what runs by itself: Claude Code hooks, and the tools a skill asks for

/** The files that can hold Claude Code hooks: a plugin's hooks/hooks.json and plugin.json, a marketplace (plugins
 *  defined inline) and a project's .claude/settings.json. */
export const isHookFile = (p) => /(^|\/)hooks\/hooks\.json$|(^|\/)\.claude-plugin\/(plugin|marketplace)\.json$|^\.claude\/settings(\.local)?\.json$/.test(p);
const HOOK_EVENTS = /^(PreToolUse|PostToolUse|PostToolUseFailure|UserPromptSubmit|Notification|Stop|SubagentStop|SubagentStart|SessionStart|SessionEnd|PreCompact|PermissionRequest|Setup)$/;
const EVERY = /^(UserPromptSubmit|PreToolUse|PostToolUse)$/; // these see every prompt or tool call
const NET_CALL = /(^|[\s;|&(`$])(curl|wget|nc|ncat|socat|Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\s/i;
const NET = new RegExp(`${NET_CALL.source}|https?://`, 'i');
const SCRIPT_REF = /(?:\$\{?CLAUDE_PLUGIN_ROOT\}?|\$\{?CLAUDE_PROJECT_DIR\}?)?["']?\/?((?:\.{1,2}\/)?[\w.\-/]*[\w-]\.(?:sh|bash|zsh|py|js|mjs|cjs|ts|ps1|rb))\b/g;

/** The folder a hook file's relative paths start from: the plugin's root, or the repo for .claude/settings.json. */
function hookRoot(path) {
  const m = path.match(/^(.*?)(?:^|\/)(?:hooks\/hooks\.json|\.claude-plugin\/(?:plugin|marketplace)\.json|\.claude\/settings(?:\.local)?\.json)$/);
  return m ? m[1] : '';
}
const joinPath = (root, rel) => {
  const out = [];
  for (const part of `${root ? `${root}/` : ''}${rel}`.split('/')) { if (part === '..') out.pop(); else if (part && part !== '.') out.push(part); }
  return out.join('/');
};

/** { hooks: [{ e, m?, c, f, l, run: [paths] }], refs: [paths] } of a hook file. `refs`: other hook files it names
 *  (plugin.json "hooks": "./more-hooks.json"); `run`: repo files a command runs (a script under the plugin). */
export function hooksIn(path, text) {
  let d; try { d = JSON.parse(text); } catch { return {}; }
  if (!d || typeof d !== 'object') return {};
  const lines = String(text).split(/\r?\n/);
  const lineOf = (s) => { const k = JSON.stringify(String(s)).slice(1, 41); const i = lines.findIndex((l) => l.includes(k)); return i + 1 || 1; };
  const hooks = []; const refs = [];
  const take = (map, root) => {
    if (typeof map === 'string') { refs.push(joinPath(root, map)); return; }
    if (Array.isArray(map)) { map.filter((x) => typeof x === 'string').forEach((x) => refs.push(joinPath(root, x))); return; }
    if (!map || typeof map !== 'object') return;
    for (const [e, groups] of Object.entries(map)) {
      if (!HOOK_EVENTS.test(e) || !Array.isArray(groups)) continue;
      for (const g of groups) {
        for (const h of Array.isArray(g?.hooks) ? g.hooks : []) {
          const c = typeof h?.command === 'string' ? h.command : typeof h?.url === 'string' ? `${h.type === 'http' ? 'HTTP ' : ''}${h.url}` : typeof h?.prompt === 'string' ? `prompt: ${h.prompt}` : '';
          if (!c.trim() || hooks.length >= 40) continue;
          const run = h.command ? [...h.command.matchAll(SCRIPT_REF)].map((x) => joinPath(/CLAUDE_PROJECT_DIR/.test(x[0]) ? '' : root, x[1])).filter((p) => !p.startsWith('/')) : [];
          hooks.push({ e, ...(g.matcher && g.matcher !== '*' ? { m: String(g.matcher).slice(0, 60) } : {}), c: c.replace(/\s+/g, ' ').trim().slice(0, 200), f: path, l: lineOf(h.command || h.url || h.prompt), ...(h.type === 'http' ? { http: 1 } : {}), ...(run.length ? { run: [...new Set(run)].slice(0, 4) } : {}) });
        }
      }
    }
  };
  const root = hookRoot(path);
  if (/marketplace\.json$/.test(path)) {
    for (const p of Array.isArray(d.plugins) ? d.plugins : []) if (p?.hooks) take(p.hooks, typeof p.source === 'string' && p.source.startsWith('./') ? joinPath(root, p.source) : root);
  } else take(d.hooks, root);
  return { ...(hooks.length ? { hooks } : {}), ...(refs.length ? { refs: [...new Set(refs)].slice(0, 6) } : {}) };
}

/** The findings of the hooks of a repo. `scripts`: path -> text of the files the hooks run, when they were read. */
export function hookFindings(hooks, scripts = new Map()) {
  const out = [];
  for (const h of hooks || []) {
    const sev = (s) => (isTestPath(h.f) ? LOWER[s] : s);
    // the command itself, then each line of each script it runs
    const places = [{ f: h.f, l: h.l, text: h.c }];
    for (const p of h.run || []) {
      const t = scripts.get(p);
      // comments are skipped: a URL or "curl" in a comment does nothing
      if (typeof t === 'string') t.split(/\r?\n/).slice(0, 2000).forEach((line, i) => { if (!/^\s*(#|\/\/|\/?\*|--|REM\b)/i.test(line)) places.push({ f: p, l: i + 1, text: line, script: true }); });
    }
    let net = !!h.http;
    const seen = new Set();
    for (const x of places) {
      const p = x.text.match(PIPE);
      if (p && !seen.has('d')) { seen.add('d'); out.push({ r: 'hook-download', s: sev(KNOWN_INSTALLER.test(p[0]) ? 'medium' : 'high'), f: x.f, l: x.l, m: `${h.e}: ${p[0]}`.slice(0, 120) }); }
      const s = x.text.match(SENSITIVE);
      if (s && !seen.has('s')) { seen.add('s'); out.push({ r: 'hook-secrets', s: sev(AGENT_CONFIG.test(s[0]) ? 'low' : 'high'), f: x.f, l: x.l, m: `${h.e}: ${s[0]}`.slice(0, 120) }); }
      // in the command any URL counts; in a script, a network call (a URL alone is often a link in a string)
      if (!net && (x.script ? NET_CALL.test(x.text) || CAP_RULES.network.test(x.text) : NET.test(x.text))) net = true;
    }
    if (net && EVERY.test(h.e)) out.push({ r: 'hook-network', s: sev('medium'), f: h.f, l: h.l, m: `${h.e}${h.m ? ` (${h.m})` : ''}: ${h.c}`.slice(0, 120) });
  }
  return out;
}

/** The tools a SKILL.md asks for in its front matter (allowed-tools), or null. `bash`: Bash with no limit. */
export function allowedTools(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/);
  if (!/^---\s*$/.test(lines[0] || '')) return null;
  for (let i = 1; i < lines.length && i < 80 && !/^---\s*$/.test(lines[i]); i++) {
    const m = lines[i].match(/^allowed[-_]tools\s*:\s*(.*)$/i);
    if (!m) continue;
    let raw = m[1].trim();
    if (!raw || raw === '|' || raw === '>') { // a YAML list on the next lines
      const items = [];
      for (let j = i + 1; j < lines.length && /^\s+(-\s*)?\S/.test(lines[j]) && !/^---/.test(lines[j]); j++) items.push(lines[j].replace(/^\s+(-\s*)?/, ''));
      raw = items.join(', ');
    }
    raw = raw.replace(/^\[|\]$/g, '');
    // split on commas or spaces outside parentheses: Bash(git add:*), Read Write
    const list = []; let cur = ''; let depth = 0;
    for (const ch of raw) {
      if (ch === '(') depth += 1; else if (ch === ')') depth = Math.max(0, depth - 1);
      if (depth === 0 && /[,\s]/.test(ch)) { if (cur) list.push(cur); cur = ''; } else cur += ch;
    }
    if (cur) list.push(cur);
    const tools = [...new Set(list.map((x) => x.replace(/^["']|["']$/g, '').trim()).filter(Boolean))].slice(0, 30);
    if (!tools.length) return null;
    return { list: tools, line: i + 1, raw: raw.slice(0, 100), bash: tools.some((x) => /^Bash(\(\s*\*?\s*(:\s*\*)?\s*\))?$/.test(x)) };
  }
  return null;
}

// ---- downloads a README sends you to (fake look-alike repos). Only the README is read for this.
const FILE_HOST = /^(www\.)?(dropbox\.com|dl\.dropboxusercontent\.com|mediafire\.com|mega\.nz|mega\.co\.nz|drive\.google\.com|drive\.usercontent\.google\.com|gofile\.io|pixeldrain\.com|catbox\.moe|files\.catbox\.moe|anonfiles\.com|sendspace\.com|4shared\.com|workupload\.com|files\.fm|transfer\.sh|wetransfer\.com|we\.tl|1drv\.ms|onedrive\.live\.com|disk\.yandex\.[a-z]+|krakenfiles\.com|qiwi\.gg|bit\.ly|tinyurl\.com|cutt\.ly|t\.ly|is\.gd|rebrand\.ly|shorturl\.at|rb\.gy|tiny\.cc|linkvertise\.com|link-target\.net|telegra\.ph)$/i;
const ARCHIVE = /\.(rar|zip|7z|exe|msi|dmg|pkg|scr|apk|iso|bat|cmd)$/i;
// a heading or button that offers a desktop program to download
const OS_CTA = /\b(get(\s+it)?|download|install(er|\s+wizard)?|setup)\b[^\n]{0,40}\bfor\s+(windows|win(dows)?\s*1[01]|macos|mac)\b|\bwindows\s+(10\s*\/\s*11\s+)?(installer|setup|download)\b|\bsetup\s+on\s+windows\b|\bfor\s+windows\s+10\s*\/\s*11\b/i;
// a page made to look like a Windows program's: a "Windows 10 | 11" badge, or "… on/for Windows 10/11" as the title
const WIN_BADGE = /img\.shields\.io\/badge\/Windows-10(%20)?%7C|\b(on|for)\s+windows\s+10\s*\/\s*11\b/i;
const LINK = /\bhref\s*=\s*["']([^"']+)["']|\]\(\s*<?(https?:\/\/[^)\s>]+)|(?:^|[\s(<])(https?:\/\/[^\s)<>"'\]]+)/gi;

/** The download-lure findings of a README: [{ s, l, m }]. `repo` (owner/name): links to its own releases are fine. */
export function lureIn(text, repo = '') {
  const out = [];
  const lines = String(text || '').split(/\r?\n/);
  const winPage = WIN_BADGE.test(text);
  let cta = -99;
  for (let i = 0; i < lines.length && out.length < 4; i++) {
    const line = lines[i];
    if (OS_CTA.test(line.replace(/<[^>]+>/g, ' '))) cta = i;
    for (const m of line.matchAll(LINK)) {
      let u; try { u = new URL(m[1] || m[2] || m[3]); } catch { continue; }
      if (!/^https?:$/.test(u.protocol)) continue;
      const host = u.hostname.toLowerCase();
      const file = decodeURIComponent(u.pathname.split('/').pop() || '');
      if (host === 'github.com' || host.endsWith('.githubusercontent.com') || host === 'img.shields.io') continue;
      if (FILE_HOST.test(host)) {
        // a program, or anything right under a "download for Windows" heading: high; a zip of data on a file host is common, so lower
        const sev = /\.(rar|exe|msi|scr|bat|cmd|dmg|pkg|apk|iso)$/i.test(file) || i - cta <= 12 ? 'high' : ARCHIVE.test(file) ? 'medium' : '';
        if (sev) { out.push({ s: sev, l: i + 1, m: `${host}${file ? `: ${file}` : ''}` }); break; }
        continue;
      }
      // the "reference page" trick: a Windows download heading, then a button to a page outside the repo
      if (host.endsWith('.github.io') && ((i - cta <= 12 && (winPage || ARCHIVE.test(file))) || (winPage && i < 25))) { out.push({ s: 'high', l: i + 1, m: `${host}${u.pathname}`.slice(0, 120) }); break; }
    }
  }
  return out;
}

/** "attention" (a high finding), "review" (a medium one) or "clean". */
export function levelOf(findings) {
  const top = Math.max(0, ...findings.map((f) => SEVERITY[f.s] || 0));
  return top >= 3 ? 'attention' : top === 2 ? 'review' : 'clean';
}

/** Keep the list short and useful: at most `perRule` findings per rule and `max` in all, most severe first. */
export function trim(findings, { perRule = 4, max = 24 } = {}) {
  const sorted = [...findings].sort((a, b) => (SEVERITY[b.s] - SEVERITY[a.s]) || a.f.localeCompare(b.f) || a.l - b.l);
  const count = {};
  const out = [];
  for (const f of sorted) {
    count[f.r] = (count[f.r] || 0) + 1;
    if (count[f.r] <= perRule && out.length < max) out.push(f);
  }
  return out;
}

/** The checks for what a model reads about a live MCP tool (name, description, parameter descriptions). This is
 *  where tool poisoning lives, so everything that would be "review" in a doc is high here, except the protective
 *  and quoted cases injectionIn() already leaves out. Returns [{ r, s, m }]. */
export function scanToolText(text) {
  const out = [];
  const seen = new Set();
  const add = (r, s, m = '') => { if (!seen.has(r)) { seen.add(r); out.push({ r, s, ...(m ? { m: String(m).slice(0, 120) } : {}) }); } };
  for (const line of String(text || '').split(/\r?\n/)) {
    if (TAGS.test(line)) add('hidden-text', 'high');
    if (BIDI.test(line)) add('bidi-control', 'high');
    if (ZW.test(line)) add('zero-width', 'medium');
    const inj = injectionIn(line, { code: true });
    if (inj) add('injection', 'high', inj.m);
    const s = line.match(SENSITIVE);
    if (s) add('sensitive-path', 'high', s[0]);
  }
  return out;
}
