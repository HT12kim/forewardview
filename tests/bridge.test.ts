import test from 'node:test';
import assert from 'node:assert/strict';
import { bridgeSignature, verifySignature } from '../server/cctv-bridge';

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

import { isTemporaryOrigin } from '../server/cctv-bridge';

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
