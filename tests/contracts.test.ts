import test from 'node:test';
import assert from 'node:assert/strict';
import { localProjection, metersPerPixel, viewportBounds } from '../shared/geo';
import { areas, contains, type Bounds } from '../shared/model';
import { itsErrorKind, itsRequest, normalizeIts, safeWebUrl } from '../server/its';
import { normalizeOsm } from '../server/osm';
import { clusterCameras } from '../src/cameras';

test('local meter projection round trips both cities within a centimeter', () => {
  for (const area of areas) {
    const projection = localProjection(area.center);
    const [x, z] = projection.forward(area.center);
    assert.ok(Math.hypot(x, z) < 0.001);
    const shifted = projection.inverse(300, -250);
    const returned = projection.forward(shifted);
    assert.ok(Math.hypot(returned[0] - 300, returned[1] + 250) < 0.01);
    assert.ok(shifted[0] > area.center[0] && shifted[1] > area.center[1]);
    const view = { center: area.center, zoom: area.zoom };
    assert.ok(contains(viewportBounds(view, 800, 600), shifted));
    assert.ok(metersPerPixel({ ...view, zoom: view.zoom + 1 }) < metersPerPixel(view));
  }
});

const bounds: Bounds = [126.97, 37.56, 126.99, 37.58];
const fixture = { cctvname: '테스트', cctvtype: '1', coordx: '126.978', coordy: '37.566',
  cctvformat: 'HLS', cctvurl: 'https://example.com/ephemeral-token' };

test('normalizes deduped public rows, with no geographic padding', () => {
  const data = normalizeIts({ response: { coordtype: 1, data: [fixture, fixture, { ...fixture, coordx: 127.4 }] } }, bounds);
  assert.equal(data.cameras.length, 1);
  assert.deepEqual(data.cameras[0].position, [126.978, 37.566]);
  assert.equal(data.cameras[0].kind, 'hls');
  assert.equal(data.cameras[0].updatedAt, null);
  assert.doesNotMatch(data.cameras[0].id, /ephemeral/);
  assert.equal(safeWebUrl('javascript:alert(1)'), null);
  assert.equal(safeWebUrl('https://someone:secret@example.com'), null);
});

test('normalizes XML body and preserves token escaping even when JSON was requested', () => {
  const xml = '<?xml version="1.0"?><response><coordtype>1</coordtype><datacount>1</datacount><data>'
    + '<cctvname><![CDATA[테스트 & 교차로]]></cctvname><coordx>126.978</coordx><coordy>37.566</coordy>'
    + '<cctvtype>1</cctvtype><cctvurl>https://example.com/hls?x=1&amp;y=2</cctvurl></data></response>';
  const [camera] = normalizeIts(xml,bounds).cameras;
  assert.equal(camera.name, '테스트 & 교차로');
  assert.equal(camera.url, 'https://example.com/hls?x=1&y=2');
  assert.throws(() => normalizeIts('<!DOCTYPE response><response/>', bounds));
});

test('distinguishes missing, empty and incompatible responses', () => {
  assert.deepEqual(normalizeIts({ response: { datacount: 0 } }, bounds).cameras, []);
  assert.deepEqual(normalizeIts('<response><datacount>0</datacount></response>', bounds).cameras, []);
  assert.throws(() => normalizeIts({ header: { resultCode: 4005 } }, bounds));
  assert.throws(() => normalizeIts({ response: { coordtype: 3, data: [fixture] } }, bounds));
  const url = itsRequest(bounds, 'its', 'key+value');
  assert.equal(url.searchParams.get('minX'), '126.97');
  assert.equal(url.searchParams.get('maxY'), '37.58');
  assert.equal(url.searchParams.get('apiKey'), 'key+value');
});

test('uses measured heights and labels floor-based estimates', () => {
  const geometry = [{ lon: 126.978, lat: 37.565 }, { lon: 126.979, lat: 37.565 },
    { lon: 126.979, lat: 37.566 }, { lon: 126.978, lat: 37.565 }];
  const data = normalizeOsm({ elements: [
    { type: 'way', id: 1, tags: { building: 'yes', height: '20 m' }, geometry },
    { type: 'way', id: 2, tags: { building: 'yes', 'building:levels': '5' }, geometry },
  ] });
  assert.deepEqual(data.features.map(f => [f.height, f.estimated]), [[20, false], [16, true]]);
});

test('keeps selected marker out of a cluster', () => {
  const area = areas[0];
  const [camera] = normalizeIts({ response: { data: [fixture] } }, bounds).cameras;
  const near = { ...camera, id: 'second' };
  assert.equal(clusterCameras([camera, near], { center: area.center, zoom: 16 }).length, 1);
  assert.equal(clusterCameras([camera, near], { center: area.center, zoom: 16 }, camera.id).length, 2);
});

test('requests HTTPS HLS and recognizes HTTPS video types without a format tag', () => {
  assert.equal(itsRequest(bounds, 'ex', 'key').searchParams.get('cctvType'), '4');
  for (const [type, kind] of [['4', 'hls'], ['5', 'video']]) {
    const row = { ...fixture, cctvtype: type, cctvformat: '' };
    assert.equal(normalizeIts({ response: { data: [row] } }, bounds).cameras[0].kind, kind);
  }
});

test('accepts the single-object ITS response at street zoom', () => {
  const result = normalizeIts({ response: { coordtype: 1, datacount: 1, data: fixture } }, bounds);
  assert.equal(result.cameras.length, 1);
  assert.equal(result.cameras[0].name, fixture.cctvname);
  assert.throws(() => normalizeIts({ response: { datacount: 2, data: fixture } }, bounds));
});

test('distinguishes an ITS quota response sent as HTTP 401 from invalid credentials', () => {
  assert.equal(itsErrorKind(401, { header: { resultCode: 4001 } }), 'quota');
  assert.equal(itsErrorKind(401, '<header><resultCode>4001</resultCode></header>'), 'quota');
  assert.equal(itsErrorKind(401, { header: { resultCode: 4005 } }), 'auth');
  assert.equal(itsErrorKind(200, { response: { datacount: 0 } }), undefined);
});

test('national bounds stay within the index and repeated tiny pans use the same window', async () => {
  const { mapWindow, clampZoom } = await import('../shared/geo');
  const { detailBounds } = await import('../shared/model');
  assert.equal(clampZoom(7), 7);
  const wide = mapWindow([120,29,136,42]);
  assert.equal(wide.wide, true);
  assert.deepEqual(wide.bounds, [123,32,133,40]);
  const detail = mapWindow([126.971,37.561,126.989,37.579]);
  assert.equal(detail.wide, false);
  assert.ok(detailBounds(detail.bounds));
  assert.deepEqual(detail, mapWindow([126.97101,37.561,126.98901,37.579]));
});

test('overlapping pans reconstruct full geometry across LOD changes and expired windows', async t => {
  const { readLocalMap, hasLocalMap } = await import('../server/local-map');
  if (!hasLocalMap()) return t.skip('local index missing');
  const { expandMap } = await import('../shared/model');
  let last = readLocalMap([126.968,37.556,126.988,37.576])!;
  for (const box of [[126.970,37.556,126.990,37.576],[126.97,37.55,127.01,37.59]] as Bounds[]) {
    const delta = readLocalMap(box,last.token)!;
    const full = readLocalMap(box,'expired')!;
    assert.equal(full.order, undefined);
    assert.ok(delta.features.length < full.features.length);
    last = expandMap(delta,last);
    assert.deepEqual(last.features,full.features);
  }
});

test('traffic uses exact link IDs, rank-specific speeds, fresh timestamps and valid ranges', async () => {
  const { parseFlow, joinFlow, grade } = await import('../server/traffic');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE roads(id INTEGER,w,e,s,n,rank,points);INSERT INTO roads VALUES(123,126.975,126.977,37.565,37.566,101,'[[126.975,37.565],[126.977,37.566]]')");
  const item = (id:number,speed:number,time:string) => `<item><roadName>경부고속도로</roadName><startNodeId>12</startNodeId><endNodeId>34</endNodeId><linkId>${id}</linkId><speed>${speed}</speed><createdDate>${time}</createdDate></item>`;
  const xml = '<response><header><resultCode>0</resultCode></header><body><totalCount>4</totalCount><items>'+
    item(123,31,'20261227170000')+item(456,90,'20261227170000')+item(777,0,'20261227170000')+item(888,90,'20261227160000')+'</items></body></response>';
  const feed = await parseFlow(new Response(xml), Date.parse('2026-12-27T17:01:00+09:00'));
  assert.equal(feed.speeds.size,2);
  const traffic = joinFlow(db,[126.97,37.56,126.98,37.57],feed);
  assert.deepEqual(traffic.lines.map(l=>l.length),[0,0,1]);
  const [link]=joinFlow(db,[126.97,37.56,126.98,37.57],feed,true).links!;
  assert.deepEqual([link.id,link.road,link.from,link.to,link.grade],['123','경부고속도로','12','34',2]);
  assert.equal(grade(101,40),1);
  assert.equal(grade(103,31),0);
  await assert.rejects(parseFlow(new Response('{"header":{"resultCode":4005}}',{status:401}),Date.now()),/4005/);
  db.close();
});
