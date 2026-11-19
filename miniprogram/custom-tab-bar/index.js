Component({
  data: {
    selected: 0,
    // 页面弹层打开时把它藏起来：tabBar 在页面栈之外，页面里的 z-index 压不过它
    hidden: false,
    list: [
      { pagePath: '/pages/index/index', text: '课表' },
      { pagePath: '/pages/settings/settings', text: '设置' },
      { pagePath: '/pages/where/where', text: '去哪' }
    ]
  },

  methods: {
    onTapTab(e) {
      const index = Number(e.currentTarget.dataset.index);
      const item = this.data.list[index];
      if (!item) {
        return;
      }
      wx.switchTab({
        url: item.pagePath,
        fail: (err) => {
          wx.showToast({ title: '切不过去：' + ((err && err.errMsg) || item.pagePath), icon: 'none' });
        }
      });
    },

    // 中间那颗：和左右两个 tab 一样切换，不另开页面
    goWhereTo() {
      wx.switchTab({
        url: this.data.list[2].pagePath,
        fail: (err) => {
          wx.showToast({ title: '切不过去：' + ((err && err.errMsg) || '去哪'), icon: 'none' });
        }
      });
    }
  }
});
