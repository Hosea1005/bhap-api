// Server statis kecil untuk halaman uji push. Service worker hanya jalan di
// https atau http://localhost, jadi halaman ini tidak bisa dibuka sebagai file://.
// Pemakaian: npm run push:page   (PUSH_TEST_PORT untuk mengganti port 5510)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PUSH_TEST_PORT || 5510);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
// Hanya file yang memang dilayani; selain ini 404 (termasuk serve.mjs sendiri).
const FILES = new Set(['/index.html', '/config.js', '/firebase-messaging-sw.js']);

http
  .createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const name = pathname === '/' ? '/index.html' : pathname;
    if (!FILES.has(name)) {
      res.writeHead(404).end('Tidak ditemukan');
      return;
    }
    fs.readFile(path.join(root, name), (error, body) => {
      if (error) {
        res.writeHead(404).end(name === '/config.js' ? '// config.js belum dibuat' : 'Tidak ditemukan');
        return;
      }
      res.writeHead(200, { 'content-type': TYPES[path.extname(name)], 'cache-control': 'no-store' }).end(body);
    });
  })
  .listen(port, '127.0.0.1', () => {
    console.log(`Halaman uji push: http://localhost:${port}`);
  });
