// AgentScout in the browser: copy buttons, the search on the home page and the live check. Every page works
// without this file; it only adds to it.
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const short = (n) => (typeof n !== 'number' ? '–' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
  const num = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : '–');
  const LEVELS = { c: ['clean', 'No issues found'], r: ['review', 'Review suggested'], a: ['attention', 'Needs attention'] };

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
      const [repo, k, desc, stars, gv, gd, , , lv] = x;
      const [o, n] = repo.split('/');
      const lvl = LEVELS[lv];
      return `<li class="row"><a class="row-main" href="/t/${esc(repo)}/"><span class="row-name"><span class="own">${esc(o)}/</span>${esc(n)}</span><span class="row-desc">${esc(desc || 'No description.')}</span></a><span class="row-meta">${k === 's' ? '<span class="badge skill">Skill</span>' : '<span class="badge mcp">MCP</span>'}${gv > 0 ? `<span class="gain">+${short(gv)} ★ ${gd}d</span>` : ''}<span class="starc">★ ${short(stars)}</span>${lvl ? `<span class="lvl lvl-${lvl[0]}">${lvl[1]}</span>` : '<span class="lvl lvl-none">Not checked yet</span>'}</span></li>`;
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
      list = items.filter((x) => (kind === 'any' || (kind === 'skill') === (x[1] === 's')) && (!safe || x[8] === 'c') && (!agent || (x[10] & agent)) && !(x[9] & 6) && (words.length || !(x[9] & 1))
        && words.every((w) => `${x[0]} ${x[2]}`.toLowerCase().includes(w)));
      const by = {
        rising: (a, b) => rate(b) - rate(a) || b[3] - a[3],
        stars: (a, b) => b[3] - a[3],
        new: (a, b) => (b[6] > a[6] ? 1 : b[6] < a[6] ? -1 : 0),
        updated: (a, b) => (b[7] > a[7] ? 1 : b[7] < a[7] ? -1 : 0),
      }[sort] || ((a, b) => b[3] - a[3]);
      const nameHit = (x) => (words.length && words.every((w) => x[0].toLowerCase().includes(w)) ? 1 : 0);
      list.sort((a, b) => nameHit(b) - nameHit(a) || by(a, b));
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
        const rows = (s.items || []).map((f) => `<tr><td><span class="sev sev-${esc(f.severity)}">${esc(f.severity)}</span></td><td><b>${esc(f.title)}</b><span class="why">${esc(f.why)}</span>${f.match ? `<span class="match">${esc(f.match)}</span>` : ''}</td><td class="where"><a href="${esc(f.link)}" rel="nofollow noopener">${esc(f.file.startsWith('tool:') ? `live tool ${f.file.slice(5)}` : `${f.file}:${f.line}`)}</a></td></tr>`).join('');
        const runs = [
          s.runs ? `<p class="fine"><b>Runs automatically</b> (Claude Code hooks, without asking):</p><ul class="fine">${s.runs.hooks.map((h) => `<li>on ${esc(h.on)}${h.matcher ? ` (for ${esc(h.matcher)})` : ''}: <code>${esc(h.command)}</code> <a href="${esc(h.link)}" rel="nofollow noopener">${esc(`${h.file}:${h.line}`)}</a></li>`).join('')}</ul>` : '',
          s.tools ? `<p class="fine"><b>Asks for these tools:</b> ${s.tools.map((x) => `<code>${esc(x)}</code>`).join(', ')}</p>` : '',
          s.scripts ? `<p class="fine"><b>Ships ${num(s.scripts)} script${s.scripts === 1 ? '' : 's'}</b> in its skill's scripts/ folder.</p>` : '',
        ].join('');
        const l = d.lure;
        const lure = l ? `<div class="alert" role="alert"><p class="alert-title">⚠ ${esc(l.verdict)}</p><p>${esc(l.advice)}</p><ul>${l.signs.map((x) => `<li><b>${esc(x.sign)}.</b> ${esc(x.why)}</li>`).join('')}</ul><p class="fine">Part of: ${esc(l.campaign)}. Signs, not proof. <a href="/fakes/">All fake repos we found</a></p></div>` : '';
        out.innerHTML = `<section><div class="panel"><h2 style="margin-bottom:6px"><a href="${esc(d.github)}" rel="nofollow noopener">${esc(d.repo)}</a></h2>${lure}<p class="fine">${esc(d.desc || '')}</p>
<div class="verdict"><span class="lvl lvl-${esc(s.level)}">${esc(s.label)}</span><span class="fine">${num(s.findings)} findings · ${num(s.filesRead)} files read${s.checked?.commit ? ` · commit <a href="${esc(s.checked.commitUrl)}" rel="nofollow noopener"><code>${esc(s.checked.commit.slice(0, 7))}</code></a>` : ''} · ★ ${num(d.stars)}</span></div>
${s.caps?.length ? `<p class="fine">What the code can do: ${s.caps.map((x) => `<span class="badge">${esc(x)}</span>`).join(' ')}</p>` : ''}
${runs}${rows ? `<table class="findings"><thead><tr><th>Severity</th><th>Check</th><th>Where</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="fine">None of our checks matched in the files we read.</p>'}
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
})();
