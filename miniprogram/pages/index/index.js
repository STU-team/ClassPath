const storage = require('../../utils/storage');
const schedule = require('../../utils/schedule');
const timetableUtil = require('../../utils/timetable');
const roomsData = require('../../data/rooms');

// 「去哪儿」按楼层分组列房间，楼层取房间号首位
const DEST_FLOORS = [1, 2, 3, 4, 5, 6, 7, 8];
const roomsOfFloor = (floor) => roomsData.ROOM_IDS.filter((id) => id.charAt(0) === String(floor));

Page({
  data: {
    tab: 'week',
    firstRun: false,
    weekNow: 1,
    dayLabel: '',
    todayCourses: [],
    rows: [],
    cols: [],
    rowH: 96,
    radius: 8,
    gridHeight: 1248,
    gridLine: 'none',
    weekEmpty: true,
    canJumpToday: false,
    ttName: '',
    sheetVisible: false,
    sheet: null,
    ttSheetVisible: false,
    ttList: [],
    destVisible: false,
    destFloor: 1,
    destFloors: DEST_FLOORS,
    destRooms: roomsOfFloor(1)
  },

  onShow() {
    this.loadCourses();
    this.loadSettings();
    this.setData({ weekNow: this.currentWeek() });
    this.refresh();
  },

  // 该看哪一周：没手动翻过就按开学日期算，翻了就停在翻到的那一周
  currentWeek() {
    const w = storage.getWeek();
    const cur = timetableUtil.weekOfTerm(this.settings.termStart, this.settings.totalWeeks);
    return w.auto !== false && cur ? cur : w.now;
  },

  // 新用户本地没有任何课表：不铺示例数据，直接空网格 + 导入引导
  loadCourses() {
    const has = storage.hasCourses();
    this.courses = has ? storage.getCourses() : [];
    this.setData({ firstRun: !has, ttName: storage.getActiveName() });
  },

  loadSettings() {
    const settings = storage.getSettings();
    const fs = settings.fontSize || 20;
    this.settings = settings;
    this.times = timetableUtil.normalizeTimes(settings.times, settings.periodsPerDay || timetable.DEFAULT_TIMES.length);
    this.setData({
      rowH: settings.rowHeight,
      radius: settings.radius,
      fontSize: fs,
      fontSizeNo: fs + 2,
      fontSizeTime: Math.max(14, fs - 2),
      fontSizeRoom: Math.max(16, fs - 2),
      // 行高压到 72 时，左侧三行小字放不下，只留节次和开始时间
      dense: (settings.rowHeight || 96) < 88,
      gridLine: settings.gridLine || 'none',
      gridHeight: (settings.periodsPerDay || this.times.length) * settings.rowHeight
    });
    wx.setNavigationBarTitle({ title: this.data.ttName || settings.name || 'ClassPath' });
  },

  refresh() {
    const week = this.data.weekNow;
    const today = schedule.todayIndex(new Date());
    const settings = this.settings;
    const grid = schedule.buildGrid(this.courses, week, {
      times: this.times,
      rowH: settings.rowHeight,
      showSaturday: settings.showSaturday,
      showSunday: settings.showSunday,
      firstDay: settings.firstDay
    });
    const todayList = schedule.coursesOfDay(this.courses, today, week).map((c) =>
      Object.assign({}, c, { timeText: schedule.timeTextOf(c, this.times) })
    );
    // 顶部周次条：第几周 + 星期几，下面补这一天的日期；看的不是当前周时标出来
    const currentWeek = timetableUtil.weekOfTerm(settings.termStart, settings.totalWeeks);
    const dayDate = timetableUtil.dateOfTerm(settings.termStart, week, today);
    const dayLabel = schedule.DAY_LABEL[today - 1];
    // 网格线跟课程块共用同一份行高与列数：改字号/行高/圆角时线自己跟着走，不会错位
    const lines = schedule.gridLines(grid.rows.length, grid.cols.length, settings.rowHeight);
    this.setData({
      dayLabel,
      // 顶栏和空态要「周三」这种写法，网格表头才用单字「三」
      dayName: '周' + dayLabel,
      otherWeek: currentWeek ? week !== currentWeek : false,
      dayDate: timetableUtil.formatDate(dayDate),
      todayCourses: todayList,
      rows: grid.rows,
      cols: grid.cols,
      lineTops: lines.tops,
      lineLefts: lines.lefts,
      weekEmpty: grid.cols.every((c) => c.blocks.length === 0),
      canJumpToday: !!currentWeek
    });
  },

  reload() {
    this.loadCourses();
    this.refresh();
  },

  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  changeWeek(e) {
    // 上限跟着「学期周数」走，不是写死的 20 周
    const next = schedule.clampWeek(this.data.weekNow + Number(e.currentTarget.dataset.delta), this.settings.totalWeeks);
    if (next === this.data.weekNow) {
      return;
    }
    // 手动翻周就不自动跟着开学日期走了
    storage.setWeek(next, false);
    this.setData({ weekNow: next });
    this.refresh();
  },

  // 点了周次：按开学日期算回当前周
  jumpToday() {
    const target = timetableUtil.weekOfTerm(this.settings.termStart, this.settings.totalWeeks);
    if (!target || target === this.data.weekNow) {
      return;
    }
    // 回到本周 = 交还给自动，之后按日期算
    storage.setWeek(target, true);
    this.setData({ weekNow: target });
    this.refresh();
  },

  findCourse(id) {
    return this.courses.filter((c) => c.id === id)[0];
  },

  // 单击课程：弹出详情面板
  onTapCourse(e) {
    const course = this.findCourse(e.currentTarget.dataset.id);
    if (!course) {
      return;
    }
    this.setData({
      sheetVisible: true,
      sheet: {
        id: course.id,
        name: course.name,
        color: schedule.colorOf(course.name),
        weekText: schedule.weekTextOf(course),
        timeText: schedule.timeTextOf(course, this.times),
        roomText: course.roomRaw || '东海岸-E教' + course.roomId,
        teacher: course.teacher || '—',
        note: course.note || ''
      }
    });
  },

  // 单击空格：按这一格所在的星期与大节新建课程
  onTapEmpty(e) {
    const day = Number(e.currentTarget.dataset.day);
    const block = schedule.blockOfRow(Number(e.currentTarget.dataset.row));
    wx.navigateTo({ url: '/pages/edit/edit?day=' + day + '&block=' + block });
  },

  goImport() {
    wx.navigateTo({ url: '/pkgImport/pages/import/import' });
  },

  // 顶部课表名：在本页弹浮窗切换，不跳页
  openTtSheet() {
    const tt = storage.getTimetables();
    this.setData({
      ttList: tt.items.map((t) => Object.assign({}, t, { active: t.id === tt.active })),
      ttSheetVisible: true
    });
  },

  closeTtSheet() {
    this.setData({ ttSheetVisible: false });
  },

  onPickTt(e) {
    const id = e.currentTarget.dataset.id;
    if (id === storage.getTimetables().active) {
      this.closeTtSheet();
      return;
    }
    if (!storage.setActiveTimetable(id)) {
      wx.showToast({ title: '切换失败', icon: 'none' });
      return;
    }
    this.closeTtSheet();
    this.loadCourses();
    this.loadSettings();
    this.setData({ weekNow: this.currentWeek() });
    this.refresh();
    wx.showToast({ title: '已切换', icon: 'success' });
  },

  // 课表管理页：改名、删除、新建
  goTimetables() {
    this.closeTtSheet();
    wx.navigateTo({ url: '/pages/timetables/timetables' });
  },

  // 中间那个箭头按钮：临时指路，选一间房就去
  openDestSheet() {
    this.setData({ destVisible: true, destRooms: roomsOfFloor(this.data.destFloor) });
  },

  closeDest() {
    this.setData({ destVisible: false });
  },

  onPickFloor(e) {
    const floor = Number(e.currentTarget.dataset.floor);
    this.setData({ destFloor: floor, destRooms: roomsOfFloor(floor) });
  },

  onPickRoom(e) {
    const room = e.currentTarget.dataset.room;
    this.setData({ destVisible: false });
    wx.navigateTo({ url: '/pages/route/route?room=' + room });
  },

  // 引导卡里的「手动添加」：直接开一张空白的编辑页
  goAdd() {
    wx.navigateTo({ url: '/pages/edit/edit' });
  },

  // 长按课程：直接跳去教室那一页
  onLongPressCourse(e) {
    wx.navigateTo({ url: '/pages/route/route?id=' + e.currentTarget.dataset.id });
    if (this.data.sheetVisible) {
      this.setData({ sheetVisible: false });
    }
  },

  closeSheet() {
    this.setData({ sheetVisible: false });
  },

  noop() {},

  onNoteInput(e) {
    this.setData({ 'sheet.note': e.detail.value });
  },

  saveNote() {
    const id = this.data.sheet.id;
    const note = (this.data.sheet.note || '').trim();
    const list = this.courses.map((c) => (c.id === id ? Object.assign({}, c, { note }) : c));
    storage.setCourses(list);
    this.reload();
  },

  sheetEdit() {
    const id = this.data.sheet.id;
    this.closeSheet();
    wx.navigateTo({ url: '/pages/edit/edit?id=' + id });
  },

  sheetCopy() {
    const id = this.data.sheet.id;
    const source = this.findCourse(id);
    if (!source) {
      return;
    }
    const copy = Object.assign({}, source, { id: 'u' + Date.now(), note: '' });
    const list = this.courses.concat([copy]);
    if (!storage.setCourses(list)) {
      wx.showToast({ title: '复制失败，请重试', icon: 'none' });
      return;
    }
    this.closeSheet();
    this.reload();
    wx.showToast({ title: '已复制，可在课程管理里调整', icon: 'none' });
  },

  sheetDelete() {
    const self = this;
    const id = this.data.sheet.id;
    const name = this.data.sheet.name;
    wx.showModal({
      title: '删除这门课',
      content: name,
      success(res) {
        if (!res.confirm) {
          return;
        }
        const list = self.courses.filter((c) => c.id !== id);
        if (!storage.setCourses(list)) {
          wx.showToast({ title: '删除失败，请重试', icon: 'none' });
          return;
        }
        self.closeSheet();
        self.reload();
      }
    });
  },

  sheetRoute() {
    const id = this.data.sheet.id;
    this.closeSheet();
    wx.navigateTo({ url: '/pages/route/route?id=' + id });
  }
});
