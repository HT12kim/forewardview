import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';

async function openMap(page: Page) {
  await page.goto('/');
  await expect(page.locator('.map-canvas')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('canvas')).toBeVisible();
}

test('uses actual geometry, keyless CCTV, map interactions and keyless 2D state', async ({ page, request, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const geometry = await request.get('/api/geometry?bbox=126.973,37.562,126.984,37.572');
  expect(geometry.ok()).toBe(true);
  const data = await geometry.json();
  expect(data.source).toBe('osm');
  expect(data.features.filter((feature: { kind: string }) => feature.kind === 'building').length).toBeGreaterThan(100);
  expect((await request.get('/api/cctv?bbox=126.973,37.562,126.984,37.572')).status()).toBe(503);
  expect((await request.get('/api/geometry?bbox=126,37,129,39')).status()).toBe(400);
  await openMap(page);
  if (isMobile) await page.getByRole('button', { name: '레이어·CCTV' }).click();
  await expect(page.getByRole('link', { name: 'ITS 인증키 신청' })).toBeVisible();
  await expect(page.locator('.camera-marker')).toHaveCount(0);
  await expect(page.locator('video')).toHaveCount(0);
  await page.getByText('건물', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '건물' })).not.toBeChecked();
  await page.getByText('건물', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '건물' })).toBeChecked();
  if (isMobile) await page.getByRole('button', { name: '레이어 닫기' }).click();
  const initialScale = await page.locator('.map-scale').textContent();
  await page.getByRole('button', { name: '지도 확대' }).click();
  await expect.poll(() => page.locator('.map-scale').textContent()).not.toBe(initialScale);
  await expect(page.getByRole('button',{name:'3D',exact:true})).toHaveCount(0);
  await expect(page.locator('.brand')).toHaveText('AheadCam');
  await expect(page).toHaveTitle('AheadCam');
  await expect(page.locator('.city-picker,.segmented,.map-title,.signal-icon')).toHaveCount(0);
  await expect(page.getByRole('checkbox',{name:'신호등'})).toHaveCount(0);
  expect(initialScale).toBe('500 m');
  await expect(page.getByRole('button',{name:'기본 위치로 이동'})).toHaveCount(0);
  await page.getByRole('button',{name:'지도 축소'}).click();
  await expect(page.locator('.map-scale')).toHaveText('500 m');
  await expect(page.locator('canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('locally searches a city and prepares a coordinate', async ({ page }) => {
  await openMap(page);
  await page.getByRole('textbox', { name: '주소 또는 장소 검색' }).fill('전주시청');
  await page.getByRole('button', { name: '검색', exact: true }).click();
  await page.locator('.place-result button').click();
  await expect(page.locator('.details h1')).toHaveText('전주시청');
  await expect(page.locator('.map-pin')).toBeVisible();
});

test('plays a silent HLS fixture and closes the video', async ({ page, isMobile }) => {
  await page.addInitScript(()=>localStorage.setItem('cityscope.mapVideos','off'));
  await page.route('**/api/config', route => route.fulfill({ json: { cctv: true, embed: true, geocode: false, places: false } }));
  const camera = { id: 'fixture', name: '테스트 영상', position: [126.9784, 37.5666], location: '테스트',
    agency: '브라우저 테스트', url: '/testmedia/test.m3u8', kind: 'hls', updatedAt: null };
  await page.route('**/api/cctv?**', route => route.fulfill({ json: { source: 'its', updatedAt: null, cameras: [camera] } }));
  await page.route('**/testmedia/*', route => {
    const file = new URL(route.request().url()).pathname.split('/').at(-1);
    return route.fulfill({ path: resolve('tests/fixtures', file!), contentType: file?.endsWith('m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t' });
  });
  await openMap(page);
  await page.getByRole('button', { name: /테스트 영상/ }).first().click();
  await expect.poll(() => page.locator('video').evaluate(video => (video as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  const handle = await page.locator('video').elementHandle();
  if (isMobile) {
    await page.getByRole('button', { name: '레이어·CCTV' }).click();
    await expect(page.locator('video')).toHaveCount(0);
    await page.getByRole('button', { name: '상세', exact: true }).click();
    await expect.poll(() => page.locator('video').evaluate(video => (video as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  }
  await page.getByRole('button', { name: '상세 닫기' }).click();
  await expect(page.locator('video')).toHaveCount(0);
  expect(await handle?.evaluate(video => (video as HTMLVideoElement).paused && !video.getAttribute('src'))).toBe(true);
});

test('explains failed playback and preserves the provider fallback link', async ({ page }) => {
  await page.route('**/api/config', route => route.fulfill({ json: { cctv: true, embed: true, geocode: false, places: false } }));
  await page.route('**/api/cctv?**', route => route.fulfill({ json: { source: 'its', updatedAt: null, cameras: [
    { id: 'broken', name: '연결 실패 영상', position: [126.9784, 37.5666], location: '테스트',
      agency: '브라우저 테스트', url: '/testmedia/broken.mp4', kind: 'video', updatedAt: null },
  ] } }));
  await page.route('**/testmedia/broken.mp4', route => route.fulfill({ status: 404 }));
  await openMap(page);
  await page.getByRole('button', { name: /연결 실패 영상/ }).first().click();
  await expect(page.getByText('영상 연결 실패', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '제공기관 영상 열기' })).toHaveAttribute('href', '/testmedia/broken.mp4');
});

test('shares map center, scale and camera coordinates across the NAVER SDK interface', async ({ page }) => {
  await page.route(/\/src\/NaverMap\.tsx(?:\?|$)/, async route => {
    const original = await route.fetch();
    const source = (await original.text())
      .replace(/const clientId = [^;]*;/, 'const clientId = "browser-test";')
      .replace(/const customStyleId = [^;]*;/, 'const customStyleId = "mock-style";');
    await route.fulfill({ response: original, body: source });
  });
  await page.route('https://oapi.map.naver.com/openapi/v3/maps.js?**', async route => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get('ncpKeyId')).toBe('browser-test');
    expect(query.get('submodules')).toBe('gl');
    await route.fulfill({ contentType: 'text/javascript', body: `
      (() => {
        class LatLng {
          constructor(lat, lng) { this.y = lat; this.x = lng; }
          lat() { return this.y; }
          lng() { return this.x; }
        }
        class Map {
          constructor(el, opts) {
            el.style.position = 'relative';
            const pane=document.createElement('div');
            pane.append(document.createElement('canvas'));
            const logo=document.createElement('img');
            logo.alt='NAVER';
            el.append(pane,logo);
            this.el = el; this.center = opts.center; this.zoom = opts.zoom;
            el.dataset.center = [this.center.y, this.center.x].join(',');
            el.dataset.style = opts.gl ? opts.customStyleId : '';
            el.dataset.zoom = this.zoom;
            el.addEventListener('cityscope:test-move', () => {
              this.setCenter(new LatLng(37.56699, 126.97911));
              this.setZoom(16.5);
              this.idle?.();
            });
          }
          getCenter() { return this.center; }
          getZoom() { return this.zoom; }
          setCenter(center) { this.center = center; }
          setZoom(zoom) { this.zoom = zoom; this.el.dataset.zoom=zoom; }
          getBounds() {
            const offset = this.el.clientWidth * 360 / (256 * 2 ** (this.zoom + 1)) / 2;
            return {
              getSW: () => new LatLng(this.center.y - 0.005, this.center.x - offset),
              getNE: () => new LatLng(this.center.y + 0.005, this.center.x + offset),
            };
          }
          setSize() {}
          destroy() {}
        }
        class Marker {
          constructor(opts) {
            if (opts.title === '시청 앞 교차로') {
              opts.map.el.dataset.camera = [opts.position.y, opts.position.x].join(',');
            }
          }
          setMap() {}
        }
        const Event = {
          addListener(target, name, handler) { target[name] = handler; return { target, name }; },
          removeListener(listener) { delete listener.target[listener.name]; },
        };
        window.cityScopeNaverReady();
        window.naver = { maps: { Map, LatLng, Marker, Point: class {}, Size: class {}, Event } };
      })();
    ` });
  });
  await page.route('**/api/config', route => route.fulfill({ json: { cctv: true, embed: false } }));
  await page.route('**/api/cctv?**', route => route.fulfill({ json: {
    source: 'its', cameras: [{ id: 'sync', name: '시청 앞 교차로', position: [126.9783882, 37.5666103], agency: '테스트' }],
  } }));
  await page.goto('/');
  const cameraPosition = '37.5666103,126.9783882';
  const mockMap = page.locator('.naver-map');
  await expect(mockMap).toHaveAttribute('data-center', '37.5666103,126.9783882');
  await expect(mockMap).toHaveAttribute('data-style', 'mock-style');
  await expect(mockMap).toHaveAttribute('data-camera', cameraPosition);
  await mockMap.dispatchEvent('cityscope:test-move');
  await expect(page.locator('.footer-center')).toHaveText('37.56699° N, 126.97911° E');
  await expect(page.locator('.naver-map')).toHaveAttribute('data-zoom', '16.5');
  await expect(mockMap).toBeVisible();
  const toggle=page.getByRole('button',{name:'다크 모드'});
  await toggle.click();
  await expect(mockMap.locator('canvas')).toHaveCSS('filter',/naver-night/);
  await expect(mockMap.getByAltText('NAVER')).toHaveCSS('filter','none');
  await expect(mockMap).toHaveAttribute('data-zoom','16.5');
  await toggle.click();
  await expect(mockMap.locator('canvas')).toHaveCSS('filter','none');
  expect(await mockMap.evaluate(el => el.clientHeight)).toBe(
    await page.locator('.map-stage').evaluate(el => el.clientHeight)
  );
  await expect(page.getByRole('button',{name:'위성'})).toHaveCount(0);
});

test('updates the selected camera link when ITS renews its URL', async ({ page, isMobile }) => {
  await page.route('**/api/config', route => route.fulfill({
    json: { cctv: true, embed: false, geocode: false, places: false },
  }));
  let version = 1;
  await page.route('**/api/cctv?**', route => route.fulfill({
    json: { source: 'its', updatedAt: null, cameras: [{
      id: 'renewal', name: '갱신 확인', position: [126.9783882, 37.5666103],
      location: '테스트', agency: '테스트', kind: 'hls', updatedAt: null,
      url: 'https://example.org/feed/' + version,
    }] },
  }));
  await openMap(page);
  await page.locator('.camera-marker').click();
  const link = page.getByRole('link', { name: '제공기관 영상 열기' });
  await expect(link).toHaveAttribute('href', 'https://example.org/feed/1');
  version = 2;
  const detail = page.getByRole('button', { name: '상세', exact: true });
  if (isMobile) await detail.click();
  await page.getByRole('button', { name: '지도 확대' }).click();
  if (isMobile) await detail.click();
  await expect(link).toHaveAttribute('href', 'https://example.org/feed/2');
});

test('loads streets and buildings across the old Seoul boundary and in Busan', async ({ page, request, isMobile }) => {
  const config = await (await request.get('/api/config')).json();
  test.skip(!config.offlineMap, 'Requires the local Korea OSM index');
  const failures: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  const geometry = () => page.waitForResponse(response => response.url().includes('/api/geometry?bbox=') && response.ok());
  const initial = geometry();
  await openMap(page);
  if (!isMobile) {
    for (let i=0; i<2; i++) await page.getByRole('button',{name:'지도 확대'}).click();
  }
  await initial;
  const canvas = page.locator('canvas');
  const box = (await page.locator('.map-canvas').boundingBox())!;
  const x = box.x + box.width * 0.74;
  const y = box.y + box.height * 0.55;
  async function panEast() {
    const changed = geometry();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.16, y, { steps: 8 });
    await page.mouse.up();
    return (await changed).json();
  }
  if (isMobile) await panEast();
  const shifted = await panEast();
  expect(shifted.features.some((feature: { bounds: number[] }) => feature.bounds[0] > 126.9867)).toBeTruthy();
  expect(shifted.limited).toBeFalsy();
  await page.getByRole('textbox', { name: '주소 또는 장소 검색' }).fill('35.1796, 129.0756');
  await page.getByRole('button', { name: '검색', exact: true }).click();
  const next = page.waitForResponse(response => response.url().includes('/api/geometry?bbox=129.') && response.ok());
  await page.locator('.place-result button').click();
  const busan = await (await next).json();
  const kinds = new Set(busan.features.map((feature: { kind: string }) => feature.kind));
  expect(kinds.has('building')).toBeTruthy();
  expect(kinds.has('road')).toBeTruthy();
  if (isMobile) await page.getByRole('button', { name: '상세 닫기' }).click();
  await expect(page.locator('.geometry-note')).toHaveCount(0);
  await expect(canvas).toBeVisible();
  expect(failures).toEqual([]);
});

test('navigates the national overview and returns to Jeju detail', async ({ page, request }) => {
  const config = await (await request.get('/api/config')).json();
  test.skip(!config.offlineMap || !config.overview, 'Requires both Korea indexes');
  const failures: string[] = [];
  page.on('pageerror', e => failures.push(e.message));
  page.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400) failures.push(r.url()); });
  await openMap(page);
  const overview = page.waitForResponse(r => r.url().includes('/api/overview?'));
  await page.getByRole('button', { name: '전국 보기' }).click();
  const response = await overview;
  expect(response.headers()['content-encoding']).toBe('gzip');
  const data = await response.json();
  expect(data.overview.lines[0].length).toBeGreaterThan(100);
  await expect(page.locator('.map-scale')).toContainText('km');
  const jeju = page.getByRole('button', {name:'제주시', exact:true});
  await expect(jeju).toBeVisible();
  const detail = page.waitForResponse(r => r.url().includes('/api/geometry?bbox=126.5'));
  await jeju.click();
  const result = await (await detail).json();
  expect(result.features.some((f: {kind:string}) => f.kind === 'road')).toBe(true);
  await expect(page.locator('.map-label.town')).toHaveCount(0);
  expect(failures).toEqual([]);
});

test('wheel zoom crosses the detailed query limit and back without a range error', async ({page, request, isMobile}) => {
  test.skip(isMobile || !(await (await request.get('/api/config')).json()).overview);
  await openMap(page);
  const canvas = page.locator('canvas');
  await canvas.hover();
  const response = (path:string) => page.waitForResponse(r => r.url().includes('/api/'+path+'?') && r.ok());
  const detail = response('geometry');
  await page.mouse.wheel(0, -480);
  await detail;
  const wide = response('overview');
  await page.mouse.wheel(0, 3200);
  await wide;
  await page.getByRole("button",{name:"서울특별시",exact:true}).hover();
  const close = response('geometry');
  await page.mouse.wheel(0, -3200);
  await close;
  await expect(page.locator('.geometry-note')).toHaveCount(0);
});

test('shows POIs and three traffic colors, then hides both layers', async ({page,isMobile}) => {
  const errors:string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/config',r => r.fulfill({json:{traffic:true,cctv:false}}));
  await page.route('**/api/traffic?**',r => r.fulfill({json:{updatedAt:new Date().toISOString(),partial:false,
    lines:[37.5659,37.5666,37.5673].map(y=>[[[126.976,y],[126.981,y]]])}}));
  await openMap(page);
  await page.getByRole('button',{name:'지도 확대'}).click();
  await page.getByRole('button',{name:'지도 확대'}).click();
  await expect(page.locator('.map-label.poi:visible').first()).toBeVisible();
  await expect(page.locator('.flow-key:visible').first()).toContainText('정체');
  const canvas = page.locator('canvas');
  async function hasColors() {
    const src = 'data:image/png;base64,'+(await canvas.screenshot()).toString('base64');
    return page.evaluate(async url => {
      const image = new Image();
      image.src=url;
      await image.decode();
      const c = document.createElement('canvas');
      c.width=image.width;c.height=image.height;
      const ctx=c.getContext('2d')!;
      ctx.drawImage(image,0,0);
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      const counts=[0,0,0];
      for(let i=0;i<pixels.length;i+=4){
        const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
        if(g>120 && r<60 && b<120) counts[0]++;
        if(r>215 && g>120 && g<190 && b<40) counts[1]++;
        if(r>200 && g<90 && b<90) counts[2]++;
      }
      return counts.every(n=>n>100);
    },src);
  }
  await expect.poll(hasColors,{timeout:10000}).toBe(true);
  if (isMobile) await page.getByRole('button',{name:'레이어·CCTV'}).click();
  await page.getByText('교통혼잡도',{exact:true}).click();
  await page.getByText('지명·장소명',{exact:true}).click();
  if (isMobile) await page.getByRole('button',{name:'레이어 닫기'}).click();
  await expect(page.locator('.map-label.poi')).toHaveCount(0);
  await expect.poll(hasColors).toBe(false);
  expect(errors).toEqual([]);
});

test('persists dark theme on the 2D map', async ({page})=>{
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.emulateMedia({colorScheme:'light'});
  await openMap(page);
  const toggle=page.getByRole('button',{name:'다크 모드'});
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.map-canvas')).toHaveCSS('background-color','rgb(28, 42, 57)');
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.map-canvas canvas')).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  expect(errors).toEqual([]);
});

test('street zoom excludes lane, signal and vehicle detection features',async ({page,request,isMobile})=>{
  const calls:string[]=[];
  page.on('request',r=>{if(/\/api\/(signal|intersections|streets|ahead)\b|mediapipe|tflite|vehicle\.worker/.test(r.url())) calls.push(r.url());});
  await page.route('**/api/config',r=>r.fulfill({json:{cctv:true,embed:true}}));
  await page.route('**/api/cctv?**',r=>r.fulfill({json:{source:'its',cameras:[]}}));
  await openMap(page);
  const detailed = page.waitForResponse(r=>r.url().includes('/api/geometry?') && r.ok());
  for(let i=0;i<4;i++) await page.getByRole('button',{name:'지도 확대'}).click();
  await detailed;
  if (isMobile) await page.getByRole('button',{name:'레이어·CCTV'}).click();
  await expect(page.getByText('CCTV 자동 재생',{exact:true})).toBeVisible();
  await expect(page.getByText(/차선|전방 차량|신호등/)).toHaveCount(0);
  await expect(page.locator('.signal-icon,.signal-card,.signal-status,.map-car,.vehicle-bar,.analysis-source')).toHaveCount(0);
  expect(calls).toEqual([]);
  for (const path of ['streets','signal?id=123','intersections'])
    expect((await request.get('/api/'+path)).status()).toBe(404);
});

test('map videos play the nearest three muted feeds without a click and release them after navigation',async ({page})=>{
  const cameras = [5,1,4,2,3].map(i=>({
    id:'feed'+i, name:'시험 영상 '+i, position:[126.9783882+0.00015*i,37.5666103],
    agency:'시험',location:'시험',url:'/feed-'+i+'.webm',kind:'video',updatedAt:null,
  }));
  await page.route('**/api/config',r=>r.fulfill({json:{cctv:true,embed:true}}));
  await page.route('**/api/cctv?**',r=>r.fulfill({json:{source:'its',cameras}}));
  await page.route('**/feed-*.webm',r=>r.fulfill({path:resolve('tests/fixtures/synthetic-car.webm'),contentType:'video/webm'}));
  await openMap(page);
  const previews = page.locator('.map-video video');
  await expect(previews).toHaveCount(3);
  await expect.poll(()=>previews.evaluateAll(nodes=>nodes.every(el=>{
    const video=el as HTMLVideoElement;
    return video.muted && !video.controls && video.currentTime>0;
  }))).toBe(true);
  expect(await previews.evaluateAll(nodes=>nodes.map(el=>el.getAttribute('src')))).toEqual(['/feed-1.webm','/feed-2.webm','/feed-3.webm']);
  await expect(page.locator('.map-video .player-connected,.map-video a,.details video')).toHaveCount(0);
  const boxes = await previews.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
  for(const [i,a] of boxes.entries()) {
    expect(a.width).toBeGreaterThan(90);
    for(const b of boxes.slice(i+1)) expect(a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top).toBe(true);
  }
  const first = await previews.first().elementHandle();
  await page.getByRole('button',{name:'다크 모드'}).click();
  await expect(previews.first()).toHaveCSS('filter','none');
  expect(await first!.evaluate(el=>el.isConnected)).toBe(true);
  await page.getByRole('textbox',{name:'주소 또는 장소 검색'}).fill('전주시청');
  await page.getByRole('button',{name:'검색',exact:true}).click();
  await page.locator('.place-result button').first().click();
  await expect(page.locator('video')).toHaveCount(0);
  expect(await first!.evaluate(el=>(el as HTMLVideoElement).paused && !el.hasAttribute('src'))).toBe(true);
});
