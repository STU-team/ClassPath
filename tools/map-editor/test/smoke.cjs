// 用桩 DOM 跑一遍 editor.js，抓运行时错误（不校验视觉效果）
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const file = process.argv[2];
const code = fs.readFileSync(file, 'utf8');

const calls = [];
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

const canvas = {
  width: 0, height: 0, style: {},
  getContext: () => makeCtx(),
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 600 }),
  addEventListener: () => {},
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
  window: { addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); }, devicePixelRatio: 2 },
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
vm.runInContext(code, sandbox, { filename: file });

// 等 fetch 回调链跑完
setTimeout(() => {
  const ctxNames = new Set(calls);
  const need = ['arc','fill','stroke','moveTo','lineTo','drawImage','fillText','strokeRect','setLineDash'];
  const missing = need.filter((n) => !ctxNames.has(n));
  if (missing.length) {
    console.error('未调用的绘制方法：', missing.join(', '));
    process.exit(1);
  }
  console.log('绘制调用次数', calls.length);
  console.log('stats 文本：', boxes.stats.textContent);
  console.log('楼层页签数：', boxes.floorTabs.children.length);
  console.log('烟测通过');
}, 100);
