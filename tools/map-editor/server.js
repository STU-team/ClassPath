// 本地地图编辑器服务：node tools/map-editor/server.js
// 只监听 127.0.0.1，仅用于开发期改图；tools/ 在 miniprogramRoot 之外，不进小程序包。
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..'); // 仓库根目录
const PUBLIC_DIR = path.join(__dirname, 'public');
const HOST = '127.0.0.1';
const PORT = process.env.MAP_EDITOR_PORT ? Number(process.env.MAP_EDITOR_PORT) : 5180;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

// 把 URL 路径解析到某个基准目录下，越界（..）一律拒绝
function resolveUnder(baseDir, urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const target = path.normalize(path.join(baseDir, clean));
  if (target !== baseDir && !target.startsWith(baseDir + path.sep)) return null;
  return target;
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      sendText(res, 404, '找不到文件：' + path.relative(ROOT, filePath));
      return;
    }
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}

function serveStatic(res, baseDir, urlPath) {
  const filePath = resolveUnder(baseDir, urlPath);
  if (!filePath) {
    sendText(res, 403, '路径越界');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err) {
      sendText(res, 404, '找不到：' + urlPath);
      return;
    }
    if (stat.isDirectory()) {
      serveFile(res, path.join(filePath, 'index.html'));
      return;
    }
    serveFile(res, filePath);
  });
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (url.startsWith('/api/')) {
    sendText(res, 404, '接口尚未实现：' + url);
    return;
  }
  serveStatic(res, PUBLIC_DIR, url === '/' ? '/index.html' : url);
});

server.listen(PORT, HOST, () => {
  console.log(`地图编辑器已启动：http://${HOST}:${PORT}/`);
  console.log(`仓库根目录：${ROOT}`);
});

module.exports = { server, resolveUnder };
