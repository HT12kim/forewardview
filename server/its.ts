import { SaxesParser } from 'saxes';
import { contains, type Bounds, type Camera, type CameraData, type StreamKind } from '../shared/model';

type Row = Record<string, unknown>;

export function safeWebUrl(raw: unknown) {
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* No usable URL. */ }
  return null;
}

function getKind(row: Row, url: string | null): StreamKind {
  const format = String(row.cctvformat ?? '').toLowerCase();
  if (/mjpeg|motion.?jpeg/.test(format)) return 'mjpeg';
  if (/hls|m3u8/.test(format) || /\.m3u8(?:[?#]|$)/i.test(url ?? '')) return 'hls';
  if (/mp4|webm/.test(format)) return 'video';
  if (/jpg|jpeg|png/.test(format)) return 'image';
  return (['unknown', 'hls', 'video', 'image', 'hls', 'video'] as const)[Number(row.cctvtype)] ?? 'unknown';
}

function parseItsXml(xml: string) {
  const parser = new SaxesParser();
  const response: Record<string, unknown> = {};
  const rows: Row[] = [];
  const stack: string[] = [];
  let root = '';
  let row: Row = {};
  let value = '';
  parser.on('doctype', () => { throw new Error('Unsupported ITS XML doctype'); });
  parser.on('opentag', tag => {
    stack.push(tag.name);
    if (stack.length === 1) root = tag.name;
    if (stack.length === 2 && tag.name === 'data') row = {};
    value = '';
  });
  parser.on('text', text => { value += text; });
  parser.on('cdata', text => { value += text; });
  parser.on('closetag', tag => {
    if (stack.length === 3 && stack[1] === 'data') row[tag.name] = value.trim();
    if (stack.length === 2) {
      if (tag.name === 'data') rows.push(row);
      else response[tag.name] = value.trim();
    }
    stack.pop();
    value = '';
  });
  parser.write(xml).close();
  if (root !== 'response' || !(rows.length || response.datacount === '0')) throw new Error('Invalid ITS XML response');
  return { response: { ...response, data: rows } };
}

export function normalizeIts(payload: unknown, bounds: Bounds, now = new Date()): CameraData {
  const envelope = (typeof payload === 'string' ? parseItsXml(payload) : payload) as { response?: { data?: Row[] | Row; datacount?: number | string; coordtype?: number | string } };
  const response = envelope?.response;
  const data = response?.data;
  // ITS JSON uses an object for a single result and omits data for zero results.
  let rows: Row[];
  if (Array.isArray(data)) rows = data;
  else if (data && typeof data === 'object' && Number(response?.datacount) === 1) rows = [data];
  else if (data == null && (response?.datacount === 0 || response?.datacount === '0')) rows = [];
  else throw new Error('ITS 응답 형식을 확인할 수 없습니다.');
  if (response?.coordtype != null && Number(response.coordtype) !== 1) {
    throw new Error('ITS 좌표계를 확인할 수 없습니다.');
  }
  const cameras = new Map<string, Camera>();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const position: Camera['position'] = [Number(row.coordx), Number(row.coordy)];
    const name = typeof row.cctvname === 'string' ? row.cctvname.trim() : '';
    if (!position.every(Number.isFinite) || !contains(bounds, position) || !name) continue;
    const id = 'its:' + [name, ...position.map(value => value.toFixed(6))].join(':');
    const url = safeWebUrl(row.cctvurl);
    cameras.set(id, {
      id, name, position, location: String(row.roadname || name),
      agency: '국토교통부 ITS', url, kind: getKind(row, url),
      updatedAt: typeof row.filecreatetime === 'string' && row.filecreatetime.trim() ? row.filecreatetime.trim() : null,
    });
  }
  return { source: 'its', updatedAt: now.toISOString(), cameras: Array.from(cameras.values()) };
}

export function itsRequest(bounds: Bounds, type: string, apiKey: string, cctvType = '4') {
  const [minX, minY, maxX, maxY] = bounds;
  const url = new URL('https://openapi.its.go.kr:9443/cctvInfo');
  url.search = new URLSearchParams({
    apiKey, type, cctvType, getType: 'json',
    minX: String(minX), maxX: String(maxX), minY: String(minY), maxY: String(maxY),
  }).toString();
  return url;
}

export function itsErrorKind(status: number, payload: unknown) {
  const code = typeof payload === 'string'
    ? payload.match(/<resultCode>\s*(\d+)\s*<\/resultCode>/i)?.[1]
    : String((payload as { header?: { resultCode?: unknown } } | null)?.header?.resultCode ?? '');
  if (code === '4001' || status === 429) return 'quota';
  if (code === '4005' || status === 401 || status === 403) return 'auth';
}
