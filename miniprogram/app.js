const storage = require('./utils/storage');

App({
  globalData: {
    // 当前学期第几周，启动时从缓存恢复，读写都走 utils/storage
    weekNow: 1
  },

  onLaunch() {
    this.globalData.weekNow = storage.getWeek().now;
  }
});
