// Signs of a fake "look-alike" repo: a repo made to look like a real tool so that people download a program from
// it. The campaigns seen in the catalog all work the same way: many new accounts make repos with the same name on
// the same days, the repos get almost exactly the same number of stars, and the README sends you to a download on a
// file host or a separate page instead of the repo's own releases. No one sign proves anything, so a repo is marked
// only when a strong sign is there, or two weak ones. We never download or run what such a README links to.
import { isReadme } from './rules.js';

export const SIGNS = {
  'name-clones': {
    strong: true,
    title: 'Same name, many new accounts',
    about: 'At least 3 accounts made repos with the same name within 3 days, with stars within 10% of each other.',
    text: (n) => `${n} repos with this exact name were made by different accounts within a few days of each other, with nearly the same number of stars. Real projects do not appear like this; fake-repo campaigns do.`,
  },
  'download-lure': {
    strong: true,
    title: 'Download outside the repo',
    about: 'The README sends you to a program on a file host or a link shortener, or under a "download for Windows" heading to a separate page, instead of the repo’s own releases.',
    text: () => 'The README sends you to download a program from a file host, a link shortener or a separate page, not from the repo\'s own releases.',
  },
  'star-batch': {
    strong: false,
    title: 'Made in a batch with the same stars',
    about: 'At least 4 repos with 100 or more stars were made on the same day and have stars within 2% of each other.',
    text: (n) => `This repo was created on the same day as ${n - 1} other repos in the catalog that have almost exactly as many stars. Bought or farmed stars look like this.`,
  },
  'readme-hidden': {
    strong: false,
    title: 'Invisible characters at the top of the README',
    about: 'Zero-width characters in the first 40 lines of the README, which split words so that searches and filters miss them.',
    text: () => 'Zero-width characters near the top of the README. They split words so that searches and filters miss them.',
  },
};

const DAY = 864e5;
const nameOf = (repo) => String(repo).split('/')[1].toLowerCase();
const ownerOf = (repo) => String(repo).split('/')[0].toLowerCase();
const close = (a, b, pct, min) => Math.abs(a - b) <= Math.max(min, Math.max(a, b) * pct);

/** Groups of items that are "the same": every member within `near` of the group's first member. */
function clusters(list, near) {
  const out = []; const used = new Set();
  for (const a of list) {
    if (used.has(a)) continue;
    const g = list.filter((b) => !used.has(b) && near(a, b));
    if (g.length) { g.forEach((b) => used.add(b)); out.push(g); }
  }
  return out;
}

/** Map of lower-case repo -> { signs: [{ id, title, text, strong }], campaign: { id, label, count } } for the items
 *  that look like fakes. `scanOf(item)` gives the code check (for the README findings), or null. */
export function findLures(items, scanOf = () => null, { any = false } = {}) {
  const signs = new Map(); // key -> Map(id -> { n, campaign })
  const add = (it, id, n, campaign) => {
    const k = it.repo.toLowerCase();
    if (!signs.has(k)) signs.set(k, new Map());
    if (!signs.get(k).has(id)) signs.get(k).set(id, { n, campaign });
  };
  const live = items.filter((it) => Date.parse(it.created)); // lists and archived repos too: fakes often carry the "awesome" topic

  // 1. the same name from at least 3 accounts, created within 3 days, with stars within 10% of each other
  const byName = new Map();
  for (const it of live) { const n = nameOf(it.repo); if (!byName.has(n)) byName.set(n, []); byName.get(n).push(it); }
  for (const [name, list] of byName) {
    if (new Set(list.map((it) => ownerOf(it.repo))).size < 3) continue;
    const sorted = [...list].sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
    for (const g of clusters(sorted, (a, b) => Math.abs(Date.parse(a.created) - Date.parse(b.created)) <= 3 * DAY && close(a.stars, b.stars, 0.1, 5))) {
      if (g.length < 3 || new Set(g.map((it) => ownerOf(it.repo))).size < 3) continue;
      const days = g.map((it) => it.created.slice(0, 10)).sort();
      const campaign = { id: `name-${name}-${days[0]}`, label: `${g.length} repos named "${g[0].repo.split('/')[1]}", created ${days[0] === days.at(-1) ? `on ${days[0]}` : `${days[0]} to ${days.at(-1)}`}` };
      for (const it of g) add(it, 'name-clones', g.length, campaign);
    }
  }

  // 2. at least 4 repos created on the same day with 100+ stars that are within 2% of each other
  const byDay = new Map();
  for (const it of live) {
    if (it.stars < 100) continue;
    const d = it.created.slice(0, 10);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(it);
  }
  for (const [day, list] of byDay) {
    const sorted = [...list].sort((a, b) => a.stars - b.stars);
    for (const g of clusters(sorted, (a, b) => b.stars >= a.stars && close(a.stars, b.stars, 0.02, 3))) {
      if (g.length < 4) continue;
      const campaign = { id: `day-${day}-${g[0].stars}`, label: `${g.length} repos created on ${day} with ${g[0].stars}–${g.at(-1).stars} stars` };
      for (const it of g) add(it, 'star-batch', g.length, campaign);
    }
  }

  // 3. the README signs, from the code check
  for (const it of live) {
    const s = scanOf(it);
    if (!s?.findings) continue;
    if (s.findings.some((f) => f.r === 'download-lure' && f.s === 'high')) add(it, 'download-lure', 0, null);
    if (s.findings.some((f) => f.r === 'zero-width' && isReadme(f.f) && f.l <= 40)) add(it, 'readme-hidden', 0, null);
  }

  const out = new Map();
  for (const [k, m] of signs) {
    const list = [...m.entries()].map(([id, x]) => ({ id, ...x }));
    const strong = list.filter((x) => SIGNS[x.id].strong).length;
    if (!any && !strong && list.length < 2) continue; // `any`: every repo with a sign (the collector checks those first)
    const campaign = (list.find((x) => x.id === 'name-clones') || list.find((x) => x.campaign))?.campaign || { id: 'other', label: 'Other repos with a download outside the repo' };
    out.set(k, {
      signs: list.map((x) => ({ id: x.id, title: SIGNS[x.id].title, text: SIGNS[x.id].text(x.n), strong: SIGNS[x.id].strong })),
      campaign,
    });
  }
  return out;
}

export const LURE_VERDICT = 'Looks like a fake look-alike repo';
export const LURE_ADVICE = 'Do not download or run anything it links to. Find the real project under its official account instead.';
