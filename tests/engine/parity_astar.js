'use strict';

/**
 * B-2 验收：JS A* 与 Python A* 的节点序列逐项对齐。
 *
 * 用法：
 *   node engine/__tests__/parity_astar.js
 *
 * 脚本会先调用 python 跑 backend/app.py 里的 a_star 生成基准，
 * 再在 Node 里跑 JS 版，逐组比对节点序列。
 * 依赖本机 python 能 import flask（app.py 顶层会 import flask）。
 */

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const { buildGraph } = require('../../miniprogram/engine/mapData');
const { aStar } = require('../../miniprogram/engine/astar');

const ROOT = path.resolve(__dirname, '..', '..');
const MAP_FILE = path.join(ROOT, 'miniprogram', 'engine', 'data', 'map.js');

// 20 组起终点：含两个入口、跨 3 层以上、1 楼→8 楼、同层、反向
const PAIRS = [
  ['entrance_north', '515'],
  ['entrance_south', '515'],
  ['entrance_north', '229'],
  ['entrance_south', '801'],
  ['entrance_north', '801'],
  ['101', '801'],
  ['229', '515'],
  ['714', '105'],
  ['608', '536'],
  ['225', '123'],
  ['114', '522'],
  ['603', '526'],
  ['120', '330'],
  ['431', '105'],
  ['802', '101'],
  ['801', 'entrance_north'],
  ['515', 'entrance_south'],
  ['101', '102'],
  ['806', '515'],
  ['120', '120'],
];

const PY_EXPORT = `
import json, sys, random
sys.path.insert(0, 'backend')
from app import a_star, type_of_node
payload = json.loads(sys.stdin.read())
pairs = payload['pairs']
if payload.get('randomCount'):
    classrooms = sorted(n for n, t in type_of_node.items() if t == 'classroom')
    rand = random.Random(20261117)
    pairs = pairs + [[rand.choice(classrooms), rand.choice(classrooms)]
                     for _ in range(payload['randomCount'])]
out = {}
for s, e in pairs:
    out[s + '>' + e] = a_star(s, e)
print(json.dumps(out))
`;

function pythonBaseline(pairs, randomCount) {
  const stdout = execFileSync('python', ['-c', PY_EXPORT], {
    cwd: ROOT,
    input: JSON.stringify({ pairs, randomCount }),
    encoding: 'utf8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  return JSON.parse(stdout);
}

/**
 * @param {number} randomCount 额外追加的随机起终点对数，用固定种子，便于复现
 */
function main(randomCount = 200) {
  const data = require(MAP_FILE);
  const graph = buildGraph(data);

  // 结构自检：节点、边数量应与 Python 侧一致
  let edgeCount = 0;
  for (const list of graph.adj.values()) {
    edgeCount += list.length;
  }
  edgeCount /= 2;

  const baseline = pythonBaseline(PAIRS, randomCount);
  const allPairs = Object.keys(baseline).map((k) => k.split('>'));

  let pass = 0;
  const failures = [];

  for (const [s, e] of allPairs) {
    const expected = baseline[s + '>' + e];
    const actual = aStar(graph, s, e);
    const key = `${s} -> ${e}`;

    if (expected === null || actual === null) {
      if (expected === actual) {
        pass += 1;
      } else {
        failures.push({ key, reason: `null 不一致: py=${expected} js=${actual}` });
      }
      continue;
    }

    if (expected.length !== actual.length) {
      failures.push({
        key,
        reason: `长度不同: py=${expected.length} js=${actual.length}`,
      });
      continue;
    }

    const diffAt = expected.findIndex((id, i) => id !== actual[i]);
    if (diffAt === -1) {
      pass += 1;
    } else {
      failures.push({
        key,
        reason: `第 ${diffAt} 个节点不同: py=${expected[diffAt]} js=${actual[diffAt]}`,
      });
    }
  }

  console.log(`地图节点数 ${graph.pos.size}，有效边 ${edgeCount}`);
  console.log(`对齐 ${pass}/${allPairs.length} 组（固定 ${PAIRS.length} 组 + 随机 ${randomCount} 组）`);

  if (failures.length > 0) {
    console.error('\n不一致：');
    for (const f of failures) {
      console.error(`  ${f.key}  ${f.reason}`);
    }
    process.exit(1);
  }

  console.log('全部一致');
}

main(Number(process.argv[2] || 200));
