import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { handleApi } from './api';

const root = resolve('dist');
const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  const path = new URL(req.url || '/', 'http://localhost').pathname;
  try {
    if (req.method === 'GET' && (path === '/' || path === '/manifest.webmanifest' ||
      path.startsWith('/assets/') || path.startsWith('/icons/'))) {
      const file = resolve(root, '.' + (path === '/' ? '/index.html' : decodeURIComponent(path)));
      if (file.startsWith(root + sep) && await stat(file).then(info => info.isFile()).catch(() => false)) {
        const body = await readFile(file);
        const headers: Record<string,string> = { 'Content-Type': mime[extname(file)] || 'application/octet-stream' };
        res.writeHead(200, headers);
        return res.end(body);
      }
    }
    await handleApi(req, res, controller.signal);
  } catch {
    if (controller.signal.aborted) return;
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: '서버에서 요청을 처리하지 못했습니다.' }));
  }
});
server.listen(Number(process.env.PORT || 8787), '127.0.0.1', () => console.log('AheadCam API listening on localhost'));
