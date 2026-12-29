import {localProjection} from '../shared/geo';
import {contains,type Bounds,type Camera,type Position,type RoadLink} from '../shared/model';
type Direction = { origin: Position; degrees: number };

export const distance=(value:number)=>value>=995?(value/1000).toFixed(1)+' km':Math.max(10,Math.round(value/10)*10)+' m';
export const horizon = 10000;
export type Section = RoadLink & {start:number; end:number};
export type Feed = {camera:Camera; distance:number; anchor:Position};

export function roadWindow([x,y]:Position):Bounds {
  const midX=Math.round(x*50)*.02,midY=Math.round(y*50)*.02;
  return [Math.max(123,midX-.14),Math.max(32,midY-.115),Math.min(133,midX+.14),Math.min(40,midY+.115)];
}

// Project onto directed line segments. Distances are measured along the road.
function project(path:Position[], point:Position, degrees?:number) {
  let best={distance:Infinity,offset:0,index:0,point,score:Infinity};
  let offset=0;
  for(let i=1;i<path.length;i++){
    const [x,y]=path[i-1], dx=path[i][0]-x, dy=path[i][1]-y;
    const length=Math.hypot(dx,dy);
    if (!length) continue;
    const t=Math.max(0,Math.min(1,((point[0]-x)*dx+(point[1]-y)*dy)/(length*length)));
    const p:Position=[x+t*dx,y+t*dy];
    const distance=Math.hypot(p[0]-point[0],p[1]-point[1]);
    const alignment=degrees==null?1:Math.cos(Math.atan2(dx,-dy)-degrees*Math.PI/180);
    const score=distance+35*(1-alignment);
    if (alignment>=Math.SQRT1_2 && score<best.score) best={distance,offset:offset+t*length,index:i,point:p,score};
    offset+=length;
  }
  return best;
}
const gap=(a:Position,b:Position)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

export function forwardRoad(links:RoadLink[], direction:Direction, now=Date.now()):Section[] {
  const local=localProjection(direction.origin);
  const outgoing=new Map<string,RoadLink[]>();
  const starts=[];
  for (const link of links) {
    if (now-link.time>900000 || link.time>now+60000 || link.path.length<2) continue;
    const connections=outgoing.get(link.from) ?? [];
    connections.push(link);
    outgoing.set(link.from,connections);
    const [x,y]=direction.origin;
    if (!link.path.some((p,i)=>i && Math.min(p[0],link.path[i-1][0])<=x+.001 &&
      Math.max(p[0],link.path[i-1][0])>=x-.001 && Math.min(p[1],link.path[i-1][1])<=y+.001 &&
      Math.max(p[1],link.path[i-1][1])>=y-.001)) continue;
    const path=link.path.map(local.forward);
    const snap=project(path,[0,0],direction.degrees);
    if (snap.distance<=45) starts.push({link,snap,path});
  }
  starts.sort((a,b)=>a.snap.score-b.snap.score);
  const first=starts[0];
  if (!first || starts.some(s=>s.link.road!==first.link.road && s.snap.score-first.snap.score<6)) return [];
  const sections:Section[]=[];
  let link=first.link, path=[first.snap.point,...first.path.slice(first.snap.index)], distance=0;
  const used=new Set<string>();
  while (distance<horizon && !used.has(link.id)) {
    used.add(link.id);
    const start=distance;
    const points:Position[]=[local.inverse(...path[0])];
    for (let i=1;i<path.length && distance<horizon;i++) {
      const a=path[i-1], b=path[i], length=gap(a,b);
      if (!length) continue;
      const fraction=Math.min(1,(horizon-distance)/length);
      distance+=length*fraction;
      points.push(local.inverse(a[0]+fraction*(b[0]-a[0]),a[1]+fraction*(b[1]-a[1])));
    }
    if (distance>start) sections.push({...link,path:points,start,end:distance});
    const next=(outgoing.get(link.to) ?? []).filter(l=>l.road===link.road && l.rank===link.rank &&
      l.to!==link.from && !used.has(l.id) && gap(path.at(-1)!,local.forward(l.path[0]))<=25);
    if (next.length!==1) break;
    link=next[0];
    path=link.path.map(local.forward);
  }
  return sections;
}

export function firstJam(sections:Section[]) {
  const start=sections.findIndex(s=>s.grade===2);
  if (start<0) return;
  let last=start;
  while (sections[last+1]?.grade===2) last++;
  return {start:sections[start].start,end:sections[last].end,open:last===sections.length-1};
}

// Round outwards, then split only if the ITS camera endpoint's size limit requires it.
export function cameraWindows(sections:Section[]):Bounds[] {
  if (!sections.length) return [];
  const points=sections.flatMap(s=>s.path);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const w=Math.max(123,Math.floor((Math.min(...xs)-.002)*100)/100);
  const e=Math.min(133,Math.ceil((Math.max(...xs)+.002)*100)/100);
  const s=Math.max(32,Math.floor((Math.min(...ys)-.002)*100)/100);
  const n=Math.min(40,Math.ceil((Math.max(...ys)+.002)*100)/100);
  const xx=e-w>.12 ? [w,(w+e)/2,e] : [w,e];
  const yy=n-s>.10 ? [s,(s+n)/2,n] : [s,n];
  return xx.slice(1).flatMap((x,i)=>yy.slice(1).map((y,j):Bounds=>[xx[i],yy[j],x,y]));
}

const roadKey=(s:string)=>s.replace(/[\s·-]/g,'').replace(/(고속도로|고속국도|고속선|선)$/,'');
export function forwardFeeds(sections:Section[], cameras:Camera[]):Feed[] {
  if (!sections.length) return [];
  const local=localProjection(sections[0].path[0]);
  const path=sections.flatMap(s=>s.path.map(local.forward));
  const road=roadKey(sections[0].road);
  const choices:Feed[]=[];
  for (const camera of cameras) {
    if (!contains([123,32,133,40],camera.position)) continue;
    const label=camera.name.match(/^\[([^\]]+)\]/)?.[1];
    if (label && roadKey(label)!==road) continue;
    const snap=project(path,local.forward(camera.position));
    if (snap.distance>(label?150:45) || snap.offset<=1 || snap.offset>=sections.at(-1)!.end-1) continue;
    choices.push({camera,distance:snap.offset,anchor:local.inverse(...snap.point)});
  }
  const sorted=choices.sort((a,b)=>a.distance-b.distance);
  const usable=sorted.filter(({camera:c})=>c.url && c.kind!=='unknown' &&
    !(globalThis.location?.protocol==='https:' && c.url.startsWith('http:')));
  const pool=usable.length ? usable : sorted;
  const jam=firstJam(sections);
  if (pool.length<=3) return pool;
  const selected=new Set<Feed>([pool[0]]);
  const far=pool.at(-1)!.distance;
  const targets=jam ? [jam.end,jam.start,far] : [far,far/2];
  for (const target of targets) {
    if (selected.size===3) break;
    selected.add(pool.reduce((a,b)=>Math.abs(b.distance-target)<Math.abs(a.distance-target)?b:a));
  }
  for (const f of pool) if (selected.size<3) selected.add(f);
  return pool.filter(f=>selected.has(f));
}
