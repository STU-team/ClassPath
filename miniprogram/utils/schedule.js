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

// 课程块配色。同一门课固定同色；同一列里紧挨着的两块如果撞色，
// 会沿调色板往后挪一位，保证上下相邻的课一眼能分开。
const COLORS = [
  '#e05252',
  '#e8883c',
  '#c9a227',
  '#5ba55b',
  '#3aa58f',
  '#3aa0c0',
  '#4a7fe0',
  '#6a5acd',
  '#a05acd',
  '#d05a9a',
  '#8a6a54',
  '#546a8a'
];

const WEEK_MIN = 1;
const WEEK_MAX = 20;

// 分段周次也能判断，如 3-5,8-18
function weekRanges(weeks) {
  const text = String(weeks || '');
  if (text.indexOf(',') < 0) {
    return null;
  }
  const out = [];
  text.split(',').forEach((part) => {
    const nums = part.match(/\d+/g) || [];
    if (nums.length >= 2) {
      out.push([parseInt(nums[0], 10), parseInt(nums[1], 10)]);
    } else if (nums.length === 1) {
      out.push([parseInt(nums[0], 10), parseInt(nums[0], 10)]);
    }
  });
  return out.length ? out : null;
}

function activeInWeek(course, week) {
  // 看所有周时不做过滤
  if (!week) {
    return true;
  }
  const ranges = weekRanges(course.weeks);
  if (ranges) {
    return ranges.some((r) => r[0] <= week && week <= r[1]);
  }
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
  const place = String(course.roomRaw || '').replace(/^东海岸-/, '');
  return {
    id: course.id,
    name: course.name,
    teacher: course.teacher,
    // 不含 E 栋教室号的课（体育馆、操场等）直接显示原始场地名
    room: course.roomId ? 'E教' + course.roomId : place,
    roomId: course.roomId || '',
    // 网格里窄块只放得下短标签：E 栋用教室号，其他场地用「B栋综合楼」这种前缀
    roomShort: course.roomId ? course.roomId : (place.split('-')[0] || ''),
    block: course.block,
    blockLabel: BLOCK_LABEL[course.block - 1] || '',
    day: course.day,
    weekStart: course.weekStart,
    weekEnd: course.weekEnd,
    note: course.note || '',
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

// 「第 1-2 节 08:00-09:40」，时间从作息表里取
function timeTextOf(course, times) {
  const span = parseSections(course);
  const rows = times || [];
  const first = rows[span.start - 1] || {};
  const last = rows[span.end - 1] || {};
  const secText = span.start === span.end ? '第 ' + span.start + ' 节' : '第 ' + span.start + ' - ' + span.end + ' 节';
  if (!first.start || !last.end) {
    return secText;
  }
  return secText + '  ' + first.start + ' - ' + last.end;
}

function weekTextOf(course) {
  if (course.weekStart === course.weekEnd) {
    return '第 ' + course.weekStart + ' 周';
  }
  return '第 ' + course.weekStart + ' - ' + course.weekEnd + ' 周';
}

// 某周某天要上的课，按大节从早到晚；week 为空表示看所有周
function coursesOfDay(list, day, week) {
  return list
    .filter((c) => c.day === day && activeInWeek(c, week))
    .sort((a, b) => a.block - b.block)
    .map(decorate);
}

// 同一时段有多门课时（体育课常见），按重叠关系分列排开，避免叠成一坨
function layoutLanes(blocks) {
  if (!blocks.length) {
    return blocks;
  }
  const sorted = blocks.slice().sort((a, b) => a.rowStart - b.rowStart || a.rowEnd - b.rowEnd);
  // 先按「区间有交集」切成若干簇
  const clusters = [];
  let current = null;
  sorted.forEach((b) => {
    if (!current || b.rowStart > current.maxEnd) {
      current = { items: [b], maxEnd: b.rowEnd };
      clusters.push(current);
    } else {
      current.items.push(b);
      current.maxEnd = Math.max(current.maxEnd, b.rowEnd);
    }
  });

  const laid = {};
  clusters.forEach((cluster) => {
    const lanes = [];
    cluster.items.forEach((b) => {
      let lane = lanes.findIndex((end) => end < b.rowStart);
      if (lane < 0) {
        lanes.push(0);
        lane = lanes.length - 1;
      }
      lanes[lane] = b.rowEnd;
      laid[b.id] = { lane, count: 0 };
    });
    // 每簇用各自的列数，单块仍然占满整列
    cluster.items.forEach((b) => {
      laid[b.id].count = lanes.length;
    });
  });

  return blocks.map((b) => {
    const info = laid[b.id] || { lane: 0, count: 1 };
    const n = info.count;
    if (n <= 1) {
      return Object.assign({}, b, { leftPct: 0.5, widthPct: 99 });
    }
    const unit = 100 / n;
    // 留一点缝隙，几门课并排时不至于糊成一块
    return Object.assign({}, b, {
      leftPct: info.lane * unit + 0.5,
      widthPct: unit - 1,
      narrow: n >= 3
    });
  });
}

// 同一列内排下来，相邻两块不许同色：撞了就往调色板下一位挪，
// 尽量再避开本列已经用过的颜色，整列颜色最好互不相同。
function fixAdjacentColors(blocks) {
  const used = [];
  return blocks.map((b, i) => {
    let color = b.color || colorOf(b.name);
    if (i > 0 && color === used[i - 1]) {
      const from = COLORS.indexOf(color);
      let picked = '';
      for (let k = 1; k <= COLORS.length; k++) {
        const cand = COLORS[(from + k) % COLORS.length];
        if (cand !== used[i - 1] && used.indexOf(cand) < 0) {
          picked = cand;
          break;
        }
      }
      if (!picked) {
        picked = COLORS[(from + 1) % COLORS.length];
      }
      color = picked;
    }
    used.push(color);
    return b.color === color ? b : Object.assign({}, b, { color });
  });
}

// 网格视图：左侧时间行 + 每天一列，课程块用绝对定位跨行
function buildGrid(list, week, opts) {
  const times = opts.times;
  const rowH = opts.rowH;
  const gap = Math.max(6, Math.round(rowH / 12)); // 相邻课程块之间的空隙
  const showSat = opts.showWeekend === false ? false : opts.showSaturday !== false;
  const showSun = opts.showWeekend === false ? false : opts.showSunday !== false;
  const order = opts.firstDay === 7 ? [7, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7];
  const days = order.filter((d) => (d === 6 ? showSat : true) && (d === 7 ? showSun : true));
  // 每小节一行，top 用来画同一条横向分割线，左右两侧共用，保证线永远对得上
  const rows = times.map((t, i) => ({ no: t.no, start: t.start, end: t.end, top: i * rowH }));

  // 按课名排序后依次取色，课表里每门课各占一种颜色，不会互相撞色
  const names = [];
  list.forEach((c) => {
    if (names.indexOf(c.name) < 0) {
      names.push(c.name);
    }
  });
  names.sort();
  const colorByName = {};
  names.forEach((name, i) => {
    colorByName[name] = COLORS[i % COLORS.length];
  });

  const cols = [];
  days.forEach((d) => {
    const blocks = coursesOfDay(list, d, week).map((c) => {
      const span = parseSections(c);
      return Object.assign({}, c, {
        color: colorByName[c.name] || colorOf(c.name),
        rowStart: span.start,
        rowEnd: span.end,
        top: (span.start - 1) * rowH + Math.round(gap / 2),
        height: (span.end - span.start + 1) * rowH - gap,
        // 只占一行又压得很矮时字号收紧，免得挤成一条缝
        short: (span.end - span.start + 1) * rowH - gap < 84
      });
    });
    cols.push({ day: d, label: DAY_LABEL[d - 1], blocks: fixAdjacentColors(layoutLanes(blocks)) });
  });

  return { rows, cols };
}

// JS 的 getDay 把周日算作 0，课表里周日是 7
function todayIndex(date) {
  const d = date.getDay();
  return d === 0 ? 7 : d;
}

function clampWeek(week, max) {
  const n = Number(week);
  const upper = Number(max) > 0 ? Number(max) : WEEK_MAX;
  if (!Number.isInteger(n)) {
    return WEEK_MIN;
  }
  return Math.min(upper, Math.max(WEEK_MIN, n));
}

module.exports = {
  DAY_LABEL,
  BLOCK_LABEL,
  BLOCK_ROWS,
  WEEK_MIN,
  WEEK_MAX,
  colorOf,
  decorate,
  parseSections,
  blockOfRow,
  sectionsOfBlock,
  timeTextOf,
  weekTextOf,
  coursesOfDay,
  buildGrid,
  todayIndex,
  clampWeek
};
