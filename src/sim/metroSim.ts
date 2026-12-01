import { detectRiverCrossings, distanceMeters } from '../geo/coord';
import type {
  CityDataset,
  LineGeometryMode,
  MetroLine,
  NetworkMetrics,
  SavedSandboxState,
  Station,
  TrainState,
} from '../types';

export const LINE_PALETTE = [
  '#ef4444', // 1红
  '#f59e0b', // 2黄
  '#0ea5e9', // 3蓝
  '#10b981', // 4绿
  '#f97316', // 5橙
  '#a855f7', // 6紫
  '#ec4899', // 7粉
  '#14b8a6', // 8青
  '#6366f1', // 9靛
  '#84cc16', // 10酸橙
];

const PASSENGER_SHAPES: ('circle' | 'triangle' | 'square' | 'diamond')[] = [
  'circle',
  'triangle',
  'square',
  'diamond',
];

let uidCounter = 1;
function nextId(prefix: string): string {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter}`;
}

export class MetroSandboxModel {
  public city: CityDataset;
  public stations: Map<string, Station> = new Map();
  public lines: MetroLine[] = [];
  public trains: TrainState[] = [];
  public activeLineId: string | null = null;
  public selectedStationId: string | null = null;
  public lineGeometryMode: LineGeometryMode = 'octilinear';
  public simSpeed = 1;
  public isPaused = false;

  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private spawnTimer = 0;

  constructor(city: CityDataset) {
    this.city = city;
  }

  public setCity(city: CityDataset, loadPreset: boolean): void {
    this.city = city;
    this.stations.clear();
    this.lines = [];
    this.trains = [];
    this.activeLineId = null;
    this.selectedStationId = null;
    this.undoStack = [];
    this.redoStack = [];
    if (loadPreset) {
      this.loadPresetNetwork(false);
    }
  }

  public snapshotUndo(): void {
    const snap = JSON.stringify(this.exportState());
    this.undoStack.push(snap);
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.redoStack = [];
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(JSON.stringify(this.exportState()));
    this.importState(JSON.parse(prev) as SavedSandboxState, false);
    return true;
  }

  public redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(JSON.stringify(this.exportState()));
    this.importState(JSON.parse(next) as SavedSandboxState, false);
    return true;
  }

  public createNewLine(customName?: string, customColor?: string): MetroLine {
    this.snapshotUndo();
    const usedNames = new Set(this.lines.map((l) => l.name));
    const usedColors = new Set(this.lines.map((l) => l.color));
    let num = 1;
    while (
      Array.from(usedNames).some(
        (n) => n === `${num}号线` || n.startsWith(`${num}号线(`)
      )
    ) {
      num++;
    }
    const name = customName || `${num}号线`;
    const color =
      customColor ||
      LINE_PALETTE.find((c) => !usedColors.has(c)) ||
      LINE_PALETTE[this.lines.length % LINE_PALETTE.length];
    const line: MetroLine = {
      id: nextId('line'),
      name,
      color,
      stationIds: [],
      isLoop: false,
      trainCount: 2,
      speedKmh: 48,
      visible: true,
    };
    this.lines.push(line);
    this.activeLineId = line.id;
    return line;
  }

  public getActiveLine(): MetroLine | null {
    if (!this.activeLineId) return null;
    return this.lines.find((l) => l.id === this.activeLineId) ?? null;
  }

  public ensureActiveLine(): MetroLine {
    return this.getActiveLine() ?? this.createNewLine();
  }

  public suggestStationName(wgs: [number, number]): string {
    let bestName = '';
    let bestDist = 1100; // 1.1km 内自动借用真实地标名
    for (const lm of this.city.landmarks) {
      const d = distanceMeters(wgs, lm.wgs);
      if (d < bestDist) {
        bestDist = d;
        bestName = lm.name.replace(/(核心区|居住区|风景区|商圈|板块|CBD)$/g, '');
      }
    }
    const existingNames = new Set(Array.from(this.stations.values()).map((s) => s.name));
    if (bestName && !existingNames.has(bestName)) {
      return bestName;
    }
    if (bestName && existingNames.has(bestName)) {
      let k = 2;
      while (existingNames.has(`${bestName}${k}站`)) k++;
      return `${bestName}${k}站`;
    }
    const num = this.stations.size + 1;
    const prefixes = ['新街', '海河路', '人民广场', '文化路', '和平里', '中山门', '兴安路', '复兴门', '迎宾道', '滨河路'];
    const base = prefixes[num % prefixes.length];
    if (!existingNames.has(base)) return base;
    return `新站 ${num}`;
  }

  public addOrSnapStationToActiveLine(
    wgs: [number, number],
    snapStationId: string | null
  ): { station: Station; line: MetroLine; closedLoop: boolean } {
    const line = this.ensureActiveLine();
    this.snapshotUndo();

    let station: Station;
    if (snapStationId && this.stations.has(snapStationId)) {
      station = this.stations.get(snapStationId)!;
    } else {
      const name = this.suggestStationName(wgs);
      const isMajorHub = this.city.landmarks.some(
        (lm) => lm.kind === 'hub' && distanceMeters(lm.wgs, wgs) < 800
      );
      station = {
        id: nextId('st'),
        name,
        wgs: [...wgs],
        passengers: this.seedPassengersForLocation(wgs),
        isMajorHub,
      };
      this.stations.set(station.id, station);
    }

    let closedLoop = false;
    const lastId = line.stationIds[line.stationIds.length - 1];
    if (lastId === station.id) {
      // 点击同一终点不做重复追加
      return { station, line, closedLoop: false };
    }
    if (line.stationIds.length >= 3 && line.stationIds[0] === station.id) {
      // 首尾闭合形成环线！
      line.stationIds.push(station.id);
      line.isLoop = true;
      closedLoop = true;
      this.activeLineId = null;
    } else {
      line.stationIds.push(station.id);
    }

    this.selectedStationId = station.id;
    this.syncTrainsForLine(line);
    return { station, line, closedLoop };
  }

  public insertStationOnSegment(
    lineId: string,
    segmentIndex: number,
    wgs: [number, number]
  ): Station | null {
    const line = this.lines.find((l) => l.id === lineId);
    if (!line) return null;
    this.snapshotUndo();
    const st: Station = {
      id: nextId('st'),
      name: this.suggestStationName(wgs),
      wgs: [...wgs],
      passengers: this.seedPassengersForLocation(wgs),
    };
    this.stations.set(st.id, st);
    line.stationIds.splice(segmentIndex + 1, 0, st.id);
    this.selectedStationId = st.id;
    this.syncTrainsForLine(line);
    return st;
  }

  public moveStation(stationId: string, newWgs: [number, number]): void {
    const st = this.stations.get(stationId);
    if (!st) return;
    st.wgs = [...newWgs];
  }

  public renameStation(stationId: string, name: string): void {
    const st = this.stations.get(stationId);
    if (!st || !name.trim()) return;
    this.snapshotUndo();
    st.name = name.trim();
  }

  public deleteStation(stationId: string): void {
    if (!this.stations.has(stationId)) return;
    this.snapshotUndo();
    this.stations.delete(stationId);
    for (const line of this.lines) {
      line.stationIds = line.stationIds.filter((id) => id !== stationId);
      if (line.stationIds.length < 3) {
        line.isLoop = false;
      } else if (line.stationIds[0] !== line.stationIds[line.stationIds.length - 1]) {
        line.isLoop = false;
      }
      this.syncTrainsForLine(line);
    }
    this.lines = this.lines.filter((l) => l.stationIds.length > 0);
    if (this.selectedStationId === stationId) this.selectedStationId = null;
  }

  public deleteLine(lineId: string): void {
    this.snapshotUndo();
    this.lines = this.lines.filter((l) => l.id !== lineId);
    this.trains = this.trains.filter((t) => t.lineId !== lineId);
    if (this.activeLineId === lineId) this.activeLineId = null;
    this.pruneOrphanStations();
  }

  public clearAll(): void {
    this.snapshotUndo();
    this.stations.clear();
    this.lines = [];
    this.trains = [];
    this.activeLineId = null;
    this.selectedStationId = null;
  }

  public pruneOrphanStations(): void {
    const used = new Set<string>();
    for (const l of this.lines) {
      for (const sid of l.stationIds) used.add(sid);
    }
    for (const sid of Array.from(this.stations.keys())) {
      if (!used.has(sid)) this.stations.delete(sid);
    }
  }

  public getLinesForStation(stationId: string): MetroLine[] {
    return this.lines.filter((l) => l.visible && l.stationIds.includes(stationId));
  }

  public syncTrainsForLine(line: MetroLine): void {
    this.trains = this.trains.filter((t) => t.lineId !== line.id);
    if (line.stationIds.length < 2) return;
    const count = Math.max(0, Math.min(8, line.trainCount));
    for (let i = 0; i < count; i++) {
      this.trains.push({
        id: nextId('trn'),
        lineId: line.id,
        progress: (i + 0.15) / Math.max(1, count),
        direction: i % 2 === 0 ? 1 : -1,
        dwellRemaining: 0,
        load: Math.floor(Math.random() * 12),
        capacity: 36,
      });
    }
  }

  public setLineTrainCount(lineId: string, count: number): void {
    const line = this.lines.find((l) => l.id === lineId);
    if (!line) return;
    this.snapshotUndo();
    line.trainCount = Math.max(0, Math.min(8, count));
    this.syncTrainsForLine(line);
  }

  public setLineColor(lineId: string, color: string): void {
    const line = this.lines.find((l) => l.id === lineId);
    if (!line) return;
    this.snapshotUndo();
    line.color = color;
  }

  public loadPresetNetwork(recordUndo = true): void {
    if (recordUndo) this.snapshotUndo();
    this.stations.clear();
    this.lines = [];
    this.trains = [];
    this.activeLineId = null;
    this.selectedStationId = null;

    // 根据名字+近距离合并换乘站（如天津1/2号线在西南角换乘、1/3号线在营口道换乘）
    const stationPool: Station[] = [];
    const findOrCreate = (name: string, wgs: [number, number]): Station => {
      const clean = name.replace(/站$/, '').trim();
      for (const s of stationPool) {
        if (s.name === clean || distanceMeters(s.wgs, wgs) < 320) {
          return s;
        }
      }
      const isMajorHub = this.city.landmarks.some(
        (lm) => lm.kind === 'hub' && distanceMeters(lm.wgs, wgs) < 750
      );
      const st: Station = {
        id: nextId('st'),
        name: clean,
        wgs: [...wgs],
        passengers: this.seedPassengersForLocation(wgs),
        isMajorHub,
      };
      stationPool.push(st);
      this.stations.set(st.id, st);
      return st;
    };

    for (let i = 0; i < this.city.presetLines.length; i++) {
      const pl = this.city.presetLines[i];
      const stIds: string[] = [];
      for (const ps of pl.stations) {
        const st = findOrCreate(ps.name, ps.wgs);
        if (stIds[stIds.length - 1] !== st.id) {
          stIds.push(st.id);
        }
      }
      const isLoop = stIds.length >= 3 && stIds[0] === stIds[stIds.length - 1];
      const line: MetroLine = {
        id: nextId('line'),
        name: pl.name,
        color: pl.color || LINE_PALETTE[i % LINE_PALETTE.length],
        stationIds: stIds,
        isLoop,
        trainCount: Math.min(4, Math.max(2, Math.floor(stIds.length / 5))),
        speedKmh: 50,
        visible: true,
      };
      this.lines.push(line);
      this.syncTrainsForLine(line);
    }
  }

  private seedPassengersForLocation(
    wgs: [number, number]
  ): ('circle' | 'triangle' | 'square' | 'diamond')[] {
    let nearWeight = 1;
    for (const lm of this.city.landmarks) {
      if (distanceMeters(wgs, lm.wgs) < 900) {
        nearWeight += Math.round(lm.weight / 35);
      }
    }
    const count = Math.min(6, nearWeight);
    const out: ('circle' | 'triangle' | 'square' | 'diamond')[] = [];
    for (let i = 0; i < count; i++) {
      out.push(PASSENGER_SHAPES[Math.floor(Math.random() * PASSENGER_SHAPES.length)]);
    }
    return out;
  }

  public stepSimulation(dtSec: number): void {
    if (this.isPaused) return;
    const dt = Math.min(0.1, dtSec) * this.simSpeed;

    // 1. 列车沿轨运行与停站换乘动画
    const lineMap = new Map(this.lines.map((l) => [l.id, l]));
    for (const train of this.trains) {
      const line = lineMap.get(train.lineId);
      if (!line || !line.visible || line.stationIds.length < 2) continue;

      if (train.dwellRemaining > 0) {
        train.dwellRemaining = Math.max(0, train.dwellRemaining - dt);
        continue;
      }

      const lineLenKm = Math.max(2, this.computeLineLengthKm(line));
      // 模拟加速后的观赏速度：约 140 米/秒 * simSpeed 的体感节奏，让长线也能直观看到跑车
      const speedNormPerSec = (line.speedKmh / 3.6) * 0.008 / lineLenKm;
      const prevProg = train.progress;
      let nextProg = prevProg + train.direction * speedNormPerSec * dt;

      if (line.isLoop) {
        if (nextProg > 1) nextProg -= 1;
        if (nextProg < 0) nextProg += 1;
      } else {
        if (nextProg >= 1) {
          nextProg = 1;
          train.direction = -1;
          train.dwellRemaining = 0.65;
        } else if (nextProg <= 0) {
          nextProg = 0;
          train.direction = 1;
          train.dwellRemaining = 0.65;
        }
      }

      // 检测经过中间站点的停靠与上下客
      const segCount = line.stationIds.length - 1;
      const prevSeg = Math.floor(prevProg * segCount);
      const nextSeg = Math.floor(nextProg * segCount);
      if (prevSeg !== nextSeg && segCount > 1) {
        const passedIdx =
          train.direction > 0
            ? Math.min(segCount, nextSeg)
            : Math.max(0, prevSeg);
        const stId = line.stationIds[passedIdx];
        const st = stId ? this.stations.get(stId) : undefined;
        if (st) {
          train.dwellRemaining = 0.35;
          // 下客 + 上客视觉联动
          const drop = Math.min(train.load, Math.floor(Math.random() * 4));
          train.load -= drop;
          const board = Math.min(st.passengers.length, Math.max(0, train.capacity - train.load));
          if (board > 0) {
            st.passengers.splice(0, Math.min(2, board));
            train.load += Math.min(2, board);
          }
        }
      }
      train.progress = nextProg;
    }

    // 2. 站台客流轻量生成
    this.spawnTimer += dt;
    if (this.spawnTimer >= 1.4) {
      this.spawnTimer = 0;
      for (const st of this.stations.values()) {
        const cap = st.isMajorHub ? 10 : 7;
        if (st.passengers.length < cap && Math.random() < (st.isMajorHub ? 0.55 : 0.3)) {
          st.passengers.push(
            PASSENGER_SHAPES[Math.floor(Math.random() * PASSENGER_SHAPES.length)]
          );
        }
      }
    }
  }

  public computeLineLengthKm(line: MetroLine): number {
    let meters = 0;
    for (let i = 0; i < line.stationIds.length - 1; i++) {
      const a = this.stations.get(line.stationIds[i]);
      const b = this.stations.get(line.stationIds[i + 1]);
      if (a && b) meters += distanceMeters(a.wgs, b.wgs);
    }
    return meters / 1000;
  }

  public computeMetrics(): NetworkMetrics {
    let totalLengthKm = 0;
    let riverCrossings = 0;
    const stationLineCount = new Map<string, number>();

    for (const line of this.lines) {
      const seenOnLine = new Set<string>();
      for (let i = 0; i < line.stationIds.length; i++) {
        const sid = line.stationIds[i];
        if (!seenOnLine.has(sid)) {
          seenOnLine.add(sid);
          stationLineCount.set(sid, (stationLineCount.get(sid) ?? 0) + 1);
        }
        if (i < line.stationIds.length - 1) {
          const a = this.stations.get(line.stationIds[i]);
          const b = this.stations.get(line.stationIds[i + 1]);
          if (a && b) {
            totalLengthKm += distanceMeters(a.wgs, b.wgs) / 1000;
            riverCrossings += detectRiverCrossings(a.wgs, b.wgs, this.city.rivers).length;
          }
        }
      }
    }

    let interchangeCount = 0;
    for (const c of stationLineCount.values()) {
      if (c >= 2) interchangeCount++;
    }

    const stationCount = this.stations.size;
    // 估算造价（亿元）：基础线网 7.5 亿/km + 单站 3.2 亿 + 过河盾构附加 11 亿/次
    const estimatedCostBillion =
      totalLengthKm * 7.5 + stationCount * 3.2 + riverCrossings * 11;

    // 计算 800m 步行覆盖的城市热力点位
    const allStations = Array.from(this.stations.values());
    let coveredLandmarks = 0;
    let coveredWeight = 0;
    for (const lm of this.city.landmarks) {
      let minD = Infinity;
      for (const st of allStations) {
        const d = distanceMeters(lm.wgs, st.wgs);
        if (d < minD) minD = d;
      }
      if (minD <= 850) {
        coveredLandmarks++;
        coveredWeight += lm.weight;
      }
    }
    const totalLandmarks = this.city.landmarks.length;
    const coveragePct =
      totalLandmarks > 0 ? Math.round((coveredLandmarks / totalLandmarks) * 100) : 0;

    // 轻量估算日客流（万人次/日）：结合覆盖热力权重 + 换乘网络乘数 + 配车运力
    const networkSynergy = 1 + Math.min(0.85, interchangeCount * 0.08);
    const activeTrains = this.trains.length;
    const estimatedDailyRidershipWan =
      stationCount < 2
        ? 0
        : Number(
            (
              (coveredWeight * 0.19 + totalLengthKm * 1.15 + activeTrains * 1.4) *
              networkSynergy
            ).toFixed(1)
          );

    return {
      totalLengthKm: Number(totalLengthKm.toFixed(1)),
      stationCount,
      interchangeCount,
      riverCrossings,
      estimatedCostBillion: Number(estimatedCostBillion.toFixed(1)),
      coveredLandmarks,
      totalLandmarks,
      coveragePct,
      estimatedDailyRidershipWan,
    };
  }

  public exportState(): SavedSandboxState {
    return {
      version: 1,
      cityId: this.city.id,
      lineGeometryMode: this.lineGeometryMode,
      stations: Array.from(this.stations.values()).map((s) => ({
        ...s,
        wgs: [...s.wgs],
        passengers: [...s.passengers],
      })),
      lines: this.lines.map((l) => ({
        ...l,
        stationIds: [...l.stationIds],
      })),
    };
  }

  public exportGeoJson(): object {
    const features: object[] = [];
    for (const line of this.lines) {
      const coords = line.stationIds
        .map((id) => this.stations.get(id)?.wgs)
        .filter((c): c is [number, number] => Boolean(c));
      if (coords.length >= 2) {
        features.push({
          type: 'Feature',
          properties: {
            kind: 'metro_line',
            id: line.id,
            name: line.name,
            color: line.color,
            isLoop: line.isLoop,
            lengthKm: Number(this.computeLineLengthKm(line).toFixed(2)),
          },
          geometry: { type: 'LineString', coordinates: coords },
        });
      }
    }
    for (const st of this.stations.values()) {
      const lines = this.getLinesForStation(st.id).map((l) => l.name);
      features.push({
        type: 'Feature',
        properties: {
          kind: 'metro_station',
          id: st.id,
          name: st.name,
          lines,
          isInterchange: lines.length >= 2,
        },
        geometry: { type: 'Point', coordinates: st.wgs },
      });
    }
    return {
      type: 'FeatureCollection',
      city: this.city.name,
      exportedAt: new Date().toISOString(),
      features,
    };
  }

  public importState(data: SavedSandboxState, recordUndo = true): void {
    if (recordUndo) this.snapshotUndo();
    this.stations.clear();
    for (const st of data.stations) {
      this.stations.set(st.id, {
        ...st,
        wgs: [...st.wgs],
        passengers: st.passengers?.length ? [...st.passengers] : ['circle'],
      });
    }
    this.lines = data.lines.map((l) => ({
      ...l,
      stationIds: [...l.stationIds],
    }));
    this.lineGeometryMode = data.lineGeometryMode ?? 'octilinear';
    this.trains = [];
    for (const l of this.lines) {
      this.syncTrainsForLine(l);
    }
    this.activeLineId = null;
    this.selectedStationId = null;
  }
}
