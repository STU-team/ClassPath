// 地图编辑器前端：1-5 阶段负责底图渲染与楼层切换，节点与边尚未绘制。
'use strict';

const state = {
  floors: [], // [{floor,width,height,image}]
  map: null, // 权威地图 JSON
  stats: { nodes: 0, edges: 0 },
  currentFloor: 1,
  selection: null, // 后续阶段使用
  view: { scale: 1, tx: 0, ty: 0 }, // 图纸像素 → 屏幕像素
  image: null, // 当前楼层底图（HTMLImageElement）
  imageLoading: false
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
  showWeights: document.getElementById('showWeights')
};

// 节点按类型取色：与地图语义对应，一眼能分清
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
  el.stats.textContent = `节点 ${state.stats.nodes} · 边 ${state.stats.edges} · 本层 ${dim}`;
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

  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  el.canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    el.canvas.style.cursor = 'grabbing';
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    state.view.tx += e.clientX - lastX;
    state.view.ty += e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    draw();
  });

  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    el.canvas.style.cursor = '';
  });

  el.canvas.addEventListener('dblclick', () => {
    fitView();
    draw();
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

  drawNodes();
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
    ctx.beginPath();
    ctx.arc(x, y, style.radius, 0, Math.PI * 2);
    ctx.fillStyle = style.fill;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = style.stroke;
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

function switchFloor(floor) {
  if (floor === state.currentFloor) return;
  state.currentFloor = floor;
  state.selection = null;
  renderFloorTabs();
  renderStats();
  resizeCanvas();
  fitView();
  loadFloorImage(floor);
  draw();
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
  setEmptyText('');
  el.saveBtn.disabled = false;
}

window.addEventListener('resize', () => {
  resizeCanvas();
});

bindCanvasEvents();

for (const box of [el.showNodes, el.showEdges, el.showLabels, el.showWeights]) {
  box.addEventListener('change', draw);
}

loadAll().catch((err) => {
  setEmptyText('加载失败：' + (err && err.message));
  el.stats.textContent = '加载失败';
});
