import { createHmac, timingSafeEqual } from 'node:crypto';

export function cctvBridgeToken(itsKey: string) {
  return createHmac('sha256', itsKey).update('forwardview/cctv-bridge/v1').digest('hex');
}

export function validCctvBridgeToken(header: string | undefined, itsKey: string | undefined) {
  if (!itsKey || !header || !/^Bearer [a-f0-9]{64}$/.test(header)) return false;
  return timingSafeEqual(Buffer.from(header.slice(7)), Buffer.from(cctvBridgeToken(itsKey)));
}
