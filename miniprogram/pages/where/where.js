// 「去哪」tab：起点固定图书馆，终点手输教室号，路线自己挑最短的
const core = require('../../utils/routeCore');
const roomsData = require('../../data/rooms');

// 进来默认从图书馆侧北门出发，不用选
const LIBRARY_ENTRANCE = 'entrance_library_north';
const defaultEntrance = core.ENTRANCE_PICK.filter((e) => e.id === LIBRARY_ENTRANCE)[0] || core.ENTRANCE_PICK[0];

Page(
  Object.assign({}, core.methods, {
    data: Object.assign({}, core.baseData, {
      fromId: defaultEntrance.id,
      fromLabel: defaultEntrance.label,
      entranceIndex: core.ENTRANCE_PICK.findIndex((e) => e.id === defaultEntrance.id),
      // 起点留空就是图书馆，填教室号就从那间教室出发（临时开会用）
      startInput: '',
      destInput: ''
    }),

    onLoad() {
      this.setData({ state: 'idle' });
      wx.setNavigationBarTitle({ title: '去哪' });
    },

    onShow() {
      const bar = this.getTabBar && this.getTabBar();
      if (bar) {
        bar.setData({ selected: 2, hidden: false });
      }
      if (this.data.state === 'ready') {
        this.startAnimation();
      }
    },

    // 放大浮层开着时被切走，回来别让 tabBar 一直是隐藏的。
    // 这里定义 onHide 会盖掉 routeCore 的版本，停止动画要自己调一次，
    // 否则切走后光点定时器还在后台跑。
    onHide() {
      this.stopAnimation();
      if (this.data.zoomOpen) {
        this.paintFloor = false;
        this.setData({ zoomOpen: false });
      }
      this.setTabBarHidden(false);
    },

    // 起点：清空就回图书馆，输满三位的教室号就从那间教室出发
    onStartInput(e) {
      const text = String(e.detail.value || '').replace(/\D/g, '').slice(0, 3);
      if (!text) {
        this.setData({
          startInput: '',
          fromId: defaultEntrance.id,
          fromLabel: defaultEntrance.label,
          entranceIndex: core.ENTRANCE_PICK.findIndex((x) => x.id === defaultEntrance.id)
        });
        this.recomputeIfReady();
        return;
      }
      if (text.length < 3 || roomsData.ROOM_IDS.indexOf(text) < 0) {
        // 没输满或者不是 E 栋的教室，先只记下来，别乱算
        this.setData({ startInput: text });
        return;
      }
      this.setData({
        startInput: text,
        fromId: text,
        fromLabel: 'E教' + text,
        entranceIndex: -1
      });
      this.recomputeIfReady();
    },

    onStartConfirm() {
      const text = this.data.startInput;
      if (text && roomsData.ROOM_IDS.indexOf(text) < 0) {
        wx.showToast({ title: 'E 栋没有 ' + text, icon: 'none' });
      }
    },

    // 已经有路线了就按新起点重算，还没输终点就先不动
    recomputeIfReady() {
      if (this.data.state === 'ready' || this.data.state === 'error') {
        this.compute();
      }
    },

    onDestInput(e) {
      this.setData({ destInput: e.detail.value });
    },

    // 输完教室号：去掉字母符号只留数字，对一遍房间清单，再由引擎算最短路线
    onDestConfirm() {
      const room = String(this.data.destInput || '').replace(/[^0-9]/g, '');
      if (!room) {
        wx.showToast({ title: '先输教室号，比如 206', icon: 'none' });
        return;
      }
      if (room.length < 3) {
        wx.showToast({ title: '教室号是三位，比如 206', icon: 'none' });
        return;
      }
      if (roomsData.ROOM_IDS.indexOf(room) < 0) {
        wx.showToast({ title: 'E 栋没有 ' + room, icon: 'none' });
        return;
      }
      this.loadAdhoc(room);
    }
  })
);
