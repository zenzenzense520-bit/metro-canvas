import { detectRiverCrossings, distanceMeters } from '../geo/coord';
import { ViewportEngine } from '../map/ViewportEngine';
import type { MetroSandboxModel } from '../sim/metroSim';
import type { MetroLine, Station, ToolMode } from '../types';
import {
  buildOffsetControlPoints,
  edgeKey,
  sampleAlongPolyline,
  sampleLinePath,
  type Pt,
} from './metroGeometry';

export interface RenderOptions {
  showCatchment: boolean;
  showLandmarks: boolean;
  showRivers: boolean;
  showLabels: boolean;
  showPassengers: boolean;
  toolMode: ToolMode;
  hoverPx: Pt | null;
  hoverWgs: [number, number] | null;
  snapStationId: string | null;
  hoverLineHit: { lineId: string; segIndex: number; closestPx: Pt } | null;
}

interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export class MetroCanvasRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cachedLinePaths: Map<string, Pt[]> = new Map();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D context unavailable');
    this.ctx = context;
  }

  public getCachedLinePath(lineId: string): Pt[] | undefined {
    return this.cachedLinePaths.get(lineId);
  }

  public resizeToHost(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(width * dpr));
    this.canvas.height = Math.max(1, Math.floor(height * dpr));
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public render(
    model: MetroSandboxModel,
    viewport: ViewportEngine,
    opts: RenderOptions
  ): void {
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    const ctx = this.ctx;
    const isLight = viewport.isLightBackground();
    const zoom = viewport.getZoom();

    ctx.clearRect(0, 0, width, height);

    // 1. 小比例尺都市圈片区标识（如 北京 / 北三县 / 廊坊 / 天津）
    if (zoom <= 11.4) {
      this.drawCityZoneBadges(ctx, model, viewport, isLight);
    }

    // 2. 水系/海域高亮层
    if (opts.showRivers) {
      this.drawRivers(ctx, model, viewport, isLight, false);
    }

    // 3. 辐射覆盖圈（小比例尺下展示 2km 都市圈辐射，放大后展示 800m 步行圈）
    if (opts.showCatchment) {
      this.drawCatchmentZones(ctx, model, viewport, isLight);
    }

    // 4. 城市热点光点（文字留在步骤 9 统一做避让）
    if (opts.showLandmarks) {
      this.drawLandmarkDots(ctx, model, viewport);
    }

    // 5. 计算并线偏移并渲染所有地铁与跨城快线
    this.cachedLinePaths.clear();
    const edgeLines = this.collectSharedEdges(model.lines);
    const zoomScale = Math.max(0.62, Math.min(1.4, (zoom - 7.8) * 0.22));
    const baseLineWidth = Math.max(3.8, 5.8 * zoomScale);

    // 先画普通市区地铁，再画跨城快线置顶呈现骨架感
    const sortedLines = [...model.lines].sort((a, b) =>
      a.tier === b.tier ? 0 : a.tier === 'express' ? 1 : -1
    );

    for (const line of sortedLines) {
      if (!line.visible || line.stationIds.length < 2) continue;
      const lw = line.tier === 'express' ? baseLineWidth * 1.18 : baseLineWidth * 0.92;
      const pts = this.computeOffsetPtsForLine(line, model, viewport, edgeLines, baseLineWidth);
      if (pts.length < 2) continue;
      const sampled = sampleLinePath(pts, model.lineGeometryMode, line.isLoop);
      this.cachedLinePaths.set(line.id, sampled);
      this.drawMetroTrack(ctx, sampled, line, lw, isLight, model.activeLineId === line.id);
    }

    // 6. 绘制鼠标实时预览线与跨河 / 距离 / 磁吸提示
    if (opts.toolMode === 'draw' && opts.hoverPx && opts.hoverWgs) {
      this.drawDrawingPreview(ctx, model, viewport, opts, baseLineWidth, isLight);
    } else if (opts.toolMode === 'select' && opts.hoverLineHit) {
      const [hx, hy] = opts.hoverLineHit.closestPx;
      ctx.save();
      ctx.beginPath();
      ctx.arc(hx, hy, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#38bdf8';
      ctx.stroke();
      ctx.restore();
    }

    // 7. 绘制运行中的轻量列车
    this.drawTrains(ctx, model, baseLineWidth, isLight);

    // 8. 绘制站点、换乘胶囊与候车小图形
    this.drawStations(ctx, model, viewport, opts, zoomScale, isLight);

    // 9. 智能避让站点 + 热点标签
    const placed: LabelBox[] = [];
    if (opts.showLabels) {
      this.drawStationLabels(ctx, model, viewport, zoomScale, isLight, placed);
    }
    if (opts.showLandmarks) {
      this.drawLandmarkLabels(ctx, model, viewport, isLight, placed);
    }
  }

  private drawCityZoneBadges(
    ctx: CanvasRenderingContext2D,
    model: MetroSandboxModel,
    viewport: ViewportEngine,
    isLight: boolean
  ): void {
    const zoom = viewport.getZoom();
    const fade = Math.max(0.15, Math.min(0.85, (11.6 - zoom) / 2.0));
    ctx.save();
    ctx.textAlign = 'center';
    for (const z of model.region.cityZones) {
      const [x, y] = viewport.project(z.wgs);
      const size = z.major ? 22 : 14;
      ctx.font = `800 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.fillStyle = isLight
        ? `rgba(15, 23, 42, ${0.14 * fade})`
        : `rgba(226, 232, 240, ${0.15 * fade})`;
      ctx.fillText(z.name, x, y - 16);
      if (z.sublabel) {
        ctx.font = '600 9.5px "Inter", "PingFang SC", sans-serif';
        ctx.fillStyle = isLight
          ? `rgba(15, 23, 42, ${0.18 * fade})`
          : `rgba(148, 163, 184, ${0.22 * fade})`;
        ctx.fillText(z.sublabel, x, y - 3);
      }
    }
    ctx.restore();
  }

  private drawRivers(
    ctx: CanvasRenderingContext2D,
    model: MetroSandboxModel,
    viewport: ViewportEngine,
    isLight: boolean,
    isPoster: boolean
  ): void {
    const zoom = viewport.getZoom();
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of model.region.rivers) {
      if (r.wgs.length < 2) continue;
      ctx.beginPath();
      r.wgs.forEach((coord, idx) => {
        const [x, y] = viewport.project(coord);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      const w = r.isMajor ? (isPoster ? 11 : Math.max(4, (zoom - 7.5) * 1.9)) : 3;
      ctx.lineWidth = w;
      ctx.strokeStyle = isPoster
        ? isLight
          ? 'rgba(56, 189, 248, 0.32)'
          : 'rgba(14, 165, 233, 0.25)'
        : 'rgba(56, 189, 248, 0.36)';
      ctx.stroke();

      if (r.isMajor && r.name && zoom >= 9.6) {
        const mid = r.wgs[Math.floor(r.wgs.length / 2)];
        const [mx, my] = viewport.project(mid);
        ctx.font = '600 10.5px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = isLight ? 'rgba(2, 132, 199, 0.72)' : 'rgba(125, 211, 252, 0.65)';
        ctx.fillText(r.name, mx + 6, my - 4);
      }
    }
    ctx.restore();
  }

  private drawCatchmentZones(
    ctx: CanvasRenderingContext2D,
    model: MetroSandboxModel,
    viewport: ViewportEngine,
    isLight: boolean
  ): void {
    const mpp = viewport.metersPerPixel();
    const radiusMeters = viewport.getZoom() < 10.8 ? 2200 : 900;
    const radiusPx = radiusMeters / Math.max(1, mpp);
    if (radiusPx < 4) return;
    ctx.save();
    for (const st of model.stations.values()) {
      const [x, y] = viewport.project(st.wgs);
      const grad = ctx.createRadialGradient(x, y, radiusPx * 0.15, x, y, radiusPx);
      if (isLight) {
        grad.addColorStop(0, 'rgba(14, 165, 233, 0.14)');
        grad.addColorStop(1, 'rgba(14, 165, 233, 0.01)');
      } else {
        grad.addColorStop(0, 'rgba(56, 189, 248, 0.18)');
        grad.addColorStop(1, 'rgba(56, 189, 248, 0.01)');
      }
      ctx.beginPath();
      ctx.arc(x, y, radiusPx, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = isLight ? 'rgba(2, 132, 199, 0.25)' : 'rgba(56, 189, 248, 0.25)';
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawLandmarkDots(
    ctx: CanvasRenderingContext2D,
    model: MetroSandboxModel,
    viewport: ViewportEngine
  ): void {
    ctx.save();
    for (const lm of model.region.landmarks) {
      const [x, y] = viewport.project(lm.wgs);
      const color =
        lm.kind === 'hub'
          ? '#f43f5e'
          : lm.kind === 'biz'
          ? '#f59e0b'
          : lm.kind === 'edu'
          ? '#10b981'
          : '#38bdf8';

      const r = lm.kind === 'hub' ? 4.8 : 3.5;
      ctx.beginPath();
      ctx.arc(x, y, r + 4, 0, Math.PI * 2);
      ctx.fillStyle = `${color}28`;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.restore();
  }

  private drawLandmarkLabels(
    ctx: CanvasRenderingContext2D,
    model: MetroSandboxModel,
    viewport: ViewportEngine,
    isLight: boolean,
    placed: LabelBox[]
  ): void {
    const zoom = viewport.getZoom();
    const stations = Array.from(model.stations.values());
    ctx.save();
    ctx.font = '500 10.5px "PingFang SC", "Microsoft YaHei", sans-serif';

    for (const lm of model.region.landmarks) {
      if (zoom < 10.4 && lm.kind !== 'hub') continue;
      const nearStation = stations.some((st) => distanceMeters(st.wgs, lm.wgs) < 1200);
      if (nearStation) continue;

      const [x, y] = viewport.project(lm.wgs);
      const lx = x + 8;
      const ly = y + 3.5;
      const textW = ctx.measureText(lm.name).width;
      const box: LabelBox = { x1: lx - 2, y1: ly - 11, x2: lx + textW + 4, y2: ly + 4 };
      const collides = placed.some(
        (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
      );
      if (collides) continue;
      placed.push(box);

      ctx.lineWidth = 3;
      ctx.strokeStyle = isLight ? 'rgba(255,255,255,0.88)' : 'rgba(9,14,26,0.9)';
      ctx.strokeText(lm.name, lx, ly);
      ctx.fillStyle = isLight ? 'rgba(51,65,85,0.85)' : 'rgba(148,163,184,0.88)';
      ctx.fillText(lm.name, lx, ly);
    }
    ctx.restore();
  }

  private collectSharedEdges(lines: MetroLine[]): Map<string, string[]> {
    const map = new Map<string, string[]>();
    for (const line of lines) {
      if (!line.visible) continue;
      for (let i = 0; i < line.stationIds.length - 1; i++) {
        const key = edgeKey(line.stationIds[i], line.stationIds[i + 1]);
        const list = map.get(key) ?? [];
        if (!list.includes(line.id)) list.push(line.id);
        map.set(key, list);
      }
    }
    return map;
  }

  private computeOffsetPtsForLine(
    line: MetroLine,
    model: MetroSandboxModel,
    viewport: ViewportEngine,
    edgeLines: Map<string, string[]>,
    lineWidth: number
  ): Pt[] {
    const rawPts: Pt[] = [];
    const offsets: number[] = [];
    const gap = lineWidth * 0.95;

    for (let i = 0; i < line.stationIds.length; i++) {
      const st = model.stations.get(line.stationIds[i]);
      if (!st) continue;
      rawPts.push(viewport.project(st.wgs));

      let offSum = 0;
      let offCount = 0;
      if (i > 0) {
        const k = edgeKey(line.stationIds[i - 1], line.stationIds[i]);
        const group = edgeLines.get(k);
        if (group && group.length > 1) {
          const rank = group.indexOf(line.id);
          offSum += (rank - (group.length - 1) / 2) * gap;
          offCount++;
        }
      }
      if (i < line.stationIds.length - 1) {
        const k = edgeKey(line.stationIds[i], line.stationIds[i + 1]);
        const group = edgeLines.get(k);
        if (group && group.length > 1) {
          const rank = group.indexOf(line.id);
          offSum += (rank - (group.length - 1) / 2) * gap;
          offCount++;
        }
      }
      offsets.push(offCount > 0 ? offSum / offCount : 0);
    }

    return buildOffsetControlPoints(rawPts, offsets);
  }

  private drawMetroTrack(
    ctx: CanvasRenderingContext2D,
    pts: Pt[],
    line: MetroLine,
    lineWidth: number,
    isLight: boolean,
    isActive: boolean
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0], pts[i][1]);
      }
    };

    // 霓虹外光晕
    if (!isLight || isActive) {
      trace();
      ctx.lineWidth = lineWidth + (isActive ? 9 : line.tier === 'express' ? 6 : 4);
      ctx.strokeStyle = isActive
        ? `${line.color}60`
        : line.tier === 'express'
        ? `${line.color}36`
        : `${line.color}24`;
      ctx.stroke();
    }

    // 外衬边
    trace();
    ctx.lineWidth = lineWidth + 2.4;
    ctx.strokeStyle = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(7,11,22,0.92)';
    ctx.stroke();

    // 轨道核心色线
    trace();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = line.color;
    ctx.stroke();

    // 跨城/市域快线专属中轴虚线纹理，一眼区分市区地铁与跨城大动脉
    if (line.tier === 'express') {
      trace();
      ctx.lineWidth = Math.max(1.2, lineWidth * 0.24);
      ctx.setLineDash([7, 7]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  private drawDrawingPreview(
    ctx: CanvasRenderingContext2D,
    model: MetroSandboxModel,
    viewport: ViewportEngine,
    opts: RenderOptions,
    lineWidth: number,
    isLight: boolean
  ): void {
    if (!opts.hoverPx || !opts.hoverWgs) return;
    const activeLine = model.getActiveLine();
    const targetPx =
      opts.snapStationId && model.stations.has(opts.snapStationId)
        ? viewport.project(model.stations.get(opts.snapStationId)!.wgs)
        : opts.hoverPx;
    const targetWgs =
      opts.snapStationId && model.stations.has(opts.snapStationId)
        ? model.stations.get(opts.snapStationId)!.wgs
        : opts.hoverWgs;

    ctx.save();
    if (opts.snapStationId) {
      ctx.beginPath();
      ctx.arc(targetPx[0], targetPx[1], 16, 0, Math.PI * 2);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (activeLine && activeLine.stationIds.length > 0) {
      const lastSt = model.stations.get(
        activeLine.stationIds[activeLine.stationIds.length - 1]
      );
      if (lastSt) {
        const lastPx = viewport.project(lastSt.wgs);
        const previewPath = sampleLinePath(
          [lastPx, targetPx],
          model.lineGeometryMode,
          false
        );
        ctx.beginPath();
        ctx.moveTo(previewPath[0][0], previewPath[0][1]);
        for (let i = 1; i < previewPath.length; i++) {
          ctx.lineTo(previewPath[i][0], previewPath[i][1]);
        }
        ctx.lineWidth = lineWidth;
        ctx.lineCap = 'round';
        ctx.setLineDash([8, 8]);
        ctx.strokeStyle = activeLine.color;
        ctx.globalAlpha = 0.82;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.setLineDash([]);

        const segKm = distanceMeters(lastSt.wgs, targetWgs) / 1000;
        const rivers = detectRiverCrossings(lastSt.wgs, targetWgs, model.region.rivers);
        const snapSt = opts.snapStationId ? model.stations.get(opts.snapStationId) : null;
        const parts = [`${segKm.toFixed(1)} km`];
        if (rivers.length > 0) parts.push(`跨${rivers[0]} (盾构加价)`);
        if (snapSt) {
          parts.push(
            activeLine.stationIds[0] === snapSt.id && activeLine.stationIds.length >= 3
              ? `闭合环线: ${snapSt.name}`
              : `换乘: ${snapSt.name}`
          );
        }
        this.drawFloatingBadge(
          ctx,
          targetPx[0] + 16,
          targetPx[1] - 26,
          parts.join(' · '),
          rivers.length > 0 ? '#fbbf24' : '#38bdf8',
          isLight
        );
      }
    } else {
      ctx.beginPath();
      ctx.arc(targetPx[0], targetPx[1], 6.5, 0, Math.PI * 2);
      ctx.fillStyle = activeLine?.color ?? '#38bdf8';
      ctx.globalAlpha = 0.8;
      ctx.fill();
      ctx.globalAlpha = 1;
      const hint = opts.snapStationId
        ? `从换乘站「${model.stations.get(opts.snapStationId)?.name}」起步`
        : `点击设起点（${model.suggestStationName(targetWgs)}）`;
      this.drawFloatingBadge(ctx, targetPx[0] + 14, targetPx[1] - 24, hint, '#38bdf8', isLight);
    }
    ctx.restore();
  }

  private drawFloatingBadge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    accent: string,
    isLight: boolean
  ): void {
    ctx.font = '600 11.5px "PingFang SC", "Microsoft YaHei", sans-serif';
    const padX = 9;
    const w = ctx.measureText(text).width + padX * 2;
    const h = 23;
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.9)' : 'rgba(9, 14, 26, 0.94)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 7);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(text, x + padX, y + 15.5);
  }

  private drawTrains(
    ctx: CanvasRenderingContext2D,
    model: MetroSandboxModel,
    lineWidth: number,
    isLight: boolean
  ): void {
    const lineMap = new Map(model.lines.map((l) => [l.id, l]));
    ctx.save();
    for (const train of model.trains) {
      const line = lineMap.get(train.lineId);
      if (!line || !line.visible) continue;
      const path = this.cachedLinePaths.get(line.id);
      if (!path || path.length < 2) continue;

      const { pos, angle } = sampleAlongPolyline(path, train.progress);
      const drawAngle = train.direction > 0 ? angle : angle + Math.PI;
      const isExp = line.tier === 'express';
      const len = Math.max(isExp ? 17 : 13, lineWidth * (isExp ? 3.2 : 2.6));
      const wid = Math.max(6, lineWidth * (isExp ? 1.25 : 1.05));

      ctx.save();
      ctx.translate(pos[0], pos[1]);
      ctx.rotate(drawAngle);

      // 车头灯光锥
      const beam = ctx.createLinearGradient(len / 2, 0, len / 2 + 13, 0);
      beam.addColorStop(0, isExp ? 'rgba(125, 211, 252, 0.6)' : 'rgba(255, 250, 220, 0.45)');
      beam.addColorStop(1, 'rgba(255, 250, 220, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(len / 2, -wid * 0.42);
      ctx.lineTo(len / 2 + 13, -wid);
      ctx.lineTo(len / 2 + 13, wid);
      ctx.lineTo(len / 2, wid * 0.42);
      ctx.closePath();
      ctx.fill();

      // 列车车体
      ctx.beginPath();
      ctx.roundRect(-len / 2, -wid / 2, len, wid, wid / 2);
      ctx.fillStyle = isLight ? '#0f172a' : '#f8fafc';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = line.color;
      ctx.stroke();

      ctx.fillStyle = line.color;
      ctx.beginPath();
      ctx.roundRect(-len * 0.34, -wid * 0.25, len * 0.68, wid * 0.5, 2);
      ctx.fill();

      ctx.restore();
    }
    ctx.restore();
  }

  private drawStations(
    ctx: CanvasRenderingContext2D,
    model: MetroSandboxModel,
    viewport: ViewportEngine,
    opts: RenderOptions,
    zoomScale: number,
    isLight: boolean
  ): void {
    const zoom = viewport.getZoom();
    ctx.save();
    for (const st of model.stations.values()) {
      const [x, y] = viewport.project(st.wgs);
      const lines = model.getLinesForStation(st.id);
      const isInterchange = lines.length >= 2;
      const isSelected = model.selectedStationId === st.id;
      const isSnapTarget = opts.snapStationId === st.id;

      const r = (isInterchange ? 6.8 : 4.5) * Math.max(0.75, zoomScale * 0.95);

      if (isSelected) {
        ctx.beginPath();
        ctx.arc(x, y, r + 6, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.26)';
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#38bdf8';
        ctx.stroke();
      }

      if (isInterchange) {
        const pillW = r * 2 + Math.min(2, lines.length - 1) * 3.8;
        ctx.beginPath();
        ctx.roundRect(x - pillW / 2 - 2, y - r - 2, pillW + 4, r * 2 + 4, r + 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = isSnapTarget ? '#38bdf8' : '#0f172a';
        ctx.stroke();

        const dotSpan = Math.min(9.5, (lines.length - 1) * 5);
        lines.slice(0, 4).forEach((ln, idx) => {
          const dx =
            lines.length === 1
              ? 0
              : -dotSpan / 2 + (idx * dotSpan) / (Math.min(4, lines.length) - 1);
          ctx.beginPath();
          ctx.arc(x + dx, y, 2.3, 0, Math.PI * 2);
          ctx.fillStyle = ln.color;
          ctx.fill();
        });
      } else {
        const lineColor = lines[0]?.color ?? '#94a3b8';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = isLight ? '#ffffff' : '#090e1a';
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = isSnapTarget ? '#38bdf8' : lineColor;
        ctx.stroke();
      }

      if (opts.showPassengers && zoom >= 10.6 && st.passengers.length > 0) {
        this.drawWaitingTokens(ctx, x, y, r, st, isLight);
      }
    }
    ctx.restore();
  }

  private drawWaitingTokens(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    stationR: number,
    st: Station,
    isLight: boolean
  ): void {
    const tokens = st.passengers.slice(0, 6);
    const startX = cx + stationR + 4.5;
    const startY = cy - stationR - 4.5;
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(226, 232, 240, 0.85)';

    tokens.forEach((shape, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const px = startX + col * 6;
      const py = startY - row * 6;
      const s = 2.1;
      ctx.beginPath();
      if (shape === 'circle') {
        ctx.arc(px, py, s, 0, Math.PI * 2);
      } else if (shape === 'square') {
        ctx.rect(px - s, py - s, s * 2, s * 2);
      } else if (shape === 'triangle') {
        ctx.moveTo(px, py - s * 1.15);
        ctx.lineTo(px + s * 1.1, py + s);
        ctx.lineTo(px - s * 1.1, py + s);
        ctx.closePath();
      } else {
        ctx.moveTo(px, py - s * 1.2);
        ctx.lineTo(px + s * 1.1, py);
        ctx.lineTo(px, py + s * 1.2);
        ctx.lineTo(px - s * 1.1, py);
        ctx.closePath();
      }
      ctx.fill();
    });
  }

  private drawStationLabels(
    ctx: CanvasRenderingContext2D,
    model: MetroSandboxModel,
    viewport: ViewportEngine,
    zoomScale: number,
    isLight: boolean,
    placed: LabelBox[] = []
  ): void {
    const zoom = viewport.getZoom();
    const stations = Array.from(model.stations.values());

    stations.sort((a, b) => {
      const aScore =
        (model.selectedStationId === a.id ? 100 : 0) +
        model.getLinesForStation(a.id).length * 12 +
        (a.isMajorHub ? 8 : 0);
      const bScore =
        (model.selectedStationId === b.id ? 100 : 0) +
        model.getLinesForStation(b.id).length * 12 +
        (b.isMajorHub ? 8 : 0);
      return bScore - aScore;
    });

    ctx.save();
    const fontSize = Math.round(10 + zoomScale * 1.4);
    ctx.font = `600 ${fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`;

    for (const st of stations) {
      const lines = model.getLinesForStation(st.id);
      const isInterchange = lines.length >= 2;
      const isImportant = isInterchange || st.isMajorHub || model.selectedStationId === st.id;
      const onExpress = lines.some((l) => l.tier === 'express');

      // 小比例尺全览时只标出换乘站、重要枢纽和快线大站，避免拥挤
      if (zoom < 9.9 && !isImportant && !onExpress) continue;

      const [sx, sy] = viewport.project(st.wgs);
      const textW = ctx.measureText(st.name).width;
      const textH = fontSize + 4;
      const lx = sx + 9;
      const ly = sy + 4;
      const box: LabelBox = {
        x1: lx - 5,
        y1: ly - textH,
        x2: lx + textW + 8,
        y2: ly + 6,
      };

      const collides = placed.some(
        (b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
      );
      if (collides && model.selectedStationId !== st.id) continue;
      placed.push(box);

      ctx.lineWidth = 3.5;
      ctx.strokeStyle = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(7,11,22,0.94)';
      ctx.strokeText(st.name, lx, ly);
      ctx.fillStyle = isImportant
        ? isLight
          ? '#0f172a'
          : '#f8fafc'
        : isLight
        ? '#334155'
        : '#cbd5e1';
      ctx.fillText(st.name, lx, ly);
    }
    ctx.restore();
  }

  /** 一键导出高分辨率都市圈轨网规划海报 PNG */
  public exportPngPoster(
    model: MetroSandboxModel,
    viewport: ViewportEngine,
    opts: RenderOptions
  ): string {
    const w = this.canvas.clientWidth || 1280;
    const h = this.canvas.clientHeight || 800;
    const scale = 2;
    const off = document.createElement('canvas');
    off.width = w * scale;
    off.height = h * scale;
    const ctx = off.getContext('2d')!;
    ctx.scale(scale, scale);

    const isLight = viewport.isLightBackground();
    ctx.fillStyle = isLight ? '#f4f6fa' : '#070c17';
    ctx.fillRect(0, 0, w, h);

    this.drawCityZoneBadges(ctx, model, viewport, isLight);
    this.drawRivers(ctx, model, viewport, isLight, true);

    const edgeLines = this.collectSharedEdges(model.lines);
    const zoomScale = Math.max(0.68, Math.min(1.35, (viewport.getZoom() - 7.8) * 0.22));
    const baseLineWidth = Math.max(4.5, 6.2 * zoomScale);

    for (const line of model.lines) {
      if (!line.visible || line.stationIds.length < 2) continue;
      const lw = line.tier === 'express' ? baseLineWidth * 1.18 : baseLineWidth * 0.92;
      const pts = this.computeOffsetPtsForLine(line, model, viewport, edgeLines, baseLineWidth);
      const sampled = sampleLinePath(pts, model.lineGeometryMode, line.isLoop);
      this.drawMetroTrack(ctx, sampled, line, lw, isLight, false);
    }

    this.drawStations(ctx, model, viewport, { ...opts, showPassengers: false }, zoomScale, isLight);
    this.drawStationLabels(ctx, model, viewport, zoomScale, isLight);

    const metrics = model.computeMetrics();
    ctx.fillStyle = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(15,23,42,0.9)';
    ctx.beginPath();
    ctx.roundRect(24, 24, 380, 72, 14);
    ctx.fill();
    ctx.fillStyle = isLight ? '#0f172a' : '#f8fafc';
    ctx.font = '700 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(`${model.region.name}`, 40, 52);
    ctx.font = '500 12px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = isLight ? '#475569' : '#94a3b8';
    ctx.fillText(
      `${model.lines.length} 条线路（快线 ${metrics.expressLineCount}）· ${metrics.stationCount} 站 · ${metrics.totalLengthKm} km`,
      40,
      76
    );

    let lx = 24;
    const ly = h - 46;
    for (const line of model.lines.slice(0, 9)) {
      if (!line.visible) continue;
      ctx.fillStyle = line.color;
      ctx.beginPath();
      ctx.roundRect(lx, ly, 16, 16, 4);
      ctx.fill();
      ctx.fillStyle = isLight ? '#0f172a' : '#f8fafc';
      ctx.font = '600 11.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(line.name, lx + 21, ly + 12.5);
      lx += ctx.measureText(line.name).width + 38;
    }

    return off.toDataURL('image/png');
  }
}
