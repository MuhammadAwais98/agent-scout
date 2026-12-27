import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { badgeMarkdown, badgeSvg, badgeValue, feedXml } from '../lib/badge.js';

test('the badge says what the check found and the day, never "safe"; a fake says so first', () => {
  assert.deepEqual(badgeValue({ level: 'clean', at: '2026-12-27T03:00:00Z' }), { text: 'no issues found · 27 Dec 2026', color: '#2f6f4f' });
  assert.match(badgeValue({ level: 'review', at: '2026-12-27' }).text, /^review suggested/);
  assert.match(badgeValue({ level: 'attention', at: '2026-12-27' }).text, /^needs attention/);
  assert.equal(badgeValue({}).text, 'not checked yet');
  assert.equal(badgeValue({ level: 'clean', lure: true }).text, 'likely fake repo');
  for (const level of ['clean', 'review', 'attention', '']) assert.doesNotMatch(badgeSvg({ level, at: '2026-12-27' }), /\bsafe\b/i);
  const svg = badgeSvg({ level: 'clean', at: '2026-12-27' });
  assert.match(svg, /^<svg [^>]*role="img" aria-label="AgentScout check: no issues found · 27 Dec 2026"><title>/);
  assert.equal(badgeMarkdown('https://scout.solutionwing.pk', 'acme/x'), '[![AgentScout check](https://scout.solutionwing.pk/badge/acme/x.svg)](https://scout.solutionwing.pk/t/acme/x/)');
});

test('the feed is Atom, escaped', () => {
  const x = feedXml({ site: 'https://s', title: 'T', subtitle: 'a <b> & "c"', updated: '2026-12-27T00:00:00.000Z', entries: [{ id: 'tag:s,2026:new:a/b:2026-12-27', title: 'New <x>', url: 'https://s/t/a/b/', at: '2026-12-27T00:00:00.000Z', summary: 'A & B' }] });
  assert.match(x, /^<\?xml version="1\.0" encoding="utf-8"\?>\n<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
  assert.match(x, /<title>New &lt;x&gt;<\/title>/);
  assert.match(x, /<summary>A &amp; B<\/summary>/);
  assert.ok(!x.includes('<b>'));
});

test('the build wrote a badge for each repo and the feed', { skip: !existsSync('dist/feed.xml') }, () => {
  assert.match(readFileSync('dist/badge/microsoft/playwright-mcp.svg', 'utf8'), /^<svg /);
  const feed = readFileSync('dist/feed.xml', 'utf8');
  assert.ok((feed.match(/<entry>/g) || []).length > 0);
  assert.doesNotMatch(feed, /\bis safe\b/i);
  assert.match(readFileSync('dist/t/microsoft/playwright-mcp/index.html', 'utf8'), /id="badge"/);
});
