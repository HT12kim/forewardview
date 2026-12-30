import { handleApi } from '../../server/api';
import { getStore } from '@netlify/blobs';
import { cctvBridgeToken, bridgeSignature, verifySignature, isTemporaryOrigin } from '../../server/cctv-bridge';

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
      headers: { Authorization: isTemporaryOrigin(origin)
        ? bridgeSignature(key, 'lookup', target.pathname + target.search)
        : `Bearer ${cctvBridgeToken(key)}` },
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(18000)]),
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      console.warn(JSON.stringify({ event: 'cctv_bridge_bad_response', status: response.status, elapsedMs: Math.round(performance.now() - started) }));
      return Response.json({ error: 'CCTV 목록 서버에서 올바른 응답을 받지 못했습니다.', code: 'CCTV_BRIDGE_RESPONSE' }, { status: 502 });
    }
    return new Response(await response.text(), {
      status: response.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-CCTV-Route': isTemporaryOrigin(origin) ? 'automatic-cloudflare' : 'fixed' },
    });
  } catch (error) {
    const code = (error as { cause?: { code?: string } })?.cause?.code;
    console.warn(JSON.stringify({ event: 'cctv_bridge_failed', networkCode: code, elapsedMs: Math.round(performance.now() - started) }));
    return Response.json({ error: 'CCTV 목록 서버에 연결하지 못했습니다.', code: 'CCTV_BRIDGE_TRANSPORT' }, { status: 502 });
  }
}

export default async function api(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const key = process.env.ITS_API_KEY?.trim();
  const production = url.hostname === 'forwardview.netlify.app';
  if (url.pathname === '/api/cctv/register') {
    const origin = request.headers.get('x-bridge-origin');
    if (!production || !key || request.method !== 'POST' || !isTemporaryOrigin(origin) ||
        !verifySignature(request.headers.get('authorization'), key, 'register', origin)) {
      return new Response(null, { status: 403 });
    }
    // Validate the new route from the caller's network before switching.
    const probe = await fetch(origin + '/api/cctv', {
      redirect:'error', signal:AbortSignal.timeout(6000),
    }).catch(() => null);
    await probe?.body?.cancel();
    if (probe?.status !== 401) return new Response(null, {status:502});
    await getStore('forwardview-bridge').setJSON('active', { origin, expires: Date.now() + 900000 });
    return new Response(null, { status: 204 });
  }
  if (request.method === 'GET' && url.pathname === '/api/cctv' && key) {
    const fixed = process.env.ITS_CCTV_BRIDGE_URL?.trim();
    if (fixed) return forwardCctv(request, url, fixed, key);
    if (production) {
      try {
        const lease = await getStore({name:'forwardview-bridge', consistency:'strong'}).get('active', { type:'json' });
        if (lease?.expires > Date.now() && isTemporaryOrigin(lease.origin)) {
          return forwardCctv(request, url, lease.origin, key);
        }
      } catch {
        console.warn('CCTV bridge registry unavailable');
      }
      return Response.json({ error:'CCTV 조회용 Mac 연결을 확인해 주세요.', code:'CCTV_BRIDGE_OFFLINE' },
        { status:503, headers:{ 'Cache-Control':'no-store' } });
    }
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
