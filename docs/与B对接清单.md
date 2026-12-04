# 与 B 线对接清单

只列「A 需要 B 给什么、B 需要 A 配合什么、各自卡在哪」。命名规则本身在 `docs/接口契约.md`。

## 一、B 要交给 A 的东西

| 序号 | 交付物 | 位置 | 现状 | A 侧等着它做什么 |
| --- | --- | --- | --- | --- |
| 1 | `computeRoute(params)` 实现 | `miniprogram/engine/index.js` | 已交付（B-4，`3661f97`） | 路线页已改为直接调用，示例分支删除 |
| 2 | 引擎自带的地图数据 | `miniprogram/engine/data/map.js` | 已交付（60KB，随主包） | 真机上没有 `backend/` 目录，数据必须进包 |
| 3 | 压缩后的楼层图 | `miniprogram/assets/floors/floor_1..8.png` | 已交付：宽 1240、64 色量化 PNG，八张约 602KB；B-8 若要更高清版本，替换同名文件即可 | 折线底下贴图；画布已按像素坐标贴图并等比缩放，换图不用改代码；webp 在部分安卓机解不出来，已弃用 |
| 4 | 入口节点定义 | 已提供（B-1 `832bfad`，图书馆侧三入口见 #25） | `entrance_north`(1089,280)、`entrance_south`(1255,1718)、`entrance_library_north`(1790,818)、`entrance_library_middle`(1800,1253)、`entrance_library_south`(1790,1643)；另加楼外起点 `entrance_library_plaza`(2190,1233)，只连图书馆侧三个门（北/中/南），不连北门与南门 | 路线页「从哪里出发」由 `ENTRANCE_LIST` 生成，默认起点为图书馆楼外点，门由引擎挑 |

## 二、A 已经给 B 准备好的东西

| 项 | 位置 | 说明 |
| --- | --- | --- |
| 课程对象 | `utils/storage.js` 的 `cp.courses`（导入/编辑后落库；种子课表在仓库根的 `schedule/courses_2026autumn.json`，不进小程序包） | `roomId` 就是地图教室节点 id，B 直接当目标节点用 |
| 教室清单 | `miniprogram/data/rooms.js`（226 个 id，`schedule/gen_rooms.cjs` 可重跑） | 想批量跑可达性测试时直接拿这份清单遍历 |
| 页面消费契约 | `utils/engine.js`（适配层）、`utils/routeView.js`（几何换算） | B 只要按契约返回对象，A 侧不用改代码 |
| 教室可达性与文案校验样本 | 229 / 120 / 515 三条路线的 Python 版结果 | 结构已由 `tests/engine/parity_text.js` 固化；走廊走向措辞自 #38 起不再逐字对齐 Python，只校验结构与标签 |

## 三、需要 B 明确回复的三件事

（issue #10 已关闭，三条均已答复：函数名与目录按契约执行，楼层图沿用 PNG 方案）

另记一条实现细节：Python 版 `node_name` 不认识 `entrance_north` / `entrance_south`，会把它们说成「1楼走廊」，导致步骤第一句是「从1楼走廊出发」。这一条已在 `engine/describe.js` 的 `nodeName` 里补上 entrance 分支（含图书馆侧三个入口）。

~~1. `computeRoute` 是否就叫这个名字、参数是否 `{roomId, from}`（对应契约第一节）~~
~~2. 引擎代码放 `miniprogram/engine/` 是否符合她的计划；若她打算放 `pkgMap/` 子包里，请说明，A 改 `utils/engine.js` 的 require 路径~~
~~3. 楼层图压缩方案与预计体积；A 侧画布不依赖图也能跑，但要真机看到底图必须等这批图~~

三条均已按契约落定，无需再问。

## 四、当前阻塞与可并行的事

| 事项 | 是否需要等 B | 说明 |
| --- | --- | --- |
| 去教室 / 去哪两页、楼层条、画布、步骤列表、地图放大 | 不用等 | 已完成，已接真实 computeRoute |
| 真机上看到真实折线 | 不用等 | `computeRoute` 已接入，样例分支与 `data/sampleRoute.js` 已删 |
| 真机上看到楼层底图 | 已交付 | 八张宽 1240 的 PNG 已在 `miniprogram/assets/floors/`，画布底层贴图，几何逻辑不改；真机确认为 C-2 的一部分 |
| 课表侧的周次过滤、导入、编辑 | 不用等 | 已合并进 `main` |

## 五、时间顺序建议

1. ~~B 先回上面三件事~~ 已完成：命名与目录按契约落定，图方案用宽 1240 PNG
2. ~~B 交 `computeRoute` 与自带数据~~ 已交付并接入
3. ~~B 交压缩楼层图~~ 已交付，A 已贴底图
4. 剩 C-2：两侧都完成后开真机联调

## 关于分包

早期脚手架带进来的 `miniprogram/pkgMap/` 占位页已删除。后来 A-4 把导入页与 SheetJS 挪进了 `pkgImport` 分包（主包约 0.89MB、分包约 0.88MB，均未超限）。B 线的引擎与地图数据仍按契约放 `miniprogram/engine/` 主包内，`utils/engine.js` 已经按这个路径 require。引擎的 `__tests__/` 已挪到仓库根 `tests/engine/`：小程序包内以 `__` 开头的目录属于保留目录，留在包里开发者工具会报错且内容被忽略。
