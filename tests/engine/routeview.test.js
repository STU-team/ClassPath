'use strict';

/**
 * B-6 验收：折线几何与光点定位。
 *
 * 用法：
 *   node miniprogram/engine/__tests__/routeview.test.js
 *
 * routeView 只做几何、不碰 canvas API，所以能直接在 Node 里断言。
 * 光点动画本身依赖 requestAnimationFrame，只能在真机/开发者工具里看，
 * 这里覆盖的是它依赖的纯函数。
 */

const assert = require('assert');
const routeView = require('../../miniprogram/utils/routeView');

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

console.log('折线拼接');

check('同层多段按顺序首尾相接', () => {
  const route = {
    ok: true,
    segments: [
      { type: 'walk', floor: 1, points: [{ x: 0, y: 0, nodeId: 'a' }, { x: 10, y: 0, nodeId: 'b' }] },
      { type: 'elevator', elevatorName: '北侧右电梯', fromFloor: 1, toFloor: 2 },
      { type: 'walk', floor: 1, points: [{ x: 10, y: 0, nodeId: 'b' }, { x: 20, y: 0, nodeId: 'c' }] },
    ],
  };
  const pts = routeView.polylineOfFloor(route, 1);
  assert.deepStrictEqual(pts.map((p) => p.nodeId), ['a', 'b', 'c']);
});

check('电梯段不会混进某层的折线', () => {
  const route = {
    ok: true,
    segments: [
      { type: 'walk', floor: 1, points: [{ x: 0, y: 0, nodeId: 'a' }, { x: 10, y: 0, nodeId: 'b' }] },
      { type: 'elevator', elevatorName: '北侧右电梯', fromFloor: 1, toFloor: 2 },
    ],
  };
  assert.strictEqual(routeView.polylineOfFloor(route, 1).length, 2);
  assert.strictEqual(routeView.polylineOfFloor(route, 2).length, 0);
});

check('非 ready 的路线返回空折线', () => {
  assert.deepStrictEqual(routeView.polylineOfFloor(null, 1), []);
  assert.deepStrictEqual(routeView.polylineOfFloor({ ok: false }, 1), []);
});

console.log('\n像素坐标映射');

check('1 楼按 2480x1777 等比缩放', () => {
  const box = routeView.fitBox(1, 620, 700);
  const expected = Math.min(620 / 2480, 700 / 1777);
  assert.ok(Math.abs(box.scale - expected) < 1e-9);
  assert.strictEqual(box.width, 2480);
  assert.strictEqual(box.height, 1777);
});

check('各层用各自尺寸，不共用比例', () => {
  const b1 = routeView.fitBox(1, 600, 600);
  const b3 = routeView.fitBox(3, 600, 600);
  assert.notStrictEqual(b1.scale, b3.scale);
});

check('坐标落在画布内且居中', () => {
  const box = routeView.fitBox(1, 620, 700);
  const pts = routeView.fitPoints([{ x: 0, y: 0 }, { x: 2480, y: 1777 }], 1, 620, 700);
  assert.strictEqual(pts[0].x, box.offsetX);
  assert.strictEqual(pts[0].y, box.offsetY);
  assert.ok(pts[1].x <= 620 && pts[1].y <= 700);
  // 左右留白应相等
  const rightGap = 620 - pts[1].x;
  assert.ok(Math.abs(rightGap - box.offsetX) < 1e-6);
});

console.log('\n光点定位');

check('progress=0 在起点，progress=1 在终点', () => {
  const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
  assert.deepStrictEqual(routeView.pointOnPath(pts, 0), { x: 0, y: 0 });
  assert.deepStrictEqual(routeView.pointOnPath(pts, 1), { x: 100, y: 100 });
});

check('按总长度线性推进，不是按点数', () => {
  // 两段各长 100，中点应落在拐角
  const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
  const mid = routeView.pointOnPath(pts, 0.5);
  assert.ok(Math.abs(mid.x - 100) < 1e-9);
  assert.ok(Math.abs(mid.y - 0) < 1e-9);
  const quarter = routeView.pointOnPath(pts, 0.25);
  assert.ok(Math.abs(quarter.x - 50) < 1e-9);
  assert.ok(Math.abs(quarter.y - 0) < 1e-9);
});

check('不等长线段按实际长度分配', () => {
  // 第一段 10，第二段 90，progress=0.1 应恰好到拐点
  const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 90 }];
  const p = routeView.pointOnPath(pts, 0.1);
  assert.ok(Math.abs(p.x - 10) < 1e-9);
  assert.ok(Math.abs(p.y - 0) < 1e-9);
});

check('边界：空、单点、零长度', () => {
  assert.strictEqual(routeView.pointOnPath([], 0.5), null);
  assert.deepStrictEqual(routeView.pointOnPath([{ x: 5, y: 7 }], 0.3), { x: 5, y: 7 });
  assert.deepStrictEqual(routeView.pointOnPath([{ x: 1, y: 1 }, { x: 1, y: 1 }], 0.5), { x: 1, y: 1 });
});

check('progress 超出 [0,1] 不返回 NaN', () => {
  const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  for (const p of [-1, 1.5, 10]) {
    const r = routeView.pointOnPath(pts, p);
    assert.ok(Number.isFinite(r.x) && Number.isFinite(r.y));
  }
});

check('段长累加与总长一致', () => {
  const pts = [{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 6, y: 8 }];
  const { lengths, total } = routeView.segmentLengths(pts);
  assert.deepStrictEqual(lengths, [5, 5]);
  assert.strictEqual(total, 10);
});

console.log('\n与真实路线联调');

check('真实路线的每层折线都能定位光点', () => {
  const engine = require('../../miniprogram/engine/index');
  const r = engine.computeRoute({ roomId: '515', from: 'entrance_north' });
  assert.strictEqual(r.ok, true);
  for (const floor of r.floors) {
    const layer = routeView.layerOf(r, floor, 620, 700);
    assert.ok(layer.points.length >= 2, `${floor} 楼折线不足 2 点`);
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      const pt = routeView.pointOnPath(layer.points, p);
      assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y), `${floor} 楼 p=${p} 定位失败`);
      assert.ok(pt.x >= 0 && pt.x <= 620, `${floor} 楼 x 越界`);
      assert.ok(pt.y >= 0 && pt.y <= 700, `${floor} 楼 y 越界`);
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
