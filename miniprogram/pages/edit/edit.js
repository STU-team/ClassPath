const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const seed = require('../../data/courses');
const roomsData = require('../../data/rooms');

const DAY_PICK = schedule.DAY_LABEL.map((label) => '周' + label);
const BLOCK_PICK = schedule.BLOCK_LABEL.map((label, i) => {
  const rows = schedule.sectionsOfBlock(i + 1).split('-').map((n) => String(parseInt(n, 10)));
  return label + '（' + rows.join('、') + ' 节）';
});
const WEEK_PICK = [];
for (let i = schedule.WEEK_MIN; i <= schedule.WEEK_MAX; i++) {
  WEEK_PICK.push('第 ' + i + ' 周');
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
    blockIndex: 0,
    startIndex: 0,
    endIndex: 17,
    dayPick: DAY_PICK,
    blockPick: BLOCK_PICK,
    weekPick: WEEK_PICK,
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
            blockIndex: course.block - 1,
            startIndex: course.weekStart - schedule.WEEK_MIN,
            endIndex: course.weekEnd - schedule.WEEK_MIN
          });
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
          blockIndex: course.block - 1,
          startIndex: course.weekStart - schedule.WEEK_MIN,
          endIndex: course.weekEnd - schedule.WEEK_MIN
        });
        return;
      }
    }

    // 从网格空格进来：预填这一格的星期与大节
    const day = Number(query.day) || 1;
    const block = Number(query.block) || 1;
    this.setData({ dayIndex: day - 1, blockIndex: block - 1 });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [field]: e.detail.value });
  },

  onPick(e) {
    const field = e.currentTarget.dataset.field;
    const patch = {};
    patch[field] = Number(e.detail.value);
    this.setData(patch);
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

    const block = this.data.blockIndex + 1;
    const item = {
      id: this.data.id || 'u' + Date.now(),
      name,
      teacher: (this.data.teacher || '').trim(),
      day: this.data.dayIndex + 1,
      block,
      sections: schedule.sectionsOfBlock(block),
      weeks: weekStart + '-' + weekEnd,
      weekStart,
      weekEnd,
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
