// 用桩 DOM 跑一遍 editor.js，确保界面逻辑不断（不校验视觉效果）。
//
// 用法：
//   node tools/map-editor/test/smoke.cjs [editor.js 路径]
//
// 覆盖：首屏渲染、工具切换、加点、连线、点选、拖动、改类型、删点连带删线、
// 选边改权重与删边、电梯连接增删、体检面板、保存链路、快捷键、帮助弹层。

'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');

const file = process.argv[2] || path.join(__dirname, '..', 'public', 'editor.js');
const publicDir = path.dirname(file);
const code = fs.readFileSync(file, 'utf8');
const validateCode = fs.readFileSync(path.join(publicDir, 'validate.js'), 'utf8');

const failures = [];
function expect(cond, msg) {
  if (!cond) failures.push(msg);
}

const calls = [];
const alerts = [];
const saveCalls = [];
let promptAnswer = null;
let confirmAnswer = true;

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

// ---------- 桩元素 ----------
function mkEl(id) {
  const self = {
    id, checked: true, textContent: '', className: '', disabled: false,
    value: '', title: '', type: 'text', dataset: {},
    style: {}, children: [], listeners: {}, _html: '',
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(n, f) { (this.listeners[n] = this.listeners[n] || []).push(f); },
    fire(n, ev) { for (const f of this.listeners[n] || []) f(ev || { target: this }); },
    classList: {
      _set: new Set(),
      toggle(cls, on) {
        if (on === false) this._set.delete(cls);
        else if (on === true) this._set.add(cls);
        else if (this._set.has(cls)) this._set.delete(cls);
        else this._set.add(cls);
      },
      add(cls) { this._set.add(cls); },
      remove(...cls) { for (const c of cls) this._set.delete(c); },
      contains(cls) { return this._set.has(cls); },
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 600 }),
  };
  Object.defineProperty(self, 'innerHTML', {
    get() { return self._html; },
    set(v) { self._html = v; if (v === '') self.children.length = 0; },
  });
  return self;
}

const boxes = {};
const ids = [
  'floorTabs', 'stats', 'saveBtn', 'helpBtn', 'helpMask', 'helpClose', 'helpOk',
  'board', 'canvasEmpty', 'toolTip',
  'showNodes', 'showEdges', 'showLabels', 'showWeights',
  'verticalFrom', 'verticalTo', 'verticalWeight', 'verticalAdd', 'verticalList', 'verticalCount',
  'issueList', 'issueCount', 'issueHint',
  'inspectorEmpty', 'inspectorBody',
  'checkBanner', 'checkTitle', 'checkList', 'checkBody', 'checkClose',
];
for (const id of ids) boxes[id] = mkEl(id);
boxes.verticalWeight.value = '10';
boxes.saveBtn.disabled = true;
boxes.helpMask.classList.add('hidden');

// 画布：单独记录事件，便于模拟鼠标
const canvasListeners = {};
const canvas = boxes.board;
canvas.width = 0;
canvas.height = 0;
canvas.getContext = () => makeCtx();
canvas.addEventListener = (n, f) => { (canvasListeners[n] = canvasListeners[n] || []).push(f); };
canvas.fire = (n, ev) => { for (const f of canvasListeners[n] || []) f(ev); };

const canvasWrap = mkEl('canvas-wrap');
const toolButtons = ['select', 'add', 'link'].map((m) => {
  const b = mkEl('tool-' + m);
  b.dataset = { mode: m };
  return b;
});

// ---------- 沙箱 ----------
const listeners = {};
const win = {
  addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); },
  devicePixelRatio: 2,
  prompt: () => promptAnswer,
  alert: (m) => { alerts.push(m); },
  confirm: () => confirmAnswer,
};

// 两层的最小夹具：一层带教室/走廊/入口/电梯，二层放一台电梯
const fixtureFloors = () => ([
  { floor: 1, nodes: [
      { id: '101', x: 100, y: 200, type: 'classroom' },
      { id: '1N1', x: 300, y: 400, type: 'corridor' },
      { id: 'entrance_north', x: 600, y: 100, type: 'entrance' },
      { id: 'North_elevator_1F_left', x: 400, y: 400, type: 'elevator' },
    ],
    edges: [{ node1: '101', node2: '1N1', weight: 200 }] },
  { floor: 2, nodes: [
      { id: '201', x: 150, y: 250, type: 'classroom' },
      { id: 'North_elevator_2F_left', x: 400, y: 400, type: 'elevator' },
    ],
    edges: [] },
]);

const sandbox = {
  console, Math, JSON, Set, Map, Number, String, Object, Array, Error, Promise, Date,
  document: {
    getElementById: (id) => boxes[id] || mkEl(id),
    createElement: (t) => mkEl(t),
    querySelector: (sel) => (sel === '.canvas-wrap' ? canvasWrap : mkEl(sel)),
    querySelectorAll: (sel) => (sel === '.tool' ? toolButtons : []),
    addEventListener() {},
  },
  window: win,
  Image: function () {
    const self = this;
    this.onload = null;
    this.onerror = null;
    this.width = 2480;
    this.height = 1777;
    Object.defineProperty(this, 'src', {
      set() { setTimeout(() => self.onload && self.onload(), 0); },
      get() { return ''; },
    });
  },
  fetch: async (u) => {
    if (u === '/api/floors') {
      return { json: async () => ({ ok: true, floors: [
        { floor: 1, width: 2480, height: 1777, image: '/floors/floor_1.png' },
        { floor: 2, width: 2480, height: 1705, image: '/floors/floor_2.png' },
      ] }) };
    }
    if (u === '/api/map') {
      return { json: async () => ({
        ok: true,
        stats: { nodes: 6, edges: 1 },
        map: {
          building: '教学楼',
          floors: fixtureFloors(),
          vertical_connections: [
            { from: 'North_elevator_1F_left', to: 'North_elevator_2F_left', weight: 10 },
          ],
        },
      }) };
    }
    if (u === '/api/save') {
      saveCalls.push(1);
      return { json: async () => ({
        ok: true,
        backup: '.map-backups/x.json',
        before: { nodes: 6, edges: 1 },
        after: { nodes: 7, edges: 2 },
        checks: {
          genMap: { ok: true, output: '已生成 map.js' },
          integrity: { ok: false, output: '4.4 连通性 FAIL' },
        },
      }) };
    }
    throw new Error('unexpected url ' + u);
  },
  requestAnimationFrame: (f) => f(0),
};

sandbox.self = win;
win.self = win;
sandbox.globalThis = sandbox;

vm.createContext(sandbox);
vm.runInContext(validateCode + '\n' + code + '\n;globalThis.__state = state;', sandbox, {
  filename: file,
});

// ---------- 助手 ----------
const S = () => sandbox.__state;
const floor1 = () => S().map.floors[0];
function nodeById(id) {
  for (const f of S().map.floors) {
    const n = f.nodes.find((x) => x.id === id);
    if (n) return n;
  }
  return null;
}
const hit = (wx, wy) => ({
  button: 0,
  clientX: S().view.tx + wx * S().view.scale,
  clientY: S().view.ty + wy * S().view.scale,
});
function clickAt(wx, wy) {
  const ev = hit(wx, wy);
  canvas.fire('mousedown', ev);
  for (const f of listeners.mouseup || []) f(ev);
}
function clickNode(id) {
  const n = nodeById(id);
  clickAt(n.x, n.y);
}
function fireKey(key, target) {
  for (const f of listeners.keydown || []) {
    f({ key, target: target || { tagName: 'BODY' }, preventDefault() {} });
  }
}
const toolByMode = (m) => toolButtons.find((b) => b.dataset.mode === m);
// 属性面板里按行标签取值
function inspectorRows() {
  const out = {};
  for (const c of boxes.inspectorBody.children) {
    if (c.className !== 'row') continue;
    const label = c.children[0].textContent;
    const holder = c.children[1].children[0];
    out[label] = holder && holder.textContent !== '' ? holder.textContent : c.children[1].textContent;
  }
  return out;
}

setTimeout(async () => {
  // ---- 1. 首屏 ----
  const need = ['arc', 'fill', 'stroke', 'moveTo', 'lineTo', 'drawImage', 'fillText', 'strokeRect', 'setLineDash'];
  const drawn = new Set(calls);
  for (const n of need) expect(drawn.has(n), '未调用的绘制方法：' + n);
  expect(boxes.floorTabs.children.length === 2, '楼层页签数量不对');
  expect(boxes.verticalList.children.length === 1, '电梯连接列表未渲染');
  expect(boxes.saveBtn.disabled === false, '加载完成后保存按钮应可用');
  expect(toolByMode('select').classList.contains('on'), '默认应选中「选择」工具');
  console.log('首屏：页签 %d 个，电梯连接 %d 条，绘制调用 %d 次',
    boxes.floorTabs.children.length, boxes.verticalList.children.length, calls.length);

  // ---- 2. 加点 ----
  toolByMode('add').fire('click');
  expect(S().mode === 'add', '点「加一个点」未切换模式');
  expect(canvasWrap.classList.contains('mode-add'), '画布未加加点光标样式');
  expect(boxes.toolTip.textContent.includes('点一下'), '工具提示未更新');
  console.log('工具：', S().mode, '|', boxes.toolTip.textContent.slice(0, 18) + '…');

  promptAnswer = '1N99';
  clickAt(700, 500);
  const created = nodeById('1N99');
  expect(!!created, '加点失败');
  if (created) {
    expect(created.type === 'corridor', '新点默认应为走廊');
    expect(S().mode === 'select', '加点后应自动切回「选择」');
    expect(S().selection && S().selection.id === '1N99', '加点后应自动选中');
    console.log('加点：%s (%d, %d) %s', created.id, created.x, created.y, created.type);
  }

  toolByMode('add').fire('click');
  const beforeCount = floor1().nodes.length;
  promptAnswer = '101';
  clickAt(720, 520);
  expect(floor1().nodes.length === beforeCount, '重名不应加点');
  console.log('重名拦截：', alerts[alerts.length - 1]);

  toolByMode('add').fire('click');
  clickAt(100, 200);
  expect(floor1().nodes.length === beforeCount, '在已有点上加点不应新建');
  console.log('重叠拦截：', alerts[alerts.length - 1]);

  // ---- 3. 连线 ----
  toolByMode('link').fire('click');
  expect(canvasWrap.classList.contains('mode-link'), '画布未加连线光标样式');
  clickNode('1N1');
  expect(S().linkFrom === '1N1', '连线第一次点击应记录起点');
  expect(boxes.stats.textContent.includes('已选起点'), '状态栏未提示连边起点');
  clickNode('entrance_north');
  const link = floor1().edges.find(
    (e) => (e.node1 === '1N1' && e.node2 === 'entrance_north')
        || (e.node2 === '1N1' && e.node1 === 'entrance_north')
  );
  expect(!!link, '连线未生成');
  if (link) {
    const a = nodeById(link.node1);
    const b = nodeById(link.node2);
    const want = Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 100) / 100;
    expect(link.weight === want, '权重应为 ' + want + '，实际 ' + link.weight);
    console.log('连线：%s ↔ %s 权重 %s', link.node1, link.node2, link.weight);
  }

  clickNode('1N1');
  clickNode('entrance_north');
  expect(floor1().edges.length === 2, '重复连线不应新增');
  console.log('重复连线拦截：', alerts[alerts.length - 1]);

  toolByMode('link').fire('click');
  clickAt(800, 550);
  expect(alerts[alerts.length - 1].includes('圆点'), '连到空白处应提示去点圆点');

  // ---- 4. 选择与拖动 ----
  toolByMode('select').fire('click');
  clickNode('101');
  const rows = inspectorRows();
  expect(rows['名字'] === '101', '属性面板未显示 101，实际：' + JSON.stringify(rows));
  expect(rows['连着几条线'] === '1', '连线条数不对');
  expect(boxes.inspectorEmpty.style.display === 'none', '空态未隐藏');
  console.log('属性面板：', Object.entries(rows).map(([k, v]) => k + '=' + v).join(' '));

  const n101 = nodeById('101');
  const startX = n101.x;
  const start = hit(n101.x, n101.y);
  canvas.fire('mousedown', start);
  const moveEv = { clientX: start.clientX + 40, clientY: start.clientY + 20 };
  for (const f of listeners.mousemove || []) f(moveEv);
  for (const f of listeners.mouseup || []) f(moveEv);
  const wantX = startX + Math.round(40 / S().view.scale);
  expect(n101.x === wantX, '拖动后 x 应为 ' + wantX + '，实际 ' + n101.x);
  expect(S().dirty === true, '拖动后应标记有未保存改动');
  console.log('拖动：x %d → %d（缩放 %s）', startX, n101.x, S().view.scale.toFixed(3));

  clickAt(20, 560);
  expect(S().selection === null, '点空白未取消选中');
  expect(boxes.inspectorEmpty.style.display === '', '空态未恢复');

  // ---- 5. 改类型 ----
  clickNode('101');
  const pillsBox = boxes.inspectorBody.children
    .filter((c) => c.className === 'row')
    .map((c) => c.children[1].children[0])
    .find((x) => x && x.className === 'type-pills');
  expect(!!pillsBox, '属性面板没有类型药丸');
  if (pillsBox) {
    const elevatorPill = pillsBox.children.find((b) => b.dataset.type === 'elevator');
    expect(!!elevatorPill, '类型药丸里没有「电梯」');
    elevatorPill.fire('click');
    expect(nodeById('101').type === 'elevator', '改类型未写回');
    console.log('改类型：101 →', nodeById('101').type);
    // 改回教室，避免影响后续断言
    clickNode('101');
    const again = boxes.inspectorBody.children
      .filter((c) => c.className === 'row')
      .map((c) => c.children[1].children[0])
      .find((x) => x && x.className === 'type-pills');
    again.children.find((b) => b.dataset.type === 'classroom').fire('click');
  }

  // ---- 6. 删点连带删线 ----
  const edgesBefore = floor1().edges.length;
  clickNode('101');
  const actions = boxes.inspectorBody.children.filter((c) => c.className === 'actions')[0];
  expect(!!actions, '属性面板没有操作区');
  confirmAnswer = true;
  actions.children[0].fire('click');
  expect(!nodeById('101'), '删点后节点仍在');
  expect(floor1().edges.length === edgesBefore - 1,
    '删点应连带删线 ' + edgesBefore + ' -> ' + floor1().edges.length);
  expect(S().selection === null, '删点后应清空选中');
  console.log('删点：lines %d → %d', edgesBefore, floor1().edges.length);

  clickNode('entrance_north');
  const entranceActions = boxes.inspectorBody.children.filter((c) => c.className === 'actions')[0];
  expect(entranceActions.children[0].disabled === true, '入口的删除按钮应禁用');
  console.log('入口保护：删除按钮 disabled =', entranceActions.children[0].disabled);

  // ---- 7. 选边与改权重 ----
  const e0 = floor1().edges[0];
  const a0 = nodeById(e0.node1);
  const b0 = nodeById(e0.node2);
  clickAt((a0.x + b0.x) / 2, (a0.y + b0.y) / 2);
  expect(S().selectedEdge !== null, '点线中点应选中线');
  expect(S().selection === null, '选中线时应清空点选择');

  const weightRow = boxes.inspectorBody.children
    .filter((c) => c.className === 'row')
    .find((c) => c.children[0].textContent === '走这段的代价');
  expect(!!weightRow, '属性面板没有权重输入框');
  if (weightRow) {
    const input = weightRow.children[1].children[0];
    input.value = '123.45';
    input.fire('change');
    expect(floor1().edges[S().selectedEdge].weight === 123.45, '权重未写回');
    input.value = '-5';
    input.fire('change');
    expect(floor1().edges[S().selectedEdge].weight === 123.45, '非法权重不应写入');
    console.log('权重：写回 123.45，非法值被拒（%s）', alerts[alerts.length - 1]);
  }

  const edCount = floor1().edges.length;
  const delEdgeBtn = boxes.inspectorBody.children.filter((c) => c.className === 'actions')[0].children[0];
  delEdgeBtn.fire('click');
  expect(floor1().edges.length === edCount - 1, '删线后线数应减一');
  expect(S().selectedEdge === null, '删线后应清空选中');
  console.log('删线：%d → %d', edCount, floor1().edges.length);

  // ---- 8. 电梯连接 ----
  boxes.verticalFrom.value = 'North_elevator_1F_left';
  boxes.verticalTo.value = 'North_elevator_2F_left';
  boxes.verticalWeight.value = '10';
  boxes.verticalAdd.fire('click');
  expect(S().map.vertical_connections.length === 1, '重复电梯连接不应新增');
  expect(alerts[alerts.length - 1].includes('已经连着'), '重复电梯连接应提示');
  console.log('电梯连接：重复被拒（%s）', alerts[alerts.length - 1]);

  // ---- 9. 体检面板 ----
  const issues = boxes.issueList.children.map((c) => c.textContent);
  expect(boxes.issueCount.textContent === String(issues.length), '体检计数与列表不一致');
  console.log('体检：%d 条 %s', issues.length, issues[0] || '(无)');

  floor1().edges.push({ node1: '1N1', node2: 'ghost', weight: 5 });
  const n1 = nodeById('1N1');
  const g = hit(n1.x, n1.y);
  canvas.fire('mousedown', g);
  for (const f of listeners.mousemove || []) f({ clientX: g.clientX + 8, clientY: g.clientY });
  for (const f of listeners.mouseup || []) f({ clientX: g.clientX + 8, clientY: g.clientY });
  const issues2 = boxes.issueList.children.map((c) => c.textContent);
  expect(issues2.some((t) => t.includes('ghost')), '悬空边未出现在体检里');
  console.log('悬空边体检：', issues2.find((t) => t.includes('ghost')));

  // ---- 10. 保存链路 ----
  expect(S().dirty === true, '此前编辑应让 dirty 为真');
  confirmAnswer = true;
  boxes.saveBtn.fire('click');
  await new Promise((r) => setTimeout(r, 40));
  expect(saveCalls.length === 1, '保存按钮未发出请求');
  expect(S().dirty === false, '保存成功后应清除 dirty');
  expect(!boxes.checkBanner.classList.contains('hidden'), '检查横幅应显示');
  expect(boxes.checkBanner.classList.contains('bad'), '有检查失败时横幅应标红');
  expect(boxes.checkList.children.length === 2, '横幅应有两条检查项');
  console.log('保存横幅：', boxes.checkTitle.textContent);
  for (const li of boxes.checkList.children) {
    console.log('  ', li.children.map((x) => x.textContent).join(' '));
  }

  // ---- 11. 快捷键 ----
  fireKey('2');
  expect(S().mode === 'add', '按 2 应切到加点');
  fireKey('Escape');
  expect(S().mode === 'select', 'Esc 应退出加点回到选择');
  fireKey('3');
  clickNode('1N1');
  fireKey('Escape');
  expect(S().linkFrom === null, 'Esc 应取消连边起点');
  console.log('快捷键：1/2/3 切工具，Esc 逐层退出');

  // ---- 12. 帮助弹层 ----
  boxes.helpBtn.fire('click');
  expect(!boxes.helpMask.classList.contains('hidden'), '帮助未打开');
  boxes.helpOk.fire('click');
  expect(boxes.helpMask.classList.contains('hidden'), '帮助未关闭');
  console.log('帮助弹层：打开与关闭正常');

  if (failures.length) {
    console.error('\n烟测失败 %d 项：', failures.length);
    for (const f of failures) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('\n烟测通过');
}, 100);
