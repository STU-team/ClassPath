# ClassPath · E 栋课表导航

导入课表，点一门课，直接告诉你从 1 楼入口怎么走到那间教室。

微信原生小程序，数据与算法全部内嵌，不联网、不上线、不备案，开发者阶段即可完整运行。

## 名字由来

`ClassPath` 是 `CLASSPATH` 的双关：编程里它指"类在哪里"，这个项目回答的是"这节课在哪里、怎么走过去"。对计算机系的同学是一眼就懂的双层含义，对其他人看字面也能明白。

## 当前状态

| 模块 | 内容 | 状态 |
|---|---|---|
| 地图数据 | 8 层、623 节点、659 边、6 个起点（图书馆楼外 1 个 + 一楼 5 个门） | 完成 |
| 寻路引擎 | A* 跨层寻路 + 路径文字生成，JS 版（`miniprogram/engine/`） | 完成，220 组里 205 组与 Python 节点序列一致，其余 15 组为有意偏离（同一套权重下 JS 路线更便宜，见 #26/#27）；另加等梯开销后换乘策略变化（#16） |
| 路线页 | 去教室与去哪两页：底图、折线、行进光点、楼层条、地图放大（点开即 1.6 倍，双指缩放 1~5 倍、单指拖动、双击看全图） | 完成 |
| 课表解析器 | 纯 JS + SheetJS，解析教务系统导出文件 | 完成，Node 环境实测 12 条全通 |
| 地图编辑器 | 可视化改图，保存前体检、保存后自动同步校验 | 完成 |
| 真机联调 | 课表导入、多套课表切换、编辑、路线页全流程 | A 侧报告已完成；B 侧未复验，C-2 仍需双方在场跑一遍 |

## 目录结构

```
ClassPath/
├── backend/
│   ├── app.py                          Flask 版寻路服务（移植蓝本，不作为最终形态）
│   └── building_E_simplified_map.json  地图数据，权威数据源
├── frontend/
│   ├── index.html                      网页版导航（移植蓝本）
│   └── floors/                         楼层图 floor_1.png ~ floor_8.png
├── schedule/
│   ├── parse_schedule_xls.cjs          课表解析命令行入口（规则复用 utils/parseSchedule.js）
│   └── courses_2026autumn.json         课表数据（由解析器生成）
├── miniprogram/                        小程序源码（app.json 在此，代码全部内嵌）
│   ├── app.js / app.json / app.wxss    全局入口、页面注册、公共样式变量
│   ├── pages/index                     课表首页（今日列表 / 本周网格）
│   ├── pages/edit                      课程编辑页（新增、修改、删除）
│   ├── pages/settings                  课表配置（名称、开学时间、起始日、周次、行高、圆角、字号）
│   ├── pages/times                     上课时间编辑（固定时长联动、增删节次）
│   ├── pages/courses                   课程管理列表
│   ├── pages/route                     去教室页（单门课的课程信息、楼层条、步骤列表与折线画布；不含起点入口选择）
│   ├── pages/where                     去哪页（起点默认图书馆楼外点、进门位置由引擎挑，可手输教室号；终点手输后算最短路线）
│   ├── pages/timetables                课表管理（切换、改名、删除、新建空课表）
│   ├── pkgImport/pages/import          导入课表（选 .xls/.xlsx 文件 或 粘贴表格文字，预览确认后写入）
│   ├── pkgImport/libs/xlsx.full.min.js SheetJS 0.18.5 完整包，随导入页放在分包里按需加载
│   ├── data/rooms.js                   E 栋 226 个教室节点 id（由地图 JSON 生成）
│   ├── data/floors.js                  各层图片像素尺寸、入口节点清单（ENTRANCE_LIST）
│
│   ├── components/cp-wheel             公共滚筒选择器（单列 labels/index，多列 columns，设置页 / 上课时间 / 编辑页共用）
│   ├── assets/floors/                  八张楼层底图 PNG（宽 1240，合计约 602KB）
│   ├── data/timetable.js               1-13 小节默认时间与种子学期开学日
│   ├── utils/storage.js               本地存储统一入口（课表 / 设置 / 周次三组键，带版本号）
│   ├── utils/schedule.js             课表查询与网格布局纯函数
│   ├── utils/parseSchedule.js         课表表格解析（纯函数，不碰文件系统）
│   ├── utils/timetable.js            作息时间与开学日期推周次
│   ├── utils/engine.js                地图引擎适配层（转发 B 线 computeRoute，缺实现时降级）
│   ├── utils/routeView.js             路线数据到画布的几何换算（按层取折线、等比适配画布）
│   ├── utils/routeCore.js             路线页与去哪页共用的逻辑层（课程加载、路线计算、绘制、放大层、手势与动画）
│   └── engine/                         地图引擎（B 线维护）
│       ├── index.js                    引擎出口，导出 computeRoute
│       ├── astar.js                    A* 寻路（含跨层电梯边）
│       ├── describe.js                 路径文字生成（步骤、分段、总览）
│       ├── pathShape.js                走廊折线简化与走向判定（文案不逐边念锯齿）
│       ├── mapData.js                  地图 JSON 展平为邻接表与坐标表
│       ├── heap.js                     最小堆（比较规则对齐 Python 元组）
│       └── data/map.js                 地图数据，61KB，随包内嵌
├── tests/engine/                       引擎自测脚本（不进包）：结构校验、文案回归、与 Python 版的对照
├── tools/map-editor/                   地图可视化编辑器（本地开发工具，不进包）
├── project.config.json                 开发者工具项目配置（miniprogramRoot 指向 miniprogram/；由工具生成，勿手改）
├── docs/
│   ├── 接口契约.md                     A/B 双方共同约定的函数名、字段名、常量与坐标口径
│   └── 与B对接清单.md                  B 要交付什么、A 要配合什么、当前阻塞在哪
├── 分工.md                             开发任务拆分、对接约定与验收标准
└── README.md                           本文件
```

## 数据说明

### 地图节点

节点 id 与教室编号同构，这是整个项目最省事的一环：

- 教室节点：三位数字，首位即楼层，例如 `120` 在 1 楼、`229` 在 2 楼、`515` 在 5 楼
- 走廊节点：形如 `1N12`，首位为楼层
- 电梯节点：形如 `North_F1_left`、`South_F3_right`，含楼层与左右侧
- 坐标为楼层图片的像素坐标，绘制时按图片实际显示尺寸缩放
- 各层图片尺寸不同（1 楼 2480×1777、3 楼 1397×1071 等），坐标映射必须按每层各自尺寸计算，不能共用同一缩放比例；各层尺寸清单见 `frontend/floors/information`

教务系统里的地点写法 `东海岸-E教120-阶梯` 提取三位数字后即为节点 id，无需人工建映射表。

### 课表字段

| 字段 | 含义 |
|---|---|
| `id` | 课程记录编号，如 `c01` |
| `name` / `teacher` | 课程名、教师 |
| `day` | 星期，1=周一 … 7=周日 |
| `block` | 大节序号 1-5，对应 1:(01,02) 2:(03,04,05) 3:(06,07) 4:(08,09,10) 5:(11,12,13) |
| `sections` | 小节区间原文，如 `03-04-05` |
| `weeks` | 周次原文，如 `4-18`；单双周写 `1-15单周` |
| `weekStart` / `weekEnd` | 起止周，用于按周过滤 |
| `roomId` / `floor` / `roomType` | 教室节点 id、楼层、教室类型 |

课表必须按周过滤展示：同一门课不是每周都上（例如党史仅 11-18 周），直接显示全学期列表会误导。

## 运行方式

### 小程序（目标形态）

1. 安装微信开发者工具，「导入项目」选**仓库根目录**（`project.config.json` 在根，`miniprogramRoot` 已指向 `miniprogram/`，不要直接选 `miniprogram/`）
2. AppID 可选"测试号"，无需注册即可在真机预览
3. 「详情 → 本地设置 → 调试基础库」选稳定版（当前用 `3.8.12`），不要用带"灰度"标注的版本：灰度库与工具自身存在兼容问题，会在控制台抛出与项目代码无关的渲染层错误；两人约定同一版本，便于复现同一现象
4. 编译后：导入课表 → 课表首页 → 单击课程直接进路线页看这一段路，长按才弹详情面板（周次、时间、教师、备注、编辑/复制/删除）；底部中间箭头进「去哪」，临时指定起点与终点教室

`project.config.json` 由开发者工具生成并回写，**不要手改**：工具启动时会按文件里的 `editorSetting.tabSize`（当前 4）重排整个文件，手改的缩进会被覆盖。个人编译模式等本地设置请放 `project.private.config.json`，该文件已在 `.gitignore` 里。

工具还会按**登录账号**回写 `appid`（仓库里以 A-1 的 `wx778949bc7feafebd` 为准），于是每台机器上这个文件都「有改动」。不想它反复进出提交，可执行一次 `git update-index --skip-worktree project.config.json`，让本机忽略这个文件的改动；换机器要重设，A 真改了它也要先 `--no-skip-worktree` 再拉。

### 网页版（历史形态，用于对照算法输出）

```bash
conda create -n kimi python=3.10 -y
conda activate kimi
cd backend
pip install flask flask-cors
python app.py
```

浏览器打开 `http://127.0.0.1:5000/`，输入起点与终点教室 ID（如 `101` 与 `801`），可看到路径与文字指引。该版本仅作算法对照，不再迭代。

## 更新课表

教务系统导出「学生个人课表」后，用解析器生成新的课表数据：

```bash
node schedule/parse_schedule_xls.cjs <课表文件路径> schedule/courses_2026autumn.json
```

解析器直接复用 `miniprogram/pkgImport/libs/xlsx.full.min.js`，不需要另装依赖。解析规则只有一份，在 `miniprogram/utils/parseSchedule.js`，小程序导入页与这个命令行入口共用。

解析器会输出解析条数、未命中地图的教室清单与逐条摘要。未命中的教室不会静默丢弃，会单独列出。

小程序端导入有两种入口：从微信聊天记录选择课表文件，或粘贴课表文本。两者共用同一套解析逻辑。

## 更新地图

`backend/building_E_simplified_map.json` 是唯一数据源。改了节点或边之后，重跑生成脚本把数据同步进小程序包：

```bash
node schedule/gen_map.cjs           # 重新生成 miniprogram/engine/data/map.js
node schedule/gen_map.cjs --check   # 只校验，不一致时以非零码退出
node schedule/gen_rooms.cjs         # 教室节点变动时同步 data/rooms.js
```

真机上读不到仓库根目录的 `backend/`，所以地图数据必须内嵌。`map.js` 是生成产物，不要手改。
提交前建议跑一次 `--check`，避免改了 JSON 忘记重新生成。

改节点坐标、连边、加入口这类操作，用可视化编辑器比手写 JSON 直观：

```bash
node tools/map-editor/server.js   # 打开 http://127.0.0.1:5180/
```

编辑器保存时会自动执行上面的生成与校验，详见 `tools/map-editor/README.md`。

## 测试

一个命令跑全部：

```bash
npm test                 # 等价于 node tests/run_all.cjs
npm run test:engine      # 只跑引擎
npm run test:timetable   # 只跑课表与解析
```

`tests/run_all.cjs` 依次跑：引擎 8 项（含 parity_text、parity_astar、换乘），课表 4 项（网格、解析器、FLOOR_SIZE 对账、当前周对齐）、地图生成校验、编辑器烟测与地图格式检查、界面 5 项（tabBar 层级、首页手势、放大层进场比例、去下一个教室按钮、图书馆起点），共 20 项。任一失败整体非零退出。

`parity_astar.js` 要本机有 python 且能 `import flask`，缺了就打印「跳过」并以 0 退出；只接受 python3 的机器可用 `CLASS_PATH_PYTHON=python3 npm test`。推送与 PR 会自动跑同一份测试（`.github/workflows/test.yml`）。

## 已知限制

- 不发布上线，因此不需要小程序备案；一旦要发布，备案与类目审核需重新评估
- 课表只存在本地缓存，换手机或清缓存需重新导入
- 仅覆盖 E 栋教学楼，不含其他楼栋与校园室外路径
- OCR 自动识别未接入：依赖服务市场插件或认证主体，本轮只做识别结果的编辑确认页
- 楼层图原图合计约 2.94MB，已压成宽 1240 的 PNG（64 色量化，八张约 602KB）。SheetJS 与导入页已挪进 `pkgImport` 分包，主包实测约 0.89MB、分包约 0.88MB，均未超限；B-8 若换更高清版本需重新核算包体
- 1 楼西侧 `1N65`(844,788) 与 `1N41`(844,1083) 之间的 295px 原图上是空白区，没有走廊标线，**现场核实不通**。地图里保持断开：从北侧去 120、121 一带必须走南侧或东侧绕行，这是实测比例最高的一处绕远（北门→120 图代价 1799，直线 980）。这一段属楼体结构，不是缺边，断边是正确建模
- SheetJS 读取 `.xls`（BIFF 格式）已在 Node 环境验证通过，小程序真机端仍待 C-2 实测确认

## 相关文档

- `分工.md`：任务拆分、接口对接约定与验收标准
