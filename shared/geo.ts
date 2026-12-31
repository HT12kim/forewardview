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

export function gpsFollowCenter(position: Position, zoom: number, height: number): Position {
  const latitude = position[1] * Math.PI / 180;
  const northing = Math.asinh(Math.tan(latitude));
  // Move the map center north by one quarter of the viewport in Web Mercator.
  const offset = (height / 4) * 2 * Math.PI / (256 * 2 ** zoom);
  return [position[0], Math.atan(Math.sinh(northing + offset)) * 180 / Math.PI];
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
