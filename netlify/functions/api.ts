import { handleApi } from '../../server/api';
import { cctvBridgeToken } from '../../server/cctv-bridge';

async function forwardCctv(request: Request, url: URL, origin: string, key: string) {
  const started = performance.now();
  try {
    const target = new URL('/api/cctv', origin);
    if (target.protocol !== 'https:') throw new Error('Invalid CCTV bridge scheme');
    for (const name of ['bbox', 'road']) {
      const value = url.searchParams.get(name);
      if (value !== null) target.searchParams.set(name, value);
    }
    const response = await fetch(target, {
      headers: { Authorization: `Bearer ${cctvBridgeToken(key)}` },
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(18000)]),
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      console.warn(JSON.stringify({ event: 'cctv_bridge_bad_response', status: response.status, elapsedMs: Math.round(performance.now() - started) }));
      return Response.json({ error: 'CCTV 목록 서버에서 올바른 응답을 받지 못했습니다.', code: 'CCTV_BRIDGE_RESPONSE' }, { status: 502 });
    }
    return new Response(await response.text(), {
      status: response.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const code = (error as { cause?: { code?: string } })?.cause?.code;
    console.warn(JSON.stringify({ event: 'cctv_bridge_failed', networkCode: code, elapsedMs: Math.round(performance.now() - started) }));
    return Response.json({ error: 'CCTV 목록 서버에 연결하지 못했습니다.', code: 'CCTV_BRIDGE_TRANSPORT' }, { status: 502 });
  }
}

export default async function api(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const bridge = process.env.ITS_CCTV_BRIDGE_URL?.trim() ||
    (url.hostname === 'forwardview.netlify.app' ? 'https://ht-macmini.taildb4256.ts.net:10000' : undefined);
  const key = process.env.ITS_API_KEY?.trim();
  if (request.method === 'GET' && url.pathname === '/api/cctv' && bridge && key) {
    return forwardCctv(request, url, bridge, key);
  }
  let response: Response | undefined;
  let status = 500;
  let headers: Record<string, string> = {};
  await handleApi(
    { url: url.pathname + url.search, method: request.method, headers: {} },
    {
      get headersSent() { return response !== undefined; },
      writeHead(code, values) {
        status = code;
        headers = values;
      },
      write() { throw new Error('Netlify API uses JSON responses'); },
      end(body) {
        response = new Response(typeof body === 'string' ? body : body && new Uint8Array(body), { status, headers });
      },
    },
    request.signal,
  );
  return response ?? Response.json({ error: 'API 요청이 중단됐습니다.' }, { status: 503 });
}

export const config = { path: '/api/*' };
