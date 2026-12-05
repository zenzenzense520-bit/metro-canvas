import './style.css';
import { pointToSegmentDistSq, wgs84ToGcj02 } from './geo/coord';
import { loadRegionDataset } from './data/cityLoader';
import { ViewportEngine } from './map/ViewportEngine';
import { MetroCanvasRenderer, type RenderOptions } from './render/metroCanvas';
import { LINE_PALETTE, MetroSandboxModel } from './sim/metroSim';
import type {
  BasemapStyle,
  LineGeometryMode,
  RegionId,
  SavedSandboxState,
  ToolMode,
} from './types';

const ICONS = {
  train: `<svg class="ico" viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16"/><path d="M12 3v8"/><circle cx="8" cy="15" r="1"/><circle cx="16" cy="15" r="1"/><path d="M8 18l-2 3"/><path d="M16 18l2 3"/></svg>`,
  pen: `<svg class="ico" viewBox="0 0 24 24"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/></svg>`,
  cursor: `<svg class="ico" viewBox="0 0 24 24"><path d="M4 4l7.07 17 2.51-7.39L21 11.07z"/></svg>`,
  move: `<svg class="ico" viewBox="0 0 24 24"><path d="M5 9l-3 3 3 3"/><path d="M9 5l3-3 3 3"/><path d="M15 19l-3 3-3-3"/><path d="M19 9l3 3-3 3"/><path d="M2 12h20"/><path d="M12 2v20"/></svg>`,
  trash: `<svg class="ico" viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  undo: `<svg class="ico" viewBox="0 0 24 24"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>`,
  redo: `<svg class="ico" viewBox="0 0 24 24"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/></svg>`,
  play: `<svg class="ico" viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  pause: `<svg class="ico" viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`,
  fast: `<svg class="ico" viewBox="0 0 24 24"><polygon points="13 19 22 12 13 5 13 19"/><polygon points="2 19 11 12 2 5 2 19"/></svg>`,
  camera: `<svg class="ico" viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`,
  save: `<svg class="ico" viewBox="0 0 24 24"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>`,
  globe: `<svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`,
  upload: `<svg class="ico" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  eye: `<svg class="ico" viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`,
  eyeOff: `<svg class="ico" viewBox="0 0 24 24"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`,
  target: `<svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/></svg>`,
};

async function bootstrap(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) return;

  let currentRegionId: RegionId = 'jjj';
  let activeCameraId = 'overview';
  const initialRegion = await loadRegionDataset(currentRegionId);
  const model = new MetroSandboxModel(initialRegion);
  model.loadPresetNetwork(false);

  const applyRegionAccent = (accent: string) => {
    document.documentElement.style.setProperty('--accent', accent);
  };
  applyRegionAccent(initialRegion.accentColor);

  root.innerHTML = `
    <div class="app-shell">
      <div class="map-stage" id="map-stage">
        <div class="map-engines" id="map-engines"></div>
        <canvas class="metro-canvas" id="metro-canvas"></canvas>
      </div>

      <!-- 顶部悬浮指挥栏 -->
      <div class="top-bar" id="top-bar">
        <div class="glass-pill">
          <div class="brand">
            <span class="brand-mark">${ICONS.train}</span>
            <span class="brand-title">MetroCanvas</span>
          </div>
          <div class="seg-group" id="region-switch">
            <button class="seg-btn active" data-region="jjj">
              <span class="region-dot" style="background:#38bdf8"></span>京津廊北三县
            </button>
            <button class="seg-btn" data-region="shsz">
              <span class="region-dot" style="background:#34d399"></span>沪苏一体化
            </button>
            <button class="seg-btn" data-region="gba">
              <span class="region-dot" style="background:#f472b6"></span>广佛莞深港
            </button>
          </div>
        </div>

        <div class="glass-pill">
          <select class="compact-select" id="basemap-select" title="切换真实地图底图">
            <option value="amap-dark">高德 · 暗黑中文 (GCJ02)</option>
            <option value="amap-light">高德 · 标准中文 (GCJ02)</option>
            <option value="arcgis-dark">ArcGIS · 深灰暗黑 (WGS84)</option>
            <option value="osm-dark">OSM · 街道暗黑 (WGS84)</option>
            <option value="osm-light">OSM · 标准街道 (WGS84)</option>
          </select>
          <button class="btn btn-outline" id="btn-basemap-labels" title="切换底图道路/地名注记显示">注记: 开</button>
          <div class="seg-group" id="geom-switch" title="线路弯曲造型模式">
            <button class="seg-btn active" data-geom="bezier">丝滑曲线</button>
            <button class="seg-btn" data-geom="octilinear">45° 拓扑</button>
            <button class="seg-btn" data-geom="straight">直线</button>
          </div>
        </div>

        <div class="glass-pill metrics-strip" id="metrics-strip">
          <div class="metric-item"><span class="metric-label">线网总长</span><span class="metric-val highlight" id="m-len">0 km</span></div>
          <div class="metric-item"><span class="metric-label">站点(换乘)</span><span class="metric-val" id="m-sta">0(0)</span></div>
          <div class="metric-item"><span class="metric-label">跨河/海</span><span class="metric-val" id="m-riv">0</span></div>
          <div class="metric-item"><span class="metric-label">枢纽覆盖</span><span class="metric-val" id="m-cov">0%</span></div>
          <div class="metric-item"><span class="metric-label">日客流(估)</span><span class="metric-val" id="m-rid">0万</span></div>
          <div class="metric-item"><span class="metric-label">总造价(估)</span><span class="metric-val" id="m-cost">0亿</span></div>
        </div>
      </div>

      <!-- 左侧都市圈规划室抽屉 -->
      <aside class="left-drawer" id="left-drawer">
        <div class="drawer-hero">
          <div class="drawer-hero-top">
            <div>
              <div class="drawer-title" id="drawer-region-title">${initialRegion.name}</div>
              <div class="drawer-subtitle" id="drawer-region-sub">${initialRegion.subtitle}</div>
            </div>
            <button class="mini-btn" id="btn-collapse-drawer">收起</button>
          </div>
          <div class="camera-chips" id="camera-chips"></div>
          <div class="preset-actions">
            <button class="mini-btn" id="btn-load-preset" style="justify-content:center;padding:5px;">重置跨城互联预设</button>
            <button class="mini-btn btn-danger" id="btn-clear-all" style="justify-content:center;padding:5px;">清空从零规划</button>
          </div>
        </div>

        <div class="drawer-body">
          <div>
            <div class="section-label"><span>沙盘叠加图层</span></div>
            <div class="toggle-grid">
              <button class="chip-toggle on" data-layer="landmarks">热点枢纽</button>
              <button class="chip-toggle" data-layer="catchment">辐射覆盖圈</button>
              <button class="chip-toggle on" data-layer="rivers">水系走廊</button>
              <button class="chip-toggle on" data-layer="labels">站点名称</button>
              <button class="chip-toggle on" data-layer="passengers">候车客流</button>
            </div>
          </div>

          <div>
            <div class="section-label">
              <span>轨道线网 (<span id="line-count">0</span>)</span>
              <span style="font-weight:500;font-size:10px;">虚芯=跨城快线</span>
            </div>
            <div class="new-line-row">
              <button class="btn btn-accent" id="btn-new-express" style="justify-content:center;">+ 跨城快线</button>
              <button class="btn btn-outline" id="btn-new-metro" style="justify-content:center;">+ 市区地铁</button>
            </div>
            <div class="lines-list" id="lines-list"></div>
          </div>
        </div>
      </aside>
      <button class="glass-pill btn drawer-toggle-btn" id="btn-expand-drawer">展开规划面板</button>

      <!-- 右上角缩放与全览控制 -->
      <div class="zoom-stack">
        <button class="zoom-btn" id="btn-zoom-in" title="放大">+</button>
        <button class="zoom-btn" id="btn-zoom-out" title="缩小">−</button>
        <button class="zoom-btn" id="btn-fit-region" title="回到都市圈全览视角">${ICONS.target}</button>
      </div>

      <!-- 右下角站点属性面板 -->
      <div class="station-inspector" id="station-inspector" style="display:none;"></div>

      <!-- 底部操作提示 -->
      <div class="hint-toast" id="hint-toast">
        绘线模式：点击地图落站（靠近已有站自动磁吸换乘）· 拖拽平移地图 · 右键或 Esc 结束当前线路
      </div>

      <!-- 底部浮动工具坞 -->
      <div class="bottom-dock">
        <button class="tool-btn active" data-tool="draw" title="快捷键 1：点击地图落站并磁吸换乘">${ICONS.pen}<span>绘线</span><span class="kbd">1</span></button>
        <button class="tool-btn" data-tool="select" title="快捷键 2：点击站点编辑或点击轨道中间插站">${ICONS.cursor}<span>插站</span><span class="kbd">2</span></button>
        <button class="tool-btn" data-tool="move" title="快捷键 3：拖拽任意站点平滑重塑线路">${ICONS.move}<span>移站</span><span class="kbd">3</span></button>
        <button class="tool-btn" data-tool="delete" title="快捷键 4：点击删除站点或线路">${ICONS.trash}<span>删除</span><span class="kbd">4</span></button>
        <div class="dock-divider"></div>
        <button class="tool-btn" id="btn-undo" title="撤销 Ctrl+Z">${ICONS.undo}<span>撤销</span></button>
        <button class="tool-btn" id="btn-redo" title="重做 Ctrl+Y">${ICONS.redo}<span>重做</span></button>
        <div class="dock-divider"></div>
        <button class="tool-btn" id="btn-play-pause" title="空格键暂停/播放">${ICONS.pause}<span>1x</span></button>
        <button class="tool-btn" id="btn-speed-cycle" title="切换跑车倍速">${ICONS.fast}<span>倍速</span></button>
        <div class="dock-divider"></div>
        <button class="tool-btn btn-accent" id="btn-export-png" title="生成纯净高清都市圈轨网海报">${ICONS.camera}<span>海报</span></button>
        <button class="tool-btn" id="btn-export-json" title="导出线网 JSON 工程存档">${ICONS.save}<span>存档</span></button>
        <button class="tool-btn" id="btn-export-geojson" title="导出标准 GeoJSON 矢量文件">${ICONS.globe}<span>GeoJSON</span></button>
        <label class="tool-btn" style="cursor:pointer;" title="导入线网存档 JSON">
          ${ICONS.upload}<span>导入</span>
          <input type="file" id="input-import-json" accept=".json" style="display:none;" />
        </label>
      </div>
    </div>
  `;

  const stageEl = document.getElementById('map-stage')!;
  const enginesEl = document.getElementById('map-engines')!;
  const canvasEl = document.getElementById('metro-canvas') as HTMLCanvasElement;
  const renderer = new MetroCanvasRenderer(canvasEl);

  let toolMode: ToolMode = 'draw';
  const layerFlags = {
    landmarks: true,
    catchment: false,
    rivers: true,
    labels: true,
    passengers: true,
  };

  let hoverPx: [number, number] | null = null;
  let hoverWgs: [number, number] | null = null;
  let snapStationId: string | null = null;
  let hoverLineHit: { lineId: string; segIndex: number; closestPx: [number, number] } | null = null;
  let draggingStationId: string | null = null;
  let pointerStart: { x: number; y: number; button: number } | null = null;

  let dirtyRender = true;
  const markDirty = () => {
    dirtyRender = true;
  };

  const viewport = new ViewportEngine(
    enginesEl,
    initialRegion.centerWgs,
    initialRegion.zoom,
    'amap-dark',
    markDirty
  );

  const basemapSelect = document.getElementById('basemap-select') as HTMLSelectElement;
  const topBarEl = document.getElementById('top-bar')!;
  const updateHudOffset = () => {
    const h = topBarEl.getBoundingClientRect().height;
    document.documentElement.style.setProperty('--hud-top', `${Math.ceil(h + 20)}px`);
  };
  new ResizeObserver(updateHudOffset).observe(topBarEl);
  updateHudOffset();

  const syncCanvasSize = () => {
    renderer.resizeToHost(stageEl.clientWidth, stageEl.clientHeight);
    viewport.resize();
    markDirty();
  };
  syncCanvasSize();
  window.addEventListener('resize', syncCanvasSize);

  // ============== UI 刷新函数 ==============
  const renderCameraChips = () => {
    const container = document.getElementById('camera-chips')!;
    container.innerHTML = '';
    for (const cam of model.region.cameras) {
      const btn = document.createElement('button');
      btn.className = `cam-chip ${activeCameraId === cam.id ? 'active' : ''}`;
      btn.textContent = cam.label;
      btn.addEventListener('click', () => {
        activeCameraId = cam.id;
        viewport.flyTo(cam.centerWgs, cam.zoom);
        renderCameraChips();
      });
      container.appendChild(btn);
    }
  };

  const updateMetricsUI = () => {
    const m = model.computeMetrics();
    document.getElementById('m-len')!.textContent = `${m.totalLengthKm} km`;
    document.getElementById('m-sta')!.textContent = `${m.stationCount}(${m.interchangeCount})`;
    document.getElementById('m-riv')!.textContent = `${m.riverCrossings} 处`;
    document.getElementById('m-cov')!.textContent = `${m.coveragePct}%`;
    document.getElementById('m-rid')!.textContent = `${m.estimatedDailyRidershipWan}万`;
    document.getElementById('m-cost')!.textContent = `${m.estimatedCostBillion}亿`;
    (document.getElementById('btn-undo') as HTMLButtonElement).disabled = !model.canUndo();
    (document.getElementById('btn-redo') as HTMLButtonElement).disabled = !model.canRedo();
  };

  const updateLinesUI = () => {
    const listEl = document.getElementById('lines-list')!;
    document.getElementById('line-count')!.textContent = String(model.lines.length);
    listEl.innerHTML = '';

    for (const line of model.lines) {
      const card = document.createElement('div');
      card.className = `line-card ${model.activeLineId === line.id ? 'active' : ''}`;
      const lenKm = model.computeLineLengthKm(line).toFixed(1);
      const isExp = line.tier === 'express';

      card.innerHTML = `
        <div class="line-card-top">
          <span class="line-swatch" style="background:${line.color}" title="点击切换线路配色"></span>
          <span class="line-name" title="双击修改线路名">${line.name}${line.isLoop ? ' ⟳' : ''}</span>
          <button class="tier-pill ${line.tier}" data-act="tier" title="点击切换跨城快线(130km/h) / 市区地铁(58km/h)">${
            isExp ? '快线' : '地铁'
          }</button>
          <button class="mini-btn" data-act="vis" title="显示/隐藏线路">${
            line.visible ? ICONS.eye : ICONS.eyeOff
          }</button>
          <button class="mini-btn" data-act="del" style="color:#fda4af;" title="删除线路">✕</button>
        </div>
        <div class="line-meta">
          <span>${line.stationIds.length} 站 · ${lenKm} km</span>
          <span>列车 ${line.trainCount} 组 · ${line.speedKmh}km/h</span>
        </div>
        <div class="line-controls">
          <div style="display:flex;gap:3px;">
            <button class="mini-btn" data-act="train-dec">−车</button>
            <button class="mini-btn" data-act="train-inc">+车</button>
          </div>
          <button class="mini-btn" data-act="draw-on">${
            model.activeLineId === line.id ? '正在绘制…' : '继续延伸'
          }</button>
        </div>
      `;

      card.querySelector('.line-swatch')!.addEventListener('click', () => {
        const nextIdx = (LINE_PALETTE.indexOf(line.color) + 1) % LINE_PALETTE.length;
        model.setLineColor(line.id, LINE_PALETTE[nextIdx]);
        updateLinesUI();
        markDirty();
      });

      card.querySelector('.line-name')!.addEventListener('dblclick', () => {
        const nextName = window.prompt('输入新线路名称：', line.name);
        if (nextName && nextName.trim()) {
          model.renameLine(line.id, nextName);
          updateLinesUI();
          markDirty();
        }
      });

      card.querySelector('[data-act="tier"]')!.addEventListener('click', () => {
        model.toggleLineTier(line.id);
        refreshAllUI();
      });

      card.querySelector('[data-act="vis"]')!.addEventListener('click', () => {
        line.visible = !line.visible;
        updateLinesUI();
        markDirty();
      });

      card.querySelector('[data-act="del"]')!.addEventListener('click', () => {
        model.deleteLine(line.id);
        refreshAllUI();
      });

      card.querySelector('[data-act="train-dec"]')!.addEventListener('click', () => {
        model.setLineTrainCount(line.id, line.trainCount - 1);
        updateLinesUI();
        updateMetricsUI();
      });

      card.querySelector('[data-act="train-inc"]')!.addEventListener('click', () => {
        model.setLineTrainCount(line.id, line.trainCount + 1);
        updateLinesUI();
        updateMetricsUI();
      });

      card.querySelector('[data-act="draw-on"]')!.addEventListener('click', () => {
        if (line.isLoop) line.isLoop = false;
        model.activeLineId = model.activeLineId === line.id ? null : line.id;
        setToolMode('draw');
        updateLinesUI();
        markDirty();
      });

      listEl.appendChild(card);
    }
  };

  const updateInspectorUI = () => {
    const box = document.getElementById('station-inspector')!;
    const st = model.selectedStationId ? model.stations.get(model.selectedStationId) : null;
    if (!st) {
      box.style.display = 'none';
      return;
    }
    const lines = model.getLinesForStation(st.id);
    const gcj = wgs84ToGcj02(st.wgs);
    box.style.display = 'flex';
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <span style="font-size:11px;color:var(--text-dim);font-weight:700;">站点属性 · ${
          lines.length >= 2 ? '跨线换乘枢纽' : '普通站点'
        }</span>
        <button class="mini-btn" id="insp-close">✕</button>
      </div>
      <input class="inspector-input" id="insp-name" value="${st.name}" />
      <div class="line-badges">
        ${lines
          .map(
            (l) =>
              `<span class="line-badge" style="background:${l.color}">${l.name}</span>`
          )
          .join('')}
      </div>
      <div style="font-size:10.5px;color:var(--text-dim);line-height:1.45;font-variant-numeric:tabular-nums;">
        WGS84: ${st.wgs[0].toFixed(4)}, ${st.wgs[1].toFixed(4)}<br/>
        GCJ02: ${gcj[0].toFixed(4)}, ${gcj[1].toFixed(4)} · 候车 ${st.passengers.length} 组
      </div>
      <div style="display:flex;gap:5px;">
        <button class="mini-btn" style="flex:1;justify-content:center;padding:5px;" id="insp-start-exp">开跨城快线</button>
        <button class="mini-btn" style="flex:1;justify-content:center;padding:5px;" id="insp-start-metro">开市区地铁</button>
        <button class="mini-btn" style="color:#fda4af;padding:5px 8px;" id="insp-del">删站</button>
      </div>
    `;

    box.querySelector('#insp-close')!.addEventListener('click', () => {
      model.selectedStationId = null;
      updateInspectorUI();
      markDirty();
    });

    const input = box.querySelector('#insp-name') as HTMLInputElement;
    input.addEventListener('change', () => {
      model.renameStation(st.id, input.value);
      updateLinesUI();
      markDirty();
    });

    box.querySelector('#insp-start-exp')!.addEventListener('click', () => {
      const nl = model.createNewLine(undefined, undefined, 'express');
      nl.stationIds.push(st.id);
      setToolMode('draw');
      refreshAllUI();
    });

    box.querySelector('#insp-start-metro')!.addEventListener('click', () => {
      const nl = model.createNewLine(undefined, undefined, 'metro');
      nl.stationIds.push(st.id);
      setToolMode('draw');
      refreshAllUI();
    });

    box.querySelector('#insp-del')!.addEventListener('click', () => {
      model.deleteStation(st.id);
      refreshAllUI();
    });
  };

  const refreshAllUI = () => {
    updateMetricsUI();
    updateLinesUI();
    updateInspectorUI();
    markDirty();
  };

  const setToolMode = (mode: ToolMode) => {
    toolMode = mode;
    document.querySelectorAll<HTMLButtonElement>('.tool-btn[data-tool]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === mode);
    });
    const hints: Record<ToolMode, string> = {
      draw: '绘线模式：点击地图落站（靠近已有站自动磁吸换乘）· 拖拽平移地图 · 右键或 Esc 结束当前线路',
      select: '选择/插站模式：点击站点可改名/开跨城快线 · 点击轨道线段可在中间插入新站',
      move: '拖拽移站模式：按住任意站点拖拽调整位置，线路距离与跨河判定实时重算',
      delete: '删除模式：点击任意站点删除该站，或点击轨道段删除整条线路',
    };
    document.getElementById('hint-toast')!.textContent = hints[mode];
    stageEl.style.cursor = mode === 'move' ? 'grab' : mode === 'select' ? 'pointer' : 'crosshair';
    markDirty();
  };

  // ============== 地图点击 / 拖拽 / 磁吸交互 ==============
  const findNearestStationPx = (
    px: number,
    py: number,
    maxDistPx: number,
    excludeId?: string | null
  ): string | null => {
    let bestId: string | null = null;
    let bestD2 = maxDistPx * maxDistPx;
    for (const st of model.stations.values()) {
      if (excludeId && st.id === excludeId) continue;
      const [sx, sy] = viewport.project(st.wgs);
      const d2 = (sx - px) ** 2 + (sy - py) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = st.id;
      }
    }
    return bestId;
  };

  const findNearestLineSegment = (
    px: number,
    py: number,
    maxDistPx: number
  ): { lineId: string; segIndex: number; closestPx: [number, number] } | null => {
    let best: { lineId: string; segIndex: number; closestPx: [number, number] } | null = null;
    let bestD2 = maxDistPx * maxDistPx;
    for (const line of model.lines) {
      if (!line.visible) continue;
      for (let i = 0; i < line.stationIds.length - 1; i++) {
        const a = model.stations.get(line.stationIds[i]);
        const b = model.stations.get(line.stationIds[i + 1]);
        if (!a || !b) continue;
        const ap = viewport.project(a.wgs);
        const bp = viewport.project(b.wgs);
        const hit = pointToSegmentDistSq(px, py, ap[0], ap[1], bp[0], bp[1]);
        if (hit.distSq < bestD2) {
          bestD2 = hit.distSq;
          best = { lineId: line.id, segIndex: i, closestPx: hit.closest };
        }
      }
    }
    return best;
  };

  const getLocalXY = (e: MouseEvent | PointerEvent): [number, number] => {
    const rect = stageEl.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  stageEl.addEventListener(
    'pointerdown',
    (e) => {
      const [x, y] = getLocalXY(e);
      pointerStart = { x, y, button: e.button };

      if (e.button === 0 && (toolMode === 'move' || (toolMode === 'select' && e.altKey))) {
        const hitId = findNearestStationPx(x, y, 16);
        if (hitId) {
          draggingStationId = hitId;
          model.selectedStationId = hitId;
          model.snapshotUndo();
          viewport.setDragEnabled(false);
          stageEl.style.cursor = 'grabbing';
          e.stopPropagation();
          e.preventDefault();
          updateInspectorUI();
          markDirty();
        }
      }
    },
    { capture: true }
  );

  stageEl.addEventListener(
    'pointermove',
    (e) => {
      const [x, y] = getLocalXY(e);
      hoverPx = [x, y];
      hoverWgs = viewport.unproject(x, y);

      if (draggingStationId) {
        model.moveStation(draggingStationId, hoverWgs);
        updateMetricsUI();
        markDirty();
        e.stopPropagation();
        return;
      }

      if (toolMode === 'draw') {
        const activeLine = model.getActiveLine();
        const lastId = activeLine?.stationIds[activeLine.stationIds.length - 1] ?? null;
        snapStationId = findNearestStationPx(x, y, 22, lastId);
        hoverLineHit = null;
      } else if (toolMode === 'select') {
        snapStationId = null;
        const hitSt = findNearestStationPx(x, y, 15);
        hoverLineHit = hitSt ? null : findNearestLineSegment(x, y, 10);
      } else {
        snapStationId = null;
        hoverLineHit = null;
      }
      markDirty();
    },
    { capture: true }
  );

  stageEl.addEventListener(
    'pointerup',
    (e) => {
      const [x, y] = getLocalXY(e);
      if (draggingStationId) {
        draggingStationId = null;
        viewport.setDragEnabled(true);
        stageEl.style.cursor = toolMode === 'move' ? 'grab' : 'pointer';
        e.stopPropagation();
        refreshAllUI();
        return;
      }

      if (!pointerStart) return;
      const moved = Math.hypot(x - pointerStart.x, y - pointerStart.y);
      const btn = pointerStart.button;
      pointerStart = null;
      if (moved > 6) return;

      if (btn === 2) {
        if (toolMode === 'draw' && model.activeLineId) {
          model.activeLineId = null;
          refreshAllUI();
        }
        return;
      }

      if (btn !== 0) return;
      const wgs = viewport.unproject(x, y);

      if (toolMode === 'draw') {
        const activeLine = model.getActiveLine();
        const lastId = activeLine?.stationIds[activeLine.stationIds.length - 1] ?? null;
        const snapId = findNearestStationPx(x, y, 22, lastId);
        model.addOrSnapStationToActiveLine(wgs, snapId);
        refreshAllUI();
      } else if (toolMode === 'select') {
        const hitSt = findNearestStationPx(x, y, 16);
        if (hitSt) {
          model.selectedStationId = hitSt;
          refreshAllUI();
        } else {
          const segHit = findNearestLineSegment(x, y, 11);
          if (segHit) {
            const segWgs = viewport.unproject(segHit.closestPx[0], segHit.closestPx[1]);
            model.insertStationOnSegment(segHit.lineId, segHit.segIndex, segWgs);
            refreshAllUI();
          } else {
            model.selectedStationId = null;
            refreshAllUI();
          }
        }
      } else if (toolMode === 'move') {
        const hitSt = findNearestStationPx(x, y, 16);
        model.selectedStationId = hitSt;
        refreshAllUI();
      } else if (toolMode === 'delete') {
        const hitSt = findNearestStationPx(x, y, 16);
        if (hitSt) {
          model.deleteStation(hitSt);
          refreshAllUI();
        } else {
          const segHit = findNearestLineSegment(x, y, 11);
          if (segHit) {
            model.deleteLine(segHit.lineId);
            refreshAllUI();
          }
        }
      }
    },
    { capture: true }
  );

  stageEl.addEventListener('contextmenu', (e) => e.preventDefault());
  stageEl.addEventListener('pointerleave', () => {
    hoverPx = null;
    hoverWgs = null;
    snapStationId = null;
    hoverLineHit = null;
    markDirty();
  });

  // ============== 顶部与侧边栏事件 ==============
  const switchRegion = async (nextRegion: RegionId, loadPreset = true) => {
    currentRegionId = nextRegion;
    activeCameraId = 'overview';
    document
      .querySelectorAll<HTMLButtonElement>('#region-switch .seg-btn')
      .forEach((b) => b.classList.toggle('active', b.dataset.region === nextRegion));
    const ds = await loadRegionDataset(nextRegion);
    applyRegionAccent(ds.accentColor);
    model.setRegion(ds, loadPreset);
    document.getElementById('drawer-region-title')!.textContent = ds.name;
    document.getElementById('drawer-region-sub')!.textContent = ds.subtitle;
    viewport.setView(ds.centerWgs, ds.zoom);
    renderCameraChips();
    refreshAllUI();
  };

  document.querySelectorAll<HTMLButtonElement>('#region-switch .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.region as RegionId;
      if (next !== currentRegionId) {
        void switchRegion(next, true);
      }
    });
  });

  document.getElementById('btn-load-preset')!.addEventListener('click', () => {
    model.loadPresetNetwork(true);
    refreshAllUI();
  });

  document.getElementById('btn-clear-all')!.addEventListener('click', () => {
    model.clearAll();
    model.createNewLine('跨城S1', undefined, 'express');
    setToolMode('draw');
    refreshAllUI();
  });

  basemapSelect.addEventListener('change', () => {
    viewport.setStyle(basemapSelect.value as BasemapStyle);
    markDirty();
  });

  const labelsBtn = document.getElementById('btn-basemap-labels')!;
  labelsBtn.addEventListener('click', () => {
    const next = !viewport.getBasemapLabelsEnabled();
    viewport.setBasemapLabels(next);
    labelsBtn.textContent = `注记: ${next ? '开' : '关'}`;
  });

  document.querySelectorAll<HTMLButtonElement>('#geom-switch .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      model.lineGeometryMode = btn.dataset.geom as LineGeometryMode;
      document
        .querySelectorAll<HTMLButtonElement>('#geom-switch .seg-btn')
        .forEach((b) => b.classList.toggle('active', b === btn));
      markDirty();
    });
  });

  document
    .querySelectorAll<HTMLButtonElement>('.chip-toggle[data-layer]')
    .forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.layer as keyof typeof layerFlags;
        layerFlags[key] = !layerFlags[key];
        btn.classList.toggle('on', layerFlags[key]);
        markDirty();
      });
    });

  document.getElementById('btn-fit-region')!.addEventListener('click', () => {
    activeCameraId = 'overview';
    viewport.flyTo(model.region.centerWgs, model.region.zoom);
    renderCameraChips();
  });

  document.getElementById('btn-new-express')!.addEventListener('click', () => {
    model.createNewLine(undefined, undefined, 'express');
    setToolMode('draw');
    refreshAllUI();
  });

  document.getElementById('btn-new-metro')!.addEventListener('click', () => {
    model.createNewLine(undefined, undefined, 'metro');
    setToolMode('draw');
    refreshAllUI();
  });

  document.getElementById('btn-collapse-drawer')!.addEventListener('click', () => {
    document.getElementById('left-drawer')!.classList.add('collapsed');
  });
  document.getElementById('btn-expand-drawer')!.addEventListener('click', () => {
    document.getElementById('left-drawer')!.classList.remove('collapsed');
  });

  document.getElementById('btn-zoom-in')!.addEventListener('click', () => viewport.zoomBy(0.75));
  document.getElementById('btn-zoom-out')!.addEventListener('click', () => viewport.zoomBy(-0.75));

  document.querySelectorAll<HTMLButtonElement>('.tool-btn[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => setToolMode(btn.dataset.tool as ToolMode));
  });

  document.getElementById('btn-undo')!.addEventListener('click', () => {
    if (model.undo()) refreshAllUI();
  });
  document.getElementById('btn-redo')!.addEventListener('click', () => {
    if (model.redo()) refreshAllUI();
  });

  const playBtn = document.getElementById('btn-play-pause')!;
  const syncPlayBtn = () => {
    playBtn.innerHTML = model.isPaused
      ? `${ICONS.play}<span>暂停</span>`
      : `${ICONS.pause}<span>${model.simSpeed}x</span>`;
  };
  playBtn.addEventListener('click', () => {
    model.isPaused = !model.isPaused;
    syncPlayBtn();
  });
  document.getElementById('btn-speed-cycle')!.addEventListener('click', () => {
    const speeds = [1, 2, 4];
    const next = speeds[(speeds.indexOf(model.simSpeed) + 1) % speeds.length];
    model.simSpeed = next;
    model.isPaused = false;
    syncPlayBtn();
  });

  // 导出 & 导入
  const downloadFile = (filename: string, urlOrBlob: string | Blob) => {
    const a = document.createElement('a');
    a.download = filename;
    if (typeof urlOrBlob === 'string') {
      a.href = urlOrBlob;
      a.click();
    } else {
      const url = URL.createObjectURL(urlOrBlob);
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  const buildRenderOpts = (): RenderOptions => ({
    showCatchment: layerFlags.catchment,
    showLandmarks: layerFlags.landmarks,
    showRivers: layerFlags.rivers,
    showLabels: layerFlags.labels,
    showPassengers: layerFlags.passengers,
    toolMode,
    hoverPx,
    hoverWgs,
    snapStationId,
    hoverLineHit,
  });

  document.getElementById('btn-export-png')!.addEventListener('click', () => {
    const dataUrl = renderer.exportPngPoster(model, viewport, buildRenderOpts());
    downloadFile(`${model.region.id}-metro-map.png`, dataUrl);
  });

  document.getElementById('btn-export-json')!.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(model.exportState(), null, 2)], {
      type: 'application/json',
    });
    downloadFile(`${model.region.id}-metro-project.json`, blob);
  });

  document.getElementById('btn-export-geojson')!.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(model.exportGeoJson(), null, 2)], {
      type: 'application/geo+json',
    });
    downloadFile(`${model.region.id}-metro.geojson`, blob);
  });

  document.getElementById('input-import-json')!.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as SavedSandboxState;
      if (parsed.regionId && parsed.regionId !== currentRegionId) {
        await switchRegion(parsed.regionId, false);
      }
      model.importState(parsed, true);
      refreshAllUI();
    } catch (err) {
      alert(`导入存档失败：${(err as Error).message}`);
    }
  });

  // 全局快捷键
  window.addEventListener('keydown', (e) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
      return;
    }
    if (e.key === '1') setToolMode('draw');
    else if (e.key === '2') setToolMode('select');
    else if (e.key === '3') setToolMode('move');
    else if (e.key === '4') setToolMode('delete');
    else if (e.key === 'Escape') {
      if (model.activeLineId) {
        model.activeLineId = null;
        refreshAllUI();
      } else if (model.selectedStationId) {
        model.selectedStationId = null;
        refreshAllUI();
      }
    } else if (e.key === ' ') {
      e.preventDefault();
      model.isPaused = !model.isPaused;
      syncPlayBtn();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (model.undo()) refreshAllUI();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      if (model.redo()) refreshAllUI();
    }
  });

  // ============== 初始化与 60fps 主循环 ==============
  renderCameraChips();
  refreshAllUI();
  let lastTime = performance.now();
  const loop = (now: number) => {
    const dt = (now - lastTime) / 1000;
    lastTime = now;

    if (!model.isPaused && model.trains.length > 0) {
      model.stepSimulation(dt);
      dirtyRender = true;
    }

    if (dirtyRender) {
      dirtyRender = false;
      renderer.render(model, viewport, buildRenderOpts());
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

bootstrap().catch((err) => {
  console.error('Failed to start MetroCanvas:', err);
});
