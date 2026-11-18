/**
 * 教务系统课表解析：把表格行（数组的数组）转成课程列表。
 * 不依赖 wx，也不碰文件系统，方便在 Node 里单独验证。
 * 全仓唯一的解析实现：小程序导入页与 schedule/parse_schedule_xls.cjs 都调用这里。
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

// 一个单元格 -> 若干条课程记录。单元格里可能塞着多门课（例如同一时段不同周次不同老师的体育课），
// 按「课程名 / 教师 / 周次节次 / 地点」的重复块切开，不依赖行顺序
function parseCellBlocks(raw, day) {
  const lines = String(raw)
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const blocks = [];
  let cur = null;
  const ensure = () => {
    if (!cur) {
      cur = {};
      blocks.push(cur);
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 周次 + 节次，兼容 4-18(周)(01-02节)、3【周】【06-07节】、3-5,8-18([周])[03-04节]
    const wk = line.match(/((?:\d+(?:-\d+)?)(?:,\d+(?:-\d+)?)*[^\d]{0,4})周/);
    const sec = line.match(/(\d{2}(?:-\d{2})+|\d{2})\s*节/);
    if (wk && sec) {
      ensure();
      cur.weeks = wk[1].replace(/[^0-9,.\-单双]/g, '');
      cur.sections = sec[1];
      continue;
    }
    // 教室，如 东海岸-E教120-阶梯 / E教104-阶梯录播教室 / D教201
    const rm = line.match(/([A-Za-z]?教)\s*(\d{3})((?:-\S+)*)/);
    if (rm) {
      ensure();
      if (!cur.roomRaw) {
        cur.roomRaw = line;
        cur.roomId = rm[2];
        cur.roomType = rm[3].replace(/^-/, '') || '';
      }
      continue;
    }
    // 非教学楼的场地，如 东海岸-B栋综合楼-健身房；这类课没有 E 栋路线，但要在课表里显示
    if (/^东海岸|校区|体育馆|操场|运动场/.test(line)) {
      ensure();
      if (!cur.roomRaw) {
        cur.roomRaw = line;
        cur.roomId = null;
        cur.roomType = '';
      }
      continue;
    }
    // 其余行按「先课程名、再教师」填；两个都填满说明下一门课开始了
    if (!cur || (cur.name && cur.teacher)) {
      cur = { name: line };
      blocks.push(cur);
    } else if (!cur.name) {
      cur.name = line;
    } else {
      cur.teacher = line;
    }
  }

  return blocks
    // 只有课名、既没有周次也没有地点的，多半是表头残留或说明文字，不当课程
    .filter((b) => b.name && (b.roomRaw || b.weeks))
    .map((b) => {
      const weeks = b.weeks || null;
      const weekStart = weeks ? weekFirst(weeks) : null;
      const weekEnd = weeks ? weekLast(weeks) : null;
      return {
        name: b.name,
        teacher: b.teacher || '',
        day,
        weeks,
        sections: b.sections || null,
        weekStart,
        weekEnd,
        roomRaw: b.roomRaw || '',
        roomId: b.roomId || null,
        roomType: b.roomType || ''
      };
    });
}

// 单课程场景的解析入口：一格多条时只取第一条
function parseCell(raw, day) {
  return parseCellBlocks(raw, day)[0] || null;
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
        note: '教务系统备注栏列出，无固定时间地点'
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

// 周次可能是 3-18，也可能是 3-5,8-18 这种分段；取首尾各一个数字兜底给卡片用
function weekFirst(weeks) {
  const m = String(weeks).match(/\d+/);
  return m ? parseInt(m[0], 10) : null;
}

function weekLast(weeks) {
  const all = String(weeks).match(/\d+/g) || [];
  return all.length ? Math.max.apply(null, all.map((n) => parseInt(n, 10))) : null;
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
      const cellRaw = String(rows[r][Number(col)] || '').trim();
      parseCellBlocks(cellRaw, colDay[col]).forEach((one) => {
        one.block = block;
        one.id = 'p' + String(courses.length + 1).padStart(2, '0');
        one.rawText = cellRaw;
        one.mapped = one.roomId ? known[one.roomId] === true : false;
        one.floor = one.mapped ? Number(String(one.roomId).charAt(0)) : null;
        courses.push(one);
      });
    }
  }

  return { meta, courses, unscheduled };
}

function unmappedOf(courses) {
  const out = [];
  (courses || []).forEach((c) => {
    if (c.mapped === false && c.roomId) {
      out.push(c.roomRaw);
    }
  });
  return out;
}

// 不在 E 栋教学楼、没有室内路线的课（体育馆、操场等）
function offCampusOf(courses) {
  return (courses || []).filter((c) => !c.roomId && c.roomRaw);
}

module.exports = { parseRows, parseCell, parseCellBlocks, parseNotes, parseMeta, unmappedOf, offCampusOf, WEEKDAY, BLOCK_NUM };
