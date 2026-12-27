// AgentScout in the browser: the dark mode button, copy buttons, install tabs, the search on the home page, the live check and the compare table. Every page works
// without this file; it only adds to it.
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const short = (n) => (typeof n !== 'number' ? '–' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
  const num = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : '–');
  const LEVELS = { c: ['clean', 'No issues found'], r: ['review', 'Review suggested'], a: ['attention', 'Needs attention'] };
  const hue = (o) => { let h = 0; for (const ch of String(o).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
  const avatar = (repo) => { const o = String(repo).split('/')[0] || '?'; return `<span class="av" style="--h:${hue(o)}" aria-hidden="true">${esc(o.replace(/[^a-z0-9]/gi, '').charAt(0) || '?')}</span>`; };

  // ---- dark mode: follows the system until the button is pressed, then the choice is kept (localStorage)
  const root = document.documentElement;
  let saved = null;
  try { saved = localStorage.getItem('theme'); } catch { saved = null; }
  if (saved === 'dark' || saved === 'light') root.dataset.theme = saved;
  const themeBtn = document.getElementById('theme');
  if (themeBtn) {
    const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
    const sync = () => { const d = isDark(); themeBtn.setAttribute('aria-pressed', String(d)); themeBtn.title = d ? 'Light mode' : 'Dark mode'; };
    themeBtn.hidden = false; sync();
    themeBtn.addEventListener('click', () => {
      const next = isDark() ? 'light' : 'dark';
      root.dataset.theme = next;
      try { localStorage.setItem('theme', next); } catch { /* private mode: this page only */ }
      sync();
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', sync);
  }

  // ---- install commands: one tab per client when there are several (without this script they are all shown)
  document.querySelectorAll('.steps[data-tabs]').forEach((box, n) => {
    const blocks = [...box.children].filter((x) => x.classList.contains('codeblock'));
    if (blocks.length < 2) return;
    const tabs = document.createElement('div');
    tabs.className = 'tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Install for');
    const show = (i) => blocks.forEach((b, j) => { b.hidden = i !== j; tabs.children[j].setAttribute('aria-selected', String(i === j)); tabs.children[j].tabIndex = i === j ? 0 : -1; });
    blocks.forEach((b, i) => {
      const t = document.createElement('button');
      t.type = 'button'; t.setAttribute('role', 'tab'); t.id = `tab-${n}-${i}`;
      t.textContent = b.querySelector('.step-label')?.textContent || `Option ${i + 1}`;
      b.setAttribute('role', 'tabpanel'); b.setAttribute('aria-labelledby', t.id);
      t.addEventListener('click', () => show(i));
      t.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const k = (i + (e.key === 'ArrowRight' ? 1 : blocks.length - 1)) % blocks.length; show(k); tabs.children[k].focus(); } });
      tabs.append(t);
    });
    box.classList.add('tabbed'); box.before(tabs); show(0);
  });

  // ---- copy buttons (also on content added later)
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    const text = b.parentElement.querySelector('pre')?.innerText ?? '';
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; } t.remove();
    }
    b.textContent = ok ? 'Copied' : 'Press Ctrl+C';
    setTimeout(() => { b.textContent = 'Copy'; }, 1800);
  });

  // ---- search on the home page
  const form = document.getElementById('catalog-form');
  const box = document.getElementById('catalog');
  if (form && box) {
    const more = document.getElementById('cat-more');
    const count = document.getElementById('cat-count');
    let items = null; let shown = 30; let list = [];
    const rowHtml = (x) => {
      const [repo, k, desc, stars, gv, gd, , , lv, fl] = x;
      const [o, n] = repo.split('/');
      const lvl = LEVELS[lv];
      return `<li class="row">${avatar(repo)}<a class="row-main" href="/t/${esc(repo)}/"><span class="row-name"><span class="own">${esc(o)}/</span>${esc(n)}</span><span class="row-desc">${esc(desc || 'No description.')}</span></a><span class="row-meta">${fl & 8 ? '<span class="badge" title="An app or library that supports MCP, not an MCP server">App with MCP</span>' : k === 's' ? '<span class="badge skill">Skill</span>' : '<span class="badge mcp">MCP</span>'}${gv > 0 ? `<span class="gain">+${short(gv)} ★ ${gd}d</span>` : ''}<span class="starc">★ ${short(stars)}</span>${lvl ? `<span class="lvl lvl-${lvl[0]}">${lvl[1]}</span>` : '<span class="lvl lvl-none">Not checked yet</span>'}</span></li>`;
    };
    const render = () => {
      box.innerHTML = list.length ? `<ol class="rows plain">${list.slice(0, shown).map(rowHtml).join('')}</ol>` : '<p class="empty">Nothing matched. Try fewer or more general words.</p>';
      more.hidden = list.length <= shown;
      count.textContent = `${num(list.length)} repos`;
    };
    const apply = () => {
      if (!items) return;
      const f = new FormData(form);
      const words = String(f.get('q') || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      const kind = f.get('kind'); const sort = f.get('sort'); const safe = f.get('safe') === 'on';
      const agent = Number(f.get('agent')) || 0; // a bit of x[10], the agents the repo shows it works with
      const rate = (x) => (x[4] > 0 ? x[4] / x[5] : 0);
      list = items.filter((x) => (kind === 'any' || (kind === 'skill') === (x[1] === 's')) && (!safe || x[8] === 'c') && (!agent || (x[10] & agent)) && !(x[9] & 6) && (words.length || !(x[9] & 9)) && !(kind === 'mcp-server' && (x[9] & 8))
        && words.every((w) => `${x[0]} ${x[2]}`.toLowerCase().includes(w)));
      const by = {
        rising: (a, b) => rate(b) - rate(a) || b[3] - a[3],
        stars: (a, b) => b[3] - a[3],
        new: (a, b) => (b[6] > a[6] ? 1 : b[6] < a[6] ? -1 : 0),
        updated: (a, b) => (b[7] > a[7] ? 1 : b[7] < a[7] ? -1 : 0),
      }[sort] || ((a, b) => b[3] - a[3]);
      const nameHit = (x) => (words.length && words.every((w) => x[0].toLowerCase().includes(w)) ? 1 : 0);
      list.sort((a, b) => (a[9] & 8) - (b[9] & 8) || nameHit(b) - nameHit(a) || by(a, b)); // apps with MCP support last
      shown = 30;
      render();
    };
    let loading = null;
    const load = () => loading || (loading = fetch('/data/catalog.json').then((r) => r.json()).then((d) => { items = d.items; apply(); }).catch(() => { count.textContent = 'Search is not available right now.'; }));
    form.addEventListener('input', () => { load(); apply(); });
    form.addEventListener('focusin', load, { once: true });
    more.addEventListener('click', () => { shown += 30; render(); });
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { load(); io.disconnect(); } });
      io.observe(form);
    }
  }

  // ---- live check
  const cf = document.getElementById('check-form');
  if (cf) {
    const status = document.getElementById('check-status');
    const out = document.getElementById('check-out');
    const run = async (repo, fresh) => {
      status.className = 'status'; status.textContent = 'Reading the repo… this takes up to 20 seconds.'; out.innerHTML = '';
      try {
        const r = await fetch(`/api/scan?repo=${encodeURIComponent(repo)}${fresh ? '&fresh=1' : ''}`);
        const d = await r.json();
        if (!r.ok || d.error) throw new Error(d.error || `Error ${r.status}`);
        const s = d.safety;
        status.textContent = d.from === 'daily' ? `From today's daily check (${String(s.scanned).slice(0, 10)}).` : 'Checked just now.';
        const rows = (s.items || []).map((f) => `<div class="finding"><span class="sev sev-${esc(f.severity)}">${esc(f.severity)}</span><b>${esc(f.title)}</b><span class="why">${esc(f.why)}</span>${f.match ? `<span class="match">${esc(f.match)}</span>` : ''}<span class="where"><a href="${esc(f.link)}" rel="nofollow noopener">${esc(f.file.startsWith('tool:') ? `live tool ${f.file.slice(5)}` : `${f.file}:${f.line}`)}</a></span></div>`).join('');
        const runs = [
          s.runs ? `<p class="fine"><b>Runs automatically</b> (Claude Code hooks, without asking):</p><ul class="fine">${s.runs.hooks.map((h) => `<li>on ${esc(h.on)}${h.matcher ? ` (for ${esc(h.matcher)})` : ''}: <code>${esc(h.command)}</code> <a href="${esc(h.link)}" rel="nofollow noopener">${esc(`${h.file}:${h.line}`)}</a></li>`).join('')}</ul>` : '',
          s.tools ? `<p class="fine"><b>Asks for these tools:</b> ${s.tools.map((x) => `<code>${esc(x)}</code>`).join(', ')}</p>` : '',
          s.scripts ? `<p class="fine"><b>Ships ${num(s.scripts)} script${s.scripts === 1 ? '' : 's'}</b> in its skill's scripts/ folder.</p>` : '',
        ].join('');
        const l = d.lure;
        const lure = l ? `<div class="alert" role="alert"><p class="alert-title">⚠ ${esc(l.verdict)}</p><p>${esc(l.advice)}</p><ul>${l.signs.map((x) => `<li><b>${esc(x.sign)}.</b> ${esc(x.why)}</li>`).join('')}</ul><p class="fine">Part of: ${esc(l.campaign)}. Signs, not proof. <a href="/fakes/">All fake repos we found</a></p></div>` : '';
        out.innerHTML = `<section><div class="panel"><h2 style="margin-bottom:6px"><a href="${esc(d.github)}" rel="nofollow noopener">${esc(d.repo)}</a></h2>${lure}<p class="fine">${esc(d.desc || '')}</p>
<div class="verdict v-${esc(s.level)}"><span class="lvl lvl-${esc(s.level)}">${esc(s.label)}</span><span class="fine">${num(s.findings)} findings · ${num(s.filesRead)} files read${s.checked?.commit ? ` · commit <a href="${esc(s.checked.commitUrl)}" rel="nofollow noopener"><code>${esc(s.checked.commit.slice(0, 7))}</code></a>` : ''} · ★ ${num(d.stars)}</span></div>
${s.caps?.length ? `<p class="fine">What the code can do: ${s.caps.map((x) => `<span class="badge">${esc(x)}</span>`).join(' ')}</p>` : ''}
${runs}${rows ? `<div class="flist">${rows}</div>` : '<p class="fine">None of our checks matched in the files we read.</p>'}
<p class="fine">Automated pattern checks: a finding means a person should look at that line, and "no issues found" is not a guarantee. ${d.inCatalog !== false && d.from === 'daily' ? `<a href="/t/${esc(d.repo)}/">Full page</a> · ` : ''}<a href="/about/#checks">How the checks work</a></p></div></section>`;
        history.replaceState(null, '', `/check/?repo=${encodeURIComponent(d.repo)}`);
      } catch (e) {
        status.className = 'status err'; status.textContent = e.message || 'The check failed. Try again in a minute.';
      }
    };
    cf.addEventListener('submit', (e) => { e.preventDefault(); const v = new FormData(cf).get('repo'); if (v) run(String(v).trim(), false); });
    const qs = new URLSearchParams(location.search);
    if (qs.get('repo')) { cf.repo.value = qs.get('repo'); run(qs.get('repo'), qs.get('fresh') === '1'); }
  }

  // ---- compare: the page asks the compare tool of /mcp (same origin), the answer an agent gets
  const pf = document.getElementById('compare-form');
  if (pf) {
    const status = document.getElementById('compare-status');
    const out = document.getElementById('compare-out');
    const inputs = [...pf.querySelectorAll('input[name="r"]')];
    const LV = { clean: 1, review: 1, attention: 1 };
    const list = (xs) => (xs && xs.length ? xs.map(esc).join(', ') : '–');
    const noCheck = (r) => typeof r.codeCheck !== 'object';
    const table = (d) => {
      const rs = d.repos;
      if (!rs.some((r) => r.inCatalog)) return `<section><div class="panel"><p>None of these repos is in the AgentScout catalog, so there is nothing to put side by side.</p><ul class="fine">${rs.map((r) => `<li>${esc(r.repo)}: <a href="/check/?repo=${encodeURIComponent(r.repo)}">check its code</a></li>`).join('')}</ul><p class="fine">You can <a href="/#browse">search the catalog</a> for similar repos.</p></div></section>`;
      const fields = [
        ['Kind', (r) => (r.kind === 'skill' ? '<span class="badge skill">Skill</span>' : r.kind === 'mcp-server' ? '<span class="badge mcp">MCP</span>' : '<span class="badge">Repo</span>')],
        ['Fake look-alike', (r) => (r.fakeRepo ? `<b class="sev sev-high">${esc(r.fakeRepo.verdict)}</b><br>Do not install or download anything from it. ${esc(r.fakeRepo.signs.map((x) => x.sign).join(' · '))}` : 'No signs found')],
        ['Description', (r) => esc(r.description || 'No description.')],
        ['Stars', (r) => num(r.stars)],
        ['Stars gained', (r) => (r.starsGained != null ? `${r.starsGained >= 0 ? '+' : ''}${num(r.starsGained)} in ${esc(r.overDays)} days` : '–')],
        ['Created', (r) => esc(r.created || '–')],
        ['Last commit', (r) => `${esc(r.lastCommit || '–')}${r.archived ? ' · <b>archived</b>' : ''}${r.stale ? ' · <b>no commit for over a year</b>' : ''}`],
        ['Licence', (r) => esc(r.license)],
        ['Works with', (r) => list(r.worksWith)],
        ['Categories', (r) => (r.categories.length ? r.categories.map((x) => `<a class="badge" href="/c/${esc(x.id)}/">${esc(x.label)}</a>`).join(' ') : '–')],
        ['Code check', (r) => (noCheck(r) ? 'Not checked yet' : `<span class="lvl lvl-${LV[r.codeCheck.level] ? r.codeCheck.level : 'none'}">${esc(r.codeCheck.result)}</span> ${num(r.codeCheck.findings)} finding${r.codeCheck.findings === 1 ? '' : 's'} (${esc(r.codeCheck.checkedAt)})${r.codeCheck.topChecks.length ? `<ul>${r.codeCheck.topChecks.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`)],
        ['What the code can do', (r) => (noCheck(r) ? '–' : list(r.codeCheck.canDo))],
        ['Hooks that run by themselves', (r) => (noCheck(r) ? '–' : num(r.codeCheck.hooksThatRunByThemselves))],
        ['Tools a skill asks for', (r) => (noCheck(r) || !r.codeCheck.asksForTools ? '–' : r.codeCheck.asksForTools.map((x) => `<code>${esc(x)}</code>`).join(', '))],
        ['Live tools', (r) => (r.liveTools ? `${num(r.liveTools.count)}${r.liveTools.toolsLastChanged ? ` · changed ${esc(r.liveTools.toolsLastChanged)}` : ''}` : '–')],
        ['MCP Registry', (r) => (r.inMcpRegistry ? 'Listed' : 'Not listed')],
        ['Install steps from', (r) => (typeof r.install === 'string' ? 'None: likely fake' : esc({ registry: 'the MCP Registry', repo: 'the repo', template: 'a template' }[r.install.source] || r.install.source))],
      ];
      if (rs.some((r) => r.install?.checks)) fields.push(['Install checks', (r) => (r.install?.checks ? `${num(r.install.checks.count)}${r.install.checks.worst ? ` · worst: ${esc(r.install.checks.worst)}` : ''}` : '–')]);
      const head = rs.map((r) => {
        const [o, n] = String(r.repo).split('/');
        const name = `<span class="own">${esc(o)}/</span>${esc(n)}`;
        return `<th scope="col">${r.inCatalog ? `<a href="/t/${esc(r.repo)}/">${name}</a>` : `${name}<br><span class="fine">Not in the catalog. <a href="/check/?repo=${encodeURIComponent(r.repo)}">Check its code</a></span>`}</th>`;
      }).join('');
      const body = fields.map(([label, f]) => `<tr><th scope="row">${esc(label)}</th>${rs.map((r) => `<td>${r.inCatalog ? f(r) : '–'}</td>`).join('')}</tr>`).join('');
      return `<section><div class="panel"><div class="cmp-wrap"><table class="cmp"><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table></div>
${d.differences.length ? `<h3 style="margin-top:18px">Differences</h3><ul class="fine">${d.differences.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
<p class="fine">${esc(d.note)}</p></div></section>`;
    };
    const run = async (repos) => {
      status.className = 'status'; status.textContent = 'Comparing…'; out.innerHTML = '';
      try {
        const r = await fetch('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'compare', arguments: { repos } } }) });
        const d = await r.json();
        if (d.error) throw new Error(d.error.message);
        const text = d.result?.content?.[0]?.text || '';
        if (d.result?.isError) throw new Error(text);
        const res = JSON.parse(text);
        status.textContent = `Data from ${String(res.dataUpdated || '').slice(0, 10)}.`;
        out.innerHTML = table(res);
      } catch (e) {
        status.className = 'status err'; status.textContent = e.message || 'The comparison failed. Try again in a minute.';
      }
    };
    pf.addEventListener('submit', (e) => {
      e.preventDefault();
      const repos = inputs.map((x) => x.value.trim()).filter(Boolean);
      history.replaceState(null, '', `/compare/?repos=${repos.map((x) => encodeURIComponent(x).replace(/%2F/gi, '/')).join(',')}`);
      run(repos);
    });
    const qs = new URLSearchParams(location.search);
    const start = (qs.get('repos') ? qs.get('repos').split(',') : qs.getAll('r')).map((x) => x.trim()).filter(Boolean).slice(0, 4);
    start.forEach((v, i) => { inputs[i].value = v; });
    if (start.length >= 2) run(start);
    else if (start.length === 1) { inputs[1].focus(); status.textContent = `Add 1 to 3 more repos to compare with ${start[0]}.`; }
  }
})();
