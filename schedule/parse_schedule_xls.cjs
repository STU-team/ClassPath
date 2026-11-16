// 教务系统课表导出解析器（纯 JS，SheetJS）
// 用法：node parse_schedule_xls.cjs <课表.xls 或 .xlsx> [输出 json 路径]
// 逻辑与小程序端一致：读工作簿 -> 定位表头行/大节行 -> 每格拆四行文本 -> 统一字段 -> 校验地图节点

const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');

const DEFAULT_MAP = path.join(__dirname, '..', 'backend', 'building_E_simplified_map.json');
const WEEKDAY = { 星期一: 1, 星期二: 2, 星期三: 3, 星期四: 4, 星期五: 5, 星期六: 6, 星期日: 7 };
const BLOCK_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5 };

// 单个单元格 -> 课程记录（三行/四行文本，字段用正则识别，不依赖固定行序）
function parseCell(raw, day) {
  const lines = String(raw).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) return null;

  let weeks = null, sections = null, roomRaw = null, roomId = null, roomType = null;
  const others = [];

  for (const line of lines) {
    // 周次+节次：兼容 4-18([周])[01-02节] / 4-18(周)(01-02节) / 3【周】【06-07节】 / 1-15(单周)
    const wk = line.match(/(\d+(?:-\d+)?(?:\s*(?:单|双)周)?)[^\d]{0,4}周/);
    const sec = line.match(/(\d{2}(?:-\d{2})+|\d{2})\s*节/);
    if (wk && sec) {
      weeks = wk[1].replace(/\s/g, '');
      sections = sec[1];
      continue;
    }
    // 地点：东海岸-E教120-阶梯 / E教104-阶梯录播教室 / D教201
    const rm = line.match(/([A-Za-z]?教)\s*(\d{3})((?:-\S+)*)/);
    if (rm && !roomId) {
      roomRaw = line;
      roomId = rm[2];
      roomType = rm[3].replace(/^-/, '') || '';
      continue;
    }
    others.push(line);
  }

  if (!roomId) return null;
  const name = others[0] || '';
  const teacher = others[1] || '';
  if (!name) return null;

  const weekStart = weeks ? parseInt(weeks, 10) : null;
  const weekEnd = weeks ? (weeks.includes('-') ? parseInt(weeks.split('-')[1], 10) : parseInt(weeks, 10)) : null;

  return { name, teacher, day, weeks, sections, weekStart, weekEnd, roomRaw, roomId, roomType };
}

// 备注行 -> 无排课课程（例：高级算法原理实践 陈银冬,廖海泳 1-2周;）
function parseNotes(text) {
  return String(text).replace(/^[：:\s]+/, '').split(/[;；]/).map(s => s.trim()).filter(Boolean).map(s => {
    const m = s.match(/(\S+?)\s+([^\s]+)\s*(\d+(?:-\d+)?)\s*周/);
    if (!m) return { raw: s };
    return { name: m[1], teacher: m[2], weeks: m[3], note: '教务系统备注栏列出，无固定时间地点' };
  });
}

function parseMeta(lines) {
  const meta = {};
  for (const line of lines) {
    const who = line.match(/^\S+\s+(\S+)\s+学生个人课表/);
    if (who) meta.student = who[1];
    const kv = line.match(/学年学期|班级|专业|院系|打印日期/g);
    if (!kv) continue;
    const parts = line.split(/\s{2,}/).map(s => s.trim()).filter(Boolean);
    for (const p of parts) {
      const m = p.match(/(学年学期|班级|专业|院系|打印日期)[：:]\s*(.*)$/);
      if (m) meta[m[1]] = m[2].trim();
    }
  }
  return meta;
}

function parseWorkbook(file, mapPath) {
  const buf = fs.readFileSync(file); // 小程序端：换成 chooseMessageFile 拿到的 ArrayBuffer
  const wb = XLSX.read(buf, { type: 'buffer' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: true, defval: '' });

  const headerIdx = rows.findIndex(r => r.some(c => WEEKDAY[String(c).trim()]));
  if (headerIdx < 0) throw new Error('找不到星期表头行，导出格式可能变了');

  const colDay = {};
  rows[headerIdx].forEach((c, i) => {
    const k = String(c).trim();
    if (WEEKDAY[k]) colDay[i] = WEEKDAY[k];
  });

  const metaLines = rows.slice(0, headerIdx).map(r => r.filter(Boolean).join(' ')).filter(Boolean);
  const meta = parseMeta(metaLines);

  // 地图节点校验
  let nodeIds = new Set();
  let nodeType = {};
  if (mapPath && fs.existsSync(mapPath)) {
    const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
    map.floors.forEach(f => f.nodes.forEach(n => { nodeIds.add(n.id); nodeType[n.id] = n.type; }));
  }

  const courses = [];
  const unscheduled = [];

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const first = String(rows[r][0] || '').trim();
    const bm = first.match(/^([一二三四五六七八九])\s*[(（](\d{2}(?:,\d{2})*)[)）]/);
    if (!bm) {
      const joined = rows[r].filter(Boolean).join(' ');
      if (joined) unscheduled.push(...parseNotes(joined));
      continue;
    }
    const block = BLOCK_NUM[bm[1]];
    for (const col of Object.keys(colDay)) {
      const one = parseCell(rows[r][Number(col)], colDay[col]);
      if (!one) continue;
      one.block = block;
      one.id = 'c' + String(courses.length + 1).padStart(2, '0');
      if (nodeIds.size) {
        one.mapped = nodeIds.has(one.roomId);
        one.floor = one.mapped ? Number(one.roomId[0]) : null;
      }
      courses.push(one);
    }
  }

  return { meta, courses, unscheduled, headerIdx, sheet: wb.SheetNames[0] };
}

if (!process.argv[2]) {
  console.error('用法: node parse_schedule_xls.cjs <课表.xls 或 .xlsx> [输出 json 路径]');
  process.exit(1);
}
const fileArg = process.argv[2];
const outArg = process.argv[3];
const result = parseWorkbook(fileArg, DEFAULT_MAP);

const payload = {
  meta: Object.assign({
    school: '汕头大学',
    campus: '东海岸校区',
    building: 'E栋教学楼',
    term: result.meta['学年学期'] || '',
    student: result.meta.student || '',
    class: result.meta['班级'] || '',
    major: result.meta['专业'] || '',
    department: result.meta['院系'] || '',
    source: path.basename(fileArg),
    fieldNote: {
      day: '1=周一 ... 7=周日',
      block: '大节序号 1-5，对应 1:(01,02) 2:(03,04,05) 3:(06,07) 4:(08,09,10) 5:(11,12,13)',
      sections: '小节区间原文，如 03-04-05',
      weeks: '周次原文，如 4-18；1-15单周/双周写入 weeks 原样保留',
      roomId: '地图节点 id，规则：E教后三位数字，首位为楼层'
    }
  }, {}),
  courses: result.courses.map(c => ({
    id: c.id, name: c.name, teacher: c.teacher, day: c.day, block: c.block,
    sections: c.sections, weeks: c.weeks, weekStart: c.weekStart, weekEnd: c.weekEnd,
    roomRaw: c.roomRaw, roomId: c.roomId, floor: c.floor, roomType: c.roomType
  })),
  unscheduled: result.unscheduled
};

// 未命中的教室单独列出来，不允许静默丢弃
const unmapped = result.courses.filter(c => c.mapped === false);

if (outArg) {
  fs.writeFileSync(outArg, JSON.stringify(payload, null, 2), 'utf8');
  console.log('written: ' + outArg);
}
console.log(JSON.stringify({
  parsed: result.courses.length,
  unscheduled: result.unscheduled.length,
  unmappedRooms: unmapped.map(c => c.roomRaw),
  summary: payload.courses.map(c => `周${c.day} 第${c.block}大节 ${c.name} ${c.teacher} ${c.roomId}`)
}, null, 2));
