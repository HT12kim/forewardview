import {testRoad} from './forwardFixture';
import {test,expect} from '@playwright/test';
import {resolve} from 'node:path';

test('viewport CCTV plays in browsing mode and excludes cameras outside the map', async ({page, isMobile}) => {

  await page.route('**/api/config',r=>r.fulfill({json:{traffic:true,cctv:true,embed:true}}));
  await page.route('**/api/traffic?**',r=>r.fulfill({json:{lines:[]}}));
  let aheadCalls=0;
  await page.route('**/api/ahead?**',r=>{aheadCalls++;return r.fulfill({json:{links:[]}});});
  await page.route('**/api/cctv?**',r=>r.fulfill({json:{source:'its',cameras:[
    {id:'outside',name:'화면 밖',position:[127.1,37.4],kind:'video',url:'/outside.webm'},
    {id:'inside',name:'화면 안',position:[126.9783882,37.5666103],kind:'video',url:'/inside.webm'},
  ]}}));
  await page.route('**/*.webm',r=>r.fulfill({path:resolve('tests/fixtures/synthetic-car.webm'),contentType:'video/webm'}));
  await page.goto('/');
  const video=page.locator('.map-video video');
  await expect(video).toHaveAttribute('src','/inside.webm');
  await expect.poll(()=>video.evaluate(el=>(el as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  const preview = page.locator('.map-video');
  const curve = preview.locator('.video-link path:last-child');
  const readCurve=()=>curve.evaluate(el=>{
    const path=el as SVGPathElement,style=(el.closest('button')!).style;
    const start=path.getPointAtLength(0),end=path.getPointAtLength(path.getTotalLength());
    return {error:Math.hypot(start.x-parseFloat(style.getPropertyValue('--pin-x')),
      start.y-parseFloat(style.getPropertyValue('--pin-y'))),
      bow:path.getTotalLength()-Math.hypot(end.x-start.x,end.y-start.y),end:end.x};
  });
  await expect(curve).toHaveAttribute('d',/ C/);
  await expect(curve).toHaveCSS('stroke','rgb(203, 255, 0)');
  expect((await readCurve()).error).toBeLessThan(.01);
  expect((await readCurve()).bow).toBeGreaterThan(.1);
  const offset = () => preview.evaluate(el => ({
    x:parseFloat(getComputedStyle(el).getPropertyValue('--pin-x')),
    y:parseFloat(getComputedStyle(el).getPropertyValue('--pin-y')) - el.clientHeight/2,
    width:el.clientWidth,
  }));
  await expect.poll(async ()=>(await offset()).x).toBeLessThan(-10);
  expect(Math.abs((await offset()).y)).toBeLessThanOrEqual(1);
  const box = (await page.locator('.map-stage').boundingBox())!;
  const y = box.y + box.height*.65;
  await page.mouse.move(box.x+25,y);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2-30,y,{steps:10});
  await page.mouse.up();
  await expect.poll(async ()=>{
    const {x,width}=await offset();
    return x-width;
  }).toBeGreaterThan(10);
  await expect.poll(async ()=>(await readCurve()).end).toBeGreaterThan(100);
  expect((await readCurve()).error).toBeLessThan(.01);
  await expect(page.locator('.road-summary,.road-video')).toHaveCount(0);
  expect(aheadCalls).toBe(0);
  if (isMobile) await page.getByRole('button',{name:'레이어·CCTV'}).click();
  await page.getByRole('checkbox',{name:'CCTV 자동 재생'}).uncheck();
  await expect(video).toHaveCount(0);
});

test('live position follows GPS without replacing a visible CCTV video', async ({page, context, isMobile}) => {
  await context.grantPermissions(['geolocation']);
  const fix = {longitude:126.9783882, latitude:37.5666103, accuracy:5};
  await testRoad(page);
  await context.setGeolocation({...fix,latitude:37.566});
  await page.route('**/api/config',r=>r.fulfill({json:{cctv:true,embed:true}}));
  await page.route('**/api/cctv?**',r=>r.fulfill({json:{source:'its',cameras:[
    {id:'behind',name:'후방',position:[fix.longitude,37.5665],kind:'video',url:'/behind.webm'},
    {id:'parallel',name:'[다른도로] 인접',position:[fix.longitude,37.5685],kind:'video',url:'/parallel.webm'},
    {id:'gps',name:'시험 영상',position:[fix.longitude,37.569],kind:'video',url:'/gps.webm'},
  ]}}));
  await page.route('**/behind.webm',r=>r.abort());
  await page.route('**/parallel.webm',r=>r.abort());
  await page.route('**/gps.webm',r=>r.fulfill({path:resolve('tests/fixtures/synthetic-car.webm'),contentType:'video/webm'}));
  await page.goto('/');
  const locate = page.getByRole('button',{name:'내 위치로 이동'});
  const marker = page.locator('.current-location');
  const map = page.locator('.map-stage');
  async function markerHeightRatio() {
    const bounds = (await map.boundingBox())!;
    const point = (await marker.boundingBox())!;
    return (point.y + point.height / 2 - bounds.y) / bounds.height;
  }
  await expect(marker).toBeVisible();
  await expect(locate).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.map-scale')).toHaveText('500 m');
  await expect.poll(markerHeightRatio).toBeCloseTo(.9, 2);
  await expect(page.locator('.map-video video')).toHaveCount(0);
  await context.setGeolocation(fix);
  await expect(page.locator('.map-video')).toHaveCount(1);
  await expect(page.locator('.map-video video')).toHaveAttribute('src','/gps.webm');
  const video = await page.locator('.map-video video').elementHandle();
  const initialCenter = await page.locator('.footer-center').textContent();
  await context.setGeolocation({...fix, latitude:37.5671});
  await expect(page.locator('.footer-center')).not.toHaveText(initialCenter!);
  await expect.poll(markerHeightRatio).toBeCloseTo(.9, 2);
  expect(await video!.evaluate(el=>el===document.querySelector('.map-video video'))).toBe(true);
  const bounds = (await map.boundingBox())!;
  const x = bounds.x + bounds.width * .25;
  const y = bounds.y + bounds.height * .68;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+70,y+25,{steps:8});
  await page.mouse.up();
  await expect(locate).toHaveAttribute('aria-pressed','false');
  await expect(page.getByRole('button',{name:'[다른도로] 인접 영상 확대'})).toBeVisible();
  const oldMarker = await marker.boundingBox();
  const mapCenter = await page.locator('.footer-center').textContent();
  await context.setGeolocation({...fix, latitude:37.568});
  await expect.poll(async()=>(await marker.boundingBox())?.y).not.toEqual(oldMarker?.y);
  await expect(page.locator('.footer-center')).toHaveText(mapCenter!);
  await locate.click();
  await expect(page.getByRole('button',{name:'[다른도로] 인접 영상 확대'})).toHaveCount(0);
  await expect.poll(markerHeightRatio).toBeCloseTo(.9, 2);
  const viewport = page.viewportSize()!;
  await page.setViewportSize({...viewport, height:viewport.height - 120});
  await expect.poll(markerHeightRatio).toBeCloseTo(.9, 2);
  await expect(page.getByRole('button',{name:'위치 갱신 중지'})).toHaveCount(0);
  if (isMobile) await page.getByRole('button',{name:'레이어·CCTV'}).click();
  await page.getByRole('checkbox',{name:'내 위치 갱신'}).uncheck();
  await expect(marker).toHaveCount(0);
});

test('GPS course turns the map while keeping location and CCTV anchored', async ({page,context,isMobile}) => {
  await context.grantPermissions(['geolocation']);
  const first = { longitude:126.97839, latitude:37.56661, accuracy:5 };
  await testRoad(page,true);
  await context.setGeolocation(first);
  await page.route('**/api/config',r=>r.fulfill({json:{cctv:true,embed:true}}));
  await page.route('**/api/cctv?**',r=>r.fulfill({json:{source:'its',cameras:[
    {id:'east',name:'동쪽 CCTV',position:[126.98139,37.56661],kind:'video',url:'/heading.webm'},
  ]}}));
  await page.route('**/heading.webm',r=>r.fulfill({path:resolve('tests/fixtures/synthetic-car.webm'),contentType:'video/webm'}));
  await page.goto('/');
  const marker = page.locator('.current-location');
  const stage = page.locator('.map-stage');
  await expect(marker).toBeVisible();
  await context.setGeolocation({...first,longitude:126.97939});
  const frame=page.locator('.map-frame');
  await expect(frame).toHaveAttribute('data-heading','90');
  await expect.poll(async()=>{
    const pin=(await marker.boundingBox())!, map=(await stage.boundingBox())!;
    return (pin.y+pin.height/2-map.y)/map.height;
  }).toBeCloseTo(.9,2);
  const card = page.getByRole('button',{name:'동쪽 CCTV 영상 확대'});
  await expect(card.locator('video')).toBeVisible();
  await expect.poll(async()=>{
    const point = await card.evaluate(el => el.getBoundingClientRect().top +
      parseFloat((el as HTMLElement).style.getPropertyValue('--pin-y')));
    return point < (await marker.boundingBox())!.y;
  }).toBe(true);
  await context.setGeolocation({...first,longitude:126.97940});
  await expect(frame).toHaveAttribute('data-heading','90');
  await context.setGeolocation({...first,longitude:126.97939,latitude:37.564});
  await expect(frame).toHaveAttribute('data-heading','180');
  await expect(page.getByRole('button',{name:'위치 갱신 중지'})).toHaveCount(0);
  if (isMobile) await page.getByRole('button',{name:'레이어·CCTV'}).click();
  await page.getByRole('checkbox',{name:'내 위치 갱신'}).uncheck();
  await expect(frame).not.toHaveAttribute('data-heading');
});

const labels={
    '인천':'M5 10 Q5 3 11 3 T17 10 Q17 17 11 17 T5 10 M25 2 V24 M7 23 V30 H27 M41 2 H51 M38 8 H54 M46 8 V13 L38 20 M46 13 L53 20 M60 1 V24 M55 13 H60 M42 23 V30 H62',
    '강릉':'M4 4 H16 Q16 12 5 17 M24 1 V19 M24 11 H30 M8 26 Q8 21 16 21 T25 26 Q25 31 16 31 T8 26 M41 3 H60 V8 H42 V13 H62 M38 19 H64 M42 27 Q42 23 52 23 T61 27 Q61 31 52 31 T42 27',
    '서울':'M10 4 V13 L3 23 M10 13 L17 23 M24 1 V28 M17 12 H24 M36 5 Q36 1 46 1 T56 5 Q56 9 46 9 T36 5 M32 14 H59 M45 14 V19 M35 19 H55 V23 H36 V27 H57',
    '부산':'M5 1 V12 H22 V1 M5 6 H22 M0 18 H27 M13 18 V28 M40 2 V9 L32 16 M40 9 L48 16 M53 1 V20 M53 11 H59 M37 19 V26 H56',
  };

test('paired Seoul and Busan captions orient a fixed-size sector at the road dot',async ({page})=>{
  const cameras=['north','south','ambiguous'].map((id,i)=>({
    id, name:id, position:[126.9784,37.5666], roadPosition:[126.9784,37.5666+(i===2?-1:i)*.0021],
    roadNorthBearing:-10, kind:'image',url:'/'+id+'.svg',
  }));
  await page.route('**/api/config',r=>r.fulfill({json:{cctv:true,embed:true}}));
  await page.route('**/api/cctv?**',r=>r.fulfill({json:{source:'its',cameras}}));
  // Synthetic outlined captions. No external media or location permissions.
  const {서울:seoul,부산:busan}=labels;
  for (const {id,url} of cameras) {
    await page.route('**'+url,r=>r.fulfill({contentType:'image/svg+xml',body:
      `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480">
        <rect width="720" height="480" fill="#273345"/>
        <g fill="none" stroke="white" stroke-width="3">
          <path transform="translate(60 297)" d="${id==='north'?busan:seoul}"/>
          <path transform="translate(584 297)" d="${id==='south'?busan:seoul}"/>
        </g></svg>`}));
  }
  await page.goto('/');
  const card=(id:string)=>page.getByRole('button',{name:id+' 영상 확대',exact:true});
  await expect(card('north')).toContainText('서울 방면 추정');
  await expect(card('south')).toContainText('부산 방면 추정');
  await expect(card('ambiguous').locator('img')).toBeVisible();
  await expect(card('ambiguous')).toContainText('방향 미확인');
  await expect(card('ambiguous').locator('.camera-sector')).toHaveCount(0);
  const sector=card('north').locator('.camera-sector');
  await expect(sector).toHaveAttribute('style',/rotate\(350deg\)/);
  await expect(card('south').locator('.camera-sector')).toHaveAttribute('style',/rotate\(170deg\)/);
  async function geometry(){
    return sector.evaluate(el=>{
      const box=el.getBoundingClientRect(),button=el.parentElement!;
      const rect=button.getBoundingClientRect();
      const dx=box.x+box.width/2-rect.x-parseFloat(button.style.getPropertyValue('--pin-x'));
      const dy=box.y+box.height/2-rect.y-parseFloat(button.style.getPropertyValue('--pin-y'));
      return {width:el.clientWidth,error:Math.hypot(dx,dy)};
    });
  }
  const before=await geometry();
  expect(before.error).toBeLessThan(.1);
  for (let i=0; i<4; i++) await page.getByRole('button',{name:'지도 확대',exact:true}).click();
  await expect(card('south')).toHaveCount(0);
  const after=await geometry();
  expect(after.width).toEqual(before.width);
  expect(after.error).toBeLessThan(.1);
});

test('three independent directions share the viewport, the fourth marker needs no stream',async ({page})=>{
  const names=['east','west','north','offline'];
  const cameras=names.map((id,i)=>({
    id,name:id,position:[126.97839,37.56661+[0,.00165,-.00165,.00245][i]],
    roadNorthBearing:[-85,82,0,12][i],kind:'image',url:'/sign-'+id+'.svg',
  }));
  const tall='M4 4 H16 Q16 12 5 17 M24 1 V19 M24 11 H30 M8 28 Q8 23 16 23 T25 28 Q25 33 16 33 T8 28 M41 2 H60 V7 H41 V12 H61 M38 19 H64 M41 29 Q41 25 51 25 T60 29 Q60 33 51 33 T41 29';
  const pairs=[['인천','강릉'],['강릉','인천'],['부산','서울']] as const;
  await page.route('**/api/config',r=>r.fulfill({json:{cctv:true,embed:true}}));
  await page.route('**/api/cctv?**',r=>r.fulfill({json:{source:'its',cameras}}));
  let extra=0;
  await page.route('**/sign-*.svg',r=>{
    const i=cameras.findIndex(c=>r.request().url().endsWith(c.url));
    if (!pairs[i]) { extra++; return r.abort(); }
    const [left,right]=pairs[i];
    return r.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480">
      <rect width="720" height="480" fill="#283445"/>
      <g fill="none" stroke="white" stroke-width="3">
        <path transform="translate(63 298)" d="${labels[left]}"/>
        <path transform="translate(586 298)" d="${right==='강릉'?tall:labels[right]}"/>
      </g></svg>`});
  });
  await page.goto('/');
  await expect(page.locator('.camera-sector')).toHaveCount(3);
  await expect(page.locator('.marker-direction')).toHaveText('방향 미확인');
  for (const [i,[,dest]] of pairs.entries()) {
    const card=page.getByRole('button',{name:names[i]+' 영상 확대',exact:true});
    await expect(card).toContainText(dest+' 방면 추정');
    await expect(card.locator('.camera-sector')).toHaveAttribute('data-bearing',String([95,262,0][i]));
  }
  const covered=()=>page.locator('.camera-sector').evaluateAll(sectors=>{
    const videos=Array.from(document.querySelectorAll('.preview-media'),v=>v.getBoundingClientRect());
    return sectors.some(sector=>{
      const box=sector.getBoundingClientRect(),rad=Number(sector.getAttribute('data-bearing'))*Math.PI/180;
      const x=box.x+box.width/2+50*Math.sin(rad),y=box.y+box.height/2-50*Math.cos(rad);
      return videos.some(v=>x>=v.left && x<=v.right && y>=v.top && y<=v.bottom);
    });
  });
  await expect.poll(covered).toBe(false);
  expect(extra).toBe(0);
});

test('one-sided traffic captions use their own half and ignore names in the bottom banner',async ({page})=>{
  const cameras=['left','right','banner'].map((id,i)=>({
    id,name:id,position:[126.97839,37.56661+(i===2?.0016:0)],
    roadNorthBearing:-10,kind:'image',url:'/single-'+id+'.svg',
  }));
  await page.route('**/api/config',r=>r.fulfill({json:{cctv:true,embed:true}}));
  await page.route('**/api/cctv?**',r=>r.fulfill({json:{source:'its',cameras}}));
  for(const {id,url} of cameras) {
    await page.route('**'+url,r=>r.fulfill({contentType:'image/svg+xml',body:
      `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480">
        <rect width="720" height="480" fill="#273345"/>
        <g fill="none" stroke="white" stroke-width="3">
          ${id==='banner'?'':`<path transform="translate(${id==='left'?240:410} 298)" d="${labels.부산}"/>`}
          <path transform="translate(410 372)" d="${labels.서울}"/>
        </g></svg>`}));
  }
  await page.goto('/');
  const card=(name:string)=>page.getByRole('button',{name:name+' 영상 확대',exact:true});
  await expect(card('left')).toContainText('부산 반대쪽 추정');
  await expect(card('right')).toContainText('부산 방면 추정');
  await expect(card('left').locator('.camera-sector')).toHaveAttribute('data-bearing','350');
  await expect(card('right').locator('.camera-sector')).toHaveAttribute('data-bearing','170');
  await expect(card('banner')).toContainText('방향 미확인');
  await expect(page.locator('.camera-sector')).toHaveCount(2);
});

test('highway captions use the road dictionary and ignore smaller exit distances',async ({page})=>{
  const cameras=['junction','ring','exit'].map((id,i)=>({
    id,name:id,position:[126.97839,37.56661+[0,.00165,-.00165][i]],
    roadNorthBearing:-15,roadDirections:{남이:-1,하남:1,판교:-1,퇴계원:1,서평택:1},
    kind:'image',url:'/route-'+id+'.svg',
  }));
  await page.route('**/api/config',r=>r.fulfill({json:{cctv:true,embed:true}}));
  await page.route('**/api/cctv?**',r=>r.fulfill({json:{source:'its',cameras}}));
  for(const {id,url} of cameras) {
    await page.route('**'+url,r=>r.fulfill({contentType:'image/svg+xml',body:
      `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480">
        <rect width="720" height="480" fill="#273345"/>
        <g font-family="sans-serif" font-weight="600" font-size="34" fill="white">
          <text x="540" y="286" font-size="23">서평택 10.0</text>
          ${id==='junction'?'<text x="70" y="328">하남</text><text x="550" y="328">남이</text>':''}
          ${id==='ring'?'<text x="550" y="328">판교</text>':''}
        </g></svg>`}));
  }
  await page.goto('/');
  const card=(id:string)=>page.getByRole('button',{name:id+' 영상 확대',exact:true});
  await expect(card('junction')).toContainText('남이 방면 추정');
  await expect(card('ring')).toContainText('판교 방면 추정');
  await expect(card('junction').locator('.camera-sector')).toHaveAttribute('data-bearing','165');
  await expect(card('exit')).toContainText('방향 미확인');
  await expect(page.locator('.camera-sector')).toHaveCount(2);
});

test('low national route captions need arrows and unknown feeds show a reason', async ({page})=>{
  const cameras=['low','no-arrow','conflict'].map((id,i)=>({
    id,name:id,position:[126.97839,37.56661+[0,.00165,-.00165][i]],
    roadNorthBearing:75,roadDirections:{군산:id==='conflict'?1:-1,전주:1},
    roadEnds:['군산','전주'],kind:'image',url:'/lower-'+id+'.svg',
  }));
  await page.route('**/api/config',r=>r.fulfill({json:{cctv:true,embed:true}}));
  await page.route('**/api/cctv?**',r=>r.fulfill({json:{source:'its',cameras}}));
  for(const {id,url} of cameras) {
    await page.route('**'+url,r=>r.fulfill({contentType:'image/svg+xml',body:
      `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480">
        <rect width="720" height="480" fill="#202938"/>
        <g fill="white" font-family="sans-serif" font-size="30" font-weight="600">
          <text x="74" y="399">군산</text><text x="552" y="399">전주</text>
          ${id==='no-arrow'?'':'<path d="M52 370h14v13h7l-14 16-14-16h7z M616 399h14v-13h7l-14-16-14 16h7z"/>'}
        </g></svg>`}));
  }
  await page.goto('/');
  const card=(name:string)=>page.getByRole('button',{name:name+' 영상 확대',exact:true});
  await expect(card('low')).toContainText('전주 방면 추정');
  await expect(card('no-arrow')).toContainText('방향 미확인 · 지명 판독 실패');
  await expect(card('conflict')).toContainText('방향 미확인 · 방향 충돌');
  await expect(page.locator('.camera-sector')).toHaveCount(1);
});

test('stationary phone compass rotates with permission and corrects landscape', async ({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({longitude:126.97839,latitude:37.56661,accuracy:5});
  await page.addInitScript(()=>{
    Object.defineProperty(DeviceOrientationEvent,'requestPermission',{value:async()=>{
      if (!navigator.userActivation.isActive) throw new DOMException('User gesture required','NotAllowedError');
      return 'granted';
    }});
    Object.defineProperty(screen.orientation,'angle',{configurable:true,value:0});
  });
  await page.goto('/');
  const frame=page.locator('.map-frame');
  await expect(page.locator('.current-location')).toBeVisible();
  const permission = page.getByRole('button',{name:'나침반 사용 허용'});
  await permission.click();
  await expect(permission).toHaveCount(0);
  await expect(page.getByText('나침반 신호 확인 중')).toBeVisible();
  const turn = (value:number)=>page.evaluate(angle=>{
    const event = new Event('deviceorientation');
    Object.defineProperty(event,'webkitCompassHeading',{value:angle});
    window.dispatchEvent(event);
  },value);
  await turn(90);
  await expect(frame).toHaveAttribute('data-heading','90');
  await turn(180);
  await expect(frame).toHaveAttribute('data-heading','180');
  await page.evaluate(()=>{
    Object.defineProperty(screen.orientation,'angle',{value:90});
    screen.orientation.dispatchEvent(new Event('change'));
  });
  await expect(frame).toHaveAttribute('data-heading','270');
  await page.getByRole('button',{name:'나침반 끄기'}).click();
  await turn(135);
  await expect(frame).not.toHaveAttribute('data-heading');
});

test('previously granted compass access resumes automatically on reload', async ({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({longitude:126.97839,latitude:37.56661,accuracy:5});
  await page.addInitScript(()=>Object.defineProperty(DeviceOrientationEvent,'requestPermission',{
    value:async()=> 'granted',
  }));
  await page.goto('/');
  await expect(page.getByRole('button',{name:'나침반 끄기'})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button',{name:'나침반 끄기'})).toBeVisible();
  await expect(page.getByRole('button',{name:'나침반 사용 허용'})).toHaveCount(0);
  await page.evaluate(()=>window.dispatchEvent(Object.assign(new Event('deviceorientation'),{webkitCompassHeading:90})));
  await expect(page.locator('.map-frame')).toHaveAttribute('data-heading','90');
  const reconnect = page.getByRole('button',{name:'나침반 다시 연결'});
  await expect(reconnect).toBeVisible({timeout:8000});
  await reconnect.click();
  await expect(reconnect).toHaveCount(0);
  await page.evaluate(()=>window.dispatchEvent(Object.assign(new Event('deviceorientation'),{webkitCompassHeading:135})));
  await expect(page.locator('.map-frame')).toHaveAttribute('data-heading','135');
});

test('absolute device orientation works without GPS motion and ignores relative alpha', async ({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({longitude:126.97839,latitude:37.56661,accuracy:5});
  await page.addInitScript(()=>Object.defineProperty(DeviceOrientationEvent,'requestPermission',{value:undefined}));
  await page.goto('/');
  await expect(page.locator('.current-location')).toBeVisible();
  const frame=page.locator('.map-frame');
  await page.evaluate(()=>window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute',{alpha:315,absolute:true})));
  await expect(frame).toHaveAttribute('data-heading','45');
  await page.evaluate(()=>window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:240})));
  await page.waitForTimeout(200);
  await expect(frame).toHaveAttribute('data-heading','45');
});
