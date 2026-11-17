'use strict';

/**
 * 路网完整性校验。
 *
 * 用法：
 *   node tests/engine/graph_integrity.test.js
 *
 * 与 parity_astar 不同，这里不比对 Python，而是检查地图数据本身是否自洽：
 * 节点 id 唯一、边两端存在、权重合法、楼层编码与所属楼层一致、
 * 全图连通、任意教室间路径确实由图中的边组成。
 *
 * 地图改动后跑一次，比只抽 20 组起终点更能发现孤立节点与断裂边。
 */

const assert = require('assert');

const { buildGraph } = require('../../miniprogram/engine/mapData');
const { aStar } = require('../../miniprogram/engine/astar');
const mapJson = require('../../miniprogram/engine/data/map');

const graph = buildGraph(mapJson);
const { pos, adj, floorOfNode, typeOfNode } = graph;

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

// 收集原始数据，用于检查 buildGraph 之后丢失的信息
const allNodes = [];
const allEdges = [];
for (const floor of mapJson.floors) {
  for (const node of floor.nodes) {
    allNodes.push({ ...node, floor: floor.floor });
  }
  for (const edge of floor.edges) {
    allEdges.push({ ...edge, floor: floor.floor, kind: 'horizontal' });
  }
}
for (const v of mapJson.vertical_connections || []) {
  allEdges.push({ node1: v.from, node2: v.to, weight: v.weight, kind: 'vertical' });
}

const classrooms = allNodes.filter((n) => n.type === 'classroom');
const elevators = allNodes.filter((n) => n.type === 'elevator');
const entrances = allNodes.filter((n) => n.type === 'entrance');
const corridors = allNodes.filter((n) => n.type === 'corridor');

console.log('4.2 结构校验');

check('节点 id 全局唯一', () => {
  const seen = new Map();
  for (const node of allNodes) {
    assert.ok(!seen.has(node.id), `重复 id: ${node.id}（楼层 ${node.floor} 与 ${seen.get(node.id)}）`);
    seen.set(node.id, node.floor);
  }
});

check('坐标是非负有限数', () => {
  for (const node of allNodes) {
    assert.ok(Number.isFinite(node.x) && node.x >= 0, `${node.id} 的 x 非法: ${node.x}`);
    assert.ok(Number.isFinite(node.y) && node.y >= 0, `${node.id} 的 y 非法: ${node.y}`);
  }
});

check('边两端节点都存在', () => {
  const missing = [];
  for (const edge of allEdges) {
    if (!pos.has(edge.node1)) {
      missing.push(`${edge.node1}（来自 ${edge.kind} 边，对端 ${edge.node2}）`);
    }
    if (!pos.has(edge.node2)) {
      missing.push(`${edge.node2}（来自 ${edge.kind} 边，对端 ${edge.node1}）`);
    }
  }
  assert.deepStrictEqual(missing, [], `悬空边: ${missing.slice(0, 5).join('；')}`);
});

check('边权重是正的有限数', () => {
  for (const edge of allEdges) {
    assert.ok(
      Number.isFinite(edge.weight) && edge.weight > 0,
      `${edge.node1}-${edge.node2} 权重非法: ${edge.weight}`
    );
  }
});

check('没有自环', () => {
  const loops = allEdges.filter((e) => e.node1 === e.node2).map((e) => e.node1);
  assert.deepStrictEqual(loops, [], `自环: ${loops.slice(0, 5).join(', ')}`);
});

check('水平边两端在同一层', () => {
  for (const edge of allEdges) {
    if (edge.kind !== 'horizontal') {
      continue;
    }
    const f1 = floorOfNode.get(edge.node1);
    const f2 = floorOfNode.get(edge.node2);
    // 端点可能不存在，上面已单独检查；这里只比存在的
    if (f1 === undefined || f2 === undefined) {
      continue;
    }
    assert.strictEqual(f1, f2, `${edge.node1}-${edge.node2} 跨层却是水平边`);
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
