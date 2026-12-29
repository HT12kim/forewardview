import { handleApi } from '../../server/api';

export default async function api(request: Request): Promise<Response> {
  const url = new URL(request.url);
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
