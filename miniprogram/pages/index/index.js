const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const seed = require('../../data/courses');
const timetable = require('../../data/timetable');

const ROW_H = 96;

Page({
  data: {
    tab: 'today',
    weekNow: 1,
    dayLabel: '',
    todayCourses: [],
    rows: [],
    cols: [],
    rowH: ROW_H,
    showWeekend: true,
    weekEmpty: true,
    usingSeed: false,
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
    const saved = settings.times;
    this.times = Array.isArray(saved) && saved.length === timetable.DEFAULT_TIMES.length
      ? saved
      : timetable.DEFAULT_TIMES;
    this.setData({ showWeekend: settings.showWeekend !== false });
  },

  refresh() {
    const week = this.data.weekNow;
    const today = schedule.todayIndex(new Date());
    const grid = schedule.buildGrid(this.courses, week, {
      times: this.times,
      showWeekend: this.data.showWeekend,
      rowH: ROW_H
    });
    this.setData({
      dayLabel: schedule.DAY_LABEL[today - 1],
      todayCourses: schedule.coursesOfDay(this.courses, today, week),
      rows: grid.rows,
      cols: grid.cols,
      weekEmpty: grid.cols.every((c) => c.blocks.length === 0)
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
