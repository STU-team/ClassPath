/* 滚筒组件：单列传 labels/index，多列传 columns（{ labels, index, ring, title, link }） */
const ITEM_RPX = 120;
const VIEW_RPX = 480;

function clamp(v, max) {
  return Math.max(0, Math.min(max, Number(v) || 0));
}

// 居中那格最实，相邻略小，再远更淡；不加粗
function itemsOf(labels, selected, ring) {
  const n = labels.length;
  return labels.map((label, i) => {
    let d = Math.abs(i - selected);
    if (ring && d > n / 2) {
      d = n - d;
    }
    return { label, i, cls: d === 0 ? 'near' : d === 1 ? 'near1' : 'far' };
  });
}

Component({
  properties: {
    visible: { type: Boolean, value: false },
    title: { type: String, value: '' },
    labels: { type: Array, value: [] },
    index: { type: Number, value: 0 },
    columns: { type: Array, value: [] },
    // 底部按钮文案，默认「确定」
    confirmText: { type: String, value: '确定' }
  },

  data: {
    cols: [],
    heads: [],
    headOn: false,
    itemPx: 60,
    viewPx: 240,
    padPx: 90
  },

  observers: {
    'visible, index, labels, columns': function (visible, index, labels, columns) {
      if (visible) {
        this.build(index, labels, columns);
      }
    }
  },

  lifetimes: {
    attached() {
      this.metrics();
    }
  },

  methods: {
    metrics() {
      const info = (wx.getWindowInfo && wx.getWindowInfo()) || {};
      const ratio = (info.windowWidth || 375) / 750;
      if (!this.itemPx) {
        this.itemPx = ITEM_RPX * ratio;
        this.viewPx = VIEW_RPX * ratio;
        this.padPx = ((VIEW_RPX - ITEM_RPX) / 2) * ratio;
      }
      return this.itemPx;
    },

    build(index, labels, columns) {
      clearTimeout(this.settle);
      const item = this.metrics();
      const src = columns && columns.length ? columns : [{ labels, index }];
      this.labelsOfCol = src.map((c) => c.labels || []);
      this.rings = src.map((c) => !!c.ring);
      // 只有 link 列之间互相推拉，没标 link 的列各动各的
      this.links = src.map((c) => !!c.link);
      this.nears = src.map((c, i) => clamp(c.index, this.labelsOfCol[i].length - 1));
      this.tops = this.nears.map((n, i) => (this.rings[i] ? this.labelsOfCol[i].length + n : n) * item);
      const heads = src.map((c) => c.title || '');
      this.setData({
        cols: src.map((c, i) => ({
          items: this.itemsAt(i, this.nears[i]),
          top: this.tops[i],
          ring: this.rings[i],
          itemPx: item
        })),
        heads,
        headOn: heads.some((t) => !!t),
        itemPx: item,
        viewPx: this.viewPx,
        padPx: this.padPx
      });
    },

    // 循环列铺三份，同三份内容完全一样，平移回中间看不出跳动
    itemsAt(ci, real) {
      const labels = this.labelsOfCol[ci] || [];
      if (!this.rings[ci]) {
        return itemsOf(labels, real, false);
      }
      const n = labels.length;
      const base = itemsOf(labels, real, true);
      const out = [];
      for (let copy = 0; copy < 3; copy++) {
        for (let i = 0; i < n; i++) {
          out.push({ label: labels[i], i: copy * n + i, cls: base[i].cls });
        }
      }
      return out;
    },

    // 滚动时只换远近层次；循环列越过边界立刻平移回中间
    onScroll(e) {
      const ci = Number(e.currentTarget.dataset.col) || 0;
      const n = (this.labelsOfCol[ci] || []).length;
      let idx = clamp(Math.round(e.detail.scrollTop / this.itemPx), this.rings[ci] ? n * 3 - 1 : n - 1);
      let top = e.detail.scrollTop;
      if (this.rings[ci]) {
        if (idx < n) {
          idx += n;
          top = idx * this.itemPx;
        } else if (idx >= n * 2) {
          idx -= n;
          top = idx * this.itemPx;
        }
      }
      const real = idx % n;
      this.tops[ci] = top;
      if (this.nears[ci] !== real || (this.rings[ci] && Math.abs(e.detail.scrollTop - top) > 1)) {
        this.nears[ci] = real;
        const patch = { ['cols[' + ci + '].items']: this.itemsAt(ci, real) };
        // 循环列平移回中间时要一起改写 scroll-top，普通列在滚动中不动它
        if (this.rings[ci]) {
          patch['cols[' + ci + '].top'] = top;
        }
        this.setData(patch);
      }
      // 惯性停下后补一次吸附，不依赖 touchend 一定触发
      clearTimeout(this.settle);
      this.settle = setTimeout(() => { this.settle = null; this.snap(ci); }, 200);
    },

    // scroll-top 已是目标值时小程序不会重新定位，先偏 2px 再回正
    setTop(ci, target, actual) {
      const k = 'cols[' + ci + '].top';
      const cur = this.data.cols[ci].top || 0;
      if (Math.abs(actual - target) <= 1 && Math.abs(cur - target) <= 1) {
        return;
      }
      if (Math.abs(cur - target) <= 1) {
        this.setData({ [k]: target + 2 }, () => this.setData({ [k]: target }));
      } else {
        this.setData({ [k]: target });
      }
    },

    // 吸附到最近一格，循环列回中间那一份；多列按 ordered 推平
    snap(ci) {
      clearTimeout(this.settle);
      this.settle = null;
      const n = (this.labelsOfCol[ci] || []).length;
      const before = this.nears.slice();
      const idx = clamp(Math.round((this.tops[ci] || 0) / this.itemPx), this.rings[ci] ? n * 3 - 1 : n - 1);
      const real = this.rings[ci] ? idx % n : idx;
      this.nears[ci] = real;

      if (this.links[ci]) {
        this.nears.forEach((v, j) => {
          if (j === ci || !this.links[j]) {
            return;
          }
          const max = (this.labelsOfCol[j] || []).length - 1;
          if ((j < ci && v > real) || (j > ci && v < real)) {
            this.nears[j] = clamp(real, max);
          }
        });
      }

      const patch = this.nears.reduce((p, v, j) => {
        if (v !== before[j]) {
          p['cols[' + j + '].items'] = this.itemsAt(j, v);
        }
        return p;
      }, {});
      this.setData(patch);
      this.nears.forEach((v, j) => {
        const nj = (this.labelsOfCol[j] || []).length;
        const target = (this.rings[j] ? nj + v : v) * this.itemPx;
        const actual = this.tops[j];
        this.tops[j] = target;
        this.setTop(j, target, actual);
      });
    },

    onEnd(e) {
      this.snap(Number(e.currentTarget.dataset.col) || 0);
    },

    onCancel() {
      this.triggerEvent('cancel');
    },

    onConfirm() {
      const multi = this.nears.length > 1;
      this.triggerEvent('confirm', multi ? { indices: this.nears.slice() } : { index: this.nears[0] });
    },

    noop() {}
  }
});
