'use strict';

/**
 * pathShape 纯几何单测：简化、方向、净方向、楼层尺度、走向描述。
 *
 * 用法：
 *   node tests/engine/path_shape.test.js
 */

const assert = require('assert');

const shape = require('../../miniprogram/engine/pathShape');
const { buildGraph } = require('../../miniprogram/engine/mapData');
const mapJson = require('../../miniprogram/engine/data/map');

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

console.log('pathShape');

check('容差为 0 时原样返回', () => {
  const pts = [[0, 0], [10, 2], [20, 0]];
  assert.deepStrictEqual(shape.simplify(pts, 0), pts);
});

check('不足三点的折线不简化', () => {
  assert.deepStrictEqual(shape.simplify([[0, 0], [5, 5]], 100), [[0, 0], [5, 5]]);
});

check('共线中间点被抹掉', () => {
  const pts = [[0, 0], [50, 0], [100, 0]];
  assert.deepStrictEqual(shape.simplify(pts, 1), [[0, 0], [100, 0]]);
});

check('超过容差的拐点会保留', () => {
  const pts = [[0, 0], [50, 40], [100, 0]];
  assert.deepStrictEqual(shape.simplify(pts, 10), pts);
});

check('小于容差的锯齿被抹平', () => {
  // 沿 x 轴前进，y 在 ±5 之间抖动
  const pts = [[0, 0], [20, 5], [40, -5], [60, 5], [80, 0]];
  const out = shape.simplify(pts, 20);
  assert.deepStrictEqual(out, [[0, 0], [80, 0]]);
});

check('首尾始终保留', () => {
  const pts = [[0, 0], [10, 3], [20, -3], [30, 0]];
  const out = shape.simplify(pts, 1000);
  assert.deepStrictEqual(out, [[0, 0], [30, 0]]);
});

check('主方向按绝对值较大的分量取，相等时取东西', () => {
  assert.strictEqual(shape.stepDirection([0, 0], [10, 3]), '东');
  assert.strictEqual(shape.stepDirection([0, 0], [3, 10]), '南');
  assert.strictEqual(shape.stepDirection([0, 0], [5, 5]), '东');
  assert.strictEqual(shape.stepDirection([10, 10], [0, 10]), '西');
  assert.strictEqual(shape.stepDirection([10, 10], [10, 0]), '北');
});

check('两点重合不产生方向', () => {
  assert.strictEqual(shape.stepDirection([5, 5], [5, 5]), null);
});

check('连续同向合并成一个方向', () => {
  const pts = [[0, 0], [10, 0], [20, 0], [20, 10], [20, 20]];
  assert.deepStrictEqual(shape.directionsOf(pts), ['东', '南']);
});

check('净方向：单轴', () => {
  assert.strictEqual(shape.netDirection([0, 0], [0, 100]), '南');
  assert.strictEqual(shape.netDirection([0, 0], [-100, 0]), '西');
});

check('净方向：两轴都显著时为复合方向', () => {
  assert.strictEqual(shape.netDirection([0, 0], [100, 100]), '东南');
  assert.strictEqual(shape.netDirection([0, 0], [-100, 60]), '西南');
  assert.strictEqual(shape.netDirection([0, 0], [-100, -100]), '西北');
});

check('净方向：次轴分量不足主轴 35% 时只报主轴', () => {
  // dy=100, dx=30 < 35
  assert.strictEqual(shape.netDirection([0, 0], [30, 100]), '南');
  // dy=100, dx=40 >= 35
  assert.strictEqual(shape.netDirection([0, 0], [40, 100]), '东南');
});

check('净方向：位移为零返回 null', () => {
  assert.strictEqual(shape.netDirection([7, 7], [7, 7]), null);
});

console.log('\n楼层尺度');

check('真实地图上八层都有尺度，且大于 0', () => {
  const graph = buildGraph(mapJson);
  const scales = shape.floorScales(graph.floorOfNode, graph.pos);
  for (let floor = 1; floor <= 8; floor += 1) {
    assert.ok(scales.has(floor), `${floor} 楼没有尺度`);
    assert.ok(scales.get(floor) > 0, `${floor} 楼尺度非正`);
  }
});

check('尺度等于该层节点包围盒最长边', () => {
  const graph = buildGraph(mapJson);
  const scales = shape.floorScales(graph.floorOfNode, graph.pos);
  for (const floor of mapJson.floors) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const node of floor.nodes) {
      minX = Math.min(minX, node.x);
      maxX = Math.max(maxX, node.x);
      minY = Math.min(minY, node.y);
      maxY = Math.max(maxY, node.y);
    }
    assert.strictEqual(
      scales.get(floor.floor),
      Math.max(maxX - minX, maxY - minY),
      `${floor.floor} 楼尺度不对`
    );
  }
});

console.log('\n走向描述');

const SCALE = 1000;

check('直线段只有一个方向', () => {
  const r = shape.describeShape([[0, 0], [500, 0]], SCALE);
  assert.deepStrictEqual(r.turns, ['东']);
  assert.strictEqual(r.net, null);
});

check('先南再东的两段', () => {
  const r = shape.describeShape([[0, 0], [0, 300], [400, 300]], SCALE);
  assert.deepStrictEqual(r.turns, ['南', '东']);
  assert.strictEqual(r.net, null);
});

check('锯齿被简化后才取方向', () => {
  // 净向东南，中途有 ±15px 抖动；容差 60 → 抖动全抹掉，剩一段复合位移
  const pts = [[0, 0], [60, 200], [80, 230], [150, 400], [140, 430], [220, 600]];
  const r = shape.describeShape(pts, SCALE);
  assert.deepStrictEqual(r.turns, ['南']);
  assert.strictEqual(r.net, null);
});

check('超过 maxTurns 时给出净方向', () => {
  // 反复南北横跳，简化后仍是很多方向
  const pts = [[0, 0]];
  for (let i = 1; i <= 12; i += 1) {
    pts.push([i * 10, i % 2 === 0 ? -200 : 200]);
  }
  const r = shape.describeShape(pts, 100, { maxTurns: 4 });
  assert.ok(r.turns.length > 4, `应保留原始方向序列，实际 ${r.turns.length}`);
  // 12 个点 x 从 0 到 120，y 停在 -200：净位移 (120, -200) → 东北
  assert.strictEqual(r.net, '东北');
});

check('maxTurns 未超时 net 为 null', () => {
  const r = shape.describeShape([[0, 0], [0, 300], [400, 300]], SCALE, { maxTurns: 4 });
  assert.strictEqual(r.net, null);
});

check('容差受整段长度限制（cap），极短段不会被抹成一笔', () => {
  // 段长 40，ratio 0.06×1000=60，但 cap 0.08×40=3.2，容差应取 3.2
  const pts = [[0, 0], [0, 20], [40, 20]];
  const r = shape.describeShape(pts, SCALE, { ratio: 0.06, cap: 0.08 });
  assert.deepStrictEqual(r.turns, ['南', '东']);
});

check('点数不足返回 null', () => {
  assert.strictEqual(shape.describeShape([[0, 0]], SCALE), null);
  assert.strictEqual(shape.describeShape([], SCALE), null);
});

console.log(`\n通过 ${passed} 项`);
if (failures.length > 0) {
  console.error(`失败 ${failures.length} 项：`);
  for (const f of failures) {
    console.error(`  ${f.name}: ${f.message}`);
  }
  process.exit(1);
}
console.log('全部通过');
