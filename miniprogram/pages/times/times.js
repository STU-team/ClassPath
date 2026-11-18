const storage = require('../../utils/storage');
const timetableUtil = require('../../utils/timetable');

const MINUTE_PICK = ['40', '45', '50'];
const HOURS = [];
const MINUTES = [];
for (let h = 0; h < 24; h++) {
  HOURS.push((h < 10 ? '0' : '') + h);
}
for (let m = 0; m < 60; m++) {
  MINUTES.push((m < 10 ? '0' : '') + m);
}

Page({
  data: {
    times: [],
    fixedDuration: true,
    minutePick: MINUTE_PICK,
    minuteIndex: 1,
    periodMinutes: 45,
    wheelVisible: false,
    wheelTitle: '',
    wheelLabels: [],
    wheelIndex: 0,
    wheelColumns: []
  },

  onLoad() {
    const s = storage.getSettings();
    const minutes = s.periodMinutes || 45;
    const pick = MINUTE_PICK.indexOf(String(minutes));
    this.setData({
      times: timetableUtil.normalizeTimes(s.times, s.periodsPerDay),
      fixedDuration: s.fixedDuration !== false,
      periodMinutes: minutes,
      minuteIndex: pick >= 0 ? pick : 1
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

  openMinutesWheel() {
    this.wheelKey = 'minutes';
    this.setData({
      wheelVisible: true,
      wheelTitle: '每节课时长',
      wheelLabels: MINUTE_PICK.map((m) => m + ' 分钟'),
      wheelIndex: this.data.minuteIndex,
      wheelColumns: []
    });
  },

  openTimeWheel(e) {
    const index = Number(e.currentTarget.dataset.index);
    const field = e.currentTarget.dataset.field;
    const value = this.data.times[index][field] || '08:00';
    const hm = value.split(':');
    this.wheelKey = 'time';
    this.timeTarget = { index, field };
    this.setData({
      wheelVisible: true,
      wheelTitle: '第 ' + (index + 1) + ' 节 ' + (field === 'start' ? '开始' : '结束') + '时间',
      wheelLabels: [],
      wheelIndex: 0,
      wheelColumns: [
        { labels: HOURS, index: Number(hm[0]) || 0 },
        { labels: MINUTES, index: Number(hm[1]) || 0 }
      ]
    });
  },

  onWheelCancel() {
    this.setData({ wheelVisible: false });
  },

  onWheelConfirm(e) {
    const detail = e.detail || {};
    this.setData({ wheelVisible: false });
    if (this.wheelKey === 'minutes') {
      this.changeMinutes({ detail: { value: detail.index } });
      return;
    }
    const indices = detail.indices || [];
    const target = this.timeTarget;
    if (!target) {
      return;
    }
    const value = HOURS[indices[0]] + ':' + MINUTES[indices[1]];
    this.changeTime({
      currentTarget: { dataset: { index: target.index, field: target.field } },
      detail: { value }
    });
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
    this.setData({ times: this.data.times.slice(0, this.data.times.length - 1) });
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
