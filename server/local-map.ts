import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { overviewLevel, type Bounds, type MapData, type PlaceLabel, type Overview, type Position } from '../shared/model';
import { normalizeFeatures } from './osm';

const path = new URL('../data/korea.sqlite', import.meta.url);

export function hasLocalMap() {
  return existsSync(path);
}

function openIndex() {
  const database = new DatabaseSync(path, { readOnly: true });
  const updatedAt = database.prepare('SELECT updated FROM metadata').get()?.updated;
  const select = database.prepare(`
    SELECT id FROM extent
    WHERE extent.west <= ? AND extent.east >= ?
      AND extent.south <= ? AND extent.north >= ? AND extent.priority >= ?
    LIMIT 12001
  `);
  const bodies = database.prepare('SELECT id, body FROM shapes WHERE id IN (SELECT value FROM json_each(?))');
  return { select, bodies, updatedAt: typeof updatedAt === 'string' ? updatedAt : null };
}

let index: ReturnType<typeof openIndex> | undefined;
const decoder = new TextDecoder();

// Only retain row IDs and their response positions. Eviction/restarts fall back to a full response.
const windows = new Map<string, Map<number, number>>();

export function nearbyNamedRoads(bounds: Bounds) {
  if (!index && !hasLocalMap()) return [];
  index ??= openIndex();
  const [w,s,e,n] = bounds;
  const ids = index.select.all(e,w,n,s,0).map(row => Number(row.id));
  return index.bodies.all(JSON.stringify(ids)).flatMap(row => {
    const raw = JSON.parse(decoder.decode(row.body as Uint8Array));
    if (!raw.properties?.highway || !raw.properties.name || raw.geometry?.type !== 'LineString') return [];
    return normalizeFeatures([raw]);
  });
}

export function readLocalMap([west, south, east, north]: Bounds, base?: string): MapData | undefined {
  if (!index && !hasLocalMap()) return;
  index ??= openIndex();
  const area = (east - west) * (north - south);
  let priority = area > 0.003 ? 3 : area > 0.001 ? 2 : area > 0.00055 ? 1 : 0;
  let rows;
  do {
    rows = index.select.all(east, west, north, south, priority);
    priority++;
  } while (rows.length > 12000 && priority <= 4);
  const previous = base && windows.get(base) || undefined;
  const ids = rows.map(row => Number(row.id));
  const missing = previous ? ids.filter(id => !previous.has(id)) : ids;
  const bodies = new Map(index.bodies.all(JSON.stringify(missing)).map(row => [Number(row.id), row.body as Uint8Array]));
  const positions = new Map<number, number>();
  const order: number[] = [];
  const features: MapData['features'] = [];
  for (const id of ids) {
    const retained = previous?.get(id);
    if (retained === undefined) {
      const [feature] = normalizeFeatures([JSON.parse(decoder.decode(bodies.get(id)))]);
      if (!feature) continue;
      features.push(feature);
    }
    positions.set(id, positions.size);
    if (previous) order.push(retained ?? -1);
  }
  const token = randomUUID();
  if (windows.size >= 24) windows.delete(windows.keys().next().value!);
  windows.set(token, positions);
  return { source: 'osm', updatedAt: index.updatedAt, features, token, order: previous ? order : undefined };
}

const overviewPath = new URL('../data/overview.sqlite', import.meta.url);
const waterPath = new URL('../data/water.sqlite', import.meta.url);
let waterIndex: DatabaseSync | undefined;

export function readWater(bounds: Bounds, wide: boolean): MapData['features'] {
  if (!existsSync(waterPath)) return [];
  waterIndex ??= new DatabaseSync(waterPath, { readOnly: true });
  const [west, south, east, north] = bounds;
  const level = wide ? overviewLevel(bounds) : 4;
  const rows = waterIndex.prepare(`SELECT id,w,s,e,n,body FROM water
    WHERE w<=? AND e>=? AND s<=? AND n>=? AND lo<=? AND hi>=?`);
  return rows.all(east, west, north, south, level, level).map(row => ({
    id: `water/${row.id}`, kind: 'water',
    bounds: [Number(row.w), Number(row.s), Number(row.e), Number(row.n)],
    geometry: { type: 'Polygon', coordinates: JSON.parse(String(row.body)) },
  }));
}

export const hasOverview = existsSync(overviewPath);
let atlas: DatabaseSync | undefined;

export function readOverview(bounds: Bounds): MapData {
  const [w, s, e, n] = bounds;
  const level = overviewLevel(bounds);
  atlas ??= new DatabaseSync(overviewPath, { readOnly: true });
  const stamp = atlas.prepare('SELECT stamp FROM metadata').get()?.stamp;
  const lines: Overview['lines'] = [[], [], [], []];
  const rows = atlas.prepare(`SELECT kind, body FROM lines WHERE w <= ? AND e >= ?
    AND s <= ? AND n >= ? AND minLevel <= ? AND maxLevel >= ?`);
  for (const row of rows.iterate(e, w, n, s, level, level)) {
    lines[Number(row.kind)].push(JSON.parse(decoder.decode(row.body as Uint8Array)));
  }
  const towns = atlas.prepare(`SELECT name,x,y FROM towns WHERE x BETWEEN ? AND ?
    AND y BETWEEN ? AND ? AND level <= ? ORDER BY level, name LIMIT 160`)
    .all(w, e, s, n, level).map(row => ({ name: String(row.name), position: [Number(row.x), Number(row.y)] as Position }));
  return { source: 'osm', updatedAt: stamp ? (Number(stamp) ? new Date(Number(stamp)*1000).toISOString() : String(stamp)) : null,
    features: [], overview: { scale: [120,550,2200,10000][level], lines, towns } };
}

const labelPath = new URL('../data/labels.sqlite', import.meta.url);
let labels: DatabaseSync | undefined;
export function placeLabels([w,s,e,n]: Bounds): PlaceLabel[] {
  if (!existsSync(labelPath) || Math.max(e-w,n-s) > 0.22) return [];
  labels ??= new DatabaseSync(labelPath, { readOnly: true });
  const span = Math.max(e-w,n-s);
  const rank = span > 0.075 ? 1 : span > 0.035 ? 3 : span > 0.014 ? 4 : 6;
  const rows = labels.prepare(`SELECT name,kind,(w+e)/2 x,(s+n)/2 y FROM labels
    WHERE w<=? AND e>=? AND s<=? AND n>=? AND rank<=?
    ORDER BY CASE WHEN rank=0 THEN 2 ELSE rank END, abs(w-?)+abs(s-?) LIMIT 230`)
    .all(e,w,n,s,rank,(e+w)/2,(n+s)/2);
  return rows.map(r => ({name:String(r.name), kind:r.kind as PlaceLabel['kind'], position:[Number(r.x),Number(r.y)]}));
}
