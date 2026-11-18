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
// 全部用低饱和的浅色，块与块之间靠色相区分而不是靠深色压场。
const COLORS = [
  '#f3a9a6',
  '#f5c39a',
  '#efd894',
  '#cfe0a0',
  '#a9dcb8',
  '#98d9d3',
  '#a9cded',
  '#a9b7e8',
  '#c2ace7',
  '#d8b0df',
  '#f0b3ce',
  '#bcc7d6'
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
  const ranges = weekRanges(course.weeks);
  const hit = ranges
    ? ranges.some((r) => r[0] <= week && week <= r[1])
    : course.weekStart <= week && week <= course.weekEnd;
  if (!hit) {
    return false;
  }
  // 有的课只上单周或双周，没有这个字段就是每周都上
  if (course.weekMode === 'odd' && week % 2 === 0) {
    return false;
  }
  if (course.weekMode === 'even' && week % 2 !== 0) {
    return false;
  }
  return true;
}

function colorOf(name) {
  let h = 0;
  const text = String(name || '');
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) % 997;
  }
  return COLORS[h % COLORS.length];
}

// 浅色底上白字读不清，文字色取同一色相压暗一档，块色和字色天然配套
function hslOf(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) {
    return { h: 0, s: 0, l };
  }
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) {
    h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  } else if (max === gn) {
    h = ((bn - rn) / d + 2) / 6;
  } else {
    h = ((rn - gn) / d + 4) / 6;
  }
  return { h, s, l };
}

function hslToHex(h, s, l) {
  const hue = (p, q, t) => {
    let vt = t;
    if (vt < 0) vt += 1;
    if (vt > 1) vt -= 1;
    if (vt < 1 / 6) return p + (q - p) * 6 * vt;
    if (vt < 1 / 2) return q;
    if (vt < 2 / 3) return p + (q - p) * (2 / 3 - vt) * 6;
    return p;
  };
  let out;
  if (!s) {
    const v = Math.round(l * 255);
    out = [v, v, v];
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    out = [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)].map((v) => Math.round(v * 255));
  }
  return '#' + out.map((v) => (v < 16 ? '0' : '') + v.toString(16)).join('');
}

// 课程块做成浅色磨砂玻璃：底色是本课程的颜色（半透，底光能透上来），
// 表面一层迎光高光，再借同色投影与内高光做出一点厚度
function glassOf(hex) {
  const text = String(hex || '#a9cded').replace('#', '');
  const r = parseInt(text.slice(0, 2), 16) || 169;
  const g = parseInt(text.slice(2, 4), 16) || 205;
  const b = parseInt(text.slice(4, 6), 16) || 237;
  const rgb = r + ',' + g + ',' + b;
  const base = hslOf(r, g, b);
  return {
    tint: 'rgba(' + rgb + ',0.72)',
    edge: 'rgba(255, 255, 255, 0.62)',
    // 同色投影压重一点 + 顶部一道内高光，块才浮起来
    glow:
      '0 10rpx 22rpx rgba(' + rgb + ',0.44), 0 2rpx 4rpx rgba(' + rgb + ',0.22), ' +
      'inset 0 1rpx 0 rgba(255, 255, 255, 0.62)',
    ink: hslToHex(base.h, Math.max(0.5, Math.min(0.66, base.s + 0.1)), 0.24)
  };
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
    // 单双周要跟着走，详情卡上的周数才能标出「（单周）」
    weekMode: course.weekMode || 'all',
    // 小节范围必须带过来：网格按它算高度，丢了就只能按整个大节兜底，会多画几节
    sections: course.sections || '',
    blockLabel: BLOCK_LABEL[course.block - 1] || '',
    day: course.day,
    weekStart: course.weekStart,
    weekEnd: course.weekEnd,
    note: course.note || '',
    credit: course.credit || '',
    customTime: course.customTime || null,
    color: course.color || colorOf(course.name)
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
  const custom = course.customTime;
  if (custom && custom.on && custom.start && custom.end) {
    return secText + '  ' + custom.start + ' - ' + custom.end;
  }
  if (!first.start || !last.end) {
    return secText;
  }
  return secText + '  ' + first.start + ' - ' + last.end;
}

function weekTextOf(course) {
  const modeText = course.weekMode === 'odd' ? '（单周）' : course.weekMode === 'even' ? '（双周）' : '';
  if (course.weekStart === course.weekEnd) {
    return '第 ' + course.weekStart + ' 周' + modeText;
  }
  return '第 ' + course.weekStart + ' - ' + course.weekEnd + ' 周' + modeText;
}

// 某周某天要上的课，按大节从早到晚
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
    // 每块在格子里左右各留 2% 的边，开了网格线时课程正好落在格子中间
    if (n <= 1) {
      return Object.assign({}, b, { leftPct: 2, widthPct: 96 });
    }
    const unit = 100 / n;
    // 并排时每块自己也留缝，几门课不至于糊成一块
    return Object.assign({}, b, {
      leftPct: info.lane * unit + 2,
      widthPct: unit - 4,
      narrow: n >= 3
    });
  });
}

// 同一门课被解析成多条（比如上半学期、下半学期各一条）落在同一格时，
// 合并成一个块显示，周次取并集，避免被分栏切成两条窄块
function mergeSameCourse(blocks) {
  const out = [];
  blocks.forEach((b) => {
    const same = out.filter(
      (x) => x.name === b.name && x.teacher === b.teacher && x.room === b.room && x.day === b.day
    )[0];
    if (!same) {
      out.push(b);
      return;
    }
    // 有空隙且不挨着的不合并，免得把中间空档一起涂满
    if (b.rowStart > same.rowEnd + 1 || same.rowStart > b.rowEnd + 1) {
      out.push(b);
      return;
    }
    same.rowStart = Math.min(same.rowStart, b.rowStart);
    same.rowEnd = Math.max(same.rowEnd, b.rowEnd);
    same.weekStart = Math.min(same.weekStart || 1, b.weekStart || 1);
    same.weekEnd = Math.max(same.weekEnd || 20, b.weekEnd || 20);
    same.weekMode = 'all';
  });
  return out;
}

// 网格线位置：横向按行高逐行累加，纵向把课程区按列数等分。
// 课程块和线共用同一组数字，改行高/字号或增减周末列，线都会跟着重算
function gridLines(rowCount, colCount, rowH) {
  const tops = [];
  for (let i = 0; i <= rowCount; i++) {
    tops.push(i * rowH);
  }
  const lefts = [];
  const n = colCount > 0 ? colCount : 1;
  for (let i = 0; i <= n; i++) {
    lefts.push(Number(((i * 100) / n).toFixed(4)));
  }
  return { tops, lefts };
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

  // 手动选过颜色的课固定用那个色，剩下的按课名排序依次取调色板
  const names = [];
  const fixed = {};
  list.forEach((c) => {
    if (c.color && !fixed[c.name]) {
      fixed[c.name] = c.color;
    }
  });
  list.forEach((c) => {
    if (!fixed[c.name] && names.indexOf(c.name) < 0) {
      names.push(c.name);
    }
  });
  names.sort();
  const colorByName = Object.assign({}, fixed);
  let next = 0;
  names.forEach((name) => {
    while (next < COLORS.length && Object.keys(colorByName).some((k) => colorByName[k] === COLORS[next])) {
      next++;
    }
    colorByName[name] = COLORS[next % COLORS.length] || COLORS[0];
    next++;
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
    const laid = layoutLanes(
      mergeSameCourse(blocks).map((b) =>
        Object.assign({}, b, {
          top: (b.rowStart - 1) * rowH + Math.round(gap / 2),
          height: (b.rowEnd - b.rowStart + 1) * rowH - gap,
          short: (b.rowEnd - b.rowStart + 1) * rowH - gap < 84
        })
      )
    ).map((b) => Object.assign({}, b, { glass: glassOf(b.color) }));
    cols.push({ day: d, label: DAY_LABEL[d - 1], blocks: laid });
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
  COLORS,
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
  hslToHex,
  coursesOfDay,
  buildGrid,
  gridLines,
  todayIndex,
  clampWeek
};
