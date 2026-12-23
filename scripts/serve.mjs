// Local preview: serves dist/ and runs the two API handlers, like Vercel does. `npm run dev`, then
// http://localhost:3000 and, for the MCP server, http://localhost:3000/mcp
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import mcp from '../api/mcp.js';
import scan from '../api/scan.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/mcp' || url.pathname === '/api/mcp') return mcp(req, res);
  if (url.pathname === '/api/scan') return scan(req, res);
  let file = normalize(join(DIST, decodeURIComponent(url.pathname)));
  if (!file.startsWith(DIST)) { res.statusCode = 400; return res.end(); }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) { res.statusCode = 404; file = join(DIST, '404.html'); }
  res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream');
  createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`AgentScout on http://localhost:${PORT} (MCP: http://localhost:${PORT}/mcp)`));
