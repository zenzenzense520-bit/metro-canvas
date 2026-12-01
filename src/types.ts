export type CityId = 'tianjin' | 'beijing';

export type BasemapStyle =
  | 'amap-dark'
  | 'amap-light'
  | 'arcgis-dark'
  | 'osm-dark'
  | 'osm-light'
  | 'schematic-dark'
  | 'schematic-light';

export type ToolMode = 'draw' | 'select' | 'move' | 'delete';

export type LineGeometryMode = 'octilinear' | 'bezier' | 'straight';

export type LandmarkKind = 'hub' | 'biz' | 'edu' | 'res';

export interface RiverFeature {
  name: string;
  isMajor: boolean;
  wgs: [number, number][];
  gcj: [number, number][];
}

export interface Landmark {
  name: string;
  kind: LandmarkKind;
  weight: number;
  wgs: [number, number];
  gcj: [number, number];
}

export interface PresetLine {
  name: string;
  color: string;
  stations: {
    name: string;
    wgs: [number, number];
    gcj: [number, number];
  }[];
}

export interface CityDataset {
  id: CityId;
  name: string;
  subtitle: string;
  centerWgs: [number, number];
  centerGcj: [number, number];
  zoom: number;
  bboxWgs: [number, number, number, number];
  rivers: RiverFeature[];
  presetLines: PresetLine[];
  landmarks: Landmark[];
}

export interface Station {
  id: string;
  name: string;
  wgs: [number, number];
  passengers: ('circle' | 'triangle' | 'square' | 'diamond')[];
  isMajorHub?: boolean;
}

export interface MetroLine {
  id: string;
  name: string;
  color: string;
  stationIds: string[];
  isLoop: boolean;
  trainCount: number;
  speedKmh: number;
  visible: boolean;
}

export interface TrainState {
  id: string;
  lineId: string;
  progress: number;
  direction: 1 | -1;
  dwellRemaining: number;
  load: number;
  capacity: number;
}

export interface NetworkMetrics {
  totalLengthKm: number;
  stationCount: number;
  interchangeCount: number;
  riverCrossings: number;
  estimatedCostBillion: number;
  coveredLandmarks: number;
  totalLandmarks: number;
  coveragePct: number;
  estimatedDailyRidershipWan: number;
}

export interface SavedSandboxState {
  version: 1;
  cityId: CityId;
  lineGeometryMode: LineGeometryMode;
  stations: Station[];
  lines: MetroLine[];
}
