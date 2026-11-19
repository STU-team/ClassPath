// 「去教室」页：从课表点进来，只看一门课的路线
// 不算起点终点、也不列快捷教室，那些在「去哪」那页
const core = require('../../utils/routeCore');
const storage = require('../../utils/storage');

Page(
  Object.assign({}, core.methods, {
    data: Object.assign({}, core.baseData),

    onLoad(query) {
      const q = query || {};
      wx.setNavigationBarTitle({ title: '去教室' });
      if (q.room) {
        this.loadAdhoc(q.room);
        return;
      }
      if (q.id) {
        this.loadCourseById(q.id, q.from || '');
        return;
      }
      this.setData({ state: 'missing', tip: '回课表点一门课的「去教室」，就能看到路线' });
    },

    onShow() {
      if (this.data.state === 'ready') {
        this.startAnimation();
      }
    },

    // 加载完课程顺手算出下一节课在哪
    loadCourseById(id, from) {
      core.methods.loadCourseById.call(this, id, from);
      this.refreshNext(id);
    },

    loadAdhoc(room) {
      core.methods.loadAdhoc.call(this, room);
      this.setData({ nextRoom: '', nextName: '' });
    },

    // 拿本地课表里的那门课再找下一节，避免 setData 还没落地就读到旧值
    refreshNext(id) {
      const course = id ? storage.getCourses().filter((c) => c.id === id)[0] : this.data.course;
      const next = this.data.adhoc || !course ? null : this.findNext(course);
      this.setData({
        nextRoom: next && next.roomId ? next.roomId : '',
        nextName: next ? next.name : ''
      });
    },

    // 点「去下一个教室」：从这节课的教室走去下一节课的教室
    goNext() {
      const course = this.data.course;
      const next = this.data.adhoc ? null : this.findNext(course);
      if (!next || !next.roomId) {
        wx.showToast({ title: '今天后面没有课了', icon: 'none' });
        return;
      }
      this.loadCourseById(next.id, course.roomId);
      // 换完课程回到页顶，不然停在步骤区看不出路线已经变了
      wx.pageScrollTo({ scrollTop: 0, duration: 200 });
    },

    // 页面底部那条：去课表 / 去哪 / 设置
    toTab(e) {
      const url = e.currentTarget.dataset.url;
      if (!url) {
        return;
      }
      wx.switchTab({
        url: url,
        fail: (err) => {
          wx.showToast({ title: '切不过去：' + ((err && err.errMsg) || url), icon: 'none' });
        }
      });
    }
  })
);
