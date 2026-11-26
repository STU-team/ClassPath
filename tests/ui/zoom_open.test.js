'use strict';

/**
 * 放大层打开时的初始视角：进图即放大 1.6 倍，而不是整图平铺。
 *
 * 用法：
 *   node tests/ui/zoom_open.test.js
 *
 * 为什么要有这一项：
 * 小卡片里整张楼层图（2480px 宽的底图缩进 300 多像素）太小，走廊和
 * 折线挤成一团，点开放大后仍然看不清楚。修法是进图先给一个放大比例。
 * 这个初始比例很容易在后续重绑画布（切层、浮层重进）时被改回 1，
 * 所以钉住：常量只有一个，重绑画布时必须用它。
 *
 * 只做静态检查，实际手感（放大后拖得动不动、双击能不能回全图）仍需模拟器点。
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures.push({ name, message: err.message });
    console.log(`  FAIL ${name}: ${err.message}`);
  }
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

const core = read('miniprogram/utils/routeCore.js');
const routeWxml = read('miniprogram/pages/route/route.wxml');
const whereWxml = read('miniprogram/pages/where/where.wxml');
const routeWxss = read('miniprogram/pages/route/route.wxss');

console.log('\n放大层进场即放大');

check('初始倍数是一个具名常量，值在可缩区间内', () => {
  const m = /const OPEN_ZOOM = ([\d.]+);/.exec(core);
  assert.ok(m, 'routeCore 里没有 OPEN_ZOOM 常量');
  const v = Number(m[1]);
  assert.ok(v > 1 && v < 5, `OPEN_ZOOM=${v} 应落在 1~5 之间，否则不是放大、或超出捏合上限`);
});

check('捏合范围用同一组常量，不写死数字', () => {
  assert.ok(core.includes('Math.min(ZOOM_MAX, Math.max(ZOOM_MIN,'), '捏合上下限应引用 ZOOM_MIN / ZOOM_MAX');
  assert.ok(!/Math\.min\(5, Math\.max\(1,/.test(core), '还有写死的 5 / 1，改了下限时容易漏');
});

check('绑画布时用居中视角，不再重置成 1 倍', () => {
  assert.ok(
    core.includes('routeView.centeredView(w, h, OPEN_ZOOM)'),
    '重绑放大画布时应调用 centeredView(w, h, OPEN_ZOOM)'
  );
  assert.ok(
    !/self\.viewScale = 1;/.test(core),
    '还有把 viewScale 直接写成 1 的地方，点开又回到整图平铺了'
  );
});

check('百分比初值跟着倍数走', () => {
  assert.ok(
    core.includes('Math.round(view.scale * 100)'),
    'zoomPercent 应按实际倍数给出，否则一进去就显示 100%'
  );
});

check('卡片与画布尺寸放大了，1.6 倍才有地方铺', () => {
  assert.ok(/\.zoom-card\s*\{[^}]*width:\s*92vw/.test(routeWxss), '卡片宽度应放大到 92vw');
  assert.ok(core.includes('win.windowHeight * 0.7'), '画布高度上限应放到 70% 屏高');
  assert.ok(core.includes('win.windowWidth * 0.92'), '量不到宽度时的兜底值也要跟卡片同宽');
});

check('画布高度按进场倍数铺满，不是按 1 倍', () => {
  // 八张楼层图都是横版，按 1 倍铺满只有二百多像素高，上下会空一大截。
  // 高度必须乘上 OPEN_ZOOM，1.6 倍进去才能纵向填满。
  assert.ok(
    /Math\.round\(fitH \* OPEN_ZOOM\)/.test(core),
    'stage 高度应写成 fitH * OPEN_ZOOM；写成 1.06 那种标注余量的话，弹窗还是矮的'
  );
  assert.ok(!/\* 1\.06/.test(core), '还留着按 1 倍算高度的 1.06 余量');
});

check('两页的放大层都提示「双击看全图」', () => {
  for (const [name, wxml] of [['去教室', routeWxml], ['去哪', whereWxml]]) {
    assert.ok(wxml.includes('双击看全图'), `${name}页提示文案没改，用户会以为双击回到放大状态`);
    assert.ok(wxml.includes('{{zoomPercent}}%'), `${name}页没有显示当前倍数`);
  }
});

check('两页都从 1 倍起才能双击复位，复位值仍是 1', () => {
  assert.ok(/resetZoomView\(\)[\s\S]{0,200}?this\.viewScale = 1;/.test(core), '双击复位应回到 1 倍整图');
});

console.log('');
if (failures.length) {
  console.log(`失败 ${failures.length} 项，通过 ${passed} 项`);
  process.exit(1);
}
console.log(`通过 ${passed} 项`);
