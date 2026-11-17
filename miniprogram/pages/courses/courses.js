const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const seed = require('../../data/courses');

Page({
  data: {
    list: [],
    usingSeed: false
  },

  onShow() {
    const has = storage.hasCourses();
    const raw = has ? storage.getCourses() : seed.courses;
    const list = raw
      .slice()
      .sort((a, b) => (a.day - b.day) || (a.block - b.block))
      .map((c) => {
        const item = schedule.decorate(c);
        item.dayText = '周' + schedule.DAY_LABEL[c.day - 1];
        item.weekText = c.weekStart === c.weekEnd ? '第 ' + c.weekStart + ' 周' : c.weekStart + '-' + c.weekEnd + ' 周';
        return item;
      });
    this.setData({ list, usingSeed: !has });
  },

  tapItem(e) {
    wx.navigateTo({ url: '/pages/edit/edit?id=' + e.currentTarget.dataset.id });
  },

  tapAdd() {
    wx.navigateTo({ url: '/pages/edit/edit' });
  }
});
