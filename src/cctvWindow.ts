import {detailBounds, type Bounds} from '../shared/model';

// Reuse the same small request window for nearby pans. Display is always
// filtered against the exact viewport, independently of this buffer.
export function cctvWindow(bounds: Bounds): Bounds | undefined {
  if (!detailBounds(bounds)) return;
  for (const scale of [200, 1000]) {
    const rounded = bounds.map((value, i) =>
      (i < 2 ? Math.floor(value * scale) : Math.ceil(value * scale)) / scale,
    ) as Bounds;
    if (detailBounds(rounded)) return rounded;
  }
  return bounds;
}
