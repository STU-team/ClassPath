'use strict';

/**
 * 课表首页课程块的手势约定：单击直接进路线页，长按才弹详情面板。
 *
 * 用法：
 *   node tests/ui/home_gesture.test.js
 *
 * 为什么要有这一项：
 * 这两个手势在 2026-11 对调过一次（原来单击弹面板、长按跳路线页）。
 * 对调只改了 index.js 里两个函数体，wxml 的绑定名没动，肉眼看 diff
 * 很容易以为「单击仍然是弹面板」。这里钉住约定，避免再被改回去。
 *
 * 只做静态检查：查 wxml 的绑定名与 js 里函数体的行为。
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

// 按大括号配对取出方法体，够处理 index.js 这一层缩进
function methodBody(source, name) {
  const re = new RegExp('^\\s*' + name + '\\s*\\([^)]*\\)\\s*\\{', 'm');
  const m = re.exec(source);
  if (!m) {
    return null;
  }
  let i = m.index + m[0].length;
  let depth = 1;
  while (i < source.length && depth > 0) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    i += 1;
  }
  return source.slice(m.index, i);
}

const js = read('miniprogram/pages/index/index.js');
const wxml = read('miniprogram/pages/index/index.wxml');

console.log('\n课表首页：单击进路线，长按弹详情');

check('课程块同时绑了 tap 与 longpress', () => {
  // 今日列表与周网格两处课程块，都要有这两个绑定
  const taps = wxml.match(/bindtap="onTapCourse"/g) || [];
  const longs = wxml.match(/bindlongpress="onLongPressCourse"/g) || [];
  assert.strictEqual(taps.length, 2, '应有两处课程块绑 bindtap="onTapCourse"，实际 ' + taps.length);
  assert.strictEqual(longs.length, 2, '应有两处课程块绑 bindlongpress，实际 ' + longs.length);
});

check('单击 onTapCourse 直接跳路线页', () => {
  const body = methodBody(js, 'onTapCourse');
  assert.ok(body, 'index.js 里找不到 onTapCourse');
  assert.ok(
    body.includes("wx.navigateTo({ url: '/pages/route/route?id='"),
    'onTapCourse 应跳 /pages/route/route?id=…'
  );
});

check('单击不再弹详情面板', () => {
  const body = methodBody(js, 'onTapCourse');
  assert.ok(!body.includes('sheetVisible: true'), 'onTapCourse 不应再打开 sheetVisible');
  assert.ok(!body.includes('setTabBarHidden(true)'), 'onTapCourse 不弹面板，也就不必藏 tabBar');
});

check('长按 onLongPressCourse 弹详情面板', () => {
  const body = methodBody(js, 'onLongPressCourse');
  assert.ok(body, 'index.js 里找不到 onLongPressCourse');
  assert.ok(body.includes('sheetVisible: true'), '长按应打开详情面板');
  assert.ok(body.includes('setTabBarHidden(true)'), '弹出贴底面板时要藏 tabBar，否则底部被盖住');
});

check('长按不再直接跳页', () => {
  const body = methodBody(js, 'onLongPressCourse');
  assert.ok(!body.includes('navigateTo'), '长按只弹面板，跳页交给面板里的「去教室」');
});

check('面板里仍保留去教室入口', () => {
  assert.ok(js.includes('sheetRoute()'), '详情面板的「去教室」按钮还应存在');
  assert.ok(wxml.includes('bindtap="sheetRoute"'), 'wxml 里「去教室」按钮的绑定不见了');
});

console.log('');
if (failures.length) {
  console.log(`失败 ${failures.length} 项，通过 ${passed} 项`);
  process.exit(1);
}
console.log(`通过 ${passed} 项`);
