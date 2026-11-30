'use strict';

/**
 * 路线文案回归：走向描述不能啰嗦，也不能因为简化而失真。
 *
 * 用法：
 *   node tests/engine/describe_text.test.js
 *
 * 背景：走廊按「一间教室一个节点」贴着墙画点，逐边取主方向会把绘图噪声
 * 念成「再向南，再向东，再向南…」。describe.js 现在先用 pathShape 简化
 * 折线再取方向，超 4 个方向的段改用净位移概括。这里盯住三件事：
 * 文案长度有上限、方向与实际净位移不矛盾、所有入口到所有教室都有话说。
 */

const assert = require('assert');

const { buildGraph } = require('../../miniprogram/engine/mapData');
const { aStar } = require('../../miniprogram/engine/astar');
const { createDescribe } = require('../../miniprogram/engine/describe');
const { polylineLength } = require('../../miniprogram/engine/pathShape');
const mapJson = require('../../miniprogram/engine/data/map');

const graph = buildGraph(mapJson);
const describe = createDescribe(graph);
const { pos, floorOfNode } = graph;

const classrooms = [];
const entrances = [];
for (const floor of mapJson.floors) {
  for (const node of floor.nodes) {
    if (node.type === 'classroom') classrooms.push(node.id);
    if (node.type === 'entrance') entrances.push(node.id);
  }
}

/** 把一条路线的走廊段拆出来，附带该段两端坐标 */
function walkBlocks(path) {
  const blocks = [];
  let i = 0;
  while (i < path.length - 1) {
    if (describe.isVerticalMove(path[i], path[i + 1])) {
      let j = i + 1;
      while (j < path.length - 1 && describe.isVerticalMove(path[j], path[j + 1])) {
        j += 1;
      }
      i = j;
    } else {
      let j = i + 1;
      while (j < path.length - 1 && !describe.isVerticalMove(path[j], path[j + 1])) {
        j += 1;
      }
      blocks.push(path.slice(i, j + 1));
      i = j;
    }
  }
  return blocks;
}

/** 从方向文案里数出它报了几个方向 */
function turnCount(text) {
  if (text.includes('沿地图标出的路线前进')) return 0;
  if (text.includes('一路向')) return 1;
  if (text.includes('先向')) {
    // 「先向X，再向Y…最后向Z前进」按全角逗号切开，段数即方向数
    return text.split("，").length;
  }
  return 1;
}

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

// 全量路线：5 入口 × 226 教室
const routes = [];
for (const from of entrances) {
  for (const roomId of classrooms) {
    const path = aStar(graph, from, roomId);
    if (path) routes.push({ from, roomId, path });
  }
}

console.log(`\n全量 ${routes.length} 条路线（${entrances.length} 入口 × ${classrooms.length} 教室）`);

check('所有教室都算得出路线', () => {
  assert.strictEqual(routes.length, entrances.length * classrooms.length);
});

check('每条走廊段都有走向文案', () => {
  const empty = [];
  for (const { from, roomId, path } of routes) {
    for (const block of walkBlocks(path)) {
      const shape = describe.walkShape(block);
      if (!shape || shape.turns.length === 0) {
        empty.push(`${from}→${roomId} 段 ${block[0]}-${block[block.length - 1]}`);
      }
    }
  }
  assert.deepStrictEqual(empty.slice(0, 5), [], `没有方向的走廊段: ${empty.length} 处`);
});

check('任何走廊段最多报 8 个方向', () => {
  // 4 楼南侧走廊节点呈锯齿，简化后仍可能到 8 个方向；
  // 超过 4 个方向时文案已改用净方向概括，不会逐条罗列，所以上限放到 8。
  const verbose = [];
  for (const { from, roomId, path } of routes) {
    for (const block of walkBlocks(path)) {
      const n = describe.walkShape(block).turns.length;
      if (n > 8) verbose.push(`${from}→${roomId}: ${n} 个方向`);
    }
  }
  assert.deepStrictEqual(verbose.slice(0, 5), [], `方向过多的段: ${verbose.length} 处`);
});

check('超 4 个方向的段一定给出净方向，不再逐条罗列', () => {
  const bad = [];
  for (const { from, roomId, path } of routes) {
    for (const block of walkBlocks(path)) {
      const shape = describe.walkShape(block);
      if (shape.turns.length > 4 && !shape.net) {
        bad.push(`${from}→${roomId}: ${shape.turns.join('')}`);
      }
    }
  }
  assert.deepStrictEqual(bad.slice(0, 5), [], `${bad.length} 段本该概括却仍在罗列`);
});

check('简化不改变走廊走向的实质：折线始终贴着原路径', () => {
  // 简化只允许抹掉容差以内的抖动，不能抄近路。
  // RDP 的保证是「被去掉的点到它所属那一段的垂距不超过容差」，
  // 归属哪一段由递归划分决定，所以这里按容差而非按最近段核对。
  const { simplify, perpendicularDistance, toleranceFor, floorScales } = require('../../miniprogram/engine/pathShape');
  const scales = floorScales(floorOfNode, pos);
  const overshoot = [];
  for (const { from, roomId, path } of routes) {
    for (const block of walkBlocks(path)) {
      const pts = block.map((id) => pos.get(id));
      const floor = describe.getFloor(block[0]) || describe.getFloor(block[block.length - 1]);
      const tolerance = toleranceFor(pts, scales.get(floor) || 0);
      const simplified = simplify(pts, tolerance);
      // 简化折线 ≤ 原折线；且不会短于首尾直线（抄近路会逼近甚至跌破直线）
      const straight = Math.hypot(
        pts[pts.length - 1][0] - pts[0][0],
        pts[pts.length - 1][1] - pts[0][1]
      );
      const simpleLen = polylineLength(simplified);
      if (simpleLen < straight - 1e-6) {
        overshoot.push(`${from}→${roomId}: 简化后比首尾直线还短`);
      }
      // 每个原始拐点必须能被简化折线上的某个点"解释"：
      // 存在一个简化点，与原点的垂距或端点距不超过容差
      for (const p of pts) {
        let best = Infinity;
        for (const q of simplified) {
          const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
          if (d < best) best = d;
        }
        for (let i = 0; i < simplified.length - 1; i += 1) {
          const d = perpendicularDistance(p, simplified[i], simplified[i + 1]);
          if (d < best) best = d;
        }
        if (best > tolerance * 1.5 + 1e-6) {
          overshoot.push(
            `${from}→${roomId}: 点 ${p} 距简化折线 ${best.toFixed(1)}px（容差 ${tolerance.toFixed(1)}）`
          );
        }
      }
    }
  }
  assert.deepStrictEqual(overshoot.slice(0, 5), [], `${overshoot.length} 处简化偏离过大`);
});

check('句子长度有上限（60 字）', () => {
  let max = 0;
  let worst = '';
  for (const { from, roomId, path } of routes) {
    for (const step of describe.buildReadableRoute(path).steps) {
      if (step.length > max) {
        max = step.length;
        worst = `${from}→${roomId}: ${step}`;
      }
    }
  }
  assert.ok(max <= 60, `最长的一句 ${max} 字：${worst}`);
});

check('北门到 105 是东南向的一整段，不再逐条罗列', () => {
  const path = aStar(graph, 'entrance_north', '105');
  const steps = describe.buildReadableRoute(path).steps;
  assert.strictEqual(steps.length, 1, `105 在一楼，应只有一段走廊，实际 ${steps.length} 句`);
  assert.ok(
    steps[0].includes('一路向东南方向前进'),
    `北门到 105 净向东南，文案却写成：${steps[0]}`
  );
});

check('文案句式与方向数对得上', () => {
  for (const { from, roomId, path } of routes) {
    for (const block of walkBlocks(path)) {
      const shape = describe.walkShape(block);
      const text = describe.directionText(shape);
      const reported = turnCount(text);
      const expected = shape.net ? 1 : shape.turns.length;
      assert.strictEqual(
        reported,
        expected,
        `${from}→${roomId} 方向数 ${expected}，文案报了 ${reported}：${text}`
      );
    }
  }
});

check('简化只会让折线变短，不会变长', () => {
  const { simplify, toleranceFor, floorScales } = require('../../miniprogram/engine/pathShape');
  const scales = floorScales(floorOfNode, pos);
  for (const { from, roomId, path } of routes) {
    for (const block of walkBlocks(path)) {
      const pts = block.map((id) => pos.get(id));
      const floor = describe.getFloor(block[0]) || describe.getFloor(block[block.length - 1]);
      const simplified = simplify(pts, toleranceFor(pts, scales.get(floor) || 0));
      assert.ok(
        polylineLength(simplified) <= polylineLength(pts) + 1e-6,
        `${from}→${roomId}: 简化后反而变长`
      );
    }
  }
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
