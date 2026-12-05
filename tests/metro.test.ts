import { describe, expect, it } from 'vitest';
import { REGION_DATASETS } from '../src/data/curatedCities';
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
  it('converts WGS84 <-> GCJ02 in Beijing/Tianjin with China offset and clean roundtrip', () => {
    const tianjinStationWgs: [number, number] = [117.2099, 39.1356];
    const gcj = wgs84ToGcj02(tianjinStationWgs);
    expect(gcj[0]).toBeGreaterThan(tianjinStationWgs[0] + 0.004);
    expect(gcj[1]).toBeGreaterThan(tianjinStationWgs[1] + 0.0005);

    const back = gcj02ToWgs84(gcj);
    expect(Math.abs(back[0] - tianjinStationWgs[0])).toBeLessThan(0.0001);
    expect(Math.abs(back[1] - tianjinStationWgs[1])).toBeLessThan(0.0001);
  });

  it('computes Haversine distance accurately across regional corridors', () => {
    const bjSouth: [number, number] = [116.3788, 39.8651];
    const tjStation: [number, number] = [117.2099, 39.1356];
    const dist = distanceMeters(bjSouth, tjStation);
    expect(dist).toBeGreaterThan(100000);
    expect(dist).toBeLessThan(120000);
  });

  it('detects river and estuary crossings across all three metropolitan clusters', () => {
    // 京津廊：跨潮白河（通州副中心 -> 燕郊）
    const jjjCross = detectRiverCrossings(
      [116.7062, 39.9038],
      [116.862, 39.961],
      REGION_DATASETS.jjj.rivers
    );
    expect(jjjCross).toContain('潮白河');

    // 沪苏：跨黄浦江（人民广场 -> 陆家嘴）
    const shszCross = detectRiverCrossings(
      [121.4737, 31.2328],
      [121.5015, 31.2382],
      REGION_DATASETS.shsz.rivers
    );
    expect(shszCross).toContain('黄浦江');

    // 粤港澳：跨珠江/狮子洋（南沙万顷沙 -> 虎门/滨海湾）
    const gbaCross = detectRiverCrossings(
      [113.5532, 22.6852],
      [113.7422, 22.7752],
      REGION_DATASETS.gba.rivers
    );
    expect(gbaCross.some((n) => n.includes('珠江'))).toBe(true);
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

describe('MetroSandboxModel across three urban agglomerations', () => {
  it('loads jjj, shsz, and gba interconnected preset networks with express lines', () => {
    for (const id of ['jjj', 'shsz', 'gba'] as const) {
      const model = new MetroSandboxModel(REGION_DATASETS[id]);
      model.loadPresetNetwork(false);
      const metrics = model.computeMetrics();
      expect(model.lines.length).toBeGreaterThanOrEqual(7);
      expect(metrics.expressLineCount).toBeGreaterThanOrEqual(4);
      expect(metrics.totalLengthKm).toBeGreaterThan(200);
      expect(metrics.interchangeCount).toBeGreaterThanOrEqual(5);
      expect(metrics.riverCrossings).toBeGreaterThan(0);
    }
  });

  it('supports express/metro tier toggling, deduplicated naming, snapping, loop closure, and undo/redo', () => {
    const model = new MetroSandboxModel(REGION_DATASETS.jjj);
    model.loadPresetNetwork(false);

    // 已有 S1/S2/S3 -> 下一个跨城快线自动命名为 跨城S4
    const expLine = model.createNewLine(undefined, undefined, 'express');
    expect(expLine.name).toBe('跨城S4');
    expect(expLine.tier).toBe('express');
    expect(expLine.speedKmh).toBe(130);

    model.toggleLineTier(expLine.id);
    expect(expLine.tier).toBe('metro');
    expect(expLine.speedKmh).toBe(58);

    const a = model.addOrSnapStationToActiveLine([116.82, 39.95], null);
    const b = model.addOrSnapStationToActiveLine([116.95, 39.88], null);
    const c = model.addOrSnapStationToActiveLine([116.72, 39.55], null);
    expect(expLine.stationIds.length).toBe(3);

    // 闭合环线
    const loop = model.addOrSnapStationToActiveLine(a.station.wgs, a.station.id);
    expect(loop.closedLoop).toBe(true);
    expect(expLine.isLoop).toBe(true);

    // 新线磁吸换乘 + 中间插站 + 撤销/重做
    const metroLine = model.createNewLine('廊坊环线', undefined, 'metro');
    model.addOrSnapStationToActiveLine([116.65, 39.52], null);
    model.addOrSnapStationToActiveLine(b.station.wgs, b.station.id);
    expect(model.getLinesForStation(b.station.id).length).toBeGreaterThanOrEqual(2);

    const inserted = model.insertStationOnSegment(metroLine.id, 0, [116.8, 39.7]);
    expect(inserted).not.toBeNull();
    expect(metroLine.stationIds.length).toBe(3);

    model.undo();
    expect(model.lines.find((l) => l.id === metroLine.id)?.stationIds.length).toBe(2);
    model.redo();
    expect(model.lines.find((l) => l.id === metroLine.id)?.stationIds.length).toBe(3);

    const geojson = model.exportGeoJson() as { type: string; features: unknown[] };
    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.features.length).toBeGreaterThan(0);
    expect(c.station.id).toBeTruthy();
  });
});
