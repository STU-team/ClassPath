// 从地图 JSON 生成小程序用的教室节点清单：node schedule/gen_rooms.cjs
// 地图改了节点之后重跑一次，别手改 miniprogram/data/rooms.js
const fs = require('fs');
const path = require('path');

const mapPath = path.join(__dirname, '..', 'backend', 'building_E_simplified_map.json');
const outPath = path.join(__dirname, '..', 'miniprogram', 'data', 'rooms.js');
const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));

const rooms = [];
map.floors.forEach((f) => {
  f.nodes.forEach((n) => {
    if (n.type === 'classroom' && /^\d{3}$/.test(n.id)) {
      rooms.push({ id: n.id, floor: Number(n.id[0]) });
    }
  });
});

rooms.sort((a, b) => (a.floor - b.floor) || (a.id < b.id ? -1 : 1));

const lines = [
  '// 由 backend/building_E_simplified_map.json 生成，别手改',
  '// 只保留 type=classroom 的三位数字节点，导入课表时用它判断教室是否命中地图',
  'module.exports = {',
  '  ROOM_IDS: ['
];
const chunk = [];
rooms.forEach((r, i) => {
  chunk.push("'" + r.id + "'");
  if (chunk.length === 10 || i === rooms.length - 1) {
    lines.push('    ' + chunk.join(', ') + ',');
    chunk.length = 0;
  }
});
lines.push('  ],');
lines.push('  COUNT: ' + rooms.length);
lines.push('};');

fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
const byFloor = rooms.reduce((a, r) => {
  a[r.floor] = (a[r.floor] || 0) + 1;
  return a;
}, {});
console.log('rooms=' + rooms.length + ' byFloor=' + JSON.stringify(byFloor) + ' -> ' + outPath);
