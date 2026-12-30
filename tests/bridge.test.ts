import test from 'node:test';
import assert from 'node:assert/strict';
import { bridgeSignature, verifySignature, isTemporaryOrigin } from '../server/cctv-bridge';

test('CCTV signatures bind the request, purpose, secret and freshness', () => {
  const path = '/api/cctv?bbox=127,37,127.1,37.1';
  const signed = bridgeSignature('test', 'lookup', path);
  assert.ok(verifySignature(signed, 'test', 'lookup', path));
  assert.ok(!verifySignature(signed, 'test', 'lookup', path + '&road=ex'));
  assert.ok(!verifySignature(signed, 'test', 'register', path));
  assert.ok(!verifySignature(signed, 'wrong', 'lookup', path));
  assert.ok(!verifySignature(null, 'test', 'lookup', path));
  assert.ok(!verifySignature(bridgeSignature('test', 'lookup', path, Date.now()-31000), 'test', 'lookup', path));
});


test('temporary host registration only accepts a single HTTPS subdomain', () => {
  assert.ok(isTemporaryOrigin('https://example-1.trycloudflare.com'));
  for (const value of ['http://test.trycloudflare.com', 'https://evil.test@foo.trycloudflare.com',
    'https://test.trycloudflare.com.evil.test', 'https://localhost', 'https://test.trycloudflare.com:123']) {
    assert.ok(!isTemporaryOrigin(value));
  }
});

test('unauthorized registration and foreign hosts cannot update production', async () => {
  const {default:api}=await import('../netlify/functions/api');
  const previous=process.env.ITS_API_KEY;
  try {
    process.env.ITS_API_KEY='test';
    const origin='https://example.trycloudflare.com';
    for (const host of ['forwardview.netlify.app','other.netlify.app']) {
      const request = new Request('https://'+host+'/api/cctv/register', {
        method:'POST',headers:{'x-bridge-origin':origin,authorization:
          bridgeSignature('test',host==='other.netlify.app'?'register':'lookup',origin)},
      });
      assert.equal((await api(request)).status,403);
    }
  } finally {
    if(previous===undefined) delete process.env.ITS_API_KEY;
    else process.env.ITS_API_KEY=previous;
  }
});

test('temporary bridge gets a signed path with only road and bounds', async t => {
  const { default: api } = await import('../netlify/functions/api');
  const previous = process.env;
  const origin = 'https://example.trycloudflare.com';
  process.env = { ...previous, ITS_API_KEY:'test', ITS_CCTV_BRIDGE_URL:origin };
  t.after(() => { process.env = previous; });
  const path = '/api/cctv?bbox=127%2C37%2C127.1%2C37.1&road=ex';
  const call = t.mock.method(globalThis, 'fetch', async (target:URL, options:RequestInit) => {
    assert.equal(target.href, origin + path);
    assert.equal(options.redirect, 'error');
    assert.ok(verifySignature(new Headers(options.headers).get('authorization'), 'test', 'lookup', path));
    return Response.json({ cameras:[] });
  });
  const response = await api(new Request('https://forwardview.netlify.app/api/cctv?road=ex&bbox=127,37,127.1,37.1&other=1'));
  assert.equal(call.mock.callCount(), 1);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-cctv-route'), 'automatic-cloudflare');
});
