import type { LineGeometryMode } from '../types';

export type Pt = [number, number];

/** 生成线段唯一无向键，用于检测多条线路共线走廊 */
export function edgeKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

/**
 * 对共线段计算法向平行偏移，让多条共线轨道并排铺设不重叠
 */
export function buildOffsetControlPoints(
  pts: Pt[],
  offsets: number[]
): Pt[] {
  if (pts.length < 2) return pts;
  const result: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = i > 0 ? pts[i - 1] : pts[i];
    const curr = pts[i];
    const next = i < pts.length - 1 ? pts[i + 1] : pts[i];

    // 使用前后相邻线段平均法向
    let nx = 0;
    let ny = 0;
    if (i > 0) {
      const dx = curr[0] - prev[0];
      const dy = curr[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      nx += -dy / len;
      ny += dx / len;
    }
    if (i < pts.length - 1) {
      const dx = next[0] - curr[0];
      const dy = next[1] - curr[1];
      const len = Math.hypot(dx, dy) || 1;
      nx += -dy / len;
      ny += dx / len;
    }
    const nLen = Math.hypot(nx, ny) || 1;
    nx /= nLen;
    ny /= nLen;

    const off = offsets[i] ?? 0;
    result.push([curr[0] + nx * off, curr[1] + ny * off]);
  }
  return result;
}

/**
 * 将两点连接为 45°/90° 八方向折线点序列（Mini Metro / 官方地铁图风格）
 */
export function buildOctilinearSegment(a: Pt, b: Pt): Pt[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);

  if (adx < 4 || ady < 4 || Math.abs(adx - ady) < 4) {
    return [a, b];
  }

  // 先走 45° 斜线再走水平/垂直（或反之，取决于方向象限一致性）
  const diag = Math.min(adx, ady);
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);

  const bend: Pt =
    adx > ady
      ? [a[0] + sx * (adx - diag) * 0.5, a[1]]
      : [a[0], a[1] + sy * (ady - diag) * 0.5];

  const bend2: Pt =
    adx > ady
      ? [bend[0] + sx * diag, b[1]]
      : [b[0], bend[1] + sy * diag];

  return [a, bend, bend2, b];
}

/**
 * 采样平滑路径，同时用于 Canvas 渲染与列车精准沿轨运行
 */
export function sampleLinePath(
  controlPts: Pt[],
  mode: LineGeometryMode,
  isLoop: boolean
): Pt[] {
  if (controlPts.length < 2) return controlPts;

  if (mode === 'straight') {
    return controlPts;
  }

  if (mode === 'octilinear') {
    const rawPoly: Pt[] = [controlPts[0]];
    for (let i = 0; i < controlPts.length - 1; i++) {
      const seg = buildOctilinearSegment(controlPts[i], controlPts[i + 1]);
      for (let j = 1; j < seg.length; j++) {
        const last = rawPoly[rawPoly.length - 1];
        if (Math.hypot(seg[j][0] - last[0], seg[j][1] - last[1]) > 1) {
          rawPoly.push(seg[j]);
        }
      }
    }
    return roundPolylineCorners(rawPoly, 14, isLoop);
  }

  // mode === 'bezier': Catmull-Rom 过站平滑样条曲线
  const out: Pt[] = [];
  const n = controlPts.length;
  const steps = 14;
  for (let i = 0; i < n - 1; i++) {
    const p0 = i > 0 ? controlPts[i - 1] : isLoop ? controlPts[n - 2] : controlPts[0];
    const p1 = controlPts[i];
    const p2 = controlPts[i + 1];
    const p3 =
      i + 2 < n ? controlPts[i + 2] : isLoop ? controlPts[1] : controlPts[n - 1];

    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      // centripetal-like damped Catmull-Rom (tension = 0.45)
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([x, y]);
    }
  }
  out.push(controlPts[n - 1]);
  return out;
}

/** 对折线拐角做圆角切角 */
function roundPolylineCorners(pts: Pt[], radius: number, isLoop: boolean): Pt[] {
  if (pts.length < 3) return pts;
  const out: Pt[] = [];
  if (!isLoop) out.push(pts[0]);

  const count = pts.length;
  for (let i = isLoop ? 0 : 1; i < (isLoop ? count : count - 1); i++) {
    const prev = pts[(i - 1 + count) % count];
    const curr = pts[i];
    const next = pts[(i + 1) % count];
    const d1 = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    const d2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    if (d1 < 2 || d2 < 2) {
      out.push(curr);
      continue;
    }
    const r = Math.min(radius, d1 * 0.4, d2 * 0.4);
    const pIn: Pt = [
      curr[0] - ((curr[0] - prev[0]) / d1) * r,
      curr[1] - ((curr[1] - prev[1]) / d1) * r,
    ];
    const pOut: Pt = [
      curr[0] + ((next[0] - curr[0]) / d2) * r,
      curr[1] + ((next[1] - curr[1]) / d2) * r,
    ];
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      const omt = 1 - t;
      out.push([
        omt * omt * pIn[0] + 2 * omt * t * curr[0] + t * t * pOut[0],
        omt * omt * pIn[1] + 2 * omt * t * curr[1] + t * t * pOut[1],
      ]);
    }
  }

  if (!isLoop) {
    out.push(pts[pts.length - 1]);
  } else if (out.length > 0) {
    out.push(out[0]);
  }
  return out;
}

/** 沿采样路径按归一化进度 t ∈ [0, 1] 获取坐标与切线角度 */
export function sampleAlongPolyline(
  pts: Pt[],
  t: number
): { pos: Pt; angle: number } {
  if (pts.length === 0) return { pos: [0, 0], angle: 0 };
  if (pts.length === 1) return { pos: pts[0], angle: 0 };

  const cum: number[] = [0];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    total += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    cum.push(total);
  }
  if (total === 0) return { pos: pts[0], angle: 0 };

  const target = Math.max(0, Math.min(1, t)) * total;
  let idx = 0;
  while (idx < cum.length - 2 && cum[idx + 1] < target) {
    idx++;
  }
  const segLen = cum[idx + 1] - cum[idx] || 1;
  const localT = (target - cum[idx]) / segLen;
  const a = pts[idx];
  const b = pts[idx + 1];
  return {
    pos: [a[0] + (b[0] - a[0]) * localT, a[1] + (b[1] - a[1]) * localT],
    angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
  };
}
