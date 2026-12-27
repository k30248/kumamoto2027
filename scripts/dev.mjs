// Local copy of the whole thing: http://localhost:8787 (data resets when it stops)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { load } from './fake-google.mjs';
const g = load(), root = new URL('../docs/', import.meta.url);
const type = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
http.createServer(async (q, s) => {
  const path = q.url.split('?')[0].slice(1) || 'index.html';
  if (path === 'exec') { let b = ''; for await (const x of q) b += x; s.setHeader('Content-Type', 'application/json'); return s.end(JSON.stringify(g.post(b))); }
  if (path === 'config.js') { s.setHeader('Content-Type', 'text/javascript'); return s.end("export const API = '/exec';"); }
  if (path.includes('..')) { s.statusCode = 404; return s.end(); }
  try { const f = await readFile(new URL(path, root)); s.setHeader('Content-Type', type[path.split('.').pop()] || 'text/plain'); s.end(f); } catch { s.statusCode = 404; s.end(); }
}).listen(8787, '127.0.0.1', () => console.log('http://localhost:8787'));
