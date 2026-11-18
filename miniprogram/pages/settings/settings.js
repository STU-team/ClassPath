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
    weekIndex: 0
  },

  onShow() {
    this.load();
  },

  load() {
    const s = storage.getSettings();
    const weekNow = storage.getWeek().now;
    const totalWeeks = s.totalWeeks || 20;
    const weekPick = [];
    for (let i = 1; i <= totalWeeks; i++) {
      weekPick.push('第 ' + i + ' 周');
    }
    this.setData({
      name: s.name || '',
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

  saveName(e) {
    const name = e.detail.value.trim();
    if (!name) {
      this.setData({ name: storage.getSettings().name || '' });
      return;
    }
    storage.setSettings({ name });
    wx.setNavigationBarTitle({ title: name });
  },

  // 改开学时间后，顺手把当前周校准到按日期算出来的那一周
  changeTermStart(e) {
    const termStart = e.detail.value;
    const s = storage.getSettings();
    const week = timetableUtil.weekOfTerm(termStart, s.totalWeeks);
    storage.setSettings({ termStart });
    const weekPick = this.data.weekPick;
    const patch = { termStart };
    if (week) {
      storage.setWeek(week);
      patch.weekNow = week;
      patch.weekIndex = Math.min(weekPick.length - 1, week - 1);
    }
    this.setData(patch);
  },

  changeFirstDay(e) {
    const firstDay = Number(e.detail.value) === 1 ? 7 : 1;
    storage.setSettings({ firstDay });
    this.setData({ firstDayIndex: Number(e.detail.value) });
  },

  changeWeek(e) {
    const week = Number(e.detail.value) + 1;
    storage.setWeek(week);
    this.setData({ weekNow: week, weekIndex: Number(e.detail.value) });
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
    wx.navigateTo({ url: '/pages/import/import' });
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
