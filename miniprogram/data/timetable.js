// 默认作息时间：1-8 小节按参考作息表填，9-13 小节为预设值，用户可在设置页逐节改
const DEFAULT_TIMES = [
  { no: 1, start: '08:00', end: '08:45' },
  { no: 2, start: '08:55', end: '09:40' },
  { no: 3, start: '10:00', end: '10:45' },
  { no: 4, start: '10:55', end: '11:40' },
  { no: 5, start: '11:50', end: '12:35' },
  { no: 6, start: '14:00', end: '14:45' },
  { no: 7, start: '14:55', end: '15:40' },
  { no: 8, start: '16:00', end: '16:45' },
  { no: 9, start: '16:55', end: '17:40' },
  { no: 10, start: '18:30', end: '19:15' },
  { no: 11, start: '19:25', end: '20:10' },
  { no: 12, start: '20:20', end: '21:05' },
  { no: 13, start: '21:15', end: '22:00' }
];

module.exports = { DEFAULT_TIMES, SEED_TERM_START: '2026-09-07' };
