import { detectRiverCrossings, distanceMeters } from '../geo/coord';
import type {
  LineGeometryMode,
  LineTier,
  MetroLine,
  NetworkMetrics,
  RegionDataset,
  SavedSandboxState,
  Station,
  TrainState,
} from '../types';

export const LINE_PALETTE = [
  '#06b6d4', // 青蓝（快线）
  '#ef4444', // 经典红
  '#f59e0b', // 琥珀黄
  '#a855f7', // 紫罗兰
  '#10b981', // 翡翠绿
  '#ec4899', // 霓虹粉
  '#38bdf8', // 天空蓝
  '#f97316', // 活力橙
  '#84cc16', // 青柠绿
  '#6366f1', // 靛蓝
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
  public region: RegionDataset;
  public stations: Map<string, Station> = new Map();
  public lines: MetroLine[] = [];
  public trains: TrainState[] = [];
  public activeLineId: string | null = null;
  public selectedStationId: string | null = null;
  public lineGeometryMode: LineGeometryMode = 'bezier';
  public simSpeed = 1;
  public isPaused = false;

  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private spawnTimer = 0;

  constructor(region: RegionDataset) {
    this.region = region;
  }

  public setRegion(region: RegionDataset, loadPreset: boolean): void {
    this.region = region;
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

  public createNewLine(
    customName?: string,
    customColor?: string,
    tier: LineTier = 'express'
  ): MetroLine {
    this.snapshotUndo();
    const usedNames = new Set(this.lines.map((l) => l.name));
    const usedColors = new Set(this.lines.map((l) => l.color));

    let name = customName?.trim() || '';
    if (!name) {
      let num = 1;
      if (tier === 'express') {
        while (
          Array.from(usedNames).some(
            (n) => n === `跨城S${num}` || n.includes(`S${num}`)
          )
        ) {
          num++;
        }
        name = `跨城S${num}`;
      } else {
        while (
          Array.from(usedNames).some(
            (n) => n === `${num}号线` || n.startsWith(`${num}号线(`)
          )
        ) {
          num++;
        }
        name = `${num}号线`;
      }
    }

    const color =
      customColor ||
      LINE_PALETTE.find((c) => !usedColors.has(c)) ||
      LINE_PALETTE[this.lines.length % LINE_PALETTE.length];

    const line: MetroLine = {
      id: nextId('line'),
      name,
      color,
      tier,
      stationIds: [],
      isLoop: false,
      trainCount: tier === 'express' ? 3 : 2,
      speedKmh: tier === 'express' ? 130 : 58,
      visible: true,
    };
    this.lines.push(line);
    this.activeLineId = line.id;
    return line;
  }

  public toggleLineTier(lineId: string): void {
    const line = this.lines.find((l) => l.id === lineId);
    if (!line) return;
    this.snapshotUndo();
    line.tier = line.tier === 'express' ? 'metro' : 'express';
    line.speedKmh = line.tier === 'express' ? 130 : 58;
  }

  public renameLine(lineId: string, name: string): void {
    const line = this.lines.find((l) => l.id === lineId);
    if (!line || !name.trim()) return;
    this.snapshotUndo();
    line.name = name.trim();
  }

  public getActiveLine(): MetroLine | null {
    if (!this.activeLineId) return null;
    return this.lines.find((l) => l.id === this.activeLineId) ?? null;
  }

  public ensureActiveLine(): MetroLine {
    return this.getActiveLine() ?? this.createNewLine(undefined, undefined, 'express');
  }

  public suggestStationName(wgs: [number, number]): string {
    let bestName = '';
    let bestDist = 4200; // 都市圈小比例尺下扩大地标命名吸附半径至 4.2km
    for (const lm of this.region.landmarks) {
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

    // 借用最近的城市片区名生成自然站名
    let nearestZone = '';
    let nearestZoneDist = Infinity;
    for (const z of this.region.cityZones) {
      const d = distanceMeters(wgs, z.wgs);
      if (d < nearestZoneDist) {
        nearestZoneDist = d;
        nearestZone = z.name.split(' ')[0];
      }
    }
    const num = this.stations.size + 1;
    const suffixes = ['新城', '东站', '西站', '科学城', '南站', '枢纽', '北站', '商务区'];
    const candidate = `${nearestZone || '城际'}${suffixes[num % suffixes.length]}`;
    if (!existingNames.has(candidate)) return candidate;
    return `${nearestZone || '新'}站 ${num}`;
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
      const isMajorHub = this.region.landmarks.some(
        (lm) => lm.kind === 'hub' && distanceMeters(lm.wgs, wgs) < 2000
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
      return { station, line, closedLoop: false };
    }
    if (line.stationIds.length >= 3 && line.stationIds[0] === station.id) {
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
        load: Math.floor(Math.random() * 16),
        capacity: line.tier === 'express' ? 48 : 36,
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

    const stationPool: Station[] = [];
    const findOrCreate = (name: string, wgs: [number, number]): Station => {
      const clean = name.replace(/站$/, '').trim();
      for (const s of stationPool) {
        if (s.name === clean || distanceMeters(s.wgs, wgs) < 850) {
          return s;
        }
      }
      const isMajorHub = this.region.landmarks.some(
        (lm) => lm.kind === 'hub' && distanceMeters(lm.wgs, wgs) < 1800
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

    for (let i = 0; i < this.region.presetLines.length; i++) {
      const pl = this.region.presetLines[i];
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
        tier: pl.tier,
        stationIds: stIds,
        isLoop,
        trainCount: pl.tier === 'express' ? 3 : 2,
        speedKmh: pl.tier === 'express' ? 130 : 58,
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
    for (const lm of this.region.landmarks) {
      if (distanceMeters(wgs, lm.wgs) < 2200) {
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

    const lineMap = new Map(this.lines.map((l) => [l.id, l]));
    for (const train of this.trains) {
      const line = lineMap.get(train.lineId);
      if (!line || !line.visible || line.stationIds.length < 2) continue;

      if (train.dwellRemaining > 0) {
        train.dwellRemaining = Math.max(0, train.dwellRemaining - dt);
        continue;
      }

      const lineLenKm = Math.max(5, this.computeLineLengthKm(line));
      // 适配都市圈长距离跨城线路的观赏速率（快线视觉速度明显快于市区普线）
      const visualScale = line.tier === 'express' ? 0.014 : 0.011;
      const speedNormPerSec = Math.min(0.14, ((line.speedKmh / 3.6) * visualScale) / Math.pow(lineLenKm, 0.72));
      const prevProg = train.progress;
      let nextProg = prevProg + train.direction * speedNormPerSec * dt;

      if (line.isLoop) {
        if (nextProg > 1) nextProg -= 1;
        if (nextProg < 0) nextProg += 1;
      } else {
        if (nextProg >= 1) {
          nextProg = 1;
          train.direction = -1;
          train.dwellRemaining = 0.55;
        } else if (nextProg <= 0) {
          nextProg = 0;
          train.direction = 1;
          train.dwellRemaining = 0.55;
        }
      }

      const segCount = line.stationIds.length - 1;
      const prevSeg = Math.floor(prevProg * segCount);
      const nextSeg = Math.floor(nextProg * segCount);
      if (prevSeg !== nextSeg && segCount > 1) {
        const passedIdx =
          train.direction > 0 ? Math.min(segCount, nextSeg) : Math.max(0, prevSeg);
        const stId = line.stationIds[passedIdx];
        const st = stId ? this.stations.get(stId) : undefined;
        if (st) {
          train.dwellRemaining = 0.28;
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

    this.spawnTimer += dt;
    if (this.spawnTimer >= 1.4) {
      this.spawnTimer = 0;
      for (const st of this.stations.values()) {
        const cap = st.isMajorHub ? 10 : 6;
        if (st.passengers.length < cap && Math.random() < (st.isMajorHub ? 0.52 : 0.28)) {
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
    let expressLineCount = 0;
    let lineBaseCostBillion = 0;
    const stationLineCount = new Map<string, number>();

    for (const line of this.lines) {
      if (line.tier === 'express') expressLineCount++;
      const perKmCost = line.tier === 'express' ? 5.8 : 7.5; // 跨城高架/郊区比例更高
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
            const segKm = distanceMeters(a.wgs, b.wgs) / 1000;
            totalLengthKm += segKm;
            lineBaseCostBillion += segKm * perKmCost;
            riverCrossings += detectRiverCrossings(a.wgs, b.wgs, this.region.rivers).length;
          }
        }
      }
    }

    let interchangeCount = 0;
    for (const c of stationLineCount.values()) {
      if (c >= 2) interchangeCount++;
    }

    const stationCount = this.stations.size;
    const estimatedCostBillion =
      lineBaseCostBillion + stationCount * 3.0 + riverCrossings * 14;

    // 都市圈热点覆盖率（2.5km 枢纽辐射圈，兼顾市域快线大站距与地铁）
    const allStations = Array.from(this.stations.values());
    let coveredLandmarks = 0;
    let coveredWeight = 0;
    for (const lm of this.region.landmarks) {
      let minD = Infinity;
      for (const st of allStations) {
        const d = distanceMeters(lm.wgs, st.wgs);
        if (d < minD) minD = d;
      }
      if (minD <= 2500) {
        coveredLandmarks++;
        coveredWeight += lm.weight;
      }
    }
    const totalLandmarks = this.region.landmarks.length;
    const coveragePct =
      totalLandmarks > 0 ? Math.round((coveredLandmarks / totalLandmarks) * 100) : 0;

    const networkSynergy = 1 + Math.min(0.9, interchangeCount * 0.07 + expressLineCount * 0.05);
    const activeTrains = this.trains.length;
    const estimatedDailyRidershipWan =
      stationCount < 2
        ? 0
        : Number(
            (
              (coveredWeight * 0.22 + totalLengthKm * 0.65 + activeTrains * 1.8) *
              networkSynergy
            ).toFixed(1)
          );

    return {
      totalLengthKm: Number(totalLengthKm.toFixed(1)),
      expressLineCount,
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
      version: 2,
      regionId: this.region.id,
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
            tier: line.tier,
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
      region: this.region.name,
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
      tier: l.tier ?? 'metro',
      stationIds: [...l.stationIds],
    }));
    this.lineGeometryMode = data.lineGeometryMode ?? 'bezier';
    this.trains = [];
    for (const l of this.lines) {
      this.syncTrainsForLine(l);
    }
    this.activeLineId = null;
    this.selectedStationId = null;
  }
}
