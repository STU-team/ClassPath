/**
 * 作息时间与学期周次的纯函数，不依赖 wx。
 */

const timetable = require('../data/timetable');

const DAY_MS = 24 * 3600 * 1000;
const BREAK_MINUTES = 10;

function toMinutes(text) {
  const parts = String(text || '').split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (!Number.isInteger(h) || !Number.isInteger(m)) {
    return 0;
  }
  return h * 60 + m;
}

function toText(minutes) {
  const total = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return (h < 10 ? '0' + h : String(h)) + ':' + (m < 10 ? '0' + m : String(m));
}

function addMinutes(text, minutes) {
  return toText(toMinutes(text) + minutes);
}

// 按节数补齐或截断，缺的用预设时间填
function normalizeTimes(times, count) {
  const saved = Array.isArray(times) && times.length > 0 ? times : timetable.DEFAULT_TIMES;
  const out = [];
  for (let i = 0; i < count; i++) {
    const src = saved[i] || timetable.DEFAULT_TIMES[i] || { start: '08:00', end: '08:45' };
    out.push({ no: i + 1, start: src.start, end: src.end });
  }
  return out;
}

// 固定上课时长：每节结束 = 开始 + 时长，下一节开始 = 上一节结束 + 课间
function applyFixed(times, minutes) {
  const span = Number(minutes) > 0 ? Number(minutes) : 45;
  const out = [];
  let start = times.length > 0 ? times[0].start : '08:00';
  for (let i = 0; i < times.length; i++) {
    const end = addMinutes(start, span);
    out.push({ no: i + 1, start, end });
    start = addMinutes(end, BREAK_MINUTES);
  }
  return out;
}

function parseDate(text) {
  const parts = String(text || '').split('-');
  if (parts.length !== 3) {
    return null;
  }
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    return null;
  }
  return new Date(y, m - 1, d);
}

// 开学日期 + 今天 → 第几周。没设开学日期时返回 null，表示不自动推算
function weekOfTerm(termStart, totalWeeks, today) {
  const start = parseDate(termStart);
  if (!start) {
    return null;
  }
  const now = today || new Date();
  const days = Math.floor((now.getTime() - start.getTime()) / DAY_MS);
  if (days < 0) {
    return 1;
  }
  const week = Math.floor(days / 7) + 1;
  const total = Number(totalWeeks) > 0 ? Number(totalWeeks) : 20;
  return Math.min(total, week);
}

// 学期内某周某天对应的日期：开学日 + (周-1)*7 + (星期-1)
function dateOfTerm(termStart, week, day) {
  const start = parseDate(termStart);
  if (!start) {
    return null;
  }
  return new Date(start.getTime() + ((Number(week) - 1) * 7 + (Number(day) - 1)) * DAY_MS);
}

// 页面标题下方的日期，如 2026/11/18
function formatDate(date) {
  if (!date) {
    return '';
  }
  const pad = (n) => (n < 10 ? '0' + n : String(n));
  return date.getFullYear() + '/' + pad(date.getMonth() + 1) + '/' + pad(date.getDate());
}

module.exports = {
  BREAK_MINUTES,
  toMinutes,
  toText,
  addMinutes,
  normalizeTimes,
  applyFixed,
  weekOfTerm,
  dateOfTerm,
  formatDate
};
