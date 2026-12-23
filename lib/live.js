// A scan on request (the "Check a repo" page and the MCP check_safety tool), for any public GitHub repo.
import { fromRepo } from './discover.js';
import { scanRepo } from './scan.js';
import { repoName } from './util.js';

const cache = new Map(); // per running copy: repo -> { at, out }
const KEEP = 6 * 3600 * 1000;

/** { item, scan } or { error }. Uses the catalog's copy of the repo when it has one. */
export async function liveScan(gh, input, catalog) {
  const repo = repoName(input);
  if (!repo) return { error: 'Give a public GitHub repo as owner/name or a github.com link.' };
  const key = repo.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < KEEP) return hit.out;
  let item = catalog?.get(repo);
  if (!item) {
    const r = await gh.repo(repo);
    if (!r) return { error: gh.stats.limited.core ? 'GitHub\'s hourly limit is used up. Try again later.' : `Could not find the public repo ${repo} on GitHub.` };
    item = fromRepo(r, { force: true });
    if (!item) return { error: 'This repo cannot be checked here.' };
  }
  const scan = await scanRepo(gh, item);
  if (!scan) return { error: 'Could not read the repo\'s files from GitHub. Try again in a minute.' };
  const out = { item, scan };
  cache.set(key, { at: Date.now(), out });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return out;
}
