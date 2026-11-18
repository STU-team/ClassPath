// 从地图 JSON 生成小程序用的地图数据模块：node schedule/gen_map.cjs
// 地图改了之后重跑一次，别手改 miniprogram/engine/data/map.js
//
// 用法：
//   node schedule/gen_map.cjs           生成并写入
//   node schedule/gen_map.cjs --check   只校验，不一致时以非零码退出（CI/提交前用）
//
// 为什么需要这个脚本：真机上读不到仓库根目录的 backend/，地图数据必须随包内嵌。
// 手抄会漂移，所以由脚本从唯一数据源生成。
const fs = require('fs');
const path = require('path');

const mapPath = path.join(__dirname, '..', 'backend', 'building_E_simplified_map.json');
const outPath = path.join(__dirname, '..', 'miniprogram', 'engine', 'data', 'map.js');

const HEADER = '// 由 schedule/gen_map.cjs 从 backend/building_E_simplified_map.json 生成，勿手改\n';

function render() {
  const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  return HEADER + 'module.exports = ' + JSON.stringify(map) + ';\n';
}

function main() {
  const checkOnly = process.argv.includes('--check');
  const next = render();

  let current = null;
  if (fs.existsSync(outPath)) {
    current = fs.readFileSync(outPath, 'utf8');
  }

  if (checkOnly) {
    // Windows 上 core.autocrlf 会把工作区还原成 CRLF，而本脚本写出的是 LF。
    // 行尾差异不算内容差异，否则每次 checkout 完第一次 --check 都会误报。
    const same = current !== null && current.replace(/\r\n/g, '\n') === next;
    if (same) {
      console.log('map.js 与地图 JSON 一致');
      return;
    }
    console.error('map.js 与地图 JSON 不一致，请运行 node schedule/gen_map.cjs');
    process.exit(1);
  }

  fs.writeFileSync(outPath, next);
  console.log('已生成 ' + path.relative(path.join(__dirname, '..'), outPath));
  const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  let nodes = 0;
  let edges = 0;
  for (const floor of map.floors) {
    nodes += floor.nodes.length;
    edges += floor.edges.length;
  }
  edges += (map.vertical_connections || []).length;
  console.log(`节点 ${nodes}，边 ${edges}，体积 ${Buffer.byteLength(next)} 字节`);
}

main();
