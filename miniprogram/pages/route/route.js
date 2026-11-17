const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const timetableUtil = require('../../utils/timetable');
const engine = require('../../utils/engine');
const routeView = require('../../utils/routeView');
const floorsData = require('../../data/floors');
const sampleRoute = require('../../data/sampleRoute');
const seed = require('../../data/courses');

const ENTRANCE_PICK = [
  { id: floorsData.ENTRANCE.north.id, label: floorsData.ENTRANCE.north.label },
  { id: floorsData.ENTRANCE.south.id, label: floorsData.ENTRANCE.south.label }
];

Page({
  data: {
    course: null,
    weekText: '',
    timeText: '',
    floor: 0,
    fromId: floorsData.ENTRANCE.north.id,
    fromLabel: floorsData.ENTRANCE.north.label,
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
    legendEnd: ''
  },

  onLoad(query) {
    const list = storage.hasCourses() ? storage.getCourses() : seed.courses;
    const course = list.filter((c) => c.id === query.id)[0];
    if (!course) {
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
        state: 'missing',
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
        self.draw();
      });
  },

  compute() {
    const course = this.data.course;
    if (!course) {
      return;
    }
    const result = engine.computeRoute({ roomId: course.roomId, from: this.data.fromId });

    // 引擎还没接上时，用 Python 版离线算出的样例路线把画布先跑起来，页面上明确标注是示例
    if (!result.ok && result.code === 'ENGINE_MISSING') {
      const sample = sampleRoute[course.roomId];
      if (sample) {
        this.route = sample;
        const floors = sample.floors.slice();
        this.setData({
          state: 'sample',
          tip: result.message,
          summary: sample.summary,
          steps: sample.steps,
          floors,
          floorIndex: 0,
          currentFloor: floors[0],
          legendStart: this.data.fromLabel,
          legendEnd: sample.segments.reduce((acc, seg) => (seg.endLabel ? seg.endLabel : acc), '')
        });
        this.draw();
        return;
      }
    }

    this.route = result.ok ? result : null;

    if (!result.ok) {
      this.setData({
        state: result.code === 'ENGINE_MISSING' ? 'missing' : 'error',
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
    this.setData({
      state: 'ready',
      tip: '',
      summary: result.summary || '',
      steps: result.steps || [],
      floors,
      floorIndex: 0,
      currentFloor: floors[0],
      legendStart: this.data.fromLabel,
      legendEnd: (result.segments || []).reduce((acc, seg) => (seg.endLabel ? seg.endLabel : acc), '')
    });
    this.draw();
  },

  onPickEntrance(e) {
    const idx = Number(e.detail.value);
    this.setData({
      entranceIndex: idx,
      fromId: ENTRANCE_PICK[idx].id,
      fromLabel: ENTRANCE_PICK[idx].label
    });
    this.compute();
  },

  onSwitchFloor(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (idx === this.data.floorIndex) {
      return;
    }
    this.setData({ floorIndex: idx, currentFloor: this.data.floors[idx] });
    this.draw();
  },

  // 底图按需加载：先画折线，图到了再重画一次，不阻塞首屏
  ensureFloorImage(floor) {
    this.floorImages = this.floorImages || {};
    this.floorImgState = this.floorImgState || {};
    if (this.floorImgState[floor] || !this.canvas || !this.canvas.createImage) {
      return;
    }
    this.floorImgState[floor] = 'pending';
    const img = this.canvas.createImage();
    img.onload = () => {
      this.floorImgState[floor] = 'ok';
      this.floorImages[floor] = img;
      if (this.data.currentFloor === floor) {
        this.draw();
      }
    };
    img.onerror = () => {
      this.floorImgState[floor] = 'fail';
    };
    img.src = floorsData.FLOOR_IMG(floor);
  },

  draw() {
    const ctx = this.canvasCtx;
    if (!ctx || this.data.state === 'missing' || this.data.state === 'error') {
      return;
    }
    const w = this.canvasWidth;
    const h = this.canvasHeight;
    const floor = this.data.currentFloor;
    const box = routeView.fitBox(floor, w, h);
    const layer = routeView.layerOf(this.route, floor, w, h);
    ctx.clearRect(0, 0, w, h);
    const img = this.floorImages && this.floorImages[floor];
    if (img) {
      ctx.drawImage(img, box.offsetX, box.offsetY, box.width * box.scale, box.height * box.scale);
    } else {
      ctx.fillStyle = '#f5f6f8';
      ctx.fillRect(0, 0, w, h);
      this.ensureFloorImage(floor);
    }
    if (layer.points.length < 2) {
      return;
    }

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
  }
});
