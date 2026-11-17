/**
 * 课表查询用的纯函数，不依赖 wx，方便单独验证。
 * 首页、导入预览、详情页都从这里取「某周某天有哪些课」。
 */

const DAY_LABEL = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const BLOCK_LABEL = ['第1大节', '第2大节', '第3大节', '第4大节', '第5大节'];

const WEEK_MIN = 1;
const WEEK_MAX = 20;

function activeInWeek(course, week) {
  return course.weekStart <= week && week <= course.weekEnd;
}

// 卡片要用的字段在这里一次算好，页面不再做判断
function decorate(course) {
  return {
    id: course.id,
    name: course.name,
    teacher: course.teacher,
    room: 'E教' + course.roomId,
    floor: course.floor,
    roomId: course.roomId,
    block: course.block,
    blockLabel: BLOCK_LABEL[course.block - 1] || '',
    sections: course.sections,
    weeks: course.weeks
  };
}

// 某周某天要上的课，按大节从早到晚
function coursesOfDay(list, day, week) {
  return list
    .filter((c) => c.day === day && activeInWeek(c, week))
    .sort((a, b) => a.block - b.block)
    .map(decorate);
}

// 整周视图：固定七行，没课的当天给空数组，页面自己显示「无课」
function buildWeekView(list, week) {
  return DAY_LABEL.map((label, i) => ({
    label,
    day: i + 1,
    courses: coursesOfDay(list, i + 1, week)
  }));
}

// JS 的 getDay 把周日算作 0，课表里周日是 7
function todayIndex(date) {
  const d = date.getDay();
  return d === 0 ? 7 : d;
}

function clampWeek(week) {
  const n = Number(week);
  if (!Number.isInteger(n)) {
    return WEEK_MIN;
  }
  return Math.min(WEEK_MAX, Math.max(WEEK_MIN, n));
}

module.exports = {
  DAY_LABEL,
  BLOCK_LABEL,
  WEEK_MIN,
  WEEK_MAX,
  activeInWeek,
  decorate,
  coursesOfDay,
  buildWeekView,
  todayIndex,
  clampWeek
};
