const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const seed = require('../../data/courses');

const DAY_PICK = schedule.DAY_LABEL.map((label) => '周' + label);
const BLOCK_PICK = schedule.BLOCK_LABEL.map((label, i) => {
  const rows = schedule.sectionsOfBlock(i + 1).split('-').map((n) => String(parseInt(n, 10)));
  return label + '（' + rows.join('、') + ' 节）';
});
const WEEK_PICK = [];
for (let i = schedule.WEEK_MIN; i <= schedule.WEEK_MAX; i++) {
  WEEK_PICK.push('第 ' + i + ' 周');
}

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
    weekPick: WEEK_PICK
  },

  onLoad(query) {
    this.list = storage.hasCourses() ? storage.getCourses() : seed.courses.slice();

    if (query.id) {
      const course = this.list.filter((c) => c.id === query.id)[0];
      if (course) {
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
    const value = e.detail.value;
    const patch = {};
    patch[field] = value;
    if (field === 'room') {
      const digits = (value.match(/\d{3}/) || [''])[0];
      patch.floorHint = digits ? digits.charAt(0) + ' 楼' : '';
    }
    this.setData(patch);
  },

  onPick(e) {
    const field = e.currentTarget.dataset.field;
    const patch = {};
    patch[field] = Number(e.detail.value);
    this.setData(patch);
  },

  save() {
    const name = (this.data.name || '').trim();
    if (!name) {
      wx.showToast({ title: '课程名不能为空', icon: 'none' });
      return;
    }
    const room = (this.data.room || '').match(/\d{3}/);
    if (!room) {
      wx.showToast({ title: '教室填三位数字，如 229', icon: 'none' });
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
      roomRaw: '东海岸-E教' + room[0],
      roomId: room[0],
      floor: Number(room[0].charAt(0)),
      roomType: ''
    };

    const list = this.list.slice();
    const index = list.findIndex((c) => c.id === item.id);
    // 保留编辑时没有暴露出来的字段（备注、教室类型），别把用户在详情面板写的东西清掉
    const merged = Object.assign({}, index >= 0 ? list[index] : {}, item);
    if (index >= 0) {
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
