import { createHmac, timingSafeEqual } from 'node:crypto';

export function cctvBridgeToken(itsKey: string) {
  return createHmac('sha256', itsKey).update('forwardview/cctv-bridge/v1').digest('hex');
}

export function validCctvBridgeToken(header: string | undefined, itsKey: string | undefined) {
  if (!itsKey || !header || !/^Bearer [a-f0-9]{64}$/.test(header)) return false;
  return timingSafeEqual(Buffer.from(header.slice(7)), Buffer.from(cctvBridgeToken(itsKey)));
}

// Separate registration and lookup signatures. No reusable bridge secret on the wire.
export function bridgeSignature(key: string, purpose: 'register' | 'lookup', payload: string, now = Date.now()) {
  const digest = createHmac('sha256', key)
    .update(JSON.stringify(['forwardview/v2', purpose, payload, now])).digest('hex');
  return `CCTV ${now}.${digest}`;
}

export function verifySignature(header: string | null | undefined, key: string, purpose: 'register' | 'lookup', payload: string) {
  if (!header || !key || !/^CCTV \d{13}\.[a-f0-9]{64}$/.test(header)) return false;
  const time = Number(header.slice(5, 18));
  if (Math.abs(Date.now() - time) > 30000 || String(time).length !== 13) return false;
  return timingSafeEqual(Buffer.from(header), Buffer.from(bridgeSignature(key, purpose, payload, time)));
}

export function isTemporaryOrigin(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\/[a-z0-9-]{1,63}\.trycloudflare\.com$/.test(value);
}
