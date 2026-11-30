// 「去教室」和「去哪」两页共用：课程加载、路线计算、canvas 绘制
// 页面各自只负责自己的界面，这里只管算和画
const storage = require('./storage');
const schedule = require('./schedule');
const timetableUtil = require('./timetable');
const engine = require('./engine');
const routeView = require('./routeView');
const floorsData = require('../data/floors');

// 出发入口清单直接取 floors.js，加入口时只改那一处
const ENTRANCE_PICK = floorsData.ENTRANCE_LIST.map((e) => ({ id: e.id, label: e.label }));
// 默认起点定在图书馆楼外：学生站在图书馆一侧，由引擎比较走哪个门进楼最省
const LIBRARY_START_ID = floorsData.LIBRARY_START.id;
const DEFAULT_FROM = LIBRARY_START_ID;
// 真正进楼的门：清单里除楼外起点以外的那些
const DOOR_IDS = floorsData.ENTRANCE_LIST.filter((e) => e.id !== LIBRARY_START_ID).map((e) => e.id);
const LIBRARY_ENTRANCE_IDS = floorsData.ENTRANCE_LIST.filter((e) => e.label.indexOf('图书馆') >= 0).map((e) => e.id);

// 从图书馆出发时，引擎会先走一段楼外到门口，再进楼。
// 顺着折线找出第一个真正进楼的门，用来写两段展示里的门名
function firstDoorOf(route, doorIds) {
  const segments = (route && route.segments) || [];
  for (const seg of segments) {
    for (const p of seg.points || []) {
      if (doorIds.indexOf(p.nodeId) >= 0) {
        return p.nodeId;
      }
    }
  }
  return '';
}

// 两指间距，捏合缩放用
function touchDist(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

// 点开放大层即放大到这个倍数：小卡片里整张楼层图太小，走廊与折线挤在一起看不清，
// 进去先给到看得清的比例。双击仍可回到 1 倍看全图。
const OPEN_ZOOM = 1.6;
// 放大层手势可缩的范围，1 倍是整图，OPEN_ZOOM 要落在这个区间里
const ZOOM_MIN = 1;
const ZOOM_MAX = 5;

// 两页都有的字段：课程信息、路线结果、楼层切换、底图位置
const baseData = {
  course: null,
  adhoc: false,
  weekText: '',
  timeText: '',
  floor: 0,
  fromId: DEFAULT_FROM,
  fromLabel: (ENTRANCE_PICK.filter((e) => e.id === DEFAULT_FROM)[0] || ENTRANCE_PICK[0]).label,
  entrancePick: ENTRANCE_PICK,
  entranceIndex: 0,
  // 起点是图书馆侧入口时，路线分两段显示：图书馆 → 入口（楼外）、入口 → 教室（楼内）
  legOutTitle: '',
  legOutText: '',
  legInTitle: '',
  state: 'loading', // loading / idle / ready / missing / offCampus / error
  tip: '',
  summary: '',
  steps: [],
  floors: [],
  floorIndex: 0,
  currentFloor: 0,
  legendStart: '',
  legendEnd: '',
  floorImg: '',
  imgX: 0,
  imgY: 0,
  imgW: 0,
  imgH: 0,
  // 去教室页：同一天下一节课的教室，没有就是空
  nextRoom: '',
  nextName: '',
  // 大图查看层
  zoomOpen: false,
  // 放大层画布高度，按当前楼层图的比例算出来，图正好铺满不留白边
  zoomStageH: 280,
  // 当前缩放比例，放大层底部那行提示会跟着变，也方便确认手势有没有生效
  zoomPercent: 100
};

const methods = {
  onReady() {
    this.queryCanvas();
  },

  onHide() {
    this.stopAnimation();
    // 切走页面时把放大层收掉，别留一层全屏白板在页面上挡按钮
    if (this.data.zoomOpen) {
      this.paintFloor = false;
      this.setData({ zoomOpen: false });
    }
  },

  onUnload() {
    this.stopAnimation();
    this.canvasCtx = null;
    this.canvas = null;
  },

  // 课表里的一门课：填好信息直接算路线
  loadCourseById(id, from) {
    const course = storage.getCourses().filter((c) => c.id === id)[0];
    if (!course) {
      // 本地课表里没有这门课（比如刚重置过数据），给个能看懂的提示，不要停在 loading
      this.setData({ state: 'missing', tip: '课表里没有这门课，先回首页导入或添加课表' });
      wx.showToast({ title: '没找到这门课', icon: 'none' });
      return;
    }
    const settings = storage.getSettings();
    const times = timetableUtil.normalizeTimes(settings.times, settings.periodsPerDay);
    this.setData({
      adhoc: false,
      course,
      weekText: schedule.weekTextOf(course),
      timeText: schedule.timeTextOf(course, times),
      floor: course.floor,
      destInput: course.roomId || ''
    });
    wx.setNavigationBarTitle({ title: course.name });

    // 起点：没指定就走默认入口；指定的是入口就点亮那一项；指定的是教室就从那间教室出发
    if (from) {
      const idx = ENTRANCE_PICK.findIndex((e) => e.id === from);
      this.setData({
        fromId: from,
        fromLabel: idx >= 0 ? ENTRANCE_PICK[idx].label : 'E教' + from,
        entranceIndex: idx
      });
    } else {
      this.setData({
        fromId: this.data.fromId || DEFAULT_FROM,
        entranceIndex: ENTRANCE_PICK.findIndex((e) => e.id === (this.data.fromId || DEFAULT_FROM))
      });
    }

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
      timeText: '',
      destInput: roomId,
      nextRoom: '',
      nextName: ''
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
        legOutTitle: '',
        legOutText: '',
        legInTitle: '',
        floors: [],
        floorIndex: 0,
        currentFloor: this.data.floor,
        legendStart: '',
        legendEnd: ''
      });
      return;
    }

    // 起点在图书馆：楼外点到门这一段也进了引擎的折线，这里只把选中的门取出来做两段展示。
    // 起点是某个具体入口时，楼外那段地图上没有节点，仍按入口写一句。
    const fromId = this.data.fromId;
    const entrance = ENTRANCE_PICK.filter((e) => e.id === fromId)[0];
    const isPlaza = fromId === LIBRARY_START_ID;
    const roomLabel = String(course.roomRaw || '').replace('东海岸-', '');
    // 整条路线都在同一层时没有楼内换层，拆成「图书馆 → 门」「门 → 教室」两段
    // 只会把同一段路说两遍，所以只留摘要和步骤，不显示两段卡
    const singleFloor = !(result.segments || []).some(
      (s) => s.type === 'elevator' || s.type === 'toFloor'
    ) && (!result.floors || result.floors.length <= 1);

    const steps = (result.steps || []).slice();
    let doorLabel = '';
    if (isPlaza) {
      const doorId = firstDoorOf(result, DOOR_IDS);
      const hit = ENTRANCE_PICK.filter((e) => e.id === doorId)[0];
      doorLabel = hit ? hit.label : '入口';
      if (!singleFloor) {
        steps.unshift('从图书馆出发，走到 ' + doorLabel + '，进门后按下面的方向走');
      }
    }
    const fromLibrary = !!entrance && LIBRARY_ENTRANCE_IDS.indexOf(entrance.id) >= 0;
    if (!isPlaza && fromLibrary) {
      steps.unshift('从图书馆出发，走到 ' + entrance.label + '，进门后按下面的方向走');
    }

    // 引擎摘要以起点名开头，从图书馆出发时会把门省略成「图书馆 → 电梯/教室」，
    // 与第二段的门名对不上；这里补上挑中的那道门。
    let summary = result.summary || '';
    if (isPlaza && doorLabel && summary.indexOf(doorLabel) < 0) {
      summary = summary.replace(/^图书馆/, '图书馆 → ' + doorLabel);
    }
    const floors = (result.floors && result.floors.length ? result.floors : [course.floor]).slice();
    const labels = routeView.labelsOfFloor(result, floors[0]);
    this.setData({
      state: 'ready',
      tip: '',
      summary,
      steps,
      legOutTitle: singleFloor
        ? ''
        : isPlaza
          ? '图书馆 → ' + doorLabel
          : fromLibrary
            ? '图书馆 → ' + entrance.label
            : '',
      legOutText: singleFloor
        ? ''
        : isPlaza
          ? '楼外步行，图上从图书馆起画'
          : fromLibrary
            ? '楼外步行，图上只画进楼以后的这一段'
            : '',
      legInTitle: singleFloor
        ? ''
        : isPlaza
          ? doorLabel + ' → ' + roomLabel
          : fromLibrary
            ? entrance.label + ' → ' + roomLabel
            : '',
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

  queryCanvas(selector) {
    const self = this;
    wx.createSelectorQuery()
      .select(selector || '#route-canvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        const info = res && res[0];
        if (!info || !info.node) {
          return;
        }
        self.bindCanvasTo(info.node, info.width, info.height);
      });
  },

  // 主画布和放大画布共用一套绘制逻辑，切换时只把尺寸和 context 换掉
  bindCanvasTo(node, width, height) {
    const dpr = (wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2) || 2;
    node.width = width * dpr;
    node.height = height * dpr;
    this.canvas = node;
    this.canvasWidth = width;
    this.canvasHeight = height;
    this.canvasCtx = node.getContext('2d');
    this.canvasCtx.scale(dpr, dpr);
    this.floorFailed = false;
    this.floorImage = null;
    this.floorSrc = '';
    // 量到尺寸后先把底图铺好，再画折线，否则第一帧只有线没有底图
    this.syncFloor();
    this.draw();
    this.startAnimation();
  },

  // 点地图：开一层大图。浮层用 page-container 出，它会锁住页面滚动，
  // 卡片不会跟着页面一起走；底图由放大画布自己画，和折线同一个 fitBox
  openZoom() {
    if (this.data.state !== 'ready' || this.data.zoomOpen) {
      return;
    }
    this.stopAnimation();
    this.zoomBound = false;
    // tabBar 在页面栈之外，page-container 的遮罩压不住它。去哪页是 tab 页，
    // 不藏起来的话放大时底部一条亮色会浮在暗色遮罩上；去教室页没有 tabBar，
    // setTabBarHidden 里取不到就什么都不做。
    this.setTabBarHidden(true);
    // 主画布上的线和光点先抹掉，免得两层动画同时入眼像是重复了
    if (this.canvasCtx && this.canvasWidth && this.canvasHeight) {
      try {
        this.canvasCtx.clearRect(0, 0, this.canvasWidth, this.canvasHeight);
      } catch (err) {
        // 画布已经失效就忽略，放大层会自己重画
      }
    }
    this.setData({ zoomOpen: true });
    // 兜底：万一 afterenter 没回来，也在 320ms 后自己量一次
    setTimeout(() => {
      if (this.data.zoomOpen && !this.zoomBound) {
        this.bindZoomCanvas(0);
      }
    }, 320);
  },

  // page-container 进场动画结束后再量画布尺寸，此时节点一定已经就绪
  onZoomEnter() {
    this.bindZoomCanvas(0);
  },

  // 浮层关掉以后主画布要重新量一遍，并接着跑动画
  onZoomLeave() {
    this.queryCanvas('#route-canvas');
  },

  // 先按当前楼层图的宽高比把 stage 高度定下来，再绑画布。
  // 高度按进场倍数（OPEN_ZOOM）铺满来算，所以一打开图纵向就正好填满画布：
  // 不放大时上下会留白，多出的部分进了放大层才用得上。
  bindZoomCanvas(attempt) {
    if (this.zoomBound) {
      return;
    }
    const self = this;
    const win = wx.getWindowInfo
      ? wx.getWindowInfo()
      : { windowWidth: 375, windowHeight: 667, pixelRatio: 2 };
    wx.createSelectorQuery()
      .select('#zoom-stage')
      .boundingClientRect()
      .exec((res) => {
        const rect = res && res[0];
        const w = (rect && rect.width) || Math.round(win.windowWidth * 0.92 - 16);
        if (!w) {
          if (attempt < 2) {
            setTimeout(() => self.bindZoomCanvas(attempt + 1), 80);
          }
          return;
        }
        const size = floorsData.FLOOR_SIZE[self.data.currentFloor] || floorsData.FLOOR_SIZE[1];
        // 高度按「图在进场倍数下正好铺满」来算，而不是按 1 倍铺满：
        // 八张楼层图都是横版（比例约 1.4:1），手机是竖屏，按 1 倍铺满只有二百多像素高，
        // 屏幕上下明明还空着一大截。按 1.6 倍铺满，纵向正好填满不多不少，
        // 横向本来就要裁掉两侧，所以只在左右少看一点，纵向一像素不浪费。
        const fitH = (w * size.height) / size.width;
        const h = Math.min(
          // 高的楼层图不能把屏幕撑破，最多占 70% 屏高
          Math.round(win.windowHeight * 0.7),
          Math.round(fitH * OPEN_ZOOM)
        );
        self.setData({ zoomStageH: h }, () => {
          self.paintZoomCanvas(attempt);
        });
      });
  },

  // stage 高度落定后再量画布并绑定，量不到就重试，别留一块白板
  paintZoomCanvas(attempt) {
    const self = this;
    const win = wx.getWindowInfo
      ? wx.getWindowInfo()
      : { windowWidth: 375, windowHeight: 667, pixelRatio: 2 };
    wx.createSelectorQuery()
      .select('#zoom-canvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        const info = res && res[0];
        const node = info && info.node;
        const w = (info && info.width) || 0;
        const h = (info && info.height) || 0;
        if (!node || !w || !h) {
          if (attempt < 2) {
            setTimeout(() => self.paintZoomCanvas(attempt + 1), 80);
            return;
          }
          self.paintFloor = false;
          self.setData({ zoomOpen: false });
          wx.showToast({ title: '再点一下地图试试', icon: 'none' });
          return;
        }
        const dpr = win.pixelRatio || 2;
        node.width = w * dpr;
        node.height = h * dpr;
        self.canvas = node;
        self.canvasWidth = w;
        self.canvasHeight = h;
        self.canvasCtx = node.getContext('2d');
        self.canvasCtx.scale(dpr, dpr);
        // 换了画布，底图得在它自己的 context 上重新解码
        self.floorImage = null;
        self.floorSrc = '';
        self.floorFailed = false;
        self.paintFloor = true;
        self.zoomBound = true;
        // 每次开浮层都回到「1.6 倍、以画面正中为锚点」，而不是整图平铺：
        // 小卡片里整张图太小，先给到看得清的比例，再让用户自己拖或双击看全图
        const view = routeView.centeredView(w, h, OPEN_ZOOM);
        self.viewScale = view.scale;
        self.viewX = view.x;
        self.viewY = view.y;
        self.touchStart = null;
        self.lastProgress = 0;
        self.setData({ zoomPercent: Math.round(view.scale * 100) });
        self.draw();
        self.loadFloorImage();
        self.startAnimation();
      });
  },

  closeZoom() {
    if (!this.data.zoomOpen) {
      return;
    }
    this.stopAnimation();
    this.paintFloor = false;
    this.zoomBound = false;
    this.setTabBarHidden(false);
    // 主画布的重绘交给 page-container 的 afterleave，那时浮层已经撤掉了
    this.setData({ zoomOpen: false });
  },

  // tabBar 在页面栈之外，页面里的 z-index 压不过它。没有 tabBar 的页面
  // （去教室页）getTabBar 返回空，这里静默跳过。
  setTabBarHidden(hidden) {
    const bar = this.getTabBar && this.getTabBar();
    if (bar) {
      bar.setData({ hidden });
    }
  },

  // 放大层手势：双指捏合 1~5 倍缩放、单指拖动、双击复位。
  // 变换只作用在放大画布上，动画光点每帧都按新变换重画，所以缩放时照样在跑
  onZoomTouchStart(e) {
    const t = e.touches || [];
    if (!t.length) {
      return;
    }
    if (t.length === 1) {
      const now = Date.now();
      if (this.lastTapAt && now - this.lastTapAt < 280) {
        this.lastTapAt = 0;
        this.resetZoomView();
        return;
      }
      this.lastTapAt = now;
    }
    this.touchStart = {
      mode: t.length,
      scale: this.viewScale || 1,
      x: this.viewX || 0,
      y: this.viewY || 0,
      dist: t.length > 1 ? touchDist(t[0], t[1]) : 0,
      cx: t.length > 1 ? (t[0].x + t[1].x) / 2 : t[0].x,
      cy: t.length > 1 ? (t[0].y + t[1].y) / 2 : t[0].y,
      fx: t[0].x,
      fy: t[0].y
    };
  },

  onZoomTouchMove(e) {
    const t = e.touches || [];
    const st = this.touchStart;
    if (!st || !t.length) {
      return;
    }
    // 手指数量变了就重定基准，不然缩放会突然跳一下
    if (t.length > 2 || st.mode !== t.length) {
      this.onZoomTouchStart(e);
      return;
    }
    if (t.length > 1) {
      const d = touchDist(t[0], t[1]);
      if (!st.dist || !d) {
        return;
      }
      // 以两指中点为锚点缩放，手指按住哪里就放大哪里
      const scale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, st.scale * (d / st.dist)));
      const k = scale / st.scale;
      this.viewScale = scale;
      this.viewX = st.cx - (st.cx - st.x) * k;
      this.viewY = st.cy - (st.cy - st.y) * k;
    } else {
      this.viewX = st.x + (t[0].x - st.fx);
      this.viewY = st.y + (t[0].y - st.fy);
    }
    this.clampZoomView();
    const pct = Math.round((this.viewScale || 1) * 100);
    if (Math.abs(pct - (this.data.zoomPercent || 100)) >= 5) {
      this.setData({ zoomPercent: pct });
    }
    this.draw(this.lastProgress);
  },

  onZoomTouchEnd() {
    this.touchStart = null;
  },

  // 双击回到 1 倍
  resetZoomView() {
    this.viewScale = 1;
    this.viewX = 0;
    this.viewY = 0;
    this.setData({ zoomPercent: 100 });
    this.draw(this.lastProgress);
  },

  // 拖动范围钳在画布内，别把图拖出去
  clampZoomView() {
    const w = this.canvasWidth || 0;
    const h = this.canvasHeight || 0;
    const s = this.viewScale || 1;
    this.viewX = Math.min(0, Math.max(w - w * s, this.viewX));
    this.viewY = Math.min(0, Math.max(h - h * s, this.viewY));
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
    // 直接按当前楼层取图，主画布、放大层都用同一张
    const src = floorsData.FLOOR_IMG(this.data.currentFloor);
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
      if (this.paintFloor || this.floorFailed) {
        this.draw();
      }
    };
    img.onerror = () => {
      this.floorSrc = '';
      this.floorImage = null;
    };
    img.src = src;
  },

  // 同一套绘制给页面里的小图和大图共用，w/h 是画布尺寸。
  // 放大层再叠一层手势变换（双指缩放 + 单指拖动），动画光点跟着一起缩
  paint(ctx, w, h, progress) {
    if (!ctx || this.data.state !== 'ready' || !this.route) {
      return;
    }
    const floor = this.data.currentFloor;
    const box = routeView.fitBox(floor, w, h);
    const layer = routeView.layerOf(this.route, floor, w, h);
    const view = this.paintFloor
      ? { scale: this.viewScale || 1, x: this.viewX || 0, y: this.viewY || 0 }
      : { scale: 1, x: 0, y: 0 };

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(view.x, view.y);
    ctx.scale(view.scale, view.scale);

    // 放大层直接由 canvas 铺底图；主画布只在 image 读不出来时走这里。
    // 两种情况都用同一个 box，底图和折线一定对齐
    if ((this.paintFloor || this.floorFailed) && this.floorImage && this.floorImage.width) {
      ctx.drawImage(
        this.floorImage,
        box.offsetX,
        box.offsetY,
        box.width * box.scale,
        box.height * box.scale
      );
    }

    // 线宽和字号跟着缩放反向收一下，放大后不会糊成一片挡住走廊
    const inv = 1 / view.scale;
    if (layer.points.length >= 2) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.strokeStyle = '#2f6bff';
      ctx.lineWidth = 4 * inv;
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
          // 外层白圈当衬底，光点在浅色地砖上也能看清
          ctx.beginPath();
          ctx.arc(moving.x, moving.y, 10, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.fill();
          ctx.shadowColor = '#ff9c22';
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(moving.x, moving.y, 6, 0, Math.PI * 2);
          ctx.fillStyle = '#ff9c22';
          ctx.fill();
          ctx.restore();
        }
      }

      ctx.fillStyle = '#1f2329';
      ctx.font = Math.round(12 * inv) + 'px sans-serif';
      const label = (pt, text, align) => {
        if (!text) {
          return;
        }
        ctx.textAlign = align;
        ctx.fillText(text, pt.x + (align === 'right' ? -10 : 10) * inv, pt.y - 10 * inv);
      };
      if (layer.start) {
        label(layer.start, layer.marks[0] ? layer.marks[0].text : '', 'left');
      }
      if (layer.end) {
        label(
          layer.end,
          layer.marks[layer.marks.length - 1] ? layer.marks[layer.marks.length - 1].text : '',
          'right'
        );
      }
    }

    ctx.restore();
  },

  // 外层统一入口：主画布和大画布都走这里，尺寸取当前绑定的那块
  draw(progress) {
    if (!this.canvasCtx) {
      return;
    }
    this.paint(this.canvasCtx, this.canvasWidth, this.canvasHeight, progress);
  },

  // 光点沿折线匀速走一遍，到终点后从头开始
  // 用定时器驱动，不依赖 canvas.requestAnimationFrame —— 部分基础库上它拿不到回调，
  // 表现就是只画了第一帧，看着像动画丢了
  startAnimation() {
    this.stopAnimation();
    if (!this.canvas || !this.canvasCtx || this.data.state !== 'ready') {
      return;
    }
    const self = this;
    const duration = 2300;
    const startedAt = Date.now();
    const tick = () => {
      const progress = ((Date.now() - startedAt) % duration) / duration;
      self.lastProgress = progress;
      try {
        self.draw(progress);
      } catch (err) {
        // 单帧画崩了不要把整条动画停掉
      }
    };
    tick();
    this.animTimer = setInterval(tick, 33);
  },

  stopAnimation() {
    if (this.animTimer) {
      clearInterval(this.animTimer);
      this.animTimer = null;
    }
    if (this.animId && this.canvas && this.canvas.cancelAnimationFrame) {
      this.canvas.cancelAnimationFrame(this.animId);
    }
    this.animId = null;
  },

  // 同一天里本节之后、教室不同的下一门课，没有就返回 null
  findNext(course) {
    if (!course) {
      return null;
    }
    return (
      storage
        .getCourses()
        .filter(
          (c) =>
            c.id !== course.id &&
            c.day === course.day &&
            c.block > course.block &&
            c.roomId &&
            c.roomId !== course.roomId
        )
        .sort((a, b) => a.block - b.block)[0] || null
    );
  }
};

module.exports = { baseData, methods, ENTRANCE_PICK, DEFAULT_FROM };
