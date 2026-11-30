// 本地地图编辑器服务：node tools/map-editor/server.js
// 只监听 127.0.0.1，仅用于开发期改图；tools/ 在 miniprogramRoot 之外，不进小程序包。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { validateMap } = require('./public/validate.js');
const { serializeMap } = require('./serialize.js');

const ROOT = path.join(__dirname, '..', '..'); // 仓库根目录
const PUBLIC_DIR = path.join(__dirname, 'public');
const FLOORS_DIR = path.join(ROOT, 'frontend', 'floors');
const MAP_PATH = path.join(ROOT, 'backend', 'building_E_simplified_map.json');
const GEN_MAP = path.join(ROOT, 'schedule', 'gen_map.cjs');
const INTEGRITY = path.join(ROOT, 'tests', 'engine', 'graph_integrity.test.js');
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

// 从 frontend/floors/information 解析各层尺寸，格式形如 "floor_1.png ➔ 2480 × 1777"
function readFloorInfo() {
  const infoPath = path.join(FLOORS_DIR, 'information');
  const raw = fs.readFileSync(infoPath, 'utf8');
  const floors = [];
  const re = /floor_(\d+)\.png\s*[➔→>-]+\s*(\d+)\s*[x×*]\s*(\d+)/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const floor = Number(m[1]);
    floors.push({
      floor,
      width: Number(m[2]),
      height: Number(m[3]),
      image: `/floors/floor_${floor}.png`
    });
  }
  floors.sort((a, b) => a.floor - b.floor);
  if (floors.length === 0) throw new Error('未能从 frontend/floors/information 解析出任何楼层尺寸');
  return floors;
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readMap() {
  return JSON.parse(fs.readFileSync(MAP_PATH, 'utf8'));
}

// 写盘前把当前文件复制到 .map-backups/<时间戳>.json，改坏了能直接拷回去
function backupMap() {
  const dir = path.join(ROOT, '.map-backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(dir, `${stamp}.json`);
  fs.copyFileSync(MAP_PATH, dest);
  return dest;
}

function countMap(map) {
  let nodes = 0;
  let edges = 0;
  for (const f of map.floors || []) {
    nodes += (f.nodes || []).length;
    edges += (f.edges || []).length;
  }
  edges += (map.vertical_connections || []).length;
  return { nodes, edges };
}

// 保存：校验形状 → 备份 → 写盘。JSON 用两空格缩进，与仓库现有格式一致
function saveMap(map) {
  if (!map || !Array.isArray(map.floors) || map.floors.length === 0) {
    throw new Error('提交的数据不是有效的地图结构');
  }
  for (const f of map.floors) {
    if (!Array.isArray(f.nodes) || !Array.isArray(f.edges)) {
      throw new Error(`第 ${f.floor} 层的 nodes / edges 不是数组`);
    }
  }
  if (!Array.isArray(map.vertical_connections)) {
    throw new Error('vertical_connections 不是数组');
  }

  // 结构性错误（重复 id、悬空边、非法权重）直接拒绝，避免写出引擎读不懂的图
  const { errors } = validateMap(map);
  if (errors.length) {
    const err = new Error(
      '地图数据有 ' + errors.length + ' 处错误：' + String.fromCharCode(10) + errors.slice(0, 8).join(String.fromCharCode(10))
    );
    err.details = errors;
    throw err;
  }

  const before = countMap(readMap());
  const after = countMap(map);
  const backup = backupMap();
  // 用统一序列化，只写真正变了的行；原样保存时文件内容一致，不碰 mtime
  const next = serializeMap(map);
  if (next !== fs.readFileSync(MAP_PATH, 'utf8')) {
    fs.writeFileSync(MAP_PATH, next);
  }

  return {
    backup: path.relative(ROOT, backup),
    before,
    after
  };
}

// 保存后的同步链路：重新生成 map.js，再跑路网完整性校验。
// 两步都不会抛给前端，失败信息原样回传，由人决定要不要回滚。
function runStep(scriptPath, args) {
  if (!fs.existsSync(scriptPath)) {
    return { ok: false, skipped: true, output: `未找到 ${path.relative(ROOT, scriptPath)}` };
  }
  try {
    const out = execFileSync(process.execPath, [scriptPath, ...(args || [])], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return { ok: true, output: out.trim() };
  } catch (err) {
    const out = ((err && err.stdout) || '') + ((err && err.stderr) || '');
    return { ok: false, output: (out || (err && err.message) || '执行失败').trim() };
  }
}

function syncAfterSave() {
  return {
    genMap: runStep(GEN_MAP),
    integrity: runStep(INTEGRITY)
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 8 * 1024 * 1024) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

// 接口路由表：返回 true 表示已处理
function handleApi(req, res, url) {
  if (url === '/api/floors' && req.method === 'GET') {
    try {
      json(res, 200, { ok: true, floors: readFloorInfo() });
    } catch (err) {
      json(res, 500, { ok: false, message: (err && err.message) || '读取楼层尺寸失败' });
    }
    return true;
  }
  if (url === '/api/map' && req.method === 'GET') {
    try {
      const map = readMap();
      json(res, 200, { ok: true, map, stats: countMap(map) });
    } catch (err) {
      json(res, 500, { ok: false, message: (err && err.message) || '读取地图 JSON 失败' });
    }
    return true;
  }
  if (url === '/api/save' && req.method === 'POST') {
    readBody(req)
      .then((raw) => {
        let map;
        try {
          map = JSON.parse(raw);
        } catch (err) {
          json(res, 400, { ok: false, message: '请求体不是合法 JSON' });
          return;
        }
        let result;
        try {
          result = saveMap(map);
        } catch (err) {
          json(res, 400, {
            ok: false,
            message: (err && err.message) || '保存失败',
            details: err && err.details
          });
          return;
        }
        // 文件已经落盘，同步步骤的失败不影响 ok，但要在页面上明确告警
        const checks = syncAfterSave();
        json(res, 200, { ok: true, ...result, checks });
      })
      .catch((err) => {
        json(res, 400, { ok: false, message: (err && err.message) || '读取请求体失败' });
      });
    return true;
  }
  return false;
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (url.startsWith('/api/')) {
    if (handleApi(req, res, url.split('?')[0])) return;
    sendText(res, 404, '接口不存在：' + url);
    return;
  }
  // 楼层原图直接映射到 frontend/floors/，避免复制一份
  if (url.startsWith('/floors/')) {
    serveStatic(res, FLOORS_DIR, url.slice('/floors'.length));
    return;
  }
  serveStatic(res, PUBLIC_DIR, url === '/' ? '/index.html' : url);
});

server.listen(PORT, HOST, () => {
  console.log(`地图编辑器已启动：http://${HOST}:${PORT}/`);
  console.log(`仓库根目录：${ROOT}`);
});

module.exports = { server, resolveUnder, readFloorInfo, countMap, saveMap, syncAfterSave };
