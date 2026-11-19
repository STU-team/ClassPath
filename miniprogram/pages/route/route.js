const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const timetableUtil = require('../../utils/timetable');
const engine = require('../../utils/engine');
const routeView = require('../../utils/routeView');
const floorsData = require('../../data/floors');
const roomsData = require('../../data/rooms');

// 出发入口下拉直接取 floors.js 的清单，加入口时只改那一处
const ENTRANCE_PICK = floorsData.ENTRANCE_LIST.map((e) => ({ id: e.id, label: e.label }));

// 「去哪儿」里选教室用：按房间号首位分楼层
const PICK_FLOORS = [1, 2, 3, 4, 5, 6, 7, 8];
const roomsOfFloor = (floor) => roomsData.ROOM_IDS.filter((id) => id.charAt(0) === String(floor));

Page({
  data: {
    course: null,
    adhoc: false,
    weekText: '',
    timeText: '',
    floor: 0,
    fromId: floorsData.ENTRANCE.north.id,
    entrancePick: ENTRANCE_PICK,
    entranceIndex: 0,
    state: 'loading', // loading / ready / missing / error
    tip: '',
    summary: '',
    steps: [],
    floors: [],
    floorIndex: 0,
    currentFloor: 0,
    legendStart: '',
    legendEnd: '',
    // 「去哪儿」的选择面板：没带房间号进来时先空着，选完再算路线
    destOpen: false,
    pickFloors: PICK_FLOORS,
    pickFloor: 1,
    pickRooms: roomsOfFloor(1)
  },

  onLoad(query) {
    // 临时指路：只带一个房间号，不挂任何课程信息
    if (query && query.room) {
      this.loadAdhoc(query.room);
      return;
    }
    // 从 tabBar 中间的箭头进来：还没选目的地，先停在空白态
    if (!query || !query.id) {
      this.setData({ state: 'idle' });
      wx.setNavigationBarTitle({ title: '去哪儿' });
      return;
    }
    const course = storage.getCourses().filter((c) => c.id === query.id)[0];
    if (!course) {
      // 本地课表里没有这门课（比如刚重置过数据），给个能看懂的提示，不要停在 loading
      this.setData({ state: 'missing', tip: '课表里没有这门课，先回首页导入或添加课表' });
      wx.showToast({ title: '没找到这门课', icon: 'none' });
      return;
    }
    const settings = storage.getSettings();
    const times = timetableUtil.normalizeTimes(settings.times, settings.periodsPerDay);
    this.setData({
      course,
      weekText: schedule.weekTextOf(course),
      timeText: schedule.timeTextOf(course, times),
      floor: course.floor
    });
    wx.setNavigationBarTitle({ title: course.name });

    // 体育馆、操场这类场地不在 E 栋，没有室内路线可走，直接给说明
    if (!course.roomId) {
      this.setData({
        state: 'offCampus',
        tip: '这间课的地点是「' + String(course.roomRaw || '').replace(/^东海岸-/, '') + '」，不在 E 栋教学楼，没有室内路线'
      });
      return;
    }

    this.compute();
  },

  onReady() {
    this.queryCanvas();
  },

  queryCanvas() {
    const self = this;
    wx.createSelectorQuery()
      .select('#route-canvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        const info = res && res[0];
        if (!info || !info.node) {
          return;
        }
        self.canvas = info.node;
        self.canvasWidth = info.width;
        self.canvasHeight = info.height;
        const dpr = (wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2) || 2;
        self.canvas.width = info.width * dpr;
        self.canvas.height = info.height * dpr;
        self.canvasCtx = self.canvas.getContext('2d');
        self.canvasCtx.scale(dpr, dpr);
        // 量到尺寸后先把底图铺好，再画折线，否则第一帧只有线没有底图
        self.syncFloor();
        self.draw();
        self.startAnimation();
      });
  },

  // 临时目的地（开会之类）：拿房间号拼一个只用于画路线的占位课程
  loadAdhoc(room) {
    const roomId = String(room);
    const floor = Number(roomId.charAt(0)) || 0;
    this.setData({
      adhoc: true,
      course: {
        id: 'adhoc',
        name: '去 ' + roomId,
        roomId: roomId,
        roomRaw: '东海岸-E教' + roomId,
        floor: floor
      },
      floor: floor,
      weekText: '',
      timeText: ''
    });
    wx.setNavigationBarTitle({ title: roomId });
    this.compute();
  },

  compute() {
    const course = this.data.course;
    if (!course) {
      return;
    }
    const result = engine.computeRoute({ roomId: course.roomId, from: this.data.fromId });

    this.route = result.ok ? result : null;

    if (!result.ok) {
      this.stopAnimation();
      this.setData({
        state: 'error',
        tip: result.message || '没有算出路线',
        summary: '',
        steps: [],
        floors: [],
        floorIndex: 0,
        currentFloor: this.data.floor,
        legendStart: '',
        legendEnd: ''
      });
      return;
    }

    const floors = (result.floors && result.floors.length ? result.floors : [course.floor]).slice();
    const labels = routeView.labelsOfFloor(result, floors[0]);
    this.setData({
      state: 'ready',
      tip: '',
      summary: result.summary || '',
      steps: result.steps || [],
      floors,
      floorIndex: 0,
      currentFloor: floors[0],
      legendStart: labels.start,
      legendEnd: labels.end
    });
    this.afterReady();
  },

  // 从空白态选完目的地后 canvas 才出现，所以这一刻才去量它的尺寸
  afterReady() {
    if (this.canvasCtx) {
      this.syncFloor();
      this.draw();
      this.startAnimation();
      return;
    }
    this.queryCanvas();
  },

  openPicker() {
    const floor = this.data.floor || 1;
    this.setData({ destOpen: true, pickFloor: floor, pickRooms: roomsOfFloor(floor) });
  },

  closePicker() {
    this.setData({ destOpen: false });
  },

  onPickFloor(e) {
    const floor = Number(e.currentTarget.dataset.floor);
    this.setData({ pickFloor: floor, pickRooms: roomsOfFloor(floor) });
  },

  onPickRoom(e) {
    const room = e.currentTarget.dataset.room;
    this.setData({ destOpen: false });
    this.loadAdhoc(room);
  },

  onPickEntrance(e) {
    const ds = e.currentTarget && e.currentTarget.dataset;
    const idx = Number(ds && ds.index !== undefined ? ds.index : e.detail.value);
    this.setData({
      entranceIndex: idx,
      fromId: ENTRANCE_PICK[idx].id
    });
    this.compute();
  },

  onSwitchFloor(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (idx === this.data.floorIndex) {
      return;
    }
    // 切层时先停动画，避免旧楼层的光点残留在新楼层上
    this.stopAnimation();
    const floor = this.data.floors[idx];
    const labels = routeView.labelsOfFloor(this.route, floor);
    this.setData({
      floorIndex: idx,
      currentFloor: floor,
      legendStart: labels.start,
      legendEnd: labels.end
    });
    this.syncFloor();
    this.draw();
    this.startAnimation();
  },

  onShow() {
    if (this.data.state === 'ready') {
      this.startAnimation();
    }
  },

  onHide() {
    this.stopAnimation();
  },

  onUnload() {
    this.stopAnimation();
    this.canvasCtx = null;
    this.canvas = null;
  },

  // 底图按楼层铺在 canvas 下面：位置和缩放跟折线用同一套 fitBox，
  // 换层只换 src 和尺寸，不靠 canvas 解码
  syncFloor() {
    if (!this.canvasWidth || !this.canvasHeight) {
      return;
    }
    const floor = this.data.currentFloor;
    const box = routeView.fitBox(floor, this.canvasWidth, this.canvasHeight);
    this.setData({
      floorImg: floorsData.FLOOR_IMG(floor),
      imgX: box.offsetX,
      imgY: box.offsetY,
      imgW: box.width * box.scale,
      imgH: box.height * box.scale
    });
  },
  // 底图正常由 image 承载；万一某个机型连 PNG 都读不出来，
  // 这里兜底让 canvas 自己把同一张图铺在最底层，不至于只剩一条折线
  onFloorLoad() {
    this.floorFailed = false;
  },

  onFloorError() {
    this.floorFailed = true;
    this.loadFloorImage();
  },

  loadFloorImage() {
    const src = this.data.floorImg;
    if (!src || !this.canvas || !this.canvas.createImage) {
      return;
    }
    if (this.floorSrc === src && this.floorImage) {
      return;
    }
    const img = this.canvas.createImage();
    this.floorSrc = src;
    this.floorImage = img;
    img.onload = () => {
      if (this.floorFailed) {
        this.draw();
      }
    };
    img.onerror = () => {
      this.floorSrc = '';
      this.floorImage = null;
    };
    img.src = src;
  },

  draw(progress) {
    const ctx = this.canvasCtx;
    if (!ctx || this.data.state !== 'ready') {
      return;
    }
    const w = this.canvasWidth;
    const h = this.canvasHeight;
    const floor = this.data.currentFloor;
    const box = routeView.fitBox(floor, w, h);
    const layer = routeView.layerOf(this.route, floor, w, h);
    ctx.clearRect(0, 0, w, h);

    // 兜底模式：image 标签没读出来时，把底图直接画进 canvas 最底层
    if (this.floorFailed && this.floorImage && this.floorImage.width) {
      ctx.drawImage(
        this.floorImage,
        box.offsetX,
        box.offsetY,
        box.width * box.scale,
        box.height * box.scale
      );
    }

    if (layer.points.length < 2) {
      return;
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.strokeStyle = '#2f6bff';
    ctx.lineWidth = 4;
    layer.points.forEach((pt, i) => {
      if (i === 0) {
        ctx.moveTo(pt.x, pt.y);
      } else {
        ctx.lineTo(pt.x, pt.y);
      }
    });
    ctx.stroke();

    const dot = (pt, color) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    };
    if (layer.start) {
      dot(layer.start, '#1a9b5c');
    }
    if (layer.end) {
      dot(layer.end, '#e2574c');
    }

    // 行进光点：只在动画运行时画，静止时不留残影
    if (typeof progress === 'number') {
      const moving = routeView.pointOnPath(layer.points, progress);
      if (moving) {
        ctx.save();
        ctx.shadowColor = '#ffffff';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(moving.x, moving.y, 7, 0, Math.PI * 2);
        ctx.fillStyle = '#fff7cc';
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(moving.x, moving.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#ff9c22';
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.fillStyle = '#1f2329';
    ctx.font = '12px sans-serif';
    const label = (pt, text, align) => {
      if (!text) {
        return;
      }
      ctx.textAlign = align;
      ctx.fillText(text, pt.x + (align === 'right' ? -10 : 10), pt.y - 10);
    };
    if (layer.start) {
      label(layer.start, layer.marks[0] ? layer.marks[0].text : '', 'left');
    }
    if (layer.end) {
      label(layer.end, layer.marks[layer.marks.length - 1] ? layer.marks[layer.marks.length - 1].text : '', 'right');
    }
  },

  // 光点沿折线匀速走一遍，到终点后从头开始
  startAnimation() {
    this.stopAnimation();
    if (!this.canvas || this.data.state !== 'ready') {
      return;
    }
    const self = this;
    const duration = 2300;
    const startedAt = Date.now();
    const tick = () => {
      const elapsed = Date.now() - startedAt;
      const progress = (elapsed % duration) / duration;
      self.draw(progress);
      self.animId = self.canvas.requestAnimationFrame(tick);
    };
    this.animId = this.canvas.requestAnimationFrame(tick);
  },

  stopAnimation() {
    if (this.animId && this.canvas && this.canvas.cancelAnimationFrame) {
      this.canvas.cancelAnimationFrame(this.animId);
    }
    this.animId = null;
  }
});
