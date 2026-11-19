const storage = require('../../../utils/storage');
const rooms = require('../../../data/rooms');
const parseSchedule = require('../../../utils/parseSchedule');
const timetable = require('../../../data/timetable');
const schedule = require('../../../utils/schedule');

const DAY_LABEL = schedule.DAY_LABEL;

// 解析结果先存一份到本地，看完文件预览回来还能直接导入，不用再选一次文件
const DRAFT_KEY = 'cp.import.draft';
const DRAFT_FIELDS = [
  'fileName', 'fileSize', 'filePath', 'formatLabel', 'sheetName', 'rowCount',
  'rawPreview', 'metaText', 'courses', 'unscheduled', 'unmapped', 'canImport'
];

// 按文件头判类型：xls 是 OLE、xlsx 是 zip，教务系统还有「假 xls」（实为 HTML）
function sniff(bytes) {
  const head = Array.prototype.slice.call(bytes, 0, 8);
  const hex = head.map((b) => (b < 16 ? '0' : '') + b.toString(16)).join(' ');
  const ascii = Array.prototype.slice.call(bytes, 0, 400).map((b) => (b < 32 || b > 126 ? ' ' : String.fromCharCode(b))).join('');
  const lower = ascii.toLowerCase();

  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) {
    return { kind: 'ole', label: '老版 xls 二进制（OLE）', hex };
  }
  if (head[0] === 0x50 && head[1] === 0x4b) {
    return { kind: 'zip', label: 'xlsx 压缩包（zip）', hex };
  }
  if (lower.indexOf('<table') >= 0 || lower.indexOf('<html') >= 0) {
    return { kind: 'html', label: '其实是 HTML 表格（教务系统常见）', hex };
  }
  return { kind: 'unknown', label: '认不出文件类型', hex };
}

Page({
  data: {
    mode: 'file', // file / paste
    pasteText: '',
    status: 'idle', // idle / parsed / failed
    steps: [],
    fileName: '',
    fileSize: '',
    fileBytes: 0,
    filePath: '',
    formatLabel: '',
    metaText: '',
    sheetName: '',
    rowCount: 0,
    rawPreview: [],
    courses: [],
    unscheduled: [],
    unmapped: [],
    error: '',
    canImport: false,
    expandedId: '',
    // 上次导入记录与现有课表，进页面就能看到，不用再猜导过什么
    imports: [],
    ttName: '',
    ttCount: 0,
    hasTt: false,
    importSheet: false,
    importMode: 'overwrite',
    newName: ''
  },

  // 每一步都记下来，界面上逐条显示，出问题能看出卡在哪一步
  step(label, ok, msg) {
    this.setData({ steps: this.data.steps.concat([{ label, ok, msg: msg || '' }]) });
  },

  resetSteps() {
    this.clearDraft();
    this.setData({ steps: [], status: 'idle', error: '', courses: [], canImport: false });
  },

  // 预览文件会离开页面，回来时页面可能被重进，把上次解析结果从本地读回来
  onShow() {
    this.loadTimetables();
    if (this.data.status === 'parsed') {
      return;
    }
    const draft = this.readDraft();
    if (!draft || !draft.courses || !draft.courses.length) {
      return;
    }
    this.parsedCourses = draft.parsedCourses;
    this.parsedMeta = draft.meta || {};
    const patch = { status: 'parsed', error: '', steps: draft.steps || [] };
    DRAFT_FIELDS.forEach((k) => {
      patch[k] = draft[k];
    });
    this.setData(patch);
  },

  // 现有课表与这套课表的导入记录：导入页重进不再是一张白纸
  loadTimetables() {
    const tt = storage.getTimetables();
    const active = tt.items.filter((t) => t.id === tt.active)[0];
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    const records = storage.getImportRecords().map((r) => {
      const d = new Date(r.at);
      return {
        at: r.at,
        fileName: r.fileName || '课表文件',
        time: (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes()),
        count: r.count || 0,
        mode: r.mode === 'overwrite' ? '覆盖' : '新建',
        filePath: r.filePath || ''
      };
    });
    this.setData({
      imports: records,
      hasTt: tt.items.length > 0,
      ttName: active ? active.name : '',
      ttCount: active ? active.count : 0
    });
  },

  saveDraft(extra) {
    try {
      const draft = Object.assign({ parsedCourses: this.parsedCourses, meta: this.parsedMeta }, extra);
      wx.setStorageSync(DRAFT_KEY, draft);
    } catch (err) {
      // 存不进只影响「回来还能导入」这个便利，不影响本次解析结果
    }
  },

  readDraft() {
    try {
      return wx.getStorageSync(DRAFT_KEY) || null;
    } catch (err) {
      return null;
    }
  },

  clearDraft() {
    try {
      wx.removeStorageSync(DRAFT_KEY);
    } catch (err) {
      // 清不掉也无所谓，下次解析会覆盖
    }
  },

  // 粘贴文字同样交给 SheetJS 解析，制表符和逗号都认
  onPasteInput(e) {
    this.setData({ pasteText: e.detail.value });
  },

  switchMode(e) {
    const mode = e.currentTarget.dataset.mode;
    if (mode === this.data.mode) {
      return;
    }
    this.resetSteps();
    this.setData({
      mode,
      status: 'idle',
      error: '',
      courses: [],
      canImport: false,
      fileName: '',
      filePath: '',
      fileSize: '',
      fileBytes: 0,
      formatLabel: '',
      sheetName: '',
      rowCount: 0,
      rawPreview: []
    });
  },

  onParsePaste() {
    const text = String(this.data.pasteText || '').trim();
    this.resetSteps();
    this.setData({ fileName: '', filePath: '', fileSize: '', formatLabel: '' });
    if (!text) {
      this.step('读取文字', false, '粘贴框是空的');
      this.setData({ status: 'failed', error: '先在粘贴框里贴上从表格复制的文字' });
      return;
    }
    this.step('读取文字', true, text.length + ' 字符');
    this.setData({ formatLabel: '纯文本（制表符或逗号分隔）' });
    let XLSX;
    try {
      XLSX = require('../../libs/xlsx.full.min.js');
      this.step('准备解析', true, '');
    } catch (err) {
      this.step('准备解析', false, err && err.message ? err.message : '没准备好');
      this.setData({ status: 'failed', error: '文件没法读取解析，退出重进后再试一次' });
      return;
    }
    let wb;
    try {
      // Excel 复制是制表符，网页/记事本多是逗号，显式指定分隔符
      const fs = text.indexOf('\t') >= 0 ? '\t' : ',';
      wb = XLSX.read(text, { type: 'string', FS: fs });
    } catch (err) {
      this.step('识别表格', false, (err && err.message) || '读不了');
      this.setData({ status: 'failed', error: '这段文字读不成表格：' + ((err && err.message) || '未知原因') });
      return;
    }
    this.handleWorkbook(XLSX, wb);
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
        const dup = storage
          .getImportRecords()
          .filter((r) => r.fileName === (file.name || '') && Number(r.size) === Number(file.size || 0))[0];
        const proceed = () => {
          this.setData({
            fileName: file.name || '',
            fileSize: file.size ? Math.round(file.size / 1024) + ' KB' : '',
            fileBytes: file.size || 0,
            filePath: file.path || ''
          });
          this.step('选择文件', true, (file.name || '') + (file.size ? ' · ' + Math.round(file.size / 1024) + ' KB' : ''));
          this.readFile(file);
        };
        if (!dup) {
          proceed();
          return;
        }
        // 只是提醒，不是拦死：确认后照常导入
        this.setData({ steps: [] });
        wx.showModal({
          title: '这份文件导入过了',
          content: '「' + file.name + '」之前已经导入过这套课表，还要再导入一次吗？',
          confirmText: '继续导入',
          cancelText: '不用了',
          success: (r) => {
            if (r.confirm) {
              proceed();
            }
          }
        });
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

  // 文本文件按 utf8 读，二进制按 base64 读再还原成字节数组：
  // readFile 拿 ArrayBuffer 时机型差异大，容易被当成文本
  readFile(file) {
    const isText = /\.(csv|txt)$/i.test(file.name || '');
    wx.getFileSystemManager().readFile({
      filePath: file.path,
      encoding: isText ? 'utf8' : 'base64',
      success: (res) => {
        if (isText) {
          this.step('读取文件', true, '拿到 ' + String(res.data).length + ' 字符');
          this.parseText(file, res.data);
          return;
        }
        let bytes;
        try {
          const ab = wx.base64ToArrayBuffer(res.data);
          bytes = new Uint8Array(ab);
        } catch (err) {
          this.step('读取文件', false, '还原二进制失败');
          this.setData({ status: 'failed', error: '文件读出来还原失败，换个文件或重新发一次再试' });
          return;
        }
        if (!bytes.length) {
          this.step('读取文件', false, '内容为空');
          this.setData({ status: 'failed', error: '这个文件是空的' });
          return;
        }
        this.step('读取文件', true, '拿到 ' + bytes.length + ' 字节');
        this.parseBytes(file, bytes);
      },
      fail: (err) => {
        const msg = (err && err.errMsg) || '未知原因';
        this.step('读取文件', false, msg);
        this.setData({ status: 'failed', error: '文件读不出来：' + msg });
      }
    });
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

  // 二进制文件：先看文件头，HTML 假 xls 单独处理，其余交给 SheetJS
  parseBytes(file, bytes) {
    const info = sniff(bytes);
    this.setData({ formatLabel: info.label });
    this.step('识别文件格式', info.kind !== 'unknown', info.label + ' 头 ' + info.hex);
    if (info.kind === 'unknown') {
      this.setData({ status: 'failed', error: '这个文件里读不出表格内容，换一份教务系统直接导出的文件试试' });
      return;
    }

    let XLSX;
    try {
      XLSX = require('../../libs/xlsx.full.min.js');
      this.step('准备解析', true, '');
    } catch (err) {
      this.step('准备解析', false, err && err.message ? err.message : '没准备好');
      this.setData({ status: 'failed', error: '文件没法读取解析，退出重进后再试一次' });
      return;
    }

    let wb;
    try {
      if (info.kind === 'html') {
        // 教务系统导出的假 xls，内容是 HTML 表格，先解码成文本再交给 SheetJS
        const text = this.decodeText(bytes);
        wb = XLSX.read(text, { type: 'string' });
      } else {
        wb = XLSX.read(bytes, { type: 'array' });
      }
    } catch (err) {
      this.step('识别表格', false, (err && err.message) || '读不了');
      this.setData({ status: 'failed', error: '这个表格打不开：' + ((err && err.message) || '未知原因') });
      return;
    }
    this.handleWorkbook(XLSX, wb);
  },

  // 纯文本（csv / txt / 解出来的 html）
  parseText(file, text) {
    let XLSX;
    try {
      XLSX = require('../../libs/xlsx.full.min.js');
      this.step('准备解析', true, '');
    } catch (err) {
      this.step('准备解析', false, err && err.message ? err.message : '没准备好');
      this.setData({ status: 'failed', error: '文件没法读取解析，退出重进后再试一次' });
      return;
    }
    let wb;
    try {
      wb = XLSX.read(String(text), { type: 'string' });
    } catch (err) {
      this.step('识别表格', false, (err && err.message) || '读不了');
      this.setData({ status: 'failed', error: '这个文件打不开：' + ((err && err.message) || '未知原因') });
      return;
    }
    this.handleWorkbook(XLSX, wb);
  },

  // UTF-8 手工解码，避免依赖 TextDecoder 在部分基础库下不存在
  decodeText(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      const c = bytes[i];
      if (c < 0x80) {
        out += String.fromCharCode(c);
      } else if (c < 0xe0 && i + 1 < bytes.length) {
        out += String.fromCharCode(((c & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
        i += 1;
      } else if (c < 0xf0 && i + 2 < bytes.length) {
        out += String.fromCharCode(((c & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f));
        i += 2;
      } else {
        out += ' ';
      }
    }
    return out;
  },

  // 工作簿 -> 找到含「星期X」表头的那张工作表 -> 课程列表
  handleWorkbook(XLSX, wb) {
    const names = (wb && wb.SheetNames) || [];
    this.step('识别表格', names.length > 0, names.length ? names.join(' / ') : '没有工作表');
    if (!names.length) {
      this.setData({ status: 'failed', error: '表格里没有工作表，可能文件是空的' });
      return;
    }

    let picked = null;
    let pickedRows = null;
    const sheetStats = [];
    for (let i = 0; i < names.length; i++) {
      let rows;
      try {
        rows = XLSX.utils.sheet_to_json(wb.Sheets[names[i]], { header: 1, blankrows: true, defval: '' });
      } catch (err) {
        sheetStats.push(names[i] + '(读不出)');
        continue;
      }
      sheetStats.push(names[i] + ' ' + rows.length + ' 行');
      const hasHeader = rows.some((r) => r.some((c) => parseSchedule.WEEKDAY[String(c).trim()]));
      if (hasHeader && !picked) {
        picked = names[i];
        pickedRows = rows;
      }
    }
    this.step('工作表检查', !!picked, sheetStats.join('，'));

    const rawPreview = ((pickedRows || []).slice(0, 8) || []).map((r) => {
      const cells = r.map((c) => String(c).replace(/\s+/g, ' ').trim()).filter(Boolean);
      return cells.length ? cells.join(' | ') : '(空行)';
    });

    if (!picked) {
      const first = names[0];
      let rows0 = [];
      try {
        rows0 = XLSX.utils.sheet_to_json(wb.Sheets[first], { header: 1, blankrows: true, defval: '' });
      } catch (err) {
        rows0 = [];
      }
      this.setData({
        status: 'failed',
        error: this.data.formatLabel.indexOf('HTML') >= 0
          ? '这张表里没有「星期一」到「星期日」的表头，可能不是教务系统导出的那张课表'
          : '表格里没找到「星期一」到「星期日」的表头，可能选错了工作表，换一张试试；也可以改用「粘贴文字」方式导入',
        sheetName: first,
        rowCount: rows0.length,
        rawPreview: rows0.slice(0, 8).map((r) => {
          const cells = r.map((c) => String(c).replace(/\s+/g, ' ').trim()).filter(Boolean);
          return cells.length ? cells.join(' | ') : '(空行)';
        })
      });
      return;
    }

    let result;
    try {
      result = parseSchedule.parseRows(pickedRows, rooms.ROOM_IDS);
    } catch (err) {
      const m = (err && err.message) || '解析失败';
      this.step('识别课表结构', false, m);
      this.setData({ status: 'failed', error: m, sheetName: picked, rowCount: pickedRows.length, rawPreview });
      return;
    }
    this.step('识别课表结构', result.courses.length > 0, result.courses.length + ' 门课');

    if (!result.courses.length) {
      this.setData({
        status: 'failed',
        error: '这张表有星期表头，但没读到带教室的课，先确认是不是导错了工作表；也可以改用「粘贴文字」方式再试',
        sheetName: picked,
        rowCount: pickedRows.length,
        rawPreview
      });
      return;
    }

    this.applyParsed(result, picked, pickedRows.length, rawPreview);
  },

  applyParsed(result, sheetName, rowCount, rawPreview) {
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
      // 不在 E 栋的场地（体育馆等）直接显示原始地点，不当成教室号
      where: c.roomId ? 'E教' + c.roomId + (c.roomType ? '-' + c.roomType : '') : String(c.roomRaw || '').replace(/^东海岸-/, ''),
      weeks: c.weekStart === c.weekEnd ? '第' + c.weekStart + '周' : '第' + c.weekStart + '-' + c.weekEnd + '周',
      rawText: c.rawText,
      mapped: c.mapped,
      bad: !c.mapped && !!c.roomId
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
      sheetName,
      rowCount,
      rawPreview,
      metaText: metaParts.join(' · '),
      courses: view,
      unscheduled: result.unscheduled,
      unmapped,
      error: '',
      canImport: courses.length > 0 && unmapped.length === 0
    });

    // 解析结果落一份草稿，页面被重进或看完文件预览回来都能接着导入
    this.saveDraft({
      fileName: this.data.fileName,
      fileSize: this.data.fileSize,
      filePath: this.data.filePath,
      formatLabel: this.data.formatLabel,
      sheetName,
      rowCount,
      rawPreview,
      metaText: metaParts.join(' · '),
      courses: view,
      unscheduled: result.unscheduled,
      unmapped,
      canImport: courses.length > 0 && unmapped.length === 0,
      steps: this.data.steps
    });
  },

  // 点课程行展开原始单元格原文，用来看字段有没有被读歪
  onToggleRaw(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ expandedId: this.data.expandedId === id ? '' : id });
  },

  // 点导入：已有课表时先选「覆盖当前」还是「新建一套」，新用户直接导入
  onImport() {
    if (!this.data.canImport) {
      return;
    }
    const meta = this.parsedMeta || {};
    if (!this.data.hasTt) {
      this.applyImport('new', meta['学年学期'] || '我的课表');
      return;
    }
    this.setData({
      importSheet: true,
      importMode: 'overwrite',
      newName: this.suggestName(meta['学年学期'] || '新的一学期')
    });
  },

  // 新建时的默认名：学期名已经用过就提前加序号，让用户看到并自己改，不静默改
  suggestName(base) {
    const names = storage.getTimetables().items.map((t) => t.name);
    if (names.indexOf(base) < 0) {
      return base;
    }
    let i = 2;
    while (names.indexOf(base + ' ' + i) >= 0) {
      i += 1;
    }
    return base + ' ' + i;
  },

  closeSheet() {
    this.setData({ importSheet: false });
  },

  noop() {},

  goTimetables() {
    wx.navigateTo({ url: '/pages/timetables/timetables' });
  },

  onPickMode(e) {
    this.setData({ importMode: e.currentTarget.dataset.mode });
  },

  onNameInput(e) {
    this.setData({ newName: e.detail.value });
  },

  confirmImport() {
    this.setData({ importSheet: false });
    if (this.data.importMode === 'overwrite') {
      this.applyImport('overwrite', this.data.ttName);
      return;
    }
    const name = String(this.data.newName || '').trim() || '我的课表';
    this.applyImport('new', name);
  },

  applyImport(mode, name) {
    const meta = this.parsedMeta || {};
    let ok = false;
    if (mode === 'overwrite') {
      ok = storage.setCourses(this.parsedCourses);
    } else {
      ok = !!storage.addTimetable(name, this.parsedCourses, meta);
    }
    if (!ok) {
      wx.showModal({ title: '存不进去', content: '保存失败了，稍后再试一次；如果一直失败，清理一下手机空间再试', showCancel: false });
      return;
    }
    const patch = {};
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
    // 选文件导入的，把原文件存到本机，之后还能点开看
    this.keepImportFile((savedPath) => {
      storage.addImportRecord({
        fileName: this.data.fileName || '粘贴的课表文字',
        size: this.data.fileBytes || 0,
        count: this.data.courses.length,
        mode,
        term: meta['学年学期'] || '',
        filePath: savedPath
      });
      wx.showToast({ title: '已导入', icon: 'success' });
      this.clearDraft();
      this.loadTimetables();
      setTimeout(() => {
        wx.navigateBack();
      }, 600);
    });
  },

  // saveFile 会把临时文件挪到小程序自己的目录，下次进来仍能打开；失败只影响回看不影响导入
  keepImportFile(cb) {
    const p = this.data.filePath;
    if (!p || this.data.mode !== 'file') {
      cb('');
      return;
    }
    try {
      wx.getFileSystemManager().saveFile({
        tempFilePath: p,
        success: (res) => cb(res.savedFilePath || ''),
        fail: () => cb('')
      });
    } catch (err) {
      cb('');
    }
  },

  openLastFile(e) {
    const r = this.data.imports[Number(e.currentTarget.dataset.index)];
    if (!r || !r.filePath) {
      wx.showModal({
        title: '看不到了',
        content: '这条记录没留下原文件（比如是用粘贴文字导入的），重新选文件导入时就会存下来',
        showCancel: false
      });
      return;
    }
    const m = /\.([a-zA-Z0-9]+)$/.exec(r.fileName || '');
    wx.openDocument({
      filePath: r.filePath,
      fileType: m ? m[1].toLowerCase() : '',
      showMenu: true,
      fail: () => {
        wx.showModal({ title: '打开失败', content: '文件可能被清理了，重新导入一次就会再存一份', showCancel: false });
      }
    });
  }
});
