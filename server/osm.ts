import convert from 'osmtogeojson';
import { featureBounds, type Bounds, type Feature, type Geometry, type MapData } from '../shared/model';

const roadStyles: Record<string, [number, number]> = {
  motorway: [24, 4], trunk: [20, 4], primary: [17, 4], secondary: [13, 3],
  tertiary: [9, 3], residential: [6, 2], unclassified: [6, 2],
  living_street: [4, 2], pedestrian: [5, 2], service: [3.2, 1],
  footway: [1.5, 0], path: [1.2, 0], steps: [1.5, 0], cycleway: [2, 1],
};

export function osmQuery([w, s, e, n]: Bounds) {
  const box = `(${s},${w},${n},${e})`;
  return `[out:json][timeout:18];(way["building"]${box};relation["building"]["type"="multipolygon"]${box};way["highway"]${box};way["natural"="water"]${box};way["waterway"~"river|stream|canal"]${box};way["leisure"~"park|garden"]${box};);out geom;`;
}

export function normalizeOsm(payload: { elements: unknown[]; osm3s?: { timestamp_osm_base?: string } }): MapData {
  const features = normalizeFeatures(convert(payload, { flatProperties: true }).features);
  return { source: 'osm', updatedAt: payload.osm3s?.timestamp_osm_base ?? null, features };
}

type RawFeature = { id: string | number; geometry: unknown; properties: Record<string, string> };

export function normalizeFeatures(raw: Iterable<RawFeature>) {
  const features: Feature[] = [];
  for (const feature of raw) {
    const geometry = feature.geometry as Geometry;
    if (!geometry || !['Polygon', 'MultiPolygon', 'LineString'].includes(geometry.type)) continue;
    const tags = feature.properties || {};
    if ((tags.tunnel && tags.tunnel !== 'no') || tags.location === 'underground') continue;
    if (tags.military || tags.landuse === 'military' || ['military', 'bunker'].includes(tags.building)) continue;
    const fields = { id: String(feature.id), geometry, bounds: featureBounds(geometry), name: tags.name || undefined };
    if (!fields.bounds.every(Number.isFinite)) continue;
    if (tags.building && tags.building !== 'no' && geometry.type !== 'LineString') {
      const rawHeight = String(tags.height ?? '').match(/^([\d.]+)\s*(?:m)?$/);
      const measured = Number(rawHeight?.[1]);
      const levels = Number(tags['building:levels']);
      const estimated = !(measured > 0);
      const height = estimated ? (levels > 0 ? levels * 3.2 : 10) : measured;
      if (Number.isFinite(height)) features.push({ ...fields, kind: 'building', height, estimated });
    } else if (tags.highway && geometry.type === 'LineString') {
      const [width, rank] = roadStyles[tags.highway] ?? [4, 1];
      features.push({ ...fields, kind: 'road', width, rank });
    } else if (tags.natural === 'water' || tags.waterway) {
      features.push({ ...fields, kind: 'water', width: tags.waterway === 'river' ? 14 : 5 });
    } else if (tags.leisure && geometry.type !== 'LineString') {
      features.push({ ...fields, kind: 'park' });
    }
  }
  return features;
}
