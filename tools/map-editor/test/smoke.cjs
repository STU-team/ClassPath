// 用桩 DOM 跑一遍 editor.js，抓运行时错误（不校验视觉效果）
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const file = process.argv[2];
const code = fs.readFileSync(file, 'utf8');

const calls = [];
const alerts = [];
let promptAnswer = null;
function makeCtx() {
  return new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return () => ({ width: 10 });
      return (...a) => { calls.push(String(k)); };
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

const canvasListeners = {};
const canvas = {
  width: 0, height: 0, style: {},
  getContext: () => makeCtx(),
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 600 }),
  addEventListener: (n, f) => { (canvasListeners[n] = canvasListeners[n] || []).push(f); },
  fire: (n, ev) => { for (const f of canvasListeners[n] || []) f(ev); },
};

const boxes = {};
function mkEl(id) {
  return {
    id, checked: true, textContent: '', className: '', innerHTML: '', disabled: false,
    style: {}, children: [],
    appendChild(c) { this.children.push(c); },
    addEventListener() {}, classList: { toggle() {} },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 600 }),
  };
}
for (const id of ['floorTabs','stats','saveBtn','canvasEmpty','inspectorEmpty','inspectorFields','showNodes','showEdges','showLabels','showWeights']) boxes[id] = mkEl(id);
boxes.board = canvas;

const listeners = {};
const sandbox = {
  console,
  Math, JSON, Set, Map, Number, String, Object, Array, Error, Promise, Date,
  document: { getElementById: (id) => boxes[id] || mkEl(id), createElement: (t) => mkEl(t), addEventListener() {} },
  window: {
    addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); },
    devicePixelRatio: 2,
    prompt: () => promptAnswer,
    alert: (m) => { alerts.push(m); },
  },
  Image: function () { const self = this; this.onload = null; this.onerror = null; this.width = 2480; this.height = 1777; Object.defineProperty(this, 'src', { set(v) { setTimeout(() => self.onload && self.onload(), 0); }, get() { return ''; } }); },
  fetch: async (u) => {
    if (u === '/api/floors') return { json: async () => ({ ok: true, floors: [{floor:1,width:2480,height:1777,image:'/floors/floor_1.png'},{floor:2,width:2480,height:1705,image:'/floors/floor_2.png'}] }) };
    if (u === '/api/map') return { json: async () => ({ ok: true, stats: { nodes: 619, edges: 653 }, map: {
      floors: [
        { floor: 1, nodes: [{id:'101',x:100,y:200,type:'classroom'},{id:'1N1',x:300,y:400,type:'corridor'},{id:'entrance_north',x:1089,y:280,type:'entrance'}],
          edges: [{node1:'101',node2:'1N1',weight:80},{node1:'1N1',node2:'missing',weight:5}] },
        { floor: 2, nodes: [{id:'201',x:150,y:250,type:'classroom'}], edges: [] }
      ],
      vertical_connections: [{from:'North_elevator_1F_left',to:'North_elevator_2F_left',weight:10}]
    } }) };
    throw new Error('unexpected url ' + u);
  },
  requestAnimationFrame: (f) => f(0),
};
sandbox.globalThis = sandbox;

vm.createContext(sandbox);
vm.runInContext(code + '\n;globalThis.__state = state;', sandbox, { filename: file });

// 等 fetch 回调链跑完
const failures = [];
function expect(cond, msg) {
  if (!cond) failures.push(msg);
}

setTimeout(() => {
  const ctxNames = new Set(calls);
  const need = ['arc','fill','stroke','moveTo','lineTo','drawImage','fillText','strokeRect','setLineDash'];
  for (const n of need) expect(ctxNames.has(n), '未调用的绘制方法：' + n);

  console.log('绘制调用次数', calls.length);
  console.log('stats 文本：', boxes.stats.textContent);
  console.log('楼层页签数：', boxes.floorTabs.children.length);

  // 点选节点：按 fitView 后的变换把图纸坐标换算成屏幕坐标
  const view = sandbox.__state.view;
  const hit = (wx, wy) => ({
    button: 0,
    clientX: view.tx + wx * view.scale,
    clientY: view.ty + wy * view.scale,
  });
  const click = (wx, wy) => {
    const ev = hit(wx, wy);
    canvas.fire('mousedown', ev);
    for (const f of listeners.mouseup || []) f(ev);
  };

  click(100, 200); // 101 教室
  const texts = boxes.inspectorFields.children.map((c) => c.textContent);
  expect(texts.includes('101'), '面板未显示选中节点 101，实际：' + texts.join('|'));
  expect(sandbox.__state.selection && sandbox.__state.selection.id === '101', 'selection 状态未更新');

  console.log('属性面板：', texts.join(' / '));

  // 拖动节点：从 101 位置拖 40 个屏幕像素，图纸坐标应随之变化并被标记为脏
  const node101 = sandbox.__state.map.floors[0].nodes.find((n) => n.id === '101');
  const startEv = hit(100, 200);
  canvas.fire('mousedown', startEv);
  const moveEv = { clientX: startEv.clientX + 40, clientY: startEv.clientY + 20 };
  for (const f of listeners.mousemove || []) f(moveEv);
  for (const f of listeners.mouseup || []) f(moveEv);
  const expectedDx = Math.round(40 / view.scale);
  expect(node101.x === 100 + expectedDx, `拖动后 x 应为 ${100 + expectedDx}，实际 ${node101.x}`);
  expect(sandbox.__state.dirty === true, '拖动后未标记 dirty');
  console.log('拖动后坐标：', node101.x, node101.y);

  // N 新建节点：光标停在 (500,300) 图纸坐标，输入一个新编号
  const fireKey = (key) => {
    for (const f of listeners.keydown || []) f({ key, target: { tagName: 'BODY' }, preventDefault() {} });
  };
  const cur = hit(500, 300);
  canvas.fire('mousemove', cur);
  promptAnswer = '1N999';
  fireKey('n');
  const created = sandbox.__state.map.floors[0].nodes.find((n) => n.id === '1N999');
  expect(!!created, 'N 键未创建节点');
  if (created) {
    expect(created.x === 500 && created.y === 300, `新节点坐标应为 (500,300)，实际 (${created.x},${created.y})`);
    expect(created.type === 'corridor', '新节点默认类型应为 corridor');
    expect(sandbox.__state.selection.id === '1N999', '新建后应自动选中新节点');
    console.log('新建节点：', created.id, created.x, created.y, created.type);
  }

  // 重名应被拒绝
  const before = sandbox.__state.map.floors[0].nodes.length;
  promptAnswer = '101';
  fireKey('n');
  expect(sandbox.__state.map.floors[0].nodes.length === before, '重名编号不应新增节点');
  expect(alerts.length > 0, '重名时应给出提示');
  console.log('重名拦截：', alerts[0]);

  // 点空白处应取消选中
  click(20, 560);
  expect(sandbox.__state.selection === null, '点空白处未取消选中');

  if (failures.length) {
    console.error('\n烟测失败：');
    for (const f of failures) console.error('  ' + f);
    process.exit(1);
  }
  console.log('烟测通过');
}, 100);
