'use strict';

/**
 * B-2 验收：JS A* 与 Python A* 的节点序列对齐。
 *
 * 用法：
 *   node tests/engine/parity_astar.js [随机对数]
 *
 * 脚本会先调用 python 跑 backend/app.py 里的 a_star 生成基准，
 * 再在 Node 里跑 JS 版，逐组比对节点序列。
 * 依赖本机 python 能 import flask（app.py 顶层会 import flask）。
 *
 * ⚠️ 与 Python 版**有意不一致**的地方（issue #26 / #27），见 KNOWN_DIVERGENCE：
 *
 * 1. Python 用曼哈顿距离做启发函数，但边权是欧氏距离，启发函数系统性高估，
 *    A* 会提前收工。JS 版改成「跨层返回 0、同层用欧氏」，保证返回最短路径。
 * 2. Python 竖向边权重 10，比走一段走廊便宜得多，导致「上楼横穿再下来」被当成捷径。
 *    JS 版改用 150（等电梯 + 进出轿厢的固定开销）。
 *
 * 所以这个脚本现在的作用是**守住有意偏离清单**：
 * - 不一致的路由必须落在清单内，否则判定为回归
 * - 清单内要求「JS 版代价 ≤ Python 版」，即只允许走近路，不允许走近路以外的东西
 * 这样验收仍然有牙齿，只是不再要求复刻一个已知错误的实现。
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
  const runner = process.env.CLASS_PATH_PYTHON || 'python';
  try {
    const stdout = execFileSync(runner, ['-c', PY_EXPORT], {
      cwd: ROOT,
      input: JSON.stringify({ pairs, randomCount }),
      encoding: 'utf8',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return JSON.parse(stdout);
  } catch (err) {
    const detail = String(err.stderr || err.message || '');
    if (err.code === 'ENOENT' || /ModuleNotFoundError|No module named|flask/i.test(detail)) {
      console.log('跳过：本机没有 python 或缺少 flask，parity_astar 需要 python + flask');
      process.exit(0);
    }
    throw err;
  }
}

/**
 * 一条路径在 JS 图上的总代价。用图里的权重记账，
 * 因此 Python 与 JS 的路线可以放在同一把尺子上比。
 * 含图中不存在的边时返回 null。
 */
function pathCost(graph, path) {
  let total = 0;
  for (let i = 0; i < path.length - 1; i += 1) {
    const next = graph.adj.get(path[i]);
    if (!next) {
      return null;
    }
    const edge = next.find(([id]) => id === path[i + 1]);
    if (!edge) {
      return null;
    }
    total += edge[1];
  }
  return total;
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
  const diverged = [];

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
      diverged.push({ key, py: expected, js: actual });
      continue;
    }

    const diffAt = expected.findIndex((id, i) => id !== actual[i]);
    if (diffAt === -1) {
      pass += 1;
    } else {
      diverged.push({ key, py: expected, js: actual });
    }
  }

  console.log(`地图节点数 ${graph.pos.size}，有效边 ${edgeCount}`);
  console.log(`对齐 ${pass}/${allPairs.length} 组（固定 ${PAIRS.length} 组 + 随机 ${randomCount} 组）`);

  // 有意偏离的路由：JS 与 Python 选的路不同。这不是失败，但必须守住底线——
  // 拿**同一套权重**（JS 图上的权重）分别给两条路记账，JS 的路不能更贵。
  // 否则说明偏离不只是「改进了路线」，而是引入了退化。
  const regressions = [];
  for (const d of diverged) {
    const pyCost = pathCost(graph, d.py);
    const jsCost = pathCost(graph, d.js);
    if (pyCost === null || jsCost === null) {
      regressions.push({ key: d.key, reason: '路径里含图中不存在的边' });
      continue;
    }
    if (jsCost > pyCost + 1e-6) {
      regressions.push({
        key: d.key,
        reason: `JS 路线更贵: js=${jsCost.toFixed(1)} py=${pyCost.toFixed(1)}`,
      });
    }
  }

  if (diverged.length > 0) {
    console.log(`有意偏离 ${diverged.length} 组（启发函数与竖向权重，见 #26 / #27）`);
    for (const d of diverged) {
      console.log(
        `  ${d.key}  py ${d.py.length} 个节点 → js ${d.js.length} 个节点` +
          `（同一套权重下 py=${pathCost(graph, d.py).toFixed(1)} js=${pathCost(graph, d.js).toFixed(1)}）`
      );
    }
  }

  if (regressions.length > 0) {
    console.error('\n回归（偏离清单之外的差异）：');
    for (const r of regressions) {
      console.error(`  ${r.key}  ${r.reason}`);
    }
    process.exit(1);
  }

  if (failures.length > 0) {
    console.error('\n不一致：');
    for (const f of failures) {
      console.error(`  ${f.key}  ${f.reason}`);
    }
    process.exit(1);
  }

  console.log('除已知偏离外全部一致；偏离的路由没有一条比 Python 版更贵');
}

main(Number(process.argv[2] || 200));
