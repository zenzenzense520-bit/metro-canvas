> 🎮 **[点击一键在线游玩 MetroCanvas（GitHub Pages）](https://zenzenzense520-bit.github.io/metro-canvas/)**

# MetroCanvas · 真实地图地铁沙盘设计器

[![CI](https://github.com/zenzenzense520-bit/metro-canvas/actions/workflows/ci.yml/badge.svg)](https://github.com/zenzenzense520-bit/metro-canvas/actions/workflows/ci.yml)

基于 **OpenLayers 10 + High-DPI HTML5 Canvas + TypeScript + Vite** 构建的真实地图地铁规划与线网沙盘设计器（融合 *Mini Metro*、*OFMP*、*CityRail* 交互体验），内置 **天津中心城区** 与 **北京城六区** 真实地理与线网沙盘。

## 核心特性

- **双城真实沙盘预设**：内置天津中心城区（1/2/3/5/6/9 号线、海河/运河水系、26 处枢纽/商圈/高校/居住区）与北京城六区（1/2/4/6/10 号线、护城河/通惠河/昆玉河/凉水河等水系、26 处核心热点）。支持一键导入既有线网魔改，也支持一键清空从零绘线。
- **多底图引擎 & WGS-84 ↔ GCJ-02 自动纠偏**：
  - 高德中文路网（暗黑规划滤镜 / 标准中文，GCJ-02 精确对齐）
  - ArcGIS Dark Gray 深灰暗黑（WGS-84）
  - OpenStreetMap（暗黑滤镜 / 标准街道，WGS-84）
  - OFMP 纯享拓扑画布（暗黑点阵 / 浅纸网格）
- **丝滑绘线与几何造型**：
  - `45° 拓扑`（八方向圆角折线）、`丝滑曲线`（Catmull-Rom 过站样条）、`直线` 三种风格实时切换
  - 多线共线走廊自动平行偏移，轨道并行不重叠
  - 磁吸自动换乘（白底多色点换乘胶囊）、首尾闭合自动成环、轨道中间点击插站、拖拽任意站点实时重塑线型
- **实时地理估算与轻量跑车**：
  - 悬停预览区间距离（km）、自动检测跨河段并计算过河造价、800 米步行辐射圈与城市热点覆盖率统计
  - 60fps 轻量列车沿轨往返运行与站台候车小图形动画（可调节每条线配车组数与 1x/2x/4x 倍速）
- **工程导入导出**：支持一键导出 2x 高清 PNG 线网海报、JSON 工程存档与标准 GeoJSON 矢量文件。

## 本地开发与校验

```bash
npm install
npm run typecheck   # TypeScript 严格类型检查
npm test            # Vitest 单元测试
npm run build       # 生产构建
npm run dev         # 启动开发服务器 http://localhost:43210
```

## 目录结构

```text
├── .github/workflows/ci.yml   # GitHub Actions CI（typecheck + test + build + Pages 部署）
├── scripts/bake-cities.mjs    # OSM Overpass 城市水系/站点可选烘焙脚本
├── src/
│   ├── data/                  # 天津/北京城六区预设数据与加载器
│   ├── geo/coord.ts           # WGS-84/GCJ-02 互转、Haversine 测距、跨河相交检测
│   ├── map/ViewportEngine.ts  # OpenLayers 多底图切换与双坐标系适配引擎
│   ├── render/                # 45°/样条几何生成与 60fps Canvas 渲染器
│   ├── sim/metroSim.ts        # 沙盘状态机、撤销重做、跑车模拟与指标估算
│   └── main.ts                # 主交互入口与 HUD 控制面板
└── tests/metro.test.ts        # 核心空间计算与沙盘状态机单元测试
```
