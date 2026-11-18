/* 一行多高、可视多高：跟编辑页滚筒完全一致 */
const ITEM_RPX = 120;
const VIEW_RPX = 480;

// 远近：居中的那格最实，紧邻略小，再远更淡更小；一律不加粗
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
    index: { type: Number, value: 0 }
  },

  data: {
    items: [],
    top: 0,
    itemPx: 60,
    viewPx: 240,
    padPx: 90
  },

  observers: {
    'visible, index, labels': function (visible, index, labels) {
      if (!visible) {
        return;
      }
      const m = this.metrics();
      const idx = Math.max(0, Math.min((labels || []).length - 1, Number(index) || 0));
      this.offset = idx * m.item;
      this.near = idx;
      this.setData({
        items: itemsOf(labels || [], idx),
        top: this.offset,
        itemPx: m.item,
        viewPx: m.view,
        padPx: m.pad
      });
    }
  },

  lifetimes: {
    attached() {
      this.metrics();
    }
  },

  methods: {
    // 一格多少像素、可视多高、上下各留多少：滚到哪一格，中间就是哪一格
    metrics() {
      const info = (wx.getWindowInfo && wx.getWindowInfo()) || (wx.getSystemInfoSync && wx.getSystemInfoSync()) || {};
      const ratio = (info.windowWidth || 375) / 750;
      if (!this.itemPx) {
        this.itemPx = ITEM_RPX * ratio;
        this.viewPx = VIEW_RPX * ratio;
        this.padPx = ((VIEW_RPX - ITEM_RPX) / 2) * ratio;
      }
      return { item: this.itemPx, view: this.viewPx, pad: this.padPx };
    },

    // 滚的过程只换远近层次，不动 scroll-top，免得一帧一帧抢滚动位置
    onScroll(e) {
      if (!this.itemPx) {
        return;
      }
      const labels = this.data.labels || [];
      const idx = Math.max(0, Math.min(labels.length - 1, Math.round(e.detail.scrollTop / this.itemPx)));
      this.offset = e.detail.scrollTop;
      if (this.near !== idx) {
        this.near = idx;
        this.setData({ items: itemsOf(labels, idx) });
      }
    },

    // 手一松吸附到最近一格
    onEnd() {
      if (!this.itemPx) {
        return;
      }
      const labels = this.data.labels || [];
      const idx = Math.max(0, Math.min(labels.length - 1, Math.round((this.offset || 0) / this.itemPx)));
      this.near = idx;
      this.offset = idx * this.itemPx;
      this.setData({ items: itemsOf(labels, idx), top: this.offset });
    },

    onCancel() {
      this.triggerEvent('cancel');
    },

    onConfirm() {
      const labels = this.data.labels || [];
      const idx = Math.max(0, Math.min(labels.length - 1, this.near || 0));
      this.triggerEvent('confirm', { index: idx });
    },

    noop() {}
  }
});
