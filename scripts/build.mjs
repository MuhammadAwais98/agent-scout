// Builds the site into dist/ from data/*.json: the home page, one page per repo, the code-check overview, the live
// check page, connect and about pages, sitemap, robots.txt, llms.txt and a compact catalog for the in-page search.
// Plain HTML, prerendered: every page works without JavaScript; the script only adds copy buttons, search and the
// live check. All text from GitHub is escaped.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS, loadData, makeCatalog } from '../lib/catalog.js';
import { TOOLS } from '../lib/mcp.js';
import { SIGNS } from '../lib/lure.js';
import { AGENTS, AGENT_BITS } from '../lib/agents.js';
import { CAPABILITIES, RULES } from '../lib/rules.js';
import { SITE, esc, num, short } from '../lib/util.js';
import { changeText } from '../lib/toolwatch.js';
import { INSTALL_RULES, PROVENANCE_NOTE } from '../lib/consistency.js';
import { PROMPTS } from '../lib/prompts.js';
import { VULN_NOTE } from '../lib/vulns.js';
import { ACCESS_RULES, NEEDS } from '../lib/access.js';
import { badgeMarkdown, badgeSvg, badgeValue, feedXml } from '../lib/badge.js';
import { CATEGORIES, categoryById } from '../lib/categories.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// BUILD_DATA and BUILD_OUT (tests): build from other data into another folder
const OUT = process.env.BUILD_OUT || join(ROOT, 'dist');
const data = loadData(process.env.BUILD_DATA || join(ROOT, 'data'));
const c = makeCatalog(data);
const S = c.stats();
const MCP_URL = `${SITE}/mcp`;
const GLAMA = 'https://glama.ai/mcp/connectors/io.github.MuhammadAwais98/agentscout';
// the owner's own LinkedIn profile (Muhammad Awais Siddique), where every post goes: "Follow on LinkedIn" in the footer
const LINKEDIN = 'https://www.linkedin.com/in/muhammad-awais-siddique-a45161378/';
const REGISTRY_NAME = 'io.github.MuhammadAwais98/agentscout';
const REGISTRY_URL = `https://registry.modelcontextprotocol.io/v0.1/servers?search=${REGISTRY_NAME}`;
const updated = c.meta.updated || new Date().toISOString();
const updatedDay = updated.slice(0, 10);
const VERSION = Date.parse(c.meta.ran || updated).toString(36); // cache-busting for the css and js
// The stylesheet goes inline in every page's <head>, so the first paint waits for no other request (the CSP's
// style-src allows 'unsafe-inline'). Comments and runs of white space are dropped; /assets/style.css is still built.
const CSS = readFileSync(join(ROOT, 'site', 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')
  .replace(/\s*([{};])\s*/g, '$1').replace(/([,:])\s/g, '$1').replace(/;}/g, '}').trim();
if (/<\/style/i.test(CSS)) throw new Error('style.css must not contain </style');

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const pages = [];
function emit(path, html, { sitemap = true } = {}) {
  const file = path.endsWith('/') ? join(OUT, path, 'index.html') : join(OUT, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  if (sitemap && path.endsWith('/')) pages.push(path);
}

const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14.5" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2"/><circle cx="16" cy="16" r="8.5" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width="2"/><path d="M16 16 L16 1.5 A14.5 14.5 0 0 1 29.6 11 Z" fill="#0b7a5f" fill-opacity=".85"/><circle cx="16" cy="16" r="2.6" fill="currentColor"/><circle cx="23.5" cy="9" r="2" fill="#3fcf9f"/></svg>`;
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#14181f"/><circle cx="16" cy="16" r="11" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="2"/><path d="M16 16 L16 5 A11 11 0 0 1 26.4 12.4 Z" fill="#3fcf9f"/><circle cx="16" cy="16" r="2.4" fill="#fff"/></svg>`;

const MOON = '<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
const SUN = '<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
// a letter avatar for a repo's owner, in a colour from its name (no request to GitHub: the CSP allows no other images)
const hue = (s) => { let h = 0; for (const ch of String(s).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
const avatar = (repo) => { const o = String(repo).split('/')[0] || '?'; return `<span class="av" style="--h:${hue(o)}" aria-hidden="true">${esc(o.replace(/[^a-z0-9]/gi, '').charAt(0) || '?')}</span>`; };
// SolutionWing's videos card (<sw-videos>, home page only): the channel's latest videos, Subscribe on YouTube and
// Follow on Instagram. The script and the videos come from www.solutionwing.pk, the thumbnails from i.ytimg.com (CSP).
const SW_VIDEOS_JS = 'https://www.solutionwing.pk/embed/videos.js';
const NAV = [['/', 'Home'], ['/#rising', 'Trending'], ['/#new', 'New'], ['/c/', 'Categories'], ['/safety/', 'Code checks'], ['/fakes/', 'Fake repos'], ['/check/', 'Check a repo'], ['/about/', 'About']];

function layout({ title, description, path, body, jsonld = null, noindex = false, head = '' }) {
  const url = `${SITE}${path}`;
  const full = title === 'AgentScout' ? 'AgentScout: new MCP servers and Agent Skills, checked before you install' : `${title} · AgentScout`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<meta property="og:type" content="website">
<meta property="og:site_name" content="AgentScout">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#14181f">
<link rel="alternate" type="application/atom+xml" title="AgentScout: fakes, tool list changes and package changes" href="/feed.xml">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${CSS}</style>
<script src="/assets/theme.js?v=${VERSION}"></script>
${head}${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>\n` : ''}</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap"><div class="bar">
<a class="brand" href="/">${LOGO}<span>AgentScout</span><small>by SolutionWing</small></a>
<nav class="nav" aria-label="Main">${NAV.map(([h, l]) => `<a href="${h}"${h === path ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
<button type="button" class="theme" id="theme" hidden aria-label="Dark mode" aria-pressed="false">${MOON}${SUN}</button>
<a class="cta" href="/connect/">Add to your agent</a>
</div></div></header>
<main id="main">
${body}
</main>
<footer class="foot"><div class="wrap">
<div>AgentScout is a <a href="https://www.solutionwing.pk/">SolutionWing</a> project. Data from GitHub and the official MCP Registry, refreshed daily. Last update ${esc(updatedDay)}.<br>Not affiliated with GitHub, Anthropic or the projects listed. The code checks are automated and can be wrong both ways.</div>
<nav aria-label="Footer"><a href="/connect/">MCP server</a><a href="/c/">Categories</a><a href="/compare/">Compare</a><a href="/safety/">Code checks</a><a href="/about/">How it works</a><a href="/feed.xml">Feed</a><a href="/llms.txt">llms.txt</a><a href="/privacy/">Privacy</a><a href="https://github.com/MuhammadAwais98/agent-scout">GitHub</a><a href="${GLAMA}">On Glama</a><a class="foot-li" href="${LINKEDIN}" target="_blank" rel="noopener noreferrer me"><svg class="ic" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="3.5"/><path d="M8 10.5V17M8 7.5v.01M12 17v-6.5M12 13.5c0-1.8 1.1-3 2.6-3S17 11.7 17 13.5V17"/></svg>Follow on LinkedIn</a></nav>
</div></footer>
<script src="/assets/app.js?v=${VERSION}" defer></script>
<script src="/count.js" defer></script>
</body>
</html>
`;
}

const codeBlock = (code, { tpl = false, label = '' } = {}) =>
  `<div class="codeblock">${label ? `<p class="step-label">${esc(label)}</p>` : ''}<div class="codewrap"><pre class="code${tpl ? ' tpl' : ''}"><code>${esc(code)}</code></pre><button type="button" class="copy" data-copy>Copy</button></div></div>`;

const APP_NOTE = 'An app or library that supports MCP: only its plain "mcp" GitHub topic says MCP, and neither the MCP Registry, a live tool list nor a server.json in the repo shows an MCP server.';
const kindBadge = (k, app = false) => (app ? `<span class="badge" title="${esc(APP_NOTE)}">App with MCP</span>` : k === 'skill' ? '<span class="badge skill">Skill</span>' : k === 'mcp-server' ? '<span class="badge mcp">MCP</span>' : '<span class="badge">Repo</span>');
const lvlBadge = (s) => (s ? `<span class="lvl lvl-${s.level}">${esc(LEVELS[s.level])}</span>` : '<span class="lvl lvl-none">Not checked yet</span>');
const gainText = (g) => (g && g.v > 0 ? `<span class="gain" title="Stars gained since ${esc(g.since)}">+${short(g.v)} ★ ${g.days}d</span>` : '');
const nameHtml = (repo) => { const [o, n] = repo.split('/'); return `<span class="own">${esc(o)}/</span>${esc(n)}`; };
const pagePath = (repo) => `/t/${repo}/`;

function row(it, i, { rank = true } = {}) {
  const s = c.scanOf(it);
  return `<li class="row">${rank ? `<span class="rank">${i + 1}</span>` : ''}${avatar(it.repo)}<a class="row-main" href="${esc(pagePath(it.repo))}"><span class="row-name">${nameHtml(it.repo)}</span><span class="row-desc">${esc(it.desc || 'No description.')}</span></a><span class="row-meta">${kindBadge(it.kind, c.appOf(it))}${gainText(c.gain(it))}<span class="starc">★ ${short(it.stars)}</span>${lvlBadge(s)}</span></li>`;
}
const rows = (list, opts) => (list.length ? `<ol class="rows${opts?.rank === false ? ' plain' : ''}">${list.map((it, i) => row(it, i, opts)).join('')}</ol>` : '<p class="empty">Nothing here yet.</p>');

const connectCmd = `claude mcp add --transport http agentscout ${MCP_URL}`;
// the Claude Code plugin: .claude-plugin/marketplace.json (marketplace "agentscout") and plugins/agentscout
// the workflow shown on /connect/ for the GitHub Action (github.com/MuhammadAwais98/agentscout-action)
const ACTION_YAML = `name: MCP check
on:
  pull_request:
permissions:
  contents: read
  pull-requests: write
jobs:
  agentscout:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: MuhammadAwais98/agentscout-action@v1
        with:
          comment: true
          fail-on: fake`;
const pluginCmds = ['/plugin marketplace add MuhammadAwais98/agent-scout', '/plugin install agentscout@agentscout'];

/** The red box on the page of a repo that looks like a fake look-alike. */
const lureBox = (l) => `<div class="alert" role="alert"><p class="alert-title">⚠ ${esc(l.verdict)}</p><p>${esc(l.advice)}</p>
<ul>${l.signs.map((x) => `<li><b>${esc(x.sign)}.</b> ${esc(x.why)}</li>`).join('')}</ul>
<p class="fine">Part of: ${esc(l.campaign)}. These are signs, not proof: we do not download or run what such a repo links to. <a href="/fakes/">All fake repos we found</a> · <a href="https://github.com/MuhammadAwais98/agent-scout/issues">Report a wrong result</a></p></div>`;

/* ---------------- home ---------------- */
const rising = c.trending({ limit: 12 });
const newest = c.newest({ days: 7, limit: 12 });
const firstList = c.search({ sort: 'rising', limit: 30 });

emit('/', layout({
  title: 'AgentScout',
  description: `New MCP servers and Agent Skills every day, with real star growth, exact install commands and an automated check of their code. ${num(S.tracked)} tracked. Add it to Claude Code, Cursor or VS Code as an MCP server.`,
  path: '/',
  head: `<script src="${SW_VIDEOS_JS}" defer></script>
`,
  jsonld: { '@context': 'https://schema.org', '@type': 'WebSite', name: 'AgentScout', url: `${SITE}/`, publisher: { '@type': 'Organization', name: 'SolutionWing', url: 'https://www.solutionwing.pk/' } },
  body: `<div class="wrap">
<div class="hero"><div>
<span class="eyebrow"><span class="pulse"></span>Updated ${esc(updatedDay)} · ${num(S.tracked)} MCP servers and skills</span>
<h1>What's new for your AI agent, and is it safe to install?</h1>
<p class="lead">Every day AgentScout finds new MCP servers and Agent Skills on GitHub, measures how fast they grow, gives you the exact install command, and checks their code for hidden instructions, leaked keys and risky install scripts.</p>
</div>
<div class="hero-side connect">
<span class="connect-label">Give your agent today's data. Add AgentScout to Claude Code, or <a href="/connect/">to Claude, Cursor or VS Code</a>:</span>
${codeBlock(connectCmd)}
</div>
</div>
<div class="stats">
<div class="stat"><b>${num(S.tracked)}</b><span>MCP servers and skills tracked</span></div>
<div class="stat"><b>${S.newWeek.mcp != null ? num(S.newWeek.mcp) : '–'}</b><span>new MCP server repos on GitHub this week, and ${S.newWeek.skills != null ? num(S.newWeek.skills) : '–'} new skill repos</span></div>
<div class="stat"><b>${num(S.scanned)}</b><span>repos with a code check</span></div>
<div class="stat"><b>${num(S.liveTools)}</b><span>hosted servers with a live tool list</span></div>
</div>
${S.fakes ? `<p class="note alert-line"><b>⚠ ${num(S.fakes)} fake look-alike repos</b> in ${num(S.fakeCampaigns)} campaign${S.fakeCampaigns === 1 ? '' : 's'}: copied names, stars in a batch, downloads outside the repo. We leave them out of every list. <a href="/fakes/">See them</a></p>\n` : ''}<p class="fine">New repos: public GitHub repos tagged as an MCP server or as a skill and created in the last 7 days; a repo with both tags is in both numbers (GitHub search, ${esc((c.meta.totals?.newMcp?.at || updated).slice(0, 10))}). Star growth comes from our own daily measurements since ${esc(S.firstDay || updatedDay)}.</p>
</div>

<div class="wrap home-pair">
<section id="rising"><div class="wrap">
<div class="sec-head"><h2>Rising this week</h2><p>Most stars gained per day, from our daily measurements. Each row shows its own window: up to the last 7 days, or since the repo was created.</p></div>
${rows(rising)}
</div></section>

<section id="new"><div class="wrap">
<div class="sec-head"><h2>New this week</h2><p>Created in the last 7 days, most starred first.</p></div>
${rows(newest)}
</div></section>
</div>

<section id="browse"><div class="wrap">
<div class="sec-head"><h2>Browse all</h2><p class="count" id="cat-count">${num(S.tracked)} repos</p></div>
<p class="fine">Or browse by <a href="/c/">category</a> (${CATEGORIES.map((x) => `<a href="/c/${x.id}/">${esc(x.label.toLowerCase())}</a>`).slice(0, 5).join(', ')}…), or <a href="/compare/">compare up to 4 repos</a> side by side.</p>
<form class="filters" id="catalog-form" role="search">
<input type="search" name="q" placeholder="Search: postgres, pdf, figma, browser…" aria-label="Search MCP servers and skills">
<select name="kind" aria-label="Kind"><option value="any">MCP servers and skills</option><option value="mcp-server">MCP servers</option><option value="skill">Skills</option></select>
<select name="agent" aria-label="Works with"><option value="">Any agent</option>${Object.entries(AGENTS).map(([id, l]) => `<option value="${AGENT_BITS[id]}">${id === 'mcp' ? 'Any MCP client' : `For ${esc(l)}`}</option>`).join('')}</select>
<select name="sort" aria-label="Order"><option value="rising">Rising</option><option value="stars">Most stars</option><option value="new">Newest</option><option value="updated">Latest commit</option></select>
<label class="check"><input type="checkbox" name="safe"> No issues found only</label>
</form>
<div id="catalog">${rows(firstList, { rank: false })}</div>
<div class="more"><button type="button" class="btn" id="cat-more" hidden>Show more</button></div>
</div></section>

<section><div class="wrap cols">
<div class="panel"><h3>Ask your agent</h3><p class="fine">With AgentScout added, ask in plain words:</p>
<p class="ask">"Which MCP server should I use for Postgres? Check it before we install it."</p>
<p class="ask">"What new Agent Skills came out this week?"</p>
<p class="ask">"Is github.com/owner/repo safe to add?"</p>
<a class="btn primary" href="/connect/">Connect AgentScout</a></div>
<div class="panel"><h3>What the code check looks for</h3>
<p class="fine">${Object.values(RULES).slice(0, 6).map((r) => esc(r.title)).join(' · ')} · and more.</p>
<p class="fine">${num(S.clean)} with no issues found, ${num(S.review)} with something to review, ${num(S.attention)} that need attention.</p>
<a class="btn" href="/safety/">See all code checks</a></div>
</div></section>

<section id="videos"><div class="wrap"><sw-videos></sw-videos></div></section>`,
}));

/* ---------------- one page per repo ---------------- */
function spark(series) {
  if (series.length < 2) return '';
  const W = 300; const H = 34; const P = 3;
  const vs = series.map(([, v]) => v); const lo = Math.min(...vs); const hi = Math.max(...vs);
  const x = (i) => P + (i * (W - 2 * P)) / (series.length - 1);
  const y = (v) => (hi === lo ? H / 2 : H - P - ((v - lo) * (H - 2 * P)) / (hi - lo));
  const pts = series.map(([, v], i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Stars from ${esc(series[0][0])} (${num(series[0][1])}) to ${esc(series.at(-1)[0])} (${num(series.at(-1)[1])})"><polyline points="${pts}" fill="none" stroke="var(--accent-2)" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
const sparkNote = (series) => (series.length < 2 ? '' : `<p class="fine" style="margin:10px 0 0">Stars measured by AgentScout on ${series.length} days, ${esc(series[0][0])} to ${esc(series.at(-1)[0])}.</p>`);
// "25 Dec 2026", or "25 Dec" (in UTC, as the data's own dates)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dmy = (iso, year = true) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ''}`; };

const where = (f) => (f.file.startsWith('tool:') ? `live tool ${f.file.slice(5)}` : `${f.file}:${f.line}`);

/** The changes seen in a hosted server's tool list, newest first (toolwatch.js). */
function changesHtml(t) {
  if (!t.since) return '';
  const ch = t.changes || [];
  const since = esc(String(t.since).slice(0, 10));
  if (!ch.length) return `<p class="fine" id="changes"><b>Tool changes:</b> none seen since ${since}.</p>
`;
  return `<div class="changes" id="changes"><h3>Tool changes</h3><p class="fine">What a model reads about each tool (name, description, parameters, hints), compared every day since ${since}. The last ${ch.length === 1 ? 'change' : `${ch.length} changes`}, newest first:</p><ul class="fine">${ch.map((x) => `<li><b>${esc(x.at.slice(0, 10))}</b>: ${esc(changeText(x))}${x.version ? ` · server ${esc(x.version[0])} → ${esc(x.version[1])}` : ''}${x.flagged ? ` · <span class="sev sev-high">now flagged</span> ${x.flagged.map((n) => `<code>${esc(n)}</code>`).join(', ')}` : ''}${x.was?.length ? `<details><summary>What the changed description${x.was.length === 1 ? '' : 's'} said before</summary>${x.was.map((w) => `<p><code>${esc(w.name)}</code>: ${esc(w.desc)}</p>`).join('')}</details>` : ''}</li>`).join('')}</ul></div>
`;
}

function toolsHtml(v) {
  const t = v.liveTools;
  if (!t) return '';
  if (!t.ok) return `<section id="tools" class="card"><h2>Tools</h2><div style="margin-top:12px"><p class="note">We asked the hosted server at <code>${esc(t.url)}</code> on ${esc(String(t.at).slice(0, 10))}; ${/sign-in|HTTP 40[13]/.test(t.error) ? 'it needs a sign-in or an API key, so its tools cannot be listed without one' : `it did not answer (${esc(t.error)})`}.</p></div></section>`;
  const list = t.tools || [];
  return `<section id="tools" class="card"><div class="sec-head"><h2>Tools</h2><p>${num(t.count)} tool${t.count === 1 ? '' : 's'}, asked live from <code>${esc(t.url)}</code> on ${esc(String(t.at).slice(0, 10))}${t.server?.name ? ` (${esc(t.server.name)}${t.server.version ? ` ${esc(t.server.version)}` : ''})` : ''}.</p></div>
${t.lastTry ? `<p class="note warn">The server did not answer on ${esc(String(t.lastTry.at).slice(0, 10))} (${esc(t.lastTry.error)}); this is the last list it gave.</p>` : ''}
<div class="tools">${list.map((x) => `<details class="tool"><summary><span class="tool-name">${esc(x.name)}</span>${x.title ? ` <span class="tool-title">${esc(x.title)}</span>` : ''}${x.ro ? ' <span class="badge">read-only</span>' : ''}${x.destructive ? ' <span class="badge warnb">can change or delete</span>' : ''}<span class="tool-desc">${esc(x.desc.slice(0, 180))}${x.desc.length > 180 ? '…' : ''}</span></summary>
<div class="tool-body"><p>${esc(x.desc || 'No description.')}</p>${x.params.length ? `<table class="findings params"><thead><tr><th>Parameter</th><th>Type</th><th>Description</th></tr></thead><tbody>${x.params.map((p) => `<tr><td class="where">${esc(p.n)}${p.req ? ' <b title="required">*</b>' : ''}</td><td>${esc(p.t || '–')}</td><td>${esc(p.d || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="fine">No parameters.</p>'}</div></details>`).join('')}</div>
${t.count > list.length ? `<p class="fine">Showing ${list.length} of ${num(t.count)} tools.</p>` : ''}
${changesHtml(t)}<p class="fine">This is the list the server itself gives to an MCP client, read without calling any tool. "read-only" and "can change or delete" are the server's own hints. A server can give different tools to different clients, or change them later.</p></section>`;
}

/** What runs by itself (Claude Code hooks) and what a skill asks for, as facts next to the findings. */
function runsHtml(s) {
  const r = s.runs;
  const out = [];
  if (r) out.push(`<div class="runs"><p class="fine"><b>Runs automatically</b> (Claude Code hooks, without asking):</p><ul class="fine">${r.hooks.map((h) => `<li>on ${esc(h.on)}${h.matcher ? ` (for ${esc(h.matcher)})` : ''}: <code>${esc(h.command)}</code> <a href="${esc(h.link)}" rel="nofollow noopener">${esc(`${h.file}:${h.line}`)}</a></li>`).join('')}</ul>${r.total > r.hooks.length ? `<p class="fine">Showing ${r.hooks.length} of ${num(r.total)} hooks.</p>` : ''}</div>`);
  if (s.tools) out.push(`<p class="fine"><b>Asks for these tools:</b> ${s.tools.map((x) => `<code>${esc(x)}</code>`).join(', ')}</p>`);
  if (s.scripts) out.push(`<p class="fine"><b>Ships ${num(s.scripts)} script${s.scripts === 1 ? '' : 's'}</b> in its skill's scripts/ folder.</p>`);
  return out.length ? `${out.join('\n')}\n` : '';
}

function ringSvg(n) {
  return `<svg class="ring" viewBox="0 0 78 78" aria-hidden="true"><circle class="bg" cx="39" cy="39" r="32"/><circle class="fg" cx="39" cy="39" r="32" opacity=".9"/><text x="39" y="42" text-anchor="middle">${n > 99 ? '99+' : n}</text><text class="s" x="39" y="56" text-anchor="middle">finding${n === 1 ? '' : 's'}</text></svg>`;
}
function safetyHtml(v) {
  const s = v.safety;
  if (!s) return `<p class="note">Not checked yet. Popular repos are checked first; <a href="/check/?repo=${encodeURIComponent(v.repo)}">check this one now</a>.</p>`;
  const items = s.items || [];
  const meta = `${num(s.filesRead)} files read · checked ${esc(String(s.scanned).slice(0, 10))}${s.checked?.commit ? ` at commit <a href="${esc(s.checked.commitUrl)}" rel="nofollow noopener"><code>${esc(s.checked.commit.slice(0, 7))}</code></a>` : ''}`;
  return `<div class="verdict v-${esc(s.level)}">${ringSvg(s.findings)}<div><b class="big">${esc(s.label)}</b><p>${s.findings ? `${num(s.findings)} finding${s.findings === 1 ? '' : 's'}. A finding means a person should look at that line, not that the code is harmful.` : 'None of our checks matched in the files we read.'} "No issues found" is not a guarantee either.</p><p class="fine" style="margin-top:4px">${meta}</p></div></div>
${s.caps?.length && !v.access ? `<p class="fine">What the code can do: ${s.caps.map((x) => `<span class="badge">${esc(x)}</span>`).join(' ')}</p>` : ''}
${runsHtml(s)}${items.length ? `<div class="flist">${items.map((f) => `<div class="finding"><span class="sev sev-${esc(f.severity)}">${esc(f.severity)}</span><b>${esc(f.title)}</b><span class="why">${esc(f.why)}</span>${f.match ? `<span class="match">${esc(f.match)}</span>` : ''}<span class="where"><a href="${esc(f.link)}" rel="nofollow noopener">${esc(where(f))}</a></span></div>`).join('')}</div>${s.findings > items.length ? `<p class="fine">Showing ${items.length} of ${num(s.findings)} findings.</p>` : ''}` : ''}
<p class="fine">Automated pattern checks of up to 30 files (hooks, code, SKILL.md, package files), and up to 6 more that a hook runs. A finding means a person should look at that line; tests and examples count lower. <a href="/about/#checks">How the checks work</a> · <a href="/check/?repo=${encodeURIComponent(v.repo)}&amp;fresh=1">Check again now</a></p>`;
}

/** Next to the commands: what the code check read (date, commit), and that it read the source, not the package. */
function checkLine(v) {
  const ck = v.safety?.checked;
  const pin = v.install.pin;
  const what = !ck ? 'Code check: not checked yet.'
    : ck.toolsOnly ? esc(ck.text)
      : `<a href="#check">Code check: ${esc(ck.label)} on ${esc(ck.date)}</a>, ${ck.commit ? `GitHub source at commit <a href="${esc(ck.commitUrl)}" rel="nofollow noopener"><code>${esc(ck.commit.slice(0, 7))}</code></a>` : esc(ck.source)}.`;
  const pkg = pin?.type === 'git' && ck && !ck.toolsOnly ? ' The git commands fetch this same commit, so you get exactly the code that was checked.'
    : pin && ck && !ck.toolsOnly ? ` The check read the repo's source on GitHub, not the package. ${pin.version ? `The pinned version is the one the MCP Registry lists: it usually matches that source, but this is not guaranteed.` : 'The registry gives no fixed version, so the package you get may be newer than the source we checked.'}` : '';
  return `<p class="fine check-line" style="margin-top:12px">${what}${pkg}</p>`;
}

/** Where the registry entry, the package and the repo disagree (consistency.js), next to the commands. */
function installChecksHtml(list, compared) {
  if (!list?.length) return !compared ? '' : '<p class="fine" id="install-checks"><b>Install checks:</b> the registry entry, the package and the repo agree on everything we compare.</p>\n';
  const sev = (s) => (s === 'note' ? '<span class="badge">note</span>' : `<span class="sev sev-${esc(s)}">${esc(s)}</span>`);
  return `<div class="install-checks" id="install-checks"><h3>Install checks</h3><ul class="fine">${list.map((x) => `<li>${sev(x.s)} <b>${esc(x.title)}.</b> ${esc(x.text)}<span class="why">${esc(x.why)}</span></li>`).join('')}</ul></div>
`;
}

/** The check of the commit an npm package was built from (when the daily check read another commit). */
function releaseHtml(r) {
  if (!r) return '';
  const sev = (s) => `<span class="sev sev-${esc(s)}">${esc(s)}</span>`;
  return `<section class="rel" id="release"><h2>The release you install, checked</h2><div class="big">${esc(r.package)} <small>${esc(r.version)}</small></div>
<div class="flow"><span>npm<b>${esc(r.version)}</b></span><i aria-hidden="true">→</i><span>built from<b>${esc(r.commit.slice(0, 7))}</b></span><i aria-hidden="true">→</i><span>checked<b>${esc(dmy(r.at, false))}</b></span></div>
<p class="res r-${esc(r.level)}">${esc(r.label)} in that commit${r.findings ? ` · ${num(r.findings)} finding${r.findings === 1 ? '' : 's'}` : ''}</p>
<p>${esc(r.package)} ${esc(r.version)} was built from commit <a href="${esc(r.commitUrl)}" rel="nofollow noopener"><code>${esc(r.commit.slice(0, 7))}</code></a>, as npm's provenance statement says. AgentScout checked that commit on ${esc(String(r.at).slice(0, 10))}. The code check on this page is for the default branch.</p>${r.items.length ? `<ul class="fine">${r.items.slice(0, 8).map((f) => `<li>${sev(f.severity)} <b>${esc(f.title)}</b> at <a href="${esc(f.link)}" rel="nofollow noopener"><code>${esc(`${f.file}:${f.line}`)}</code></a></li>`).join('')}</ul>` : ''}</section>
`;
}

/** Known advisories (OSV.dev) for the package version the install command runs. */
const vulnWhere = (x) => (x.dep ? `in ${x.dep.direct ? 'its dependency' : 'an indirect dependency'} ${x.dep.name} ${x.dep.version} (of ${x.package} ${x.version})` : `in ${x.package} ${x.version}`);
const scopeText = (scope) => scope.map((s) => `${s.package} ${s.version}${s.tree ? ` and its ${num(s.depCount || 0)} dependencies` : ' (deps.dev has no dependency tree for this version, so only the package)'}`).join('; ');
function vulnsHtml(list, scope) {
  if (!list?.length) return scope?.length ? `<section class="card" id="vulns"><h2>Known vulnerabilities</h2><div class="bignum" style="margin-top:12px"><b>0</b><p>OSV.dev lists none for ${esc(scopeText(scope))}, on ${esc(String(scope[0].at || '').slice(0, 10))}. This does not mean they are safe.</p></div></section>
` : '';
  const sev = (s) => (s === 'unknown' ? '<span class="badge">severity not given</span>' : `<span class="sev sev-${esc(s)}">${esc(s)}</span>`);
  return `<section class="card" id="vulns"><h2>Known vulnerabilities in this version</h2><div class="bignum" style="margin-top:12px"><b class="has">${num(list.length)}</b><p>advisor${list.length === 1 ? 'y' : 'ies'} in OSV.dev for the version the install command runs.</p></div><ul class="fine">${list.slice(0, 12).map((x) => `<li>${sev(x.severity)} <a href="${esc(x.link)}" rel="nofollow noopener">${esc(x.id)}</a>${x.cve ? ` (${esc(x.cve)})` : ''} ${esc(vulnWhere(x))}: ${esc((x.summary || 'No summary').replace(/([^.!?])$/, '$1.'))}${x.fixed.length ? ` Fixed in ${esc(x.fixed.join(', '))}.` : ' No fixed version listed.'}</li>`).join('')}</ul>${list.length > 12 ? `<p class="fine">And ${num(list.length - 12)} more on OSV.dev.</p>` : ''}<p class="fine why">Looked up: ${esc(scopeText(scope || []))}. ${esc(VULN_NOTE)}</p></section>
`;
}

/** What the code can touch, and where that is more than its job needs (access.js). */
const ACCESS_NOTE = 'A hint for a person, not a verdict: the capability can sit in a build script or an optional feature. Only your client (permissions, a sandbox, a container) can limit what a server or skill actually does.';
const CAP_SHORT = { shell: 'Shell', files: 'Files', network: 'Network', browser: 'Browser' };
const ICON = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CAP_ICON = {
  shell: ICON('<path d="M4 17l6-5-6-5M12 19h8"/>'),
  files: ICON('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>'),
  network: ICON('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
  browser: ICON('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>'),
};
function accessHtml(it, v) {
  const a = v.access;
  if (!a) return '';
  const ref = v.safety?.checked?.commit || encodeURIComponent(it.branch || 'HEAD');
  const line = (w) => { const m = String(w || '').match(/^(.*):(\d+)$/); return m ? ` <a href="https://github.com/${esc(it.repo)}/blob/${esc(ref)}/${m[1].split('/').map(encodeURIComponent).join('/')}#L${m[2]}" rel="nofollow noopener"><code>${esc(w)}</code></a>` : ''; };
  const needs = new Set(v.categories.flatMap((id) => NEEDS[id] || []));
  const meters = Object.keys(CAPABILITIES).map((id) => {
    const hit = a.canDo.find((x) => x.id === id);
    const over = !!hit && v.categories.length > 0 && !needs.has(id);
    return `<div class="meter${hit ? (over ? ' over' : ' on') : ''}"><span class="t">${CAP_ICON[id] || ''}${esc(CAP_SHORT[id] || id)}</span><span class="bar-m"></span><span class="st">${hit ? `${esc(over ? `${CAPABILITIES[id]}: more than its job usually needs` : CAPABILITIES[id])}${hit.where ? `<br>first seen at${line(hit.where)}` : ''}` : 'Not seen'}</span></div>`;
  }).join('');
  const none = a.canDo.length ? '' : '<p class="fine" style="margin-top:12px">The code check found no code that runs shell commands, writes or deletes files, talks to the network or drives a browser.</p>';
  const job = v.categories.length ? `<p class="fine" style="margin-top:12px">Its job, from its description, topics and tool names: ${v.categories.map((id) => `<a class="badge" href="/c/${id}/">${esc(categoryById(id).label)}</a>`).join(' ')}</p>` : '<p class="fine" style="margin-top:12px">Its description, topics and tool names put it in no category, so its access is not compared with a job.</p>';
  const sev = (s) => (s === 'note' ? '<span class="badge">note</span>' : `<span class="sev sev-${esc(s)}">${esc(s)}</span>`);
  const checks = a.checks.length ? `<div class="install-checks"><ul class="fine">${a.checks.map((x) => `<li>${sev(x.s)} <b>${esc(x.title)}.</b> ${esc(x.text)}<span class="why">${esc(x.why)}</span></li>`).join('')}</ul></div>` : (v.categories.length || v.liveTools?.ok || v.kind === 'skill' ? '<p class="job">Nothing it can do is more than its job usually needs.</p>' : '');
  return `<section id="access" class="card"><div class="head-row"><h2>What it can touch</h2><p class="fine">from the code check, set against its job</p></div><div class="meters">${meters}</div>${none}${checks}${job}<p class="fine">${esc(ACCESS_NOTE)} <a href="/about/#access">How this is worked out</a></p></section>
`;
}

/** The README badge for the repo's owner, with the Markdown to copy. */
function badgeHtml(repo, v) {
  const b = badgeValue({ level: v.safety?.level, at: v.safety?.scanned });
  return `<section id="badge" class="card"><h2>README badge</h2>
<p style="margin:12px 0 8px"><img src="/badge/${esc(repo)}.svg" alt="AgentScout check: ${esc(b.text)}" height="20"></p>
<p class="fine">For the repo's owner: the badge shows what the last code check found and on which day, and is rebuilt every day. "No issues found" means nothing the checks look for matched, not that the code is safe.</p>
${codeBlock(badgeMarkdown(SITE, repo), { label: 'Markdown for the README' })}</section>
`;
}

function installHtml(v) {
  const ins = v.install;
  return `<p class="note${ins.source === 'template' ? ' warn' : ''}">${esc(ins.note)}${ins.source === 'registry' ? ` Registry name: <code>${esc(ins.registryName)}</code>${ins.version ? `, version ${esc(ins.version)}` : ''}.` : ''}</p>
<div class="steps"${ins.blocks.length > 1 && ins.blocks.every((b) => b.label) ? ' data-tabs' : ''}>${ins.blocks.map((b) => codeBlock(b.code, { tpl: b.tpl, label: b.label })).join('')}</div>
${checkLine(v)}
${installChecksHtml(ins.checks, ins.compared)}${ins.provenance ? `<p class="fine" id="provenance"><b>npm provenance:</b> ${ins.provenance.map((p) => esc(p.text)).join(" ")} ${esc(PROVENANCE_NOTE)}</p>
` : ""}${ins.env.length ? `<p class="fine" style="margin-top:12px">Variables: ${ins.env.map((e) => `<code>${esc(e.n)}</code>${e.req ? ' (required)' : ''}${e.sec ? ' (secret)' : ''}`).join(', ')}</p>` : ''}
<p class="fine" style="margin-top:12px"><a href="${esc(v.github)}#readme" rel="noopener">Read the README</a> before you install anything.</p>`;
}

/** The left column: the repo's first category (or the week's risers), most starred first, this repo marked. */
const NB_COUNTS = c.categoryCounts();
const nbLists = new Map();
const LVL_DOT = (s) => (s ? s.level : 'none');
function neighboursHtml(it, v) {
  if (v.lure) return '';
  const cat = v.categories[0] || '';
  if (!nbLists.has(cat)) nbLists.set(cat, cat ? c.search({ category: cat, sort: 'stars', limit: 8 }) : c.trending({ limit: 8 }));
  let list = nbLists.get(cat);
  if (!list.some((x) => x.repo === it.repo)) list = [...list.slice(0, 7), it].sort((a, b) => b.stars - a.stars);
  const head = cat ? `<a href="/c/${cat}/">${esc(categoryById(cat).label)}</a><small>${num(NB_COUNTS[cat])} repos</small>` : '<a href="/#rising">Rising this week</a>';
  return `<aside class="card nb" aria-label="More repos like this"><h2>${head}</h2><ol>${list.map((x) => {
    const s = c.scanOf(x); const gx = c.gain(x); const [, n] = x.repo.split('/');
    return `<li><a href="${esc(pagePath(x.repo))}"${x.repo === it.repo ? ' aria-current="page"' : ''}>${avatar(x.repo)}<span class="t"><b>${esc(n)}</b><span>★ ${short(x.stars)}${gx && gx.v > 0 ? ` · +${short(gx.v)}` : ''}</span></span><span class="dot dot-${esc(LVL_DOT(s))}" role="img" aria-label="${esc(s ? LEVELS[s.level] : 'Not checked yet')}" title="${esc(s ? LEVELS[s.level] : 'Not checked yet')}"></span></a></li>`;
  }).join('')}</ol><p class="fine legend"><span><span class="dot dot-clean"></span>No issues found</span><span><span class="dot dot-review"></span>Review suggested</span><span><span class="dot dot-attention"></span>Needs attention</span></p></aside>`;
}

/** The right column's facts. */
function glanceHtml(v) {
  let host = '';
  try { host = v.home ? new URL(v.home).host.replace(/^www\./, '') : ''; } catch { host = ''; }
  const kv = [['Created', dmy(v.created) || '–'], ['Forks', num(v.forks)], ['Open issues and PRs', num(v.issues)], ['Licence', v.license || 'None found'], ...(v.lang ? [['Language', v.lang]] : []), ['MCP Registry', v.inRegistry ? 'Listed' : 'Not listed'], ...(v.liveTools?.ok ? [['Live tools', num(v.liveTools.count)]] : [])];
  return `<section class="card"><h2>At a glance</h2><dl class="kv" style="margin-top:8px">${kv.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${esc(x)}</dd></div>`).join('')}${host && !v.lure ? `<div><dt>Home page</dt><dd><a href="${esc(v.home)}" rel="nofollow noopener">${esc(host)}</a></dd></div>` : ''}</dl>${v.topics.length ? `<p class="fine" style="margin-top:10px">Topics: ${v.topics.map((t) => esc(t)).join(', ')}</p>` : ''}</section>`;
}
for (const it of c.items) {
  const v = c.view(it, { full: true });
  const g = v.gain;
  const kindName = v.app ? 'app with MCP support' : v.kind === 'skill' ? 'Agent Skill' : 'MCP server';
  const chips = [kindBadge(v.kind, v.app), v.safety && !v.lure ? lvlBadge(v.safety) : '', v.license ? `<span class="badge">${esc(v.license)}</span>` : '<span class="badge">No licence found</span>', v.lang ? `<span class="badge">${esc(v.lang)}</span>` : '', v.inRegistry ? '<span class="badge">In the MCP Registry</span>' : '', v.archived ? '<span class="badge">Archived</span>' : '', v.stale ? '<span class="badge">No commit for a year</span>' : '', v.list ? '<span class="badge">List of links</span>' : '', v.lure ? '<span class="badge badb">Likely fake</span>' : ''].filter(Boolean).join('');
  const agents = v.worksWith.length && !v.lure;
  const pushed = dmy(v.pushed);
  const tiles = `<div class="tiles">
<div class="tile"><span class="k">GitHub stars</span><span class="v">${num(v.stars)}</span>${spark(v.series)}</div>
<div class="tile"><span class="k">${g ? `Gained since ${esc(dmy(g.since, false) || g.since)}` : 'Star gain'}</span><span class="v${g && g.v > 0 ? ' up' : ''}">${g ? `${g.v >= 0 ? '+' : ''}${num(g.v)}` : '<small>measuring</small>'}</span>${g ? `<span class="sub">in ${g.days} days</span>` : ''}</div>
<div class="tile"><span class="k">Last commit</span><span class="v">${pushed ? `${esc(pushed.replace(/ \d{4}$/, ''))} <small>${esc(pushed.slice(-4))}</small>` : '–'}</span></div>
<div class="tile"><span class="k">${agents ? 'Works with' : 'Forks'}</span>${agents ? `<span class="v">${v.worksWith.length} <small>${v.worksWith.length === 1 ? 'agent' : 'agents'}</small></span><span class="agents">${v.worksWith.map((w) => `<i title="Seen: ${esc(w.seen)}">${esc(w.label)}</i>`).join('')}</span>` : `<span class="v">${num(v.forks)}</span>`}</div>
</div>`;
  const side = v.lure ? glanceHtml(v) : `${releaseHtml(v.install.release)}${vulnsHtml(v.install.vulns, v.install.vulnScope)}${glanceHtml(v)}${badgeHtml(it.repo, v)}`;
  emit(pagePath(it.repo), layout({
    title: `${it.repo}: ${kindName}`,
    description: `${it.repo}${v.desc ? `: ${v.desc}` : ''} ${num(v.stars)} stars${g && g.v > 0 ? `, +${num(g.v)} in ${g.days} days` : ''}. How to install it and what a check of its code found.`.slice(0, 300),
    path: pagePath(it.repo),
    noindex: !!v.lure, // never send search traffic to a fake
    jsonld: { '@context': 'https://schema.org', '@type': 'SoftwareSourceCode', name: it.repo, description: v.desc, codeRepository: v.github, ...(v.license ? { license: v.license } : {}), ...(v.lang ? { programmingLanguage: v.lang } : {}), dateCreated: v.created, dateModified: v.pushed },
    body: `<div class="wrap repo-grid${v.lure ? ' no-list' : ''}">
<div class="repo-main">
<div class="card">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">AgentScout</a> / <a href="/#browse">${v.app ? 'Apps with MCP support' : v.kind === 'skill' ? 'Skills' : 'MCP servers'}</a> / ${esc(it.repo)}</nav>
<div class="t-head">${avatar(it.repo)}<div>
<h1>${nameHtml(it.repo).replace('/</span>', '/</span><wbr>')}</h1>
<p class="t-desc">${esc(v.desc || 'No description on GitHub.')}</p>
</div></div>
${v.lure ? lureBox(v.lure) : ''}${v.app ? `<p class="fine">${esc(APP_NOTE)} It is left out of the MCP server lists and rankings; search still finds it. <a href="/about/#apps">Why</a></p>
` : ''}<div class="chips">${chips}</div>
${tiles}
${sparkNote(v.series)}
${agents ? `<p class="fine works">Works with: ${v.worksWith.map((w) => `<span class="badge" title="Seen: ${esc(w.seen)}">${esc(w.label)}</span>`).join(' ')} <span class="seen">Seen: ${v.worksWith.map((w) => `${esc(w.label)}: ${!/\s/.test(w.seen) ? `<code>${esc(w.seen)}</code>` : esc(w.seen)}`).join(' · ')}.</span></p>\n` : ''}${v.categories.length && !v.lure ? `<p class="fine works">Categories: ${v.categories.map((id) => `<a class="badge" href="/c/${id}/">${esc(categoryById(id).label)}</a>`).join(' ')} <span class="seen">From words in the name, description, topics and tool names.</span></p>
` : ''}<div class="actions"><a class="btn${v.lure ? '' : ' primary'}" href="${esc(v.github)}" rel="nofollow noopener">Open on GitHub</a>${v.home && !v.lure ? `<a class="btn" href="${esc(v.home)}" rel="nofollow noopener">Website</a>` : ''}${v.liveTools?.ok ? `<a class="btn" href="#tools">${num(v.liveTools.count)} tools</a>` : ''}<a class="btn" href="#install">Install</a><a class="btn" href="#check">Code check</a>${v.lure ? '' : `<a class="btn" href="/compare/?repos=${esc(it.repo)}">Compare</a>`}</div>
</div>
<section id="check" class="card"><h2 style="margin-bottom:14px">Code check</h2>${safetyHtml(v)}</section>
${v.lure ? '' : accessHtml(it, v)}<section id="install" class="card"><h2 style="margin-bottom:14px">Install</h2>${v.lure ? '<p class="note warn">No install steps: this repo looks like a fake look-alike. Do not install or download anything from it.</p>' : installHtml(v)}</section>
${toolsHtml(v)}
</div>
<div class="repo-side">${side}</div>
${neighboursHtml(it, v) ? `<div class="repo-list">${neighboursHtml(it, v)}</div>` : ''}
</div>`,
  }), { sitemap: !v.lure });
  // the README badge: what the last code check found and on which day, rebuilt every day
  emit(`/badge/${it.repo}.svg`, badgeSvg({ level: v.safety?.level, at: v.safety?.scanned, lure: !!v.lure }), { sitemap: false });
}

/* ---------------- code checks overview ---------------- */
const attention = c.scanned({ level: 'attention' });
const review = c.scanned({ level: 'review' });
const clean = c.scanned({ level: 'clean' });
const topRules = (it) => [...new Set((c.scanOf(it)?.findings || []).map((f) => RULES[f.r]?.title || f.r))].slice(0, 3).join(' · ');
const checkRow = (it) => `<li class="row">${avatar(it.repo)}<a class="row-main" href="${esc(pagePath(it.repo))}#check"><span class="row-name">${nameHtml(it.repo)}</span><span class="row-desc">${esc(topRules(it) || it.desc)}</span></a><span class="row-meta">${kindBadge(it.kind, c.appOf(it))}<span class="starc">★ ${short(it.stars)}</span>${lvlBadge(c.scanOf(it))}</span></li>`;
const flagged = c.installFlagged();
const flagRow = (it) => { const x = c.installChecksOf(it).filter((y) => y.s !== 'note'); return `<li class="row">${avatar(it.repo)}<a class="row-main" href="${esc(pagePath(it.repo))}#install-checks"><span class="row-name">${nameHtml(it.repo)}</span><span class="row-desc">${esc(x.map((y) => y.title).filter((t, i, a) => a.indexOf(t) === i).join(' · '))}</span></a><span class="row-meta">${kindBadge(it.kind, c.appOf(it))}<span class="starc">★ ${short(it.stars)}</span><span class="sev sev-${esc(x[0].s)}">${esc(x[0].s)}</span></span></li>`; };
const broad = c.accessFlagged();
const accessRow = (it) => { const x = c.accessOf(it).filter((y) => y.s === 'low'); return `<li class="row">${avatar(it.repo)}<a class="row-main" href="${esc(pagePath(it.repo))}#access"><span class="row-name">${nameHtml(it.repo)}</span><span class="row-desc">${esc(x.map((y) => y.text).join(' '))}</span></a><span class="row-meta">${kindBadge(it.kind, c.appOf(it))}<span class="starc">★ ${short(it.stars)}</span><span class="sev sev-low">low</span></span></li>`; };
const vulnerable = c.vulnFlagged();
const vulnCount = (it, s) => c.vulnsOf(it).filter((x) => x.severity === s).length;
const vulnRow = (it) => { const x = c.vulnsOf(it); const hi = vulnCount(it, 'high'); return `<li class="row">${avatar(it.repo)}<a class="row-main" href="${esc(pagePath(it.repo))}#vulns"><span class="row-name">${nameHtml(it.repo)}</span><span class="row-desc">${esc(`${x.length} advisor${x.length === 1 ? 'y' : 'ies'}; worst ${vulnWhere(x[0])}: ${x[0].summary}`)}</span></a><span class="row-meta">${kindBadge(it.kind, c.appOf(it))}<span class="starc">★ ${short(it.stars)}</span><span class="sev sev-${hi ? 'high' : 'medium'}">${hi ? `${hi} high` : 'medium'}</span></span></li>`; };
const changed = c.toolChanges({ days: 30 });
const changeRow = (it) => { const t = c.view(it).liveTools; const x = t.changes[0]; return `<li class="row">${avatar(it.repo)}<a class="row-main" href="${esc(pagePath(it.repo))}#changes"><span class="row-name">${nameHtml(it.repo)}</span><span class="row-desc">${esc(x.at.slice(0, 10))}: ${esc(changeText(x))}</span></a><span class="row-meta">${kindBadge(it.kind, c.appOf(it))}<span class="starc">★ ${short(it.stars)}</span>${x.flagged ? '<span class="sev sev-high">now flagged</span>' : ''}</span></li>`; };
const checkRows = (list, n = 60) => (list.length ? `<ol class="rows plain">${list.slice(0, n).map(checkRow).join('')}</ol>${list.length > n ? `<p class="fine">And ${num(list.length - n)} more, on each repo's page.</p>` : ''}` : '<p class="empty">None.</p>');
emit('/safety/', layout({
  title: 'Code checks of MCP servers and Agent Skills',
  description: `Automated checks of ${num(S.scanned)} MCP servers and Agent Skills for hidden instructions, invisible characters, keys in code and risky install scripts. Updated daily.`,
  path: '/safety/',
  body: `<div class="wrap prose"><h1>Code checks</h1>
<p class="lead">Before your agent installs an MCP server or a skill, it is worth knowing what is in it. Every day AgentScout reads the code of popular and new repos and runs plain pattern checks. Each finding links to the exact line, so you can judge it yourself.</p>
<div class="stats" style="max-width:none"><div class="stat"><b>${num(S.scanned)}</b><span>repos checked</span></div><div class="stat"><b>${num(S.clean)}</b><span>no issues found</span></div><div class="stat"><b>${num(S.review)}</b><span>review suggested</span></div><div class="stat"><b>${num(S.attention)}</b><span>needs attention</span></div></div>
<p class="fine">A finding is not a verdict. Security tools, tests and docs often contain the patterns they warn about. Read the line before you decide.</p>
<p class="fine">Each repo page also lists the Claude Code hooks that run by themselves (event and command), the tools a skill asks for in <code>allowed-tools</code> and how many scripts it ships. <a href="/about/#checks">Every check, in plain words</a></p></div>
<section id="access"><div class="wrap"><div class="sec-head"><h2>Can do more than its job needs</h2><p>The code runs shell commands while its description, topics and tool names put it in categories that do not usually need that, or its live tools all say they are read-only while the code writes files or runs commands, or a skill that reviews asks for tools that change files. ${esc(ACCESS_NOTE)}</p></div>${broad.length ? `<ol class="rows plain">${broad.slice(0, 60).map(accessRow).join('')}</ol>${broad.length > 60 ? `<p class="fine">And ${num(broad.length - 60)} more, on each repo's page.</p>` : ''}` : '<p class="empty">None found today.</p>'}</div></section>
<section id="vulns"><div class="wrap"><div class="sec-head"><h2>Known vulnerabilities in the installed version</h2><p>The npm or PyPI package version the install command runs, or one of its dependencies, has a high or medium advisory in OSV.dev. ${esc(VULN_NOTE)}</p></div>${vulnerable.length ? `<ol class="rows plain">${vulnerable.slice(0, 60).map(vulnRow).join('')}</ol>${vulnerable.length > 60 ? `<p class="fine">And ${num(vulnerable.length - 60)} more, on each repo's page.</p>` : ''}` : '<p class="empty">None found today.</p>'}</div></section>
<section><div class="wrap"><div class="sec-head"><h2>Registry, package and repo disagree</h2><p>The install command comes from the official MCP Registry; the code check reads the repo. These repos have a package that names another source repo (medium), or a README, package file, server.json, skill name or marketplace that does not match.</p></div>${flagged.length ? `<ol class="rows plain">${flagged.slice(0, 60).map(flagRow).join('')}</ol>${flagged.length > 60 ? `<p class="fine">And ${num(flagged.length - 60)} more, on each repo's page.</p>` : ''}` : '<p class="empty">None found yet. Each repo is compared when it is checked again.</p>'}</div></section>
<section><div class="wrap"><div class="sec-head"><h2>Tool lists that changed</h2><p>Hosted servers whose tools (names, descriptions, parameters) changed in the last 30 days. A server can change what your model reads after you installed it.</p></div>${changed.length ? `<ol class="rows plain">${changed.slice(0, 40).map(changeRow).join('')}</ol>` : '<p class="empty">None seen yet. The watch compares the tools of each hosted server every day.</p>'}</div></section>
<section><div class="wrap"><div class="sec-head"><h2>Needs attention</h2><p>At least one high-severity finding, most starred first.</p></div>${checkRows(attention)}</div></section>
<section><div class="wrap"><div class="sec-head"><h2>Review suggested</h2><p>At least one medium-severity finding.</p></div>${checkRows(review)}</div></section>
<section><div class="wrap"><div class="sec-head"><h2>No issues found</h2><p>None of the checks matched in the files read.</p></div>${checkRows(clean, 40)}</div></section>`,
}));

/* ---------------- fake look-alike repos ---------------- */
const campaigns = c.lureCampaigns();
const fakeRow = (it) => { const l = c.lureOf(it); return `<li class="row">${avatar(it.repo)}<a class="row-main" href="${esc(pagePath(it.repo))}"><span class="row-name">${nameHtml(it.repo)}</span><span class="row-desc">${esc(l.signs.map((x) => x.title).join(' · '))}</span></a><span class="row-meta"><span class="fine">${esc(String(it.created).slice(0, 10))}</span><span class="starc">★ ${short(it.stars)}</span><span class="lvl lvl-attention">Likely fake</span></span></li>`; };
emit('/fakes/', layout({
  title: 'Fake look-alike repos of AI tools and MCP servers',
  description: `${num(S.fakes)} GitHub repos that look like fakes of AI tools, MCP servers and Agent Skills: the same name from many new accounts, stars in a batch, and downloads outside the repo. Found by AgentScout's daily check.`,
  path: '/fakes/',
  body: `<div class="wrap prose"><h1>Fake look-alike repos</h1>
<p class="lead">Some GitHub repos are made to look like a real tool so that people download a program from them. AgentScout finds them in its daily check and keeps them out of every list, search and agent answer. ${S.fakes ? `Today: <b>${num(S.fakes)} repos</b> in ${num(S.fakeCampaigns)} campaign${S.fakeCampaigns === 1 ? '' : 's'}.` : 'Today we found none.'}</p>
<div class="alert"><p class="alert-title">⚠ Do not download from these repos</p><p>Do not open the download links, files or pages they point to, and do not run them. If you need the tool, find the real project under its official account or website.</p></div>
<h2>How we spot them</h2>
<ul>${Object.values(SIGNS).map((x) => `<li><b>${esc(x.title)}${x.strong ? '' : ' (a weak sign)'}.</b> ${esc(x.about)}</li>`).join('')}</ul>
<p class="fine">A repo is listed when it has one strong sign or two weak ones. These are signs, not proof: we never download or run what these repos link to. A real project wrongly listed? <a href="https://github.com/MuhammadAwais98/agent-scout/issues">Open an issue</a> and we will look at it.</p></div>
${campaigns.map((g) => `<section><div class="wrap"><div class="sec-head"><h2>${esc(g.label)}</h2><p>${num(g.items.length)} repo${g.items.length === 1 ? '' : 's'} in the catalog.</p></div><ol class="rows plain">${g.items.map(fakeRow).join('')}</ol></div></section>`).join('')}`,
}));

/* ---------------- categories ---------------- */
// From words in the name, description, topics and live tool names (lib/categories.js); fakes, lists and archived
// repos are left out, as in search. The same lists an agent gets from search_tools with `category`.
const CAT_COUNTS = c.categoryCounts();
const CAT_NOTE = 'Categories come from words in the name, description, GitHub topics and live tool names, not from a judgement of what a tool does well. A repo can be in several categories, or in none.';
const monthAgo = Date.parse(c.now) - 30 * 86400000;
const catLists = (id) => {
  const all = c.search({ category: id, sort: 'stars', limit: Infinity });
  return {
    all,
    rising: all.filter((it) => c.rate(it) > 0).sort((a, b) => c.rate(b) - c.rate(a) || b.stars - a.stars).slice(0, 10),
    fresh: all.filter((it) => Date.parse(it.created || 0) >= monthAgo).slice(0, 15),
    mcp: all.filter((it) => it.kind === 'mcp-server').slice(0, 25),
    skills: all.filter((it) => it.kind === 'skill').slice(0, 25),
  };
};
const catNav = (cur = '') => `<p class="chips">${CATEGORIES.map((x) => `<a class="badge" href="/c/${x.id}/"${x.id === cur ? ' aria-current="page"' : ''}>${esc(x.label)} · ${num(CAT_COUNTS[x.id])}</a>`).join('')}</p>`;
const catSection = (h, p, list) => `<section><div class="wrap"><div class="sec-head"><h2>${h}</h2><p>${p}</p></div>${rows(list)}</div></section>`;

for (const cat of CATEGORIES) {
  const L = catLists(cat.id);
  const n = CAT_COUNTS[cat.id];
  const path = `/c/${cat.id}/`;
  emit(path, layout({
    title: cat.title,
    description: `${num(n)} ${cat.label.toLowerCase()} MCP servers and Agent Skills from GitHub: most stars, rising this week and new this month, each with install steps and a check of its code. ${cat.blurb}`.slice(0, 300),
    path,
    jsonld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: cat.title, url: `${SITE}${path}`, description: cat.blurb, mainEntity: { '@type': 'ItemList', numberOfItems: n, itemListElement: L.all.slice(0, 10).map((it, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}${pagePath(it.repo)}`, name: it.repo })) } },
    body: `<div class="wrap prose">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">AgentScout</a> / <a href="/c/">Categories</a> / ${esc(cat.label)}</nav>
<h1>${esc(cat.title)}</h1>
<p class="lead">${esc(cat.blurb)} ${num(n)} repos in this category today: ${num(L.all.filter((it) => it.kind === 'mcp-server').length)} MCP servers and ${num(L.all.filter((it) => it.kind === 'skill').length)} skills.</p>
<p class="fine">${esc(CAT_NOTE)} Fake look-alike repos, lists of links and archived repos are left out. Each row shows the code check level; "No issues found" is not a guarantee. <a href="/compare/">Compare up to 4 side by side</a></p></div>
${catSection('Rising this week', 'Most stars gained per day, from our daily measurements.', L.rising)}
${catSection('New this month', 'Created in the last 30 days, most starred first.', L.fresh)}
${catSection('MCP servers, most stars', `The ${L.mcp.length === 1 ? 'one' : `top ${num(L.mcp.length)}`} by GitHub stars.`, L.mcp)}
${catSection('Agent Skills, most stars', `The ${L.skills.length === 1 ? 'one' : `top ${num(L.skills.length)}`} by GitHub stars.`, L.skills)}
<section><div class="wrap"><div class="sec-head"><h2>Other categories</h2></div>${catNav(cat.id)}</div></section>`,
  }));
}

emit('/c/', layout({
  title: 'MCP servers and Agent Skills by category',
  description: `Browse ${num(S.tracked)} MCP servers and Agent Skills by category: ${CATEGORIES.map((x) => x.label.toLowerCase()).join(', ')}. With stars, star growth and a code check, updated daily.`.slice(0, 300),
  path: '/c/',
  body: `<div class="wrap prose"><h1>Categories</h1>
<p class="lead">MCP servers and Agent Skills grouped by what they are for: databases, browsers, documents, memory and more. Each category page lists the rising, the new and the most starred.</p>
<p class="fine">${esc(CAT_NOTE)} Fake look-alike repos, lists of links and archived repos are not counted.</p></div>
<div class="wrap"><div class="cards">${CATEGORIES.map((x) => { const top = c.search({ category: x.id, sort: 'stars', limit: 3 }); return `<div class="card"><h3><a href="/c/${x.id}/">${esc(x.label)}</a></h3><p><b>${num(CAT_COUNTS[x.id])}</b> repos. ${esc(x.blurb)}</p>${top.length ? `<p class="fine">${top.map((it) => `<a href="${esc(pagePath(it.repo))}">${esc(it.repo)}</a>`).join(' · ')}</p>` : ''}</div>`; }).join('')}</div></div>`,
}));

/* ---------------- compare ---------------- */
// The page's script (site/app.js) calls the compare tool of /mcp, the same answer an agent gets.
// examples: the two most starred repos of one kind in one category, at least half a year old
const example = (category, kind) => c.search({ category, kind, sort: 'stars', limit: Infinity }).filter((it) => Date.parse(c.now) - Date.parse(it.created || 0) > 180 * 86400000).slice(0, 2).map((it) => it.repo);
const exA = example('browser', 'mcp-server');
const exB = example('docs', 'skill');
const exLink = (rs) => `<a href="/compare/?repos=${rs.map(esc).join(',')}">${rs.map(esc).join(' vs ')}</a>`;
emit('/compare/', layout({
  title: 'Compare MCP servers and Agent Skills side by side',
  description: 'Put 2 to 4 MCP servers or Agent Skills side by side: stars and growth, last commit, licence, the agents they work with, categories, code check findings, hooks, live tools, MCP Registry listing and fake-repo signs. Facts only, no ranking.',
  path: '/compare/',
  body: `<div class="wrap prose"><h1>Compare</h1>
<p class="lead">Put 2 to 4 MCP servers or skills side by side: stars and growth, last commit, licence, the agents they work with, categories, what the code check found, hooks that run by themselves, live tools, the MCP Registry listing and the signs of a fake look-alike repo.</p>
<p class="fine">Facts only: AgentScout does not pick a winner, and "no issues found" is not a guarantee. The same comparison is the <code>compare</code> tool of the <a href="/connect/">AgentScout MCP server</a>.</p>
<form id="compare-form" class="cmp-form" action="/compare/" method="get" autocomplete="off">
${[1, 2, 3, 4].map((i) => `<input name="r" placeholder="${i <= 2 ? 'owner/name or https://github.com/owner/name' : 'optional'}" aria-label="Repo ${i}"${i <= 2 ? ' required' : ''}>`).join('\n')}
<button class="btn primary" type="submit">Compare</button></form>
<noscript><p class="note">The comparison runs in your browser and needs JavaScript. Without it, open each repo's page (<code>/t/owner/name/</code>), or ask your agent to call the <code>compare</code> tool.</p></noscript>
<p class="fine">Examples: ${[exA, exB].filter((x) => x.length === 2).map(exLink).join(' · ')}. On any repo page, the Compare button starts with that repo.</p>
<p class="status" id="compare-status" aria-live="polite"></p></div>
<div class="wrap" id="compare-out"></div>`,
}));

/* ---------------- live check ---------------- */
emit('/check/', layout({
  title: 'Check an MCP server or skill before you install it',
  description: 'Paste any public GitHub repo and AgentScout reads its code for hidden instructions aimed at the AI, invisible characters, keys in the code, install scripts and download-and-run commands.',
  path: '/check/',
  body: `<div class="wrap prose"><h1>Check a repo</h1>
<p class="lead">Paste a public GitHub repo of an MCP server or a skill. AgentScout reads up to 30 of its files and shows every line that matched a check.</p>
<form id="check-form" class="field" autocomplete="off"><input name="repo" placeholder="owner/name or https://github.com/owner/name" aria-label="GitHub repo" required><button class="btn primary" type="submit">Check</button></form>
<p class="status" id="check-status" aria-live="polite"></p></div>
<div class="wrap" id="check-out"></div>`,
}));

/* ---------------- connect ---------------- */
const vscode = JSON.stringify({ servers: { agentscout: { type: 'http', url: MCP_URL } } }, null, 2);
const cursor = JSON.stringify({ mcpServers: { agentscout: { url: MCP_URL } } }, null, 2);
emit('/connect/', layout({
  title: 'Add AgentScout to your agent (MCP server)',
  description: `AgentScout is a free remote MCP server at ${MCP_URL}. Your agent can search MCP servers and Agent Skills, see what is new and trending, get install commands and check a repo before installing it.`,
  path: '/connect/',
  body: `<div class="wrap prose"><h1>Add AgentScout to your agent</h1>
<p class="lead">AgentScout is a free, read-only MCP server. No account, no key. Your agent's own knowledge stops at its training date; this one is refreshed every day.</p>
<p>Server URL: <code>${esc(MCP_URL)}</code> (Streamable HTTP)</p>
<p class="listed"><a href="${GLAMA}"><img src="${GLAMA}/badges/score.svg" alt="AgentScout MCP connector on Glama" width="110" height="20"></a> Listed on <a href="${GLAMA}">Glama</a>, where you can see its tools and score, and in the <a href="${REGISTRY_URL}">official MCP Registry</a> as <code>${REGISTRY_NAME}</code>.</p>
<h2>Claude Code</h2>${codeBlock(connectCmd)}<p class="fine">Add <code>--scope user</code> to have it in every project.</p>
<h2 id="plugin">Claude Code plugin</h2><p>The plugin adds the AgentScout MCP server and ${PROMPTS.length} skills. In Claude Code, type these two commands, one at a time:</p>${codeBlock(pluginCmds[0], { label: '1. Add the marketplace' })}${codeBlock(pluginCmds[1], { label: '2. Install the plugin' })}
<ul>${PROMPTS.map((p) => `<li><code>/agentscout:${esc(p.name)}</code>: ${esc(p.description)}</li>`).join('')}</ul>
<p class="fine">Claude also uses a skill by itself when it fits, for example before you install a server from GitHub. The skills read your setup only for names (repos and package names), never keys or env values, and Claude Code asks you before a skill runs a command. From your shell: <code>claude plugin marketplace add MuhammadAwais98/agent-scout</code>, then <code>claude plugin install agentscout@agentscout</code>. Source: <a href="https://github.com/MuhammadAwais98/agent-scout/tree/main/plugins/agentscout">plugins/agentscout</a>.</p>
<h2 id="action">GitHub Action</h2><p><a href="https://github.com/MuhammadAwais98/agentscout-action">agentscout-action</a> checks the MCP servers and Claude Code plugins a repo uses, on every pull request: it reads <code>.mcp.json</code>, <code>.vscode/mcp.json</code>, <code>.cursor/mcp.json</code>, <code>claude_desktop_config.json</code>, <code>.gemini/settings.json</code>, <code>.codex/config.toml</code> and <code>.claude-plugin/</code>, finds each server's GitHub repo from its npm or PyPI page, and asks AgentScout about it. It writes the job summary, can keep one comment on the pull request up to date, and fails the job when a server comes from a likely fake repo.</p>${codeBlock(ACTION_YAML, { label: ".github/workflows/mcp-check.yml" })}<p class="fine">It sends only package names to npm and PyPI and public repo names to AgentScout: no env values, headers, arguments or tokens. It never calls a server safe.</p>
<h2>Claude (claude.ai and Claude Desktop)</h2><p>Settings → Connectors → Add custom connector, then paste <code>${esc(MCP_URL)}</code>.</p>
<h2>Cursor</h2><p>In <code>~/.cursor/mcp.json</code>:</p>${codeBlock(cursor)}
<h2>VS Code</h2><p>In <code>.vscode/mcp.json</code>:</p>${codeBlock(vscode)}
<h2>Other apps</h2><p>Any app that supports remote MCP servers over Streamable HTTP: use the URL above.</p>
<h2>Prompts, for other MCP clients</h2><p>The same ${PROMPTS.length} workflows are MCP prompts on the server (<code>prompts/list</code>), for any client that shows them: ${PROMPTS.map((p) => `<code>${esc(p.name)}</code>`).join(', ')}. Claude Code lists them as <code>/agentscout:&lt;name&gt; (MCP)</code>.</p>
</div>
<section id="tools"><div class="wrap"><div class="sec-head"><h2>Tools</h2><p>${TOOLS.length} tools${TOOLS.every((t) => t.annotations?.readOnlyHint) ? ', all read-only' : ''}.</p></div><div class="cards">${TOOLS.map((t) => `<div class="card"><h3><span class="tool-name">${esc(t.name)}</span></h3><p>${esc(t.description)}</p></div>`).join('')}</div></div></section>`,
}));

/* ---------------- about ---------------- */
emit('/privacy/', layout({
  title: 'Privacy',
  description: 'What AgentScout does with the requests it receives: no accounts, no cookies, and page visits counted only as anonymous daily totals.',
  path: '/privacy/',
  body: `<div class="wrap prose"><h1>Privacy</h1>
<p class="lead">AgentScout has no accounts and no cookies. It does not ask who you are, and page visits are counted only as anonymous daily totals, never with your IP address, a cookie or any id of a person.</p>
<h2>Page visits</h2>
<p>The pages of this site load SolutionWing's own visit counter (<code>/count.js</code>). It sends <code>www.solutionwing.pk</code> the page, the referring site, whether the screen is a phone, tablet or desktop, and roughly how long the page stayed open and how far it was scrolled. The server adds the country and city from its host's headers and keeps only daily totals: never the IP address, a cookie, any id of a person, or anything you type. Nothing is counted when your browser sends Do Not Track or Global Privacy Control.</p>
<p>The home page also shows SolutionWing's latest videos. Its script comes from <code>www.solutionwing.pk</code>, which it asks for the list of videos when the card comes near the screen; the thumbnails load from YouTube (<code>i.ytimg.com</code>), which, like any host, sees the IP address of that request. No YouTube player loads on the page: a video opens on YouTube in a new tab. A click on Subscribe, Follow or a video is counted as a daily total for this site, under the same rules as the visit counter.</p>
<p>A light or dark choice, if you make one, is kept only in your browser and never sent.</p>
<h2>The MCP server and the API</h2>
<p>MCP tool calls and API requests are not counted: the counter runs only in the site's pages. A request to <code>${esc(MCP_URL)}</code> or <code>/api/scan</code> is answered from public data and then forgotten: AgentScout does not write requests, tool arguments or IP addresses to any log or database. It needs no key, so there is no credential to keep.</p>
<p>When you check a repo that is not in the catalog, AgentScout reads that public repo from GitHub. The result is kept in memory for up to 6 hours so the same repo is not read twice, and is gone when the server restarts. It holds only the repo's public data, never anything about who asked.</p>
<h2>Hosting</h2>
<p>The site and the server run on <a href="https://vercel.com/legal/privacy-policy">Vercel</a>, which, like any host, sees the IP address of each request and may keep short-lived technical logs to run its service. AgentScout does not read them for anything but fixing errors.</p>
<h2>The data on this site</h2>
<p>Everything AgentScout shows comes from public GitHub repos and the public MCP Registry. A secret found in a repo is never copied: only its file and line are shown. To have a repo removed or a finding corrected, <a href="https://github.com/MuhammadAwais98/agent-scout/issues">open an issue</a>.</p>
<h2>Contact</h2>
<p>AgentScout is run by <a href="https://www.solutionwing.pk/">SolutionWing</a>. Questions: <a href="https://github.com/MuhammadAwais98/agent-scout/issues">GitHub issues</a>.</p>
<p class="fine">Last updated 2027-01-02.</p>
</div>`,
}));

emit('/about/', layout({
  title: 'How AgentScout works',
  description: 'Where the AgentScout data comes from, how star growth is measured, what the code checks look for, and their limits.',
  path: '/about/',
  body: `<div class="wrap prose"><h1>How AgentScout works</h1>
<p class="lead">AgentScout follows MCP servers and Agent Skills on GitHub, every day, and keeps what GitHub does not show: how many stars a repo gained this week, and what its code contains.</p>
<h2>Where the data comes from</h2>
<ul><li><b>GitHub search</b>: repos tagged as MCP servers or Agent Skills (topics such as <code>mcp-server</code>, <code>model-context-protocol</code>, <code>agent-skills</code>, <code>claude-skills</code>), the most starred, the newest of the week and the fastest rising of the last 60 days.</li>
<li><b>The official MCP Registry</b> (registry.modelcontextprotocol.io): the package or hosted URL of a server and the variables it needs. Anyone can name any repo as their server's repository, so an entry is used only when its namespace was verified for the repo's owner (<code>io.github.&lt;owner&gt;/…</code>, or a domain that is the repo's homepage). Otherwise the page says so and shows a template.</li>
<li><b>The hosted servers themselves</b>: for servers the MCP Registry lists with a public URL, AgentScout connects every day like an MCP client and asks for the list of tools (it never calls one). The tool descriptions are what your model reads, so they get the same checks as code, at the highest severity. AgentScout also keeps a short hash of each tool and compares it every day: when a tool is added, removed or its description or parameters change, the repo page lists the change (the last 10) with what a changed description said before, and <a href="/safety/">Code checks</a> lists the servers that changed in the last 30 days.</li>
<li><b>Our own daily measurements</b>: the stars of every repo, each day the collector runs. "+120 ★ 7d" means 120 more stars than we measured 7 days earlier. A repo created inside that window is counted from zero on its creation day.</li></ul>
<h2 id="checks">The code checks</h2>
<p>For each repo AgentScout reads up to 30 files: Claude Code hook files (<code>hooks/hooks.json</code>, <code>.claude-plugin/plugin.json</code>, <code>.claude/settings.json</code>), every SKILL.md, the package files (package.json, pyproject.toml), the main code files and the README, plus up to 6 more that a hook runs or points to. Generated folders such as node_modules and dist are skipped. Then it runs these checks:</p>
<ul>${Object.values(RULES).map((r) => `<li><b>${esc(r.title)}.</b> ${esc(r.why)}</li>`).join('')}</ul>
<p>It also notes what the code can do: ${Object.values(CAPABILITIES).map((x) => esc(x.toLowerCase())).join(', ')}. These are not findings: many good servers need them. They tell you what you are giving the agent.</p>
<p><b>What runs by itself.</b> A Claude Code plugin can ship hooks: commands that run without asking on events such as SessionStart, UserPromptSubmit or PreToolUse. The page lists each one with its event, command and line. A skill's SKILL.md can list the tools it may use without asking (<code>allowed-tools</code>), and it can ship a <code>scripts/</code> folder; the page says which tools and how many scripts. A hook that downloads and runs a script, or names keys and credentials, is high; one that uses the network on every prompt or tool call is medium; a skill that asks for Bash with no limit is low.</p>
<h3 id="install-checks">Install checks</h3>
<p>The install command on a repo page comes from the official MCP Registry (only when the registry namespace is verified for the repo's owner), and the code check reads the repo on GitHub. AgentScout compares the two every day, and the package itself: the source repo the npm or PyPI package names on its own page (read once a week; a renamed or moved repo counts as the same), the package the README runs, the name and version in the repo's package.json, pyproject.toml and server.json, and for skills the name in each SKILL.md and the folders a plugin marketplace lists. Each repo page lists what does not match, with where it was seen:</p>
<ul>${Object.values(INSTALL_RULES).map((r) => `<li><b>${esc(r.title)}.</b> ${esc(r.why)}</li>`).join('')}</ul>
<p>A package that names another source repo, or that npm's provenance says was built from another repo, is medium; the others are low or a note. These are separate from the code check's level.</p>
<p id="provenance"><b>npm provenance.</b> When an npm package was published with provenance, the repo page says which repo, workflow and commit GitHub Actions built it from. The daily code check reads the default branch, while a release is usually built from an older tag; when the commit npm names is not the one the check read, AgentScout checks that commit too (once per commit, up to 40 a day) and shows the result under the install commands as \"The release you install, checked\": so what you install is what was checked. The maintainers and the publishing account are compared with the version read before, and a change is shown for 30 days (account names only, never e-mail addresses). ${esc(PROVENANCE_NOTE)}</p>
<p><b>Levels.</b> "Needs attention": at least one high-severity finding. "Review suggested": at least one medium one. "No issues found": nothing matched. Findings in tests, examples and fixtures count one level lower. Keys are never copied: a finding says only which kind of key and where.</p>
<h2 id="works">Works with</h2>
<p>A repo page says which agents an item is made for only when the repo shows it: a <code>.claude-plugin/</code> folder, a <code>.claude/skills</code> folder or SKILL.md files for Claude Code; an <code>AGENTS.md</code> file (skills only), the codex topic or a README that names Codex for Codex; a <code>.cursor-plugin/</code> folder, a <code>.cursor/</code> folder or <code>.cursorrules</code> file (skills only) or the cursor topic for Cursor; a <code>gemini-extension.json</code> file or the gemini-cli topic for Gemini CLI. Every MCP server gets "Any MCP client". Each label says what was seen; no label means nothing was seen, not that it does not work.</p>
<h2 id="fakes">Fake look-alike repos</h2>
<p>Some repos copy the name of a real tool and send you to a download. AgentScout looks for the signs across the whole catalog: the same name from at least three accounts within a few days with nearly the same stars, at least four repos made on one day with stars within 2% of each other, a README that sends you to a file host or a separate download page, invisible characters at the top of the README, and a new repo named exactly like a well-known AI or agent project under an account that is not the project's own (a weak sign: forks, the project's own accounts and repos that say they are a mirror or a port are left out). One strong sign, or two weak ones, and the repo is marked as a likely fake, left out of every list and answer, and shown on <a href="/fakes/">Fake repos</a>.</p>
<h2 id="apps">Apps with MCP support</h2>
<p>Many big apps and libraries carry the plain <code>mcp</code> GitHub topic because they can use MCP servers or offer one among many features (workflow tools, chat apps, agent frameworks). When nothing else says the repo is an MCP server (no "mcp" in its name, no "MCP" or "Model Context Protocol" in its description, no MCP-server topic, not in the MCP Registry, no live tool list, no server.json in the repo), AgentScout labels it "App with MCP" and leaves it out of the MCP server lists, rankings, counts and categories. Search still finds it, after the servers and skills. Today: ${num(S.apps)} repos.</p>
<h2 id="access">What it can touch</h2>
<p>The code check notes what a repo's code can do: run shell commands, write or delete files, talk to the network, drive a browser (each with the line where it was first seen). The repo page sets that against its job, from the <a href="#categories">categories</a> its description, topics and tool names give it, and shows where it can do more than that job usually needs:</p>
<ul>${Object.values(ACCESS_RULES).map((r) => `<li><b>${esc(r.title)}.</b> ${esc(r.why)}</li>`).join('')}</ul>
<p>What each category usually needs: ${Object.entries(NEEDS).map(([id, caps]) => `${esc(categoryById(id)?.label || id)}: ${caps.map((x) => esc(CAPABILITIES[x].toLowerCase())).join(', ')}`).join('; ')}. Running shell commands outside those is low; the rest are notes. These never change the code check's level. ${esc(ACCESS_NOTE)}</p>
<h2 id="vulns">Known vulnerabilities</h2>
<p>For every npm and PyPI package of a registry entry, AgentScout asks <a href="https://osv.dev/" rel="noopener">OSV.dev</a> each day which advisories affect the version the install command runs (the version the registry pins, or npm's latest when it pins none) and every dependency of that version, as <a href=\"https://deps.dev/\" rel=\"noopener\">deps.dev</a> resolved them. The repo page shows each advisory with its severity and the fixed version. deps.dev has no dependency tree for some new versions; then only the package itself is looked up, and the page says so. ${esc(VULN_NOTE)}</p>
<h2 id="badge">README badge and feed</h2>
<p>Every repo page has a badge its owner can put in the README: <code>/badge/owner/name.svg</code> shows what the last code check found and on which day ("no issues found", "review suggested", "needs attention" or "not checked yet"; "likely fake repo" for a fake). It is rebuilt every day and never says "safe". The <a href="/feed.xml">Atom feed</a> lists likely fake look-alike repos, hosted servers whose tool list changed, npm packages built from another repo or with new maintainers, and the week's new MCP servers and skills.</p>
<h2 id="categories">Categories</h2>
<p>Each repo is put in the <a href="/c/">categories</a> whose words appear in its name, description, GitHub topics or live tool names: "postgres" or "sqlite" for Databases, "playwright" or "browser" for Browser automation, and so on. Short or common words ("ui", "git", "tests", "markdown") count only in the name, the topics or the tool names, never in a sentence. A repo can be in several categories, or in none; a category says which words were seen, not how good a tool is at it. Search can be narrowed to one category (<code>search_tools</code> with <code>category</code>).</p>
<h2 id="compare">Compare</h2>
<p><a href="/compare/">Compare</a> puts 2 to 4 repos side by side, from the same daily data: stars and growth, last commit, licence, the agents they work with, categories, the code check (findings and the top checks that matched), what the code can do, hooks that run by themselves, the tools a skill asks for, live tools, the MCP Registry listing and the signs of a fake look-alike repo, then a short list of plain differences. It never picks a winner. Agents get the same answer from the <code>compare</code> tool.</p>
<h2>Limits</h2>
<ul><li>Pattern checks find patterns. They do not run the code, and code that is careful to hide can pass them. A security project that documents attacks will show findings.</li>
<li>Only up to 30 files of each repo are read (and up to 6 that hooks name), and only public GitHub repos.</li>
<li>Repos are checked again when they get new commits, and at least every two weeks.</li></ul>
<h2>Who makes it</h2>
<p>AgentScout is made by <a href="https://www.solutionwing.pk/">SolutionWing</a>, a software company in Pakistan. Found a wrong result, or want your repo checked again? Use <a href="/check/">Check a repo</a> with "fresh", or open an issue on our GitHub.</p></div>`,
}));

/* ---------------- 404 ---------------- */
emit('/404.html', layout({
  title: 'Page not found', description: 'This page does not exist.', path: '/404.html', noindex: true,
  body: `<div class="wrap prose"><h1>Page not found</h1><p class="lead">This repo may have left the catalog, or the link is wrong.</p><p><a class="btn primary" href="/">Home</a> <a class="btn" href="/check/">Check a repo</a></p></div>`,
}), { sitemap: false });

/* ---------------- the feed: likely fakes, tool list changes, package changes, the week's new repos ---------------- */
{
  const day = (iso) => String(iso || '').slice(0, 10);
  const entries = [];
  // the id stays the same for the same event, so a reader does not show it twice (an install check: per repo, and per
  // version for a change of maintainers)
  const add = (kind, it, at, title, summary, hash = '', key = day(at)) => {
    if (!at || Number.isNaN(Date.parse(at))) return;
    entries.push({ id: `tag:scout.solutionwing.pk,2026:${kind}:${it.repo.toLowerCase()}:${key}`, title, url: `${SITE}${pagePath(it.repo)}${hash}`, at: new Date(at).toISOString(), summary });
  };
  for (const g of campaigns) for (const it of g.items.slice(0, 15)) add('fake', it, it.created, `Likely fake look-alike: ${it.repo}`, `${g.label}. Do not install or download anything from it. Date: when the repo was made on GitHub.`);
  for (const it of c.toolChanges({ days: 30 })) { const x = c.view(it).liveTools.changes[0]; add('tools', it, x.at, `Tool list changed: ${it.repo}`, `${changeText(x)}${x.flagged ? ' The new tool list has a finding.' : ''}`, '#changes'); }
  for (const it of c.installFlagged()) {
    for (const x of c.installChecksOf(it).filter((y) => ['provenance-other-repo', 'maintainers-changed', 'publisher-new', 'pkg-repo-other'].includes(y.r))) {
      // the day the package answer was read (for a change of maintainers: the day the change was seen)
      const src = Object.values(data.registry?.[it.repo.toLowerCase()]?.src || {});
      const at = ['maintainers-changed', 'publisher-new'].includes(x.r) ? src.find((s) => s.people)?.people?.at : src.find((s) => s.at)?.at;
      add(x.r, it, at, `${x.title}: ${it.repo}`, x.text, '#install-checks', ['maintainers-changed', 'publisher-new'].includes(x.r) ? String(src.find((s) => s.people)?.people?.to || '') : 'open');
    }
  }
  for (const it of c.newest({ days: 7, limit: 15 })) add('new', it, it.created, `New ${it.kind === 'skill' ? 'Agent Skill' : 'MCP server'}: ${it.repo}`, `${it.desc || 'No description.'} ${num(it.stars)} stars. Created on GitHub ${day(it.created)}.`);
  const seenIds = new Set();
  const list = entries.filter((x) => !seenIds.has(x.id) && seenIds.add(x.id)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 80);
  writeFileSync(join(OUT, 'feed.xml'), feedXml({ site: SITE, title: 'AgentScout', subtitle: 'Likely fake look-alike repos, hosted MCP servers whose tool list changed, packages built elsewhere or with new maintainers, and the week\'s new MCP servers and skills. From the daily data; nothing here calls a repo safe.', updated, entries: list }));
}

/* ---------------- data, assets, sitemap, robots, llms ---------------- */
const compact = c.items.map((it) => {
  const g = c.gain(it); const s = c.scanOf(it);
  return [it.repo, it.kind === 'skill' ? 's' : 'm', (it.desc || '').slice(0, 160), it.stars, g ? g.v : null, g ? g.days : null, String(it.created).slice(0, 10), String(it.pushed).slice(0, 10), s ? s.level[0] : '', (it.list ? 1 : 0) | (it.archived ? 2 : 0) | (c.lureOf(it) ? 4 : 0) | (c.appOf(it) ? 8 : 0), c.worksWithOf(it).reduce((n, w) => n | AGENT_BITS[w.id], 0)];
});
mkdirSync(join(OUT, 'data'), { recursive: true });
writeFileSync(join(OUT, 'data', 'catalog.json'), JSON.stringify({ updated, items: compact }));
mkdirSync(join(OUT, 'assets'), { recursive: true });
cpSync(join(ROOT, 'site', 'style.css'), join(OUT, 'assets', 'style.css'));
cpSync(join(ROOT, 'site', 'app.js'), join(OUT, 'assets', 'app.js'));
// light or dark: in <head> without defer, so a saved choice is applied before the page is drawn (a few hundred bytes, sends nothing)
cpSync(join(ROOT, 'site', 'theme.js'), join(OUT, 'assets', 'theme.js'));
cpSync(join(ROOT, 'site', 'logo.svg'), join(OUT, 'assets', 'logo.svg'));
// SolutionWing's visit counter, the same file on every SolutionWing site (anonymous daily totals; see /privacy/)
cpSync(join(ROOT, 'site', 'count.js'), join(OUT, 'count.js'));
// Glama ownership claim for the connector at /mcp (a public token, not a secret): glama.ai/mcp/connectors/io.github.MuhammadAwais98/agentscout
mkdirSync(join(OUT, 'mcp', '.well-known'), { recursive: true });
cpSync(join(ROOT, 'site', 'glama.json'), join(OUT, 'mcp', '.well-known', 'glama.json'));
// SealKeeper claim for scout.solutionwing.pk (a public token, read again daily): sealkeeper.run/agents/solutionwing.pk/scout-solutionwing-pk
mkdirSync(join(OUT, '.well-known'), { recursive: true });
cpSync(join(ROOT, 'site', 'sealkeeper-claim.txt'), join(OUT, '.well-known', 'sealkeeper-claim.txt'));
writeFileSync(join(OUT, 'favicon.svg'), FAVICON);
writeFileSync(join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${SITE}/sitemap.xml\n`);
writeFileSync(join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `<url><loc>${esc(SITE + encodeURI(p))}</loc><lastmod>${updatedDay}</lastmod></url>`).join('\n')}\n</urlset>\n`);
writeFileSync(join(OUT, 'llms.txt'), `# AgentScout

> New MCP servers and Agent Skills from GitHub, every day: star growth, exact install commands and an automated check of their code. A free remote MCP server, made by SolutionWing.

MCP server (Streamable HTTP, no key): ${MCP_URL}
Claude Code: ${connectCmd}
GitHub Action (checks the MCP servers and plugins a repo uses, on every pull request): https://github.com/MuhammadAwais98/agentscout-action, as MuhammadAwais98/agentscout-action@v1
Claude Code plugin (the server and ${PROMPTS.length} skills: ${PROMPTS.map((p) => p.name).join(', ')}): ${pluginCmds.join(', then ')}

Tools: ${TOOLS.map((t) => t.name).join(', ')}
Prompts: ${PROMPTS.map((p) => p.name).join(', ')}

## Pages
- [Trending and new](${SITE}/): rising this week, new this week, search
- [Code checks](${SITE}/safety/): ${num(S.scanned)} repos checked
- [Fake repos](${SITE}/fakes/): ${num(S.fakes)} look-alike repos found, left out of every list
- [Categories](${SITE}/c/): MCP servers and skills by what they are for, from words in the name, description, topics and tool names
${CATEGORIES.map((x) => `  - [${x.label}](${SITE}/c/${x.id}/): ${num(CAT_COUNTS[x.id])} repo${CAT_COUNTS[x.id] === 1 ? '' : 's'}. ${x.blurb}`).join('\n')}
- [Compare](${SITE}/compare/): 2 to 4 repos side by side, facts only
- [Check a repo](${SITE}/check/): any public GitHub repo
- [Connect](${SITE}/connect/): Claude Code, Claude, Cursor, VS Code
- [How it works](${SITE}/about/): data sources, checks and limits

Each repo has a page at ${SITE}/t/<owner>/<name>/
Updated ${updatedDay}. ${num(S.tracked)} MCP servers and skills tracked.
`);
console.log(`built ${pages.length} pages into dist/ (${c.items.length} repos, ${S.scanned} checked)`);
