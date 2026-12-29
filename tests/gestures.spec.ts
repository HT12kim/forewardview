import { test, expect } from '@playwright/test';

test('mobile pinch gestures follow the finger midpoint without repeated map reloads', async ({page,isMobile}) => {
  test.skip(!isMobile);
  const errors:string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/config',r => r.fulfill({json:{cctv:true}}));
  await page.route('**/api/cctv?**',r => r.fulfill({json:{source:'its',cameras:[
    {id:'anchor',position:[126.9778,37.567],name:'기준점',url:null,agency:'test'}
  ]}}));
  await page.goto('/');
  const canvas = page.locator('canvas');
  const marker = page.locator('.camera-marker');
  await expect(marker).toBeVisible();
  const client = await page.context().newCDPSession(page);
  const center = async () => {
    const box = (await marker.boundingBox())!;
    return {x:box.x+box.width/2,y:box.y+box.height};
  };
  const resolution = () => page.locator('.map-scale').evaluate(el =>
    parseFloat(el.textContent!)/el.querySelector('span')!.getBoundingClientRect().width);
  const start = await center(), scale = await resolution();
  let loads = 0;
  page.on('request',r => { if (r.url().includes('/api/geometry?')) loads++; });
  const points = (i:number) => [-1,1].map((sign,id) => ({
    id: id+1, x:start.x+i+sign*(48+2*i)*Math.cos(i*Math.PI/120),
    y:start.y+i/2+sign*(48+2*i)*Math.sin(i*Math.PI/120)
  }));
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(0)});
  for(let i=1;i<=24;i++) await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(i)});
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForTimeout(400);
  const end = await center();
  const drift = Math.hypot(end.x-start.x-24,end.y-start.y-12);
  const magnification = scale / await resolution();
  console.log({drift,magnification,loads});
  expect(drift).toBeLessThan(8);
  expect(magnification).toBeCloseTo(2,1);
  expect(loads).toBeLessThanOrEqual(2);
  await expect(canvas).toBeVisible();
  await expect(page.locator('.right-panel.mobile-open')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('touch pan on a marker, interrupted pinch and subsequent tap', async ({page,isMobile}) => {
  test.skip(!isMobile);
  const errors:string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/config',r => r.fulfill({json:{cctv:true}}));
  await page.route('**/api/cctv?**',r => r.fulfill({json:{source:'its',cameras:[
    {id:'anchor',position:[126.9783882,37.5666103],name:'기준점',url:null,agency:'test'}
  ]}}));
  await page.goto('/');
  const marker = page.locator('.camera-marker');
  await expect(marker).toBeVisible();
  const client = await page.context().newCDPSession(page);
  const box = (await marker.boundingBox())!;
  const touch = {id:1,x:box.x+15,y:box.y+15};
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touch]});
  for (let i=1;i<=8;i++) await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[
    {...touch,x:touch.x+i*5,y:touch.y+i*6}
  ]});
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect.poll(async () => Math.abs((await marker.boundingBox())!.y-box.y-48)).toBeLessThan(2);
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touch,{...touch,id:2,x:touch.x-80}]});
  await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[touch,{...touch,id:2,x:touch.x-100}]});
  await client.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  await expect(page.locator('.right-panel.mobile-open')).toHaveCount(0);
  await marker.tap();
  await expect(page.locator('.right-panel.mobile-open')).toContainText('기준점');
  await page.getByRole('button',{name:'상세 닫기'}).tap();
  await page.touchscreen.tap(touch.x-80,touch.y+55);
  await expect(page.locator('.right-panel.mobile-open')).toBeVisible();
  expect(errors).toEqual([]);
});
