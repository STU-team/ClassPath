'use strict';

const { MinHeap, compareEntry } = require('./heap');

/**
 * A* 寻路，逐行移植自 backend/app.py 的 a_star()。
 *
 * 移植时刻意保留的细节：
 * - 起点的堆条目是 (0, start)，而不是 (heuristic(start, end), start)，
 *   Python 版就是这样写的，虽然看起来别扭，但会改变同代价路径的选择。
 * - 出堆后先判 cur === end 再判 current_f > f[cur]，顺序不能换。
 * - 邻接表按 mapData 的插入顺序遍历。
 * 这三条任何一条改了，同权重的等价路径就会选出不同的节点序列。
 */

function heuristic(pos, a, b) {
  const [x1, y1] = pos.get(a);
  const [x2, y2] = pos.get(b);
  return Math.abs(x1 - x2) + Math.abs(y1 - y2);
}

/**
 * @param {{pos: Map, adj: Map}} graph buildGraph() 的返回值
 * @param {string} start 起点节点 id
 * @param {string} end 终点节点 id
 * @returns {string[]|null} 节点 id 序列；无路径或端点不存在时返回 null
 */
function aStar(graph, start, end) {
  const { pos, adj } = graph;

  if (!pos.has(start) || !pos.has(end)) {
    return null;
  }

  const heap = new MinHeap(compareEntry);
  heap.push([0, start]);

  const cameFrom = new Map();
  const g = new Map();
  const f = new Map();
  for (const id of adj.keys()) {
    g.set(id, Infinity);
    f.set(id, Infinity);
  }
  g.set(start, 0);
  f.set(start, heuristic(pos, start, end));

  while (heap.size > 0) {
    const [currentF, cur] = heap.pop();

    if (cur === end) {
      const path = [];
      let node = cur;
      while (cameFrom.has(node)) {
        path.push(node);
        node = cameFrom.get(node);
      }
      path.push(start);
      path.reverse();
      return path;
    }

    if (currentF > f.get(cur)) {
      continue;
    }

    for (const [neighbor, weight] of adj.get(cur)) {
      const newG = g.get(cur) + weight;
      if (newG < g.get(neighbor)) {
        cameFrom.set(neighbor, cur);
        g.set(neighbor, newG);
        const newF = newG + heuristic(pos, neighbor, end);
        f.set(neighbor, newF);
        heap.push([newF, neighbor]);
      }
    }
  }

  return null;
}

module.exports = { aStar, heuristic };
