const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const seed = require('../../data/courses');

Page({
  data: {
    tab: 'today',
    weekNow: 1,
    dayLabel: '',
    todayCourses: [],
    weekDays: [],
    weekEmpty: true,
    usingSeed: false,
    weekMin: schedule.WEEK_MIN,
    weekMax: schedule.WEEK_MAX
  },

  onLoad() {
    this.courses = storage.getCourses();
    // 没导入过课表时先用内置种子，避免首页白屏
    if (this.courses.length === 0) {
      this.courses = seed.courses;
      this.setData({ usingSeed: true });
    }
    this.refresh();
  },

  onShow() {
    const week = storage.getWeek().now;
    if (week !== this.data.weekNow) {
      this.setData({ weekNow: week });
      this.refresh();
    }
  },

  refresh() {
    const week = this.data.weekNow;
    const today = schedule.todayIndex(new Date());
    const todayCourses = schedule.coursesOfDay(this.courses, today, week);
    const weekDays = schedule.buildWeekView(this.courses, week).map((item) =>
      Object.assign({}, item, { isToday: item.day === today })
    );
    this.setData({
      dayLabel: schedule.DAY_LABEL[today - 1],
      todayCourses,
      weekDays,
      weekEmpty: weekDays.every((d) => d.courses.length === 0)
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
  }
});
