const storage = require('../../utils/storage');

Page({
  data: {
    items: []
  },

  onShow() {
    this.load();
  },

  load() {
    const tt = storage.getTimetables();
    this.setData({
      items: tt.items.map((t) => Object.assign({}, t, { active: t.id === tt.active }))
    });
  },

  onSwitch(e) {
    const id = e.currentTarget.dataset.id;
    if (id === storage.getTimetables().active) {
      return;
    }
    if (!storage.setActiveTimetable(id)) {
      wx.showToast({ title: '切换失败', icon: 'none' });
      return;
    }
    this.load();
    wx.showToast({ title: '已切换', icon: 'success' });
  },

  onRename(e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.items.filter((t) => t.id === id)[0];
    if (!item) {
      return;
    }
    wx.showModal({
      title: '课表名称',
      editable: true,
      placeholderText: item.name,
      content: item.name,
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        const name = String(res.content || '').trim();
        if (!name || name === item.name) {
          return;
        }
        if (!storage.renameTimetable(id, name)) {
          wx.showModal({ title: '改不了', content: '这个名称已经被另一套课表用了', showCancel: false });
          return;
        }
        this.load();
      }
    });
  },

  onRemove(e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.items.filter((t) => t.id === id)[0];
    if (!item) {
      return;
    }
    wx.showModal({
      title: '删除课表',
      content: '会删掉「' + item.name + '」和它的 ' + item.count + ' 门课，删了不能恢复',
      confirmText: '删除',
      confirmColor: '#d93025',
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        if (!storage.removeTimetable(id)) {
          wx.showToast({ title: '删除失败', icon: 'none' });
          return;
        }
        this.load();
        wx.showToast({ title: '已删除', icon: 'success' });
      }
    });
  },

  onAdd() {
    const id = storage.addTimetable('新课表', [], {});
    if (!id) {
      wx.showToast({ title: '建不出来', icon: 'none' });
      return;
    }
    this.load();
    wx.showToast({ title: '已新建', icon: 'success' });
  }
});
