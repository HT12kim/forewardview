import {placeCameraOnRoad} from './cameraRoad';
import { traffic, TrafficError } from './traffic';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { placeLabels, hasLocalMap, readLocalMap, hasOverview, readOverview, readWater } from './local-map';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { detailBounds, contains, intersects, type Bounds, type CameraData, type MapData, type Position } from '../shared/model';
import { normalizeOsm, osmQuery } from './osm';
import { itsErrorKind, itsRequest, normalizeIts, safeWebUrl } from './its';

const compress = promisify(gzip);
const env = process.env;
const itsKey = env.ITS_API_KEY?.trim();
const config = {
  traffic: Boolean(env.ITS_TRAFFIC_KEY?.trim() || itsKey),
  cctv: Boolean(itsKey),
  embed: env.ITS_EMBED_ENABLED === 'true',
  geocode: Boolean(env.NAVER_MAP_CLIENT_ID && env.NAVER_MAP_CLIENT_SECRET),
  places: Boolean(env.NAVER_SEARCH_CLIENT_ID && env.NAVER_SEARCH_CLIENT_SECRET),
};
const snapshots = await Promise.all([
  { file: 'seoul', bounds: [126.9700, 37.5600, 126.9867, 37.5732] as Bounds },
  { file: 'jeonju', bounds: [127.1396, 35.8175, 127.1564, 35.8309] as Bounds },
].map(async ({ file, bounds }) => {
  try {
    return { bounds, data: JSON.parse(await readFile(resolve('data', `${file}.json`), 'utf8')) as MapData };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return null;
  }
}));

class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

function json(res: ApiResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBounds(url: URL, wide = false): Bounds {
  const raw = url.searchParams.get('bbox')?.split(',');
  const b = raw?.map(Number) as Bounds | undefined;
  if (!b || raw?.some(value => !value.trim()) || b.length !== 4 || !b.every(Number.isFinite)
    || b[0] < 123 || b[1] < 32 || b[2] > 133 || b[3] > 40
    || b[2] <= b[0] || b[3] <= b[1] || (!wide && !detailBounds(b))) {
    throw new ApiError(400, '조회 범위가 너무 넓거나 대한민국 영역을 벗어났습니다.');
  }
  return b;
}

async function upstream(url: URL | string, label: string, signal: AbortSignal, options: RequestInit = {}) {
  try {
    const response = await fetch(url, { redirect: 'error', ...options, signal: AbortSignal.any([signal, AbortSignal.timeout(14000)]) });
    if (response.status === 401 || response.status === 403) throw new ApiError(502, `${label} 인증 또는 접근 권한을 확인하세요.`);
    if (response.status === 429) throw new ApiError(503, `${label} 호출 한도를 초과했습니다.`);
    if (!response.ok) throw new ApiError(502, `${label} 응답 오류 (HTTP ${response.status}).`);
    return await response.json();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, `${label}에 연결하지 못했거나 응답 형식이 올바르지 않습니다.`);
  }
}

const geometryCache = new Map<string, { expires: number; data: MapData }>();

async function geometry(bounds: Bounds, signal: AbortSignal, base?: string, snapshotOnly = false) {
  const local = snapshotOnly ? null : readLocalMap(bounds, base);
  if (local) return local;
  const snapshot = snapshots.find(item => item && contains(item.bounds, [bounds[0], bounds[1]])
    && contains(item.bounds, [bounds[2], bounds[3]]))
    ?? (snapshotOnly || !env.OVERPASS_URL ? snapshots.find(item => item && intersects(bounds, item.bounds)) : null);
  if (snapshot) return { ...snapshot.data, features: snapshot.data.features.filter(feature => intersects(bounds, feature.bounds)),
    limited: !contains(snapshot.bounds, [bounds[0], bounds[1]]) || !contains(snapshot.bounds, [bounds[2], bounds[3]]) };
  if (snapshotOnly) throw new ApiError(503, '전국 축소 지도 색인이 없습니다. 지도를 확대하세요.');
  if (!env.OVERPASS_URL) throw new ApiError(503, '이 구역의 지형 스냅샷이 없습니다. 추가 구역 조회에는 Overpass 설정이 필요합니다.');
  const cacheKey = bounds.join(',');
  const cached = geometryCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.data;
  const payload = await upstream(env.OVERPASS_URL, 'OpenStreetMap Overpass', signal, {
    method: 'POST', body: new URLSearchParams({ data: osmQuery(bounds) }),
  });
  if (!Array.isArray(payload?.elements) || payload.remark) throw new ApiError(502, '공간정보 조회가 완료되지 않았습니다.');
  const data = normalizeOsm(payload);
  if (geometryCache.size >= 40) geometryCache.delete(geometryCache.keys().next().value!);
  geometryCache.set(cacheKey, { expires: Date.now() + 300_000, data });
  return data;
}

const itsFeedCache = new Map<string, { expires: number; feed: CameraData }>();
let itsQuotaUntil = 0;

function quotaError() {
  return new ApiError(503, 'ITS 월간 API 호출 한도를 초과했습니다. 국가교통정보센터의 인증키 상세정보에서 월 호출 한도를 증설해 주세요.', 'ITS_QUOTA');
}

function itsNetworkCode(error: unknown): string | undefined {
  const codes = new Set<string>();
  const visit = (value: unknown, depth: number) => {
    if (depth > 3 || !value || typeof value !== 'object') return;
    const { code, cause, errors } = value as { code?: unknown; cause?: unknown; errors?: unknown };
    if (typeof code === 'string' && /^(?:UND_ERR_[A-Z_]+|E[A-Z0-9_]+|CERT_[A-Z_]+|ERR_TLS_[A-Z_]+|DEPTH_ZERO_SELF_SIGNED_CERT)$/.test(code)) {
      codes.add(code);
    }
    visit(cause, depth + 1);
    if (Array.isArray(errors)) errors.slice(0, 8).forEach(item => visit(item, depth + 1));
  };
  visit(error, 0);
  return [...codes].join(',') || undefined;
}

async function fetchIts(bounds: Bounds, type: string, key: string, cctvType: string, signal: AbortSignal, trial: boolean) {
  const cacheKey = [trial, type, cctvType, ...bounds].join(',');
  const cached = itsFeedCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.feed;
  const started = performance.now();
  const timeout = AbortSignal.timeout(14000);
  let response: Response | undefined;
  let payload: unknown;
  let phase = 'connect';
  const reportFailure = (reason: string, networkCode?: string) => {
    console.warn(JSON.stringify({
      event: 'its_cctv_failed', roadType: type, trial, phase, reason, networkCode,
      elapsedMs: Math.round(performance.now() - started), upstreamStatus: response?.status,
    }));
  };
  try {
    response = await fetch(itsRequest(bounds, type, key, cctvType), {
      redirect: 'error', signal: AbortSignal.any([signal, timeout]),
    });
    phase = 'read_body';
    const body = (await response.text()).trim();
    phase = 'parse_body';
    payload = body.startsWith('{') ? JSON.parse(body) : body;
  } catch (error) {
    const networkCode = itsNetworkCode(error);
    const reason = signal.aborted ? 'request_cancelled'
      : timeout.aborted ? 'deadline_exceeded'
      : networkCode?.includes('TIMEOUT') || networkCode?.includes('ETIMEDOUT') ? 'network_timeout'
      : phase === 'parse_body' ? 'invalid_json' : 'transport_failed';
    reportFailure(reason, networkCode);
    const code = reason === 'deadline_exceeded' || reason === 'network_timeout'
      ? 'ITS_TIMEOUT' : reason === 'invalid_json' ? 'ITS_INVALID_RESPONSE' : 'ITS_TRANSPORT';
    const message = code === 'ITS_TIMEOUT' ? 'ITS CCTV 서버 응답 시간이 초과됐습니다.'
      : code === 'ITS_INVALID_RESPONSE' ? 'ITS CCTV 응답 형식이 올바르지 않습니다.'
      : 'ITS CCTV 서버에 연결하지 못했습니다.';
    throw new ApiError(502, message, code);
  }
  phase = 'upstream_response';
  const kind = itsErrorKind(response.status, payload);
  if (kind === 'quota') {
    reportFailure('quota');
    if (!trial) itsQuotaUntil = Date.now() + 15 * 60_000;
    throw quotaError();
  }
  if (kind === 'auth') {
    reportFailure('auth');
    throw new ApiError(502, 'ITS CCTV 인증키 또는 접근 권한을 확인하세요.', 'ITS_AUTH');
  }
  if (!response.ok) {
    reportFailure('http_error');
    throw new ApiError(502, `ITS CCTV 응답 오류 (HTTP ${response.status}).`, 'ITS_HTTP');
  }
  let feed: CameraData;
  try { feed = normalizeIts(payload, bounds); }
  catch {
    reportFailure('invalid_payload');
    throw new ApiError(502, 'ITS 응답 형식 또는 좌표계를 확인할 수 없습니다.', 'ITS_INVALID_RESPONSE');
  }
  if (!trial) feed.cameras = feed.cameras.map(placeCameraOnRoad);
  if (itsFeedCache.size >= 64) itsFeedCache.delete(itsFeedCache.keys().next().value!);
  itsFeedCache.set(cacheKey, { expires: Date.now() + 30_000, feed });
  return feed;
}

async function cameras(bounds: Bounds, signal: AbortSignal, trial = false, expressway = false, publish?: (feed: CameraData) => void): Promise<CameraData> {
  const key = trial ? 'test' : itsKey;
  if (!key) throw new ApiError(503, 'ITS API 키 미설정');
  const configured = trial ? ['ex'] : Array.from(new Set((env.ITS_ROAD_TYPES || 'ex,its').split(',').map(value => value.trim())));
  if (!configured.every(value => value === 'its' || value === 'ex')) throw new ApiError(503, 'ITS 도로 유형 설정 오류');
  const types = expressway ? configured.filter(t=>t==='ex') : configured;
  if (!types.length) throw new ApiError(503, '고속도로 CCTV 조회가 서버 설정에서 꺼져 있습니다.');
  const cctvType = trial ? '4' : env.ITS_CCTV_TYPE || '4';
  if (!['1', '2', '3', '4', '5'].includes(cctvType)) throw new ApiError(503, 'ITS CCTV 형식 설정 오류');
  if (!trial && Date.now() < itsQuotaUntil) throw quotaError();
  const results = await Promise.allSettled(types.map(async type => {
    const feed = await fetchIts(bounds, type, key, cctvType, signal, trial);
    if (types.length > 1 && !signal.aborted && feed.cameras.length) publish?.(feed);
    return feed;
  }));
  const quota = results.find(result => result.status === 'rejected' && result.reason instanceof ApiError && result.reason.code === 'ITS_QUOTA');
  if (quota?.status === 'rejected') throw quota.reason;
  const feeds = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  const failure = results.find(result => result.status === 'rejected');
  if (!feeds.length) throw failure?.reason;
  const warning = failure ? '일부 도로 유형 조회 실패' : undefined;
  const merged = new Map(feeds.flatMap(feed => feed.cameras.map(camera => [camera.id, camera] as const)));
  return { source: 'its', warning, updatedAt: feeds[0].updatedAt, cameras: Array.from(merged.values()) };
}

function naverHeaders(client?: string, secret?: string) {
  return { 'X-NCP-APIGW-API-KEY-ID': client ?? '', 'X-NCP-APIGW-API-KEY': secret ?? '' };
}
const mapHeaders = naverHeaders(env.NAVER_MAP_CLIENT_ID, env.NAVER_MAP_CLIENT_SECRET);

async function search(url: URL, signal: AbortSignal) {
  const query = url.searchParams.get('q')?.trim();
  if (!query || query.length > 100) throw new ApiError(400, '검색어를 1~100자로 입력하세요.');
  const mode = url.searchParams.get('mode');
  if (mode === 'address' && config.geocode) {
    const endpoint = new URL('https://maps.apigw.ntruss.com/map-geocode/v2/geocode');
    endpoint.search = new URLSearchParams({ query, count: '5' }).toString();
    const payload = await upstream(endpoint, 'NAVER 주소 검색', signal, { headers: mapHeaders });
    if (!Array.isArray(payload.addresses)) throw new ApiError(502, 'NAVER 주소 검색 응답 오류');
    return { places: payload.addresses.flatMap((row: Record<string, string>) => {
      const position: Position = [Number(row.x), Number(row.y)];
      const address = row.roadAddress || row.jibunAddress;
      return contains([123,32,133,40], position) && address ? [{ name: address, address, position }] : [];
    }) };
  }
  if (mode === 'place' && config.places) {
    const endpoint = new URL('https://naverapihub.apigw.ntruss.com/search/v1/local');
    endpoint.search = new URLSearchParams({ query, display: '5' }).toString();
    const payload = await upstream(endpoint, 'NAVER 장소 검색', signal, {
      headers: naverHeaders(env.NAVER_SEARCH_CLIENT_ID, env.NAVER_SEARCH_CLIENT_SECRET),
    });
    if (!Array.isArray(payload.items)) throw new ApiError(502, 'NAVER 장소 검색 응답 오류');
    return { places: payload.items.flatMap((row: Record<string, string>) => {
      const position: Position = [Number(row.mapx) / 1e7, Number(row.mapy) / 1e7];
      return contains([123,32,133,40], position) && typeof row.title === 'string'
        ? [{ name: row.title.replace(/<\/?b>/gi, ''), address: row.roadAddress || row.address, position,
          link: safeWebUrl(row.link) ?? `https://map.naver.com/p/search/${encodeURIComponent(row.title.replace(/<\/?b>/gi, ''))}` }] : [];
    }) };
  }
  throw new ApiError(503, '이 검색 유형의 NAVER 키 미설정');
}

async function reverse(url: URL, signal: AbortSignal) {
  if (!config.geocode) throw new ApiError(503, 'NAVER 주소 변환 키 미설정');
  const raw = url.searchParams.get('position')?.split(',');
  const position = raw?.map(Number) as Position | undefined;
  if (!position || position.length !== 2 || !contains([123, 32, 133, 40], position)) throw new ApiError(400, '올바른 위경도를 입력하세요.');
  const endpoint = new URL('https://maps.apigw.ntruss.com/map-reversegeocode/v2/gc');
  endpoint.search = new URLSearchParams({ coords: position.join(','), orders: 'roadaddr,addr', output: 'json' }).toString();
  const payload = await upstream(endpoint, 'NAVER 좌표 변환', signal, { headers: mapHeaders });
  const item = payload.results?.[0];
  const address = item ? [item.region?.area1?.name, item.region?.area2?.name,
    item.name === 'addr' && item.region?.area3?.name, item.land?.name,
    [item.land?.number1, item.land?.number2].filter(Boolean).join('-')].filter(Boolean).join(' ') : '';
  return { address };
}


interface ApiResponse {
  readonly headersSent: boolean;
  writeHead(status: number, headers: Record<string, string>): void;
  write(body: string): void;
  end(body?: string | Buffer): void;
}

interface ApiRequest {
  url?: string;
  method?: string;
  headers: { accept?: string; 'accept-encoding'?: string };
}

export async function handleApi(req: ApiRequest, res: ApiResponse, signal: AbortSignal) {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const path = url.pathname;
    if (req.method !== 'GET') throw new ApiError(405, 'GET 요청만 지원합니다.');
    if (path === '/api/config') return json(res, 200, { ...config, offlineMap: hasLocalMap(), overview: hasOverview });
    if (path === '/api/traffic' || path === '/api/ahead') {
      const bounds = readBounds(url, true);
      const detail = path === '/api/ahead';
      if (detail && Math.max(bounds[2]-bounds[0],bounds[3]-bounds[1])>0.3)
        throw new ApiError(400,'전방 탐색 범위 초과');
      try {
        const data = await traffic(bounds,env.ITS_TRAFFIC_KEY?.trim() || itsKey,signal,detail);
        const body = JSON.stringify(data);
        const zip = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
        const payload = zip ? await compress(body,{level:1}) : body;
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store',...(zip ? {'Content-Encoding':'gzip'} : {})});
        return res.end(payload);
      } catch (error) {
        throw new ApiError(503,error instanceof TrafficError ? error.message : 'ITS 소통정보 연결 또는 응답 오류');
      }
    }
    if (path === '/api/geometry' || path === '/api/overview') {
      const wide = path === '/api/overview';
      const bounds = readBounds(url, wide);
      const data = wide && hasOverview
        ? readOverview(bounds)
        : await geometry(bounds, signal, url.searchParams.get('base') || undefined, !detailBounds(bounds));
      const body = JSON.stringify({ ...data, surfaces: readWater(bounds, wide), labels: placeLabels(bounds) });
      const zipped = body.length > 2048 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
      const payload = zipped ? await compress(body, { level: 1 }) : body;
      if (signal.aborted) return;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding',
        'Cache-Control': 'private, max-age=300', ...(zipped ? { 'Content-Encoding': 'gzip' } : {}) });
      return res.end(payload);
    }
    if (path === '/api/cctv/trial') {
      const feed = await cameras([127.119, 37.425, 127.128, 37.433], signal, true);
      return json(res, 200, { ...feed, cameras: feed.cameras.map(camera => ({ ...camera, url: null })) });
    }
    if (path === '/api/cctv') {
      const bounds = readBounds(url);
      const expressway = url.searchParams.get('road') === 'ex';
      if (req.headers.accept !== 'application/x-ndjson') {
        return json(res, 200, await cameras(bounds, signal, false, expressway));
      }
      function writeCameraUpdate(update: {data: CameraData; done: boolean} | {error: string; code?: string}) {
        if (!res.headersSent) res.writeHead(200, {
          'Content-Type':'application/x-ndjson; charset=utf-8', 'Cache-Control':'no-store', Vary:'Accept',
        });
        res.write(JSON.stringify(update) + '\n');
      }
      try {
        const data = await cameras(bounds, signal, false, expressway, partial => {
          writeCameraUpdate({data:partial, done:false});
        });
        if (!signal.aborted) writeCameraUpdate({data, done:true});
      } catch (error) {
        if (!res.headersSent) throw error;
        if (!signal.aborted) writeCameraUpdate(error instanceof ApiError
          ? {error:error.message, code:error.code} : {error:'ITS 조회를 완료하지 못했습니다.'});
      }
      return res.end();
    }
    if (path === '/api/search') return json(res, 200, await search(url, signal));
    if (path === '/api/reverse') return json(res, 200, await reverse(url, signal));
    throw new ApiError(404, '요청한 경로를 찾을 수 없습니다.');
  } catch (error) {
    if (signal.aborted) return;
    if (error instanceof ApiError) return json(res, error.status, { error: error.message, code: error.code });
    return json(res, 500, { error: '서버에서 요청을 처리하지 못했습니다.' });
  }
}
