import type { Feature, PlaceLabel } from '../shared/model';

export function detailLabels(points: PlaceLabel[], features: Feature[], zoom: number) {
  const labels = [...points];
  const seen = new Set(points.map(p => p.name));
  const named = features.filter(f => f.name && f.name.length <= 30 && (f.kind !== 'building' || zoom >= 16))
    .sort((a,b) => (b.rank ?? 0) - (a.rank ?? 0));
  for (const f of named) {
    if (seen.has(f.name!)) continue;
    seen.add(f.name!);
    const [w,s,e,n] = f.bounds;
    const line = f.geometry.type === 'LineString' ? f.geometry.coordinates : null;
    labels.push({ name:f.name!, kind:f.kind,
      position: line ? line[Math.floor(line.length/2)] : [(w+e)/2,(s+n)/2] });
    if (labels.length >= 400) break;
  }
  return labels;
}
