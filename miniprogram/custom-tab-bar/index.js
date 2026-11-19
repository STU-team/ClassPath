Component({
  data: {
    selected: 0,
    list: [
      { pagePath: '/pages/index/index', text: '课表' },
      { pagePath: '/pages/settings/settings', text: '设置' }
    ]
  },

  methods: {
    onTapTab(e) {
      const index = Number(e.currentTarget.dataset.index);
      const item = this.data.list[index];
      if (!item) {
        return;
      }
      wx.switchTab({ url: item.pagePath });
    },

    // 中间那颗：路由图标，点开路线页，在页里选要去的地方
    goWhereTo() {
      wx.navigateTo({ url: '/pages/route/route' });
    }
  }
});
