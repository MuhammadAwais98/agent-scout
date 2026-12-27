// Light or dark. The page follows the system (prefers-color-scheme) until the header's button is pressed; the choice
// is then kept in this browser (localStorage "theme") and put on <html> as data-theme="dark" or "light". Nothing is
// sent anywhere. Loaded in <head> without defer, so a saved choice is applied before the page is drawn. The button is
// in the HTML with `hidden` and shown here, so it never appears without JavaScript.
(() => {
  const root = document.documentElement;
  let saved = null;
  try { saved = localStorage.getItem('theme'); } catch { /* storage blocked */ }
  if (saved === 'dark' || saved === 'light') root.dataset.theme = saved;

  const ready = () => {
    const btn = document.getElementById('theme');
    if (!btn) return;
    const dark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
    const sync = () => { const d = dark(); btn.setAttribute('aria-pressed', String(d)); btn.title = d ? 'Light mode' : 'Dark mode'; };
    btn.hidden = false;
    sync();
    btn.addEventListener('click', () => {
      const next = dark() ? 'light' : 'dark';
      root.dataset.theme = next;
      try { localStorage.setItem('theme', next); } catch { /* private mode: this page only */ }
      sync();
    });
    try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sync); } catch { /* old browser */ }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
