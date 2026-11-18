/**
 * 本地存储统一入口。
 * 键：cp.timetables 多套课表、cp.courses 旧版单套课表（只用于迁移）、
 *     cp.settings 设置、cp.week 周次、cp.import.last 上次导入记录。
 * 页面只通过这里读写，不直接调 wx.getStorageSync，以后换存储方式只改这一个文件。
 *
 * 落库格式统一为 { v: 版本号, d: 数据 }，数据外面套一层版本，方便识别旧数据。
 */

const VERSION = 2;
const LEGACY_VERSION = 1;

const KEYS = {
  courses: 'cp.courses',
  timetables: 'cp.timetables',
  lastImport: 'cp.import.last',
  settings: 'cp.settings',
  week: 'cp.week'
};

const SPEC = {
  [KEYS.courses]: {
    version: LEGACY_VERSION,
    fallback: () => [],
    valid: (d) => Array.isArray(d)
  },
  // { active: 课表 id, items: [{ id, name, term, importedAt, courses, meta }] }
  [KEYS.timetables]: {
    version: VERSION,
    fallback: () => ({ active: '', items: [] }),
    valid: (d) => !!d && typeof d === 'object' && Array.isArray(d.items)
  },
  [KEYS.lastImport]: {
    version: VERSION,
    fallback: () => null,
    valid: (d) => !!d && typeof d === 'object' && typeof d.at === 'number'
  },
  [KEYS.settings]: {
    version: VERSION,
    fallback: () => ({
      term: '',
      termStart: '',
      className: '',
      major: '',
      name: '我的课表',
      firstDay: 1,
      showSaturday: true,
      showSunday: true,
      // 网格线：none 无线、dashed 虚线、solid 实线
      gridLine: 'none',
      periodsPerDay: 13,
      totalWeeks: 20,
      rowHeight: 96,
      radius: 8,
      fontSize: 20,
      fixedDuration: true,
      periodMinutes: 45,
      times: []
    }),
    valid: (d) => !!d && typeof d === 'object' && !Array.isArray(d)
  },
  [KEYS.week]: {
    version: VERSION,
    fallback: () => ({ now: 1 }),
    valid: (d) => !!d && typeof d === 'object' && Number.isInteger(d.now) && d.now >= 1
  }
};

// 读取：拿不到、格式不对、版本对不上，都退回落空值，绝不抛错
function read(key) {
  const spec = SPEC[key];
  let raw;
  try {
    raw = wx.getStorageSync(key);
  } catch (err) {
    return spec.fallback();
  }
  if (!raw) {
    return spec.fallback();
  }

  // 兼容两种形态：新格式的信封 { v, d }，以及早期直接平铺的数据（版本记 0）
  let data;
  let version;
  if (typeof raw === 'object' && raw.v !== undefined && raw.d !== undefined) {
    data = raw.d;
    version = raw.v;
  } else {
    data = raw;
    version = 0;
  }

  if (!spec.valid(data)) {
    return spec.fallback();
  }

  // 旧版本但结构仍然合法：数据一条不丢，只把版本号补成新的
  if (version !== spec.version) {
    try {
      wx.setStorageSync(key, { v: spec.version, d: data });
    } catch (err) {
      // 写回失败不影响本次读取，下次再补
    }
  }
  return data;
}

// 写入：结构不合法的数据直接拒绝，避免把脏数据落库
function write(key, data) {
  const spec = SPEC[key];
  if (!spec.valid(data)) {
    return false;
  }
  try {
    wx.setStorageSync(key, { v: spec.version, d: data });
    return true;
  } catch (err) {
    return false;
  }
}

// 补齐缺失字段，防止旧数据少键时页面取到 undefined
function mergeSettings(saved) {
  return repairSettings(Object.assign(SPEC[KEYS.settings].fallback(), saved));
}

// 早期设置页把选择器下标直接当数值存了（选「120」存成 4），
// 读出来会把整张网格压成一条缝，这里统一按合法值修一遍
// 网格线只认三个值，旧数据或手改过的值一律回到无线
function repairGridLine(v) {
  return v === 'dashed' || v === 'solid' ? v : 'none';
}

function repairSettings(s) {
  s.gridLine = repairGridLine(s.gridLine);
  if (s.rowHeight < 48 || s.rowHeight > 200) {
    const list = [72, 84, 96, 108, 120];
    s.rowHeight = list[s.rowHeight] || 96;
  }
  // 圆角与字号同理：落库值只可能是 0/4/8/12/16 和 18/20/22，其他值当旧下标还原
  const radiusList = [0, 4, 8, 12, 16];
  if (radiusList.indexOf(s.radius) < 0) {
    s.radius = radiusList[s.radius] !== undefined ? radiusList[s.radius] : 8;
  }
  const fontList = [18, 20, 22];
  if (fontList.indexOf(s.fontSize) < 0) {
    s.fontSize = fontList[s.fontSize] || 20;
  }
  if (s.periodsPerDay < 4 || s.periodsPerDay > 16) {
    s.periodsPerDay = 13;
  }
  return s;
}

// 旧版只有一套课表（cp.courses）：第一次读到多课表时把它并进来，不丢数据
function migrateLegacy(store) {
  if (store.items.length) {
    return store;
  }
  const legacy = read(KEYS.courses);
  if (!legacy.length) {
    return store;
  }
  const name = read(KEYS.settings).name || '我的课表';
  const next = {
    active: 'tt1',
    items: [{ id: 'tt1', name, term: '', importedAt: 0, courses: legacy, meta: {} }]
  };
  if (write(KEYS.timetables, next)) {
    // 迁移成功后删掉旧键，避免两处数据各说各话
    try {
      wx.removeStorageSync(KEYS.courses);
    } catch (err) {
      // 删不掉只是留个废弃键，读取已不再依赖它
    }
  }
  return next;
}

function readTimetables() {
  return migrateImportRecord(migrateLegacy(read(KEYS.timetables)));
}

// 旧版把导入记录单独存了一份（cp.import.last），并进当前课表后删掉旧键
function migrateImportRecord(store) {
  let legacy;
  try {
    legacy = wx.getStorageSync(KEYS.lastImport);
  } catch (err) {
    return store;
  }
  if (!legacy) {
    return store;
  }
  const data = legacy.d || legacy;
  const item = store.items.filter((t) => t.id === store.active)[0];
  if (item && data && data.at) {
    item.imports = item.imports || [];
    const dup = item.imports.some((r) => r.at === data.at);
    if (!dup) {
      item.imports.push({
        at: data.at,
        fileName: data.fileName || '',
        count: data.count || 0,
        mode: data.mode || 'new',
        filePath: data.filePath || ''
      });
      saveTimetables(store);
      item.imports.sort((a, b) => b.at - a.at);
    }
  }
  try {
    wx.removeStorageSync(KEYS.lastImport);
  } catch (err) {
    // 删不掉不影响读取，下次再试
  }
  return store;
}

function saveTimetables(store) {
  return write(KEYS.timetables, store);
}

// 课表列表给页面用，不带课表内容，避免一次 setData 太大
function getTimetables() {
  const store = readTimetables();
  return {
    active: store.active,
    items: store.items.map((t) => ({
      id: t.id,
      name: t.name,
      term: t.term || '',
      count: (t.courses || []).length,
      importedAt: t.importedAt || 0
    }))
  };
}

function getActiveTimetable() {
  const store = readTimetables();
  return store.items.filter((t) => t.id === store.active)[0] || null;
}

function getActiveName() {
  const t = getActiveTimetable();
  return t ? t.name : '';
}

function setActiveTimetable(id) {
  const store = readTimetables();
  if (!store.items.some((t) => t.id === id)) {
    return false;
  }
  store.active = id;
  return saveTimetables(store);
}

function uniqueName(base, items) {
  const want = base || '我的课表';
  if (!items.some((t) => t.name === want)) {
    return want;
  }
  let i = 2;
  while (items.some((t) => t.name === want + ' ' + i)) {
    i += 1;
  }
  return want + ' ' + i;
}

function nextId(store) {
  const used = {};
  store.items.forEach((t) => {
    used[t.id] = true;
  });
  let i = store.items.length + 1;
  while (used['tt' + i]) {
    i += 1;
  }
  return 'tt' + i;
}

// 新建一套并切过去，返回 id
function addTimetable(baseName, courses, meta) {
  const store = readTimetables();
  const item = {
    id: nextId(store),
    name: uniqueName(baseName, store.items),
    term: (meta && meta['学年学期']) || '',
    importedAt: Date.now(),
    courses: courses || [],
    meta: meta || {}
  };
  store.items.push(item);
  store.active = item.id;
  return saveTimetables(store) ? item.id : '';
}

function renameTimetable(id, name) {
  const store = readTimetables();
  const item = store.items.filter((t) => t.id === id)[0];
  const want = String(name || '').trim();
  if (!item || !want) {
    return false;
  }
  if (store.items.some((t) => t.id !== id && t.name === want)) {
    return false;
  }
  item.name = want;
  return saveTimetables(store);
}

function removeTimetable(id) {
  const store = readTimetables();
  const left = store.items.filter((t) => t.id !== id);
  if (left.length === store.items.length) {
    return false;
  }
  if (store.active === id) {
    store.active = left.length ? left[0].id : '';
  }
  store.items = left;
  return saveTimetables(store);
}

function getCourses() {
  const t = getActiveTimetable();
  return t ? t.courses || [] : [];
}

// 键是否存在。用来区分「从没导入过课表」和「用户把课表删空了」：
// 两者都是空数组，但前者首页要进导入引导，后者直接给空课表。
function hasCourses() {
  return !!getActiveTimetable();
}

function setCourses(list) {
  const store = readTimetables();
  const item = store.items.filter((t) => t.id === store.active)[0];
  if (!item) {
    return !!addTimetable(read(KEYS.settings).name || '我的课表', list, {});
  }
  item.courses = list;
  return saveTimetables(store);
}

function clearCourses() {
  return setCourses([]);
}

// 导入记录挂在课表上，切到哪套就看哪套导过什么；每套只留最近 5 条
function addImportRecord(record, timetableId) {
  const store = readTimetables();
  const id = timetableId || store.active;
  const item = store.items.filter((t) => t.id === id)[0];
  if (!item) {
    return false;
  }
  const entry = Object.assign({}, record, { at: record.at || Date.now() });
  // 覆盖导入等于换了个来源，旧文件的记录不该再留着当"这套课表来自哪"
  item.imports = record.mode === 'overwrite' ? [entry] : [entry].concat(item.imports || []).slice(0, 5);
  item.importedAt = entry.at;
  return saveTimetables(store);
}

function getImportRecords(timetableId) {
  const store = readTimetables();
  const id = timetableId || store.active;
  const item = store.items.filter((t) => t.id === id)[0];
  return item ? item.imports || [] : [];
}

function getLastImport() {
  return read(KEYS.lastImport);
}

function setLastImport(info) {
  return write(KEYS.lastImport, Object.assign({}, info, { at: Date.now() }));
}

// 清掉本机保存的全部东西，回到「全新安装」：课表、设置、周次一起删，
// 删完之后 hasCourses() 为假，首页才会重新进导入引导
function resetAll() {
  try {
    wx.removeStorageSync(KEYS.courses);
    wx.removeStorageSync(KEYS.timetables);
    wx.removeStorageSync(KEYS.lastImport);
    wx.removeStorageSync(KEYS.settings);
    wx.removeStorageSync(KEYS.week);
    return true;
  } catch (err) {
    return false;
  }
}

function getSettings() {
  return mergeSettings(read(KEYS.settings));
}

function setSettings(patch) {
  return write(KEYS.settings, Object.assign(getSettings(), patch || {}));
}

// 周次带一个「自动」标记：auto 为真表示跟着开学日期算，
// 用户自己翻到某一周之后 auto 变假，下次进来就停在他看的那一周
function getWeek() {
  const w = read(KEYS.week);
  return { now: w.now, auto: w.auto !== false };
}

function setWeek(now, auto) {
  const n = Number(now);
  if (!Number.isInteger(n) || n < 1) {
    return false;
  }
  return write(KEYS.week, { now: n, auto: auto !== false });
}

module.exports = {
  KEYS,
  VERSION,
  getCourses,
  setCourses,
  clearCourses,
  hasCourses,
  resetAll,
  getTimetables,
  getActiveTimetable,
  getActiveName,
  setActiveTimetable,
  addTimetable,
  renameTimetable,
  removeTimetable,
  getLastImport,
  setLastImport,
  addImportRecord,
  getImportRecords,
  getSettings,
  setSettings,
  getWeek,
  setWeek
};
