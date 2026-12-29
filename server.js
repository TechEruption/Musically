// Tiny static server, no dependencies. Listens on this computer only.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';

const ROOT = fileURLToPath(new URL('./public', import.meta.url));
const PORT = Number(process.env.PORT) || 5177;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm', '.task': 'application/octet-stream', '.mp4': 'video/mp4',
};
// connect-src 'self' means the page cannot send camera data (or anything) elsewhere.
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; " +
  "connect-src 'self' data: blob:; media-src 'self' blob:; img-src 'self' data: blob:";

const server = createServer((req, res) => {
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { res.writeHead(400).end(); return; }
  const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
  let size;
  try {
    if (!file.startsWith(ROOT + sep)) throw 0;
    const s = statSync(file);
    if (!s.isFile()) throw 0;
    size = s.size;
  } catch { res.writeHead(404).end('Not found'); return; }

  const head = {
    'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
    'Content-Security-Policy': CSP, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes',
  };
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  if (m && +m[1] < size) {
    const start = +m[1], end = m[2] ? Math.min(+m[2], size - 1) : size - 1;
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { ...head, 'Content-Length': size });
    createReadStream(file).pipe(res);
  }
});

const url = `http://localhost:${PORT}`;
const open = () => {
  if (!process.argv.includes('--open')) return;
  exec(process.platform === 'win32' ? `start "" ${url}` : process.platform === 'darwin' ? `open ${url}` : `xdg-open ${url}`);
};
server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`Port ${PORT} is busy. If Air Strings is already running, open ${url}\nOtherwise set PORT to another number.`);
  process.exit(1);
});
server.listen(PORT, 'localhost', () => { console.log(`Air Strings: ${url}   (Ctrl+C to stop)`); open(); });
