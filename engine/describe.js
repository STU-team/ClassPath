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

  return {
    getFloor,
    isElevator,
    isClassroom,
    isEntrance,
    isVerticalMove,
    elevatorName,
  };
}

module.exports = { createDescribe };
