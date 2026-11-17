/**
 * 课表查询与网格布局的纯函数，不依赖 wx，方便单独验证。
 * 首页、编辑页、详情页都从这里取「某周某天有哪些课」和「课程块占哪几行」。
 */

const DAY_LABEL = ['一', '二', '三', '四', '五', '六', '日'];
const BLOCK_LABEL = ['第1大节', '第2大节', '第3大节', '第4大节', '第5大节'];

// 大节与 1-13 小节的对应，来自课表 meta.fieldNote
const BLOCK_ROWS = [
  [1, 2],
  [3, 5],
  [6, 7],
  [8, 10],
  [11, 13]
];

// 课程块配色，按课名散列，同一门课每次显示同一颜色
const COLORS = [
  '#e8838f',
  '#7aa7f0',
  '#66c2aa',
  '#a98bdc',
  '#efb46a',
  '#7fbf7a',
  '#e08bc0',
  '#8fa6c4'
];

const WEEK_MIN = 1;
const WEEK_MAX = 20;

function activeInWeek(course, week) {
  return course.weekStart <= week && week <= course.weekEnd;
}

function colorOf(name) {
  let h = 0;
  const text = String(name || '');
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) % 997;
  }
  return COLORS[h % COLORS.length];
}

// 卡片要用的字段在这里一次算好，页面不再做判断
function decorate(course) {
  return {
    id: course.id,
    name: course.name,
    teacher: course.teacher,
    room: 'E教' + course.roomId,
    roomId: course.roomId,
    floor: course.floor,
    block: course.block,
    blockLabel: BLOCK_LABEL[course.block - 1] || '',
    sections: course.sections,
    weeks: course.weeks,
    weekStart: course.weekStart,
    weekEnd: course.weekEnd,
    day: course.day,
    color: colorOf(course.name)
  };
}

// 一门课占哪几小节：优先读 sections 原文，缺了就按大节兜底
function parseSections(course) {
  const nums = String(course.sections || '')
    .split('-')
    .map((s) => parseInt(s, 10))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (nums.length > 0) {
    return { start: Math.min.apply(null, nums), end: Math.max.apply(null, nums) };
  }
  const rows = BLOCK_ROWS[course.block - 1] || [1, 1];
  return { start: rows[0], end: rows[1] };
}

function blockOfRow(row) {
  for (let i = 0; i < BLOCK_ROWS.length; i++) {
    if (row >= BLOCK_ROWS[i][0] && row <= BLOCK_ROWS[i][1]) {
      return i + 1;
    }
  }
  return 1;
}

function sectionsOfBlock(block) {
  const rows = BLOCK_ROWS[block - 1] || BLOCK_ROWS[0];
  const out = [];
  for (let r = rows[0]; r <= rows[1]; r++) {
    out.push(r < 10 ? '0' + r : String(r));
  }
  return out.join('-');
}

// 某周某天要上的课，按大节从早到晚
function coursesOfDay(list, day, week) {
  return list
    .filter((c) => c.day === day && activeInWeek(c, week))
    .sort((a, b) => a.block - b.block)
    .map(decorate);
}

// 网格视图：左侧时间行 + 每天一列，课程块用绝对定位跨行
function buildGrid(list, week, opts) {
  const times = opts.times;
  const rowH = opts.rowH;
  const dayCount = opts.showWeekend ? 7 : 5;
  const rows = times.map((t) => ({ no: t.no, start: t.start, end: t.end }));
  const cols = [];

  for (let d = 1; d <= dayCount; d++) {
    const blocks = coursesOfDay(list, d, week).map((c) => {
      const span = parseSections(c);
      return Object.assign({}, c, {
        top: (span.start - 1) * rowH,
        height: (span.end - span.start + 1) * rowH
      });
    });
    cols.push({ day: d, label: DAY_LABEL[d - 1], blocks });
  }

  return { rows, cols };
}

// 整周视图：固定七行，没课的当天给空数组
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
  BLOCK_ROWS,
  WEEK_MIN,
  WEEK_MAX,
  activeInWeek,
  colorOf,
  decorate,
  parseSections,
  blockOfRow,
  sectionsOfBlock,
  coursesOfDay,
  buildGrid,
  buildWeekView,
  todayIndex,
  clampWeek
};
