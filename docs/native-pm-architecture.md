# 原生 `user-atlas` 与设计 PM 底座

本文记录第 1 轮接入时可复用的原生接口。`user-atlas/` 是地图的唯一渲染底座，设计 PM 后续应通过这些模块接入，不再另起一套白底地图或覆盖层。

## 1. 深色 CSS 变量

`user-atlas/style.css` 在 `:root` 提供深色默认主题，关键变量如下：

- 页面与面板：`--bg`、`--bar`、`--panel`、`--soft`、`--surface`
- 边界与文字：`--line`、`--edge`、`--fg`、`--reading`、`--muted`
- 交互色：`--blue`、`--active`、`--ink`、`--warm`
- 图层色：`--c0`、`--c1`、`--c2`
- 布局：`--head`、`--rail`

`[data-light="1"]` 在同一文件中切换浅色值。`portal.css`、`design.css` 使用上述变量，新增 PM 面板应沿用这些变量和 `#portal` 的 dock 结构。

## 2. 地图、相机和飞行

`user-atlas/map.ts` 的 `mount(el, select)` 初始化 Three.js 地形、城市、研究层、分析层和设计层，并返回地图控制对象：

- `snapshot()` / `restore(viewpoint)` 保存和恢复 `position`、`target`、`zoom`
- `set(id, layout)` 切换山体瓦片和布局
- `tile()` 获取当前瓦片 ID
- `focus(index)` 聚焦原生 01/02/03 方案镜头
- `reset()` 根据当前研究、分析或设计层自动取景
- `zoom(k)` 按倍率缩放
- `options({...})` 设置山体、建筑、街道、标注和方案参数

研究层 `research-layer.ts` 的 `fit(points, tight, overviewIntro)` 会计算焦点包围盒并以约 960ms 的平滑过渡更新相机。`frame(id)` 可聚焦某个研究对象。研究层的 `update(features, loading, alpha, fresh)` 负责把证据对象画成 SVG 路径和标注，`updateForFollow(loading)` 负责检索过程中的扫描动画。

## 3. 三维山体 01/02/03 节点和路径

`design-layer.ts` 的 `designLayer(el, scene, camera, ground, draw)` 在同一个 Three.js scene 中渲染设计方案。`show(site, before, after, display)` 接收 `Site`、前后两个 `Plan` 和显示状态：

- `Plan.nodes` 是节点数组，每个节点的 `at: [x, z]` 是山体瓦片局部坐标，`height` 负责体量高度
- `Plan.path` 是节点索引序列，渲染为路径线
- `display.phase` 可选 `base`、`before`、`after`、`diff`
- `display.route` 控制路径，`display.mass` 控制体量，`display.selected` 控制选中节点

`design-panel.ts` 用 `designPanel(...)` 管理方案编辑、帧快照和相机取景。现有 01/02/03 方案通过 `points()`、`show()` 与 `research.fit()` 联动，后续 PM Agent 应输出真实坐标候选，再转换为 `Site.g` 和 `Plan.nodes`，禁止脱离瓦片坐标生成口号式点位。

## 4. 真实数据入口

- `user-atlas/transit.json` 保存站点 ID、名称、类型和经纬度，`analysis.ts` 的 `stopsFor(tile)` 会投影到当前瓦片。
- `user-atlas/geo.json` 保存山体瓦片和地理对象的本地投影数据，`map.ts` 的 `tiles` 和 `spatial.ts` 提供渲染侧访问。
- `user-atlas/data/` 保存 DEM、水体、道路和建筑掩膜的压缩资源。`analysis.ts` 的 `makeGrid()`、`slope()`、`nearest()`、`walk()` 和 `overlay()` 是四个可信的本地空间工具。
- `spatial-catalog.ts` 将地标整理为带 `hill`、`precision`、`source` 和 GeoJSON geometry 的目录，供知识融合层引用。

## 5. 服务端协作边界

`portal.ts` 通过 `/atlas-api` 调用 `init`、`search`、`run`、`analyze`、`evolve` 等动作。它负责研究流程和报告 UI，地图渲染仍由 `map.ts` 单一持有。`research-layer`、`analysis-layer` 和 `design-layer` 通过公开的返回对象通信，新增 PM 编排只应把结构化证据和真实点位传入这些接口。
