const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');

Page({
  data: {
    list: []
  },

  onShow() {
    // 没存过课表就是空的，不拿示例数据凑数
    const raw = storage.getCourses();
    const list = raw
      .slice()
      .sort((a, b) => (a.day - b.day) || (a.block - b.block))
      .map((c) => {
        const item = schedule.decorate(c);
        item.dayText = '周' + schedule.DAY_LABEL[c.day - 1];
        item.weekText = c.weekStart === c.weekEnd ? '第 ' + c.weekStart + ' 周' : c.weekStart + '-' + c.weekEnd + ' 周';
        return item;
      });
    this.setData({ list });
  },

  tapItem(e) {
    wx.navigateTo({ url: '/pages/edit/edit?id=' + e.currentTarget.dataset.id });
  },

  tapAdd() {
    wx.navigateTo({ url: '/pages/edit/edit' });
  }
});
