> 🎮 **[点击一键在线游玩 MetroCanvas（GitHub Pages）](https://zenzenzense520-bit.github.io/metro-canvas/)**

# MetroCanvas · 都市圈跨城地铁规划沙盘

[![CI](https://github.com/zenzenzense520-bit/metro-canvas/actions/workflows/ci.yml/badge.svg)](https://github.com/zenzenzense520-bit/metro-canvas/actions/workflows/ci.yml)

基于 **OpenLayers 10 + High-DPI HTML5 Canvas + TypeScript + Vite** 构建的真实地图跨城地铁与都市圈轨网规划沙盘设计器，全面聚焦**大范围小比例尺都市圈跨城互联**场景。

## 三大都市圈跨城联动模式

1. **京津廊 · 跨城地铁互联（北京 + 河北廊坊/北三县 + 天津）**
   - 覆盖北京核心、通州城市副中心、燕郊/大厂/香河（北三县）、廊坊市区/临空经济区、大兴机场、武清、天津市区及滨海新区。
   - 内置京廊津快线 S1、平谷北三县 22 号线、通廊香津 S2、大兴临空廊坊 S3 以及京津核心地铁网预设。
2. **沪苏一体化 · 跨城联动（上海 + 昆山/花桥/太仓 + 苏州）**
   - 覆盖上海主城/陆家嘴/虹桥/浦东机场、花桥/昆山、太仓、长三角示范区水乡客厅、苏州金鸡湖/姑苏/苏州湾。
   - 内置沪昆 11 号线与苏州 11 号线花桥换乘、沪苏示范区快线 S1、嘉太昆苏 S2 等一体化轨网。
3. **粤港澳 · 广佛莞深港联动（广州 + 佛山 + 东莞 + 深圳 + 香港）**
   - 覆盖广佛中心、南沙万顷沙、东莞鸿福路/松山湖/虎门、深圳前海/科技园/福田/罗湖、香港西九龙/中环/机场。
   - 内置湾区西岸广南莞深快线、穗莞深科学城快线、广佛线、深莞 11 号空港快线、港深西部铁路与东铁跨境线。

## 核心特性

- **真实地图多底图 & WGS-84 ↔ GCJ-02 自动纠偏**：支持高德暗黑中文 / 高德标准中文（GCJ-02）、ArcGIS 深灰暗黑（WGS-84）、OSM 街道暗黑 / 标准（WGS-84），Zoom `7–18` 自由缩放，支持都市圈快捷视角一键飞跃。
- **跨城快线 / 市区地铁双制式**：跨城快线（`130 km/h`）采用专属中轴虚芯高亮轨道与高速列车动画，与市区普线（`58 km/h`）视觉与运力分明；支持一键切换线型（`丝滑曲线` / `45° 拓扑` / `直线`）、多线共线平行偏移。
- **沙盘绘线与实时地理估算**：磁吸自动换乘、首尾闭合环线、轨道中间插站、拖拽移站、撤销重做；实时测算跨河/跨海段（潮白河、海河、黄浦江、珠江狮子洋、深圳湾等）造价、枢纽覆盖率与估算日客流。
- **导出分享**：支持一键生成 2x 高清规划海报 PNG、工程存档 JSON（支持导入）及标准 GeoJSON 矢量文件。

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
├── src/
│   ├── data/                  # 京津廊 / 沪苏 / 粤港澳三大都市圈地理与轨网数据
│   ├── geo/coord.ts           # WGS-84/GCJ-02 互转、Haversine 测距、跨河/跨海相交检测
│   ├── map/ViewportEngine.ts  # OpenLayers 多底图切换、小比例尺适配与平滑视角飞跃
│   ├── render/                # 样条/45°几何生成与 60fps Canvas 渲染器
│   ├── sim/metroSim.ts        # 双制式线网状态机、撤销重做、跑车模拟与指标估算
│   └── main.ts                # 现代玻璃拟态规划室 HUD 与交互控制
└── tests/metro.test.ts        # 跨城空间计算与三大都市圈状态机单元测试
```
