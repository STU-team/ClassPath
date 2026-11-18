/**
 * 本地存储统一入口。
 * 三组键：cp.courses 课表、cp.settings 设置、cp.week 周次。
 * 页面只通过这里读写，不直接调 wx.getStorageSync，以后换存储方式只改这一个文件。
 *
 * 落库格式统一为 { v: 版本号, d: 数据 }，数据外面套一层版本，方便识别旧数据。
 */

const VERSION = 1;

const KEYS = {
  courses: 'cp.courses',
  settings: 'cp.settings',
  week: 'cp.week'
};

const SPEC = {
  [KEYS.courses]: {
    version: VERSION,
    fallback: () => [],
    valid: (d) => Array.isArray(d)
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

function getCourses() {
  return read(KEYS.courses);
}

// 键是否存在。用来区分「从没导入过课表」和「用户把课表删空了」：
// 两者都是空数组，但前者首页要进导入引导，后者直接给空课表。
function hasCourses() {
  try {
    return !!wx.getStorageSync(KEYS.courses);
  } catch (err) {
    return false;
  }
}

// 清掉本机保存的全部东西，回到「全新安装」：课表、设置、周次一起删，
// 删完之后 hasCourses() 为假，首页才会重新进导入引导
function resetAll() {
  try {
    wx.removeStorageSync(KEYS.courses);
    wx.removeStorageSync(KEYS.settings);
    wx.removeStorageSync(KEYS.week);
    return true;
  } catch (err) {
    return false;
  }
}

function setCourses(list) {
  return write(KEYS.courses, list);
}

function clearCourses() {
  return write(KEYS.courses, []);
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
  getSettings,
  setSettings,
  getWeek,
  setWeek
};
