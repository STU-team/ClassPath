// 地图编辑器前端。
// 交互原则：常用操作都摆在按钮上，快捷键只作为熟练后的加速。
'use strict';

const state = {
  floors: [], // [{floor,width,height,image}]
  map: null, // 权威地图 JSON
  stats: { nodes: 0, edges: 0 },
  currentFloor: 1,
  mode: 'select', // select | add | link
  selection: null, // {kind:'node', id}；null 表示未选中
  selectedEdge: null, // 选中边的下标（本层 edges 数组内）
  view: { scale: 1, tx: 0, ty: 0 },
  image: null,
  imageLoading: false,
  dirty: false,
  cursor: null, // 光标在画布上的屏幕坐标
  linkFrom: null // 连线的第一个端点 id
};

const el = {};
function bindEls() {
  const ids = [
    'floorTabs', 'stats', 'saveBtn', 'helpBtn', 'helpMask', 'helpClose', 'helpOk',
    'canvas', 'canvasEmpty', 'toolTip',
    'showNodes', 'showEdges', 'showLabels', 'showWeights',
    'verticalFrom', 'verticalTo', 'verticalWeight', 'verticalAdd', 'verticalList', 'verticalCount',
    'issueList', 'issueCount', 'issueHint',
    'inspectorEmpty', 'inspectorBody',
    'checkBanner', 'checkTitle', 'checkList', 'checkBody', 'checkClose'
  ];
  for (const id of ids) el[id] = document.getElementById(id);
  el.canvas = document.getElementById('board');
  el.canvasWrap = document.querySelector('.canvas-wrap');
  el.tools = Array.from(document.querySelectorAll('.tool'));
}

const NODE_TYPES = ['classroom', 'corridor', 'elevator', 'entrance'];

// 界面上显示中文，数据里仍然存英文（引擎按英文判断类型）
const TYPE_LABEL = {
  classroom: '教室',
  corridor: '走廊',
  elevator: '电梯',
  entrance: '入口',
  unknown: '未知'
};

const NODE_STYLE = {
  classroom: { fill: '#2f6fed', stroke: '#ffffff', radius: 3.5 },
  corridor: { fill: '#1a9b5c', stroke: '#ffffff', radius: 2.5 },
  elevator: { fill: '#8b5cf6', stroke: '#ffffff', radius: 3.5 },
  entrance: { fill: '#e2574c', stroke: '#ffffff', radius: 5 },
  unknown: { fill: '#9aa3b2', stroke: '#ffffff', radius: 2.5 }
};

// 每个工具下的一句话说明，显示在工具栏中间
const MODE_TIP = {
  select: '点一下选中，按住拖动可以挪位置。选中后在右边能看到它的信息。',
  add: '在图上点一下，就在那儿加一个点。加完会自动切回「选择」。',
  link: '先后点两个点，把它们连起来。线的长度按两点距离自动算。'
};

let ctx = null;

function nodeStyle(node) {
  return NODE_STYLE[node.type] || NODE_STYLE.unknown;
}

function typeLabel(type) {
  return TYPE_LABEL[type] || TYPE_LABEL.unknown;
}

// ---------- 数据读取 ----------

function currentFloorData() {
  if (!state.map) return null;
  return state.map.floors.find((f) => f.floor === state.currentFloor) || null;
}

function floorSize(floor) {
  return state.floors.find((f) => f.floor === floor) || null;
}

function verticalLinks() {
  return (state.map && state.map.vertical_connections) || [];
}

function allNodeIds() {
  const ids = new Set();
  if (!state.map) return ids;
  for (const f of state.map.floors) {
    for (const n of f.nodes) ids.add(n.id);
  }
  return ids;
}

function findNode(id) {
  for (const f of state.map ? state.map.floors : []) {
    const n = f.nodes.find((x) => x.id === id);
    if (n) return n;
  }
  return null;
}

function selectedNode() {
  if (!state.selection || state.selection.kind !== 'node') return null;
  const floorData = currentFloorData();
  if (!floorData) return null;
  return floorData.nodes.find((n) => n.id === state.selection.id) || null;
}

function selectedEdge() {
  const floorData = currentFloorData();
  if (!floorData || state.selectedEdge === null) return null;
  return floorData.edges[state.selectedEdge] || null;
}

function floorPositions(floorData) {
  if (!floorData) return new Map();
  const pos = new Map();
  for (const node of floorData.nodes) pos.set(node.id, [node.x, node.y]);
  return pos;
}

// ---------- 命中测试 ----------

function nodeAt(clientX, clientY) {
  const floorData = currentFloorData();
  if (!floorData) return null;
  const { scale, tx, ty } = state.view;
  const rect = el.canvas.getBoundingClientRect();
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;

  let best = null;
  let bestDist = Infinity;
  for (const node of floorData.nodes) {
    const x = tx + node.x * scale;
    const y = ty + node.y * scale;
    const d = Math.hypot(x - sx, y - sy);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  const hitRadius = Math.max(7, (best ? nodeStyle(best).radius : 3) + 5);
  return best && bestDist <= hitRadius ? best : null;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function edgeAt(clientX, clientY) {
  const floorData = currentFloorData();
  if (!floorData) return -1;
  const pos = floorPositions(floorData);
  const { scale, tx, ty } = state.view;
  const rect = el.canvas.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;

  let bestIdx = -1;
  let bestDist = Infinity;
  for (let i = 0; i < floorData.edges.length; i += 1) {
    const e = floorData.edges[i];
    const a = pos.get(e.node1);
    const b = pos.get(e.node2);
    if (!a || !b) continue;
    const d = distToSegment(
      px, py,
      tx + a[0] * scale, ty + a[1] * scale,
      tx + b[0] * scale, ty + b[1] * scale
    );
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestDist <= 5 ? bestIdx : -1;
}

// ---------- 视图 ----------

function toWorld(clientX, clientY) {
  const rect = el.canvas.getBoundingClientRect();
  const { scale, tx, ty } = state.view;
  return {
    x: (clientX - rect.left - tx) / scale,
    y: (clientY - rect.top - ty) / scale
  };
}

function fitView() {
  const size = floorSize(state.currentFloor);
  if (!size) return;
  const rect = el.canvas.getBoundingClientRect();
  const pad = 16;
  const scale = Math.min(
    (rect.width - pad * 2) / size.width,
    (rect.height - pad * 2) / size.height
  );
  state.view.scale = scale > 0 ? scale : 1;
  state.view.tx = (rect.width - size.width * state.view.scale) / 2;
  state.view.ty = (rect.height - size.height * state.view.scale) / 2;
}

function zoomAt(clientX, clientY, factor) {
  const rect = el.canvas.getBoundingClientRect();
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  const before = toWorld(clientX, clientY);
  const next = Math.min(8, Math.max(0.1, state.view.scale * factor));
  if (next === state.view.scale) return;
  state.view.scale = next;
  state.view.tx = sx - before.x * next;
  state.view.ty = sy - before.y * next;
  draw();
}

function resizeCanvas() {
  const rect = el.canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  el.canvas.width = Math.max(1, Math.round(rect.width * dpr));
  el.canvas.height = Math.max(1, Math.round(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

function loadFloorImage(floor) {
  const size = floorSize(floor);
  state.image = null;
  state.imageLoading = true;
  draw();
  if (!size) {
    state.imageLoading = false;
    return;
  }
  const img = new Image();
  img.onload = () => {
    if (state.currentFloor !== floor) return;
    state.image = img;
    state.imageLoading = false;
    draw();
  };
  img.onerror = () => {
    if (state.currentFloor !== floor) return;
    state.imageLoading = false;
    draw();
  };
  img.src = size.image;
}

// ---------- 绘制 ----------

function draw() {
  const rect = el.canvas.getBoundingClientRect();
  ctx.clearRect(0, 0, rect.width, rect.height);

  const size = floorSize(state.currentFloor);
  if (!size) return;

  const { scale, tx, ty } = state.view;
  const w = size.width * scale;
  const h = size.height * scale;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(tx, ty, w, h);

  if (state.image) {
    ctx.drawImage(state.image, tx, ty, w, h);
  } else if (state.imageLoading) {
    ctx.fillStyle = '#9aa3b2';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('正在加载楼层底图…', tx + w / 2, ty + h / 2);
  }

  ctx.strokeStyle = '#c8cfdb';
  ctx.lineWidth = 1;
  ctx.strokeRect(tx + 0.5, ty + 0.5, w - 1, h - 1);

  drawEdges();
  drawNodes();
}

function drawEdges() {
  if (!el.showEdges.checked) return;
  const floorData = currentFloorData();
  if (!floorData) return;

  const pos = floorPositions(floorData);
  const { scale, tx, ty } = state.view;
  const showWeights = el.showWeights.checked;
  let dangling = 0;

  for (let i = 0; i < floorData.edges.length; i += 1) {
    const edge = floorData.edges[i];
    const a = pos.get(edge.node1);
    const b = pos.get(edge.node2);
    if (!a || !b) {
      dangling += 1;
      continue;
    }
    const isSel = state.selectedEdge === i;
    ctx.beginPath();
    ctx.moveTo(tx + a[0] * scale, ty + a[1] * scale);
    ctx.lineTo(tx + b[0] * scale, ty + b[1] * scale);
    ctx.lineWidth = isSel ? 3 : 1.2;
    ctx.strokeStyle = isSel ? '#f59e0b' : 'rgba(47, 111, 237, 0.55)';
    ctx.stroke();

    if (showWeights) {
      const mx = tx + ((a[0] + b[0]) / 2) * scale;
      const my = ty + ((a[1] + b[1]) / 2) * scale;
      ctx.font = '10px sans-serif';
      ctx.fillStyle = '#6b7280';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(String(edge.weight), mx, my - 1);
    }
  }

  drawVerticalLinks(pos);

  if (dangling > 0) {
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#d9483b';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`本层有 ${dangling} 条线的端点找不到`, tx + 8, ty + 8);
  }
}

function drawVerticalLinks(pos) {
  const links = verticalLinks();
  if (links.length === 0) return;

  const floorData = currentFloorData();
  if (!floorData) return;
  const localIds = new Set(floorData.nodes.map((n) => n.id));

  const { scale, tx, ty } = state.view;
  const showWeights = el.showWeights.checked;

  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.75)';
  for (const link of links) {
    const here = localIds.has(link.from) ? link.from : localIds.has(link.to) ? link.to : null;
    if (!here) continue;
    const other = here === link.from ? link.to : link.from;
    const p = pos.get(here);
    if (!p) continue;

    const x = tx + p[0] * scale;
    const y = ty + p[1] * scale;
    const len = 22;

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - len);
    ctx.stroke();

    const otherFloor = (other.match(/_(\d+)F_/) || other.match(/^(\d)\d\d$/) || [])[1];
    ctx.font = '10px sans-serif';
    ctx.fillStyle = '#8b5cf6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const label = otherFloor ? `去 ${otherFloor} 楼` : other.slice(-2);
    ctx.fillText(showWeights ? `${label} (${link.weight})` : label, x, y - len - 1);
  }
  ctx.restore();
}

function drawNodes() {
  if (!el.showNodes.checked) return;
  const floorData = currentFloorData();
  if (!floorData) return;

  const { scale, tx, ty } = state.view;
  for (const node of floorData.nodes) {
    const style = nodeStyle(node);
    const x = tx + node.x * scale;
    const y = ty + node.y * scale;
    const isSel = state.selection && state.selection.kind === 'node' && state.selection.id === node.id;
    const isFrom = state.linkFrom === node.id;
    ctx.beginPath();
    ctx.arc(x, y, isSel || isFrom ? style.radius + 3 : style.radius, 0, Math.PI * 2);
    ctx.fillStyle = style.fill;
    ctx.fill();
    ctx.lineWidth = isSel || isFrom ? 2 : 1;
    ctx.strokeStyle = isSel ? '#111827' : isFrom ? '#f59e0b' : style.stroke;
    ctx.stroke();
  }

  if (el.showLabels.checked) {
    ctx.font = '11px -apple-system, "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3d4451';
    for (const node of floorData.nodes) {
      const style = nodeStyle(node);
      const x = tx + node.x * scale;
      const y = ty + node.y * scale;
      ctx.fillText(node.id, x + style.radius + 3, y);
    }
  }
}

// ---------- 工具栏 ----------

function setMode(mode) {
  state.mode = mode;
  state.linkFrom = null;
  for (const btn of el.tools) {
    btn.classList.toggle('on', btn.dataset.mode === mode);
  }
  el.canvasWrap.classList.remove('mode-add', 'mode-link');
  if (mode === 'add') el.canvasWrap.classList.add('mode-add');
  if (mode === 'link') el.canvasWrap.classList.add('mode-link');
  el.toolTip.textContent = MODE_TIP[mode] || '';
  renderStats();
  draw();
}

// ---------- 编辑操作 ----------

function markDirty() {
  state.dirty = true;
  renderStats();
  renderIssues();
}

function suggestNodeId(floor) {
  const ids = allNodeIds();
  const prefix = `${floor}N`;
  let max = 0;
  for (const id of ids) {
    if (!id.startsWith(prefix)) continue;
    const num = Number(id.slice(prefix.length));
    if (Number.isFinite(num) && num > max) max = num;
  }
  let next = max + 1;
  while (ids.has(prefix + next)) next += 1;
  return prefix + next;
}

function createNodeAt(worldX, worldY) {
  const floorData = currentFloorData();
  if (!floorData) return null;

  const input = window.prompt(
    `给这个点起个名字（${state.currentFloor} 楼的走廊一般叫 ${suggestNodeId(state.currentFloor)} 这样）`,
    suggestNodeId(state.currentFloor)
  );
  if (input === null) return null;
  const id = input.trim();
  if (!id) {
    window.alert('名字不能空着');
    return null;
  }
  if (allNodeIds().has(id)) {
    window.alert(`已经有叫「${id}」的点了，换个名字`);
    return null;
  }

  const node = { id, x: Math.round(worldX), y: Math.round(worldY), type: 'corridor' };
  floorData.nodes.push(node);
  state.stats.nodes += 1;
  markDirty();
  setMode('select');
  selectNode(node);
  return node;
}

function edgeWeightOf(a, b) {
  return Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 100) / 100;
}

function findEdge(floorData, id1, id2) {
  return floorData.edges.find(
    (e) => (e.node1 === id1 && e.node2 === id2) || (e.node1 === id2 && e.node2 === id1)
  );
}

function linkStep(node) {
  const floorData = currentFloorData();
  if (!floorData) return;

  if (!state.linkFrom) {
    state.linkFrom = node.id;
    renderStats();
    draw();
    return;
  }

  const fromId = state.linkFrom;
  state.linkFrom = null;

  if (fromId === node.id) {
    draw();
    return;
  }
  const a = floorData.nodes.find((n) => n.id === fromId);
  if (!a) {
    draw();
    return;
  }
  if (findEdge(floorData, fromId, node.id)) {
    window.alert(`「${fromId}」和「${node.id}」已经连着了`);
    draw();
    return;
  }

  const weight = edgeWeightOf(a, node);
  floorData.edges.push({ node1: fromId, node2: node.id, weight });
  state.stats.edges += 1;
  markDirty();
  renderInspector();
  draw();
}

function deleteEdge(edge) {
  const floorData = currentFloorData();
  if (!floorData) return;
  if (!window.confirm(`删掉「${edge.node1}」到「${edge.node2}」这条线？`)) return;
  const idx = floorData.edges.indexOf(edge);
  if (idx >= 0) floorData.edges.splice(idx, 1);
  state.stats.edges -= 1;
  state.selectedEdge = null;
  markDirty();
  renderInspector();
  draw();
}

function deleteNode(node) {
  const floorData = currentFloorData();
  if (!floorData) return;
  const relatedEdges = floorData.edges.filter((e) => e.node1 === node.id || e.node2 === node.id);
  const relatedVertical = verticalLinks().filter((v) => v.from === node.id || v.to === node.id);

  const parts = [`点「${node.id}」`];
  if (relatedEdges.length) parts.push(`连着它的 ${relatedEdges.length} 条线`);
  if (relatedVertical.length) parts.push(`${relatedVertical.length} 条电梯连接`);
  if (!window.confirm(`删掉${parts.join('，还有')}？`)) return;

  floorData.nodes = floorData.nodes.filter((n) => n.id !== node.id);
  floorData.edges = floorData.edges.filter((e) => e.node1 !== node.id && e.node2 !== node.id);
  if (state.map.vertical_connections) {
    state.map.vertical_connections = state.map.vertical_connections.filter(
      (v) => v.from !== node.id && v.to !== node.id
    );
  }
  state.stats.nodes -= 1;
  state.stats.edges -= relatedEdges.length + relatedVertical.length;
  state.selection = null;
  markDirty();
  renderVerticalPanel();
  renderInspector();
  draw();
}

// ---------- 选中 ----------

function selectNode(node) {
  state.selection = node ? { kind: 'node', id: node.id } : null;
  if (node) state.selectedEdge = null;
  renderInspector();
  draw();
}

function selectEdge(index) {
  state.selectedEdge = index;
  // index 为 null 表示点到了空白处：点和线一起清空
  state.selection = null;
  renderInspector();
  draw();
}

function selectAt(clientX, clientY) {
  const node = nodeAt(clientX, clientY);
  if (node) {
    selectNode(node);
    return;
  }
  const idx = edgeAt(clientX, clientY);
  selectEdge(idx >= 0 ? idx : null);
}

// ---------- 画布事件 ----------

function bindCanvasEvents() {
  el.canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.12 : 1 / 1.12);
    },
    { passive: false }
  );

  let mode = null; // 'pan' | 'node'
  let lastX = 0;
  let lastY = 0;
  let downX = 0;
  let downY = 0;
  let dragNode = null;
  let dragStart = null;

  el.canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    downX = e.clientX;
    downY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;

    const hit = nodeAt(e.clientX, e.clientY);

    // 加点模式：点哪加哪，不进入拖动
    if (state.mode === 'add') {
      if (hit) {
        window.alert('这里已经有点了。想加新的，往旁边空一点的地方点。');
        return;
      }
      const p = toWorld(e.clientX, e.clientY);
      createNodeAt(p.x, p.y);
      return;
    }

    // 连线模式：两次点击各取一个端点
    if (state.mode === 'link') {
      if (!hit) {
        window.alert('请点在圆点上。要连的是两个已有的点。');
        return;
      }
      linkStep(hit);
      return;
    }

    // 选择模式：按住的若是点就拖动，否则平移画布
    if (hit) {
      selectNode(hit);
      mode = 'node';
      dragNode = hit;
      dragStart = { x: hit.x, y: hit.y, cx: e.clientX, cy: e.clientY };
      el.canvas.style.cursor = 'move';
    } else {
      mode = 'pan';
      el.canvas.style.cursor = 'grabbing';
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (!mode) return;
    if (mode === 'pan') {
      state.view.tx += e.clientX - lastX;
      state.view.ty += e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      draw();
      return;
    }
    const dx = (e.clientX - dragStart.cx) / state.view.scale;
    const dy = (e.clientY - dragStart.cy) / state.view.scale;
    dragNode.x = Math.round(dragStart.x + dx);
    dragNode.y = Math.round(dragStart.y + dy);
    markDirty();
    renderInspector();
    draw();
  });

  window.addEventListener('mouseup', (e) => {
    if (!mode) return;
    const wasPan = mode === 'pan';
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    mode = null;
    dragNode = null;
    dragStart = null;
    el.canvas.style.cursor = '';

    if (wasPan && moved <= 3) selectAt(e.clientX, e.clientY);
  });

  el.canvas.addEventListener('dblclick', () => {
    fitView();
    draw();
  });

  el.canvas.addEventListener('mousemove', (e) => {
    state.cursor = { x: e.clientX, y: e.clientY };
  });
  el.canvas.addEventListener('mouseleave', () => {
    state.cursor = null;
  });
}

// ---------- 左栏 ----------

function renderFloorTabs() {
  el.floorTabs.innerHTML = '';
  for (const f of state.floors) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'floor-tab' + (f.floor === state.currentFloor ? ' on' : '');
    btn.textContent = f.floor + 'F';
    btn.title = `${f.width} × ${f.height} 像素`;
    btn.addEventListener('click', () => switchFloor(f.floor));
    el.floorTabs.appendChild(btn);
  }
}

function renderStats() {
  const size = floorSize(state.currentFloor);
  const dim = size ? `${size.width}×${size.height}` : '—';
  const mark = state.dirty ? ' · 有改动未保存' : '';
  const link = state.linkFrom ? ` · 已选起点「${state.linkFrom}」，再点第二个点` : '';
  el.stats.textContent = `${state.stats.nodes} 个点 · ${state.stats.edges} 条线 · 本层 ${dim}${mark}${link}`;
}

function renderIssues() {
  const res = window.MapValidate.validateMap(state.map);
  const items = [
    ...res.errors.map((text) => ({ level: 'error', text })),
    ...res.warnings.map((text) => ({ level: 'warn', text }))
  ];

  el.issueCount.textContent = String(items.length);
  el.issueList.innerHTML = '';
  for (const it of items) {
    const li = document.createElement('li');
    li.className = 'issue ' + it.level;
    li.textContent = it.text;
    el.issueList.appendChild(li);
  }

  if (!items.length) {
    el.issueHint.textContent = '没有发现问题。';
  } else if (res.errors.length) {
    el.issueHint.textContent = `${res.errors.length} 个问题会让保存失败（红色），${res.warnings.length} 个只是提醒（黄色）。`;
  } else {
    el.issueHint.textContent = `${res.warnings.length} 个提醒，不影响保存。`;
  }
}

// ---------- 电梯连接面板 ----------

function elevatorNodes() {
  const out = [];
  if (!state.map) return out;
  for (const f of state.map.floors) {
    for (const n of f.nodes) {
      if (n.type === 'elevator') out.push({ id: n.id, floor: f.floor });
    }
  }
  return out.sort((a, b) => a.floor - b.floor || a.id.localeCompare(b.id));
}

function fillSelect(sel, items, selectedId) {
  sel.innerHTML = '';
  for (const it of items) {
    const opt = document.createElement('option');
    opt.value = it.id;
    opt.textContent = `${it.floor} 楼 · ${it.id}`;
    if (it.id === selectedId) opt.selected = true;
    sel.appendChild(opt);
  }
}

function renderVerticalPanel() {
  const links = verticalLinks();
  const elevators = elevatorNodes();

  fillSelect(el.verticalFrom, elevators, el.verticalFrom.value);
  fillSelect(el.verticalTo, elevators, el.verticalTo.value);
  el.verticalCount.textContent = String(links.length);

  el.verticalList.innerHTML = '';
  for (let i = 0; i < links.length; i += 1) {
    const link = links[i];
    const li = document.createElement('li');
    li.className = 'vitem';
    const span = document.createElement('span');
    span.textContent = `${link.from} → ${link.to}`;
    li.appendChild(span);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'vdel';
    del.textContent = '×';
    del.title = '删掉这条电梯连接';
    del.addEventListener('click', () => deleteVertical(i));
    li.appendChild(del);

    el.verticalList.appendChild(li);
  }
}

function addVertical() {
  const links = verticalLinks();
  const from = el.verticalFrom.value;
  const to = el.verticalTo.value;
  const weight = Number(el.verticalWeight.value);

  if (!from || !to) {
    window.alert('两端的电梯都要选');
    return;
  }
  if (from === to) {
    window.alert('两端不能是同一个点');
    return;
  }
  if (!Number.isFinite(weight) || weight <= 0) {
    window.alert('代价要填正数');
    return;
  }
  const dup = links.find(
    (v) => (v.from === from && v.to === to) || (v.from === to && v.to === from)
  );
  if (dup) {
    window.alert('这两个电梯之间已经连着了');
    return;
  }

  links.push({ from, to, weight: Math.round(weight * 100) / 100 });
  state.stats.edges += 1;
  markDirty();
  renderVerticalPanel();
  draw();
}

function deleteVertical(index) {
  const links = verticalLinks();
  const link = links[index];
  if (!link) return;
  if (!window.confirm(`删掉 ${link.from} → ${link.to} 这条电梯连接？`)) return;
  links.splice(index, 1);
  state.stats.edges -= 1;
  markDirty();
  renderVerticalPanel();
  draw();
}

// ---------- 右栏属性 ----------

// 一行「标签 —— 值」
function row(parent, label, valueNode) {
  const div = document.createElement('div');
  div.className = 'row';
  const l = document.createElement('span');
  l.className = 'row-label';
  l.textContent = label;
  const v = document.createElement('span');
  v.className = 'row-value';
  if (typeof valueNode === 'string') v.textContent = valueNode;
  else v.appendChild(valueNode);
  div.appendChild(l);
  div.appendChild(v);
  parent.appendChild(div);
  return v;
}

function renderInspector() {
  el.inspectorBody.innerHTML = '';
  const node = selectedNode();
  const edge = node ? null : selectedEdge();

  if (!node && !edge) {
    el.inspectorEmpty.style.display = '';
    return;
  }
  el.inspectorEmpty.style.display = 'none';

  if (node) renderNodeInspector(node);
  else renderEdgeInspector(edge);
}

function renderNodeInspector(node) {
  const floorData = currentFloorData();
  const deg = floorData.edges.filter((e) => e.node1 === node.id || e.node2 === node.id).length;
  const vdeg = verticalLinks().filter((v) => v.from === node.id || v.to === node.id).length;

  row(el.inspectorBody, '名字', node.id);
  row(el.inspectorBody, '在第几层', `${state.currentFloor} 楼`);
  row(el.inspectorBody, '位置', `x ${node.x} · y ${node.y}`);
  row(el.inspectorBody, '连着几条线', String(deg));
  if (vdeg) row(el.inspectorBody, '电梯连接', `${vdeg} 条`);

  // 类型用彩色药丸按钮代替下拉：一眼知道有哪些、当前是哪个
  const pills = document.createElement('div');
  pills.className = 'type-pills';
  for (const t of NODE_TYPES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'type-pill' + ((node.type || 'unknown') === t ? ' on' : '');
    b.dataset.type = t;
    b.textContent = typeLabel(t);
    b.addEventListener('click', () => {
      node.type = t;
      markDirty();
      renderInspector();
      draw();
    });
    pills.appendChild(b);
  }
  row(el.inspectorBody, '这是个什么点', pills);

  if (node.type === 'entrance') {
    const note = document.createElement('div');
    note.className = 'note';
    note.textContent =
      '入口是小程序里的出发选项，删掉它路线页面会出错，所以这里不给删。';
    el.inspectorBody.appendChild(note);
  }

  const actions = document.createElement('div');
  actions.className = 'actions';
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'btn danger';
  del.textContent = '删掉这个点';
  del.disabled = node.type === 'entrance';
  del.addEventListener('click', () => deleteNode(node));
  actions.appendChild(del);
  el.inspectorBody.appendChild(actions);
}

function renderEdgeInspector(edge) {
  const floorData = currentFloorData();
  const pos = floorPositions(floorData);
  const a = pos.get(edge.node1);
  const b = pos.get(edge.node2);
  const geometric = a && b ? Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]) * 100) / 100 : null;

  row(el.inspectorBody, '这条线连着', `${edge.node1} ↔ ${edge.node2}`);
  row(el.inspectorBody, '两点直线距离', geometric === null ? '端点找不到' : String(geometric));

  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'field-input';
  input.step = '0.01';
  input.min = '0';
  input.value = String(edge.weight);
  input.addEventListener('change', () => {
    const v = Number(input.value);
    if (!Number.isFinite(v) || v <= 0) {
      window.alert('代价要填正数');
      input.value = String(edge.weight);
      return;
    }
    edge.weight = Math.round(v * 100) / 100;
    markDirty();
    renderInspector();
    draw();
  });
  row(el.inspectorBody, '走这段的代价', input);

  if (geometric !== null && Math.abs(edge.weight - geometric) > 0.01) {
    const note = document.createElement('div');
    note.className = 'note';
    note.textContent = `代价和直线距离（${geometric}）不一样。如果是故意调的就没问题。`;
    el.inspectorBody.appendChild(note);
  }

  const actions = document.createElement('div');
  actions.className = 'actions';
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'btn danger';
  del.textContent = '删掉这条线';
  del.addEventListener('click', () => deleteEdge(edge));
  actions.appendChild(del);
  el.inspectorBody.appendChild(actions);
}

// ---------- 保存 ----------

async function saveNow() {
  if (!state.dirty) {
    window.alert('还没有改动，不用保存。');
    return;
  }
  if (!window.confirm('保存会直接改仓库里的地图文件（改之前会自动备份一份）。继续？')) return;

  el.saveBtn.disabled = true;
  el.saveBtn.textContent = '保存中…';
  try {
    const res = await fetch('/api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state.map)
    });
    const result = await res.json();
    if (!result.ok) throw new Error(result.message || '保存失败');

    state.dirty = false;
    state.stats = result.after;
    renderStats();
    showChecks(result);
  } catch (err) {
    window.alert('保存失败：' + (err && err.message));
  } finally {
    el.saveBtn.disabled = false;
    el.saveBtn.textContent = '保存改动';
  }
}

// 检查结果：先给人话摘要，原始输出折起来
function showChecks(result) {
  const c = result.checks || {};
  const gen = c.genMap || { ok: false, output: '没有执行' };
  const integ = c.integrity || { ok: false, output: '没有执行' };
  const allOk = gen.ok && integ.ok;

  el.checkTitle.textContent = allOk ? '已保存，同步和检查都通过了' : '已保存，但有一步没通过';

  const items = [
    {
      label: '同步到小程序',
      state: gen.ok ? 'ok' : gen.skipped ? 'skip' : 'bad',
      text: gen.ok
        ? '地图数据已重新生成，小程序里立刻生效'
        : gen.skipped
          ? '没找到生成脚本，跳过（数据本身已写入）'
          : '生成失败，小程序里还是旧数据'
    },
    {
      label: '路网检查',
      state: integ.ok ? 'ok' : integ.skipped ? 'skip' : 'bad',
      text: integ.ok
        ? '连通性、节点结构都没问题'
        : integ.skipped
          ? '没找到检查脚本，跳过（PR #20 合入后自动生效）'
          : '检查报错，展开下面的原始输出看是哪一条'
    }
  ];

  el.checkList.innerHTML = '';
  const flagText = { ok: '通过', skip: '跳过', bad: '失败' };
  for (const it of items) {
    const li = document.createElement('li');
    const flag = document.createElement('span');
    flag.className = 'check-flag ' + it.state;
    flag.textContent = flagText[it.state];
    const label = document.createElement('span');
    label.textContent = it.label + '：' + it.text;
    li.appendChild(flag);
    li.appendChild(label);
    el.checkList.appendChild(li);
  }

  el.checkBody.textContent = [
    `备份文件：${result.backup}`,
    `点 ${result.before.nodes} → ${result.after.nodes}，线 ${result.before.edges} → ${result.after.edges}`,
    '',
    '[同步] ' + (gen.output || '(无输出)'),
    '',
    '[检查] ' + (integ.output || '(无输出)')
  ].join('\n');

  el.checkBanner.classList.toggle('bad', !allOk);
  el.checkBanner.classList.remove('hidden');
}

// ---------- 楼层切换与初始化 ----------

function switchFloor(floor) {
  if (floor === state.currentFloor) return;
  state.currentFloor = floor;
  state.selection = null;
  state.selectedEdge = null;
  state.linkFrom = null;
  renderFloorTabs();
  renderStats();
  renderInspector();
  resizeCanvas();
  fitView();
  loadFloorImage(floor);
  draw();
}

function setEmptyText(text) {
  el.canvasEmpty.textContent = text;
  el.canvasEmpty.classList.toggle('hidden', !text);
}

function openHelp() {
  el.helpMask.classList.remove('hidden');
}

function closeHelp() {
  el.helpMask.classList.add('hidden');
}

async function loadAll() {
  const [floorsRes, mapRes] = await Promise.all([
    fetch('/api/floors').then((r) => r.json()),
    fetch('/api/map').then((r) => r.json())
  ]);
  if (!floorsRes.ok) throw new Error(floorsRes.message || '读取楼层尺寸失败');
  if (!mapRes.ok) throw new Error(mapRes.message || '读取地图失败');

  state.floors = floorsRes.floors;
  state.map = mapRes.map;
  state.stats = mapRes.stats;
  state.currentFloor = state.floors.length ? state.floors[0].floor : 1;

  renderFloorTabs();
  renderStats();
  resizeCanvas();
  fitView();
  loadFloorImage(state.currentFloor);
  draw();
  renderVerticalPanel();
  renderIssues();
  renderInspector();
  setEmptyText('');
  el.saveBtn.disabled = false;
}

function bindUi() {
  ctx = el.canvas.getContext('2d');
  bindCanvasEvents();

  for (const btn of el.tools) {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  }

  el.verticalAdd.addEventListener('click', addVertical);
  el.saveBtn.addEventListener('click', saveNow);
  el.checkClose.addEventListener('click', () => el.checkBanner.classList.add('hidden'));
  el.helpBtn.addEventListener('click', openHelp);
  el.helpClose.addEventListener('click', closeHelp);
  el.helpOk.addEventListener('click', closeHelp);
  el.helpMask.addEventListener('click', (e) => {
    if (e.target === el.helpMask) closeHelp();
  });

  for (const box of [el.showNodes, el.showEdges, el.showLabels, el.showWeights]) {
    box.addEventListener('change', draw);
  }

  window.addEventListener('resize', resizeCanvas);

  // 键盘只作加速：按钮上能做的事，这里都能做
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.key === 'Escape') {
      if (!el.helpMask.classList.contains('hidden')) {
        closeHelp();
        return;
      }
      if (state.mode !== 'select') {
        setMode('select');
        return;
      }
      if (state.linkFrom) {
        state.linkFrom = null;
        renderStats();
        draw();
        return;
      }
      selectNode(null);
      return;
    }
    if (e.key === '1') { setMode('select'); return; }
    if (e.key === '2') { setMode('add'); return; }
    if (e.key === '3') { setMode('link'); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const node = selectedNode();
      if (node) {
        e.preventDefault();
        deleteNode(node);
        return;
      }
      const edge = selectedEdge();
      if (edge) {
        e.preventDefault();
        deleteEdge(edge);
      }
    }
  });

  setMode('select');
}

bindEls();
bindUi();

loadAll().catch((err) => {
  setEmptyText('加载失败：' + (err && err.message));
  el.stats.textContent = '加载失败';
});
