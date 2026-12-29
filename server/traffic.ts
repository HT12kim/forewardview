import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { SaxesParser } from 'saxes';
import type { Bounds, Position, Traffic, RoadLink } from '../shared/model';

export class TrafficError extends Error {}
const path = new URL('../data/traffic.sqlite', import.meta.url);
let db: DatabaseSync | undefined;
const cache = new Map<string,{expires:number; data:Traffic}>();
let blocked: {until:number; reason:string} | undefined;

export function grade(rank:number, speed:number) {
  const [slow,free] = rank === 101 ? [40,80] : rank === 102 ? [30,60] : [15,30];
  return speed < slow ? 2 : speed < free ? 1 : 0;
}

function check(code:string) {
  if (code === '4005' || code === '4001') {
    const reason = code === '4005' ? 'ITS 소통정보 키 승인·권한 확인 필요 (4005)' : 'ITS 소통정보 호출 한도 초과 (4001)';
    blocked = {until:Date.now()+180000,reason};
    throw new TrafficError(reason);
  }
  if (code !== '0') throw new TrafficError('ITS 소통정보 응답 오류');
}

// Stream XML so even a national query retains only recent speeds, not the entire payload.
export async function parseFlow(response:Response, now:number) {
  const speeds = new Map<string, Pick<RoadLink,'speed'|'time'|'road'|'from'|'to'>>();
  if (!response.body) throw new TrafficError('ITS 소통정보 응답 없음');
  const parser = new SaxesParser();
  let value = '', code = '', id = '', speed = NaN, count = 0, total = NaN;
  const oldest = now-15*60000;
  parser.on('doctype', () => { throw new TrafficError('잘못된 ITS 응답'); });
  parser.on('comment', msg => { if (msg.includes('예시')) throw new TrafficError('ITS 예시 데이터는 표시하지 않습니다.'); });
  parser.on('opentag', tag => {
    value = '';
    if (tag.name === 'item') { id = ''; speed = NaN; stamp = road = from = to = ''; }
  });
  let stamp = '', road = '', from = '', to = '';
  parser.on('text', t => { value += t; });
  parser.on('cdata', t => { value += t; });
  parser.on('closetag', ({name}) => {
    const v = value.trim();
    if (name === 'resultCode') code = v;
    if (name === 'totalCount') total = Number(v);
    if (name === 'linkId') id = v;
    if (name === 'roadName') road = v;
    if (name === 'startNodeId') from = v;
    if (name === 'endNodeId') to = v;
    if (name === 'speed') speed = v ? Number(v) : NaN;
    if (name === 'createdDate') stamp = v.replace(/\D/g,'');
    if (name !== 'item') return;
    count++;
    if (!id || !(speed>0 && speed<=200) || stamp.length!==14) return;
    const time = Date.parse(stamp.replace(/(....)(..)(..)(..)(..)(..)/,'$1-$2-$3T$4:$5:$6+09:00'));
    if (time>=oldest && time<=now+60000 && time>(speeds.get(id)?.time ?? 0)) speeds.set(id,{speed,time,road,from,to});
  });
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    let first = '';
    while (true) {
      const {done,value:chunk} = await reader.read();
      if (done) break;
      if (first.length < 2048) first += chunk.slice(0,2048);
      if (first.trimStart().startsWith('{')) {
        check(first.match(/"resultCode"\s*:\s*"?(\d+)/)?.[1] ?? '');
        throw new TrafficError('ITS 소통정보 형식 오류');
      }
      parser.write(chunk);
    }
    parser.close();
  } finally { await reader.cancel().catch(()=>{}); }
  check(code);
  if (!response.ok || !Number.isFinite(total) || (total && !count)) throw new TrafficError('ITS 소통정보 형식 오류');
  if (count && !speeds.size) throw new TrafficError('최근 15분 이내의 유효한 통행속도가 없습니다.');
  return { speeds, partial:count < total };
}

export function joinFlow(database:DatabaseSync, [w,s,e,n]:Bounds, feed:Awaited<ReturnType<typeof parseFlow>>, detail=false): Traffic {
  const size = Math.max(e-w,n-s);
  const maxRank = size>2 ? 102 : size>0.5 ? 103 : 106;
  const lines: Position[][][] = [[],[],[]];
  const links: RoadLink[] = [];
  let newest = 0;
  const query = database.prepare(`SELECT id,rank,points FROM roads WHERE w<=? AND e>=? AND s<=? AND n>=? AND rank<=?`);
  // Only send road names that also pass through the coarse origin cell.
  const roads = new Set<string>();
  if (detail) {
    const x=(w+e)/2,y=(s+n)/2;
    const candidates=database.prepare('SELECT id FROM roads WHERE w<=? AND e>=? AND s<=? AND n>=?');
    for (const row of candidates.iterate(x+.018,x-.018,y+.018,y-.018)) {
      const entry=feed.speeds.get(String(row.id));
      if (entry) roads.add(entry.road);
    }
  }
  for (const row of query.iterate(e,w,n,s,maxRank)) {
    const measurement = feed.speeds.get(String(row.id));
    if (!measurement || (detail && !roads.has(measurement.road))) continue;
    const points:Position[] = JSON.parse(String(row.points));
    const threshold = size/1800;
    let last = points[0];
    const filtered = points.filter((p,i) => {
      if (i && i<points.length-1 && Math.abs(p[0]-last[0])+Math.abs(p[1]-last[1]) < threshold) return false;
      last = p;
      return true;
    });
    const rank = Number(row.rank), level = grade(rank,measurement.speed);
    if (detail) {
      if (measurement.road && measurement.from && measurement.to && points.length>1)
        links.push({...measurement,id:String(row.id),rank,grade:level,path:points});
    } else lines[level].push(filtered);
    newest = Math.max(newest,measurement.time);
  }
  return {lines,links:detail ? links : undefined,updatedAt:newest ? new Date(newest).toISOString() : null, partial:feed.partial};
}

export async function traffic(bounds:Bounds,key:string|undefined,signal:AbortSignal,detail=false) {
  if (!key || key === 'test') throw new TrafficError('ITS 소통정보 인증키 미설정');
  if (!existsSync(path)) throw new TrafficError('ITS 표준 도로 색인 미설치');
  const ref = (detail ? 'ahead:' : '') + bounds.join(',');
  const hit = cache.get(ref);
  if (hit && hit.expires>Date.now()) return hit.data;
  if (blocked && blocked.until>Date.now()) throw new TrafficError(blocked.reason);
  const [minX,minY,maxX,maxY] = bounds.map(String);
  const url = new URL('https://openapi.its.go.kr:9443/newTrafficInfo');
  url.search = new URLSearchParams({apiKey:key,type:'all',getType:'xml',minX,minY,maxX,maxY}).toString();
  const response = await fetch(url,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])});
  const feed = await parseFlow(response,Date.now());
  db ??= new DatabaseSync(path,{readOnly:true});
  const data = joinFlow(db,bounds,feed,detail);
  if (cache.size>=6) cache.delete(cache.keys().next().value!);
  cache.set(ref,{data,expires:Date.now()+120000});
  return data;
}
