'use strict';

/**
 * 地图引擎出口。A 侧只 require 这一个文件（见 docs/接口契约.md）。
 *
 * computeRoute({ roomId, from }) => {
 *   ok: true,
 *   summary: '1楼北门 → 1楼北侧右电梯 → 2楼北侧右电梯 → 229教室',
 *   steps:   ['从1楼北门出发后，…', '乘坐北侧右电梯，从1楼到2楼。', …],
 *   segments: [
 *     { type:'walk', floor:1, points:[{x,y,nodeId}], startLabel, endLabel, text },
 *     { type:'elevator', elevatorName, fromFloor, toFloor }
 *   ],
 *   floors: [1, 2]
 * }
 *
 * 失败一律返回 { ok:false, code, message }，不抛错：
 *   UNKNOWN_ROOM  教室不存在于地图
 *   BAD_FROM      from 不是合法节点
 *   NO_PATH       图上无解
 *   ENGINE_ERROR  内部异常兜底
 *
 * 设计要点：
 * - 图结构延迟到首次调用才建，避免拖慢小程序冷启动
 * - 结果缓存有容量上限，按插入顺序淘汰，防止反复查看不同教室时内存无界增长
 * - 返回对象与缓存共享引用，调用方只读，不要原地修改
 */

const mapData = require('./mapData');
const { aStar } = require('./astar');
const { createDescribe } = require('./describe');

const DEFAULT_FROM = 'entrance_north';
const CACHE_LIMIT = 50;

let graph = null;
let describe = null;
let cache = null;

function ensureInit() {
  if (graph) {
    return;
  }
  const data = require('./data/map');
  graph = mapData.buildGraph(data);
  describe = createDescribe(graph);
  cache = new Map();
}

function fail(code, message) {
  return { ok: false, code, message };
}

/**
 * floors 从 segments 推导：取 walk 段楼层，按首次出现顺序去重。
 * 电梯段没有 floor 字段，跨过的中间层不需要单独展示，
 * 与 A 侧楼层条逐层切换的行为一致（切到 1、3、5 三层，跳过 2、4）。
 */
function floorsOf(segments) {
  const floors = [];
  for (const seg of segments) {
    if (seg.type === 'walk' && !floors.includes(seg.floor)) {
      floors.push(seg.floor);
    }
  }
  return floors;
}

function cacheGet(key) {
  if (!cache.has(key)) {
    return null;
  }
  // 命中后移到队尾，近似 LRU
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function cacheSet(key, value) {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

function computeRouteUncached(roomId, from) {
  const routePath = aStar(graph, from, roomId);
  if (!routePath) {
    return fail('NO_PATH', `从 ${from} 到 ${roomId} 没有可达路径`);
  }

  const readable = describe.buildReadableRoute(routePath);
  const segments = describe.buildRouteSegments(routePath);

  return {
    ok: true,
    summary: readable.summary,
    steps: readable.steps,
    segments,
    floors: floorsOf(segments),
  };
}

/**
 * @param {{roomId?: string, from?: string}} params
 */
function computeRoute(params) {
  try {
    ensureInit();

    const args = params || {};
    const roomId = args.roomId;
    const from = args.from || DEFAULT_FROM;

    if (typeof roomId !== 'string' || roomId.length === 0) {
      return fail('UNKNOWN_ROOM', '没有指定教室');
    }
    if (!graph.pos.has(roomId)) {
      return fail('UNKNOWN_ROOM', `地图里没有教室 ${roomId}`);
    }
    if (typeof from !== 'string' || !graph.pos.has(from)) {
      return fail('BAD_FROM', `出发点 ${from} 不存在`);
    }

    const key = `${from}>${roomId}`;
    const cached = cacheGet(key);
    if (cached) {
      return cached;
    }

    const result = computeRouteUncached(roomId, from);
    if (result.ok) {
      cacheSet(key, result);
    }
    return result;
  } catch (err) {
    return fail('ENGINE_ERROR', (err && err.message) || '引擎内部出错');
  }
}

/**
 * 仅供测试：清空缓存与图结构，测量冷启动路径或验证缓存行为。
 */
function _reset() {
  graph = null;
  describe = null;
  cache = null;
}

module.exports = { computeRoute, _reset, CACHE_LIMIT, DEFAULT_FROM };
