import { describe, expect, it } from 'vitest';
import { CURATED_CITIES } from '../src/data/curatedCities';
import {
  detectRiverCrossings,
  distanceMeters,
  gcj02ToWgs84,
  wgs84ToGcj02,
} from '../src/geo/coord';
import {
  buildOffsetControlPoints,
  sampleAlongPolyline,
  sampleLinePath,
} from '../src/render/metroGeometry';
import { MetroSandboxModel } from '../src/sim/metroSim';

describe('coord & spatial geometry', () => {
  it('converts WGS84 <-> GCJ02 in Tianjin with China offset and clean roundtrip', () => {
    const tianjinStationWgs: [number, number] = [117.2099, 39.1356];
    const gcj = wgs84ToGcj02(tianjinStationWgs);
    expect(gcj[0]).toBeGreaterThan(tianjinStationWgs[0] + 0.004);
    expect(gcj[1]).toBeGreaterThan(tianjinStationWgs[1] + 0.0005);

    const back = gcj02ToWgs84(gcj);
    expect(Math.abs(back[0] - tianjinStationWgs[0])).toBeLessThan(0.0001);
    expect(Math.abs(back[1] - tianjinStationWgs[1])).toBeLessThan(0.0001);
  });

  it('computes Haversine distance accurately', () => {
    const tjStation: [number, number] = [117.2099, 39.1356];
    const tjWest: [number, number] = [117.1636, 39.1583];
    const dist = distanceMeters(tjStation, tjWest);
    expect(dist).toBeGreaterThan(4200);
    expect(dist).toBeLessThan(5200);
  });

  it('detects Haihe river crossing', () => {
    const rivers = CURATED_CITIES.tianjin.rivers;
    // 从和平区津湾广场南侧跨过海河到天津站北侧
    const crossed = detectRiverCrossings([117.205, 39.127], [117.211, 39.136], rivers);
    expect(crossed).toContain('海河');

    // 同侧平行移动不跨河
    const parallel = detectRiverCrossings([117.19, 39.12], [117.196, 39.118], rivers);
    expect(parallel.length).toBe(0);
  });
});

describe('metro line geometry', () => {
  it('samples octilinear, bezier, and straight paths and locates train positions', () => {
    const pts: [number, number][] = [
      [0, 0],
      [100, 40],
      [220, 40],
    ];
    for (const mode of ['octilinear', 'bezier', 'straight'] as const) {
      const sampled = sampleLinePath(pts, mode, false);
      expect(sampled.length).toBeGreaterThanOrEqual(2);
      const mid = sampleAlongPolyline(sampled, 0.5);
      expect(Number.isFinite(mid.pos[0])).toBe(true);
      expect(Number.isFinite(mid.pos[1])).toBe(true);
      expect(Number.isFinite(mid.angle)).toBe(true);
    }

    const offsetPts = buildOffsetControlPoints(pts, [4, 4, 4]);
    expect(offsetPts.length).toBe(3);
  });
});

describe('MetroSandboxModel', () => {
  it('loads Tianjin and Beijing preset networks with interchanges and metrics', () => {
    const tj = new MetroSandboxModel(CURATED_CITIES.tianjin);
    tj.loadPresetNetwork(false);
    const tjMetrics = tj.computeMetrics();
    expect(tj.lines.length).toBe(6);
    expect(tjMetrics.stationCount).toBeGreaterThan(50);
    expect(tjMetrics.interchangeCount).toBeGreaterThanOrEqual(8);
    expect(tjMetrics.riverCrossings).toBeGreaterThan(0);

    const bj = new MetroSandboxModel(CURATED_CITIES.beijing);
    bj.loadPresetNetwork(false);
    expect(bj.lines.length).toBe(5);
    expect(bj.lines.some((l) => l.isLoop)).toBe(true);
  });

  it('avoids duplicate base line numbers when creating a new line in Beijing', () => {
    const bj = new MetroSandboxModel(CURATED_CITIES.beijing);
    bj.loadPresetNetwork(false);
    // Beijing preset has 1号线, 2号线(内环), 4号线, 6号线, 10号线(大环) -> next free is 3号线
    const created = bj.createNewLine();
    expect(created.name).toBe('3号线');
  });

  it('supports drawing, snapping to interchange, loop closure, insert, and undo/redo', () => {
    const model = new MetroSandboxModel(CURATED_CITIES.tianjin);
    const line1 = model.createNewLine('测试1号线');
    const a = model.addOrSnapStationToActiveLine([117.18, 39.13], null);
    const b = model.addOrSnapStationToActiveLine([117.20, 39.13], null);
    const c = model.addOrSnapStationToActiveLine([117.20, 39.11], null);
    expect(line1.stationIds.length).toBe(3);
    expect(line1.isLoop).toBe(false);

    // 首尾闭合环线
    const loopClose = model.addOrSnapStationToActiveLine([117.18, 39.13], a.station.id);
    expect(loopClose.closedLoop).toBe(true);
    expect(line1.isLoop).toBe(true);

    // 换乘站吸附
    const line2 = model.createNewLine('测试2号线');
    model.addOrSnapStationToActiveLine([117.19, 39.14], null);
    model.addOrSnapStationToActiveLine(b.station.wgs, b.station.id);
    expect(model.getLinesForStation(b.station.id).length).toBe(2);
    expect(line2.stationIds.includes(b.station.id)).toBe(true);

    // 中间插站
    const inserted = model.insertStationOnSegment(line2.id, 0, [117.195, 39.135]);
    expect(inserted).not.toBeNull();
    expect(line2.stationIds.length).toBe(3);

    // 撤销与重做
    expect(model.canUndo()).toBe(true);
    model.undo();
    expect(model.lines.find((l) => l.id === line2.id)?.stationIds.length).toBe(2);
    expect(model.canRedo()).toBe(true);
    model.redo();
    expect(model.lines.find((l) => l.id === line2.id)?.stationIds.length).toBe(3);

    // GeoJSON 导出结构校验
    const geojson = model.exportGeoJson() as { type: string; features: unknown[] };
    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.features.length).toBeGreaterThan(0);

    expect(c.station.id).toBeTruthy();
  });
});
