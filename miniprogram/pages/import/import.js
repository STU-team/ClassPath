const storage = require('../../utils/storage');
const rooms = require('../../data/rooms');
const parseSchedule = require('../../utils/parseSchedule');
const timetable = require('../../data/timetable');
const schedule = require('../../utils/schedule');

const DAY_LABEL = schedule.DAY_LABEL;

Page({
  data: {
    fileName: '',
    metaText: '',
    courses: [],
    unscheduled: [],
    unmapped: [],
    error: '',
    parsed: false,
    canImport: false
  },

  onChooseFile() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['xls', 'xlsx'],
      success: (res) => {
        const file = res.tempFiles && res.tempFiles[0];
        if (file) {
          this.readFile(file);
        }
      },
      fail: (err) => {
        if (err && err.errMsg && err.errMsg.indexOf('cancel') >= 0) {
          return;
        }
        this.setData({ error: '选不到文件，可能是聊天记录里没有这个文件' });
      }
    });
  },

  readFile(file) {
    wx.showLoading({ title: '读取中' });
    wx.getFileSystemManager().readFile({
      filePath: file.path,
      success: (res) => {
        this.parse(file.name, res.data);
      },
      fail: () => {
        wx.hideLoading();
        this.setData({ error: '文件读不出来，换个文件再试' });
      }
    });
  },

  // 表格二进制 -> 课程列表。解析失败一律落到 error，不静默出半份数据
  parse(name, buffer) {
    try {
      const XLSX = require('../../libs/xlsx.full.min.js');
      const wb = XLSX.read(buffer, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: true, defval: '' });
      const result = parseSchedule.parseRows(rows, rooms.ROOM_IDS);
      if (!result.courses.length) {
        throw new Error('这个表里没读到带教室的课程，确认是教务系统导出的课表');
      }

      const courses = result.courses.map((c) => ({
        id: c.id,
        name: c.name,
        teacher: c.teacher,
        day: c.day,
        block: c.block,
        sections: c.sections,
        weeks: c.weeks,
        weekStart: c.weekStart,
        weekEnd: c.weekEnd,
        roomRaw: c.roomRaw,
        roomId: c.roomId,
        floor: c.floor,
        roomType: c.roomType,
        mapped: c.mapped
      }));

      const view = courses.map((c) => ({
        id: c.id,
        name: c.name,
        teacher: c.teacher,
        when: '周' + DAY_LABEL[c.day - 1] + ' 第' + c.block + '大节',
        where: 'E教' + c.roomId + (c.roomType ? '-' + c.roomType : ''),
        weeks: c.weekStart === c.weekEnd ? '第' + c.weekStart + '周' : '第' + c.weekStart + '-' + c.weekEnd + '周',
        mapped: c.mapped,
        bad: !c.mapped
      }));

      const unmapped = parseSchedule.unmappedOf(courses);
      this.parsedCourses = courses;
      this.parsedMeta = result.meta;

      const metaParts = [];
      if (result.meta['学年学期']) {
        metaParts.push(result.meta['学年学期']);
      }
      if (result.meta['班级']) {
        metaParts.push(result.meta['班级']);
      }

      wx.hideLoading();
      this.setData({
        fileName: name || '',
        metaText: metaParts.join(' · '),
        courses: view,
        unscheduled: result.unscheduled,
        unmapped,
        error: '',
        parsed: true,
        canImport: courses.length > 0 && unmapped.length === 0
      });
    } catch (err) {
      wx.hideLoading();
      this.parsedCourses = null;
      this.setData({
        error: err && err.message ? err.message : '解析失败，换个文件再试',
        parsed: false,
        canImport: false,
        courses: []
      });
    }
  },

  onImport() {
    if (!this.data.canImport) {
      return;
    }
    wx.showModal({
      title: '导入课程',
      content: '会覆盖当前课表，换成这 ' + this.data.courses.length + ' 门课',
      confirmText: '导入',
      success: (res) => {
        if (!res.confirm) {
          return;
        }
        if (!storage.setCourses(this.parsedCourses)) {
          wx.showModal({ title: '存不进去', content: '本地存储写入失败，先清一下手机存储再试', showCancel: false });
          return;
        }
        const patch = {};
        const meta = this.parsedMeta || {};
        if (meta['学年学期']) {
          patch.term = meta['学年学期'];
        }
        if (meta['班级']) {
          patch.className = meta['班级'];
        }
        if (meta['专业']) {
          patch.major = meta['专业'];
        }
        // 第一次导入时把开学日期按种子学期补上，当前周立刻能算出来
        if (!storage.getSettings().termStart) {
          patch.termStart = timetable.SEED_TERM_START;
        }
        if (Object.keys(patch).length) {
          storage.setSettings(patch);
        }
        wx.showToast({ title: '已导入', icon: 'success' });
        setTimeout(() => {
          wx.navigateBack();
        }, 600);
      }
    });
  }
});
