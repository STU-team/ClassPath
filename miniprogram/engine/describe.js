'use strict';

/**
 * 路径文案生成，逐行移植自 backend/app.py 的 get_floor / node_name /
 * describe_walk / build_readable_route / build_route_segments。
 *
 * 用工厂函数而不是模块级全局，是因为小程序端要把图数据打包进来，
 * 由 B-4 的引擎初始化时创建一次，之后所有调用共享同一个实例。
 */

function createDescribe(graph) {
  const { pos, floorOfNode, typeOfNode } = graph;

  /**
   * 对应 app.py:get_floor()。
   *
   * 四条回退分支的顺序不能调整：3 楼电梯节点是 North_elevator_F3_right
   * （F 在前），其余楼层是 North_elevator_4F_right（F 在后），
   * 两个正则各负责一种写法，交换顺序会让其中一种解析失败。
   */
  function getFloor(nodeId) {
    if (floorOfNode.has(nodeId)) {
      return floorOfNode.get(nodeId);
    }

    let m = /_(\d+)F_/.exec(nodeId);
    if (m) {
      return Number(m[1]);
    }

    m = /_F(\d+)_/.exec(nodeId);
    if (m) {
      return Number(m[1]);
    }

    m = /^(\d)N\d+/.exec(nodeId);
    if (m) {
      return Number(m[1]);
    }

    m = /^(\d)\d{2}$/.exec(nodeId);
    if (m) {
      return Number(m[1]);
    }

    return null;
  }

  function isElevator(nodeId) {
    return typeOfNode.get(nodeId) === 'elevator';
  }

  function isClassroom(nodeId) {
    return typeOfNode.get(nodeId) === 'classroom';
  }

  function isEntrance(nodeId) {
    return typeOfNode.get(nodeId) === 'entrance';
  }

  /**
   * 只有"电梯 → 电梯 且 楼层不同"才算竖向移动。
   * 同层两部电梯之间的移动仍然是走廊段，这一点与 app.py 一致。
   */
  function isVerticalMove(a, b) {
    return isElevator(a) && isElevator(b) && getFloor(a) !== getFloor(b);
  }

  /**
   * 对应 app.py:elevator_name()。
   * 前缀决定南北，后缀决定左右；带 withFloor 时把楼层拼在最前面。
   * 注意拼接顺序是"楼层 + 南北 + 左右 + 电梯"，例如"3楼北侧右电梯"。
   */
  function elevatorName(nodeId, withFloor = false) {
    const side = nodeId.startsWith('North_')
      ? '北侧'
      : nodeId.startsWith('South_')
        ? '南侧'
        : '';
    const lr = nodeId.endsWith('_left') ? '左' : nodeId.endsWith('_right') ? '右' : '';
    const floor = getFloor(nodeId);
    const floorText = withFloor && floor ? `${floor}楼` : '';
    return `${floorText}${side}${lr}电梯`;
  }

  /**
   * 对应 app.py:node_name()，额外增加 entrance 分支。
   *
   * app.py 只认教室/电梯/走廊三类，遇到 entrance_north 会落到最后的
   * "1楼走廊"，且 build_readable_route 的 add_key() 会整段跳过它，
   * 导致总览里看不到出发的入口。B-1 加入口节点后必须补这一支。
   */
  function nodeName(nodeId) {
    if (isClassroom(nodeId)) {
      return `${nodeId}教室`;
    }
    if (isElevator(nodeId)) {
      return elevatorName(nodeId, true);
    }
    if (isEntrance(nodeId)) {
      const floor = getFloor(nodeId);
      const floorText = floor ? `${floor}楼` : '';
      // 图书馆侧入口带库别前缀，必须先判，否则 _north/_south 会把
      // entrance_library_north 认成「1楼北门」。顺序不能调。
      if (nodeId.startsWith('entrance_library_')) {
        const side = nodeId.endsWith('_north')
          ? '北'
          : nodeId.endsWith('_south')
            ? '南'
            : '中';
        return `${floorText}图书馆侧${side}门`;
      }
      if (nodeId.endsWith('_north')) {
        return `${floorText}北门`;
      }
      if (nodeId.endsWith('_south')) {
        return `${floorText}南门`;
      }
      return nodeId;
    }
    const floor = getFloor(nodeId);
    if (floor) {
      return `${floor}楼走廊`;
    }
    return nodeId;
  }

  /**
   * 对应 app.py:edge_direction()。
   * 两个方向分量都小于 min_len 的短边返回 null（视为原地小挪动，不报方向）。
   * 取绝对值较大的分量作为主方向；相等时优先东西向，与 Python 的 >= 一致。
   */
  function edgeDirection(a, b, minLen = 30) {
    const [x1, y1] = pos.get(a);
    const [x2, y2] = pos.get(b);
    const dx = x2 - x1;
    const dy = y2 - y1;
    if (Math.abs(dx) < minLen && Math.abs(dy) < minLen) {
      return null;
    }
    if (Math.abs(dx) >= Math.abs(dy)) {
      return dx > 0 ? '东' : '西';
    }
    return dy > 0 ? '南' : '北';
  }

  /**
   * 对应 app.py:get_walk_directions()。
   * 竖向移动（电梯→电梯跨层）跳过；连续同向只保留第一个。
   */
  function getWalkDirections(block) {
    const directions = [];
    for (let i = 0; i < block.length - 1; i += 1) {
      if (isVerticalMove(block[i], block[i + 1])) {
        continue;
      }
      const d = edgeDirection(block[i], block[i + 1]);
      if (d && (directions.length === 0 || directions[directions.length - 1] !== d)) {
        directions.push(d);
      }
    }
    return directions;
  }

  /**
   * 对应 app.py:direction_text()。三种句式，标点用全角逗号。
   */
  function directionText(directions) {
    if (directions.length === 0) {
      return '沿地图标出的路线前进';
    }
    if (directions.length === 1) {
      return `向${directions[0]}前进`;
    }
    if (directions.length === 2) {
      return `先向${directions[0]}，再向${directions[1]}前进`;
    }
    const middle = directions.slice(1, -1).map((d) => `再向${d}`).join('，');
    return `先向${directions[0]}，${middle}，最后向${directions[directions.length - 1]}前进`;
  }

  /**
   * 对应 app.py:describe_walk()。
   *
   * 起点措辞三分支，顺序有讲究：
   * - 首段且起点是教室 → "从{教室}出门后"
   * - 起点是电梯       → "从{带楼层电梯}出来后"
   * - 其余（含入口）   → "从{节点名}出发后"
   * 入口走的是最后一支，配合 nodeName 的 entrance 分支得到"从1楼北门出发后"。
   */
  function describeWalk(block, isFirstBlock = false) {
    const start = block[0];
    const end = block[block.length - 1];
    const floor = getFloor(start) || getFloor(end);
    const floorText = floor ? `${floor}楼` : '当前楼层';
    const dirs = directionText(getWalkDirections(block));

    let prefix;
    if (isFirstBlock && isClassroom(start)) {
      prefix = `从${nodeName(start)}出门后`;
    } else if (isElevator(start)) {
      prefix = `从${elevatorName(start, true)}出来后`;
    } else {
      prefix = `从${nodeName(start)}出发后`;
    }

    let suffix;
    if (isElevator(end)) {
      suffix = `到达${elevatorName(end, false)}。`;
    } else {
      suffix = `到达${nodeName(end)}。`;
    }

    return `${prefix}，沿${floorText}走廊${dirs}，${suffix}`;
  }

  /**
   * 对应 app.py:build_readable_route()。
   *
   * 与 Python 的一处有意偏离：add_key() 里额外把 entrance 计入关键点。
   * Python 只认教室和电梯，入口会被跳过，导致总览第一句看不出从哪个门进楼。
   * 这一点已在 issue #10 里请 A 侧确认，若要求与 Python 完全一致，
   * 把这里的 isEntrance 分支删掉即可。
   */
  function buildReadableRoute(path) {
    const steps = [];
    const keyPoints = [];

    function addKey(nodeId) {
      let name;
      if (isClassroom(nodeId)) {
        name = nodeName(nodeId);
      } else if (isEntrance(nodeId)) {
        name = nodeName(nodeId);
      } else if (isElevator(nodeId)) {
        name = elevatorName(nodeId, true);
      } else {
        return;
      }
      if (keyPoints.length === 0 || keyPoints[keyPoints.length - 1] !== name) {
        keyPoints.push(name);
      }
    }

    addKey(path[0]);
    let i = 0;

    while (i < path.length - 1) {
      if (isVerticalMove(path[i], path[i + 1])) {
        let j = i + 1;
        while (j < path.length - 1 && isVerticalMove(path[j], path[j + 1])) {
          j += 1;
        }
        const startFloor = getFloor(path[i]);
        const endFloor = getFloor(path[j]);
        steps.push(`乘坐${elevatorName(path[i], false)}，从${startFloor}楼到${endFloor}楼。`);
        addKey(path[j]);
        i = j;
      } else {
        let j = i + 1;
        while (j < path.length - 1 && !isVerticalMove(path[j], path[j + 1])) {
          j += 1;
        }
        const block = path.slice(i, j + 1);
        steps.push(describeWalk(block, i === 0));
        addKey(block[block.length - 1]);
        i = j;
      }
    }

    return { steps, summary: keyPoints.join(' → ') };
  }

  /**
   * 对应 app.py:build_route_segments()。
   *
   * 与 A 侧契约的对应关系（docs/接口契约.md 第二节）：
   *   walk     = { type, floor, points:[{x,y,nodeId}], startLabel, endLabel, text }
   *   elevator = { type, elevatorName, fromFloor, toFloor }
   * Python 版额外给了 startNode / endNode / fromNode / toNode，
   * 契约里没有，但 A 侧 routeView 只用 startLabel/endLabel，多给无害，保留以便对照。
   */
  function buildRouteSegments(path) {
    const segments = [];
    let i = 0;

    while (i < path.length - 1) {
      if (isVerticalMove(path[i], path[i + 1])) {
        let j = i + 1;
        while (j < path.length - 1 && isVerticalMove(path[j], path[j + 1])) {
          j += 1;
        }
        segments.push({
          type: 'elevator',
          elevatorName: elevatorName(path[i], false),
          fromFloor: getFloor(path[i]),
          toFloor: getFloor(path[j]),
          fromNode: path[i],
          toNode: path[j],
        });
        i = j;
      } else {
        let j = i + 1;
        while (j < path.length - 1 && !isVerticalMove(path[j], path[j + 1])) {
          j += 1;
        }
        const block = path.slice(i, j + 1);
        const floor = getFloor(block[0]) || getFloor(block[block.length - 1]);
        segments.push({
          type: 'walk',
          floor,
          startNode: block[0],
          endNode: block[block.length - 1],
          startLabel: nodeName(block[0]),
          endLabel: nodeName(block[block.length - 1]),
          text: describeWalk(block, i === 0),
          points: block.map((nid) => ({
            nodeId: nid,
            x: pos.get(nid)[0],
            y: pos.get(nid)[1],
          })),
        });
        i = j;
      }
    }

    return segments;
  }

  return {
    getFloor,
    isElevator,
    isClassroom,
    isEntrance,
    isVerticalMove,
    elevatorName,
    nodeName,
    edgeDirection,
    getWalkDirections,
    directionText,
    describeWalk,
    buildReadableRoute,
    buildRouteSegments,
  };
}

module.exports = { createDescribe };
