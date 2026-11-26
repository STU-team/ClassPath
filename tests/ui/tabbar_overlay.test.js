'use strict';

/**
 * 页面浮层与 tabBar 的层级检查。
 *
 * 用法：
 *   node tests/ui/tabbar_overlay.test.js
 *
 * 为什么要有这一项：
 * 自定义 tabBar 在页面栈之外，页面里的 z-index 压不过它。任何 tab 页
 * 弹出贴底浮层（滚筒面板、放大遮罩）时，浮层底部都会被 tabBar 盖住——
 * 设置页的「确定」按钮就这么被挡过。这不是样式能修的，必须在浮层开合时
 * 调用 setTabBarHidden()。
 *
 * 这个测试只做静态检查：打开浮层的函数里有没有调用 setTabBarHidden。
 * 它查不出「藏了但位置还是偏」这类视觉问题，真正的保证仍是模拟器里点一遍。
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

const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'miniprogram', 'app.json'), 'utf8'));
const TAB_PAGES = appJson.tabBar.list.map((x) => x.pagePath);

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

// 从源码里取出某个方法的方法体（按大括号配对，够处理这几个文件）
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

console.log('\ntab 页的浮层必须藏起 tabBar');

check('app.json 里的 tab 页都存在', () => {
  for (const p of TAB_PAGES) {
    assert.ok(
      fs.existsSync(path.join(ROOT, 'miniprogram', p + '.js')),
      `${p}.js 不存在`
    );
  }
});

check('设置页：打开滚筒的两个函数都藏 tabBar', () => {
  const src = read('miniprogram/pages/settings/settings.js');
  for (const fn of ['openWheel', 'openTermWheel']) {
    const body = methodBody(src, fn);
    assert.ok(body, `${fn} 不存在`);
    assert.ok(
      /setTabBarHidden\s*\(\s*true\s*\)/.test(body),
      `${fn} 里没有 setTabBarHidden(true)，滚筒底部会被 tabBar 盖住`
    );
  }
});

check('设置页：关闭滚筒的两个函数都恢复 tabBar', () => {
  const src = read('miniprogram/pages/settings/settings.js');
  for (const fn of ['onWheelConfirm', 'onWheelCancel']) {
    const body = methodBody(src, fn);
    assert.ok(body, `${fn} 不存在`);
    assert.ok(
      /setTabBarHidden\s*\(\s*false\s*\)/.test(body),
      `${fn} 里没有 setTabBarHidden(false)，tabBar 会一直藏着`
    );
  }
});

check('设置页：onHide 兜底恢复 tabBar', () => {
  const src = read('miniprogram/pages/settings/settings.js');
  const body = methodBody(src, 'onHide');
  assert.ok(body, 'onHide 不存在');
  assert.ok(/setTabBarHidden\s*\(\s*false\s*\)/.test(body), 'onHide 里没有恢复 tabBar');
});

check('去哪页：放大浮层开合都处理 tabBar（逻辑在 routeCore）', () => {
  const core = read('miniprogram/utils/routeCore.js');
  for (const [fn, want] of [['openZoom', true], ['closeZoom', false]]) {
    const body = methodBody(core, fn);
    assert.ok(body, `${fn} 不存在`);
    assert.ok(
      new RegExp('setTabBarHidden\\s*\\(\\s*' + want + '\\s*\\)').test(body),
      `${fn} 里没有 setTabBarHidden(${want})`
    );
  }
});

check('去哪页：onShow 与 onHide 都不让 tabBar 停在隐藏态', () => {
  const src = read('miniprogram/pages/where/where.js');
  const show = methodBody(src, 'onShow');
  assert.ok(show, 'onShow 不存在');
  assert.ok(/hidden\s*:\s*false/.test(show), 'onShow 没有把 hidden 复位');
  const hide = methodBody(src, 'onHide');
  assert.ok(hide, 'onHide 不存在');
  assert.ok(/setTabBarHidden\s*\(\s*false\s*\)/.test(hide), 'onHide 里没有恢复 tabBar');
});

check('设置页 onShow 也复位 hidden', () => {
  const src = read('miniprogram/pages/settings/settings.js');
  const body = methodBody(src, 'onShow');
  assert.ok(body, 'onShow 不存在');
  assert.ok(/hidden\s*:\s*false/.test(body), 'onShow 没有把 hidden 复位');
});

check('tabBar 组件支持 hidden 字段', () => {
  const src = read('miniprogram/custom-tab-bar/index.js');
  assert.ok(/hidden\s*:\s*false/.test(src), '组件的 data 里没有 hidden');
  const wxml = read('miniprogram/custom-tab-bar/index.wxml');
  assert.ok(/wx:if="\{\{!\s*hidden\s*\}\}"/.test(wxml), '模板没有按 hidden 控制显示');
});

console.log(`\n通过 ${passed} 项`);
if (failures.length > 0) {
  console.error(`失败 ${failures.length} 项：`);
  for (const f of failures) {
    console.error(`  ${f.name}: ${f.message}`);
  }
  process.exit(1);
}
console.log('全部通过');
