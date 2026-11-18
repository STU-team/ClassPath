// 地图编辑器前端：1-4 阶段只有骨架，负责加载数据与切换楼层，画布暂不绘制内容。
'use strict';

const state = {
  floors: [], // [{floor,width,height,image}]
  map: null, // 权威地图 JSON
  stats: { nodes: 0, edges: 0 },
  currentFloor: 1,
  selection: null // 后续阶段使用
};

const el = {
  floorTabs: document.getElementById('floorTabs'),
  stats: document.getElementById('stats'),
  saveBtn: document.getElementById('saveBtn'),
  canvas: document.getElementById('board'),
  canvasEmpty: document.getElementById('canvasEmpty'),
  inspectorEmpty: document.getElementById('inspectorEmpty'),
  inspectorFields: document.getElementById('inspectorFields')
};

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
  ctx.clearRect(0, 0, rect.width, rect.height);
}

function switchFloor(floor) {
  if (floor === state.currentFloor) return;
  state.currentFloor = floor;
  state.selection = null;
  renderFloorTabs();
  renderStats();
  resizeCanvas();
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
  setEmptyText('');
  el.saveBtn.disabled = false;
}

window.addEventListener('resize', () => {
  resizeCanvas();
});

loadAll().catch((err) => {
  setEmptyText('加载失败：' + (err && err.message));
  el.stats.textContent = '加载失败';
});
