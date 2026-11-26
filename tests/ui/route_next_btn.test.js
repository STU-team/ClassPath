'use strict';

/**
 * 路线页浮在地图上的按钮必须是 cover-view。
 *
 * 用法：
 *   node tests/ui/route_next_btn.test.js
 *
 * 为什么要有这一项：
 * canvas 是原生组件，开发者工具里它始终压在页面所有 view 之上——z-index
 * 对它无效，因为原生组件不参与普通层的层叠。路线页的「去下一个教室」是
 * 贴底浮起来的，用 view 写就会在模拟器里被画布盖住（真机反而正常，
 * 因为 2d 画布走同层渲染），这种「只在工具里坏」的现象很容易被当成
 * 样式问题反复调 z-index。这里钉住：要浮在画布上的按钮得用 cover-view。
 *
 * 只做静态检查，实际遮挡要两边各看一次。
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

const wxml = read('miniprogram/pages/route/route.wxml');
const wxss = read('miniprogram/pages/route/route.wxss');

console.log('\n路线页：浮在画布上的按钮用 cover-view');

check('「去下一个教室」用 cover-view，不是 view', () => {
  assert.ok(wxml.includes('<cover-view'), '路线页没有 cover-view，按钮会被 canvas 盖住');
  assert.ok(
    /<cover-view[\s\S]{0,400}?class="next-btn"/.test(wxml),
    'next-btn 应当是 cover-view；用 view 的话在开发者工具里会被原生画布压住'
  );
  assert.ok(
    !/<view[^>]*class="next-btn"/.test(wxml),
    '还有一处用 view 写的 next-btn，两处会不一致'
  );
});

check('按钮在打开大图时收起', () => {
  // 大图是 page-container 盖出来的一层暗色遮罩，cover-view 会浮在它上面
  const m = /wx:if="\{\{state === 'ready' && nextRoom && !zoomOpen\}\}"/.test(wxml);
  assert.ok(m, 'next-btn 的显隐条件要带上 !zoomOpen，否则放大时按钮浮在遮罩上');
});

check('样式只用 cover-view 支持的属性', () => {
  const body = /\.next-btn\s*\{([^}]*)\}/.exec(wxss);
  assert.ok(body, 'route.wxss 里找不到 .next-btn');
  const css = body[1];
  // cover-view 不支持 box-shadow / 单边 border / background-image
  assert.ok(!/box-shadow/.test(css), 'cover-view 不支持 box-shadow，要换成描边或纯色');
  assert.ok(!/background-image/.test(css), 'cover-view 不支持 background-image');
  assert.ok(/background-color/.test(css), '背景要写 background-color（cover-view 不支持简写里的渐变）');
});

console.log('');
if (failures.length) {
  console.log(`失败 ${failures.length} 项，通过 ${passed} 项`);
  process.exit(1);
}
console.log(`通过 ${passed} 项`);
