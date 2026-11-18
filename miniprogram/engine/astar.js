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
 *
 * 与 Python 版的一处**有意不同**（issue #26）：
 * Python 用曼哈顿距离做启发函数，但边权是欧氏距离，曼哈顿 ≥ 欧氏 →
 * 启发函数系统性高估，A* 会提前收工、漏掉更短的路径。实测 226 间教室
 * 有 29 条不是最短，最多多走 464 像素。
 *
 * 这里改成**跨层时返回 0、同层时用欧氏距离**：
 * - 同层：欧氏距离是边权的下界（水平边权就是欧氏距离），可采纳
 * - 跨层：两层图片尺寸不同（1 楼 2480×1777、3 楼 1397×1071），
 *   拿两层的像素坐标直接算距离没有几何意义，所以不估
 * 两个分支都不会超过真实代价，A* 因此保证返回最短路径。
 */

function heuristic(pos, a, b, floorOfNode) {
  // 跨层不估：坐标系不同层之间不可比
  if (floorOfNode && floorOfNode.get(a) !== floorOfNode.get(b)) {
    return 0;
  }
  const [x1, y1] = pos.get(a);
  const [x2, y2] = pos.get(b);
  const dx = x1 - x2;
  const dy = y1 - y2;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * @param {{pos: Map, adj: Map}} graph buildGraph() 的返回值
 * @param {string} start 起点节点 id
 * @param {string} end 终点节点 id
 * @returns {string[]|null} 节点 id 序列；无路径或端点不存在时返回 null
 */
function aStar(graph, start, end) {
  const { pos, adj, floorOfNode } = graph;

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
  f.set(start, heuristic(pos, start, end, floorOfNode));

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
        const newF = newG + heuristic(pos, neighbor, end, floorOfNode);
        f.set(neighbor, newF);
        heap.push([newF, neighbor]);
      }
    }
  }

  return null;
}

module.exports = { aStar, heuristic };
