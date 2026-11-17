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

module.exports = { segmentsOfFloor, polylineOfFloor, fitBox, fitPoints, labelsOfFloor, layerOf };
