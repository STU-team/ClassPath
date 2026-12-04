// 楼层图像素尺寸，随 frontend/floors/information 同步；节点坐标就是这套像素坐标系
const FLOOR_SIZE = {
  1: { width: 2480, height: 1777 },
  2: { width: 2480, height: 1705 },
  3: { width: 1397, height: 1071 },
  4: { width: 1471, height: 1109 },
  5: { width: 1456, height: 1132 },
  6: { width: 1416, height: 1102 },
  7: { width: 1422, height: 1084 },
  8: { width: 1453, height: 1086 }
};

// 楼外起点：站在图书馆一侧，由引擎自己挑从哪个门进楼
const LIBRARY_START = { id: 'entrance_library_plaza', label: '图书馆', x: 2190, y: 1233 };

// 出发入口：顺序即路线页「从哪里出发」下拉的顺序，第一个是默认值。
// id 必须与地图 JSON 里的 entrance 节点一致，改了地图要同步这里。
const ENTRANCE = {
  north: { id: 'entrance_north', label: '1 楼北门', x: 1089, y: 280 },
  south: { id: 'entrance_south', label: '1 楼南门', x: 1255, y: 1718 },
  libraryNorth: { id: 'entrance_library_north', label: '1 楼图书馆侧北门', x: 1790, y: 818 },
  libraryMiddle: { id: 'entrance_library_middle', label: '1 楼图书馆侧中门', x: 1800, y: 1253 },
  librarySouth: { id: 'entrance_library_south', label: '1 楼图书馆侧南门', x: 1790, y: 1643 }
};

// 路线页「从哪里出发」的数据源，顺序固定，保证默认项稳定
const ENTRANCE_LIST = [
  LIBRARY_START,
  ENTRANCE.north,
  ENTRANCE.south,
  ENTRANCE.libraryNorth,
  ENTRANCE.libraryMiddle,
  ENTRANCE.librarySouth
];

// 楼层底图：宽 1240 的 PNG（64 色量化，八张合计约 602KB），直接放主包。
// 原来用 webp 更小，但在部分安卓机上 image 组件解不出来，底图会变成一块空白
const FLOOR_IMG = (floor) => '/assets/floors/floor_' + floor + '.png';

module.exports = { FLOOR_SIZE, ENTRANCE, ENTRANCE_LIST, LIBRARY_START, FLOOR_IMG };
