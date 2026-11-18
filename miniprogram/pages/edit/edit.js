const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const roomsData = require('../../data/rooms');

const DAY_PICK = schedule.DAY_LABEL.map((label) => '周' + label);
// 小节是 1-13 的连续编号，直接按节选起止，不再套「大节」那套固定分组
const LAST_ROW = schedule.BLOCK_ROWS[schedule.BLOCK_ROWS.length - 1][1];
const HOUR_LABELS = Array.from({ length: 24 }, (v, i) => (i < 10 ? '0' + i : '' + i));
const MIN_LABELS = Array.from({ length: 60 }, (v, i) => (i < 10 ? '0' + i : '' + i));
const pad2 = (n) => (Number(n) < 10 ? '0' + Number(n) : '' + Number(n));
const clampIdx = (v, max) => Math.max(0, Math.min(max, Number(v) || 0));
const SECTION_NUMS = [];
for (let i = 1; i <= LAST_ROW; i++) {
  SECTION_NUMS.push(i);
}
const WEEK_NUMS = [];
for (let i = schedule.WEEK_MIN; i <= schedule.WEEK_MAX; i++) {
  WEEK_NUMS.push(i);
}

// 教室清单按楼层分组，选择器里先选楼层再点教室
const ROOM_IDS = roomsData.ROOM_IDS;
const ROOM_SET = {};
ROOM_IDS.forEach((id) => {
  ROOM_SET[id] = true;
});
const FLOORS = [];
const ROOMS_BY_FLOOR = {};
ROOM_IDS.forEach((id) => {
  const floor = Number(id.charAt(0));
  if (!ROOMS_BY_FLOOR[floor]) {
    ROOMS_BY_FLOOR[floor] = [];
    FLOORS.push(floor);
  }
  ROOMS_BY_FLOOR[floor].push(id);
});
const FLOOR_LABELS = FLOORS.map((f) => f + ' 楼');

// 楼层行只写当前那一层，点它再开滚筒换层
function floorLabelOf(idx) {
  return FLOOR_LABELS[Math.max(0, Math.min(FLOOR_LABELS.length - 1, idx))];
}

// 一门课可能一周上两次，页面上按「时段」排队，一个时段最后存成一条课程记录
function makeSlot(dayIndex, startSec, endSec, weekStart, weekEnd, weekMode) {
  const slot = {
    dayIndex,
    startSec,
    endSec,
    startIndex: weekStart - schedule.WEEK_MIN,
    endIndex: weekEnd - schedule.WEEK_MIN,
    weekMode: weekMode || 'all',
    customOn: false,
    customStart: '',
    customEnd: ''
  };
  return fillSlotText(slot);
}

// 行上显示的文案统一在这里算，页面上不再做判断
function fillSlotText(slot) {
  const weekStart = slot.startIndex + schedule.WEEK_MIN;
  const weekEnd = slot.endIndex + schedule.WEEK_MIN;
  const modeText = slot.weekMode === 'odd' ? '（单周）' : slot.weekMode === 'even' ? '（双周）' : '';
  slot.dayText = DAY_PICK[slot.dayIndex];
  slot.secText =
    slot.startSec === slot.endSec ? '第 ' + slot.startSec + ' 节' : '第 ' + slot.startSec + ' - ' + slot.endSec + ' 节';
  slot.weekText = weekStart === weekEnd ? '第 ' + weekStart + ' 周' + modeText : '第 ' + weekStart + ' - ' + weekEnd + ' 周' + modeText;
  return slot;
}

// 色盘取色：色相按角度、明度按半径，中心最浅，边缘最饱和，
// 和 canvas 上画的那一层白色径向渐变完全对应
// HSV 转十六进制，饱和度/明度方块取色用
function hsvToHex(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const rgb = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x]
  ][Math.floor(h / 60) % 6];
  const hex = (n) => {
    const v2 = Math.round((n + m) * 255);
    const s2 = Math.max(0, Math.min(255, v2)).toString(16);
    return (s2.length < 2 ? '0' : '') + s2;
  };
  return '#' + hex(rgb[0]) + hex(rgb[1]) + hex(rgb[2]);
}

// 已有颜色回填到方块上，重新打开面板时游标停在原地
function hexToHsv(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) {
    return { h: 0, s: 1, v: 1 };
  }
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) {
      h = ((g - b) / d) % 6;
    } else if (max === g) {
      h = (b - r) / d + 2;
    } else {
      h = (r - g) / d + 4;
    }
    h = Math.round(h * 60);
    if (h < 0) {
      h += 360;
    }
  }
  return { h, s: max ? d / max : 0, v: max };
}
// 时、分由 cp-wheel 的 ring 列负责首尾相接，这里只管标签与文案
Page({
  data: {
    id: '',
    name: '',
    teacher: '',
    room: '',
    floorHint: '',
    dayIndex: 0,
    credit: '',
    note: '',
    // 空串代表按课名自动配色，选了就固定用这个颜色
    color: '',
    colorDraft: '',
    swatchColor: '',
    colorPickVisible: false,
    // 调色盘：色相 0-360，饱和度与明度为 0-1，百分比只给游标定位用
    colorHue: 0,
    colorSat: 1,
    colorVal: 1,
    huePct: 0,
    satPct: 100,
    valPct: 0,
    hueHex: '#ff0000',
    slots: [],
    // 行上显示的文案，由 syncRoom() 与时段文案各自算出来
    roomText: '',
    slotVisible: false,
    weekVisible: false,
    tempStart: 1,
    tempEnd: 18,
    tempMode: 'all',
    weekChips: [],
    floorIndex: 0,
    floorLabel: floorLabelOf(0),
    floorVisible: false,
    floorLabels: FLOOR_LABELS,
    slotColumns: [],
    timeColumns: [],
    timeVisible: false,
    timeTitle: '',
    roomList: [],
    roomPickerVisible: false,
    roomSearch: '',
    offCampus: false,
    placeHint: ''
  },

  onLoad(query) {
    // 只认本地课表：没导入过就是空数组，不能拿内置示例当底稿，
    // 否则新用户添加一门课会把十几门示例一起写进存储
    this.list = storage.getCourses().slice();

    if (query.id) {
      const course = this.list.filter((c) => c.id === query.id)[0];
      if (course) {
        this.course = course;
        const span = schedule.parseSections(course);
        const base = {
          id: course.id,
          name: course.name,
          teacher: course.teacher || '',
          credit: course.credit || '',
          note: course.note || '',
          color: course.color || ''
        };
        const first = {
          dayIndex: course.day - 1,
          startSec: span.start,
          endSec: span.end,
          startIndex: course.weekStart - schedule.WEEK_MIN,
          endIndex: course.weekEnd - schedule.WEEK_MIN,
          weekMode: course.weekMode || 'all',
          customOn: !!(course.customTime && course.customTime.on),
          customStart: (course.customTime && course.customTime.start) || '',
          customEnd: (course.customTime && course.customTime.end) || ''
        };
        if (!course.roomId) {
          // 体育馆、操场这类场地：不在 E 栋，教室选择器里没有它，保留原场地文字
          this.setData(
            Object.assign(base, {
              room: '',
              floorHint: '不在 E 栋',
              placeHint: String(course.roomRaw || ''),
              offCampus: true
            })
          );
        } else {
          this.setData(
            Object.assign(base, {
              room: String(course.roomId),
              floorHint: course.floor + ' 楼'
            })
          );
        }
        this.writeSlots([first]);
        this.setData({ swatchColor: course.color || schedule.colorOf(course.name) });
        this.syncRoom();
        return;
      }
    }

    // 从网格空格进来：预填这一格的星期与大节对应的小节范围
    const day = Number(query.day) || 1;
    const block = Number(query.block) || 1;
    const rows = schedule.BLOCK_ROWS[block - 1] || schedule.BLOCK_ROWS[0];
    this.writeSlots([makeSlot(day - 1, rows[0], rows[1], 1, 18)]);
    // 新建的课先给一个默认颜色，用户想换再点色盘
    const auto = schedule.colorOf('新课程');
    this.setData({ color: auto, colorDraft: auto, swatchColor: auto });
    this.syncRoom();
  },

  // 教室行文案：E 栋教室写「E教xxx · n 楼」，其他场地写原场地名
  syncRoom() {
    const d = this.data;
    let roomText = '';
    if (d.room) {
      roomText = 'E教' + d.room + (d.floorHint ? ' · ' + d.floorHint : '');
    } else if (d.offCampus) {
      roomText = d.placeHint || '不在 E 栋';
    }
    this.setData({ roomText });
  },

  // 时段文案变了就整组重写回 data，wx:for 才会刷新
  writeSlots(slots) {
    const list = slots.map((s, i) => {
      const slot = fillSlotText(s);
      // wx:for 的 key 要一个稳定值，用序号重建，复制/删除后不会串行
      slot.key = 's' + i;
      return slot;
    });
    this.setData({ slots: list });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    const patch = { [field]: e.detail.value };
    // 没手动选颜色时，色块跟着课名自动配色走
    if (field === 'name' && !this.data.color) {
      patch.swatchColor = schedule.colorOf(e.detail.value || '新课程');
    }
    this.setData(patch);
  },

  /* ---------- 时段：复制与删除 ---------- */

  copySlot(e) {
    const i = Number(e.currentTarget.dataset.i);
    const slots = this.data.slots.slice();
    const copy = fillSlotText(
      Object.assign({}, slots[i], {
        startSec: slots[i].startSec,
        endSec: slots[i].endSec
      })
    );
    slots.splice(i + 1, 0, copy);
    this.writeSlots(slots);
    wx.showToast({ title: '已复制一个时段', icon: 'none' });
  },

  removeSlot(e) {
    const i = Number(e.currentTarget.dataset.i);
    if (this.data.slots.length > 1) {
      const slots = this.data.slots.slice();
      slots.splice(i, 1);
      this.writeSlots(slots);
      return;
    }
    this.remove();
  },

  /* ---------- 自定义时间 ---------- */

  onToggleCustom(e) {
    const i = Number(e.currentTarget.dataset.i);
    const slots = this.data.slots.slice();
    slots[i].customOn = e.detail.value;
    this.writeSlots(slots);
  },

  // 自定义时间：时、分两列，首尾相接由组件的 ring 列负责
  openTimePicker(e) {
    const i = Number(e.currentTarget.dataset.i);
    const target = e.currentTarget.dataset.target === 'end' ? 'end' : 'start';
    const slot = this.data.slots[i];
    const raw = target === 'end' ? slot.customEnd : slot.customStart;
    let hour;
    let min;
    if (/^\d{1,2}:\d{1,2}$/.test(raw || '')) {
      hour = Number(raw.split(':')[0]);
      min = Number(raw.split(':')[1]);
    } else {
      // 没设过就落到这门课原本的上/下课时间
      const base = (this.times || [])[target === 'end' ? slot.endSec - 1 : slot.startSec - 1] || {};
      const text = String((target === 'end' ? base.end : base.start) || '08:00');
      hour = Number(text.split(':')[0]) || 0;
      min = Number(text.split(':')[1]) || 0;
    }
    this.timeSlot = i;
    this.timeTarget = target;
    this.setData({
      timeVisible: true,
      timeTitle: (target === 'end' ? '结束' : '开始') + '时间',
      timeColumns: [
        { labels: HOUR_LABELS, index: hour, ring: true, title: '时' },
        { labels: MIN_LABELS, index: min, ring: true, title: '分' }
      ]
    });
  },

  closeTimePicker() {
    this.setData({ timeVisible: false });
  },

  // 组件回的是两个下标：第 0 列是时，第 1 列是分
  onTimeConfirm(e) {
    const idx = (e && e.detail && e.detail.indices) || [];
    const hour = Number(idx[0]) || 0;
    const min = Number(idx[1]) || 0;
    const slots = this.data.slots.slice();
    const slot = slots[this.timeSlot || 0];
    const text = pad2(hour) + ':' + pad2(min);
    if (this.timeTarget === 'end') {
      slot.customEnd = text;
    } else {
      slot.customStart = text;
    }
    this.setData({ timeVisible: false });
    this.writeSlots(slots);
  },

  /* ---------- 颜色 ---------- */

  openColorPicker() {
    const draft = this.data.color || this.data.swatchColor || schedule.colorOf(this.data.name || '新课程');
    const hsv = hexToHsv(draft);
    this.setData({
      colorPickVisible: true,
      colorDraft: draft,
      colorHue: hsv.h,
      colorSat: hsv.s,
      colorVal: hsv.v,
      huePct: (hsv.h / 360) * 100,
      satPct: hsv.s * 100,
      valPct: (1 - hsv.v) * 100,
      hueHex: hsvToHex(hsv.h, 1, 1)
    });
    // 面板进场后再量方块和色相条的位置，触摸换算要用
    setTimeout(() => this.measureColor(), 80);
  },

  closeColorPicker() {
    this.setData({ colorPickVisible: false });
  },

  // 方块和色相条都用样式渐变画，不依赖 canvas 解码；这里只量位置
  measureColor() {
    const q = wx.createSelectorQuery().in(this);
    q.select('#svBox').boundingClientRect();
    q.select('#hueBar').boundingClientRect();
    q.exec((res) => {
      const box = (res && res[0]) || {};
      const bar = (res && res[1]) || {};
      if (box.width && box.height) {
        this.svRect = { w: box.width, h: box.height, top: box.top, left: box.left };
      }
      if (bar.height) {
        this.hueRect = { w: bar.width, h: bar.height, top: bar.top, left: bar.left };
      }
    });
  },

  // 方块取色：横轴饱和度，纵轴明度
  onSvTouch(e) {
    const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || {};
    const x = t.x !== undefined ? t.x : t.clientX;
    const y = t.y !== undefined ? t.y : t.clientY;
    const rect = this.svRect;
    if (!rect || x === undefined || y === undefined) {
      return;
    }
    const lx = x - (rect.left || 0);
    const ly = y - (rect.top || 0);
    const s = Math.max(0, Math.min(1, lx / rect.w));
    const v = Math.max(0, Math.min(1, 1 - ly / rect.h));
    this.setData({
      colorSat: s,
      colorVal: v,
      satPct: s * 100,
      valPct: (1 - v) * 100,
      colorDraft: hsvToHex(this.data.colorHue, s, v)
    });
  },

  // 色相条：纵向拖，换色相后整块方块跟着重画
  onHueTouch(e) {
    const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || {};
    const y = t.y !== undefined ? t.y : t.clientY;
    const rect = this.hueRect;
    if (!rect || y === undefined) {
      return;
    }
    const ly = y - (rect.top || 0);
    const ratio = Math.max(0, Math.min(1, ly / rect.h));
    const hue = Math.min(359, Math.round(ratio * 360));
    this.setData({
      colorHue: hue,
      huePct: (hue / 360) * 100,
      hueHex: hsvToHex(hue, 1, 1),
      colorDraft: hsvToHex(hue, this.data.colorSat, this.data.colorVal)
    });
  },

  // 恢复按课名自动配色
  resetColor() {
    this.setData({ color: '', colorDraft: '', swatchColor: schedule.colorOf(this.data.name || '新课程') });
  },

  confirmColor() {
    this.setData({ color: this.data.colorDraft, swatchColor: this.data.colorDraft, colorPickVisible: false });
  },

  /* ---------- 上课时间面板：选星期，再选起止小节 ---------- */

  openSlotSheet(e) {
    const i = Number(e.currentTarget.dataset.i);
    const slot = this.data.slots[i];
    this.slotIdx = i;
    // 三列按从小到大联动，结束节不会早于开始节
    // 开始节与结束节互相推拉，星期不受影响
    this.setData({
      slotVisible: true,
      slotColumns: [
        { labels: DAY_PICK, index: slot.dayIndex, title: '星期' },
        { labels: SECTION_NUMS, index: slot.startSec - 1, title: '开始节', link: true },
        { labels: SECTION_NUMS, index: slot.endSec - 1, title: '结束节', link: true }
      ]
    });
  },

  // 组件回三个下标：星期、开始节、结束节
  onSlotConfirm(e) {
    const idx = (e && e.detail && e.detail.indices) || [];
    const slots = this.data.slots.slice();
    const slot = slots[this.slotIdx || 0];
    slot.dayIndex = clampIdx(idx[0], DAY_PICK.length - 1);
    slot.startSec = clampIdx(idx[1], SECTION_NUMS.length - 1) + 1;
    slot.endSec = clampIdx(idx[2], SECTION_NUMS.length - 1) + 1;
    this.setData({ slotVisible: false });
    this.writeSlots(slots);
  },

  closeSlot() {
    this.setData({ slotVisible: false });
  },

  /* ---------- 周数面板：点第一下是起点，点第二下是终点 ---------- */

  openWeekSheet(e) {
    const i = Number(e.currentTarget.dataset.i);
    const slot = this.data.slots[i];
    this.slotIdx = i;
    this.weekAnchor = null;
    this.setData({
      weekVisible: true,
      tempStart: slot.startIndex + schedule.WEEK_MIN,
      tempEnd: slot.endIndex + schedule.WEEK_MIN,
      tempMode: slot.weekMode || 'all',
      weekChips: this.weekChips(
        slot.startIndex + schedule.WEEK_MIN,
        slot.endIndex + schedule.WEEK_MIN,
        slot.weekMode || 'all'
      )
    });
  },

  closeWeek() {
    this.setData({ weekVisible: false });
  },

  // 格子按「区间 + 单双周」一起算：区间外的暗下去，区间内但奇偶不对的淡一档
  weekChips(start, end, mode) {
    return WEEK_NUMS.map((n) => {
      const inRange = n >= start && n <= end;
      const parityOk = mode === 'odd' ? n % 2 === 1 : mode === 'even' ? n % 2 === 0 : true;
      return { n, on: inRange && parityOk, dim: inRange && !parityOk };
    });
  },

  onPickWeek(e) {
    const v = Number(e.currentTarget.dataset.v);
    let start = this.data.tempStart;
    let end = this.data.tempEnd;
    if (this.weekAnchor === null || this.weekAnchor === undefined) {
      this.weekAnchor = v;
      start = v;
      end = v;
    } else {
      start = Math.min(this.weekAnchor, v);
      end = Math.max(this.weekAnchor, v);
      this.weekAnchor = null;
    }
    this.setData({
      tempStart: start,
      tempEnd: end,
      weekChips: this.weekChips(start, end, this.data.tempMode)
    });
  },

  onPickMode(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({
      tempMode: mode,
      weekChips: this.weekChips(this.data.tempStart, this.data.tempEnd, mode)
    });
  },

  // 全选：1 到学期最后一周
  onPickAllWeeks() {
    this.weekAnchor = null;
    this.setData({
      tempStart: schedule.WEEK_MIN,
      tempEnd: schedule.WEEK_MAX,
      tempMode: 'all',
      weekChips: this.weekChips(schedule.WEEK_MIN, schedule.WEEK_MAX, 'all')
    });
  },

  confirmWeek() {
    const slots = this.data.slots.slice();
    const slot = slots[this.slotIdx || 0];
    slot.startIndex = this.data.tempStart - schedule.WEEK_MIN;
    slot.endIndex = this.data.tempEnd - schedule.WEEK_MIN;
    slot.weekMode = this.data.tempMode;
    this.setData({ weekVisible: false });
    this.writeSlots(slots);
  },

  /* ---------- 教室选择器 ---------- */

  openRoomPicker() {
    const current = (this.data.room || '').match(/\d{3}/);
    const floor = current ? Number(current[0].charAt(0)) : FLOORS[0];
    const idx = Math.max(0, FLOORS.indexOf(floor));
    this.setData({
      roomSearch: '',
      roomPickerVisible: true,
      floorIndex: idx,
      floorLabel: floorLabelOf(idx),
      roomList: ROOMS_BY_FLOOR[FLOORS[idx]] || []
    });
  },

  closeRoomPicker() {
    this.setData({ roomPickerVisible: false });
  },

  noop() {},

  // 楼层：一列滚筒，进来直接停当前那层
  openFloorPicker() {
    this.setData({ floorVisible: true });
  },

  // 单列组件回的是 { index }
  onFloorConfirm(e) {
    const idx = clampIdx(e && e.detail && e.detail.index, FLOOR_LABELS.length - 1);
    this.setData({
      floorVisible: false,
      floorIndex: idx,
      floorLabel: floorLabelOf(idx),
      roomList: this.data.roomSearch ? this.data.roomList : ROOMS_BY_FLOOR[FLOORS[idx]] || []
    });
  },

  closeFloorPicker() {
    this.setData({ floorVisible: false });
  },

  // 输入数字时在全部教室里过滤，不输入就看当前楼层
  onRoomSearch(e) {
    const text = String(e.detail.value || '').replace(/\D/g, '').slice(0, 3);
    const list = text
      ? ROOM_IDS.filter((id) => id.indexOf(text) >= 0)
      : ROOMS_BY_FLOOR[FLOORS[this.data.floorIndex]] || [];
    this.setData({ roomSearch: text, roomList: list });
  },

  onChooseRoom(e) {
    const id = String(e.currentTarget.dataset.id);
    this.setData({
      room: id,
      floorHint: id.charAt(0) + ' 楼',
      roomPickerVisible: false,
      roomSearch: ''
    });
    this.syncRoom();
  },

  /* ---------- 保存 ---------- */

  save() {
    const name = (this.data.name || '').trim();
    if (!name) {
      wx.showToast({ title: '课程名不能为空', icon: 'none' });
      return;
    }
    const roomId = this.data.room;
    const keepPlace = !roomId && this.data.offCampus;
    if (!roomId && !keepPlace) {
      wx.showToast({ title: '先选一间教室', icon: 'none' });
      return;
    }
    if (roomId && !ROOM_SET[roomId]) {
      wx.showToast({ title: 'E 栋没有 ' + roomId + ' 这间教室', icon: 'none' });
      return;
    }

    const slots = this.data.slots;
    const bad = slots.filter((s) => s.endSec < s.startSec || s.endIndex < s.startIndex)[0];
    if (bad) {
      wx.showToast({ title: '时段里的起止反了', icon: 'none' });
      return;
    }

    const stamp = Date.now();
    const items = slots.map((s, k) => {
      // 小节按用户选的起止写，不套大节的固定分组；block 只用来标它落在哪个大节
      const secs = [];
      for (let i = s.startSec; i <= s.endSec; i++) {
        secs.push(i < 10 ? '0' + i : String(i));
      }
      const weekStart = s.startIndex + schedule.WEEK_MIN;
      const weekEnd = s.endIndex + schedule.WEEK_MIN;
      return {
        id: this.data.id ? (k === 0 ? this.data.id : this.data.id + '-' + k) : 'u' + stamp + (k ? '-' + k : ''),
        name,
        teacher: (this.data.teacher || '').trim(),
        credit: (this.data.credit || '').trim(),
        note: (this.data.note || '').trim(),
        color: this.data.color || '',
        day: s.dayIndex + 1,
        block: schedule.blockOfRow(s.startSec),
        sections: secs.join('-'),
        weeks: weekStart + '-' + weekEnd,
        weekStart,
        weekEnd,
        weekMode: s.weekMode || 'all',
        customTime: s.customOn ? { on: true, start: s.customStart, end: s.customEnd } : { on: false },
        roomRaw: roomId ? '东海岸-E教' + roomId : (this.data.placeHint || ''),
        roomId: roomId || null,
        floor: roomId ? Number(roomId.charAt(0)) : null
      };
    });

    const list = this.list.slice();
    const oldIndex = this.data.id ? list.findIndex((c) => c.id === this.data.id) : -1;
    const old = oldIndex >= 0 ? list[oldIndex] : null;
    if (oldIndex >= 0) {
      // 教室换了两条记录的 roomType 都不再对，没换就沿用
      items.forEach((it) => {
        it.roomType = old.roomId === it.roomId ? old.roomType || '' : '';
      });
      list.splice(oldIndex, items.length, ...items);
    } else {
      items.forEach((it) => list.push(it));
    }
    if (!storage.setCourses(list)) {
      wx.showToast({ title: '保存失败，请重试', icon: 'none' });
      return;
    }
    wx.navigateBack();
  },

  remove() {
    const self = this;
    wx.showModal({
      title: '删除这门课',
      content: self.data.name,
      success(res) {
        if (!res.confirm) {
          return;
        }
        const list = self.list.filter((c) => c.id !== self.data.id);
        if (!storage.setCourses(list)) {
          wx.showToast({ title: '删除失败，请重试', icon: 'none' });
          return;
        }
        wx.navigateBack();
      }
    });
  }
});
