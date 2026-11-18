// 地图编辑器前端：1-16 阶段支持写回地图 JSON（写前自动备份）。
'use strict';

const state = {
  floors: [], // [{floor,width,height,image}]
  map: null, // 权威地图 JSON
  stats: { nodes: 0, edges: 0 },
  currentFloor: 1,
  selection: null, // {kind:'node', id} 后续阶段扩展边；null 表示未选中
  view: { scale: 1, tx: 0, ty: 0 }, // 图纸像素 → 屏幕像素
  image: null, // 当前楼层底图（HTMLImageElement）
  imageLoading: false,
  dirty: false, // 有未保存改动时置 true，保存按钮据此提示
  cursor: null, // 光标在画布上的屏幕坐标，新建节点用
  linkFrom: null, // Shift 连边的第一个端点 id，null 表示尚未开始
  selectedEdge: null // 选中边的下标（本层 edges 数组内），null 表示未选中
};

const el = {
  floorTabs: document.getElementById('floorTabs'),
  stats: document.getElementById('stats'),
  saveBtn: document.getElementById('saveBtn'),
  canvas: document.getElementById('board'),
  canvasEmpty: document.getElementById('canvasEmpty'),
  inspectorEmpty: document.getElementById('inspectorEmpty'),
  inspectorFields: document.getElementById('inspectorFields'),
  showNodes: document.getElementById('showNodes'),
  showEdges: document.getElementById('showEdges'),
  showLabels: document.getElementById('showLabels'),
  showWeights: document.getElementById('showWeights'),
  verticalFrom: document.getElementById('verticalFrom'),
  verticalTo: document.getElementById('verticalTo'),
  verticalWeight: document.getElementById('verticalWeight'),
  verticalAdd: document.getElementById('verticalAdd'),
  verticalList: document.getElementById('verticalList'),
  verticalCount: document.getElementById('verticalCount'),
  issueList: document.getElementById('issueList'),
  issueCount: document.getElementById('issueCount'),
  issueHint: document.getElementById('issueHint'),
  checkBanner: document.getElementById('checkBanner'),
  checkTitle: document.getElementById('checkTitle'),
  checkBody: document.getElementById('checkBody'),
  checkClose: document.getElementById('checkClose')
};

// 节点按类型取色：与地图语义对应，一眼能分清
const NODE_TYPES = ['classroom', 'corridor', 'elevator', 'entrance'];
const NODE_STYLE = {
  classroom: { fill: '#2f6fed', stroke: '#ffffff', radius: 3.5 },
  corridor: { fill: '#1a9b5c', stroke: '#ffffff', radius: 2.5 },
  elevator: { fill: '#8b5cf6', stroke: '#ffffff', radius: 3.5 },
  entrance: { fill: '#e2574c', stroke: '#ffffff', radius: 5 },
  unknown: { fill: '#9aa3b2', stroke: '#ffffff', radius: 2.5 }
};

function nodeStyle(node) {
  return NODE_STYLE[node.type] || NODE_STYLE.unknown;
}

// 节点 id 在全图范围内唯一（引擎按 id 建全局邻接表），查重要跨层
function allNodeIds() {
  const ids = new Set();
  if (!state.map) return ids;
  for (const f of state.map.floors) {
    for (const n of f.nodes) ids.add(n.id);
  }
  return ids;
}

// 给新建节点建议一个该层还没用过的走廊编号，如 1N120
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

// 在给定图纸坐标新建节点；id 由用户输入，重名或非法一律拒绝
function createNodeAt(worldX, worldY) {
  const floorData = currentFloorData();
  if (!floorData) return null;

  const input = window.prompt('新节点编号（不能与全图已有节点重名）', suggestNodeId(state.currentFloor));
  if (input === null) return null;
  const id = input.trim();
  if (!id) {
    window.alert('编号不能为空');
    return null;
  }
  if (allNodeIds().has(id)) {
    window.alert(`编号 ${id} 已被占用`);
    return null;
  }

  const node = {
    id,
    x: Math.round(worldX),
    y: Math.round(worldY),
    type: 'corridor'
  };
  floorData.nodes.push(node);
  state.stats.nodes += 1;
  markDirty();
  renderStats();
  selectNode(node);
  return node;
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

// 边命中：点到线段的屏幕距离足够近即算选中，阈值按屏幕像素固定
function edgeAt(clientX, clientY) {
  const floorData = currentFloorData();
  if (!floorData) return null;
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
    const ax = tx + a[0] * scale;
    const ay = ty + a[1] * scale;
    const bx = tx + b[0] * scale;
    const by = ty + b[1] * scale;
    const d = distToSegment(px, py, ax, ay, bx, by);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestDist <= 5 ? bestIdx : -1;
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

// 命中测试：取屏幕距离最近的节点，阈值按屏幕像素算，缩小时也能点中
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
  const hitRadius = Math.max(6, (best ? nodeStyle(best).radius : 3) + 4);
  return best && bestDist <= hitRadius ? best : null;
}

// 当前楼层的图数据；跨层竖向连接单独在 vertical_connections 里
function currentFloorData() {
  if (!state.map) return null;
  return state.map.floors.find((f) => f.floor === state.currentFloor) || null;
}

const ctx = el.canvas.getContext('2d');

function floorSize(floor) {
  return state.floors.find((f) => f.floor === floor) || null;
}

function renderFloorTabs() {
  el.floorTabs.innerHTML = '';
  for (const f of state.floors) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'floor-tab' + (f.floor === state.currentFloor ? ' on' : '');
    btn.textContent = f.floor + 'F';
    btn.title = `${f.width} × ${f.height}`;
    btn.addEventListener('click', () => switchFloor(f.floor));
    el.floorTabs.appendChild(btn);
  }
}

function renderStats() {
  const size = floorSize(state.currentFloor);
  const dim = size ? `${size.width}×${size.height}` : '—';
  const mark = state.dirty ? ' · 有未保存改动' : '';
  const link = state.linkFrom ? ` · 连边起点 ${state.linkFrom}（Shift 点第二个节点）` : '';
  el.stats.textContent = `节点 ${state.stats.nodes} · 边 ${state.stats.edges} · 本层 ${dim}${mark}${link}`;
}

function markDirty() {
  state.dirty = true;
  renderStats();
  renderIssues();
}

// 数据体检：只提示不拦截，结构性错误在保存时由服务端拒绝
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
  el.issueHint.textContent = items.length
    ? `错误 ${res.errors.length} 条（会阻止保存）· 提示 ${res.warnings.length} 条`
    : '未发现问题';
}


// 画布按自身显示尺寸与设备像素比重设分辨率，避免高分屏发虚
function resizeCanvas() {
  const rect = el.canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  el.canvas.width = Math.max(1, Math.round(rect.width * dpr));
  el.canvas.height = Math.max(1, Math.round(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

// 让整层图刚好放进画布并居中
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

// 画布交互：滚轮缩放以光标为锚，按住拖拽平移，双击复位
function bindCanvasEvents() {
  el.canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAt(e.clientX, e.clientY, factor);
    },
    { passive: false }
  );

  let mode = null; // 'pan' | 'node'
  let lastX = 0;
  let lastY = 0;
  let downX = 0;
  let downY = 0;
  let dragNode = null;
  let dragStart = null; // {x,y} 拖动开始时节点的图纸坐标

  el.canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    downX = e.clientX;
    downY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;

    const hit = nodeAt(e.clientX, e.clientY);
    if (hit && e.shiftKey) {
      // Shift 连边：不进入拖动模式，否则会误改坐标
      startOrFinishLink(hit);
      return;
    }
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
    // 节点拖动：按图纸坐标位移，取整后写回节点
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
    const wasMode = mode;
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    mode = null;
    dragNode = null;
    dragStart = null;
    el.canvas.style.cursor = '';

    // 没拖动就是一次点击：点空白则清空选中
    if (wasMode === 'pan' && moved <= 3) {
      selectAt(e.clientX, e.clientY);
    }
  });

  el.canvas.addEventListener('dblclick', () => {
    fitView();
    draw();
  });

  // 记录光标位置，N 键据此决定新节点落在哪
  el.canvas.addEventListener('mousemove', (e) => {
    state.cursor = { x: e.clientX, y: e.clientY };
  });
  el.canvas.addEventListener('mouseleave', () => {
    state.cursor = null;
  });
}

// 屏幕坐标（CSS 像素，相对 canvas 左上角）→ 图纸坐标
function toWorld(clientX, clientY) {
  const rect = el.canvas.getBoundingClientRect();
  const { scale, tx, ty } = state.view;
  return {
    x: (clientX - rect.left - tx) / scale,
    y: (clientY - rect.top - ty) / scale
  };
}

// 以某个屏幕点为锚缩放，保证锚点下的图纸位置不动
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
    if (state.currentFloor !== floor) return; // 期间又切层了，丢弃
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

function draw() {
  const rect = el.canvas.getBoundingClientRect();
  ctx.clearRect(0, 0, rect.width, rect.height);

  const size = floorSize(state.currentFloor);
  if (!size) return;

  const { scale, tx, ty } = state.view;
  const w = size.width * scale;
  const h = size.height * scale;

  // 图纸底背景，图片没到位时也能看清边界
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

// 本层边的端点坐标表：id → [x, y]，避免每条边都遍历一遍节点
function floorPositions(floorData) {
  if (!floorData) return new Map();
  const pos = new Map();
  for (const node of floorData.nodes) pos.set(node.id, [node.x, node.y]);
  return pos;
}

// 边：本层水平边按坐标画直线，两端缺点的悬空边跳过并计数
function drawEdges() {
  if (!el.showEdges.checked) return;
  const floorData = currentFloorData();
  if (!floorData) return;

  const pos = floorPositions(floorData);
  const { scale, tx, ty } = state.view;
  const showWeights = el.showWeights.checked;
  let dangling = 0;

  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(47, 111, 237, 0.55)';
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
    ctx.fillText(`本层有 ${dangling} 条边端点缺失`, tx + 8, ty + 8);
  }
}

// 竖向连接：只画与本层相关的那些，用虚线短桩标出通往哪一层
function drawVerticalLinks(pos) {
  const links = (state.map && state.map.vertical_connections) || [];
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

    // 竖向桩：从这里向上/向下延伸一小段虚线，末端写目标楼层
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - len);
    ctx.stroke();

    const otherFloor = (other.match(/_(\d+)F_/) || other.match(/^(\d)\d\d$/) || [])[1];
    ctx.font = '10px sans-serif';
    ctx.fillStyle = '#8b5cf6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const label = otherFloor ? `${otherFloor}F` : other.slice(-2);
    ctx.fillText(showWeights ? `${label} (${link.weight})` : label, x, y - len - 1);
  }
  ctx.restore();
}

// 节点：圆心在图纸坐标，半径按屏幕像素固定，缩放时不会变得不可见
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
    const isLinkFrom = state.linkFrom === node.id;
    ctx.beginPath();
    ctx.arc(x, y, isSel || isLinkFrom ? style.radius + 3 : style.radius, 0, Math.PI * 2);
    ctx.fillStyle = style.fill;
    ctx.fill();
    ctx.lineWidth = isSel || isLinkFrom ? 2 : 1;
    ctx.strokeStyle = isSel ? '#111827' : isLinkFrom ? '#f59e0b' : style.stroke;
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

// 右侧属性面板：节点可改类型/删除，边可改权重/删除
function renderInspector() {
  const node = selectedNode();
  el.inspectorFields.innerHTML = '';
  if (!node) {
    const edge = selectedEdge();
    if (!edge) {
      el.inspectorEmpty.style.display = '';
      return;
    }
    el.inspectorEmpty.style.display = 'none';
    renderEdgeInspector(edge);
    return;
  }
  el.inspectorEmpty.style.display = 'none';

  const floorData = currentFloorData();
  const deg = floorData.edges.filter((e) => e.node1 === node.id || e.node2 === node.id).length;
  const verticalDeg = ((state.map && state.map.vertical_connections) || []).filter(
    (v) => v.from === node.id || v.to === node.id
  ).length;

  const rows = [
    ['编号', node.id],
    ['坐标', `x ${node.x} · y ${node.y}`],
    ['本层连边', String(deg)],
    ['跨层连接', String(verticalDeg)],
    ['楼层', String(state.currentFloor)]
  ];
  for (const [k, v] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    el.inspectorFields.appendChild(dt);
    el.inspectorFields.appendChild(dd);
  }

  // 类型：只提供与引擎语义对应的四种，避免写出引擎不认识的值
  const typeDt = document.createElement('dt');
  typeDt.textContent = '类型';
  const typeDd = document.createElement('dd');
  const typeSel = document.createElement('select');
  typeSel.className = 'field-input';
  for (const t of NODE_TYPES) {
    const opt = document.createElement('option');
    opt.value = t;
    opt.textContent = t;
    if ((node.type || 'unknown') === t) opt.selected = true;
    typeSel.appendChild(opt);
  }
  typeSel.addEventListener('change', () => {
    node.type = typeSel.value;
    markDirty();
    draw();
  });
  typeDd.appendChild(typeSel);
  el.inspectorFields.appendChild(typeDt);
  el.inspectorFields.appendChild(typeDd);

  // 删除
  const delDt = document.createElement('dt');
  delDt.textContent = '操作';
  const delDd = document.createElement('dd');
  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'btn danger';
  delBtn.textContent = '删除节点';
  delBtn.disabled = node.type === 'entrance';
  delBtn.title = node.type === 'entrance' ? '入口是页面写死的起点，不能直接删' : '';
  delBtn.addEventListener('click', () => deleteNode(node));
  delDd.appendChild(delBtn);
  el.inspectorFields.appendChild(delDt);
  el.inspectorFields.appendChild(delDd);
}

// 边属性：可改权重、可删除；权重影响 A* 的路径选择，改完建议重跑路线预览
function renderEdgeInspector(edge) {
  const floorData = currentFloorData();
  const pos = floorPositions(floorData);
  const a = pos.get(edge.node1);
  const b = pos.get(edge.node2);
  const geometric =
    a && b ? Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]) * 100) / 100 : null;

  const rows = [
    ['两端', `${edge.node1} — ${edge.node2}`],
    ['几何距离', geometric === null ? '端点缺失' : String(geometric)],
    ['楼层', String(state.currentFloor)]
  ];
  for (const [k, v] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    el.inspectorFields.appendChild(dt);
    el.inspectorFields.appendChild(dd);
  }

  const wt = document.createElement('dt');
  wt.textContent = '权重';
  const wd = document.createElement('dd');
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'field-input';
  input.step = '0.01';
  input.min = '0';
  input.value = String(edge.weight);
  input.addEventListener('change', () => {
    const v = Number(input.value);
    if (!Number.isFinite(v) || v <= 0) {
      window.alert('权重必须是正数');
      input.value = String(edge.weight);
      return;
    }
    edge.weight = Math.round(v * 100) / 100;
    markDirty();
    renderInspector(); // 重绘以刷新"权重与几何距离不同"的提示
    draw();
  });
  wd.appendChild(input);
  el.inspectorFields.appendChild(wt);
  el.inspectorFields.appendChild(wd);

  if (geometric !== null && Math.abs(edge.weight - geometric) > 0.01) {
    const hint = document.createElement('dd');
    hint.className = 'hint';
    hint.textContent = '权重与几何距离不同（可能是刻意调整或数据遗留）';
    el.inspectorFields.appendChild(hint);
  }

  const dt = document.createElement('dt');
  dt.textContent = '操作';
  const dd = document.createElement('dd');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn danger';
  btn.textContent = '删除这条边';
  btn.addEventListener('click', () => deleteEdge(edge));
  dd.appendChild(btn);
  el.inspectorFields.appendChild(dt);
  el.inspectorFields.appendChild(dd);
}

function deleteEdge(edge) {
  const floorData = currentFloorData();
  if (!floorData) return;
  if (!window.confirm(`确定删除边 ${edge.node1} — ${edge.node2}？`)) return;
  const idx = floorData.edges.indexOf(edge);
  if (idx >= 0) floorData.edges.splice(idx, 1);
  state.stats.edges -= 1;
  state.selectedEdge = null;
  markDirty();
  renderStats();
  renderInspector();
  draw();
}

// 删除节点：连同本层边与跨层连接一起清掉，避免留下悬空边
function deleteNode(node) {
  const floorData = currentFloorData();
  if (!floorData) return;
  const relatedEdges = floorData.edges.filter((e) => e.node1 === node.id || e.node2 === node.id);
  const relatedVertical = ((state.map && state.map.vertical_connections) || []).filter(
    (v) => v.from === node.id || v.to === node.id
  );

  const parts = [`节点 ${node.id}`];
  if (relatedEdges.length) parts.push(`本层 ${relatedEdges.length} 条边`);
  if (relatedVertical.length) parts.push(`跨层 ${relatedVertical.length} 条连接`);
  if (!window.confirm(`确定删除${parts.join('、')}？`)) return;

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
  renderStats();
  renderInspector();
  draw();
}

function selectNode(node) {
  state.selection = node ? { kind: 'node', id: node.id } : null;
  if (node) state.selectedEdge = null;
  renderInspector();
  draw();
}

// 选中边：清掉节点选中，两者互斥，属性面板只展示一个对象
function selectEdge(index) {
  state.selectedEdge = index;
  if (index !== null) state.selection = null;
  renderInspector();
  draw();
}

// 点击优先级：节点 > 边 > 空白
function selectAt(clientX, clientY) {
  const node = nodeAt(clientX, clientY);
  if (node) {
    selectNode(node);
    return;
  }
  const idx = edgeAt(clientX, clientY);
  selectEdge(idx >= 0 ? idx : null);
}

// 欧氏距离取两位小数，与地图 JSON 里既有权重的精度一致
function edgeWeightOf(a, b) {
  return Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 100) / 100;
}

function findEdge(floorData, id1, id2) {
  return floorData.edges.find(
    (e) => (e.node1 === id1 && e.node2 === id2) || (e.node1 === id2 && e.node2 === id1)
  );
}

// Shift 连边：第一次记录起点，第二次落边；同一个点再点一次则取消
function startOrFinishLink(node) {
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
  if (findEdge(floorData, fromId, node.id)) {
    window.alert(`${fromId} 与 ${node.id} 之间已有边`);
    draw();
    return;
  }

  const a = floorData.nodes.find((n) => n.id === fromId);
  const b = node;
  if (!a || !b) {
    draw();
    return;
  }

  const weight = edgeWeightOf(a, b);
  floorData.edges.push({ node1: fromId, node2: node.id, weight });
  state.stats.edges += 1;
  markDirty();
  renderStats();
  renderInspector();
  draw();
}

// 切换楼层：清空选中与连边起点，重新适配视图并载入底图
function switchFloor(floor) {
  if (floor === state.currentFloor) return;
  state.currentFloor = floor;
  state.selection = null;
  state.linkFrom = null;
  renderInspector();
  renderFloorTabs();
  renderStats();
  resizeCanvas();
  fitView();
  loadFloorImage(floor);
  draw();
}

// 跨层连接面板：两端只能选电梯节点，与既有数据的构成保持一致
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
    opt.textContent = `F${it.floor} · ${it.id}`;
    if (it.id === selectedId) opt.selected = true;
    sel.appendChild(opt);
  }
}

function renderVerticalPanel() {
  const links = (state.map && state.map.vertical_connections) || [];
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
    span.textContent = `${link.from} → ${link.to}（${link.weight}）`;
    li.appendChild(span);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'vdel';
    del.textContent = '×';
    del.title = '删除这条跨层连接';
    del.addEventListener('click', () => deleteVertical(i));
    li.appendChild(del);

    el.verticalList.appendChild(li);
  }
}

function addVertical() {
  const links = (state.map && state.map.vertical_connections) || [];
  const from = el.verticalFrom.value;
  const to = el.verticalTo.value;
  const weight = Number(el.verticalWeight.value);

  if (!from || !to) {
    window.alert('两端都要选电梯节点');
    return;
  }
  if (from === to) {
    window.alert('两端不能是同一个节点');
    return;
  }
  if (!Number.isFinite(weight) || weight <= 0) {
    window.alert('权重必须是正数');
    return;
  }
  const dup = links.find(
    (v) => (v.from === from && v.to === to) || (v.from === to && v.to === from)
  );
  if (dup) {
    window.alert('这两个节点之间已有跨层连接');
    return;
  }

  links.push({ from, to, weight: Math.round(weight * 100) / 100 });
  state.stats.edges += 1;
  markDirty();
  renderStats();
  renderVerticalPanel();
  draw();
}

function deleteVertical(index) {
  const links = (state.map && state.map.vertical_connections) || [];
  const link = links[index];
  if (!link) return;
  if (!window.confirm(`确定删除跨层连接 ${link.from} → ${link.to}？`)) return;
  links.splice(index, 1);
  state.stats.edges -= 1;
  markDirty();
  renderStats();
  renderVerticalPanel();
  draw();
}

// 保存：确认 → 提交 → 备份信息回显；失败时保留 dirty 状态以便重试
async function saveNow() {
  if (!state.dirty) {
    window.alert('没有需要保存的改动');
    return;
  }
  if (!window.confirm('确定写回 backend/building_E_simplified_map.json？写前会自动备份。')) return;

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
    el.saveBtn.textContent = '保存';
  }
}

// 把 gen_map 与完整性校验的结果贴在画布上，失败项一眼可见
function showChecks(result) {
  const c = result.checks || {};
  const gen = c.genMap || { ok: false, output: '未执行' };
  const integ = c.integrity || { ok: false, output: '未执行' };

  const lines = [
    `备份：${result.backup}`,
    `节点 ${result.before.nodes} → ${result.after.nodes}，边 ${result.before.edges} → ${result.after.edges}`,
    '',
    `[gen_map] ${gen.ok ? '通过' : gen.skipped ? '跳过' : '失败'}`,
    gen.output || '',
    '',
    `[完整性校验] ${integ.ok ? '通过' : integ.skipped ? '跳过' : '失败'}`,
    integ.output || ''
  ];

  const allOk = gen.ok && integ.ok;
  el.checkTitle.textContent = allOk ? '已保存，同步与校验通过' : '已保存，但有检查未通过';
  el.checkBody.textContent = lines.join('\n');
  el.checkBanner.classList.toggle('bad', !allOk);
  el.checkBanner.classList.remove('hidden');
}

function setEmptyText(text) {
  el.canvasEmpty.textContent = text;
  el.canvasEmpty.classList.toggle('hidden', !text);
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
  setEmptyText('');
  el.saveBtn.disabled = false;
}

window.addEventListener('resize', () => {
  resizeCanvas();
});

bindCanvasEvents();

el.verticalAdd.addEventListener('click', addVertical);
el.saveBtn.addEventListener('click', saveNow);
el.checkClose.addEventListener('click', () => el.checkBanner.classList.add('hidden'));

window.addEventListener('keydown', (e) => {
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if (e.key === 'Escape') {
    selectNode(null);
    return;
  }
  if (e.key === 'n' || e.key === 'N') {
    if (!state.cursor) {
      window.alert('请先把鼠标移到画布上，再按 N 新建节点');
      return;
    }
    e.preventDefault();
    const p = toWorld(state.cursor.x, state.cursor.y);
    createNodeAt(p.x, p.y);
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    const node = selectedNode();
    if (!node) return;
    e.preventDefault();
    deleteNode(node);
  }
});

for (const box of [el.showNodes, el.showEdges, el.showLabels, el.showWeights]) {
  box.addEventListener('change', draw);
}

loadAll().catch((err) => {
  setEmptyText('加载失败：' + (err && err.message));
  el.stats.textContent = '加载失败';
});
