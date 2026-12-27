import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('the visit counter: every built HTML page loads /count.js, and the CSP lets it reach www.solutionwing.pk', () => {
  const b = spawnSync(process.execPath, [join(ROOT, 'scripts', 'build.mjs')], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  const dist = join(ROOT, 'dist');
  const html = readdirSync(dist, { recursive: true }).filter((f) => String(f).endsWith('.html'));
  assert.ok(html.length > 10);
  const missing = html.filter((f) => !readFileSync(join(dist, f), 'utf8').includes('<script src="/count.js" defer></script>'));
  assert.deepEqual(missing, []);
  assert.equal(readFileSync(join(dist, 'count.js'), 'utf8'), readFileSync(join(ROOT, 'site', 'count.js'), 'utf8'));

  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  const csp = vercel.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value;
  const connect = csp.split(';').map((d) => d.trim().split(/\s+/)).find((d) => d[0] === 'connect-src');
  assert.ok(connect.includes('https://www.solutionwing.pk'), csp);
});

test('the stylesheet is inlined in every built page (no render-blocking request); /assets/style.css is still built; app.js stays deferred', () => {
  // runs after the build of the test above (tests in one file run in order)
  const dist = join(ROOT, 'dist');
  const css = readFileSync(join(ROOT, 'site', 'style.css'), 'utf8');
  assert.equal(readFileSync(join(dist, 'assets', 'style.css'), 'utf8'), css);
  const html = readdirSync(dist, { recursive: true }).filter((f) => String(f).endsWith('.html'));
  const bad = html.filter((f) => {
    const h = readFileSync(join(dist, f), 'utf8');
    const style = /<head>[\s\S]*<style>([^<]+)<\/style>[\s\S]*<\/head>/.exec(h);
    return !style || !style[1].includes('--accent:#0b7a5f') || h.includes('rel="stylesheet"') || !/<script src="\/assets\/app\.js\?v=\w+" defer><\/script>/.test(h);
  });
  assert.deepEqual(bad, []);
});

test('the light/dark script: one small file in <head> on every page, copied as is, that sends nothing', () => {
  // runs after the build of the first test in this file
  const dist = join(ROOT, 'dist');
  const src = readFileSync(join(ROOT, 'site', 'theme.js'), 'utf8');
  assert.equal(readFileSync(join(dist, 'assets', 'theme.js'), 'utf8'), src);
  assert.ok(src.length < 2500, `theme.js is ${src.length} bytes`);
  assert.doesNotMatch(src, /fetch|sendBeacon|XMLHttpRequest|WebSocket|https?:\/\//);
  const html = readdirSync(dist, { recursive: true }).filter((f) => String(f).endsWith('.html'));
  const bad = html.filter((f) => {
    const h = readFileSync(join(dist, f), 'utf8');
    const head = h.slice(0, h.indexOf('</head>'));
    return (head.match(/<script src="\/assets\/theme\.js\?v=\w+"><\/script>/g) || []).length !== 1 || !/<button type="button" class="theme" id="theme" hidden/.test(h);
  });
  assert.deepEqual(bad, []);
});
