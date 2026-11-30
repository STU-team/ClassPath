// 全量测试入口：node tests/run_all.cjs [--only engine|timetable]
// 顺序执行，任一失败则整体退出码为 1；parity_astar 缺 python/flask 时自己跳过。
'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const SUITES = [
  { group: 'engine', name: 'engine/index', file: 'tests/engine/index.test.js' },
  { group: 'engine', name: 'engine/graph_integrity', file: 'tests/engine/graph_integrity.test.js' },
  { group: 'engine', name: 'engine/routeview', file: 'tests/engine/routeview.test.js' },
  { group: 'engine', name: 'engine/path_shape', file: 'tests/engine/path_shape.test.js' },
  { group: 'engine', name: 'engine/describe_text', file: 'tests/engine/describe_text.test.js' },
  { group: 'engine', name: 'engine/parity_text', file: 'tests/engine/parity_text.js' },
  { group: 'engine', name: 'engine/parity_astar', file: 'tests/engine/parity_astar.js' },
  { group: 'engine', name: 'engine/elevator_transfer', file: 'tests/engine/elevator_transfer.test.js' },
  { group: 'timetable', name: 'timetable/grid_sections', file: 'tests/timetable/grid_sections.test.js' },
  { group: 'timetable', name: 'timetable/parser', file: 'tests/timetable/parser.test.js' },
  { group: 'timetable', name: 'timetable/floor_size', file: 'tests/timetable/floor_size.test.js' },
  { group: 'timetable', name: 'timetable/week_align', file: 'tests/timetable/week_align.test.js' },
  { group: 'map', name: 'map/gen_map --check', file: 'schedule/gen_map.cjs', args: ['--check'] },
  { group: 'map', name: 'editor/smoke', file: 'tools/map-editor/test/smoke.cjs' },
  { group: 'map', name: 'editor/map_format', file: 'tests/editor/map_format.test.js' },
  { group: 'ui', name: 'ui/tabbar_overlay', file: 'tests/ui/tabbar_overlay.test.js' },
  { group: 'ui', name: 'ui/home_gesture', file: 'tests/ui/home_gesture.test.js' },
  { group: 'ui', name: 'ui/zoom_open', file: 'tests/ui/zoom_open.test.js' },
  { group: 'ui', name: 'ui/route_next_btn', file: 'tests/ui/route_next_btn.test.js' },
  { group: 'ui', name: 'ui/library_start', file: 'tests/ui/library_start.test.js' },
];

const onlyArg = process.argv.indexOf('--only');
const only = onlyArg > -1 ? process.argv[onlyArg + 1] : null;
const list = only ? SUITES.filter((s) => s.group === only || s.name.includes(only)) : SUITES;

if (!list.length) {
  console.log('没有匹配的测试：' + only);
  process.exit(1);
}

const results = [];
for (const suite of list) {
  console.log('\n== ' + suite.name + ' ==');
  const res = spawnSync(process.execPath, [suite.file].concat(suite.args || []), {
    cwd: ROOT,
    stdio: 'inherit',
  });
  results.push({ name: suite.name, code: res.status });
}

const failed = results.filter((r) => r.code !== 0);
console.log('\n== 汇总 ==');
for (const r of results) {
  console.log((r.code === 0 ? '通过  ' : '失败  ') + r.name);
}
console.log('共 ' + results.length + ' 项，失败 ' + failed.length + ' 项');
process.exit(failed.length ? 1 : 0);
