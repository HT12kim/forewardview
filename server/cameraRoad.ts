import {addRouteEnds} from './routeEnds';
import {existsSync} from 'node:fs';
import {DatabaseSync, type StatementSync} from 'node:sqlite';
import {localProjection} from '../shared/geo';
import type {Camera, Feature, Position} from '../shared/model';
import {nearbyNamedRoads} from './local-map';

const aliases:Record<string,string> = {
  제2영동:'광주원주', 당진영덕:'서산영덕', 서울외곽순환:'수도권제1순환',
  대전통영:'통영대전', 천안논산:'논산천안', 부산대구:'대구부산', 서울용인:'용인서울',
};
const sections:Record<string,string[]>={
  익산포항:['익산장수','대구포항'], 새만금포항:['새만금전주','익산장수','대구포항'],
  중부:['통영대전'], 중앙:['대구부산'], 동해:['부산포항','포항영덕'],
  호남:['논산천안'], 평택영월:['평택제천'], 영천상주:['상주영천'],
};
function roadName(label: string) {
  const name = label.replace(/[\s·-]/g,'').replace(/고속국도|고속도로/g,'').replace(/(?<!지)선$/,'');
  return Object.hasOwn(aliases,name) ? aliases[name] : name;
}

type RoadMatch = Pick<Camera,'roadPosition'|'roadDirections'|'roadEnds'> & {roadNorthBearing:number};
type Road = Pick<Feature,'kind'|'name'|'geometry'> & {km?:number[]; places?:string};

// Distances are measured along the connected carriageway, including beyond a fork.
// A ring may reach the same destination in both directions.
export function roadDirections(places:Record<string,number[]>,km:number,forward:1|-1) {
  const result:NonNullable<Camera['roadDirections']>={};
  for(const [city,offsets] of Object.entries(places)) {
    let ahead=Infinity,behind=Infinity;
    for(const offset of offsets) {
      const delta=offset-km;
      if (delta>=0) ahead=Math.min(ahead,delta);
      else behind=Math.min(behind,-delta);
    }
    if (Math.min(ahead,behind)<.6 || Math.abs(ahead-behind)<1) continue;
    result[city]=ahead<behind ? forward : forward===1 ? -1 : 1;
  }
  return result;
}

const path=new URL('../data/highways.sqlite',import.meta.url);
let blocks:StatementSync|undefined;
function highwayRoads([x,y]:Position):Road[] {
  if (!blocks && !existsSync(path)) return [];
  blocks ??= new DatabaseSync(path,{readOnly:true}).prepare(`
    SELECT name,places,points FROM blocks JOIN chains ON chains.id=blocks.chain
    WHERE west <= ? AND east >= ? AND south <= ? AND north >= ?`);
  return blocks.all(x+.0016,x-.0016,y+.0016,y-.0016).map(row=>{
    const points:[number,number,number][]=JSON.parse(String(row.points));
    return {kind:'road',name:String(row.name),places:String(row.places),km:points.map(p=>p[2]),
      geometry:{type:'LineString',coordinates:points.map(([lon,lat])=>[lon,lat])}};
  });
}

export function matchCameraRoad(camera: Camera, roads: Road[]): RoadMatch | undefined {
  const label = camera.name.match(/^\[([^\]]+)\]/)?.[1] ?? (camera.location !== camera.name ? camera.location : '');
  const name = roadName(label);
  if (!name) return;
  const local = localProjection(camera.position);
  let best = 120;
  let match: RoadMatch | undefined;
  let route: {name:string; places:string; km:number; forward:1|-1}|undefined;
  for (const road of roads) {
    if (road.kind !== 'road' || !road.name || road.geometry.type !== 'LineString') continue;
    const actual=roadName(road.name);
    if(actual!==name && !sections[name]?.includes(actual)) continue;
    const path = road.geometry.coordinates.map(local.forward);
    for (let i=1; i<path.length; i++) {
      const [x,y] = path[i-1];
      const dx = path[i][0]-x, dy = path[i][1]-y;
      const lengthSquared = dx*dx+dy*dy;
      if (!lengthSquared) continue;
      const t = Math.max(0,Math.min(1,-(x*dx+y*dy)/lengthSquared));
      const candidate: Position = [x+t*dx,y+t*dy];
      const distance = Math.hypot(...candidate);
      if (distance >= best || (!road.places && distance>=60)) continue;
      best = distance;
      const bearing = Math.atan2(dx,-dy)*180/Math.PI;
      const north=(bearing+270)%180-90;
      match = {roadPosition:distance<60 ? local.inverse(...candidate) : undefined,roadNorthBearing:north};
      route=road.places && road.km ? {
        name:actual,places:road.places,km:road.km[i-1]+t*(road.km[i]-road.km[i-1]),
        forward:Math.abs(bearing-north)<90 ? 1 : -1,
      } : undefined;
    }
  }
  if (match && route) {
    match.roadDirections=roadDirections(JSON.parse(route.places),route.km,route.forward);
    match.roadEnds=addRouteEnds(route.name,camera.position,match.roadNorthBearing,match.roadDirections);
  }
  return match;
}

export function snapCameraToNamedRoad(camera: Camera, roads: Feature[]) {
  return matchCameraRoad(camera,roads)?.roadPosition;
}

const roadPositions = new Map<string, RoadMatch | undefined>();
export function placeCameraOnRoad(camera: Camera): Camera {
  if (!camera.name.startsWith('[') && camera.location === camera.name) return camera;
  const key=JSON.stringify([camera.id,camera.position,camera.name,camera.location]);
  if (!roadPositions.has(key)) {
    const [x,y] = camera.position;
    let position: RoadMatch | undefined;
    try {
      position=matchCameraRoad(camera,highwayRoads(camera.position));
    } catch { /* The optional routing index can be rebuilt separately. */ }
    try {
      position ??= matchCameraRoad(camera, nearbyNamedRoads([x-.001,y-.001,x+.001,y+.001]));
    } catch {
      // The ITS coordinate remains usable if the optional road index is unavailable.
      return camera;
    }
    if (roadPositions.size >= 2048) roadPositions.delete(roadPositions.keys().next().value!);
    roadPositions.set(key, position);
  }
  const match = roadPositions.get(key);
  return match ? {...camera, ...match} : camera;
}
