// 路线数据到画布的可视化转换：只做几何，不碰 canvas API，方便在 Node 里直接断言
const floorsData = require('../data/floors');

function segmentsOfFloor(route, floor) {
  if (!route || route.ok !== true || !route.segments) {
    return [];
  }
  return route.segments.filter((seg) => seg.type === 'walk' && seg.floor === floor);
}

// 同层多段走廊按顺序首尾拼接成一条折线；重复的接点去掉一个
function joinSegments(segs) {
  const points = [];
  segs.forEach((seg) => {
    (seg.points || []).forEach((pt, i) => {
      const last = points[points.length - 1];
      if (i === 0 && last && last.x === pt.x && last.y === pt.y) {
        return;
      }
      points.push({ x: pt.x, y: pt.y, nodeId: pt.nodeId });
    });
  });
  return points;
}

function polylineOfFloor(route, floor) {
  return joinSegments(segmentsOfFloor(route, floor));
}

// 像素坐标等比缩进画布：保持比例、居中留白
function fitBox(floor, boxWidth, boxHeight) {
  const size = floorsData.FLOOR_SIZE[floor] || floorsData.FLOOR_SIZE[1];
  const scale = Math.min(boxWidth / size.width, boxHeight / size.height);
  const offsetX = (boxWidth - size.width * scale) / 2;
  const offsetY = (boxHeight - size.height * scale) / 2;
  return { scale, offsetX, offsetY, width: size.width, height: size.height };
}

function fitPoints(points, floor, boxWidth, boxHeight) {
  const f = fitBox(floor, boxWidth, boxHeight);
  return points.map((pt) => ({
    x: pt.x * f.scale + f.offsetX,
    y: pt.y * f.scale + f.offsetY,
    nodeId: pt.nodeId
  }));
}

// 该层折线的起终点标签（跨层时首尾不是全局起终点，取本层段落自己的）
function labelsOfFloor(route, floor) {
  const segs = segmentsOfFloor(route, floor);
  if (!segs.length) {
    return { start: '', end: '' };
  }
  return {
    start: segs[0].startLabel || '',
    end: segs[segs.length - 1].endLabel || ''
  };
}

// 一层的数据：折线 + 起点终点地标，页面直接拿去画
function layerOf(route, floor, boxWidth, boxHeight) {
  const segs = segmentsOfFloor(route, floor);
  const points = fitPoints(joinSegments(segs), floor, boxWidth, boxHeight);
  const labels = labelsOfFloor(route, floor);
  const marks = [];
  if (labels.start) {
    marks.push({ kind: 'start', text: labels.start });
  }
  if (labels.end) {
    marks.push({ kind: 'end', text: labels.end });
  }
  return {
    floor,
    points,
    marks,
    start: points[0] || null,
    end: points[points.length - 1] || null
  };
}

// 折线总长与各段长度，供光点定位复用（避免每帧重算）
function segmentLengths(points) {
  const lengths = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const len = Math.sqrt(dx * dx + dy * dy);
    lengths.push(len);
    total += len;
  }
  return { lengths, total };
}

// 按进度取折线上的一点，移植自网页版 getPointOnPath，行为保持一致
function pointOnPath(points, progress) {
  if (!points || points.length === 0) {
    return null;
  }
  if (points.length === 1) {
    return { x: points[0].x, y: points[0].y };
  }
  const { lengths, total } = segmentLengths(points);
  if (total === 0) {
    return { x: points[0].x, y: points[0].y };
  }
  let target = total * progress;
  for (let i = 0; i < lengths.length; i++) {
    if (target <= lengths[i]) {
      const ratio = lengths[i] === 0 ? 0 : target / lengths[i];
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * ratio,
        y: points[i].y + (points[i + 1].y - points[i].y) * ratio
      };
    }
    target -= lengths[i];
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

module.exports = {
  segmentsOfFloor,
  polylineOfFloor,
  fitBox,
  fitPoints,
  labelsOfFloor,
  layerOf,
  segmentLengths,
  pointOnPath
};
