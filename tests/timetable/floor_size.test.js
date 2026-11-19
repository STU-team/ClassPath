// FLOOR_SIZE 与 frontend/floors/information 对账：改图后忘了同步尺寸，这里会先报出来
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const { FLOOR_SIZE } = require(path.join(ROOT, 'miniprogram', 'data', 'floors.js'));

const text = fs.readFileSync(path.join(ROOT, 'frontend', 'floors', 'information'), 'utf8');
const fromSource = {};
for (const line of text.split(/\r?\n/)) {
  const m = line.match(/floor_(\d)\.png\s*[➔→]\s*(\d+)\s*×\s*(\d+)/);
  if (m) {
    fromSource[Number(m[1])] = { width: Number(m[2]), height: Number(m[3]) };
  }
}

assert.deepStrictEqual(Object.keys(fromSource).map(Number).sort(), [1, 2, 3, 4, 5, 6, 7, 8], 'information 应列出 1-8 层');
assert.deepStrictEqual(
  Object.keys(FLOOR_SIZE).map(Number).sort(),
  [1, 2, 3, 4, 5, 6, 7, 8],
  'FLOOR_SIZE 应覆盖 1-8 层'
);

for (const floor of Object.keys(fromSource)) {
  const want = fromSource[floor];
  const got = FLOOR_SIZE[floor];
  assert.ok(got, floor + ' 层缺少 FLOOR_SIZE');
  assert.strictEqual(got.width, want.width, floor + ' 层宽度与 information 不一致');
  assert.strictEqual(got.height, want.height, floor + ' 层高度与 information 不一致');
}

console.log('FLOOR_SIZE 与 frontend/floors/information 一致（8 层）');
