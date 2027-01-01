import {matchesRoad} from '../shared/roadNames';
import type {Camera, Position} from '../shared/model';
import {horizon} from './ahead';

type Vertex = [longitude:number, latitude:number, metres:number];
export type RoadBlock = [chain:number, name:string, points:Vertex[]];

// The offsets in each OSM chain increase in the permitted direction of travel.
function nearest(points:Vertex[], [lng,lat]:Position, degrees?:number) {
  const scale = Math.cos(lat*Math.PI/180)*111320;
  let score = Infinity, offset = 0, distance = Infinity;
  for (let i=1; i<points.length; i++) {
    const a=points[i-1], b=points[i];
    if (lng<Math.min(a[0],b[0])-.0016 || lng>Math.max(a[0],b[0])+.0016 ||
        lat<Math.min(a[1],b[1])-.0012 || lat>Math.max(a[1],b[1])+.0012) continue;
    const x=(a[0]-lng)*scale, y=(a[1]-lat)*111195;
    const dx=(b[0]-a[0])*scale, dy=(b[1]-a[1])*111195;
    const length2=dx*dx+dy*dy;
    if (!length2) continue;
    const alignment=degrees===undefined ? 1 : Math.cos(Math.atan2(dx,dy)-degrees*Math.PI/180);
    if (alignment<Math.SQRT1_2) continue;
    const t=Math.max(0,Math.min(1,-(x*dx+y*dy)/length2));
    const gap=Math.hypot(x+t*dx,y+t*dy);
    const cost=gap+35*(1-alignment);
    if (cost<score) {
      score=cost;
      distance=gap;
      offset=a[2]+t*(b[2]-a[2]);
    }
  }
  return {score, distance, offset};
}

export function forwardCameras(blocks:RoadBlock[], origin:Position, degrees:number, cameras:Camera[]) {
  const starts=blocks.map(([chain,name,points])=>({chain,name,...nearest(points,origin,degrees)}))
    .filter(s=>s.distance<=35).sort((a,b)=>a.score-b.score);
  const start=starts[0];
  if (!start || starts.some(s=>s.chain!==start.chain && s.score-start.score<6)) return;
  const route=blocks.filter(([chain])=>chain===start.chain);
  const feeds:{camera:Camera; distance:number}[]=[];
  for (const camera of cameras) {
    const label=camera.name.match(/^\[([^\]]+)\]/)?.[1] ||
      (camera.location!==camera.name ? camera.location : undefined);
    if (label && !matchesRoad(label,start.name)) continue;
    const position=camera.roadPosition ?? camera.position;
    const snap=route.map(([, ,points])=>nearest(points,position)).sort((a,b)=>a.distance-b.distance)[0];
    const distance=snap.offset-start.offset;
    if (snap.distance>(label?100:15) || distance<=0 || distance>horizon) continue;
    feeds.push({camera,distance});
  }
  return feeds.sort((a,b)=>a.distance-b.distance).map(feed=>feed.camera);
}
