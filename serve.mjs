#!/usr/bin/env node
// Zero-dependency static server for the built UI (app/dist).
//   node serve.mjs [--host 127.0.0.1] [--port 8772] [--dir dist]
// e.g. on your LAN:  node serve.mjs --host 0.0.0.0 --port 8772
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { pipeline } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = { host: '127.0.0.1', port: 8772, dir: path.join(here, 'public') };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--host') opt.host = args[++i];
  else if (a === '--port') opt.port = Number(args[++i]);
  else if (a === '--dir') opt.dir = path.resolve(args[++i]);
  else if (a === '-h' || a === '--help') {
    console.log('usage: node serve.mjs [--host HOST] [--port PORT] [--dir DIR]');
    process.exit(0);
  } else {
    console.error(`unknown argument ${a}`);
    process.exit(2);
  }
}
if (!Number.isInteger(opt.port) || opt.port < 0 || opt.port > 65535) {
  console.error('invalid --port');
  process.exit(2);
}
const root = path.resolve(opt.dir);
if (!fs.existsSync(path.join(root, 'index.html'))) {
  console.error(`${root}/index.html not found: run \`npm run build\` first`);
  process.exit(1);
}
const realRoot = fs.realpathSync(root);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.stl': 'model/stl',
  '.3mf': 'model/3mf',
  '.webmanifest': 'application/manifest+json',
};

function send(res, code, text) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' }).end(text);
}

// Resolve a request path to a file inside root, or return null (bad request / outside root).
function resolvePath(urlPath) {
  let rel;
  try {
    rel = decodeURIComponent(new URL(urlPath, 'http://x').pathname);
  } catch {
    return null;
  }
  // NUL and other control characters make fs.* throw synchronously; never a valid asset name
  if (/[\u0000-\u001f\u007f]/.test(rel) || rel.includes('\\')) return null;
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(root, path.normalize(rel));
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  return { rel, file };
}

async function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  const r = resolvePath(req.url);
  if (!r) return send(res, 400, 'bad request');
  const { rel, file } = r;
  let fh;
  try {
    // refuse symlinks that leave the web root (the lexical check above can't see them)
    const real = await fsp.realpath(file);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) return send(res, 404, 'not found');
    fh = await fsp.open(real, 'r');
    const st = await fh.stat();
    if (!st.isFile()) {
      await fh.close();
      return send(res, 404, 'not found');
    }
    const ext = path.extname(file).toLowerCase();
    const hashed = rel.startsWith('/assets/'); // Vite's content-hashed files never change
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'content-length': st.size,
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    if (req.method === 'HEAD') {
      await fh.close();
      res.end();
      return;
    }
    // pipeline destroys both ends on error or client abort, so the file handle is always released
    const src = fh.createReadStream({ start: 0, end: Math.max(0, st.size - 1), autoClose: true });
    fh = null;
    if (st.size === 0) {
      src.destroy();
      res.end();
      return;
    }
    pipeline(src, res, (err) => {
      if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(`stream ${rel}: ${err.code || err.message}`);
    });
  } catch (err) {
    if (fh) await fh.close().catch(() => {});
    const code = err && (err.code === 'ENOENT' || err.code === 'ENOTDIR' || err.code === 'EISDIR') ? 404 : err && err.code === 'EACCES' ? 403 : 500;
    if (code === 500) console.error(`request ${rel}: ${err.code || err.message}`);
    send(res, code, code === 404 ? 'not found' : code === 403 ? 'forbidden' : 'server error');
  }
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(`handler: ${err.message}`);
    try {
      send(res, 500, 'server error');
    } catch {
      res.destroy();
    }
  });
});
// last line of defence: log instead of dying (systemd also restarts the unit)
process.on('uncaughtException', (err) => console.error(`uncaught: ${err.stack || err.message}`));
server.on('error', (e) => {
  console.error(`server error: ${e.message}`);
  process.exit(1);
});
server.listen(opt.port, opt.host, () => {
  const a = server.address();
  console.log(`kumiko-cad: serving ${root} at http://${a.address}:${a.port}/`);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
