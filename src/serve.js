// `ssh-wrapped --serve`: the landing page and browser version on your own machine.

import http from 'node:http';
import os from 'node:os';
import { createSite } from './site.js';

export function serve({ host = '127.0.0.1', port = 8022, portFixed = false, log = console.error, onListening } = {}) {
  const site = createSite();
  const server = http.createServer(async (req, res) => {
    let p;
    try {
      p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
    } catch {
      p = '';
    }
    if (p === '' || p.endsWith('/')) p += 'index.html';
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    try {
      const file = await site.get(p);
      if (!file) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found\n');
        return;
      }
      res.writeHead(200, {
        'Content-Type': file.type,
        'Content-Length': file.body.length,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      });
      res.end(req.method === 'HEAD' ? undefined : file.body);
    } catch (e) {
      log(`  ${p}: ${e.message}`);
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Something went wrong, see the terminal.\n');
    }
  });

  return new Promise((resolve, reject) => {
    let attempt = 0;
    const tryListen = (p) => {
      server.once('error', (e) => {
        if (e.code === 'EADDRINUSE' && !portFixed && attempt++ < 10) tryListen(p + 1);
        else reject(e.code === 'EADDRINUSE' ? new Error(`Port ${p} is already in use. Pick another with --port.`) : e);
      });
      server.listen(p, host, () => {
        const actual = server.address().port;
        const urls = [];
        if (host === '0.0.0.0' || host === '::') {
          urls.push(`http://localhost:${actual}/`);
          for (const list of Object.values(os.networkInterfaces())) {
            for (const a of list || []) if (a.family === 'IPv4' && !a.internal) urls.push(`http://${a.address}:${actual}/`);
          }
        } else {
          urls.push(`http://${host.includes(':') ? `[${host}]` : host}:${actual}/`);
        }
        onListening?.(urls);
        resolve({ server, urls, port: actual, close: () => new Promise((r) => server.close(r)) });
      });
    };
    tryListen(port);
  });
}
