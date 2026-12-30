import { createServer } from 'node:http';
import { handleApi } from './api';
import { validCctvBridgeToken } from './cctv-bridge';

const key = process.env.ITS_API_KEY?.trim();
if (!key) throw new Error('ITS_API_KEY is required');
const port = Number(process.env.CCTV_BRIDGE_PORT || 8791);
createServer(async (req, res) => {
  const path = new URL(req.url || '/', 'http://localhost').pathname;
  if (req.method !== 'GET' || path !== '/api/cctv') {
    res.writeHead(404).end();
    return;
  }
  if (!validCctvBridgeToken(req.headers.authorization, key)) {
    res.writeHead(401).end();
    return;
  }
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  await handleApi({ url: req.url, method: req.method, headers: {} }, res, controller.signal);
}).listen(port, '127.0.0.1', () => console.log('CCTV bridge listening on localhost'));
