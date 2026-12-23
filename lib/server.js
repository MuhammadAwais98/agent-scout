// What the two HTTP endpoints share: the data (read once per running copy), the GitHub client for live checks, and
// reading a request body. Written for plain Node (req, res), so the same handlers run on Vercel and in serve.mjs.
import { makeCatalog, loadData } from './catalog.js';
import { makeGitHub } from './github.js';
import { liveScan } from './live.js';

let state = null;
export function context(dir) {
  if (!state) {
    const data = loadData(dir);
    const catalog = makeCatalog(data);
    const gh = makeGitHub({ token: process.env.GITHUB_TOKEN || '', timeout: 8000 });
    state = { data, catalog, gh, liveScan: (repo) => liveScan(gh, repo, catalog) };
  }
  return state;
}

export async function readJson(req, max = 1_000_000) {
  if (req.body !== undefined && typeof req.body !== 'string' && !Buffer.isBuffer(req.body)) return req.body;
  let text = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : null;
  if (text === null) {
    text = '';
    for await (const chunk of req) { text += chunk; if (text.length > max) throw Object.assign(new Error('too large'), { status: 413 }); }
  }
  return JSON.parse(text);
}

export function send(res, status, body, headers = {}) {
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (body === null || body === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.end(JSON.stringify(body));
}
