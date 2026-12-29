import { areas, type Camera, type CameraView, type Position } from '../shared/model';
import { localProjection, metersPerPixel } from '../shared/geo';

export type CameraGroup = { id: string; position: Position; cameras: Camera[] };

export function clusterCameras(cameras: Camera[], view: CameraView, selected?: string): CameraGroup[] {
  const projection = localProjection(areas[0].center);
  const cell = metersPerPixel(view) * 82;
  const groups = new Map<string, Camera[]>();
  for (const camera of cameras) {
    const [x, z] = projection.forward(camera.roadPosition ?? camera.position);
    const key = camera.id === selected || view.zoom >= 18.5
      ? camera.id : `${Math.floor(x / cell)}:${Math.floor(z / cell)}`;
    const group = groups.get(key) ?? [];
    group.push(camera);
    groups.set(key, group);
  }
  return Array.from(groups, ([id, list]) => ({
    id, cameras: list,
    position: [list.reduce((sum, camera) => sum + (camera.roadPosition ?? camera.position)[0], 0) / list.length,
      list.reduce((sum, camera) => sum + (camera.roadPosition ?? camera.position)[1], 0) / list.length],
  }));
}
