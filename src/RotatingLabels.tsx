import { useEffect, useMemo, useState } from 'react';
import { locationHeightRatio, mapPositionOffset, rotateMapOffset } from '../shared/geo';
import type { Bounds, CameraView, PlaceLabel } from '../shared/model';

type Row = [minZoom:number, kind:PlaceLabel['kind'], name:string, longitude:number, latitude:number];
type Props = {
  view:CameraView;
  heading:number;
  width:number;
  height:number;
  bounds:Bounds;
};

// Each file contains only OSM names and label anchors. Load overlapping regions on demand.
const sources = import.meta.glob<string>('../data/place-names/*.json', {
  query:'?url&no-inline', import:'default', eager:true,
});

function filesFor(bounds:Bounds, zoom:number) {
  const names = ['cities'];
  if (zoom >= 12) {
    for (let x=Math.floor(bounds[0]); x<=Math.floor(bounds[2]); x++) {
      for (let y=Math.floor(bounds[1]); y<=Math.floor(bounds[3]); y++) {
        names.push(x+'-'+y);
        if (zoom>=15) names.push(x+'-'+y+'-detail');
      }
    }
  }
  return names.map(name=>sources['../data/place-names/'+name+'.json']).filter(Boolean).join('|');
}

function layout(rows:Row[], {view,heading,width,height,bounds}:Props) {
  const [west,south,east,north] = bounds;
  const placed: {name:string; kind:string; x:number; y:number; halfWidth:number}[] = [];
  const names = new Set<string>();
  for (const [minZoom,kind,name,lng,lat] of rows) {
    if (minZoom>view.zoom) break;
    if (lng<west || lng>east || lat<south || lat>north || names.has(name)) continue;
    const [dx,dy] = rotateMapOffset(mapPositionOffset(view,[lng,lat]),-heading);
    const x = width/2+dx, y = height/2+dy;
    const halfWidth = name.length * (kind==='district' ? 7.5 : 6.5) + 6;
    if (x<halfWidth || x>width-halfWidth || y<16 || y>height-36) continue;
    if (x+halfWidth>width-62 && y<204) continue;
    if (x-halfWidth<144 && y>height-138 && y<height-38) continue;
    if (width<900 && x+halfWidth>width-140 && y>height-114) continue;
    if (Math.abs(dx)<halfWidth+12 && Math.abs(y-height*locationHeightRatio)<22) continue;
    if (placed.some(p=>Math.abs(p.y-y)<30 && Math.abs(p.x-x)<halfWidth+p.halfWidth+10)) continue;
    names.add(name);
    placed.push({name,kind,x,y,halfWidth});
    if (placed.length>=100) break;
  }
  return placed;
}

export function RotatingLabels(props:Props) {
  const files = filesFor(props.bounds,props.view.zoom);
  const [rows,setRows] = useState<Row[]>([]);
  const [error,setError] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    setError(false);
    async function load() {
      const regions = await Promise.all(files.split('|').map(async url=>{
        const response = await fetch(url,{signal:controller.signal});
        if (!response.ok) throw new Error('Place names unavailable');
        return await response.json() as Row[];
      }));
      if (!controller.signal.aborted) setRows(regions.flat().sort((a,b)=>a[0]-b[0]));
    }
    load().catch(()=>{ if (!controller.signal.aborted) setError(true); });
    return ()=>controller.abort();
  },[files]);
  const {view,heading,width,height,bounds} = props;
  const labels = useMemo(()=>layout(rows,{view,heading,width,height,bounds}),
    [rows,view,heading,width,height,bounds]);
  return <div className="upright-labels" aria-hidden="true">
    {labels.map(({name,kind,x,y})=><span key={name} className={'map-label poi '+kind}
      style={{left:x,top:y}}>{name}</span>)}
    {error && <span className="geometry-note">지명을 불러오지 못했습니다.</span>}
  </div>;
}
