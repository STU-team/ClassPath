// 教务系统课表导出解析器（命令行入口）
// 用法：node parse_schedule_xls.cjs <课表.xls 或 .xlsx> [输出 json 路径]
// 解析规则只有一份：miniprogram/utils/parseSchedule.js，小程序导入页与这里共用。

const fs = require('fs');
const path = require('path');
const XLSX = require('../miniprogram/pkgImport/libs/xlsx.full.min.js');
const P = require('../miniprogram/utils/parseSchedule.js');

const DEFAULT_MAP = path.join(__dirname, '..', 'backend', 'building_E_simplified_map.json');

function readRows(file) {
  const wb = XLSX.read(fs.readFileSync(file), { type: 'buffer' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return {
    sheet: wb.SheetNames[0],
    rows: XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: true, defval: '' })
  };
}

function readRoomIds(mapPath) {
  if (!mapPath || !fs.existsSync(mapPath)) {
    return [];
  }
  const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  const ids = [];
  map.floors.forEach((f) => f.nodes.forEach((n) => ids.push(n.id)));
  return ids;
}

function parseWorkbook(file, mapPath) {
  const { sheet, rows } = readRows(file);
  const ids = readRoomIds(mapPath);
  const result = P.parseRows(rows, ids);
  return Object.assign({ sheet }, result);
}

if (require.main === module) {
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
    courses: result.courses.map((c, i) => ({
      id: 'c' + String(i + 1).padStart(2, '0'),
      name: c.name,
      teacher: c.teacher,
      day: c.day,
      block: c.block,
      sections: c.sections,
      weeks: c.weeks,
      weekStart: c.weekStart,
      weekEnd: c.weekEnd,
      roomRaw: c.roomRaw,
      roomId: c.roomId,
      floor: c.floor,
      roomType: c.roomType
    })),
    unscheduled: result.unscheduled
  };

  // 未命中的教室单独列出来，不允许静默丢弃
  const unmapped = result.courses.filter((c) => c.mapped === false && c.roomId);

  if (outArg) {
    fs.writeFileSync(outArg, JSON.stringify(payload, null, 2), 'utf8');
    console.log('written: ' + outArg);
  }
  console.log(JSON.stringify({
    parsed: result.courses.length,
    unscheduled: result.unscheduled.length,
    unmappedRooms: unmapped.map((c) => c.roomRaw),
    summary: payload.courses.map((c) => `周${c.day} 第${c.block}大节 ${c.name} ${c.teacher} ${c.roomId}`)
  }, null, 2));
} else {
  module.exports = { parseWorkbook };
}
