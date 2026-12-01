import fs from 'node:fs';
import path from 'node:path';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

async function queryOverpass(query) {
  let lastErr;
  for (const url of OVERPASS_ENDPOINTS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          signal: AbortSignal.timeout(20000),
          headers: {
            'User-Agent': 'MetroSandboxDemo/1.0',
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body: 'data=' + encodeURIComponent(query),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (e) {
        lastErr = e;
        console.warn(`Endpoint ${url} attempt ${attempt + 1} failed:`, e.message);
      }
    }
  }
  throw lastErr;
}

function outOfChina(lng, lat) {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}
function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}
function transformLng(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0;
  return ret;
}
function wgs84ToGcj02(lng, lat) {
  if (outOfChina(lng, lat)) return [lng, lat];
  const a = 6378245.0;
  const ee = 0.00669342162296594323;
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * Math.PI;
  let magic = Math.sin(radLat);
  magic = 1 - ee * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((a * (1 - ee)) / (magic * sqrtMagic)) * Math.PI);
  dLng = (dLng * 180.0) / ((a / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return [Number((lng + dLng).toFixed(6)), Number((lat + dLat).toFixed(6))];
}
function roundCoord(c) {
  return [Number(c[0].toFixed(5)), Number(c[1].toFixed(5))];
}
function simplifyCoords(pts, tolerance = 0.0004) {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let index = 0;
  const [x1, y1] = pts[0];
  const [x2, y2] = pts[pts.length - 1];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    const dist = Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }
  if (maxDist > tolerance) {
    return simplifyCoords(pts.slice(0, index + 1), tolerance)
      .slice(0, -1)
      .concat(simplifyCoords(pts.slice(index), tolerance));
  }
  return [pts[0], pts[pts.length - 1]];
}

const CITIES = [
  {
    id: 'tianjin',
    name: '天津中心城区',
    subtitle: '和平 · 河西 · 南开 · 河东 · 河北 · 红桥',
    centerWgs: [117.201, 39.126],
    zoom: 12,
    bbox: [39.04, 117.07, 39.21, 117.34],
    riverRegex: '海河|南运河|北运河|子牙河|津河|月牙河|复兴河|护仓河|外环河|新开河',
  },
  {
    id: 'beijing',
    name: '北京城六区',
    subtitle: '东城 · 西城 · 朝阳 · 海淀 · 丰台 · 石景山',
    centerWgs: [116.397, 39.908],
    zoom: 12,
    bbox: [39.81, 116.18, 40.02, 116.54],
    riverRegex: '护城河|通惠河|凉水河|昆玉河|清河|坝河|亮马河|莲花河|永定河|长河|小月河',
  },
];

async function bakeCity(cfg) {
  const [s, w, n, e] = cfg.bbox;
  console.log(`=== Baking ${cfg.name} ===`);

  // 1. 有名字的河道/运河
  let rivers = [];
  try {
    const riverQuery = `[out:json][timeout:18];way["waterway"~"river|canal"]["name"](${s},${w},${n},${e});out geom;`;
    const riverRes = await queryOverpass(riverQuery);
    for (const el of riverRes.elements || []) {
      if (el.type === 'way' && el.geometry?.length >= 2) {
        const name = el.tags?.['name:zh'] || el.tags?.name || '';
        const simp = simplifyCoords(el.geometry.map((p) => [p.lon, p.lat]), 0.0004).map(roundCoord);
        if (simp.length >= 2) {
          rivers.push({
            name,
            isMajor: new RegExp(cfg.riverRegex).test(name) || el.tags?.waterway === 'river',
            wgs: simp,
            gcj: simp.map((c) => wgs84ToGcj02(c[0], c[1])),
          });
        }
      }
    }
    console.log(`  rivers: ${rivers.length}`);
  } catch (err) {
    console.warn(`  river query failed: ${err.message}`);
  }

  // 2. 既有地铁线路（取主线）
  let presetLines = [];
  try {
    const subQ = `[out:json][timeout:20];relation["route"="subway"](${s},${w},${n},${e});out body;>;out skel qt;`;
    const subRes = await queryOverpass(subQ);
    const nodeMap = new Map();
    const rels = [];
    for (const el of subRes.elements || []) {
      if (el.type === 'node') nodeMap.set(el.id, el);
      if (el.type === 'relation') rels.push(el);
    }
    const byName = new Map();
    for (const rel of rels) {
      const rawName = rel.tags?.['name:zh'] || rel.tags?.name || rel.tags?.ref || '';
      const m = rawName.match(/(\d+号线|八通线|昌平线|亦庄线|房山线|大兴线|燕房线|西郊线|津滨轻轨|首都机场线)/);
      const shortName = m ? m[1] : (rel.tags?.ref ? `${rel.tags.ref}号线` : '');
      if (!shortName) continue;
      const stations = [];
      const seen = new Set();
      for (const mem of rel.members || []) {
        if (mem.type === 'node' && (mem.role.includes('stop') || mem.role.includes('platform') || mem.role === '')) {
          const nd = nodeMap.get(mem.ref);
          const nm = (nd?.tags?.['name:zh'] || nd?.tags?.name || '').replace(/站$/, '').trim();
          if (nd && nm && !seen.has(nm)) {
            seen.add(nm);
            const wgs = roundCoord([nd.lon, nd.lat]);
            stations.push({ name: nm, wgs, gcj: wgs84ToGcj02(wgs[0], wgs[1]) });
          }
        }
      }
      if (stations.length >= 4) {
        const prev = byName.get(shortName);
        if (!prev || stations.length > prev.stations.length) {
          byName.set(shortName, {
            name: shortName,
            color: rel.tags?.colour || rel.tags?.color || '',
            stations,
          });
        }
      }
    }
    presetLines = Array.from(byName.values());
    console.log(`  presetLines: ${presetLines.length} (${presetLines.map((l) => l.name).join(', ')})`);
  } catch (err) {
    console.warn(`  subway query failed: ${err.message}`);
  }

  // 3. 重点 POI（枢纽、高校、大型商场）
  let landmarks = [];
  try {
    const poiQ = `[out:json][timeout:18];(
      node["railway"="station"]["station"!="subway"](${s},${w},${n},${e});
      node["aeroway"="aerodrome"](${s},${w},${n},${e});
      way["amenity"="university"]["name"](${s},${w},${n},${e});
      node["shop"="mall"]["name"](${s},${w},${n},${e});
      way["shop"="mall"]["name"](${s},${w},${n},${e});
    );out center;`;
    const poiRes = await queryOverpass(poiQ);
    const seen = new Set();
    for (const el of poiRes.elements || []) {
      const name = (el.tags?.['name:zh'] || el.tags?.name || '').trim();
      const lon = el.lon ?? el.center?.lon;
      const lat = el.lat ?? el.center?.lat;
      if (!name || lon == null || lat == null || seen.has(name)) continue;
      if (/^[A-Za-z0-9\s\-]+$/.test(name)) continue; // 跳过纯英文条目
      seen.add(name);
      let kind = 'biz';
      let weight = 65;
      if (el.tags?.aeroway === 'aerodrome') {
        kind = 'hub';
        weight = 100;
      } else if (el.tags?.railway === 'station') {
        kind = 'hub';
        weight = 95;
      } else if (el.tags?.amenity === 'university') {
        kind = 'edu';
        weight = 80;
      }
      const wgs = roundCoord([lon, lat]);
      landmarks.push({ name, kind, weight, wgs, gcj: wgs84ToGcj02(wgs[0], wgs[1]) });
    }
    console.log(`  landmarks: ${landmarks.length}`);
  } catch (err) {
    console.warn(`  poi query failed: ${err.message}`);
  }

  const out = {
    id: cfg.id,
    name: cfg.name,
    subtitle: cfg.subtitle,
    centerWgs: cfg.centerWgs,
    centerGcj: wgs84ToGcj02(cfg.centerWgs[0], cfg.centerWgs[1]),
    zoom: cfg.zoom,
    bboxWgs: cfg.bbox,
    rivers,
    presetLines,
    landmarks: landmarks.slice(0, 75),
  };

  const outDir = path.resolve('d:/webgis/metro-sandbox/public/data');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${cfg.id}.json`);
  fs.writeFileSync(outPath, JSON.stringify(out), 'utf8');
  console.log(`  Saved -> ${outPath}`);
}

for (const c of CITIES) {
  await bakeCity(c);
}
