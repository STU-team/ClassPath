// 用桩 DOM 跑一遍 editor.js，抓运行时错误（不校验视觉效果）
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const file = process.argv[2];
const code = fs.readFileSync(file, 'utf8');
// 页面里 validate.js 先于 editor.js 加载，这里按同样顺序拼起来跑
const validatePath = path.join(path.dirname(file), 'validate.js');
const validateCode = fs.existsSync(validatePath) ? fs.readFileSync(validatePath, 'utf8') : '';

const calls = [];
const alerts = [];
let promptAnswer = null;
let confirmAnswer = true;
const saveCalls = [];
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
  const self = {
    id, checked: true, textContent: '', className: '', disabled: false,
    style: {}, children: [], listeners: {}, _html: '',
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(n, f) { (this.listeners[n] = this.listeners[n] || []).push(f); },
    fire(n, ev) { for (const f of this.listeners[n] || []) f(ev || {}); },
    classList: {
      _set: new Set(),
      toggle(cls, on) { if (on === false) this._set.delete(cls); else if (on === true) this._set.add(cls); else if (this._set.has(cls)) this._set.delete(cls); else this._set.add(cls); },
      add(cls) { this._set.add(cls); },
      remove(cls) { this._set.delete(cls); },
      contains(cls) { return this._set.has(cls); },
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 600 }),
  };
  // innerHTML = '' 等价于清空子节点，属性面板每次重绘都靠它
  Object.defineProperty(self, 'innerHTML', {
    get() { return self._html; },
    set(v) { self._html = v; if (v === '') self.children.length = 0; },
  });
  return self;
}
for (const id of ['floorTabs','stats','saveBtn','canvasEmpty','inspectorEmpty','inspectorFields','showNodes','showEdges','showLabels','showWeights','verticalFrom','verticalTo','verticalWeight','verticalAdd','verticalList','verticalCount','checkBanner','checkTitle','checkBody','checkClose','issueList','issueCount','issueHint']) boxes[id] = mkEl(id);
boxes.verticalWeight.value = '10';
boxes.saveBtn.disabled = true;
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
    confirm: () => confirmAnswer,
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
    if (u === '/api/save') {
      saveCalls.push(1);
      return { json: async () => ({ ok: true, backup: '.map-backups/x.json',
        before: { nodes: 619, edges: 653 }, after: { nodes: 620, edges: 653 },
        checks: { genMap: { ok: true, output: '已生成 map.js' }, integrity: { ok: false, output: '4.4 连通性 FAIL' } } }) };
    }
    throw new Error('unexpected url ' + u);
  },
  requestAnimationFrame: (f) => f(0),
};
// 浏览器里 self === window，UMD 会把 MapValidate 挂到 window 上，这里照做
const win = sandbox.window;
sandbox.self = win;
win.self = win;
sandbox.globalThis = sandbox;

vm.createContext(sandbox);
// 页面里 validate.js 先于 editor.js 加载，这里按同样顺序拼起来跑
vm.runInContext(
  validateCode + '\n' + code + '\n;globalThis.__state = state;',
  sandbox,
  { filename: file }
);

// 等 fetch 回调链跑完
const failures = [];
function expect(cond, msg) {
  if (!cond) failures.push(msg);
}

setTimeout(async () => {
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

  // 改类型：选中 1N999 后把类型改成 elevator
  const pickField = (labelText) => {
    const kids = boxes.inspectorFields.children;
    for (let i = 0; i < kids.length - 1; i += 1) {
      if (kids[i].textContent === labelText) return kids[i + 1].children[0];
    }
    return null;
  };
  const typeSelect = pickField('类型');
  expect(!!typeSelect, '属性面板没有类型下拉');
  if (typeSelect) {
    typeSelect.value = 'elevator';
    typeSelect.fire('change');
    const n = sandbox.__state.map.floors[0].nodes.find((x) => x.id === '1N999');
    expect(n.type === 'elevator', '改类型未写回节点');
    console.log('改类型后：', n.type);
  }

  // 删除节点：1N999 没有连边，确认后应从本层移除
  confirmAnswer = true;
  const delBtn = pickField('操作');
  expect(!!delBtn, '属性面板没有删除按钮');
  if (delBtn) {
    delBtn.fire('click');
    const gone = !sandbox.__state.map.floors[0].nodes.find((x) => x.id === '1N999');
    expect(gone, '删除后节点仍在');
    expect(sandbox.__state.selection === null, '删除后应清空选中');
    console.log('删除后节点数：', sandbox.__state.map.floors[0].nodes.length);
  }

  // 删 101 应连带删掉它的边
  const edgesBefore = sandbox.__state.map.floors[0].edges.length;
  click(sandbox.__state.map.floors[0].nodes.find((x) => x.id === '101').x,
        sandbox.__state.map.floors[0].nodes.find((x) => x.id === '101').y);
  const del2 = pickField('操作');
  if (del2) {
    del2.fire('click');
    const edgesAfter = sandbox.__state.map.floors[0].edges.length;
    expect(edgesAfter === edgesBefore - 1, `删节点应连带删边 ${edgesBefore}->${edgesAfter}`);
    // 夹具里本就有一条指向 missing 的悬空边（用于验证告警），这里只查 101 是否还残留
    const left = sandbox.__state.map.floors[0].edges.filter(
      (e) => e.node1 === '101' || e.node2 === '101'
    );
    expect(left.length === 0, '删除节点后仍有指向它的边');
    console.log('连带删边：', edgesBefore, '->', edgesAfter);

  // Shift 连边：先点 1N1 设起点，再 Shift 点 entrance_north 落边
  const find = (id) => sandbox.__state.map.floors[0].nodes.find((n) => n.id === id);
  const shiftClick = (id) => {
    const n = find(id);
    const ev = { ...hit(n.x, n.y), shiftKey: true, button: 0 };
    canvas.fire('mousedown', ev);
    for (const f of listeners.mouseup || []) f(ev);
  };
  shiftClick('1N1');
  expect(sandbox.__state.linkFrom === '1N1', 'Shift 第一次点击应记录连边起点');
  shiftClick('entrance_north');
  const newEdge = sandbox.__state.map.floors[0].edges.find(
    (e) => (e.node1 === '1N1' && e.node2 === 'entrance_north') || (e.node2 === '1N1' && e.node1 === 'entrance_north')
  );
  expect(!!newEdge, 'Shift 第二次点击应建立边');
  if (newEdge) {
    const a = find(newEdge.node1);
    const b = find(newEdge.node2);
    const expectW = Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 100) / 100;
    expect(newEdge.weight === expectW, `权重应为 ${expectW}，实际 ${newEdge.weight}`);
    console.log('新建边：', newEdge.node1, newEdge.node2, 'weight', newEdge.weight);
  }

  // 重复连边应被拒绝
  const edgeCount = sandbox.__state.map.floors[0].edges.length;
  shiftClick('1N1');
  shiftClick('entrance_north');
  expect(sandbox.__state.map.floors[0].edges.length === edgeCount, '重复连边不应新增边');
  console.log('重复连边拦截：', alerts[alerts.length - 1]);

  // 点选边：取 1N1—entrance_north 的中点去点，应选中该边
  const find2 = (id) => sandbox.__state.map.floors[0].nodes.find((n) => n.id === id);
  const a1 = find2('1N1');
  const b1 = find2('entrance_north');
  const midX = (a1.x + b1.x) / 2;
  const midY = (a1.y + b1.y) / 2;
  const midEv = { ...hit(midX, midY), button: 0 };
  canvas.fire('mousedown', midEv);
  for (const f of listeners.mouseup || []) f(midEv);
  expect(sandbox.__state.selectedEdge !== null, '点边中点应选中边');
  expect(sandbox.__state.selection === null, '选中边时应清空节点选中');
  const edgeTexts = boxes.inspectorFields.children.map((c) => c.textContent).join('|');
  expect(edgeTexts.includes('1N1 — entrance_north'), '边属性面板未显示两端：' + edgeTexts);
  console.log('边属性：', edgeTexts);

  // 改权重
  const wInput = boxes.inspectorFields.children
    .filter((c) => c.children && c.children.length && c.children[0].type === 'number')[0]
    .children[0];
  wInput.value = '123.45';
  wInput.fire('change');
  const selEdge = sandbox.__state.map.floors[0].edges[sandbox.__state.selectedEdge];
  expect(selEdge.weight === 123.45, `权重应写回 123.45，实际 ${selEdge.weight}`);
  console.log('改权重后：', selEdge.weight);

  // 非法权重应被拒绝并还原
  wInput.value = '-5';
  wInput.fire('change');
  expect(selEdge.weight === 123.45, '非法权重不应写入');
  console.log('非法权重拦截：', alerts[alerts.length - 1]);

  // 删边
  const edCount = sandbox.__state.map.floors[0].edges.length;
  const delEdgeBtn = boxes.inspectorFields.children
    .filter((c) => c.children && c.children.length && c.children[0].textContent === '删除这条边')[0]
    .children[0];
  confirmAnswer = true;
  delEdgeBtn.fire('click');
  expect(sandbox.__state.map.floors[0].edges.length === edCount - 1, '删边后边数应减一');
  expect(sandbox.__state.selectedEdge === null, '删边后应清空选中');
  console.log('删边：', edCount, '->', sandbox.__state.map.floors[0].edges.length);

  // 跨层连接面板：夹具里没有任何电梯节点，先造两个再验证增删
  const f1 = sandbox.__state.map.floors[0].nodes;
  f1.push({ id: 'North_elevator_1F_left', x: 400, y: 400, type: 'elevator' });
  f1.push({ id: 'North_elevator_2F_left', x: 400, y: 400, type: 'elevator' });
  sandbox.__state.map.floors[1].nodes.push({ id: 'North_elevator_2F_left', x: 400, y: 400, type: 'elevator' });
  // 重新渲染面板，让下拉里出现电梯节点
  boxes.verticalFrom.value = 'North_elevator_1F_left';
  boxes.verticalTo.value = 'North_elevator_2F_left';
  boxes.verticalWeight.value = '10';
  boxes.verticalAdd.fire('click');
  const vLinks = sandbox.__state.map.vertical_connections;
  expect(vLinks.length === 1, `添加跨层连接后应为 1 条，实际 ${vLinks.length}`);
  console.log('跨层连接：', JSON.stringify(vLinks));

  // 重复添加应被拒绝
  boxes.verticalAdd.fire('click');
  expect(vLinks.length === 1, '重复跨层连接不应新增');
  console.log('重复跨层拦截：', alerts[alerts.length - 1]);

  // 删除
  confirmAnswer = true;
  const vDel = boxes.verticalList.children[0].children[1];
  vDel.fire('click');
  expect(sandbox.__state.map.vertical_connections.length === 0, '删除跨层连接后应为 0');
  }

  // 点空白处应取消选中
  click(20, 560);
  expect(sandbox.__state.selection === null, '点空白处未取消选中');

  // 保存链路：dirty 时点保存应提交并显示校验横幅
  expect(sandbox.__state.dirty === true, '此前编辑应让 dirty 为真');
  boxes.saveBtn.fire('click');
  await new Promise((r) => setTimeout(r, 30));
  expect(saveCalls.length === 1, '保存按钮未发出请求');
  expect(sandbox.__state.dirty === false, '保存成功后应清除 dirty');
  expect(!boxes.checkBanner.classList.contains('hidden'), '校验横幅应显示');
  expect(boxes.checkBanner.classList.contains('bad'), '有检查失败时横幅应标红');
  console.log('校验横幅：', boxes.checkTitle.textContent);

  // 数据体检面板：删掉 1N1—entrance_north 后两者若无其它连接应报孤立节点
  const issues1 = boxes.issueList.children.map((c) => c.textContent);
  console.log('体检条目：', issues1.length, issues1[0] || '');
  expect(boxes.issueCount.textContent === String(issues1.length), '体检计数与列表不一致');

  // 造一个悬空边，应出现在体检里（错误级，会阻止保存）
  sandbox.__state.map.floors[0].edges.push({ node1: '1N1', node2: 'ghost', weight: 5 });
  promptAnswer = 'x';
  // 触发一次 markDirty：改个权重最省事
  sandbox.__state.map.floors[0].edges[0].weight += 1;
  sandbox.__state.dirty = false;
  canvas.fire('mousemove', hit(300, 400));
  const n1 = sandbox.__state.map.floors[0].nodes.find((x) => x.id === '1N1');
  canvas.fire('mousedown', { ...hit(n1.x, n1.y), button: 0 });
  for (const f of listeners.mousemove || []) f({ clientX: hit(n1.x, n1.y).clientX + 10, clientY: hit(n1.x, n1.y).clientY });
  for (const f of listeners.mouseup || []) f({ clientX: hit(n1.x, n1.y).clientX + 10, clientY: hit(n1.x, n1.y).clientY });
  const issues2 = boxes.issueList.children.map((c) => c.textContent);
  const hasGhost = issues2.some((t) => t.includes('ghost'));
  expect(hasGhost, '悬空边未出现在体检里：' + issues2.join(' | '));
  console.log('悬空边体检：', issues2.find((t) => t.includes('ghost')));
  console.log(boxes.checkBody.textContent.split('\n')[0]);

  if (failures.length) {
    console.error('\n烟测失败：');
    for (const f of failures) console.error('  ' + f);
    process.exit(1);
  }
  console.log('烟测通过');
}, 100);
