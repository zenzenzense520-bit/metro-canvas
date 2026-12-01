import type { RiverFeature } from '../types';

const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

function outOfChina(lng: number, lat: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

export function wgs84ToGcj02(wgs: [number, number]): [number, number] {
  const [lng, lat] = wgs;
  if (outOfChina(lng, lat)) return [lng, lat];
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return [lng + dLng, lat + dLat];
}

export function gcj02ToWgs84(gcj: [number, number]): [number, number] {
  const [lng, lat] = gcj;
  if (outOfChina(lng, lat)) return [lng, lat];
  const [mLng, mLat] = wgs84ToGcj02([lng, lat]);
  return [lng * 2 - mLng, lat * 2 - mLat];
}

/** 地球表面两点间距离（米，Haversine） */
export function distanceMeters(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const dLat = ((b[1] - a[1]) * PI) / 180;
  const dLon = ((b[0] - a[0]) * PI) / 180;
  const lat1 = (a[1] * PI) / 180;
  const lat2 = (b[1] * PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  if (
    Math.max(ax, bx) < Math.min(cx, dx) ||
    Math.min(ax, bx) > Math.max(cx, dx) ||
    Math.max(ay, by) < Math.min(cy, dy) ||
    Math.min(ay, by) > Math.max(cy, dy)
  ) {
    return false;
  }
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

/** 检测线段是否穿过水系（按河道条数去重计数） */
export function detectRiverCrossings(
  aWgs: [number, number],
  bWgs: [number, number],
  rivers: RiverFeature[]
): string[] {
  const crossedNames: string[] = [];
  const seen = new Set<string>();
  for (const r of rivers) {
    if (!r.isMajor) continue;
    const pts = r.wgs;
    let hit = false;
    for (let i = 0; i < pts.length - 1; i++) {
      if (
        segmentsIntersect(
          aWgs[0],
          aWgs[1],
          bWgs[0],
          bWgs[1],
          pts[i][0],
          pts[i][1],
          pts[i + 1][0],
          pts[i + 1][1]
        )
      ) {
        hit = true;
        break;
      }
    }
    if (hit) {
      const label = r.name || '城市河道';
      if (!seen.has(label)) {
        seen.add(label);
        crossedNames.push(label);
      }
    }
  }
  return crossedNames;
}

/** 点到线段的屏幕像素距离 */
export function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { distSq: number; t: number; closest: [number, number] } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return { distSq: (px - ax) ** 2 + (py - ay) ** 2, t: 0, closest: [ax, ay] };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return { distSq: (px - cx) ** 2 + (py - cy) ** 2, t, closest: [cx, cy] };
}
