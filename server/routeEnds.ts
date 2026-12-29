import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import type {Camera, Position} from '../shared/model';
import {localProjection} from '../shared/geo';

type Sign=1|-1;
type Directions=NonNullable<Camera['roadDirections']>;

// These are caption destinations. One direction may be labelled with the
// connecting route's terminal rather than the nearest interchange.
const pairs:Record<string,[string[],string[]]>={
  경부:[['부산'],['서울']], 서해안:[['목포'],['서울']], 영동:[['인천'],['강릉']],
  호남:[['순천'],['천안','논산']], 논산천안:[['논산','순천'],['천안']],
  중부:[['남이'],['하남']], 제2중부:[['이천'],['하남']],
  중부내륙:[['창원','내서'],['양평']], 중앙:[['부산'],['춘천']],
  남해:[['순천'],['부산']], 경인:[['인천'],['서울']],
  서산영덕:[['서산','당진'],['영덕']], 익산장수:[['익산'],['장수','포항']],
  대구포항:[['대구','익산'],['포항']], 평택제천:[['평택'],['제천','영월']],
  통영대전:[['통영'],['대전']], 대구부산:[['부산'],['대구']],
};
let towns:Map<string,Position[]>|undefined;
function references() {
  if(towns) return towns;
  const path=new URL('../data/overview.sqlite',import.meta.url);
  if(!existsSync(path)) return new Map<string,Position[]>();
  const db=new DatabaseSync(path,{readOnly:true});
  const result=new Map<string,Position[]>();
  try {
    for(const row of db.prepare("SELECT name,x,y FROM towns WHERE level=0 OR name LIKE '%읍'").all()){
      const name=String(row.name).replace(/(특별자치시|광역시|특별시|시|읍)$/,'');
      const list=result.get(name)??[];
      list.push([Number(row.x),Number(row.y)]);
      result.set(name,list);
    }
  } finally {db.close();}
  towns=result;
  return result;
}

export function addRouteEnds(name:string,origin:Position,north:number,directions:Directions) {
  const national=/^국도\d+호$/.test(name);
  const pair=pairs[name] ?? (/^[가-힣]{4}$/.test(name) && !/순환|지선/.test(name)
    ? [[name.slice(0,2)],[name.slice(2)]] : undefined);
  const ends:string[]=[];
  if(!national && !pair) return ends;
  const local=localProjection(origin),theta=north*Math.PI/180;
  const points=references();
  function projected(city:string,limit:number) {
    const matches=new Set<Sign>();
    for(const point of points.get(city)??[]) {
      if(Math.abs(point[1]-origin[1])*110>limit || Math.abs(point[0]-origin[0])*85>limit) continue;
      const [east,south]=local.forward(point);
      const distance=Math.hypot(east,south);
      if(distance<2000 || distance>limit*1000) continue;
      const dot=(east*Math.sin(theta)-south*Math.cos(theta))/distance;
      if(Math.abs(dot)>.42) matches.add(dot>0?1:-1);
    }
    return matches.size===1 ? [...matches][0] : undefined;
  }
  if(national) {
    // National roads use local city pairs that change along the route.
    for(const [city] of points) {
      const side=projected(city,45);
      if(!side) continue;
      directions[city]??=side;
      if(directions[city]===side) ends.push(city);
    }
    return ends;
  }
  if(!pair) return ends;
  const [start,end]=pair;
  const a=directions[start[0]],b=directions[end[0]];
  if(a && a===b) return ends;
  // Connected road distances take priority on bends. On broken sections
  // require the two independent endpoint projections to agree.
  let sign:Sign|undefined=a ?? (b ? (b===1?-1:1) : undefined);
  if(!sign) {
    const left=projected(start[0],550),right=projected(end[0],550);
    if(!left || !right || left===right) return ends;
    sign=left;
  }
  for(const city of [...start,...end]) {
    const side=start.includes(city)?sign:sign===1?-1:1;
    if(directions[city] && directions[city]!==side) continue;
    directions[city]=side;
    ends.push(city);
  }
  return ends;
}
