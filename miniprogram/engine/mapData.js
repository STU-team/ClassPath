'use strict';

/**
 * 把地图 JSON 展平成 A* 需要的四张表。
 * 逐行对应 backend/app.py 的 load_map()，连插入顺序都要一致：
 * A* 在等价路径里选哪一条，取决于邻接表的遍历顺序，
 * 顺序变了，节点序列就会和 Python 版对不上。
 */

const ALLOW_FLOORS = new Set([1, 2, 3, 4, 5, 6, 7, 8]);

/**
 * 等电梯的固定开销，加在「走廊 ↔ 电梯」这一类边上（issue #16）。
 *
 * 竖向边只按层计权（150/层），走廊边按像素距离计权，于是「上楼横穿再下楼」
 * 常比「走完一整层走廊」便宜，226 间教室里有 85 间从北门出发被安排换乘。
 * 一次乘梯要等、要进出轿厢，这个开销和走多远无关，所以按次计：
 * 换乘一次就多进出一次，自然被劝退；而从 1 楼直接选对那部电梯只付一次。
 */
const ELEVATOR_BOARD_FEE = 400;

/**
 * @param {object} data building_E_simplified_map.json 的内容
 * @returns {{pos: Map<string,[number,number]>, adj: Map<string,Array<[string,number]>>,
 *            allIds: string[], floorOfNode: Map<string,number>, typeOfNode: Map<string,string>}}
 */
function buildGraph(data) {
  const pos = new Map();
  const floorOfNode = new Map();
  const typeOfNode = new Map();
  const rawEdges = [];
  const nodeIds = new Set();

  for (const floor of data.floors || []) {
    const fnum = floor.floor;
    if (!ALLOW_FLOORS.has(fnum)) {
      continue;
    }
    for (const node of floor.nodes || []) {
      nodeIds.add(node.id);
      pos.set(node.id, [node.x, node.y]);
      floorOfNode.set(node.id, fnum);
      typeOfNode.set(node.id, node.type || 'unknown');
    }
    // 注意：Python 版把各层的边按楼层顺序依次 extend，这里保持一致
    for (const edge of floor.edges || []) {
      rawEdges.push(edge);
    }
  }

  for (const ve of data.vertical_connections || []) {
    rawEdges.push({ node1: ve.from, node2: ve.to, weight: ve.weight });
  }

  // 端点不存在的边直接丢弃，与 Python 的 valid_edges 过滤一致
  const validEdges = rawEdges.filter(
    (e) => nodeIds.has(e.node1) && nodeIds.has(e.node2)
  );

  // 走廊与电梯之间的边补上等电梯的固定开销，见文件上方 ELEVATOR_BOARD_FEE。
  // 注意不能改原数据里的边权，map 数据会被多处读取，只在新对象上加。
  const weightedEdges = validEdges.map((e) => {
    const a = typeOfNode.get(e.node1) === 'elevator';
    const b = typeOfNode.get(e.node2) === 'elevator';
    return a !== b ? { node1: e.node1, node2: e.node2, weight: e.weight + ELEVATOR_BOARD_FEE } : e;
  });

  const adj = new Map();
  for (const id of nodeIds) {
    adj.set(id, []);
  }
  for (const e of weightedEdges) {
    adj.get(e.node1).push([e.node2, e.weight]);
    adj.get(e.node2).push([e.node1, e.weight]);
  }

  // Python: sorted(node_ids)，纯 ASCII 下与 JS 默认排序一致
  const allIds = Array.from(nodeIds).sort();

  return { pos, adj, allIds, floorOfNode, typeOfNode };
}

module.exports = { buildGraph, ALLOW_FLOORS, ELEVATOR_BOARD_FEE };
