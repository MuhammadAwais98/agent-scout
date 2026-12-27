// The README badge and the Atom feed, both made by the site build from the daily data.
// The badge says what the last code check found and on which day, never "safe": "no issues found" means nothing the
// checks look for matched, not that the code is harmless. A likely fake says so.
import { esc } from './util.js';

const DATE = (iso) => { const d = new Date(String(iso || '')); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };

/** { text, color } for a repo: its likely-fake verdict first, then the code check level and day. */
export function badgeValue({ level = '', at = '', lure = false } = {}) {
  if (lure) return { text: 'likely fake repo', color: '#b3261e' };
  const day = DATE(at);
  const on = day ? ` · ${day}` : '';
  if (level === 'clean') return { text: `no issues found${on}`, color: '#2f6f4f' };
  if (level === 'review') return { text: `review suggested${on}`, color: '#9a5b00' };
  if (level === 'attention') return { text: `needs attention${on}`, color: '#b3261e' };
  return { text: 'not checked yet', color: '#5b6472' };
}

// Verdana 11px widths, near enough for a badge: narrow, wide and the rest
const charW = (ch) => (/[ilj.,:;'|!·]/.test(ch) ? 3.6 : /[mwMW@]/.test(ch) ? 10 : /[A-Z0-9]/.test(ch) ? 7.6 : 6.4);
const textW = (s) => Math.round([...s].reduce((n, ch) => n + charW(ch), 0));

/** A flat SVG badge, "AgentScout check | <value>". */
export function badgeSvg(v) {
  const left = 'AgentScout check';
  const { text, color } = badgeValue(v);
  const lw = textW(left) + 12; const rw = textW(text) + 12; const w = lw + rw;
  const label = `${left}: ${text}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title>`
    + `<clipPath id="r"><rect width="${w}" height="20" rx="3"/></clipPath><g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#14181f"/><rect x="${lw}" width="${rw}" height="20" fill="${color}"/></g>`
    + `<g fill="#fff" text-anchor="middle" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11"><text x="${lw / 2}" y="14">${esc(left)}</text><text x="${lw + rw / 2}" y="14">${esc(text)}</text></g></svg>`;
}

/** The README snippet for a repo's badge. */
export const badgeMarkdown = (site, repo) => `[![AgentScout check](${site}/badge/${repo}.svg)](${site}/t/${repo}/)`;

/** An Atom feed. entries: [{ id, title, url, at (ISO), summary }], newest first. */
export function feedXml({ site, title, subtitle, updated, entries }) {
  const e = (x) => `<entry><id>${esc(x.id)}</id><title>${esc(x.title)}</title><link href="${esc(x.url)}"/><updated>${esc(x.at)}</updated><summary>${esc(x.summary)}</summary></entry>`;
  return `<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom"><id>${esc(site)}/feed.xml</id><title>${esc(title)}</title><subtitle>${esc(subtitle)}</subtitle><link rel="self" href="${esc(site)}/feed.xml"/><link href="${esc(site)}/"/><updated>${esc(updated)}</updated><author><name>AgentScout by SolutionWing</name></author>\n${entries.map(e).join('\n')}\n</feed>\n`;
}
