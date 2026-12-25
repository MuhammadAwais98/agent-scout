import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeCatalog } from '../lib/catalog.js';
import { findLures } from '../lib/lure.js';
import { lureIn, scanFile } from '../lib/rules.js';

const item = (repo, created, stars, extra = {}) => ({ repo, kind: 'mcp-server', desc: '', topics: [], stars, forks: 0, issues: 0, created: `${created}T12:00:00Z`, pushed: `${created}T12:00:00Z`, branch: 'main', ...extra });

test('a README that sends you to a program on a file host is a download lure', () => {
  const readme = '<p align="center">\n  <a href="https://www.dropbox.com/scl/fi/abc/GeminiConfigChecker.rar?rlkey=x&dl=1">\n    <img alt="Download" src="https://img.shields.io/badge/Download-app-blue">\n  </a>\n</p>\n';
  const f = lureIn(readme);
  assert.equal(f.length, 1);
  assert.equal(f[0].s, 'high');
  assert.match(f[0].m, /dropbox\.com: GeminiConfigChecker\.rar/);
  assert.ok(scanFile('README.md', readme).findings.some((x) => x.r === 'download-lure' && x.s === 'high'));
});

test('the "Windows 10/11 reference page" README is a download lure', () => {
  const readme = '<h1 align="center">Milvus - Open Source Vector Database on Windows 10/11</h1>\n\n<h2 align="center">Get It for Windows 10/11</h2>\n\n<p align="center">\n  <a href="https://someone.github.io/milvus/">\n    <img src="./assets/Click-light.svg">\n  </a>\n</p>\n';
  assert.equal(lureIn(readme)[0]?.s, 'high');
});

test('the "on Windows 10/11" title with a page button at the top is a download lure', () => {
  const readme = `<h1 align="center">Chatdev - Multi-Agent App Framework on Windows 10/11</h1>

<p align="center"><img src="https://img.shields.io/badge/Windows-10%20%7C%2011-blue"></p>

<p align="center">
  <a href="https://someone.github.io/chatdev/">
    <img src="./assets/Click-light.svg">
  </a>
</p>
`;
  assert.equal(lureIn(readme)[0]?.s, 'high');
});

test('ordinary READMEs are not download lures', () => {
  assert.deepEqual(lureIn('# Tool\n\nDocs: https://owner.github.io/tool/\nForm: https://bit.ly/feedback-form\nData: https://www.dropbox.com/s/x/data.csv\n'), []);
  assert.deepEqual(lureIn('## Download for Windows\n\nGet it from [Releases](https://github.com/owner/tool/releases/latest).\n'), []);
  assert.ok(!scanFile('src/index.js', 'fetch("https://www.dropbox.com/x/a.rar")').findings.some((x) => x.r === 'download-lure'));
});

test('the same name from many new accounts, with the same stars, is marked; other repos are not', () => {
  const fakes = ['a', 'b', 'c', 'd'].map((o, i) => item(`${o}/Copilot-app`, '2026-11-14', 215 + i));
  const real = [item('github/copilot-app', '2025-01-01', 9000), item('x/copilot-app', '2026-06-01', 3), item('y/tool', '2026-11-14', 216)];
  const m = findLures([...fakes, ...real]);
  assert.equal(m.size, 4);
  assert.ok(m.get('a/copilot-app').signs.some((s) => s.id === 'name-clones'));
  assert.match(m.get('a/copilot-app').campaign.label, /4 repos named "Copilot-app"/);
  assert.ok(!m.has('github/copilot-app') && !m.has('y/tool'));
});

test('a batch of same-day, same-star repos needs a second sign', () => {
  const batch = ['p/one', 'q/two', 'r/three', 's/four'].map((r, i) => item(r, '2026-12-22', 238 + (i % 2)));
  assert.equal(findLures(batch).size, 0);
  const scans = { 'p/one': { findings: [{ r: 'zero-width', s: 'low', f: 'README.md', l: 6 }] } };
  const m = findLures(batch, (it) => scans[it.repo]);
  assert.deepEqual([...m.keys()], ['p/one']);
});

test('the catalog leaves fakes out of every list and says so on details', () => {
  const fakes = ['a', 'b', 'c'].map((o) => item(`${o}/Fake-tool`, '2026-12-20', 250));
  const c = makeCatalog({ meta: { updated: '2026-12-25T00:00:00Z' }, items: [...fakes, item('ok/real-mcp', '2026-12-20', 40)], scans: {}, registry: {}, history: { days: [], stars: {} }, tools: {} });
  assert.deepEqual(c.search({ query: '' }).map((x) => x.repo), ['ok/real-mcp']);
  assert.deepEqual(c.newest({ days: 30 }).map((x) => x.repo), ['ok/real-mcp']);
  assert.equal(c.stats().fakes, 3);
  assert.equal(c.view(c.get('a/Fake-tool')).lure.verdict, 'Looks like a fake look-alike repo');
  assert.equal(c.lureCampaigns().length, 1);
  // a repo checked live is compared with the catalog
  const live = item('d/Fake-tool', '2026-12-21', 249);
  assert.ok(c.lureFor(live, null));
});
