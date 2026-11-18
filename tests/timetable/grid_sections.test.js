/**
 * 课表网格的小节高度回归：每门课必须按自己的 sections 定高度。
 * 断言值全部从课表数据里取，换一份课表也照样跑，不写死任何课程。
 * 运行：node tests/timetable/grid_sections.test.js
 */
const assert = require('assert');
const path = require('path');

const base = path.join(__dirname, '..', '..', 'miniprogram');
const schedule = require(path.join(base, 'utils', 'schedule.js'));
// 种子课表放在 schedule/ 下（不进小程序包）。原来 miniprogram/data/courses.js
// 是它的逐字副本，内容完全一致，删掉副本、测试直接读唯一的一份。
const seed = require(path.join(__dirname, '..', '..', 'schedule', 'courses_2026autumn.json'));
const timetable = require(path.join(base, 'data', 'timetable.js'));

const ROW_H = 96;
// 与 schedule.buildGrid 里的块间隙算法一致
const GAP = Math.max(6, Math.round(ROW_H / 12));

assert.ok(seed.courses.length >= 10, '课表里应当有课程');

seed.courses.forEach((course) => {
  assert.ok(course.sections, course.name + ' 缺 sections：导入解析必须给出小节范围，否则网格只能按整个大节兜底');
  const span = schedule.parseSections(course);
  assert.ok(span.end >= span.start, course.name + ' 小节范围应递增');

  const grid = schedule.buildGrid([course], course.weekStart || 1, {
    times: timetable.DEFAULT_TIMES,
    rowH: ROW_H,
    showWeekend: true
  });
  const { blocks } = grid.cols.filter((col) => col.day === course.day)[0];
  assert.strictEqual(blocks.length, 1, course.name + ' 单课表应只产生一个块');

  const block = blocks[0];
  assert.strictEqual(block.rowStart, span.start, course.name + ' 起始小节应取 sections 下限');
  assert.strictEqual(block.rowEnd, span.end, course.name + ' 结束小节应取 sections 上限');
  assert.strictEqual(
    block.height,
    (span.end - span.start + 1) * ROW_H - GAP,
    course.name + ' 块高度应等于自身小节数，而不是整个大节'
  );
});

// 只有 section 覆盖不满整个大节时，才需要防「按大节兜底」的回归；
// 这里检查确实存在这类课，否则上面那段断言等于没测到东西
const partial = seed.courses.filter((course) => {
  const span = schedule.parseSections(course);
  const fallback = schedule.parseSections({ block: course.block });
  return fallback.start !== span.start || fallback.end !== span.end;
});
assert.ok(partial.length > 0, '课表里应有不满整个大节的课，回归断言才有意义');

console.log('ok ' + seed.courses.length + ' 门课按自身 sections 定高，其中 ' + partial.length + ' 门不足整个大节');
console.log('all timetable section checks passed');
