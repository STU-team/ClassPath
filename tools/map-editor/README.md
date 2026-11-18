# 地图编辑器

本地改地图数据的可视化工具。浏览器打开，拖点、连线、算路线，保存后自动同步进小程序包。

**它是开发工具，不进小程序包**：`tools/` 在 `miniprogramRoot` 之外，主包体积不受影响。

## 启动

```bash
node tools/map-editor/server.js
```

打开 http://127.0.0.1:5180/ 。只监听 `127.0.0.1`，不对外。

换了端口用环境变量：

```bash
MAP_EDITOR_PORT=5190 node tools/map-editor/server.js
```

零依赖，不需要 `npm install`。

## 它改的是哪个文件

只写 [backend/building_E_simplified_map.json](../../backend/building_E_simplified_map.json)——地图的唯一权威数据源。

保存时会：

1. 跑一遍数据体检，**结构性错误直接拒绝写入**（不落盘、不产生备份）
2. 把当前文件备份到 `.map-backups/<时间戳>.json`（已在 `.gitignore`）
3. 写回 JSON（两空格缩进）
4. 自动执行 `node schedule/gen_map.cjs` 重新生成 `miniprogram/engine/data/map.js`
5. 自动执行 `node tests/engine/graph_integrity.test.js` 校验路网

第 4、5 步的结果会贴在画布左上角的横幅里，失败时标红。注意这两步失败**不会**回滚已写入的 JSON，需要手动处理——备份文件就在 `.map-backups/`。

## 操作

### 画布

| 操作 | 效果 |
|---|---|
| 滚轮 | 以光标为锚缩放 |
| 按住拖动空白处 | 平移 |
| 双击 | 复位到整层适配 |
| 左上角 `1F`–`8F` | 切换楼层 |

### 节点

| 操作 | 效果 |
|---|---|
| 单击 | 选中，右侧显示编号、坐标、连边数 |
| 拖动 | 改坐标（图纸像素，取整） |
| `N` | 在光标处新建节点，编号需全图唯一 |
| `Esc` | 取消选中 |
| 右侧下拉 | 改类型：`classroom` / `corridor` / `elevator` / `entrance` |
| 右侧按钮 / `Delete` | 删除节点（连带删除相关边，会二次确认） |

入口节点（`entrance`）不能删——页面里的起点选项写死在 `data/floors.js`。

### 边

| 操作 | 效果 |
|---|---|
| `Shift` 点第一个节点 | 记录连边起点（橙色高亮） |
| `Shift` 点第二个节点 | 建立边，权重按欧氏距离自动算 |
| 单击边（距线 ≤5px） | 选中，右侧可改权重或删除 |

已有边再连会被拒绝。权重与几何距离不一致时面板会给出提示——这是刻意留给"人为调权重"的空间，不一定是错。

### 跨层连接

左下角面板，两端只能选 `elevator` 类型的节点。既有 22 条竖向连接的权重都是 `10`，新增时默认也是 10。

## 图层开关

左侧可分别开关节点、边、编号标签、边权重。缩得很小时建议关掉标签，否则画面很糊。

## 数据体检

左下面板实时列出问题，分两级：

- **红色（错误）**：重复节点 id、悬空边、权重非正数。这些会阻止保存。
- **黄色（提示）**：自环、重复边、孤立节点、竖向连接端点不是电梯、跨层边误写进单层 `edges`。只提示，不拦截。

不拦警告是有意的：加节点和连边是两步操作，中间必然出现孤立节点。

## 和 git 配合

编辑器直接改工作区文件，所以在编辑期间：

1. 先 `git status` 确认干净，避免和别人的改动撞车
2. 改完保存，检查横幅里的两步结果
3. `git diff backend/` 看一遍实际改动，再提交
4. `backend/` 和 `miniprogram/engine/data/map.js` 要一起提交

改坏了想回滚：

```bash
cp .map-backups/<时间戳>.json backend/building_E_simplified_map.json
node schedule/gen_map.cjs
```

## 目录

```
tools/map-editor/
├── server.js              零依赖 HTTP 服务 + 四个接口 + 保存链路
├── public/
│   ├── index.html         三栏布局
│   ├── editor.css         样式
│   ├── editor.js          画布、交互、状态
│   └── validate.js        数据体检（浏览器与 Node 共用同一份判定）
└── test/
    └── smoke.cjs          桩 DOM 烟测，无需浏览器
```

## 烟测

没有浏览器环境也能跑，用桩 DOM 把 `editor.js` 执行一遍并断言交互结果：

```bash
node tools/map-editor/test/smoke.cjs tools/map-editor/public/editor.js
```

覆盖：绘制链路、点选节点、拖动改坐标、新建/查重、改类型、删除连带边、Shift 连边、边权重与删边、跨层连接增删、保存链路与体检面板。

它不是视觉回归，只保证逻辑不炸。视觉问题还是要在浏览器里看。

## 接口

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/api/floors` | 各层尺寸，从 `frontend/floors/information` 解析 |
| GET | `/api/map` | 地图 JSON + 节点/边统计 |
| POST | `/api/save` | 校验 → 备份 → 写盘 → 同步 → 校验，返回全过程结果 |
| GET | `/floors/floor_N.png` | 楼层原图，直接映射 `frontend/floors/`，不复制 |
