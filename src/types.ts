export type RegionId = 'jjj' | 'shsz' | 'gba';

export type BasemapStyle =
  | 'amap-dark'
  | 'amap-light'
  | 'arcgis-dark'
  | 'osm-dark'
  | 'osm-light';

export type ToolMode = 'draw' | 'select' | 'move' | 'delete';

export type LineGeometryMode = 'octilinear' | 'bezier' | 'straight';

export type LineTier = 'metro' | 'express';

export type LandmarkKind = 'hub' | 'biz' | 'edu' | 'res';

export interface RiverFeature {
  name: string;
  isMajor: boolean;
  wgs: [number, number][];
  gcj: [number, number][];
}

export interface Landmark {
  name: string;
  cityTag: string;
  kind: LandmarkKind;
  weight: number;
  wgs: [number, number];
  gcj: [number, number];
}

export interface CameraPreset {
  id: string;
  label: string;
  centerWgs: [number, number];
  zoom: number;
}

export interface CityZoneLabel {
  name: string;
  sublabel?: string;
  wgs: [number, number];
  major?: boolean;
}

export interface PresetLine {
  name: string;
  color: string;
  tier: LineTier;
  stations: {
    name: string;
    wgs: [number, number];
    gcj: [number, number];
  }[];
}

export interface RegionDataset {
  id: RegionId;
  name: string;
  shortName: string;
  subtitle: string;
  accentColor: string;
  centerWgs: [number, number];
  centerGcj: [number, number];
  zoom: number;
  bboxWgs: [number, number, number, number];
  cameras: CameraPreset[];
  cityZones: CityZoneLabel[];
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
  tier: LineTier;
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
  expressLineCount: number;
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
  version: 2;
  regionId: RegionId;
  lineGeometryMode: LineGeometryMode;
  stations: Station[];
  lines: MetroLine[];
}
