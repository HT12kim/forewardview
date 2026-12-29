import { useEffect, useState, useRef } from 'react';
import { expandMap, type MapData, type Bounds, type CameraData } from '../shared/model';

function apiError(status: number, body: {error?: string; code?: string} | null) {
  const fallback = status === 404
    ? 'API 경로를 찾을 수 없습니다. 배포의 서버 함수 또는 연결 설정을 확인하세요 (HTTP 404).'
    : `API 요청에 실패했습니다 (HTTP ${status}).`;
  return Object.assign(new Error(body?.error || fallback), { code: body?.code });
}

export async function request<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw apiError(res.status, body);
  if (!body) throw new Error('API 응답을 읽을 수 없습니다.');
  return body as T;
}

type CameraUpdate = {data?: CameraData; done?: boolean; error?: string; code?: string};

export async function fetchCameras(url: string, signal: AbortSignal, previous?: CameraData,
  publish?: (data: CameraData) => void): Promise<CameraData> {
  const res = await fetch(url, {signal, headers:{Accept:'application/x-ndjson'}});
  if (!res.ok || !res.headers.get('content-type')?.includes('application/x-ndjson')) {
    const data = await res.json().catch(() => null);
    if (!res.ok) throw apiError(res.status, data);
    if (!data) throw new Error('ITS CCTV 응답을 읽을 수 없습니다.');
    return data;
  }
  if (!res.body) throw new Error('ITS CCTV 응답이 비어 있습니다.');
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const known = new Map(previous?.cameras.map(camera => [camera.id, camera] as const));
  let buffer = '';
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const update: CameraUpdate = JSON.parse(line);
        if (update.error) throw Object.assign(new Error(update.error), {code:update.code});
        if (!update.data) continue;
        if (update.done) return update.data;
        for (const camera of update.data.cameras) known.set(camera.id, camera);
        publish?.({...update.data, cameras:[...known.values()]});
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  throw new Error('ITS CCTV 조회가 중단됐습니다.');
}

export type Load<T> = { data?: T; loading: boolean; error?: string; errorCode?: string };

async function fetchMap(url: string, signal: AbortSignal, last?: MapData) {
  const reuse = url.startsWith('/api/geometry?') && last?.token;
  const data = await request<MapData>(reuse ? url + '&base=' + encodeURIComponent(reuse) : url, signal);
  return expandMap(data, last);
}

export function useMapRegion(endpoint: 'geometry' | 'overview', bounds: Bounds | undefined, enabled: boolean) {
  return useRegion<MapData & { limited?: boolean }>(endpoint, bounds, enabled, 0, fetchMap);
}

export function useRegion<T>(endpoint: string, bounds: Bounds | undefined, enabled: boolean, refresh = 0,
  load: (url: string, signal: AbortSignal, previous?: T, publish?: (data:T) => void) => Promise<T> = request<T>): Load<T> {
  const [state, setState] = useState<Load<T>>({ loading: false });
  const last = useRef<T | undefined>(undefined);
  const query = bounds?.join(',');
  useEffect(() => {
    if (!enabled || !query) {
      last.current = undefined;
      setState({ loading: false });
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setState(previous => ({ data: previous.data, loading: true }));
      load(`/api/${endpoint}?bbox=${query}`, controller.signal, last.current, data => {
        if (!controller.signal.aborted) setState({data, loading:true});
      })
        .then(data => { if (!controller.signal.aborted) { last.current = data; setState({ loading: false, data }); } })
        .catch(error => {
          if (!controller.signal.aborted) setState({ loading: false, error: error.message, errorCode: error.code });
        });
    }, endpoint === 'cctv' ? 60 : endpoint === 'traffic' ? 700 : 40);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [endpoint, query, enabled, refresh, load]);
  return state;
}
