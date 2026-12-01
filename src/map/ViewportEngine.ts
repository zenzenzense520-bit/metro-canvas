import Map from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';
import XYZ from 'ol/source/XYZ';
import { fromLonLat, toLonLat } from 'ol/proj';
import type DragPan from 'ol/interaction/DragPan';
import { gcj02ToWgs84, wgs84ToGcj02 } from '../geo/coord';
import type { BasemapStyle } from '../types';

export class ViewportEngine {
  private host: HTMLElement;
  private olEl: HTMLDivElement;
  private olMap: Map;

  private amapLayer: TileLayer<XYZ>;
  private arcgisDarkBaseLayer: TileLayer<XYZ>;
  private arcgisDarkRefLayer: TileLayer<XYZ>;
  private osmLayer: TileLayer<OSM>;

  private currentStyle: BasemapStyle;
  private centerWgs: [number, number];
  private zoom: number;
  private showRefLabels = true;
  private onChange: () => void;

  constructor(
    host: HTMLElement,
    initialCenterWgs: [number, number],
    initialZoom: number,
    initialStyle: BasemapStyle,
    onChange: () => void
  ) {
    this.host = host;
    this.centerWgs = [...initialCenterWgs];
    this.zoom = initialZoom;
    this.currentStyle = initialStyle;
    this.onChange = onChange;

    this.olEl = document.createElement('div');
    this.olEl.className = 'map-engine-layer';
    this.host.appendChild(this.olEl);

    // 高德中文路网瓦片（GCJ-02），配合 CSS 滤镜切换高德暗黑 / 高德标准
    this.amapLayer = new TileLayer({
      source: new XYZ({
        url: 'https://webrd0{1-4}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
        crossOrigin: 'anonymous',
        maxZoom: 18,
      }),
      visible: false,
    });

    // ArcGIS Dark Gray Canvas（WGS-84，无水印）
    this.arcgisDarkBaseLayer = new TileLayer({
      source: new XYZ({
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        crossOrigin: 'anonymous',
        maxZoom: 16,
      }),
      visible: false,
    });
    this.arcgisDarkRefLayer = new TileLayer({
      source: new XYZ({
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        crossOrigin: 'anonymous',
        maxZoom: 16,
      }),
      visible: false,
    });

    // OSM 标准街道瓦片（WGS-84）
    this.osmLayer = new TileLayer({
      source: new OSM({ crossOrigin: 'anonymous' }),
      visible: false,
    });

    const initialCoord = this.wgsToMapCoord(this.centerWgs);
    this.olMap = new Map({
      target: this.olEl,
      layers: [
        this.amapLayer,
        this.arcgisDarkBaseLayer,
        this.arcgisDarkRefLayer,
        this.osmLayer,
      ],
      controls: [],
      view: new View({
        center: initialCoord,
        zoom: this.zoom,
        minZoom: 10,
        maxZoom: 18,
      }),
    });

    this.olMap.getView().on(['change:center', 'change:resolution'], () => {
      const view = this.olMap.getView();
      const c = view.getCenter();
      if (c) {
        this.centerWgs = this.mapCoordToWgs(c);
      }
      this.zoom = view.getZoom() ?? this.zoom;
      this.onChange();
    });

    this.applyStyleVisibility();
  }

  private isGcjStyle(style: BasemapStyle = this.currentStyle): boolean {
    return style.startsWith('amap-');
  }

  private wgsToMapCoord(wgs: [number, number]): number[] {
    const lonlat = this.isGcjStyle() ? wgs84ToGcj02(wgs) : wgs;
    return fromLonLat(lonlat);
  }

  private mapCoordToWgs(coord: number[]): [number, number] {
    const ll = toLonLat(coord);
    const pt: [number, number] = [ll[0], ll[1]];
    return this.isGcjStyle() ? gcj02ToWgs84(pt) : pt;
  }

  public getStyle(): BasemapStyle {
    return this.currentStyle;
  }

  public isLightBackground(): boolean {
    return (
      this.currentStyle === 'amap-light' ||
      this.currentStyle === 'osm-light' ||
      this.currentStyle === 'schematic-light'
    );
  }

  public isSchematic(): boolean {
    return this.currentStyle.startsWith('schematic-');
  }

  public setStyle(style: BasemapStyle): void {
    const prevGcj = this.isGcjStyle(this.currentStyle);
    const savedWgs: [number, number] = [...this.centerWgs];
    this.currentStyle = style;
    const nextGcj = this.isGcjStyle(style);

    if (prevGcj !== nextGcj) {
      this.centerWgs = savedWgs;
      this.olMap.getView().setCenter(this.wgsToMapCoord(savedWgs));
    }
    this.applyStyleVisibility();
    this.onChange();
  }

  public setBasemapLabels(show: boolean): void {
    this.showRefLabels = show;
    if (this.currentStyle === 'arcgis-dark') {
      this.arcgisDarkRefLayer.setVisible(show);
    }
    // 高德瓦片 style=7 不含过多小商业 POI（仅路网地名），style=8 含路网地名
    if (this.isGcjStyle()) {
      this.amapLayer.setSource(
        new XYZ({
          url: show
            ? 'https://webrd0{1-4}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}'
            : 'https://webrd0{1-4}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}',
          crossOrigin: 'anonymous',
          maxZoom: 18,
        })
      );
    }
  }

  public getBasemapLabelsEnabled(): boolean {
    return this.showRefLabels;
  }

  private applyStyleVisibility(): void {
    const isSchem = this.isSchematic();
    this.olEl.style.opacity = isSchem ? '0' : '1';

    this.amapLayer.setVisible(this.currentStyle === 'amap-dark' || this.currentStyle === 'amap-light');
    this.arcgisDarkBaseLayer.setVisible(this.currentStyle === 'arcgis-dark');
    this.arcgisDarkRefLayer.setVisible(this.currentStyle === 'arcgis-dark' && this.showRefLabels);
    this.osmLayer.setVisible(this.currentStyle === 'osm-dark' || this.currentStyle === 'osm-light');

    // 通过 CSS 滤镜将标准高德/OSM 底图渲染为暗黑极简沙盘底图（不影响前景 Canvas 线路）
    const useDarkFilter = this.currentStyle === 'amap-dark' || this.currentStyle === 'osm-dark';
    this.host.classList.toggle('basemap-dark-filter', useDarkFilter);
    this.olMap.updateSize();
  }

  public setView(centerWgs: [number, number], zoom: number): void {
    this.centerWgs = [...centerWgs];
    this.zoom = zoom;
    const view = this.olMap.getView();
    view.setCenter(this.wgsToMapCoord(centerWgs));
    view.setZoom(zoom);
    this.onChange();
  }

  public zoomBy(delta: number): void {
    const view = this.olMap.getView();
    const next = Math.max(10, Math.min(18, (view.getZoom() ?? this.zoom) + delta));
    view.animate({ zoom: next, duration: 160 });
  }

  public getZoom(): number {
    return this.zoom;
  }

  public getCenterWgs(): [number, number] {
    return [...this.centerWgs];
  }

  public setDragEnabled(enabled: boolean): void {
    this.olMap.getInteractions().forEach((inter) => {
      if ('setActive' in inter && inter.constructor.name === 'DragPan') {
        (inter as DragPan).setActive(enabled);
      }
    });
  }

  public resize(): void {
    this.olMap.updateSize();
  }

  public project(wgs: [number, number]): [number, number] {
    const px = this.olMap.getPixelFromCoordinate(this.wgsToMapCoord(wgs));
    if (px) return [px[0], px[1]];
    return [0, 0];
  }

  public unproject(px: number, py: number): [number, number] {
    const coord = this.olMap.getCoordinateFromPixel([px, py]);
    if (coord) return this.mapCoordToWgs(coord);
    return [...this.centerWgs];
  }

  public metersPerPixel(): number {
    const latRad = (this.centerWgs[1] * Math.PI) / 180;
    return (156543.03392 * Math.cos(latRad)) / Math.pow(2, this.zoom);
  }

  public destroy(): void {
    this.olMap.setTarget(undefined);
  }
}
