import {localProjection} from '../shared/geo';
import type {Camera, Position} from '../shared/model';
import type {Captions} from './cameraSector';

// City reference points from the local OSM overview index (towns, WGS84).
const cities:Record<string,Position>={
  서울:[126.9782914,37.5666791], 부산:[129.0752365,35.1799528],
  인천:[126.7052,37.456], 강릉:[128.8988291,37.7563612],
};

// In right-hand traffic, the right-hand lanes move away from the viewer.
// Vehicles on the left travel toward the viewer, so reverse that vector.
export function sectorBearing({left,right}:Captions,origin:Position,roadNorthBearing?:number,directions?:Camera['roadDirections']) {
  if (left===right) return;
  if (directions) {
    if (roadNorthBearing==null || !Number.isFinite(roadNorthBearing)) return;
    const toward=right && directions[right];
    const approaching=left && directions[left];
    if (toward && approaching && toward===approaching) return;
    const sign=right ? toward : approaching && -approaching;
    if (!sign) return;
    return (roadNorthBearing+(sign>0?0:180)+360)%360;
  }
  const local=localProjection(origin);
  const vectors:Position[]=[];
  for (const side of ['left','right'] as const) {
    const city=side==='left'?left:right;
    if (!city || !Object.hasOwn(cities,city)) continue;
    const [east,south]=local.forward(cities[city]);
    const length=Math.hypot(east,south);
    // A city centre very close to the camera is an unreliable reference.
    if (!(length>=2000)) continue;
    const sign=side==='right'?1:-1;
    vectors.push([sign*east/length,-sign*south/length]);
  }
  if (!vectors.length) return;
  if (roadNorthBearing!=null && Number.isFinite(roadNorthBearing)) {
    const angle=roadNorthBearing*Math.PI/180;
    const votes=vectors.map(([x,y])=>x*Math.sin(angle)+y*Math.cos(angle))
      .filter(dot=>Math.abs(dot)>=.15);
    // No clear orientation, or two contradictory readings.
    if (!votes.length || votes.some(dot=>dot*votes[0]<0)) return;
    return (roadNorthBearing+(votes[0]>0?0:180)+360)%360;
  }
  const [east,north]=vectors.reduce(([x,y],[u,v])=>[x+u,y+v],[0,0]);
  if (Math.hypot(east,north)<.7*vectors.length) return;
  return (Math.atan2(east,north)*180/Math.PI+360)%360;
}
