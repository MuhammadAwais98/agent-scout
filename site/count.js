// SolutionWing visit totals. The same file is in every SolutionWing site; the totals are read only in the admin
// "Visitors" tab of www.solutionwing.pk (api/_site/visits.js in the main repo, which also knows this site by the
// Origin header the browser adds; nothing in this file can name another site).
// Sent: the page path, the referring site's domain, phone/tablet/desktop, how long the page stayed open and how far it
// was scrolled, in rough buckets. Never sent: what you type, paste or upload, a cookie, an id, the IP address (the
// server reads the country and city from its host's headers and keeps only daily totals). Nothing is kept between
// visits (sessionStorage only, to tell a new visit and a bounce).
// Nothing is sent when the browser asks not to be tracked (Global Privacy Control, Do Not Track), when it is driven by
// automation (navigator.webdriver), when the page is shown inside another page (a live preview in a frame, as on
// www.solutionwing.pk's Our work), or when counting was turned off for this browser: open the site once with
// ?sw-nocount=1 (?sw-nocount=0 counts it again).
(() => {
  const EP = 'https://www.solutionwing.pk/api/site?op=v';
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* blocked */ } return null; };
  const ss = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* blocked */ } return null; };

  // the owner's switch: ?sw-nocount=1 / ?sw-nocount=0, then the address is put back without it
  try {
    const u = new URL(location.href);
    const flag = u.searchParams.get('sw-nocount');
    if (flag === '1' || flag === '0') {
      ls('sw-nocount', flag === '1' ? '1' : null);
      u.searchParams.delete('sw-nocount');
      history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash);
    }
  } catch { /* old browser */ }

  const framed = () => { try { return window.top !== window.self; } catch { return true; } };
  const off = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1'
    || navigator.webdriver === true || ls('sw-nocount') === '1' || framed();
  if (off) return;

  const send = (body) => {
    const s = JSON.stringify(body);
    try { if (navigator.sendBeacon && navigator.sendBeacon(EP, s)) return; } catch { /* fall back */ }
    try { fetch(EP, { method: 'POST', body: s, keepalive: true, mode: 'no-cors', credentials: 'omit' }).catch(() => {}); } catch { /* ignore */ }
  };

  const T = [10, 30, 60, 180, 600];
  const bucket = (ms) => { const i = T.findIndex((x) => ms < x * 1000); return i < 0 ? 5 : i; };
  let depth = 0;
  const measure = () => {
    const h = document.documentElement.scrollHeight;
    const f = h ? (window.scrollY + window.innerHeight) / h : 1;
    const d = f >= 0.98 ? 100 : Math.floor(f * 4) * 25;
    if (d > depth) depth = d;
  };

  const path = location.pathname;
  const n = +(ss('sw-vn') || 0); ss('sw-vn', String(n + 1));
  const first = n ? 0 : 1;
  const pv = { e: 'pv', p: path };
  if (ss('sw-vb')) { ss('sw-vb', null); pv.ub = 1; } // the last page counted as a bounce, but the visit went on
  if (first) {
    const s = Math.min(screen.width, screen.height);
    pv.n = 1;
    pv.d = s < 600 ? 'phone' : s < 1100 && matchMedia('(pointer: coarse)').matches ? 'tablet' : 'desktop';
    try { const r = new URL(document.referrer).hostname; if (r && r !== location.hostname) pv.r = r; } catch { /* direct */ }
  }
  send(pv);

  let seen = 0; let since = document.visibilityState === 'visible' ? Date.now() - Math.min(performance.now() || 0, 600000) : 0;
  let sentT = -1; let sentS = -1; let bounced = 0;
  const flush = () => {
    if (since) { seen += Date.now() - since; since = document.visibilityState === 'hidden' ? 0 : Date.now(); }
    measure();
    const b = { e: 'hide', p: path };
    const t = bucket(seen);
    if (t !== sentT) { b.t = t; if (sentT >= 0) b.tp = sentT; sentT = t; }
    if (depth !== sentS) { b.s = depth; if (sentS >= 0) b.sp = sentS; sentS = depth; }
    const quick = first && seen < 10000;
    if (quick && !bounced) { b.b = 1; bounced = 1; ss('sw-vb', '1'); } else if (!quick && bounced) { b.ub = 1; bounced = 0; ss('sw-vb', null); }
    if (Object.keys(b).length > 2) send(b);
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); else since = Date.now(); });
  window.addEventListener('pagehide', flush);
  measure();
  let last = 0;
  window.addEventListener('scroll', () => { const t = Date.now(); if (t - last > 250) { last = t; measure(); } }, { passive: true });
})();
