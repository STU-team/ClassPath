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

console.log('\n4.3 楼层自洽');

check('教室 id 首位与所属楼层一致', () => {
  for (const node of classrooms) {
    if (!/^\d{3}$/.test(node.id)) {
      continue;
    }
    assert.strictEqual(
      Number(node.id[0]),
      node.floor,
      `${node.id} 首位是 ${node.id[0]}，却在 ${node.floor} 楼`
    );
  }
});

check('走廊 id 首位与所属楼层一致', () => {
  for (const node of corridors) {
    const m = /^(\d)N\d+$/.exec(node.id);
    if (!m) {
      continue;
    }
    assert.strictEqual(Number(m[1]), node.floor, `${node.id} 在 ${node.floor} 楼`);
  }
});

check('竖向连接两端楼层不同', () => {
  for (const v of mapJson.vertical_connections || []) {
    const f1 = floorOfNode.get(v.from);
    const f2 = floorOfNode.get(v.to);
    if (f1 === undefined || f2 === undefined) {
      continue;
    }
    assert.notStrictEqual(f1, f2, `${v.from}-${v.to} 同层却是竖向连接`);
  }
});

check('竖向连接两端都是电梯', () => {
  for (const v of mapJson.vertical_connections || []) {
    if (!typeOfNode.has(v.from) || !typeOfNode.has(v.to)) {
      continue;
    }
    assert.strictEqual(typeOfNode.get(v.from), 'elevator', `${v.from} 不是电梯`);
    assert.strictEqual(typeOfNode.get(v.to), 'elevator', `${v.to} 不是电梯`);
  }
});

check('每个电梯节点至少有一条竖向连接', () => {
  const linked = new Set();
  for (const v of mapJson.vertical_connections || []) {
    linked.add(v.from);
    linked.add(v.to);
  }
  const lonely = elevators.filter((e) => !linked.has(e.id)).map((e) => e.id);
  assert.deepStrictEqual(lonely, [], `没有竖向连接的电梯: ${lonely.join(', ')}`);
});

check('1 楼西侧 1N65–1N41 保持断开（现场核实不通）', () => {
  // 两点 (844,788) 与 (844,1083) 之间原图是空白区，现场确认走不过去。
  // 有人「顺手补上这条边」会让 120、121 一带的路线看起来变短，但那是错的。
  for (const edge of allEdges) {
    const pair = [edge.node1, edge.node2].sort().join('-');
    assert.notStrictEqual(pair, '1N41-1N65', '1N65 与 1N41 之间不应有边');
  }
});

console.log('\n4.4 连通性');

check('节点总数与类型计数符合预期', () => {
  assert.strictEqual(allNodes.length, 623);
  assert.strictEqual(classrooms.length, 226);
  assert.strictEqual(elevators.length, 26);
  assert.strictEqual(entrances.length, 6);
  assert.strictEqual(allEdges.length, 659);
});

check('每个入口都能到达全部 226 间教室', () => {
  for (const ent of entrances) {
    const unreachable = classrooms.filter((room) => !aStar(graph, ent.id, room.id));
    assert.deepStrictEqual(
      unreachable.map((r) => r.id),
      [],
      `${ent.id} 到不了: ${unreachable.slice(0, 8).map((r) => r.id).join(', ')}`
    );
  }
});

check('图书馆楼外起点只连图书馆侧三个门且能进楼', () => {
  // 起点在楼外东南侧，只能连外墙上的开口。北门和南门在楼的另一头，
  // 直连会在图上画出一条横穿楼体的斜线（108、133 等 12 间教室就是这样），
  // 所以这里只允许连图书馆侧的北门、中门、南门，其余靠走廊绕过去。
  const plaza = allNodes.filter((n) => n.id === 'entrance_library_plaza')[0];
  assert.ok(plaza, '缺少 entrance_library_plaza 节点');
  const hasEdge = (a, b) =>
    allEdges.some((e) => (e.node1 === a && e.node2 === b) || (e.node1 === b && e.node2 === a));
  const linked = allEdges
    .filter((e) => e.node1 === 'entrance_library_plaza' || e.node2 === 'entrance_library_plaza')
    .map((e) => (e.node1 === 'entrance_library_plaza' ? e.node2 : e.node1))
    .sort();
  assert.deepStrictEqual(linked, [
    'entrance_library_middle',
    'entrance_library_north',
    'entrance_library_south',
  ]);
  for (const door of linked) {
    assert.ok(hasEdge('entrance_library_plaza', door), `起点没有连到 ${door}`);
  }
  for (const room of ['205', '108', '133']) {
    assert.ok(aStar(graph, 'entrance_library_plaza', room), `从起点到不了 ${room}`);
  }
});

check('竖向边权重高于平均水平边权重', () => {
  // issue #27：竖向边曾经一律写 10，而水平边平均 51.3。
  // 「坐一趟电梯」比「走一段走廊」便宜 5 倍，A* 就会安排「上楼横穿再下来」。
  // 这条断言不检查具体数值（150 是可调的经验值），只守住方向：
  // 等电梯 + 进出轿厢的固定开销，不该比走一段平均长度的走廊还便宜。
  const horizontals = allEdges.filter((e) => e.kind === 'horizontal');
  const verticals = allEdges.filter((e) => e.kind === 'vertical');
  const avgHorizontal = horizontals.reduce((a, e) => a + e.weight, 0) / horizontals.length;
  const minVertical = Math.min(...verticals.map((e) => e.weight));
  assert.ok(
    minVertical > avgHorizontal,
    `竖向边权重 ${minVertical} 不高于平均水平边权重 ${avgHorizontal.toFixed(1)}，` +
      '会让「上楼绕一圈」比「走走廊」便宜'
  );
});

check('一楼教室不会被安排上楼再下来', () => {
  // issue #27 的可见症状：1 楼教室本来同层可达，路线却先上楼、横穿、再下来。
  // 换了竖向权重后这条必须成立，否则说明权重又退回去了。
  const firstFloor = classrooms.filter((r) => r.floor === 1);
  const offenders = [];
  for (const ent of entrances) {
    for (const room of firstFloor) {
      const path = aStar(graph, ent.id, room.id);
      if (!path) {
        continue;
      }
      const floors = [];
      for (let i = 0; i < path.length - 1; i += 1) {
        const a = path[i];
        const b = path[i + 1];
        if (typeOfNode.get(a) === 'elevator' && typeOfNode.get(b) === 'elevator' && floorOfNode.get(a) !== floorOfNode.get(b)) {
          floors.push(floorOfNode.get(b));
        }
      }
      // 上了楼就再没下来 = 终点确实在上面；上去了又回到 1 楼 = 绕路
      if (floors.length > 0 && floors[floors.length - 1] === 1) {
        offenders.push(`${ent.id} → ${room.id}`);
      }
    }
  }
  assert.deepStrictEqual(
    offenders,
    [],
    `一楼教室被安排上楼再下来: ${offenders.slice(0, 5).join('；')}`
  );
});

check('全图无孤立节点（度数 > 0）', () => {
  const isolated = [];
  for (const [id, neighbors] of adj) {
    if (neighbors.length === 0) {
      isolated.push(id);
    }
  }
  assert.deepStrictEqual(isolated, [], `孤立节点: ${isolated.slice(0, 10).join(', ')}`);
});

check('全图是一个连通分量', () => {
  const start = allNodes[0].id;
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    for (const [next] of adj.get(cur)) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  assert.strictEqual(seen.size, pos.size, `连通 ${seen.size}/${pos.size} 个节点，存在断裂`);
});

console.log('\n4.5 路径合理性');

// 从每条边建索引，用于验证 A* 输出的相邻节点确实相连
const edgeSet = new Set();
for (const edge of allEdges) {
  edgeSet.add(edge.node1 + '>' + edge.node2);
  edgeSet.add(edge.node2 + '>' + edge.node1);
}

check('路径每一步都是图中的边', () => {
  const samples = [
    ['entrance_north', '515'],
    ['entrance_south', '801'],
    ['entrance_library_north', '229'],
    ['entrance_library_middle', '406'],
    ['entrance_library_south', '806'],
    ['101', '806'],
    ['229', '309'],
  ];
  for (const [s, e] of samples) {
    const path = aStar(graph, s, e);
    assert.ok(path, `${s} → ${e} 无解`);
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i] + '>' + path[i + 1];
      assert.ok(edgeSet.has(key), `${s} → ${e} 的第 ${i} 步 ${path[i]} → ${path[i + 1]} 不是图中的边`);
    }
  }
});

check('路径不重复经过同一节点', () => {
  for (const room of classrooms.slice(0, 30)) {
    const path = aStar(graph, 'entrance_north', room.id);
    assert.ok(path, `${room.id} 无解`);
    assert.strictEqual(new Set(path).size, path.length, `${room.id} 的路径有重复节点`);
  }
});

check('路径首尾与请求一致', () => {
  for (const room of classrooms.slice(0, 20)) {
    const path = aStar(graph, 'entrance_south', room.id);
    assert.ok(path);
    assert.strictEqual(path[0], 'entrance_south');
    assert.strictEqual(path[path.length - 1], room.id);
  }
});

check('起点=终点时返回单点路径', () => {
  for (const room of classrooms.slice(0, 5)) {
    const path = aStar(graph, room.id, room.id);
    assert.deepStrictEqual(path, [room.id]);
  }
});

/**
 * 上面那条只检查了「路径合法」，不检查「路径最短」。
 * 启发函数一旦高估（issue #26：曾经用曼哈顿距离配欧氏边权），
 * A* 会返回一条合法但更长的路径，上面所有断言都仍然通过。
 * 这里用 Dijkstra 求真值逐条对照，把「最短」也钉住。
 */
check('A* 返回的路径确实是最短的（对照 Dijkstra）', () => {
  const shortest = (start, end) => {
    const dist = new Map();
    for (const id of graph.adj.keys()) {
      dist.set(id, Infinity);
    }
    dist.set(start, 0);
    const queue = [[0, start]];
    const settled = new Set();
    while (queue.length > 0) {
      queue.sort((x, y) => x[0] - y[0] || (x[1] < y[1] ? -1 : 1));
      const [d, u] = queue.shift();
      if (settled.has(u)) {
        continue;
      }
      settled.add(u);
      if (u === end) {
        return d;
      }
      for (const [v, w] of graph.adj.get(u)) {
        const nd = d + w;
        if (nd < dist.get(v)) {
          dist.set(v, nd);
          queue.push([nd, v]);
        }
      }
    }
    return Infinity;
  };

  const costOf = (path) => {
    let total = 0;
    for (let i = 0; i < path.length - 1; i += 1) {
      const edge = graph.adj.get(path[i]).find(([id]) => id === path[i + 1]);
      total += edge[1];
    }
    return total;
  };

  const worse = [];
  for (const entrance of entrances) {
    for (const room of classrooms) {
      const path = aStar(graph, entrance.id, room.id);
      assert.ok(path, `${entrance.id} → ${room.id} 无解`);
      const gap = costOf(path) - shortest(entrance.id, room.id);
      if (gap > 1e-6) {
        worse.push(`${entrance.id} → ${room.id} 多走 ${gap.toFixed(1)}`);
      }
    }
  }
  assert.deepStrictEqual(worse, [], `A* 不是最短: ${worse.slice(0, 5).join('；')}`);
});

console.log('\n4.6 报告');

check('输出规模统计', () => {
  // 统计最远教室（按从北门出发的路径节点数），便于人工抽查
  let farthest = null;
  let maxSteps = -1;
  for (const room of classrooms) {
    const path = aStar(graph, 'entrance_north', room.id);
    if (path && path.length > maxSteps) {
      maxSteps = path.length;
      farthest = room.id;
    }
  }
  const horizontal = allEdges.filter((e) => e.kind === 'horizontal').length;
  const vertical = allEdges.filter((e) => e.kind === 'vertical').length;
  console.log(`      节点 ${pos.size}（教室 ${classrooms.length} / 走廊 ${corridors.length} / 电梯 ${elevators.length} / 入口 ${entrances.length}）`);
  console.log(`      边 ${allEdges.length}（水平 ${horizontal} / 竖向 ${vertical}）`);
  console.log(`      从北门出发节点数最多的教室：${farthest}（${maxSteps} 个节点）`);
  assert.ok(farthest, '应能统计出最远教室');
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
