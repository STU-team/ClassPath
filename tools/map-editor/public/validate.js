// 地图结构体检：保存前把明显的数据问题列出来。
// 只做「提示」，不做「拦截」——入口节点暂时没连边之类的中间状态是正常的，
// 硬拦会让人没法分步改图。
//
// 同时供浏览器（window.MapValidate）与 Node（module.exports）使用，
// 保证页面上看到的告警与服务端记下的是同一份判定。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MapValidate = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 返回 {errors: [...], warnings: [...]}；errors 会阻止保存，warnings 只提示
  function validateMap(map) {
    const errors = [];
    const warnings = [];

    if (!map || !Array.isArray(map.floors) || map.floors.length === 0) {
      errors.push('地图没有楼层数据');
      return { errors, warnings };
    }

    // 全局 id 表：节点 id 在整图范围唯一，引擎按 id 建邻接表
    const nodeIndex = new Map(); // id → {floor, node}
    for (const f of map.floors) {
      for (const n of f.nodes || []) {
        if (!n || typeof n.id !== 'string' || !n.id) {
          errors.push(`第 ${f.floor} 层存在没有 id 的节点`);
          continue;
        }
        if (nodeIndex.has(n.id)) {
          errors.push(`节点 id 重复：${n.id}（第 ${nodeIndex.get(n.id).floor} 层与第 ${f.floor} 层）`);
          continue;
        }
        if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) {
          errors.push(`节点 ${n.id} 的坐标不是数字`);
        }
        nodeIndex.set(n.id, { floor: f.floor, node: n });
      }
    }

    // 水平边：自环、重复、悬空、权重非法
    const seenPairs = new Map(); // "a|b"（字典序）→ 出现次数
    const degree = new Map();
    for (const id of nodeIndex.keys()) degree.set(id, 0);

    for (const f of map.floors) {
      for (const e of f.edges || []) {
        const label = `${e.node1} — ${e.node2}`;
        if (!e.node1 || !e.node2) {
          errors.push(`第 ${f.floor} 层有边缺少端点`);
          continue;
        }
        if (e.node1 === e.node2) {
          warnings.push(`自环：${label}（第 ${f.floor} 层）`);
        }
        if (nodeIndex.has(e.node1)) degree.set(e.node1, (degree.get(e.node1) || 0) + 1);
        if (nodeIndex.has(e.node2)) degree.set(e.node2, (degree.get(e.node2) || 0) + 1);

        const missing = [];
        if (!nodeIndex.has(e.node1)) missing.push(e.node1);
        if (!nodeIndex.has(e.node2)) missing.push(e.node2);
        if (missing.length) {
          errors.push(`悬空边：${label} 的端点 ${missing.join('、')} 不存在`);
        }

        if (!Number.isFinite(e.weight) || e.weight <= 0) {
          errors.push(`边 ${label} 的权重不是正数（${e.weight}）`);
        }

        const key = [e.node1, e.node2].sort().join('|');
        seenPairs.set(key, (seenPairs.get(key) || 0) + 1);
        if (seenPairs.get(key) === 2) {
          warnings.push(`重复边：${label} 在同一层出现了多次`);
        }

        // 跨层边落在单层 edges 里，会让同一对节点在不同层各有一条
        const fa = nodeIndex.get(e.node1);
        const fb = nodeIndex.get(e.node2);
        if (fa && fb && fa.floor !== fb.floor) {
          warnings.push(`跨层边 ${label} 写在了第 ${f.floor} 层的 edges 里，应改放 vertical_connections`);
        }
      }
    }

    // 竖向连接：端点须存在且都是电梯，权重为正，不重复
    const seenVertical = new Set();
    for (const v of map.vertical_connections || []) {
      const label = `${v.from} → ${v.to}`;
      if (!nodeIndex.has(v.from)) errors.push(`竖向连接 ${label} 的起点不存在`);
      if (!nodeIndex.has(v.to)) errors.push(`竖向连接 ${label} 的终点不存在`);
      if (!Number.isFinite(v.weight) || v.weight <= 0) {
        errors.push(`竖向连接 ${label} 的权重不是正数（${v.weight}）`);
      }
      for (const end of [v.from, v.to]) {
        const hit = nodeIndex.get(end);
        if (hit && hit.node.type !== 'elevator') {
          warnings.push(`竖向连接 ${label} 的端点 ${end} 不是电梯节点（type=${hit.node.type}）`);
        }
      }
      const key = [v.from, v.to].sort().join('|');
      if (seenVertical.has(key)) {
        warnings.push(`重复竖向连接：${label}`);
      }
      seenVertical.add(key);
    }

    // 孤立节点：没有任何水平边也没有竖向连接的节点
    const verticalTouch = new Set();
    for (const v of map.vertical_connections || []) {
      verticalTouch.add(v.from);
      verticalTouch.add(v.to);
    }
    const isolated = [];
    for (const [id, info] of nodeIndex) {
      if (info.node.type === 'entrance') continue; // 入口可能刚加还没连边
      if ((degree.get(id) || 0) === 0 && !verticalTouch.has(id)) isolated.push(id);
    }
    if (isolated.length) {
      const head = isolated.slice(0, 10).join('、');
      warnings.push(
        `${isolated.length} 个孤立节点（无任何连接）：${head}${isolated.length > 10 ? ' 等' : ''}`
      );
    }

    return { errors, warnings };
  }

  return { validateMap };
});
