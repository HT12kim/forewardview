import proj4 from 'proj4';
import type { Bounds, CameraView, Position } from './model';

export function localProjection(origin: Position) {
  const transform = proj4('EPSG:4326',
    `+proj=aeqd +lat_0=${origin[1]} +lon_0=${origin[0]} +datum=WGS84 +units=m +no_defs`);
  return {
    forward(point: Position): Position {
      const [east, north] = transform.forward(point);
      return [east, -north];
    },
    inverse(x: number, z: number): Position {
      return transform.inverse([x, -z]) as Position;
    },
  };
}

export function metersPerPixel({ center, zoom }: CameraView) {
  return 156543.033928 * Math.cos(center[1] * Math.PI / 180) / 2 ** zoom;
}

const radians = Math.PI / 180;
const mercatorY = (latitude: number) => Math.asinh(Math.tan(latitude * radians));

export function rotateMapOffset([x,y]: Position, degrees: number): Position {
  const angle = degrees * radians;
  return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
}

export function mapOffsetPosition({center, zoom}: CameraView, [x,y]: Position): Position {
  const world = 256 * 2 ** zoom;
  return [center[0] + x * 360 / world,
    Math.atan(Math.sinh(mercatorY(center[1]) - y * 2 * Math.PI / world)) / radians];
}

export function mapPositionOffset({center, zoom}: CameraView, position: Position): Position {
  const world = 256 * 2 ** zoom;
  return [(position[0] - center[0]) * world / 360,
    (mercatorY(center[1]) - mercatorY(position[1])) * world / (2 * Math.PI)];
}

export const locationHeightRatio = .9;

export function gpsFollowCenter(position: Position, zoom: number, height: number, heading = 0): Position {
  return mapOffsetPosition({center:position,zoom}, rotateMapOffset([0,height * (.5 - locationHeightRatio)], heading));
}

export function gpsCourse(from: Position, to: Position, minimumDistance: number) {
  const east = (to[0] - from[0]) * Math.cos((from[1] + to[1]) * radians / 2);
  const north = to[1] - from[1];
  if (Math.hypot(east,north) * 111_195 < minimumDistance) return undefined;
  return (Math.atan2(east,north) / radians + 360) % 360;
}

export function clampZoom(zoom: number) {
  return Math.max(6.5, Math.min(19.5, zoom));
}

export function viewportBounds(view: CameraView, width: number, height: number): Bounds {
  const projection = localProjection(view.center);
  const scale = metersPerPixel(view);
  const radius = Math.min(3500, Math.hypot(width, height) * scale * 0.74);
  const [west, south] = projection.inverse(-radius, radius);
  const [east, north] = projection.inverse(radius, -radius);
  return [west, south, east, north];
}

// Quantize outwards so small pans reuse the same response. Keep ITS bounds independent.
export function mapWindow([w,s,e,n]: Bounds) {
  const size = Math.max(e-w, n-s);
  const wide = size > 0.055;
  const step = 2 ** Math.floor(Math.log2(Math.max(size, 0.001) / 8));
  const bounds: Bounds = [Math.max(123, Math.floor(w/step)*step), Math.max(32, Math.floor(s/step)*step),
    Math.min(133, Math.ceil(e/step)*step), Math.min(40, Math.ceil(n/step)*step)];
  return { bounds, wide };
}
