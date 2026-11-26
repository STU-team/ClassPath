const storage = require('../../utils/storage');
const timetableUtil = require('../../utils/timetable');

const FIRST_DAY_PICK = ['周一', '周日'];
const ROW_PICK = ['72', '84', '96', '108', '120'];
const RADIUS_PICK = ['0', '4', '8', '12', '16'];
const FONT_PICK = ['18', '20', '22'];
const FONT_LABEL = ['小', '标准', '大'];
const GRID_PICK = ['无网格线', '虚线', '实线'];
const GRID_VALUE = ['none', 'dashed', 'solid'];
const PERIOD_PICK = [];
for (let i = 1; i <= 13; i++) {
  PERIOD_PICK.push(i + ' 节');
}
const TOTAL_WEEK_PICK = [];
for (let i = 1; i <= 30; i++) {
  TOTAL_WEEK_PICK.push(i + ' 周');
}
const TERM_YEAR_FROM = 2020;
const TERM_YEAR_TO = 2035;
const TERM_YEARS = [];
for (let y = TERM_YEAR_FROM; y <= TERM_YEAR_TO; y++) {
  TERM_YEARS.push(y + ' 年');
}
const TERM_MONTHS = [];
const TERM_DAYS = [];
for (let m = 1; m <= 12; m++) {
  TERM_MONTHS.push(m + ' 月');
}
for (let d = 1; d <= 31; d++) {
  TERM_DAYS.push((d < 10 ? '0' + d : '' + d) + ' 日');
}

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

// 单列滚筒映射：标题、选项、当前下标、确定后走哪个写入函数
const WHEELS = {
  firstDay: { title: '每周起始日', labels: 'firstDayPick', index: 'firstDayIndex', handler: 'changeFirstDay' },
  week: { title: '当前周', labels: 'weekPick', index: 'weekIndex', handler: 'changeWeek' },
  totalWeeks: { title: '学期周数', labels: 'totalWeekPick', index: 'totalWeekIndex', handler: 'changeTotalWeeks' },
  periods: { title: '一天课程节数', labels: 'periodPick', index: 'periodIndex', handler: 'changePeriods' },
  rowHeight: { title: '课程格子高度', labels: 'rowPick', index: 'rowIndex', handler: 'changeRowHeight' },
  radius: { title: '格子圆角', labels: 'radiusPick', index: 'radiusIndex', handler: 'changeRadius' },
  font: { title: '课程字号', labels: 'fontPick', index: 'fontIndex', handler: 'changeFont' },
  gridLine: { title: '网格线', labels: 'gridPick', index: 'gridIndex', handler: 'changeGridLine' }
};

function indexOfValue(options, value, fallback) {
  const i = options.indexOf(String(value));
  return i >= 0 ? i : fallback;
}

Page({
  data: {
    name: '',
    termStart: '',
    weekNow: 1,
    courseCount: 0,
    firstDayPick: FIRST_DAY_PICK,
    firstDayIndex: 0,
    rowPick: ROW_PICK,
    rowIndex: 2,
    radiusPick: RADIUS_PICK,
    radiusIndex: 2,
    fontPick: FONT_LABEL,
    fontIndex: 1,
    gridPick: GRID_PICK,
    gridIndex: 0,
    periodPick: PERIOD_PICK,
    periodIndex: 12,
    totalWeekPick: TOTAL_WEEK_PICK,
    totalWeekIndex: 19,
    showSaturday: true,
    showSunday: true,
    weekPick: [],
    weekIndex: 0,
    wheelVisible: false,
    wheelTitle: '',
    wheelLabels: [],
    wheelIndex: 0,
    wheelColumns: []
  },

  onShow() {
    // 自定义 tabBar：进来时把「设置」点亮
    if (this.getTabBar && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1, hidden: false });
    }
    this.load();
  },

  // tabBar 在页面栈之外，页面里的 z-index 压不过它：
  // 滚筒面板的确定按钮正好落在底部 88rpx 里，不藏 tabBar 就会被盖住。
  setTabBarHidden(hidden) {
    const bar = this.getTabBar && this.getTabBar();
    if (bar) {
      bar.setData({ hidden });
    }
  },

  // 开着滚筒切走（比如系统返回、跳去别的页）时，别让 tabBar 一直藏着：
  // 页面被隐藏后没有机会再执行确定/取消，回来时 onShow 会重新亮出来，
  // 但在这之前的切换动画里 tabBar 是缺失的，所以在这里收一次。
  onHide() {
    this.setData({ wheelVisible: false });
    this.setTabBarHidden(false);
  },

  load() {
    const s = storage.getSettings();
    const totalWeeks = s.totalWeeks || 20;
    // 跟首页同一条规则：没手动翻过就按开学日期算当前周
    const stored = storage.getWeek();
    const computed = timetableUtil.weekOfTerm(s.termStart, totalWeeks);
    const weekNow = stored.auto !== false && computed ? computed : stored.now;
    const weekPick = [];
    for (let i = 1; i <= totalWeeks; i++) {
      weekPick.push('第 ' + i + ' 周');
    }
    this.setData({
      name: storage.getActiveName() || s.name || '',
      termStart: s.termStart || '',
      weekNow,
      courseCount: storage.getCourses().length,
      firstDayIndex: s.firstDay === 7 ? 1 : 0,
      rowIndex: indexOfValue(ROW_PICK, s.rowHeight, 2),
      radiusIndex: indexOfValue(RADIUS_PICK, s.radius, 2),
      fontIndex: indexOfValue(FONT_PICK, s.fontSize, 1),
      gridIndex: Math.max(0, GRID_VALUE.indexOf(s.gridLine || 'none')),
      periodIndex: indexOfValue(PERIOD_PICK.map((t) => t.replace(' 节', '')), s.periodsPerDay, 12),
      totalWeekIndex: totalWeeks - 1,
      showSaturday: s.showSaturday !== false,
      showSunday: s.showSunday !== false,
      weekPick,
      weekIndex: Math.min(weekPick.length - 1, Math.max(0, weekNow - 1))
    });
  },

  // 改的是当前这套课表的名字，首页顶部与导航栏跟着变
  saveName(e) {
    const name = e.detail.value.trim();
    const active = storage.getActiveTimetable();
    if (!name) {
      this.setData({ name: active ? active.name : '' });
      return;
    }
    if (active && !storage.renameTimetable(active.id, name)) {
      this.setData({ name: active.name });
      wx.showToast({ title: '这个名字已经被用了', icon: 'none' });
      return;
    }
    if (!active) {
      storage.setSettings({ name });
    }
    wx.setNavigationBarTitle({ title: name });
  },

  goTimetables() {
    wx.navigateTo({ url: '/pages/timetables/timetables' });
  },

  // 改开学时间后，顺手把当前周校准到按日期算出来的那一周
  changeTermStart(e) {
    this.applyTermStart(e.detail.value);
  },

  applyTermStart(termStart) {
    const s = storage.getSettings();
    const week = timetableUtil.weekOfTerm(termStart, s.totalWeeks);
    storage.setSettings({ termStart });
    const patch = { termStart };
    if (week) {
      storage.setWeek(week, true);
      patch.weekNow = week;
      patch.weekIndex = Math.min(this.data.weekPick.length - 1, week - 1);
    }
    this.setData(patch);
  },

  // 开学时间：年 / 月 / 日三列滚筒，没设置过就从今天起
  openTermWheel() {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(this.data.termStart || '');
    const now = new Date();
    const year = parts ? Number(parts[1]) : now.getFullYear();
    const month = parts ? Number(parts[2]) : now.getMonth() + 1;
    const day = parts ? Number(parts[3]) : now.getDate();
    this.wheelKey = 'termStart';
    this.setTabBarHidden(true);
    this.setData({
      wheelVisible: true,
      wheelTitle: '开学时间',
      wheelLabels: [],
      wheelIndex: 0,
      wheelColumns: [
        { labels: TERM_YEARS, index: Math.max(0, year - TERM_YEAR_FROM) },
        { labels: TERM_MONTHS, index: month - 1 },
        { labels: TERM_DAYS, index: Math.min(day - 1, daysInMonth(year, month) - 1) }
      ]
    });
  },

  applyTermIndices(indices) {
    const year = TERM_YEAR_FROM + (Number(indices[0]) || 0);
    const month = (Number(indices[1]) || 0) + 1;
    const day = Math.min((Number(indices[2]) || 0) + 1, daysInMonth(year, month));
    this.applyTermStart(year + '-' + pad2(month) + '-' + pad2(day));
  },

  // 打开滚筒：按这一行当前的选中项停住
  openWheel(e) {
    const key = e.currentTarget.dataset.key;
    const cfg = WHEELS[key];
    if (!cfg) {
      return;
    }
    const labels = this.data[cfg.labels] || [];
    const index = Math.max(0, Math.min(labels.length - 1, Number(this.data[cfg.index]) || 0));
    this.wheelKey = key;
    this.setTabBarHidden(true);
    this.setData({
      wheelVisible: true,
      wheelTitle: cfg.title,
      wheelLabels: labels,
      wheelIndex: index,
      wheelColumns: []
    });
  },

  onWheelCancel() {
    this.setData({ wheelVisible: false });
    this.setTabBarHidden(false);
  },

  // 滚筒按下确定：开学时间走三列，其余交给原来的写入函数
  onWheelConfirm(e) {
    const detail = e.detail || {};
    this.setData({ wheelVisible: false });
    this.setTabBarHidden(false);
    if (this.wheelKey === 'termStart') {
      this.applyTermIndices(detail.indices || []);
      return;
    }
    const cfg = WHEELS[this.wheelKey];
    if (!cfg) {
      return;
    }
    this[cfg.handler]({ detail: { value: Number(detail.index) } });
  },

  changeFirstDay(e) {
    const firstDay = Number(e.detail.value) === 1 ? 7 : 1;
    storage.setSettings({ firstDay });
    this.setData({ firstDayIndex: Number(e.detail.value) });
  },

  // 改「当前周」：周次由开学日期推算，所以要动开学日期。
  // 选第 N 周等于声明「今天是第 N 周」，把开学日整周平移过去（星期几不变），
  // 首页用新日期算出来正好是 N，不会再标「非本周」。
  // 平移完交还给自动：下周进来自然变成 N+1，不会永远钉在这一周。
  changeWeek(e) {
    const week = Number(e.detail.value) + 1;
    const s = storage.getSettings();
    const aligned = timetableUtil.termStartForWeek(s.termStart, week);
    if (aligned) {
      storage.setSettings({ termStart: aligned });
      storage.setWeek(week, true);
      this.setData({ termStart: aligned, weekNow: week, weekIndex: week - 1 });
      return;
    }
    // 还没设开学日期，无从校准，只能先记住这一周
    storage.setWeek(week, false);
    this.setData({ weekNow: week, weekIndex: week - 1 });
  },

  changePeriods(e) {
    const periods = Number(e.detail.value) + 1;
    storage.setSettings({ periodsPerDay: periods });
    this.setData({ periodIndex: Number(e.detail.value) });
  },

  changeTotalWeeks(e) {
    const total = Number(e.detail.value) + 1;
    const weekPick = [];
    for (let i = 1; i <= total; i++) {
      weekPick.push('第 ' + i + ' 周');
    }
    storage.setSettings({ totalWeeks: total });
    this.setData({ totalWeekIndex: Number(e.detail.value), weekPick });
  },

  changeRowHeight(e) {
    const index = Number(e.detail.value);
    storage.setSettings({ rowHeight: Number(ROW_PICK[index]) });
    this.setData({ rowIndex: index });
  },

  changeRadius(e) {
    const index = Number(e.detail.value);
    storage.setSettings({ radius: Number(RADIUS_PICK[index]) });
    this.setData({ radiusIndex: index });
  },

  changeFont(e) {
    const index = Number(e.detail.value);
    storage.setSettings({ fontSize: Number(FONT_PICK[index]) });
    this.setData({ fontIndex: index });
  },

  changeGridLine(e) {
    const index = Number(e.detail.value);
    storage.setSettings({ gridLine: GRID_VALUE[index] });
    this.setData({ gridIndex: index });
  },

  toggleSaturday(e) {
    storage.setSettings({ showSaturday: e.detail.value });
    this.setData({ showSaturday: e.detail.value });
  },

  toggleSunday(e) {
    storage.setSettings({ showSunday: e.detail.value });
    this.setData({ showSunday: e.detail.value });
  },

  goTimes() {
    wx.navigateTo({ url: '/pages/times/times' });
  },

  goCourses() {
    wx.navigateTo({ url: '/pages/courses/courses' });
  },

  goImport() {
    wx.navigateTo({ url: '/pkgImport/pages/import/import' });
  },

  // 回到「刚装好」的状态：课表、设置、周次一起清掉，首页会重新显示导入引导
  resetAll() {
    const self = this;
    wx.showModal({
      title: '重置本地数据',
      content: '会删掉这台设备上保存的课表、设置和周次，回到刚安装的样子。导入的文件不受影响。',
      confirmText: '重置',
      success(res) {
        if (!res.confirm) {
          return;
        }
        if (!storage.resetAll()) {
          wx.showToast({ title: '重置失败，请重试', icon: 'none' });
          return;
        }
        self.load();
        wx.showToast({ title: '已重置', icon: 'none' });
      }
    });
  }
});
