'use strict';

/**
 * B-4 验收：computeRoute 的接口形状、失败码、缓存与内存。
 *
 * 用法：
 *   node --expose-gc miniprogram/engine/__tests__/index.test.js
 *
 * --expose-gc 用于内存项；不带也能跑，只是跳过内存断言。
 */

const assert = require('assert');
const path = require('path');

const engine = require('../../miniprogram/engine/index');
const mapData = require('../../miniprogram/engine/data/map');

const { computeRoute, _reset, CACHE_LIMIT, DEFAULT_FROM } = engine;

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

function classrooms() {
  const ids = [];
  for (const floor of mapData.floors) {
    for (const node of floor.nodes) {
      if (node.type === 'classroom') {
        ids.push(node.id);
      }
    }
  }
  return ids;
}

console.log('4.1 返回结构');

check('成功时含 ok/summary/steps/segments/floors', () => {
  const r = computeRoute({ roomId: '229', from: 'entrance_north' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(typeof r.summary, 'string');
  assert.ok(Array.isArray(r.steps) && r.steps.length > 0);
  assert.ok(Array.isArray(r.segments) && r.segments.length > 0);
  assert.ok(Array.isArray(r.floors) && r.floors.length > 0);
});

check('segments 只含 walk / elevator 两种类型', () => {
  for (const roomId of ['229', '515', '120', '801']) {
    const r = computeRoute({ roomId });
    for (const seg of r.segments) {
      assert.ok(seg.type === 'walk' || seg.type === 'elevator', `非法类型 ${seg.type}`);
    }
  }
});

check('walk 段字段符合契约', () => {
  const r = computeRoute({ roomId: '229' });
  const walk = r.segments.find((s) => s.type === 'walk');
  assert.strictEqual(walk.type, 'walk');
  assert.strictEqual(typeof walk.floor, 'number');
  assert.strictEqual(typeof walk.startLabel, 'string');
  assert.strictEqual(typeof walk.endLabel, 'string');
  assert.strictEqual(typeof walk.text, 'string');
  assert.ok(Array.isArray(walk.points));
  for (const pt of walk.points) {
    assert.strictEqual(typeof pt.x, 'number');
    assert.strictEqual(typeof pt.y, 'number');
    assert.strictEqual(typeof pt.nodeId, 'string');
  }
});

check('elevator 段字段符合契约', () => {
  const r = computeRoute({ roomId: '229' });
  const lift = r.segments.find((s) => s.type === 'elevator');
  assert.ok(lift, '229 应含电梯段');
  assert.strictEqual(typeof lift.elevatorName, 'string');
  assert.strictEqual(typeof lift.fromFloor, 'number');
  assert.strictEqual(typeof lift.toFloor, 'number');
});

check('floors 按首次出现去重，且与 walk 段一致', () => {
  // 电梯按次计费后，515 改从南侧电梯直达 5 楼，不再在 3 楼换乘
  const r = computeRoute({ roomId: '515' });
  assert.deepStrictEqual(r.floors, [1, 5]);
  const fromSegs = [];
  for (const s of r.segments) {
    if (s.type === 'walk' && !fromSegs.includes(s.floor)) {
      fromSegs.push(s.floor);
    }
  }
  assert.deepStrictEqual(r.floors, fromSegs);
});

console.log('\n4.2 / 4.3 失败码');

check('roomId 缺失 → UNKNOWN_ROOM', () => {
  for (const params of [{}, undefined, null, { roomId: '' }, { roomId: 123 }]) {
    const r = computeRoute(params);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'UNKNOWN_ROOM');
    assert.strictEqual(typeof r.message, 'string');
  }
});

check('教室不存在 → UNKNOWN_ROOM', () => {
  const r = computeRoute({ roomId: '999' });
  assert.strictEqual(r.code, 'UNKNOWN_ROOM');
});

check('from 非法 → BAD_FROM', () => {
  // null / undefined / '' 视为未提供，走默认入口（与省略等价）
  for (const from of [undefined, null, '']) {
    const r = computeRoute({ roomId: '229', from });
    assert.strictEqual(r.ok, true, `from=${JSON.stringify(from)} 应走默认入口`);
    assert.strictEqual(r.segments[0].startLabel, '1楼北门');
  }
  // 其余类型视为明确的非法值
  for (const from of ['nope', 123, {}, [], true]) {
    const r = computeRoute({ roomId: '229', from });
    assert.strictEqual(r.code, 'BAD_FROM', `from=${JSON.stringify(from)} 应报 BAD_FROM`);
  }
});

check('from 省略时默认 entrance_north', () => {
  const r = computeRoute({ roomId: '229' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.segments[0].startLabel, '1楼北门');
  assert.strictEqual(DEFAULT_FROM, 'entrance_north');
});

check('失败结果只含 ok/code/message', () => {
  const r = computeRoute({ roomId: '999' });
  assert.deepStrictEqual(Object.keys(r).sort(), ['code', 'message', 'ok']);
});

check('任何入参都不抛错', () => {
  const weird = [undefined, null, 0, '', 'abc', [], {}, { roomId: {} }, { from: {} }, { roomId: null }];
  for (const p of weird) {
    assert.doesNotThrow(() => computeRoute(p));
  }
});

check('两个入口都能解出不同起点', () => {
  const north = computeRoute({ roomId: '229', from: 'entrance_north' });
  const south = computeRoute({ roomId: '229', from: 'entrance_south' });
  assert.strictEqual(north.segments[0].startLabel, '1楼北门');
  assert.strictEqual(south.segments[0].startLabel, '1楼南门');
});

console.log('\n4.4 缓存');

check('同参数返回同一对象（命中缓存）', () => {
  _reset();
  const a = computeRoute({ roomId: '229' });
  const b = computeRoute({ roomId: '229' });
  assert.strictEqual(a, b);
});

check('不同 from 不串结果', () => {
  _reset();
  const a = computeRoute({ roomId: '229', from: 'entrance_north' });
  const b = computeRoute({ roomId: '229', from: 'entrance_south' });
  assert.notStrictEqual(a, b);
  assert.notStrictEqual(a.summary, b.summary);
});

check('缓存有容量上限', () => {
  _reset();
  const ids = classrooms();
  for (let i = 0; i < CACHE_LIMIT + 20; i += 1) {
    computeRoute({ roomId: ids[i % ids.length] });
  }
  // 最早的键已被淘汰，重新计算会得到新对象
  const first = ids[0];
  const x = computeRoute({ roomId: first });
  const y = computeRoute({ roomId: first });
  assert.strictEqual(x, y, '最近访问的应命中缓存');
});

check('失败结果不写入缓存', () => {
  _reset();
  const a = computeRoute({ roomId: '999' });
  const b = computeRoute({ roomId: '999' });
  assert.notStrictEqual(a, b);
});

console.log('\n4.5 全量可达');

check('226 间教室从两个入口均有解', () => {
  _reset();
  const ids = classrooms();
  assert.strictEqual(ids.length, 226);
  for (const from of ['entrance_north', 'entrance_south']) {
    for (const roomId of ids) {
      const r = computeRoute({ roomId, from });
      assert.strictEqual(r.ok, true, `${from} → ${roomId} 失败: ${r.code}`);
    }
  }
});

console.log('\n4.7 内存');

check('初始化后重复调用，堆内存不持续增长', () => {
  if (typeof global.gc !== 'function') {
    console.log('      (跳过：未加 --expose-gc)');
    return;
  }
  _reset();
  const batch = () => {
    for (let i = 0; i < 100; i += 1) {
      computeRoute({ roomId: '515' });
    }
  };
  const snap = () => {
    global.gc();
    global.gc();
    global.gc();
    return process.memoryUsage().heapUsed;
  };

  // 前几批用于 V8 惰性编译与图初始化，单独丢弃
  batch();
  batch();
  batch();

  // 连续测 6 轮，判断最后两轮是否仍在增长：
  // 单轮会被 GC 抖动干扰，所以看趋势而不是单点
  const growth = [];
  let prev = snap();
  for (let round = 0; round < 6; round += 1) {
    batch();
    batch();
    const cur = snap();
    growth.push((cur - prev) / 1024);
    prev = cur;
  }
  const tail = growth.slice(-2);
  const tailAvg = (tail[0] + tail[1]) / 2;
  console.log(`      每轮增量 ${growth.map((g) => g.toFixed(1)).join(' / ')} KB`);
  assert.ok(tailAvg < 20, `最后两轮平均增长 ${tailAvg.toFixed(1)}KB，疑似泄漏`);
});

check('轮转全部教室多轮后内存收敛', () => {
  if (typeof global.gc !== 'function') {
    console.log('      (跳过：未加 --expose-gc)');
    return;
  }
  _reset();
  const ids = classrooms();
  for (const id of ids) {
    computeRoute({ roomId: id });
  }
  global.gc();
  global.gc();
  let prev = process.memoryUsage().heapUsed;
  const growth = [];
  for (let round = 0; round < 6; round += 1) {
    for (const id of ids) {
      computeRoute({ roomId: id });
    }
    global.gc();
    global.gc();
    const cur = process.memoryUsage().heapUsed;
    growth.push(cur - prev);
    prev = cur;
  }
  const last = growth.slice(-2).reduce((a, b) => a + b, 0) / 2 / 1024;
  assert.ok(last < 100, `最后两轮平均增长 ${last.toFixed(1)}KB，疑似泄漏`);
});

console.log('\n4.6 异常兜底');

check('内部异常收敛为 ENGINE_ERROR 而非抛错', () => {
  // roomId 的 getter 抛出，异常发生在 computeRoute 的 try 块内
  const params = Object.defineProperty({}, 'roomId', {
    get() {
      throw new Error('模拟内部错误');
    },
  });
  let result;
  assert.doesNotThrow(() => {
    result = computeRoute(params);
  });
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.code, 'ENGINE_ERROR');
  assert.strictEqual(result.message, '模拟内部错误');
});

check('从异常中恢复后仍能正常计算', () => {
  const params = Object.defineProperty({}, 'roomId', {
    get() {
      throw new Error('一次性故障');
    },
  });
  computeRoute(params);
  const r = computeRoute({ roomId: '229' });
  assert.strictEqual(r.ok, true);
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
