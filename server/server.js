'use strict';

// B18 旧改云 · 演示后端入口：静态托管仓库根目录 + /api/*。
// 启动：node server/server.js   → http://127.0.0.1:8787/（客户系统）  http://127.0.0.1:8787/admin.html（管理系统）
// 环境变量：PORT（默认 8787）、HOST（默认 127.0.0.1）、B18_DB（默认 server/data/b18.db）。
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const { open } = require('./db');
const seed = require('./seed');
const { createApi } = require('./api');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '127.0.0.1';
const DB_FILE = process.env.B18_DB || path.join(__dirname, 'data', 'b18.db');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.md': 'text/markdown; charset=utf-8'
};

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end('Method Not Allowed'); return; }
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404 Not Found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
}

function createServer(db) {
  const api = createApi(db);
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    if (url.pathname.startsWith('/api/')) {
      api.handle(req, res, url).catch((err) => {
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: String(err && err.message || err) }));
      });
      return;
    }
    serveStatic(req, res, url);
  });
}

if (require.main === module) {
  const db = open(DB_FILE);
  const accounts = seed.seed(db);
  const server = createServer(db);
  server.listen(PORT, HOST, () => {
    console.log('[B18] 旧改云演示后端已启动：http://' + HOST + ':' + PORT + '/');
    console.log('[B18] 客户系统：http://' + HOST + ':' + PORT + '/    管理系统：http://' + HOST + ':' + PORT + '/admin.html');
    console.log('[B18] 数据库：' + DB_FILE);
    console.log('[B18] 演示账号（密码 ' + seed.DEMO_PASSWORD + '）：' + accounts.map((a) => a.username + '（' + a.role + ' ' + a.name + '）').join('、'));
  });
}

module.exports = { createServer, PORT, HOST, DB_FILE };
