'use strict';

/**
 * 最小堆。
 *
 * Python 版用的是 heapq，堆元素是元组 (f, node_id)：
 * 先比 f，f 相等时比节点 id 字符串。JS 没有元组比较，
 * 所以把比较规则显式写出来，保证同权重时的出堆顺序与 Python 一致。
 * 这一点直接决定 A* 在等价路径中选哪一条，不能省。
 */
class MinHeap {
  constructor(compare) {
    this._items = [];
    this._compare = compare;
  }

  get size() {
    return this._items.length;
  }

  push(item) {
    this._items.push(item);
    this._siftUp(this._items.length - 1);
  }

  pop() {
    const items = this._items;
    if (items.length === 0) {
      return undefined;
    }
    const top = items[0];
    const last = items.pop();
    if (items.length > 0) {
      items[0] = last;
      this._siftDown(0);
    }
    return top;
  }

  peek() {
    return this._items[0];
  }

  _siftUp(index) {
    const items = this._items;
    const compare = this._compare;
    const item = items[index];
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (compare(item, items[parent]) >= 0) {
        break;
      }
      items[index] = items[parent];
      index = parent;
    }
    items[index] = item;
  }

  _siftDown(index) {
    const items = this._items;
    const compare = this._compare;
    const length = items.length;
    const item = items[index];
    while (true) {
      let child = index * 2 + 1;
      if (child >= length) {
        break;
      }
      const right = child + 1;
      if (right < length && compare(items[right], items[child]) < 0) {
        child = right;
      }
      if (compare(items[child], item) >= 0) {
        break;
      }
      items[index] = items[child];
      index = child;
    }
    items[index] = item;
  }
}

/**
 * 对应 Python 的元组比较 (f, node_id)。
 * 节点 id 全是 ASCII，JS 的字符串比较与 Python 的码点比较结果一致。
 */
function compareEntry(a, b) {
  if (a[0] !== b[0]) {
    return a[0] - b[0];
  }
  if (a[1] === b[1]) {
    return 0;
  }
  return a[1] < b[1] ? -1 : 1;
}

module.exports = { MinHeap, compareEntry };
