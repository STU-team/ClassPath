'use strict';

/**
 * 把地图 JSON 展平成 A* 需要的四张表。
 * 逐行对应 backend/app.py 的 load_map()，连插入顺序都要一致：
 * A* 在等价路径里选哪一条，取决于邻接表的遍历顺序，
 * 顺序变了，节点序列就会和 Python 版对不上。
 */

const ALLOW_FLOORS = new Set([1, 2, 3, 4, 5, 6, 7, 8]);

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

  const adj = new Map();
  for (const id of nodeIds) {
    adj.set(id, []);
  }
  for (const e of validEdges) {
    adj.get(e.node1).push([e.node2, e.weight]);
    adj.get(e.node2).push([e.node1, e.weight]);
  }

  // Python: sorted(node_ids)，纯 ASCII 下与 JS 默认排序一致
  const allIds = Array.from(nodeIds).sort();

  return { pos, adj, allIds, floorOfNode, typeOfNode };
}

module.exports = { buildGraph, ALLOW_FLOORS };
