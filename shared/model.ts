export type Position = [lng: number, lat: number];
export type Bounds = [west: number, south: number, east: number, north: number];
export type CameraView = { center: Position; zoom: number };
export type Layers = { traffic: boolean; labels: boolean; buildings: boolean; roads: boolean; water: boolean; cctv: boolean };
export type StreamKind = 'hls' | 'video' | 'image' | 'mjpeg' | 'unknown';
export type Camera = {
  id: string;
  name: string;
  position: Position;
  roadPosition?: Position;
  /** Local road tangent toward the northern half-plane, clockwise degrees. */
  roadNorthBearing?: number;
  /** Reachable highway destinations along (+1) or against (-1) roadNorthBearing. */
  roadDirections?: Record<string, 1 | -1>;
  /** Direction labels preferred when interpreting partially legible captions. */
  roadEnds?: string[];
  location: string;
  agency: string;
  url: string | null;
  kind: StreamKind;
  updatedAt: string | null;
};
export type Area = { id: string; name: string; district: string; center: Position; zoom: number };
export type Place = { name: string; address: string; position: Position; link?: string };
export type Geometry =
  | { type: 'Polygon'; coordinates: Position[][] }
  | { type: 'MultiPolygon'; coordinates: Position[][][] }
  | { type: 'LineString'; coordinates: Position[] };
export type Feature = {
  id: string;
  kind: 'building' | 'road' | 'water' | 'park';
  geometry: Geometry;
  name?: string;
  height?: number;
  estimated?: boolean;
  width?: number;
  rank?: number;
  bounds: Bounds;
};
export type MapData = { surfaces?: Feature[]; labels?: PlaceLabel[]; token?: string; order?: number[]; overview?: Overview; source: 'osm' | 'demo'; updatedAt: string | null; features: Feature[] };
export type CameraData = { source: 'its'; warning?: string; updatedAt: string | null; cameras: Camera[] };
export type Config = { traffic?: boolean; overview?: boolean; cctv: boolean; embed: boolean; geocode: boolean; places: boolean };
export const areas: Area[] = [
  { id: 'seoul', name: '서울시청', district: '서울특별시 중구', center: [126.9783882, 37.5666103], zoom: 16.25 },
  { id: 'jeonju', name: '전주시청', district: '전북특별자치도 전주시', center: [127.1480, 35.8242], zoom: 16.25 },
];
export const initialView: CameraView = { center: areas[0].center, zoom: 14 };
export const cameraPortal = 'https://www.its.go.kr/map/cctv';

export function contains(bounds: Bounds, [lng, lat]: Position) {
  return lng >= bounds[0] && lng <= bounds[2] && lat >= bounds[1] && lat <= bounds[3];
}

export function intersects(a: Bounds, b: Bounds) {
  return a[0] <= b[2] && a[1] <= b[3] && a[2] >= b[0] && a[3] >= b[1];
}

export function featureBounds(geometry: Geometry): Bounds {
  const points = geometry.type === 'Polygon' ? geometry.coordinates.flat()
    : geometry.type === 'MultiPolygon' ? geometry.coordinates.flat(2) : geometry.coordinates;
  return points.reduce<Bounds>(([w,s,e,n],[x,y]) => [Math.min(w,x),Math.min(s,y),Math.max(e,x),Math.max(n,y)],
    [Infinity, Infinity, -Infinity, -Infinity]);
}

export type Overview = {
  scale: number;
  lines: Position[][][];
  towns: { name: string; position: Position }[];
};
export function detailBounds(b: Bounds) {
  return b[0] >= 123 && b[1] >= 32 && b[2] <= 133 && b[3] <= 40 &&
    b[2] - b[0] <= 0.12 + 1e-9 && b[3] - b[1] <= 0.10 + 1e-9;
}

export function overviewLevel(b: Bounds) {
  const span = Math.max(b[2] - b[0], b[3] - b[1]);
  return span > 2 ? 0 : span > 0.55 ? 1 : span > 0.18 ? 2 : 3;
}

// An order entry references the last complete window, or consumes one newly transmitted feature.
export function expandMap(data: MapData, previous?: MapData): MapData {
  if (!data.order) return data;
  let cursor = 0;
  const features = data.order.map(i => {
    const feature = i === -1 ? data.features[cursor++] : previous?.features[i];
    if (!feature) throw new Error('지도 변경 데이터를 읽을 수 없습니다.');
    return feature;
  });
  return { ...data, order: undefined, features };
}

export type PlaceLabel = {
  name: string;
  position: Position;
  kind: 'district' | 'station' | 'landmark' | 'park' | 'shop' | 'road' | 'building' | 'water';
};
export type Traffic = {
  links?: RoadLink[];
  updatedAt: string | null;
  lines: Position[][][];
  partial: boolean;
};
export const trafficColors = ['#179861', '#ed9c09', '#e23d36'];

export type MapAction = { id: number; type: 'country' | 'in' | 'out' };
export type RoadLink = {
  id:string; road:string; from:string; to:string; rank:number; grade:number;
  speed:number; time:number; path:Position[];
};
