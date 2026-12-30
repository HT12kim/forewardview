import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { bridgeSignature, isTemporaryOrigin } from './cctv-bridge';

const key = process.env.ITS_API_KEY?.trim();
if (!key) throw new Error('ITS_API_KEY missing');
process.env.CCTV_SIGNED_ONLY = '1';
process.env.CCTV_BRIDGE_PORT = '8792';
const { server } = await import('./cctv-bridge-server');
if (!server.listening) await once(server, 'listening');

const tunnel = spawn('/opt/homebrew/bin/cloudflared', [
  'tunnel', '--url', 'http://127.0.0.1:8792', '--no-autoupdate', '--protocol', 'http2',
], { env: { HOME: process.env.HOME, PATH: '/usr/bin:/bin' }, stdio: ['ignore','ignore','pipe'] });
const log = (message: string) => console.log(new Date().toISOString(), message);
const stop = () => { tunnel.kill(); setTimeout(() => process.exit(1), 5000).unref(); };
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
tunnel.once('exit', () => process.exit(1));
const deadline = setTimeout(stop, 30 * 60_000);
let started = false;

async function maintain(origin: string, secret: string) {
  let failures = 0;
  let next = 0;
  while (true) {
    // An unsigned request must reach our authentication gate without calling ITS.
    const check = await fetch(origin + '/api/cctv', {
      signal: AbortSignal.timeout(8000), redirect:'error', cache:'no-store',
    }).catch(err => {
      if (!failures) log('CCTV address check failed ' + (err.cause?.code ?? err.name));
      return null;
    });
    await check?.body?.cancel();
    if (check?.status !== 401) {
      if (check && !failures) log('CCTV address HTTP ' + check.status);
      // DNS publication may take many minutes. Keep the same address until the startup deadline.
      failures++;
      if (next && failures >= 6) return stop();
      await wait(10000);
      continue;
    }
    failures = 0;

    if (Date.now() >= next) {
      const response = await fetch('https://forwardview.netlify.app/api/cctv/register', {
        method:'POST', redirect:'error', signal:AbortSignal.timeout(12000),
        headers:{ 'X-Bridge-Origin':origin, Authorization:bridgeSignature(secret, 'register', origin) },
      }).catch(() => null);
      await response?.body?.cancel();
      if (response?.status === 204) {
        clearTimeout(deadline);
        if (!next) log('CCTV connection registered');
        next = Date.now() + 300000;
      } else {
        log('CCTV registration failed ' + (response?.status ?? 'network'));
        await wait(15000);
        continue;
      }
    }
    await wait(60000);
  }
}
createInterface({input:tunnel.stderr}).on('line', line => {
  const origin = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i)?.[0];
  if (!started && isTemporaryOrigin(origin)) {
    started = true;
    log('CCTV temporary address assigned');
    void maintain(origin, key).catch(stop);
  }
});
