const storage = require('../../utils/storage');
const timetableUtil = require('../../utils/timetable');

const MINUTE_PICK = ['40', '45', '50'];

Page({
  data: {
    times: [],
    fixedDuration: true,
    minutePick: MINUTE_PICK,
    minuteIndex: 1,
    periodMinutes: 45
  },

  onLoad() {
    const s = storage.getSettings();
    this.setData({
      times: timetableUtil.normalizeTimes(s.times, s.periodsPerDay),
      fixedDuration: s.fixedDuration !== false,
      periodMinutes: s.periodMinutes || 45,
      minuteIndex: MINUTE_PICK.indexOf(String(s.periodMinutes || 45)) >= 0
        ? MINUTE_PICK.indexOf(String(s.periodMinutes || 45))
        : 1
    });
  },

  toggleFixed(e) {
    const on = e.detail.value;
    const patch = { fixedDuration: on };
    if (on) {
      patch.times = timetableUtil.applyFixed(this.data.times, this.data.periodMinutes);
    }
    this.setData(patch);
  },

  changeMinutes(e) {
    const index = Number(e.detail.value);
    const minutes = Number(MINUTE_PICK[index]);
    const patch = { minuteIndex: index, periodMinutes: minutes };
    // 只有在「固定上课时长」打开时，改时长才顺延整张表
    if (this.data.fixedDuration) {
      patch.times = timetableUtil.applyFixed(this.data.times, minutes);
    }
    this.setData(patch);
  },

  // 固定时长模式下，改一节的时间会把后面的节次一并顺延
  changeTime(e) {
    const index = Number(e.currentTarget.dataset.index);
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value;
    const times = this.data.times.slice();

    if (!this.data.fixedDuration) {
      times[index] = Object.assign({}, times[index], { [field]: value });
      this.setData({ times });
      return;
    }

    const span = this.data.periodMinutes;
    const patch = {};
    if (field === 'start') {
      patch[`times[${index}].start`] = value;
      const end = timetableUtil.addMinutes(value, span);
      patch[`times[${index}].end`] = end;
      let prevEnd = end;
      for (let j = index + 1; j < times.length; j++) {
        const start = timetableUtil.addMinutes(prevEnd, timetableUtil.BREAK_MINUTES);
        patch[`times[${j}].start`] = start;
        patch[`times[${j}].end`] = timetableUtil.addMinutes(start, span);
        prevEnd = patch[`times[${j}].end`];
      }
    } else {
      patch[`times[${index}].end`] = value;
      let prevEnd = value;
      for (let j = index + 1; j < times.length; j++) {
        const start = timetableUtil.addMinutes(prevEnd, timetableUtil.BREAK_MINUTES);
        patch[`times[${j}].start`] = start;
        patch[`times[${j}].end`] = timetableUtil.addMinutes(start, span);
        prevEnd = patch[`times[${j}].end`];
      }
    }
    this.setData(patch);
  },

  addPeriod() {
    const times = this.data.times.slice();
    const last = times[times.length - 1];
    const start = last ? timetableUtil.addMinutes(last.end, timetableUtil.BREAK_MINUTES) : '08:00';
    times.push({
      no: times.length + 1,
      start,
      end: timetableUtil.addMinutes(start, this.data.periodMinutes)
    });
    this.setData({ times });
  },

  removePeriod() {
    if (this.data.times.length <= 1) {
      return;
    }
    const times = this.data.times.slice(0, this.data.times.length - 1);
    this.setData({ times });
  },

  save() {
    const ok = storage.setSettings({
      times: this.data.times,
      periodsPerDay: this.data.times.length,
      fixedDuration: this.data.fixedDuration,
      periodMinutes: this.data.periodMinutes
    });
    if (!ok) {
      wx.showToast({ title: '保存失败，请重试', icon: 'none' });
      return;
    }
    wx.navigateBack();
  }
});
