// 引擎适配层：B 线的实现放进 miniprogram/engine/index.js，这里只负责调用与兜底
let impl = null;
try {
  impl = require('../engine/index.js');
} catch (err) {
  impl = null;
}

function computeRoute(params) {
  if (!impl || typeof impl.computeRoute !== 'function') {
    return { ok: false, code: 'ENGINE_MISSING', message: '地图引擎还没接上（B 线 B-4）' };
  }
  try {
    const result = impl.computeRoute(params || {});
    if (!result || typeof result !== 'object') {
      return { ok: false, code: 'ENGINE_ERROR', message: '引擎返回了空结果' };
    }
    return result;
  } catch (err) {
    return { ok: false, code: 'ENGINE_ERROR', message: (err && err.message) || '引擎内部出错' };
  }
}

module.exports = { computeRoute };
