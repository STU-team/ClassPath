// issue #16：电梯按次计费后，路线不应为了抄近路反复换乘
// 一次乘梯要等、要进出轿厢，这个开销与走多远无关；跨楼层的换乘要尽量避免。
'use strict';

const assert = require('assert');
const { buildGraph } = require('../../miniprogram/engine/mapData');
const { aStar } = require('../../miniprogram/engine/astar');
const map = require('../../miniprogram/engine/data/map.js');
const { ROOM_IDS } = require('../../miniprogram/data/rooms');
const { ENTRANCE_LIST } = require('../../miniprogram/data/floors');

const graph = buildGraph(map);

// 电梯节点形如 North_elevator_1F_right，井道 + 左右侧组成一条乘梯线路
function shaftOf(id) {
  const m = /^(North|South)_elevator_[^_]*_(left|right)$/.exec(id);
  return m ? m[1] + m[2] : '';
}

// 连续坐同一部电梯算一次；换到另一条线路就多一次换乘
function rideCount(path) {
  let rides = 0;
  let last = '';
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1];
    const b = path[i];
    if (!/_elevator_/.test(a) || !/_elevator_/.test(b)) {
      continue;
    }
    const s = shaftOf(a);
    if (s && s !== last) {
      rides += 1;
    }
    last = s;
  }
  return rides;
}

console.log('\n1. 所有教室最多换乘一次');

const entrances = ENTRANCE_LIST.map((e) => e.id);
const worst = [];
for (const from of entrances) {
  for (const room of ROOM_IDS) {
    const path = aStar(graph, from, room);
    assert.ok(path, `${from} 到不了 ${room}`);
    const rides = rideCount(path);
    if (rides > 1) {
      worst.push(`${from}→${room}: ${rides} 次乘梯`);
    }
  }
}
assert.deepStrictEqual(
  worst.slice(0, 5),
  [],
  `${worst.length} 条路线需要两次电梯: ${worst.slice(0, 5).join('，')}`
);
console.log(`  ok  ${entrances.length} 个起点 × ${ROOM_IDS.length} 间教室，最多一次乘梯`);

console.log('\n2. 515 不再在 3 楼横穿换乘');

const p515 = aStar(graph, 'entrance_north', '515');
assert.ok(p515);
const elevators515 = p515.filter((id) => /_elevator_/.test(id));
assert.strictEqual(
  elevators515.map(shaftOf).filter((s, i, arr) => i === 0 || s !== arr[i - 1]).length,
  1,
  `515 仍有换乘: ${elevators515.join('>')}`
);
console.log('  ok  ' + elevators515.join(' > '));

console.log('\n3. 等电梯开销只加在走廊与电梯之间');

const { ELEVATOR_BOARD_FEE } = require('../../miniprogram/engine/mapData');
// 拿一条原始的走廊-电梯边核对：图里的边权应正好多出这笔开销
let rawEdge = null;
for (const floor of map.floors || []) {
  for (const edge of floor.edges || []) {
    const a = /_elevator_/.test(edge.node1);
    const b = /_elevator_/.test(edge.node2);
    if (a !== b) {
      rawEdge = { node1: edge.node1, node2: edge.node2, weight: edge.weight };
      break;
    }
  }
  if (rawEdge) break;
}
assert.ok(rawEdge, '地图里没有走廊与电梯相连的边');
const got = graph.adj.get(rawEdge.node1).filter(([nb]) => nb === rawEdge.node2)[0];
assert.ok(got, `${rawEdge.node1} 与 ${rawEdge.node2} 在图中不相连`);
assert.strictEqual(got[1], rawEdge.weight + ELEVATOR_BOARD_FEE, '边权没有加上等电梯开销');
console.log(`  ok  ${rawEdge.node1} > ${rawEdge.node2}：${rawEdge.weight} + ${ELEVATOR_BOARD_FEE}`);
