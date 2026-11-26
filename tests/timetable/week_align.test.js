/**
 * 在设置页改「当前周」之后，首页必须认它是本周。
 *
 * 用法：
 *   node tests/timetable/week_align.test.js
 *
 * 为什么要有这一项：
 * 周次不是独立存的，它由「开学日期 + 今天」算出来。设置页原来只把周次写进
 * cp.week 并关掉自动，开学日期没动，于是首页拿旧日期另算出一个周次，
 * 跟你刚设的对不上，顶部就标「非本周」——用户看到的是「设了没用」。
 *
 * 现在改成：改当前周 = 声明「今天是第 N 周」，把开学日期整周平移过去。
 * 这里断言的是平移后能原路算回来，且星期几与今天的日期都不变。
 */
'use strict';

const assert = require('assert');

const timetable = require('../../miniprogram/utils/timetable');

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

const TODAY = new Date(2026, 10, 26); // 2026-11-26，周四按 JS 是 getDay()=4
const TERM = '2026-09-01';

console.log('\n设置页改「当前周」后，开学日期跟着平移');

check('平移后算回来的周次正好是选的那一周', () => {
  for (let target = 1; target <= 20; target++) {
    const aligned = timetable.termStartForWeek(TERM, target, TODAY);
    assert.ok(aligned, `第 ${target} 周没算出开学日期`);
    const back = timetable.weekOfTerm(aligned, 20, TODAY);
    assert.strictEqual(back, target, `设成第 ${target} 周，算回来是第 ${back} 周`);
  }
});

check('整周平移，星期几不变', () => {
  const baseDay = new Date(TERM + 'T00:00:00').getDay();
  for (const target of [1, 5, 10, 13, 20]) {
    const aligned = timetable.termStartForWeek(TERM, target, TODAY);
    const parts = aligned.split('-').map(Number);
    const day = new Date(parts[0], parts[1] - 1, parts[2]).getDay();
    assert.strictEqual(day, baseDay, `第 ${target} 周平移后星期变了（${baseDay} → ${day}）`);
  }
});

check('今天在这一周里的日期不变，只是周次编号变了', () => {
  // 今天是这一周的第几天，平移前后应当一致，否则「本周」的网格会错位
  const dayInWeek = (startDate) => {
    const d = Math.floor((TODAY.getTime() - startDate.getTime()) / 86400000);
    return d % 7;
  };
  const start0 = new Date(2026, 8, 1);
  for (const target of [1, 7, 13, 18]) {
    const aligned = timetable.termStartForWeek(TERM, target, TODAY);
    const parts = aligned.split('-').map(Number);
    const start = new Date(parts[0], parts[1] - 1, parts[2]);
    assert.strictEqual(dayInWeek(start), dayInWeek(start0), `第 ${target} 周平移后，今天落在了本周另一天`);
  }
});

check('选的是当前这一周时，开学日期原样不动', () => {
  const cur = timetable.weekOfTerm(TERM, 20, TODAY);
  assert.strictEqual(timetable.termStartForWeek(TERM, cur, TODAY), TERM, '没改周次却动了开学日期');
});

check('没设开学日期时返回空串，交给调用方降级', () => {
  assert.strictEqual(timetable.termStartForWeek('', 10, TODAY), '');
  assert.strictEqual(timetable.termStartForWeek(undefined, 10, TODAY), '');
});

check('周次非法时返回空串，不写出脏日期', () => {
  for (const bad of [0, -3, NaN, '十', null]) {
    assert.strictEqual(timetable.termStartForWeek(TERM, bad, TODAY), '', `非法周次 ${bad} 竟然算出了日期`);
  }
});

check('开学日期在将来时也能对上', () => {
  // 学期还没开始，用户手动选第 3 周：平移后仍要算得出 3
  const future = '2027-03-01';
  const aligned = timetable.termStartForWeek(future, 3, TODAY);
  assert.ok(aligned, '将来开学日期没算出结果');
  assert.strictEqual(timetable.weekOfTerm(aligned, 20, TODAY), 3);
});

console.log('');
if (failures.length) {
  console.log(`失败 ${failures.length} 项，通过 ${passed} 项`);
  process.exit(1);
}
console.log(`通过 ${passed} 项`);
