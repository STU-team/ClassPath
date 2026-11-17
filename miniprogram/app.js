App({
  globalData: {
    // 当前学期第几周，A-2 存储层完成后从缓存恢复
    weekNow: 1
  },

  onLaunch() {
    // A-2 接入 wx.getStorageSync('cp.week') 后在这里初始化
  }
});
