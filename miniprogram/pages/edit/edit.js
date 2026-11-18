const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const seed = require('../../data/courses');
const roomsData = require('../../data/rooms');

const DAY_PICK = schedule.DAY_LABEL.map((label) => '周' + label);
// 小节是 1-13 的连续编号，直接按节选起止，不再套「大节」那套固定分组
const LAST_ROW = schedule.BLOCK_ROWS[schedule.BLOCK_ROWS.length - 1][1];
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
const FLOOR_PICK = FLOORS.map((f) => f + ' 楼（' + ROOMS_BY_FLOOR[f].length + '）');

Page({
  data: {
    isNew: true,
    id: '',
    name: '',
    teacher: '',
    room: '',
    floorHint: '',
    dayIndex: 0,
    startSec: 1,
    endSec: 2,
    startIndex: 0,
    endIndex: 17,
    weekMode: 'all',
    dayPick: DAY_PICK,
    sectionNums: SECTION_NUMS,
    // 行上显示的文案，由 sync() 按当前选择算出来
    roomText: '',
    dayText: DAY_PICK[0],
    secText: '第 1 - 2 节',
    weekText: '第 1 - 18 周',
    slotVisible: false,
    weekVisible: false,
    tempDay: 0,
    tempStartSec: 1,
    tempEndSec: 2,
    tempStart: 1,
    tempEnd: 18,
    tempMode: 'all',
    weekChips: [],
    floorPick: FLOOR_PICK,
    floorPickIndex: 0,
    roomList: [],
    roomPickerVisible: false,
    roomSearch: '',
    offCampus: false,
    placeHint: ''
  },

  onLoad(query) {
    this.list = storage.hasCourses() ? storage.getCourses() : seed.courses.slice();

    if (query.id) {
      const course = this.list.filter((c) => c.id === query.id)[0];
      if (course) {
        this.course = course;
        // 已有课程可能只上两三节，按它自己的小节范围回填
        const span = schedule.parseSections(course);
        if (!course.roomId) {
          // 体育馆、操场这类场地：不在 E 栋，教室选择器里没有它，保留原场地文字
          this.setData({
            isNew: false,
            id: course.id,
            name: course.name,
            teacher: course.teacher,
            room: '',
            floorHint: '不在 E 栋',
            placeHint: String(course.roomRaw || ''),
            offCampus: true,
            dayIndex: course.day - 1,
            startSec: span.start,
            endSec: span.end,
            startIndex: course.weekStart - schedule.WEEK_MIN,
            endIndex: course.weekEnd - schedule.WEEK_MIN,
            weekMode: course.weekMode || 'all'
          });
          this.sync();
          return;
        }
        this.setData({
          isNew: false,
          id: course.id,
          name: course.name,
          teacher: course.teacher,
          room: String(course.roomId),
          floorHint: course.floor + ' 楼',
          dayIndex: course.day - 1,
          startSec: span.start,
          endSec: span.end,
          startIndex: course.weekStart - schedule.WEEK_MIN,
          endIndex: course.weekEnd - schedule.WEEK_MIN,
          weekMode: course.weekMode || 'all'
        });
        this.sync();
        return;
      }
    }

    // 从网格空格进来：预填这一格的星期与大节对应的小节范围
    const day = Number(query.day) || 1;
    const block = Number(query.block) || 1;
    const rows = schedule.BLOCK_ROWS[block - 1] || schedule.BLOCK_ROWS[0];
    this.setData({ dayIndex: day - 1, startSec: rows[0], endSec: rows[1] });
    this.sync();
  },

  // 把当前选择拼成行上显示的文案
  sync() {
    const d = this.data;
    const weekStart = d.startIndex + schedule.WEEK_MIN;
    const weekEnd = d.endIndex + schedule.WEEK_MIN;
    let roomText = '';
    if (d.room) {
      roomText = 'E教' + d.room + (d.floorHint ? ' · ' + d.floorHint : '');
    } else if (d.offCampus) {
      roomText = d.placeHint || '不在 E 栋';
    }
    this.setData({
      roomText,
      dayText: DAY_PICK[d.dayIndex],
      secText: d.startSec === d.endSec ? '第 ' + d.startSec + ' 节' : '第 ' + d.startSec + ' - ' + d.endSec + ' 节',
      weekText: '第 ' + weekStart + ' - ' + weekEnd + ' 周' + (d.weekMode === 'odd' ? '（单周）' : d.weekMode === 'even' ? '（双周）' : '')
    });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [field]: e.detail.value });
  },

  // 上课时间面板：选星期，再选起止小节，确定才写回表单
  openSlotSheet() {
    this.setData({
      slotVisible: true,
      tempDay: this.data.dayIndex,
      tempStartSec: this.data.startSec,
      tempEndSec: this.data.endSec
    });
  },

  closeSlot() {
    this.setData({ slotVisible: false });
  },

  onPickDay(e) {
    this.setData({ tempDay: Number(e.currentTarget.dataset.i) });
  },

  onPickStartSec(e) {
    const v = Number(e.currentTarget.dataset.v);
    this.setData({
      tempStartSec: v,
      tempEndSec: v > this.data.tempEndSec ? v : this.data.tempEndSec
    });
  },

  onPickEndSec(e) {
    const v = Number(e.currentTarget.dataset.v);
    this.setData({
      tempEndSec: v,
      tempStartSec: v < this.data.tempStartSec ? v : this.data.tempStartSec
    });
  },

  confirmSlot() {
    this.setData({
      slotVisible: false,
      dayIndex: this.data.tempDay,
      startSec: this.data.tempStartSec,
      endSec: this.data.tempEndSec
    });
    this.sync();
  },

  // 周数面板：开一个格子网格，点第一下是起点，点第二下是终点
  openWeekSheet() {
    this.weekAnchor = null;
    this.setData({
      weekVisible: true,
      tempStart: this.data.startIndex + schedule.WEEK_MIN,
      tempEnd: this.data.endIndex + schedule.WEEK_MIN,
      tempMode: this.data.weekMode || 'all',
      weekChips: this.weekChips(this.data.startIndex + schedule.WEEK_MIN, this.data.endIndex + schedule.WEEK_MIN)
    });
  },

  closeWeek() {
    this.setData({ weekVisible: false });
  },

  weekChips(start, end) {
    return WEEK_NUMS.map((n) => ({ n, on: n >= start && n <= end }));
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
    this.setData({ tempStart: start, tempEnd: end, weekChips: this.weekChips(start, end) });
  },

  onPickMode(e) {
    this.setData({ tempMode: e.currentTarget.dataset.mode });
  },

  // 全选：1 到学期最后一周
  onPickAllWeeks() {
    this.weekAnchor = null;
    this.setData({
      tempStart: schedule.WEEK_MIN,
      tempEnd: schedule.WEEK_MAX,
      tempMode: 'all',
      weekChips: this.weekChips(schedule.WEEK_MIN, schedule.WEEK_MAX)
    });
  },

  confirmWeek() {
    this.setData({
      weekVisible: false,
      startIndex: this.data.tempStart - schedule.WEEK_MIN,
      endIndex: this.data.tempEnd - schedule.WEEK_MIN,
      weekMode: this.data.tempMode
    });
    this.sync();
  },

  // 打开教室选择器：默认停在当前教室所在楼层
  openRoomPicker() {
    const current = (this.data.room || '').match(/\d{3}/);
    const floor = current ? Number(current[0].charAt(0)) : FLOORS[0];
    const idx = Math.max(0, FLOORS.indexOf(floor));
    this.setData({
      roomSearch: '',
      roomPickerVisible: true,
      floorPickIndex: idx,
      roomList: ROOMS_BY_FLOOR[FLOORS[idx]] || []
    });
  },

  closeRoomPicker() {
    this.setData({ roomPickerVisible: false });
  },

  noop() {},

  onPickFloor(e) {
    const idx = Number(e.detail.value);
    this.setData({
      floorPickIndex: idx,
      roomList: ROOMS_BY_FLOOR[FLOORS[idx]] || []
    });
  },

  // 输入数字时在全部 226 个教室里过滤，不输入就看当前楼层
  onRoomSearch(e) {
    const text = String(e.detail.value || '').replace(/\D/g, '').slice(0, 3);
    const list = text
      ? ROOM_IDS.filter((id) => id.indexOf(text) >= 0)
      : ROOMS_BY_FLOOR[FLOORS[this.data.floorPickIndex]] || [];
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
    this.sync();
  },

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
    const weekStart = this.data.startIndex + schedule.WEEK_MIN;
    const weekEnd = this.data.endIndex + schedule.WEEK_MIN;
    if (weekEnd < weekStart) {
      wx.showToast({ title: '结束周不能早于开始周', icon: 'none' });
      return;
    }

    if (this.data.endSec < this.data.startSec) {
      wx.showToast({ title: '结束节不能早于开始节', icon: 'none' });
      return;
    }

    // 小节按用户选的起止写，不套大节的固定分组；block 只用来标它落在哪个大节
    const startSec = this.data.startSec;
    const endSec = this.data.endSec;
    const secs = [];
    for (let i = startSec; i <= endSec; i++) {
      secs.push(i < 10 ? '0' + i : String(i));
    }
    const block = schedule.blockOfRow(startSec);
    const item = {
      id: this.data.id || 'u' + Date.now(),
      name,
      teacher: (this.data.teacher || '').trim(),
      day: this.data.dayIndex + 1,
      block,
      sections: secs.join('-'),
      weeks: weekStart + '-' + weekEnd,
      weekStart,
      weekEnd,
      weekMode: this.data.weekMode || 'all',
      roomRaw: roomId ? '东海岸-E教' + roomId : (this.data.placeHint || ''),
      roomId: roomId || null,
      floor: roomId ? Number(roomId.charAt(0)) : null
    };

    const list = this.list.slice();
    const index = list.findIndex((c) => c.id === item.id);
    // 保留编辑时没有暴露出来的字段（备注），别把用户在详情面板写的东西清掉
    const merged = Object.assign({}, index >= 0 ? list[index] : {}, item);
    // 教室类型属于具体教室，换了教室就不再对，没换就沿用
    if (index >= 0) {
      merged.roomType = list[index].roomId === item.roomId ? (list[index].roomType || '') : '';
      list[index] = merged;
    } else {
      list.push(merged);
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
