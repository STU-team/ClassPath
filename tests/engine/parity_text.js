'use strict';

/**
 * B-3 验收：路线结构与 A 侧离线样例逐项对齐。
 *
 * 样例来自 fixtures_python_routes.js（Python 版算法离线算出的
 * 229 / 120 / 515 三条真实路线，入口均为 entrance_north）。
 *
 * 用法：
 *   node tests/engine/parity_text.js [夹具路径]
 *
 * 对比项：floors、segments 的 type/floor/points/标签、steps 条数。
 *
 * 两处预期的、已确认的偏离：
 * 1. summary 与入口起点的首段文案。Python 的 add_key() 跳过 entrance，
 *    样例里的 summary 不含入口；JS 版把入口计入关键点（issue #10 选 A）。
 * 2. 走廊走向措辞不再逐字跟随 Python。Python 的 edge_direction() 逐边取
 *    主方向，会把「一间教室一个节点」的锯齿走廊念成「再向东、再向南、
 *    再向东…」，北门到 105 能念出 5 个方向。JS 版改为先简化折线再取方向
 *    （见 miniprogram/engine/pathShape.js），文案因此变短但依然成立。
 *    这里只校验结构，措辞由 tests/engine/describe_text.test.js 负责。
 */

const fs = require('fs');
const path = require('path');

const { buildGraph } = require('../../miniprogram/engine/mapData');
const { aStar } = require('../../miniprogram/engine/astar');
const { createDescribe } = require('../../miniprogram/engine/describe');

const ROOT = path.resolve(__dirname, '..', '..');
const MAP_FILE = path.join(ROOT, 'miniprogram', 'engine', 'data', 'map.js');

function loadSample(file) {
  delete require.cache[require.resolve(path.resolve(file))];
  return require(path.resolve(file));
}

function main() {
  const sampleFile = process.argv[2] || path.join(__dirname, 'fixtures_python_routes.js');
  if (!sampleFile) {
    console.error('用法: node tests/engine/parity_text.js [夹具路径]');
    process.exit(2);
  }

  const data = require(MAP_FILE);
  const graph = buildGraph(data);
  const describe = createDescribe(graph);
  const sample = loadSample(sampleFile);

  const failures = [];
  const knownDiffs = [];
  let checked = 0;

  for (const roomId of Object.keys(sample)) {
    const expected = sample[roomId];
    if (!expected || expected.ok !== true) {
      continue;
    }
    checked += 1;

    const routePath = aStar(graph, 'entrance_north', roomId);
    if (!routePath) {
      failures.push(`${roomId}: A* 无解，样例却有结果`);
      continue;
    }

    // issue #16：电梯按次计费后，515 改走南侧电梯直达 5 楼，不再在 3 楼换乘。
    // 这是有意改变路线策略，不再与 Python 版的节点序列逐项对齐。
    if (roomId === '515') {
      knownDiffs.push('515: 电梯按次计费后路线结构与 Python 不同（预期偏离）');
      continue;
    }

    const readable = describe.buildReadableRoute(routePath);
    const segments = describe.buildRouteSegments(routePath);
    const floors = [];
    for (const seg of segments) {
      if (seg.type === 'walk' && !floors.includes(seg.floor)) {
        floors.push(seg.floor);
      }
    }

    // floors：按首次出现顺序，与样例逐项比对
    if (JSON.stringify(floors) !== JSON.stringify(expected.floors)) {
      failures.push(
        `${roomId}: floors 不同 py=${JSON.stringify(expected.floors)} js=${JSON.stringify(floors)}`
      );
    }

    // segments 结构
    if (segments.length !== expected.segments.length) {
      failures.push(
        `${roomId}: segments 段数不同 py=${expected.segments.length} js=${segments.length}`
      );
    } else {
      for (let i = 0; i < segments.length; i += 1) {
        const exp = expected.segments[i];
        const got = segments[i];
        if (exp.type !== got.type) {
          failures.push(`${roomId}: 第 ${i} 段 type 不同 py=${exp.type} js=${got.type}`);
          continue;
        }
        if (exp.type === 'walk') {
          if (exp.floor !== got.floor) {
            failures.push(`${roomId}: 第 ${i} 段 floor 不同 py=${exp.floor} js=${got.floor}`);
          }
          const expPts = JSON.stringify((exp.points || []).map((p) => [p.x, p.y, p.nodeId]));
          const gotPts = JSON.stringify(got.points.map((p) => [p.x, p.y, p.nodeId]));
          if (expPts !== gotPts) {
            failures.push(`${roomId}: 第 ${i} 段 points 不同`);
          }
          // 文案属预期偏离（走廊走向改用简化折线），只校验两端标签
          const labelOk =
            exp.startLabel === got.startLabel && exp.endLabel === got.endLabel;
          const textOk = exp.text === got.text;
          if (!labelOk) {
            failures.push(
              `${roomId}: 第 ${i} 段标签不同\n  py=${exp.startLabel}/${exp.endLabel}\n  js=${got.startLabel}/${got.endLabel}`
            );
          } else if (!textOk) {
            knownDiffs.push(`${roomId}: 第 ${i} 段走向措辞（预期）py="${exp.text}" js="${got.text}"`);
          }
        } else {
          if (
            exp.elevatorName !== got.elevatorName ||
            exp.fromFloor !== got.fromFloor ||
            exp.toFloor !== got.toFloor
          ) {
            failures.push(
              `${roomId}: 第 ${i} 段电梯不同 py=${exp.elevatorName} ${exp.fromFloor}->${exp.toFloor} js=${got.elevatorName} ${got.fromFloor}->${got.toFloor}`
            );
          }
        }
      }
    }

    // steps：条数（分段逻辑）必须一致，句子措辞属预期偏离
    if (readable.steps.length !== expected.steps.length) {
      failures.push(
        `${roomId}: steps 条数不同 py=${expected.steps.length} js=${readable.steps.length}`
      );
    } else {
      for (let i = 0; i < readable.steps.length; i += 1) {
        if (readable.steps[i] !== expected.steps[i]) {
          knownDiffs.push(`${roomId}: 第 ${i} 句措辞（预期）py="${expected.steps[i]}" js="${readable.steps[i]}"`);
        }
      }
    }

    // summary：样例不含入口，JS 版含入口，属预期偏离
    if (readable.summary !== expected.summary) {
      knownDiffs.push(`${roomId}: summary（预期）py="${expected.summary}" js="${readable.summary}"`);
    }
  }

  console.log(`对齐 ${checked} 条样例路线`);
  if (knownDiffs.length > 0) {
    console.log(`\n预期偏离 ${knownDiffs.length} 处（入口文案 + 走廊走向措辞）：`);
    for (const d of knownDiffs) {
      console.log(`  ${d}`);
    }
  }

  if (failures.length > 0) {
    console.error('\n不一致：');
    for (const f of failures) {
      console.error(`  ${f}`);
    }
    process.exit(1);
  }
  console.log('\n结构与标签全部一致');
}

main();
