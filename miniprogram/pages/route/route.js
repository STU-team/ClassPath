const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const timetableUtil = require('../../utils/timetable');
const seed = require('../../data/courses');

Page({
  data: {
    course: null,
    weekText: '',
    timeText: '',
    floor: 0
  },

  onLoad(query) {
    const list = storage.hasCourses() ? storage.getCourses() : seed.courses;
    const course = list.filter((c) => c.id === query.id)[0];
    if (!course) {
      wx.showToast({ title: '没找到这门课', icon: 'none' });
      return;
    }
    const settings = storage.getSettings();
    const times = timetableUtil.normalizeTimes(settings.times, settings.periodsPerDay);
    this.setData({
      course,
      weekText: schedule.weekTextOf(course),
      timeText: schedule.timeTextOf(course, times),
      floor: course.floor
    });
    wx.setNavigationBarTitle({ title: course.name });
  }
});
