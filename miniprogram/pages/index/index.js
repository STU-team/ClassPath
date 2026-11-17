const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const timetableUtil = require('../../utils/timetable');
const seed = require('../../data/courses');
const timetable = require('../../data/timetable');

Page({
  data: {
    tab: 'today',
    weekNow: 1,
    dayLabel: '',
    todayCourses: [],
    rows: [],
    cols: [],
    rowH: 96,
    radius: 8,
    gridHeight: 1248,
    showWeekend: true,
    weekEmpty: true,
    usingSeed: false,
    canJumpToday: false,
    weekMin: schedule.WEEK_MIN,
    weekMax: schedule.WEEK_MAX
  },

  onShow() {
    this.loadCourses();
    this.loadSettings();
    this.setData({ weekNow: storage.getWeek().now });
    this.refresh();
  },

  loadCourses() {
    if (storage.hasCourses()) {
      this.courses = storage.getCourses();
      this.setData({ usingSeed: false });
      return;
    }
    // 从没导入也没编辑过时用内置种子，避免首页白屏
    this.courses = seed.courses;
    this.setData({ usingSeed: true });
  },

  loadSettings() {
    const settings = storage.getSettings();
    this.settings = settings;
    this.times = timetableUtil.normalizeTimes(settings.times, settings.periodsPerDay || timetable.DEFAULT_TIMES.length);
    this.setData({
      rowH: settings.rowHeight,
      radius: settings.radius,
      gridHeight: (settings.periodsPerDay || this.times.length) * settings.rowHeight,
      weekMax: settings.totalWeeks || schedule.WEEK_MAX
    });
    wx.setNavigationBarTitle({ title: settings.name || 'ClassPath' });
  },

  refresh() {
    const week = this.data.weekNow;
    const today = schedule.todayIndex(new Date());
    const settings = this.settings;
    const grid = schedule.buildGrid(this.courses, week, {
      times: this.times,
      rowH: settings.rowHeight,
      showSaturday: settings.showSaturday,
      showSunday: settings.showSunday,
      firstDay: settings.firstDay
    });
    this.setData({
      dayLabel: schedule.DAY_LABEL[today - 1],
      todayCourses: schedule.coursesOfDay(this.courses, today, week),
      rows: grid.rows,
      cols: grid.cols,
      weekEmpty: grid.cols.every((c) => c.blocks.length === 0),
      canJumpToday: !!timetableUtil.weekOfTerm(settings.termStart, settings.totalWeeks)
    });
  },

  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  changeWeek(e) {
    const next = schedule.clampWeek(this.data.weekNow + Number(e.currentTarget.dataset.delta));
    if (next === this.data.weekNow) {
      return;
    }
    storage.setWeek(next);
    this.setData({ weekNow: next });
    this.refresh();
  },

  // 点了周次：按开学日期算回当前周
  jumpToday() {
    const target = timetableUtil.weekOfTerm(this.settings.termStart, this.settings.totalWeeks);
    if (!target || target === this.data.weekNow) {
      return;
    }
    storage.setWeek(target);
    this.setData({ weekNow: target });
    this.refresh();
  },

  // 单击已有课程：进编辑页
  onTapCourse(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/edit/edit?id=' + id });
  },

  // 单击空格：按这一格所在的星期与大节新建课程
  onTapEmpty(e) {
    const day = Number(e.currentTarget.dataset.day);
    const block = schedule.blockOfRow(Number(e.currentTarget.dataset.row));
    wx.navigateTo({ url: '/pages/edit/edit?day=' + day + '&block=' + block });
  },

  // 长按已有课程：查看这门课要去哪个教室
  onLongPressCourse(e) {
    const id = e.currentTarget.dataset.id;
    const course = this.courses.filter((c) => c.id === id)[0];
    if (!course) {
      return;
    }
    wx.showModal({
      title: course.name,
      content: course.teacher + ' · E教' + course.roomId + '（' + course.floor + '楼）\n路线功能等地图引擎接入后开放',
      showCancel: false,
      confirmText: '知道了'
    });
  }
});
