'use strict';

/**
 * 折线形状处理：把地图上"一间教室一个节点"画出来的锯齿折线，
 * 还原成人看图时真正认得的几条走向。
 *
 * 为什么需要它：
 * 走廊是贴着墙逐门画点的，路径在像素上频繁小折返（向左 3px、向上 106px…），
 * 逐边取主方向会把绘图噪声念成"再向东，再向南，再向东…"。
 * 这里先用 Ramer–Douglas–Peucker 按该层图形尺度做简化，
 * 小于容差的折返视为噪声；简化后仍过于曲折的，改用净位移的复合方向概括。
 *
 * 本模块只做纯几何，不依赖地图数据以外的任何东西，也不碰楼层/电梯语义。
 */

// 复合方向判定阈值：次轴分量小于主轴的这个比例时，只报主轴方向
const NET_AXIS_RATIO = 0.35;

function distance(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.sqrt(dx * dx + dy * dy);
}

function polylineLength(points) {
  let total = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    total += distance(points[i], points[i + 1]);
  }
  return total;
}

/** 点 p 到线段 ab 的垂距；a、b 重合时退化为点到点距离 */
function perpendicularDistance(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return distance(p, a);
  }
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return distance(p, [a[0] + t * dx, a[1] + t * dy]);
}

/**
 * Ramer–Douglas–Peucker 简化。
 * 用显式栈而不是递归：路径节点最多的段也就二十来个点，但栈不会随路径长度增长。
 *
 * @param {number[][]} points [[x,y], ...]
 * @param {number} tolerance 垂距容差，<=0 时原样返回
 * @returns {number[][]} 保留首尾的简化折线
 */
function simplify(points, tolerance) {
  if (!(tolerance > 0) || points.length < 3) {
    return points.slice();
  }

  const keep = new Array(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;

  const stack = [0, points.length - 1];
  while (stack.length > 0) {
    const end = stack.pop();
    const start = stack.pop();
    if (end - start < 2) {
      continue;
    }
    let maxDist = -1;
    let maxIndex = -1;
    for (let i = start + 1; i < end; i += 1) {
      const d = perpendicularDistance(points[i], points[start], points[end]);
      if (d > maxDist) {
        maxDist = d;
        maxIndex = i;
      }
    }
    if (maxDist > tolerance && maxIndex > 0) {
      keep[maxIndex] = true;
      stack.push(start, maxIndex, maxIndex, end);
    }
  }

  const out = [];
  for (let i = 0; i < points.length; i += 1) {
    if (keep[i]) {
      out.push(points[i]);
    }
  }
  return out;
}

/** 单段主方向，四选一；两点重合返回 null */
function stepDirection(a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) {
    return null;
  }
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx > 0 ? '东' : '西';
  }
  return dy > 0 ? '南' : '北';
}

/**
 * 折线的方向序列，连续同向合并。
 * @param {number[][]} points 已简化的折线（或原折线）
 */
function directionsOf(points) {
  const out = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const d = stepDirection(points[i], points[i + 1]);
    if (d && out[out.length - 1] !== d) {
      out.push(d);
    }
  }
  return out;
}

/**
 * 净位移的复合方向，用于过于曲折、逐段念出来没有意义的段。
 * 次轴分量不足主轴 35% 时只报主轴，例如 dx=148 / dy=246 → 东南。
 * @returns {string|null} 如 '东' / '东南'；位移为零返回 null
 */
function netDirection(from, to) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const major = Math.max(Math.abs(dx), Math.abs(dy));
  if (major === 0) {
    return null;
  }
  const limit = major * NET_AXIS_RATIO;
  let ns = '';
  let ew = '';
  if (Math.abs(dy) >= limit) {
    ns = dy > 0 ? '南' : '北';
  }
  if (Math.abs(dx) >= limit) {
    ew = dx > 0 ? '东' : '西';
  }
  return ew + ns || ns || ew || null;
}

/**
 * 每层的图形尺度：该层所有节点包围盒的最长边。
 * 用节点包围盒而不是整张楼层图，是因为图上大块空白不参与走廊绘制；
 * 各层图片尺寸不同，缩放后视觉复杂度相同，用这个尺度得到的容差才是等价的。
 *
 * @param {Map<string, number>} floorOfNode
 * @param {Map<string, [number, number]>} pos
 * @returns {Map<number, number>} 楼层 → 尺度（像素）
 */
function floorScales(floorOfNode, pos) {
  const bounds = new Map();
  for (const [id, [x, y]] of pos) {
    const floor = floorOfNode.get(id);
    if (floor === undefined) {
      continue;
    }
    const b = bounds.get(floor);
    if (!b) {
      bounds.set(floor, { minX: x, maxX: x, minY: y, maxY: y });
    } else {
      if (x < b.minX) b.minX = x;
      if (x > b.maxX) b.maxX = x;
      if (y < b.minY) b.minY = y;
      if (y > b.maxY) b.maxY = y;
    }
  }
  const scales = new Map();
  for (const [floor, b] of bounds) {
    scales.set(floor, Math.max(b.maxX - b.minX, b.maxY - b.minY));
  }
  return scales;
}

/**
 * 一段折线的简化容差：层尺度的 ratio 倍，并用整段长度的 cap 倍封顶。
 * 封顶是必要的：极短的一段如果按层尺度放容差，会被整个抹成一笔。
 *
 * @param {number[][]} points
 * @param {number} scale 该层图形尺度（见 floorScales）
 * @param {{ratio?: number, cap?: number}} [opts]
 */
function toleranceFor(points, scale, opts = {}) {
  if (!(scale > 0)) {
    return 0;
  }
  const ratio = opts.ratio === undefined ? 0.06 : opts.ratio;
  const cap = opts.cap === undefined ? 0.08 : opts.cap;
  const byScale = scale * ratio;
  const byLength = polylineLength(points) * cap;
  return byScale > byLength ? byLength : byScale;
}

/**
 * 一段走廊的走向描述。
 *
 * 结果三选一：
 * - turns：简化后方向数不超过 maxTurns，照实列出
 * - net：  超过 maxTurns，用净位移概括
 * - null： 沿线没有可报的位移
 *
 * @param {number[][]} points 走廊段节点坐标，首尾为段的两端
 * @param {number} scale 该层图形尺度（见 floorScales）
 * @param {{ratio?: number, cap?: number, maxTurns?: number}} [opts]
 *   ratio: 容差占层尺度的比例，默认 0.06
 *   cap:   容差不超过整段长度的这个比例，默认 0.08，避免极短段被抹成一笔
 *   maxTurns: 超过这个方向数就改报净方向，默认 4
 * @returns {{turns: string[], net: string|null}|null}
 */
function describeShape(points, scale, opts = {}) {
  if (!points || points.length < 2) {
    return null;
  }
  const maxTurns = opts.maxTurns === undefined ? 4 : opts.maxTurns;

  const simplified = simplify(points, toleranceFor(points, scale, opts));
  const turns = directionsOf(simplified);

  if (turns.length > maxTurns) {
    const net = netDirection(points[0], points[points.length - 1]);
    if (net) {
      return { turns, net };
    }
  }
  return { turns, net: null };
}

module.exports = {
  NET_AXIS_RATIO,
  simplify,
  perpendicularDistance,
  polylineLength,
  toleranceFor,
  stepDirection,
  directionsOf,
  netDirection,
  floorScales,
  describeShape,
};
