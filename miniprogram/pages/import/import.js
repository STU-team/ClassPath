const storage = require('../../utils/storage');
const rooms = require('../../data/rooms');
const parseSchedule = require('../../utils/parseSchedule');
const timetable = require('../../data/timetable');
const schedule = require('../../utils/schedule');

const DAY_LABEL = schedule.DAY_LABEL;

Page({
  data: {
    status: 'idle', // idle / parsed / failed
    steps: [],
    fileName: '',
    fileSize: '',
    filePath: '',
    metaText: '',
    sheetName: '',
    rowCount: 0,
    rawPreview: [],
    courses: [],
    unscheduled: [],
    unmapped: [],
    error: '',
    canImport: false,
    expandedId: ''
  },

  // 每一步都记下来，界面上逐条显示，出问题能看出卡在哪一步
  step(label, ok, msg) {
    const steps = this.data.steps.concat([{ label, ok, msg: msg || '' }]);
    this.setData({ steps });
  },

  resetSteps() {
    this.setData({ steps: [], status: 'idle', error: '', courses: [], canImport: false });
  },

  onChooseFile() {
    this.resetSteps();
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['xls', 'xlsx', 'csv'],
      success: (res) => {
        const file = res.tempFiles && res.tempFiles[0];
        if (!file) {
          this.step('选择文件', false, '没拿到文件');
          this.setData({ status: 'failed', error: '没拿到文件，重选一次' });
          return;
        }
        this.setData({
          fileName: file.name || '',
          fileSize: file.size ? Math.round(file.size / 1024) + ' KB' : '',
          filePath: file.path || ''
        });
        this.step('选择文件', true, (file.name || '') + (file.size ? ' · ' + Math.round(file.size / 1024) + ' KB' : ''));
        this.readFile(file);
      },
      fail: (err) => {
        const msg = (err && err.errMsg) || '未知原因';
        if (msg.indexOf('cancel') >= 0) {
          this.setData({ steps: [] });
          return;
        }
        this.step('选择文件', false, msg);
        this.setData({ status: 'failed', error: '选不到文件：' + msg });
      }
    });
  },

  readFile(file) {
    const isText = /\.(csv|txt)$/i.test(file.name || '');
    // 二进制文件不能带 encoding 参数，带上了会被解成文本，SheetJS 再拿去当表格读就是一堆乱码
    const opt = {
      filePath: file.path,
      success: (res) => {
        if (!isText && typeof res.data === 'string') {
          this.step('读取文件', false, '读成了文本，没拿到二进制内容');
          this.setData({ status: 'failed', error: '文件被当成文本读了，解析出来的会是乱码。把这条报错发我，我改读取方式' });
          return;
        }
        const size = typeof res.data === 'string' ? res.data.length : res.data.byteLength;
        this.step('读取文件', true, '拿到 ' + (size || 0) + ' ' + (isText ? '字符' : '字节'));
        this.parse(file, res.data, isText);
      },
      fail: (err) => {
        const msg = (err && err.errMsg) || '未知原因';
        this.step('读取文件', false, msg);
        this.setData({ status: 'failed', error: '文件读不出来：' + msg });
      }
    };
    if (isText) {
      opt.encoding = 'utf8';
    }
    wx.getFileSystemManager().readFile(opt);
  },

  // 点开文件，用系统自带的表格预览看里面到底是什么，和微信里点开文件一样
  onOpenFile() {
    const p = this.data.filePath;
    if (!p) {
      return;
    }
    const m = /\.([a-zA-Z0-9]+)$/.exec(this.data.fileName || '');
    const fileType = m ? m[1].toLowerCase() : '';
    wx.openDocument({
      filePath: p,
      fileType: fileType,
      showMenu: true,
      success: () => {},
      fail: (err) => {
        const msg = (err && err.errMsg) || '未知原因';
        wx.showModal({
          title: '打开预览失败',
          content: msg + '。可以先看下面的表格原文，或者把文件重新发一次到聊天里再选',
          showCancel: false
        });
      }
    });
  },

  onCopyPath() {
    if (!this.data.filePath) {
      return;
    }
    wx.setClipboardData({ data: this.data.filePath });
  },

  // 表格 -> 课程列表。任何一步失败都把原因写到界面上，不静默出半份数据
  parse(file, data, isText) {
    let XLSX;
    try {
      XLSX = require('../../libs/xlsx.full.min.js');
      this.step('加载解析库', true, '');
    } catch (err) {
      this.step('加载解析库', false, err && err.message ? err.message : '加载失败');
      this.setData({ status: 'failed', error: '解析库没加载起来，先重新编译项目' });
      return;
    }

    let wb;
    try {
      wb = isText ? XLSX.read(data, { type: 'string' }) : XLSX.read(data, { type: 'array' });
    } catch (err) {
      const m = err && err.message ? err.message : '读不了这个表格';
      this.step('识别表格', false, m);
      this.setData({ status: 'failed', error: '这个文件不是 Excel 能识别的格式：' + m });
      return;
    }
    const sheetNames = (wb && wb.SheetNames) || [];
    this.step('识别表格', sheetNames.length > 0, sheetNames.join(' / '));
    if (!sheetNames.length) {
      this.setData({ status: 'failed', error: '表格里没有工作表，可能文件是空的' });
      return;
    }

    let rows;
    try {
      const ws = wb.Sheets[sheetNames[0]];
      rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: true, defval: '' });
    } catch (err) {
      this.step('读出单元格', false, err && err.message ? err.message : '');
      this.setData({ status: 'failed', error: '单元格读不出来：' + (err && err.message ? err.message : '') });
      return;
    }
    this.step('读出单元格', rows.length > 0, rows.length + ' 行');

    // 原始表格前 8 行，留着让用户核对是不是导对了
    const rawPreview = rows.slice(0, 8).map((r) => {
      const cells = r.map((c) => String(c).replace(/\s+/g, ' ').trim()).filter(Boolean);
      return cells.length ? cells.join(' | ') : '(空行)';
    });

    let result;
    try {
      result = parseSchedule.parseRows(rows, rooms.ROOM_IDS);
    } catch (err) {
      const m = (err && err.message) || '解析失败';
      this.step('识别课表结构', false, m);
      this.setData({
        status: 'failed',
        error: m,
        sheetName: sheetNames[0],
        rowCount: rows.length,
        rawPreview
      });
      return;
    }
    this.step('识别课表结构', result.courses.length > 0, result.courses.length + ' 门课');

    if (!result.courses.length) {
      this.setData({
        status: 'failed',
        error: '这个表里没读到带教室的课程。看下面的原始表格确认一下是不是教务系统导出的那张课表',
        sheetName: sheetNames[0],
        rowCount: rows.length,
        rawPreview
      });
      return;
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
      rawText: c.rawText,
      mapped: c.mapped
    }));

    const view = courses.map((c) => ({
      id: c.id,
      name: c.name,
      teacher: c.teacher,
      when: '周' + DAY_LABEL[c.day - 1] + ' 第' + c.block + '大节',
      where: 'E教' + c.roomId + (c.roomType ? '-' + c.roomType : ''),
      weeks: c.weekStart === c.weekEnd ? '第' + c.weekStart + '周' : '第' + c.weekStart + '-' + c.weekEnd + '周',
      rawText: c.rawText,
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

    this.setData({
      status: 'parsed',
      sheetName: sheetNames[0],
      rowCount: rows.length,
      rawPreview,
      metaText: metaParts.join(' · '),
      courses: view,
      unscheduled: result.unscheduled,
      unmapped,
      error: '',
      canImport: courses.length > 0 && unmapped.length === 0
    });
  },

  // 点课程行展开原始单元格原文，用来看字段有没有被读歪
  onToggleRaw(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ expandedId: this.data.expandedId === id ? '' : id });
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
