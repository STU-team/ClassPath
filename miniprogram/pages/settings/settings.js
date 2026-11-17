const storage = require('../../utils/storage');
const timetable = require('../../data/timetable');

Page({
  data: {
    weekNow: 1,
    courseCount: 0,
    showWeekend: true,
    times: timetable.DEFAULT_TIMES,
    usingDefaultTimes: true
  },

  onShow() {
    const settings = storage.getSettings();
    const saved = settings.times;
    const custom = Array.isArray(saved) && saved.length === timetable.DEFAULT_TIMES.length;
    this.setData({
      weekNow: storage.getWeek().now,
      courseCount: storage.getCourses().length,
      showWeekend: settings.showWeekend !== false,
      times: custom ? saved : timetable.DEFAULT_TIMES,
      usingDefaultTimes: !custom
    });
  },

  toggleWeekend(e) {
    const on = e.detail.value;
    storage.setSettings({ showWeekend: on });
    this.setData({ showWeekend: on });
  },

  changeTime(e) {
    const index = Number(e.currentTarget.dataset.index);
    const field = e.currentTarget.dataset.field;
    const times = this.data.times.slice();
    const patch = {};
    patch[field] = e.detail.value;
    times[index] = Object.assign({}, times[index], patch);
    storage.setSettings({ times });
    this.setData({ times, usingDefaultTimes: false });
  },

  resetTimes() {
    const self = this;
    wx.showModal({
      title: '恢复默认时间',
      content: '把 1-13 小节的时间改回预设',
      success(res) {
        if (!res.confirm) {
          return;
        }
        storage.setSettings({ times: timetable.DEFAULT_TIMES });
        self.setData({ times: timetable.DEFAULT_TIMES, usingDefaultTimes: true });
      }
    });
  }
});
