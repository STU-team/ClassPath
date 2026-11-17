// 引擎适配层：调用 miniprogram/engine/index.js，缺实现或抛错时给结构化结果
let impl = null;
try {
  impl = require('../engine/index.js');
} catch (err) {
  impl = null;
}

function computeRoute(params) {
  if (!impl || typeof impl.computeRoute !== 'function') {
    return { ok: false, code: 'ENGINE_MISSING', message: '路线功能正在接入中' };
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
