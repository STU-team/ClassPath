/* 滚筒组件：单列传 labels/index，多列传 columns（每列 { labels, index }） */
const ITEM_RPX = 120;
const VIEW_RPX = 480;

function clamp(v, max) {
  return Math.max(0, Math.min(max, Number(v) || 0));
}

// 居中那格最实，相邻略小，再远更淡；不加粗
function itemsOf(labels, selected) {
  return labels.map((label, i) => {
    const d = Math.abs(i - selected);
    return { label, i, cls: d === 0 ? 'near' : d === 1 ? 'near1' : 'far' };
  });
}

Component({
  properties: {
    visible: { type: Boolean, value: false },
    title: { type: String, value: '' },
    labels: { type: Array, value: [] },
    index: { type: Number, value: 0 },
    columns: { type: Array, value: [] }
  },

  data: {
    cols: [],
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
      const item = this.metrics();
      const src = (columns && columns.length) ? columns : [{ labels, index }];
      this.labelsOfCol = src.map((c) => c.labels || []);
      this.nears = src.map((c, i) => clamp(c.index, this.labelsOfCol[i].length - 1));
      this.offsets = this.nears.map((n) => n * item);
      this.setData({
        cols: src.map((c, i) => ({
          items: itemsOf(this.labelsOfCol[i], this.nears[i]),
          top: this.offsets[i],
          itemPx: item
        })),
        itemPx: item,
        viewPx: this.viewPx,
        padPx: this.padPx
      });
    },

    // 滚动时只换远近层次，不改 scroll-top
    onScroll(e) {
      const ci = Number(e.currentTarget.dataset.col) || 0;
      const labels = this.labelsOfCol[ci] || [];
      const idx = clamp(Math.round(e.detail.scrollTop / this.itemPx), labels.length - 1);
      this.offsets[ci] = e.detail.scrollTop;
      if (this.nears[ci] !== idx) {
        this.nears[ci] = idx;
        this.setData({ ['cols[' + ci + '].items']: itemsOf(labels, idx) });
      }
    },

    // 松手吸附到最近一格
    onEnd(e) {
      const ci = Number(e.currentTarget.dataset.col) || 0;
      const labels = this.labelsOfCol[ci] || [];
      const idx = clamp(Math.round((this.offsets[ci] || 0) / this.itemPx), labels.length - 1);
      this.nears[ci] = idx;
      this.offsets[ci] = idx * this.itemPx;
      this.setData({
        ['cols[' + ci + '].top']: this.offsets[ci],
        ['cols[' + ci + '].items']: itemsOf(labels, idx)
      });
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
