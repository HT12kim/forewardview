import type {Page} from '@playwright/test';

export async function testRoad(page:Page, east=false) {
  const points = east
    ? [[126.97,37.56661,0],[127,37.56661,2650]]
    : [[126.97839,37.55,0],[126.97839,37.59,4440]];
  await page.route(/forward-roads\/253-75\.json\?no-inline$/, route=>
    route.fulfill({json:[[1,'시험',points]]}));
}
