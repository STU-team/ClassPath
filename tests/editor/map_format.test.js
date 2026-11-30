'use strict';

/**
 * 地图文件格式的回归检查（issue #28）。
 *
 * 用法：
 *   node tests/editor/map_format.test.js
 *
 * 为什么要有这一项：
 * 编辑器保存时若换一套写法（LF、整数权重写成 85），一次保存就把整份文件重排，
 * 改一个坐标也产生几千行 diff。现在编辑器与写盘都走 tools/map-editor/serialize.js，
 * 这里把「文件本身必须是它的输出」钉死：文件一旦被别的写法重排，这条会报。
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const MAP_PATH = process.env.CP_MAP_PATH || path.join(ROOT, 'backend', 'building_E_simplified_map.json');
const SERVER = path.join(ROOT, 'tools', 'map-editor', 'server.js');

const { serializeMap } = require(path.join(ROOT, 'tools', 'map-editor', 'serialize.js'));

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures.push({ name, message: err.message });
    console.log(`  FAIL ${name}: ${err.message}`);
  }
}

const raw = fs.readFileSync(MAP_PATH, 'utf8');
const map = JSON.parse(raw);

check('文件就是 serializeMap 的输出', () => {
  // 仓库里换行由 git 的 autocrlf 决定：Windows 工作区是 CRLF，Linux CI 检出是 LF，
  // 两边都应与序列化结果一致，所以比较前先统一成 LF
  const normalized = raw.replace(/\r\n/g, '\n');
  assert.strictEqual(
    normalized,
    serializeMap(map).replace(/\r\n/g, '\n'),
    '地图文件被别的写法重排过，原样保存会产生整文件 diff'
  );
});

check('换行风格统一，文件末尾有换行', () => {
  // git 的 autocrlf 让同一份文件在 Windows 是 CRLF、在 Linux 检出是 LF，
  // 这里不要求必须是 CRLF，只要求全篇只用一种
  if (raw.includes('\r\n')) {
    const rest = raw.replace(/\r\n/g, '');
    assert.ok(!rest.includes('\n'), 'CRLF 文件里混入了只有 LF 的换行');
    assert.ok(!rest.includes('\r'), 'CRLF 文件里混入了只有 CR 的换行');
  } else {
    assert.ok(!raw.includes('\r'), 'LF 文件里混入了 CR');
  }
  assert.ok(/\r?\n$/.test(raw), '文件末尾缺少换行');
});

check('整数权重保留一位小数', () => {
  const walked = [];
  const visit = (v) => {
    if (Array.isArray(v)) {
      v.forEach(visit);
    } else if (v && typeof v === 'object') {
      Object.keys(v).forEach((k) => {
        if (k === 'weight') {
          walked.push(v[k]);
        } else {
          visit(v[k]);
        }
      });
    }
  };
  map.floors.forEach((f) => visit(f.edges));
  visit(map.vertical_connections);
  assert.ok(walked.length > 0, '没有读到任何 weight');
  const ints = walked.filter((w) => Number.isInteger(w));
  assert.ok(ints.length > 0, '没有整数权重可校验');
  ints.forEach((w) => {
    assert.ok(raw.includes(`"weight": ${w}.0`), `权重 ${w} 没有写成 ${w}.0`);
  });
});

check('编辑器保存走的是同一个序列化函数', () => {
  const source = fs.readFileSync(SERVER, 'utf8');
  assert.ok(/require\('\.\/serialize\.js'\)/.test(source), 'server.js 没有引入 serialize.js');
  assert.ok(/serializeMap\(map\)/.test(source), 'saveMap 没有调用 serializeMap');
  assert.ok(!/JSON\.stringify\(map, null, 2\)/.test(source), 'saveMap 里还留着 JSON.stringify');
});

console.log('');
if (failures.length) {
  failures.forEach((f) => console.log(`  FAIL ${f.name}: ${f.message}`));
  console.log(`通过 ${passed} 项，失败 ${failures.length} 项`);
  process.exit(1);
}
console.log(`通过 ${passed} 项，失败 0 项`);
