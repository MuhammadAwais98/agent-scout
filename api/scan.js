// GET /api/scan?repo=owner/name: the code check of one public GitHub repo, for the "Check a repo" page.
// Repos in the catalog answer from the daily scan (unless fresh=1); others are read live. The CDN keeps an answer
// six hours, so the same repo is not read again and again. Optional GITHUB_TOKEN (read-only, public repos) in
// Vercel lifts GitHub's limit from 60 to 5,000 calls an hour.
import { makeCatalog } from '../lib/catalog.js';
import { performance } from 'node:perf_hooks';
import { context, send, serverTiming } from '../lib/server.js';
import { repoName } from '../lib/util.js';

export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Use GET.' }, { Allow: 'GET, HEAD' });
  const qs = new URL(req.url || '/', 'http://x').searchParams;
  const repo = repoName(qs.get('repo'));
  if (!repo) return send(res, 400, { error: 'Give a public GitHub repo as owner/name or a github.com link.' }, { 'Cache-Control': 'no-store' });
  const start = performance.now();
  const ctx = context();
  const it = ctx.catalog.get(repo);
  if (it && ctx.catalog.scanOf(it) && qs.get('fresh') !== '1') {
    const body = { from: 'daily', ...ctx.catalog.view(it, { full: true }) };
    return send(res, 200, body, { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400', 'Server-Timing': serverTiming(start) });
  }
  const out = await ctx.liveScan(repo);
  if (out.error) return send(res, 502, { error: out.error }, { 'Cache-Control': 'no-store', 'Server-Timing': serverTiming(start) });
  const one = makeCatalog({ ...ctx.data, items: [out.item], scans: { [out.item.repo.toLowerCase()]: out.scan } });
  const lure = ctx.catalog.lureFor(out.item, out.scan);
  const body = { from: 'live', inCatalog: !!it, ...one.view(out.item, { full: true }), ...(lure ? { lure } : {}) };
  return send(res, 200, body, { 'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=86400', 'Server-Timing': serverTiming(start) });
}
