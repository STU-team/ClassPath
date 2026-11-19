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

    // 中间那颗：路由图标，点开「去哪儿」页
    goWhereTo() {
      wx.navigateTo({ url: '/pages/whereto/whereto' });
    }
  }
});
