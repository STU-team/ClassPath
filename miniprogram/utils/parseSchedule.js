/**
 * 教务系统课表解析：把表格行（数组的数组）转成课程列表。
 * 不依赖 wx，也不碰文件系统，方便在 Node 里单独验证。
 * 解析规则与 schedule/parse_schedule_xls.cjs 保持一致，改一边要同步另一边。
 */

const WEEKDAY = {
  星期一: 1,
  星期二: 2,
  星期三: 3,
  星期四: 4,
  星期五: 5,
  星期六: 6,
  星期日: 7
};
const BLOCK_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5 };

// 一个单元格 -> 一条课程记录。单元格里是若干行文本，按内容识别，不依赖行顺序
function parseCell(raw, day) {
  const lines = String(raw)
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!lines.length) {
    return null;
  }

  let weeks = null;
  let sections = null;
  let roomRaw = null;
  let roomId = null;
  let roomType = null;
  const others = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 周次 + 节次，兼容 4-18(周)(01-02节) 与 3【周】【06-07节】
    const wk = line.match(/(\d+(?:-\d+)?(?:\s*(?:单|双)周)?)[^\d]{0,4}周/);
    const sec = line.match(/(\d{2}(?:-\d{2})+|\d{2})\s*节/);
    if (wk && sec) {
      weeks = wk[1].replace(/\s/g, '');
      sections = sec[1];
      continue;
    }
    // 地点，如 东海岸-E教120-阶梯 / E教104-阶梯录播教室 / D教201
    const rm = line.match(/([A-Za-z]?教)\s*(\d{3})((?:-\S+)*)/);
    if (rm && !roomId) {
      roomRaw = line;
      roomId = rm[2];
      roomType = rm[3].replace(/^-/, '') || '';
      continue;
    }
    others.push(line);
  }

  if (!roomId) {
    return null;
  }
  const name = others[0] || '';
  if (!name) {
    return null;
  }
  const teacher = others[1] || '';

  const weekStart = weeks ? parseInt(weeks, 10) : null;
  const weekEnd = weeks
    ? (weeks.indexOf('-') >= 0 ? parseInt(weeks.split('-')[1], 10) : parseInt(weeks, 10))
    : null;

  return { name, teacher, day, weeks, sections, weekStart, weekEnd, roomRaw, roomId, roomType };
}

// 表尾备注行 -> 无固定时间地点的课程，例如「高级算法原理实践 陈银冬,廖海泳 1-2周;」
function parseNotes(text) {
  return String(text)
    .replace(/^[：:\s]+/, '')
    .split(/[;；]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/(\S+?)\s+([^\s]+)\s*(\d+(?:-\d+)?)\s*周/);
      if (!m) {
        return { raw: s };
      }
      return {
        name: m[1],
        teacher: m[2],
        weeks: m[3],
        note: '教务系统备注栏列出，没有固定时间地点'
      };
    });
}

// 表头之上的信息行，抽学期、班级、专业、院系
function parseMeta(lines) {
  const meta = {};
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const who = line.match(/^\S+\s+(\S+)\s+学生个人课表/);
    if (who) {
      meta.student = who[1];
    }
    if (!/学年学期|班级|专业|院系|打印日期/.test(line)) {
      continue;
    }
    const parts = line.split(/\s{2,}/).map((s) => s.trim()).filter(Boolean);
    for (let j = 0; j < parts.length; j++) {
      const m = parts[j].match(/(学年学期|班级|专业|院系|打印日期)[：:]\s*(.*)$/);
      if (m) {
        meta[m[1]] = m[2].trim();
      }
    }
  }
  return meta;
}

/**
 * rows: XLSX.utils.sheet_to_json 的结果（header:1）
 * roomIds: 地图里的教室节点 id 数组，用来判断教室是否命中
 */
function parseRows(rows, roomIds) {
  const headerIdx = rows.findIndex((r) => r.some((c) => WEEKDAY[String(c).trim()]));
  if (headerIdx < 0) {
    throw new Error('这张表里没有「星期一」到「星期日」的表头，可能不是教务系统导出的那张课表');
  }

  const colDay = {};
  rows[headerIdx].forEach((c, i) => {
    const k = String(c).trim();
    if (WEEKDAY[k]) {
      colDay[i] = WEEKDAY[k];
    }
  });

  const metaLines = rows
    .slice(0, headerIdx)
    .map((r) => r.filter(Boolean).join(' '))
    .filter(Boolean);
  const meta = parseMeta(metaLines);

  const known = {};
  (roomIds || []).forEach((id) => {
    known[id] = true;
  });

  const courses = [];
  const unscheduled = [];

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const first = String(rows[r][0] || '').trim();
    const bm = first.match(/^([一二三四五六七八九])\s*[(（](\d{2}(?:,\d{2})*)[)）]/);
    if (!bm) {
      const joined = rows[r].filter(Boolean).join(' ');
      if (joined) {
        unscheduled.push.apply(unscheduled, parseNotes(joined));
      }
      continue;
    }
    const block = BLOCK_NUM[bm[1]];
    for (const col of Object.keys(colDay)) {
      const one = parseCell(rows[r][Number(col)], colDay[col]);
      if (!one) {
        continue;
      }
      one.block = block;
      one.id = 'p' + String(courses.length + 1).padStart(2, '0');
      one.rawText = String(rows[r][Number(col)] || '').trim();
      one.mapped = known[one.roomId] === true;
      one.floor = one.mapped ? Number(one.roomId.charAt(0)) : null;
      courses.push(one);
    }
  }

  return { meta, courses, unscheduled };
}

function unmappedOf(courses) {
  const out = [];
  (courses || []).forEach((c) => {
    if (c.mapped === false) {
      out.push(c.roomRaw);
    }
  });
  return out;
}

module.exports = { parseRows, parseCell, parseNotes, parseMeta, unmappedOf, WEEKDAY, BLOCK_NUM };
