// 图书馆楼外起点：默认值、入口清单、两段展示的门名都从同一条路线推出来
'use strict';

const assert = require('assert');
const core = require('../../miniprogram/utils/routeCore');
const floorsData = require('../../miniprogram/data/floors');

function makePage(fromId, roomId) {
  return {
    data: Object.assign({}, core.baseData, {
      fromId,
      course: { roomId, roomRaw: '东海岸-东海岸E-' + roomId, floor: 2 },
    }),
    setData(patch) {
      Object.assign(this.data, patch);
    },
    afterReady() {},
  };
}

console.log('\n1. 默认起点与入口清单');

assert.strictEqual(core.DEFAULT_FROM, 'entrance_library_plaza', '默认起点应是图书馆楼外点');
assert.strictEqual(core.ENTRANCE_PICK.length, 6, '清单应为 5 个门 + 图书馆起点');
assert.strictEqual(core.ENTRANCE_PICK[0].id, 'entrance_library_plaza', '图书馆起点排第一，作为下拉默认项');
assert.strictEqual(core.ENTRANCE_PICK[0].label, '图书馆');
assert.strictEqual(floorsData.LIBRARY_START.id, 'entrance_library_plaza');
console.log('  ok  默认在图书馆，清单 6 项');

console.log('\n2. 从图书馆出发：门由引擎挑，两段展示用挑中的门');

const page = makePage(core.DEFAULT_FROM, '205');
core.methods.compute.call(page);

assert.strictEqual(page.data.state, 'ready', '从图书馆到 205 应有解');
assert.ok(/^图书馆 → /.test(page.data.legOutTitle), '第一段应从图书馆起: ' + page.data.legOutTitle);
assert.ok(/^1 楼图书馆侧|^1 楼北门|^1 楼南门/.test(page.data.legInTitle), '第二段应是门 → 教室: ' + page.data.legInTitle);
assert.ok(
  page.data.steps[0].indexOf('从图书馆出发，走到 ') === 0,
  '首条步骤应从图书馆起: ' + page.data.steps[0]
);
// 第一段标题里的门名必须和步骤里的门名一致，否则两处会各说一个门
const door = page.data.legOutTitle.replace('图书馆 → ', '');
assert.ok(page.data.steps[0].indexOf(door) > -1, '标题与步骤门名不一致: ' + door + ' / ' + page.data.steps[0]);
// 摘要也要带上挑中的门，否则会出现「图书馆 → 205教室」与第二段门名对不上的情况
assert.ok(page.data.summary.indexOf(door) > -1, '摘要漏了门名: ' + page.data.summary);
console.log('  ok  ' + page.data.legOutTitle + '，' + page.data.summary);

// 一楼同层课没有电梯段，摘要最容易把门省掉，单独锁一条
const oneFloor = makePage(core.DEFAULT_FROM, '104');
core.methods.compute.call(oneFloor);
assert.ok(
  oneFloor.data.summary.indexOf('1 楼图书馆侧') > -1,
  '一楼摘要应写明从哪个门进: ' + oneFloor.data.summary
);
assert.ok(/^图书馆 → /.test(oneFloor.data.summary), '一楼摘要仍应从图书馆起: ' + oneFloor.data.summary);
// 同一层没有换层，拆两段只是把同一段路说两遍，不该显示两段卡
assert.strictEqual(oneFloor.data.legOutTitle, '', '一楼路线不该出现第一段');
assert.strictEqual(oneFloor.data.legInTitle, '', '一楼路线不该出现第二段');
assert.strictEqual(oneFloor.data.steps.length, 1, '一楼路线应只有一条步骤: ' + oneFloor.data.steps.join(' / '));
console.log('  ok  ' + oneFloor.data.summary);

console.log('\n3. 起点是具体门或教室时不出现图书馆那一段');

const doorPage = makePage('entrance_north', '205');
core.methods.compute.call(doorPage);
assert.strictEqual(doorPage.data.legOutTitle, '', '从北门出发不该有图书馆第一段');

const roomPage = makePage('105', '205');
core.methods.compute.call(roomPage);
assert.strictEqual(roomPage.data.legOutTitle, '', '从教室出发不该有图书馆第一段');
assert.ok(/^105教室/.test(roomPage.data.summary), '摘要应从出发教室讲: ' + roomPage.data.summary);
console.log('  ok  普通起点不受影响');
