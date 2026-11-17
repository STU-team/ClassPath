const storage = require('../../utils/storage');

Page({
  data: {
    weekNow: 1,
    courseCount: 0
  },

  onShow() {
    this.setData({
      weekNow: storage.getWeek().now,
      courseCount: storage.getCourses().length
    });
  }
});
