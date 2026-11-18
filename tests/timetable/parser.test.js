// 解析器行为测试：小程序导入页与 schedule/parse_schedule_xls.cjs 共用这一份实现
const assert = require('assert');
const path = require('path');

const P = require(path.join(__dirname, '..', '..', 'miniprogram', 'utils', 'parseSchedule.js'));

// 表头行 + 一个大节行，其余为备注
function sheet(cellMonday, cellTuesday) {
  return [
    ['2026-2027学年 第一学期  学生个人课表'],
    ['姓名：测试  学号：2024001  班级：计算机 1 班'],
    ['', '星期一', '星期二'],
    ['一(01,02)', cellMonday, cellTuesday],
    ['：高级算法原理实践 陈银冬,廖海泳 1-2周;']
  ];
}

// 一格三门课 + 分段周次 + 非 E 栋场地
const rows = sheet(
  ['编译原理', '李新', '3-5,8-18(周)(01-02节)', '东海岸-E教229-阶梯'].join('\n'),
  ['体育', '王泓', '3-5,8-18(周)(03-04节)', '东海岸-B栋综合楼-健身房'].join('\n')
);
const got = P.parseRows(rows, ['120', '229']);

assert.strictEqual(got.courses.length, 2, '两条都保留，非 E 栋场地不丢');
const [bin, pe] = got.courses;
assert.strictEqual(bin.name, '编译原理');
assert.strictEqual(bin.weeks, '3-5,8-18', '分段周次原样保留');
assert.strictEqual(bin.weekStart, 3);
assert.strictEqual(bin.weekEnd, 18);
assert.strictEqual(bin.roomId, '229');
assert.strictEqual(bin.mapped, true);
assert.strictEqual(bin.floor, 2);
assert.strictEqual(pe.roomId, null, '非教学楼的场地没有室内路线');
assert.strictEqual(pe.roomRaw, '东海岸-B栋综合楼-健身房');
assert.strictEqual(pe.mapped, false);
assert.deepStrictEqual(P.offCampusOf(got.courses).map((c) => c.roomRaw), ['东海岸-B栋综合楼-健身房']);

// 一格塞多门课，按块切开
const multi = P.parseCellBlocks(
  [
    '大学体育', '王泓', '3-5,8-18(周)(03-04节)', '东海岸-B栋综合楼-健身房',
    '大学体育', '姜炳廷', '6(周)(03-04节)', '东海岸-田径训练场2'
  ].join('\n'),
  4
);
assert.strictEqual(multi.length, 2);
assert.strictEqual(multi[0].teacher, '王泓');
assert.strictEqual(multi[1].weeks, '6');

// 备注行与表头信息
assert.deepStrictEqual(got.unscheduled, [
  { name: '高级算法原理实践', teacher: '陈银冬,廖海泳', weeks: '1-2', note: '教务系统备注栏列出，无固定时间地点' }
]);
assert.strictEqual(got.meta['班级'], '计算机 1 班');

// 没有星期表头时要报错，不能静默返回空
assert.throws(() => P.parseRows([['随便一行']], []), /星期一/);

console.log('all parser checks passed');
