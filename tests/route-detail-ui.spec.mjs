import { test, expect } from '@playwright/test';

const item = {
  co: 'KMB', route: '74X', bound: 'outbound', dir: 'O', service_type: '1', seq: 1,
  stopId: 'stop-1', stopName: '第一站', origin: '觀塘碼頭', dest: '大埔中心'
};

async function prepare(page) {
  let etaRequestCount = 0;
  await page.addInitScript(value => {
    localStorage.setItem('buspulse.first-use-tour.v1', '1');
    localStorage.setItem('busboard.items.v1', JSON.stringify([value]));
    localStorage.setItem('busboard.user-defaults.v1', '[]');
  }, item);
  await page.route('**/v1/transport/kmb/route-stop/**', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ data: [
      { seq: 1, stop: 'stop-1' }, { seq: 2, stop: 'stop-2' }, { seq: 3, stop: 'stop-3' }
    ] })
  }));
  await page.route('**/v1/transport/kmb/stop', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ data: [
      { stop:'stop-1', name_tc:'第一站', name_en:'FIRST STATION', lat:'22.30', long:'114.20' },
      { stop:'stop-2', name_tc:'第二站', name_en:'SECOND STATION', lat:'22.31', long:'114.21' },
      { stop:'stop-3', name_tc:'第三站', name_en:'THIRD STATION', lat:'22.32', long:'114.22' }
    ] })
  }));
  await page.route('**/v1/transport/kmb/route-eta/**', route => {
    etaRequestCount += 1;
    const now = Date.now();
    return route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ data: [
        { seq:1, dir:'O', eta:new Date(now + 1*60*1000).toISOString(), eta_seq:1 },
        { seq:1, dir:'O', eta:new Date(now + 15*60*1000).toISOString(), eta_seq:2 },
        { seq:2, dir:'O', eta:new Date(now + 3*60*1000).toISOString(), eta_seq:1 },
        { seq:2, dir:'O', eta:new Date(now + 18*60*1000).toISOString(), eta_seq:2 },
        { seq:3, dir:'O', eta:new Date(now + 30*60*1000).toISOString(), eta_seq:1 }
      ] })
    });
  });
  await page.route('**/search.kmb.hk/KMBWebSite/Function/FunctionRequest.ashx?action=getschedule**', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ result:true, data:{ '01': [
      { ServiceType:'01', DayType:'MF', BoundText1:'05:30-06:00', BoundTime1:'15', BoundText2:'05:45-06:15', BoundTime2:'20' },
      { ServiceType:'01', DayType:'MF', BoundText1:'06:00-24:20', BoundTime1:'8-11', BoundText2:'06:15-24:00', BoundTime2:'10-15' }
    ] } })
  }));
  await page.goto('./?smoke=route-detail-ui', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-detail-id]')).toBeVisible();
  return () => etaRequestCount;
}

test('opens full-screen timeline and changes selected stop without side effects', async ({ page }) => {
  await prepare(page);
  await page.locator('[data-detail-id]').click();
  await expect(page.locator('#routeDetail')).toHaveClass(/on/);
  await expect(page.locator('#routeDetail')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('.stop-row')).toHaveCount(3);
  await expect(page.locator('.stop-row.is-selected')).toContainText('第一站');
  await page.locator('[data-detail-stop="2"]').click();
  await expect(page.locator('.detail-current-name')).toContainText('第二站');
  await expect(page.locator('.stop-row.is-selected')).toContainText('第二站');
  await expect(page.locator('.detail-status')).toContainText('即時資料');
  await expect(page.locator('.detail-eta strong').first()).toContainText('3');
  await expect(page.locator('.detail-live-dock')).toBeVisible();
  await expect(page.locator('.detail-eta-panel')).toHaveCSS('z-index', '3');
  await expect(page.locator('#routeDetail')).toHaveCSS('overflow-anchor', 'none');
  await expect(page.locator('.detail-eta')).toHaveCount(3);
  await page.locator('#routeDetail').evaluate(el => { el.style.height = '200px'; el.style.overflow = 'auto'; el.scrollTop = 140; updateRouteDetailCompact(); });
  await expect(page.locator('.detail-live-dock')).not.toHaveClass(/compact/);
  await expect(page.locator('.detail-eta')).toHaveCount(3);
  await expect(page.locator('.detail-live-dock .detail-current')).toBeVisible();
  await expect(page.locator('.detail-gps-panel:not(.is-live)')).toHaveCount(0);
  await expect(page.locator('.detail-eta-panel')).toHaveCSS('position', 'sticky');
  await expect(page.locator('.detail-status')).toHaveAttribute('aria-live', 'polite');
  await expect(page.locator('#routeDetailOperator')).toHaveText('KMB');
  await expect(page.locator('#routeDetailOperator')).toHaveClass(/KMB/);
  await expect(page.locator('#routeDetailOperator')).toHaveCSS('color', 'rgb(231, 25, 45)');
  await expect(page.locator('.detail-route-icon')).toHaveText('🚌');
  await expect(page.locator('[data-detail-refresh]')).toHaveAttribute('aria-label', '立即更新全部車站 ETA');
  await expect(page.locator('[data-detail-gps]')).toBeVisible();
  await expect(page.locator('[data-detail-gps]')).toHaveCSS('color', 'rgb(214, 219, 226)');
  await expect(page.locator('[data-detail-gps]')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('[data-detail-gps]')).toHaveAttribute('aria-pressed', 'false');
  const stateCss = (await page.locator('style').allTextContents()).join('\n');
  expect(stateCss).toContain('.detail-summary-tool.gps.is-active');
  expect(stateCss).toContain('filter:grayscale(1) brightness(.72)');
  expect(stateCss).toContain('.detail-summary-tool.gps.is-active{background:transparent');
  expect(stateCss).toContain('.detail-summary-tool.gps.is-active::before{filter:none;}');
  await expect(page.locator('[data-detail-refresh]')).toHaveCSS('color', 'rgb(255, 211, 78)');
  await expect(page.locator('[data-detail-refresh]')).toHaveCSS('font-size', '0px');
  const gpsCss = (await page.locator('style').allTextContents()).join('\n');
  expect(gpsCss).toContain('data:image/svg+xml');
  expect(gpsCss).toContain("content:'↻'");
  await expect(page.locator('.detail-inference, .summary-buses')).toHaveCount(0);
  await expect(page.locator('.detail-eta.near-arrival .near-arrival-dot').first()).toBeVisible();
  const markerCss = (await page.locator('style').allTextContents()).join('\n');
  expect(markerCss).toContain('@keyframes busBounce');
  expect(markerCss).toContain('@keyframes nearArrivalFlash');
  await expect(page.locator('.detail-bus-status')).toHaveCount(0);
  await expect(page.locator('[aria-label="巴士即將到站"]')).toHaveCount(0);
  await expect(page.locator('[aria-label="估計巴士位置"]')).toHaveCount(0);
  await expect(page.locator('.stop-copy small').first()).toContainText('FIRST STATION');
  await expect(page.locator('.stop-copy small').first()).not.toContainText('STOP-');
  await expect(page.locator('.detail-reverse')).toHaveCSS('position', 'absolute');
  await expect(page.locator('.detail-service')).toContainText('營運時間表及服務資料');
  await expect(page.locator('.detail-service')).toContainText('官方班次、服務更新');
  await expect(page.locator('.detail-service-link')).toHaveAttribute('href', /search\.kmb\.hk/);
  await expect(page.locator('.detail-official-update-link')).toContainText('查看官方最新消息／臨時改道');
  await expect(page.locator('.detail-official-update-link')).toHaveAttribute('href', /search\.kmb\.hk/);
  await expect(page.locator('.detail-frequency-title')).toContainText('官方班次頻率表');
  await expect(page.locator('.detail-frequency-row')).toHaveCount(2);
  await expect(page.locator('.detail-frequency-row').first()).toContainText('15 分鐘／班');
  await expect(page.locator('.detail-schedule-check')).toContainText('班次參考核對');
  await expect(page.locator('.detail-meta')).toContainText('首班車：05:30');
  await expect(page.locator('.detail-meta')).toContainText('尾班車：24:20');
});

test('ETA countdown ticker updates a stop row in place instead of replacing the route list', async ({ page }) => {
  await prepare(page);
  await page.clock.install();
  await page.locator('[data-detail-id]').click();
  await expect(page.locator('[data-detail-stop="1"]')).toBeVisible();
  await page.evaluate(() => {
    const stop = routeDetailState.stops[0];
    const key = String(stop.id);
    const entry = routeDetailState.etaByStop.get(key);
    entry.etas = entry.etas.map((eta, index) => index === 0
      ? { ...eta, iso:new Date(Date.now() + 45_000).toISOString(), min:1 }
      : eta);
    routeDetailState.etaByStop.set(key, entry);
    routeDetailState.detailLastFetchAt = Date.now();
    renderRouteDetail();
    window.firstStopRow = routeDetailBody.querySelector('[data-detail-stop="1"]');
  });
  await page.clock.runFor(45_000);
  const result = await page.evaluate(() => ({
    sameNode:window.firstStopRow === routeDetailBody.querySelector('[data-detail-stop="1"]'),
    rowText:routeDetailBody.querySelector('[data-detail-stop="1"]').innerText
  }));
  expect(result.sameNode).toBe(true);
  expect(result.rowText).toContain('即將到達');
});

test('summary GPS and refresh controls reserve space instead of floating over text on mobile', async ({ page }) => {
  await page.setViewportSize({ width:402, height:874 });
  await prepare(page);
  await page.locator('[data-detail-id]').click();
  await expect(page.locator('.detail-route-line')).toBeVisible();
  const layout = await page.evaluate(() => {
    const box = selector => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { left:r.left, right:r.right, top:r.top, bottom:r.bottom };
    };
    const tools = box('.detail-summary-tools');
    const title = box('.detail-route-line');
    const meta = box('.detail-meta');
    return {
      toolsPosition:getComputedStyle(document.querySelector('.detail-summary-tools')).position,
      summaryDisplay:getComputedStyle(document.querySelector('.detail-summary')).display,
      titleClear:tools.left >= title.right,
      metaClear:tools.left >= meta.right,
      toolsInsideCard:tools.right <= box('.detail-summary').right
    };
  });
  expect(layout).toEqual({
    toolsPosition:'static', summaryDisplay:'grid', titleClear:true, metaClear:true, toolsInsideCard:true
  });
});

test('service accordion keeps a clear, single-line mobile heading', async ({ page }) => {
  await page.setViewportSize({ width:375, height:812 });
  await prepare(page);
  await page.locator('[data-detail-id]').click();
  await expect(page.locator('.detail-service summary')).toBeVisible();
  const hierarchy = await page.locator('.detail-service summary').evaluate(summary => {
    const title = summary.querySelector('.detail-service-title');
    const subtitle = summary.querySelector('small');
    const titleBox = title.getBoundingClientRect();
    const subtitleBox = subtitle.getBoundingClientRect();
    const summaryBox = summary.getBoundingClientRect();
    return {
      title:title.textContent, subtitle:subtitle.textContent,
      titleHeight:titleBox.height,
      subtitleHeight:subtitleBox.height,
      titleTop:titleBox.top, subtitleTop:subtitleBox.top,
      titleRight:titleBox.right, summaryRight:summaryBox.right
    };
  });
  expect(hierarchy).toMatchObject({
    title:'營運時間表及服務資料', subtitle:'官方班次、服務更新'
  });
  expect(hierarchy.titleHeight).toBeLessThan(26);
  expect(hierarchy.titleHeight).toBeGreaterThan(hierarchy.subtitleHeight);
  expect(hierarchy.subtitleTop).toBeGreaterThan(hierarchy.titleTop);
  expect(hierarchy.titleRight).toBeLessThan(hierarchy.summaryRight - 28);
});

test('map route rejects an implausible OSRM detour between adjacent stops', async ({ page }) => {
  await page.route('https://router.project-osrm.org/**', route => route.fulfill({
    status:200, contentType:'application/json',
    body:JSON.stringify({ routes:[{ distance:12000, geometry:{ coordinates:[[114.2,22.3],[114.45,22.55],[114.201,22.301]] } }] })
  }));
  await page.goto('./?smoke=route-detail-ui', { waitUntil:'domcontentloaded' });
  const path = await page.evaluate(() => roadPath([
    { lat:22.3, lng:114.2 },
    { lat:22.301, lng:114.201 }
  ]));
  expect(path).toEqual([]);
});

test('map uses the complete HKBUS CSDI route shape matched by the official E41 stop sequence', async ({ page }) => {
  const stopIds = [
    '9DD63D93684C27D6','638851B5496C1765','9394A27497B9958D','89240EC55B8818BC','B83F3546C41A5114',
    '13E458C819D90940','87F2B57F6457C6CA','EE212E6FD5124813','8394FFF35F9D2EFB','AC0BDA78C106FF7A',
    '277DD90A63454F48','40AC79F25124280A','86F4FDCF2F5D13ED','52C7FFE6629F5972','7211E63DE150A10E',
    'AAC64BCDD5B55A86','A99B6BB7F1628A08','CB1F6E0BE13D469D','08E7E3FD65881EE2','9DCBD34740D95B23',
    'F32C8A98A5D64A72'
  ];
  let osrmCalls = 0;
  await page.route('https://data.hkbus.app/routeFareList.json', route => route.fulfill({
    status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'},
    body:JSON.stringify({ routeList:{ 'E41+TAI PO TAU+SKYCITY':{
      route:'E41', gtfsId:'1462', co:['kmb'], bound:{kmb:'O'}, serviceType:'1', stops:{kmb:stopIds}
    } } })
  }));
  await page.route('https://hkbus.github.io/route-waypoints/1462-O.json', route => route.fulfill({
    status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'},
    body:JSON.stringify({type:'FeatureCollection',features:[{
      type:'Feature', properties:{ROUTE_ID:'1462',ROUTE_SEQ:1,COMPANY_CODE:'LWB',ROUTE_NAMEE:'E41'},
      geometry:{type:'MultiLineString',coordinates:[[[114.20,22.30],[114.21,22.34]],[[114.22,22.32],[114.23,22.33]]]}
    }]})
  }));
  await page.route('https://router.project-osrm.org/**', route => {
    osrmCalls++;
    return route.fulfill({status:200, contentType:'application/json',body:JSON.stringify({routes:[]})});
  });
  await page.goto('./?smoke=route-detail-ui', { waitUntil:'domcontentloaded' });
  const path = await page.evaluate(async stopIds => mapRoutePath(
    {co:'KMB',route:'E41',dir:'O',bound:'outbound',service_type:'1'},
    stopIds.map((id, index) => ({id,seq:index+1}))
  ), stopIds);
  expect(path).toEqual([
    [[22.30,114.20],[22.34,114.21]],
    [[22.32,114.22],[22.33,114.23]]
  ]);
  const bounds = await page.evaluate(path => routeMapBoundsPoints([
    {lat:22.30,lng:114.20}, {lat:22.33,lng:114.23}
  ], path), path);
  expect(bounds).toContainEqual([22.34,114.21]);
  expect(osrmCalls).toBe(0);
});

test('map keeps the OSRM fallback when no matching official route shape exists', async ({ page }) => {
  await page.route('https://data.hkbus.app/routeFareList.json', route => route.fulfill({
    status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'},
    body:JSON.stringify({routeList:{}})
  }));
  await page.route('https://router.project-osrm.org/**', route => route.fulfill({
    status:200, contentType:'application/json',
    body:JSON.stringify({routes:[{distance:1600,duration:120,geometry:{coordinates:[[114.2,22.3],[114.205,22.305],[114.21,22.31]]}}]})
  }));
  await page.goto('./?smoke=route-detail-ui', { waitUntil:'domcontentloaded' });
  const path = await page.evaluate(() => mapRoutePath({co:'KMB',route:'74X',dir:'O',service_type:'1'}, [
    {id:'a',lat:22.3,lng:114.2}, {id:'b',lat:22.31,lng:114.21}
  ]));
  expect(path).toEqual([[[22.3,114.2],[22.305,114.205],[22.31,114.21]]]);
});

test('map route rejects reported mileage shorter than its endpoint distance', async ({ page }) => {
  await page.route('https://router.project-osrm.org/**', route => route.fulfill({
    status:200, contentType:'application/json',
    body:JSON.stringify({ routes:[{ distance:500, duration:900, geometry:{ coordinates:[[114.2,22.3],[114.205,22.305],[114.21,22.31]] } }] })
  }));
  await page.goto('./?smoke=route-detail-ui', { waitUntil:'domcontentloaded' });
  const path = await page.evaluate(() => roadPath([
    { id:'a', lat:22.3, lng:114.2 }, { id:'b', lat:22.31, lng:114.21 }
  ], new Map([
    ['a', { iso:new Date(Date.now() + 60000).toISOString(), etaSeq:1 }],
    ['b', { iso:new Date(Date.now() + 180000).toISOString(), etaSeq:1 }]
  ])));
  expect(path).toEqual([]);
});

test('open service information stays open during detail refreshes', async ({ page }) => {
  await prepare(page);
  await page.locator('[data-detail-id]').click();
  const service = page.locator('.detail-service');
  await expect(service).toBeVisible();
  await service.locator('summary').click();
  await expect(service).toHaveAttribute('open', '');
  await page.evaluate(() => renderRouteDetail());
  await expect(page.locator('.detail-service')).toHaveAttribute('open', '');
  await page.evaluate(() => renderRouteDetail());
  await expect(page.locator('.detail-service')).toHaveAttribute('open', '');
});

test('finds the nearest route stop from the current location before adding a route', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('buspulse.first-use-tour.v1', '1');
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      configurable:true,
      value:success => success({ coords:{ latitude:22.31002, longitude:114.21002, accuracy:12 } })
    });
  });
  await prepare(page);
  await page.evaluate(route => { openSheet(); viewStops(route); }, {
    co:'KMB', route:'74X', bound:'outbound', dir:'O', service_type:'1',
    origin:'觀塘碼頭', dest:'大埔中心', dirLabel:'觀塘碼頭 → 大埔中心'
  });
  await expect(page.locator('#nearbyStopBtn')).toBeVisible();
  await page.locator('#nearbyStopBtn').click();
  await expect(page.locator('#nearbyStopResult')).toContainText('最近站：第 2 站「第二站」');
  await expect(page.locator('#nearbyStopResult')).toContainText('定位誤差約 12 米');
  await expect(page.locator('[data-s="1"]')).toHaveClass(/nearby-stop/);
  await expect(page.locator('#confirmNearbyStop')).toHaveText('使用呢個站');
});

test('schedule validation compares visible ETA count with the official headway', async ({ page }) => {
  await page.goto('./?smoke=route-detail-scheduled-cue', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(() => ({
    bounds: scheduleFrequencyBounds('8-11'),
    label: scheduleFrequencyText('8-11'),
    check: detailScheduleValidation({ current:{ freq:'8-11' } }, [
      { iso:new Date(Date.now() + 10 * 60000).toISOString(), sched:false },
      { iso:new Date(Date.now() + 30 * 60000).toISOString(), sched:false },
      { iso:new Date(Date.now() + 50 * 60000).toISOString(), sched:false },
      { iso:new Date(Date.now() + 55 * 60000).toISOString(), sched:false },
      { iso:new Date(Date.now() + 59 * 60000).toISOString(), sched:false }
    ]).className
  }));
  expect(result).toMatchObject({ bounds:{ min:8, max:11 }, label:'8–11 分鐘／班', check:'ok' });
});

test('Escape and browser Back close the overlay and restore the entry focus', async ({ page }) => {
  await prepare(page);
  const entry = page.locator('[data-detail-id]');
  await entry.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#routeDetail')).not.toHaveClass(/on/);
  await expect(entry).toBeFocused();
  await expect.poll(() => page.evaluate(() => routeDetailState.detailTicker)).toBeNull();
  await entry.click();
  await page.goBack();
  await expect(page.locator('#routeDetail')).not.toHaveClass(/on/);
});

test('detail close restores focus after the originating card is rerendered', async ({ page }) => {
  await prepare(page);
  const entry = page.locator('[data-detail-id]').first();
  await entry.click();
  await page.evaluate(() => shell());
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name:'查看完整路線及沿途車站', exact:true })).toBeFocused();
});

test('route detail trigger is compact and does not add a text row to the card', async ({ page }) => {
  await prepare(page);
  const entry = page.locator('[data-detail-id]').first();
  await expect(entry).toHaveAttribute('aria-label', '查看完整路線及沿途車站');
  await expect(entry.locator('xpath=..')).toHaveClass(/stop/);
  await expect(page.locator('text=查看完整路線及沿途車站　›')).toHaveCount(0);
});

for (const theme of ['dark', 'light']) {
  test(`four-corner expand icon preserves the route detail button in ${theme} mode`, async ({ page }, testInfo) => {
    await prepare(page);
    await page.evaluate(value => document.body.classList.toggle('light', value === 'light'), theme);
    const entry = page.getByRole('button', { name: '查看完整路線及沿途車站', exact: true });
    const icon = entry.locator('svg.detail-expand-icon');
    await expect(icon).toBeVisible();
    await expect(icon).toHaveAttribute('aria-hidden', 'true');
    await expect(icon).toHaveAttribute('focusable', 'false');
    await expect(icon).toHaveAttribute('viewBox', '0 0 24 24');
    await expect(icon).toHaveCSS('width', '18px');
    await expect(icon).toHaveCSS('height', '18px');
    await expect(icon).toHaveAttribute('stroke', 'currentColor');
    await expect(icon.locator('path')).toHaveCount(4);
    expect(await icon.locator('path').evaluateAll(paths => paths.map(path => path.getAttribute('d')))).toEqual([
      'M12 12 3 3M3 8V3h5', 'M12 12 21 3M16 3h5v5',
      'M12 12 3 21M3 16v5h5', 'M12 12 21 21M16 21h5v-5'
    ]);
    await expect(entry).not.toContainText('☷');
    expect(await icon.evaluate(el => getComputedStyle(el).stroke)).toBe(await entry.evaluate(el => getComputedStyle(el).color));
    await page.locator('.card').first().screenshot({ path: testInfo.outputPath(`expand-icon-${theme}.png`) });
    await icon.click();
    await expect(page.locator('#routeDetail')).toHaveClass(/on/);
    await page.keyboard.press('Escape');
    await expect(entry).toBeFocused();
    await entry.press('Enter');
    await expect(page.locator('#routeDetail')).toHaveClass(/on/);
  });
}

test('reverse direction swaps supported route variants without inventing a GMB variant', async ({ page }) => {
  await page.goto('./?smoke=route-detail-reverse', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(kmbItem => ({
    kmb: reverseDetailItem(kmbItem),
    compact: reverseDetailItem({ ...kmbItem, origin:undefined, stopName:'大埔中心總站' }),
    gmb: reverseDetailItem({ co:'GMB', route:'1', route_id:'G1', route_seq:1, origin:'甲', dest:'乙' })
  }), item);
  expect(result.kmb).toMatchObject({ dir:'I', bound:'inbound', origin:'大埔中心', dest:'觀塘碼頭' });
  expect(result.compact).toMatchObject({ dir:'I', origin:'大埔中心', dest:'大埔中心總站' });
  expect(result.gmb).toBeNull();
});

test('reverse auto-pair always uses the opposite direction origin', async ({ page }) => {
  await page.goto('./?smoke=route-detail-reverse-pair', { waitUntil:'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const outbound = { co:'KMB', route:'74X', bound:'O', dir:'O', service_type:'1', origin:'大埔中心', dest:'觀塘碼頭' };
    const inbound = { co:'KMB', route:'74X', bound:'I', dir:'I', service_type:'1', origin:'觀塘碼頭', dest:'大埔中心' };
    window.__vs = [outbound, inbound];
    items.splice(0, items.length);
    routeStopsCache.set(routeVariantKey(inbound), [
      { seq:1, id:'KT', name:'觀塘碼頭', lat:22.31, lng:114.22 },
      { seq:2, id:'middle', name:'太和站', lat:22.40, lng:114.19 },
      { seq:3, id:'TP904', name:'大埔中心總站', lat:22.45, lng:114.16 }
    ]);
    const terminal = await findReverseStop(outbound, { seq:1, id:'TP904', name:'大埔中心總站', lat:22.45, lng:114.16 });
    const middle = await findReverseStop(outbound, { seq:3, id:'middle', name:'太和站', lat:22.40, lng:114.19 });
    await addItem(outbound, { seq:3, id:'middle', name:'太和站' });
    const cards = items.map(({dir,stopId,stopName,dest}) => ({dir,stopId,stopName,dest}));
    return { terminalStop:terminal?.stop?.id, terminalFallback:terminal?.pairedAtRouteOrigin===true, middleStop:middle?.stop?.id, middleFallback:middle?.pairedAtRouteOrigin===true, reverseBound:middle?.variant?.bound, cards };
  });
  expect(result.terminalStop).toBe('KT');
  expect(result.terminalFallback).toBe(true);
  expect(result.middleStop).toBe('KT');
  expect(result.middleFallback).toBe(true);
  expect(result.reverseBound).toBe('I');
  expect(result.cards).toEqual([
    {dir:'O',stopId:'middle',stopName:'太和站',dest:'觀塘碼頭'},
    {dir:'I',stopId:'KT',stopName:'觀塘碼頭',dest:'大埔中心'}
  ]);
});

test('detail fare lookup follows direction and never invents first or last service times', async ({ page }) => {
  await page.goto('./?smoke=route-detail-metadata', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(() => ({
    outbound: detailFareValue({ co:'KMB', route:'74X', dir:'O' }, { 'KMB|74X|1':11.5 }),
    inbound: detailFareValue({ co:'KMB', route:'74X', dir:'I' }, { 'KMB|74X|2':11.5 }),
    missing: detailFareValue({ co:'KMB', route:'UNKNOWN', dir:'O' }, {})
  }));
  expect(result.outbound).toBe('$11.5');
  expect(result.inbound).toBe('$11.5');
  expect(result.missing).toBe('官方資料未提供');
});

test('ETA time-drop estimator counts monotonic waves and one-minute drops', async ({ page }) => {
  await page.goto('./?smoke=route-detail-estimator', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(() => {
    const stops = [{ id:'a', seq:1 }, { id:'b', seq:2 }, { id:'c', seq:3 }, { id:'d', seq:4 }];
    const base = Date.now() + 60000;
    const etaByStop = new Map([
      ['a', { status:'ready', etas:[{ iso:new Date(base).toISOString(), etaSeq:1 }] }],
      ['b', { status:'ready', etas:[{ iso:new Date(base + 180000).toISOString(), etaSeq:1 }] }],
      ['c', { status:'ready', etas:[{ iso:new Date(base - 60000).toISOString(), etaSeq:1 }] }],
      ['d', { status:'ready', etas:[{ iso:new Date(base + 120000).toISOString(), etaSeq:1 }] }]
    ]);
    return estimateActiveBusWaves(stops, etaByStop);
  });
  expect(result).toMatchObject({ count:2, drops:1, samples:4 });
});

test('scheduled ETA within five minutes stays a timetable value, not a moving-bus cue', async ({ page }) => {
  await page.goto('./?smoke=route-detail-scheduled-cue', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(() => ({
    near: detailEtaShouldShowBus({ sched:true, min:3 }),
    far: detailEtaShouldShowBus({ sched:true, min:8 })
  }));
  expect(result).toEqual({ near:false, far:false });
});

test('ETA wave estimate places virtual buses between the correct stops', async ({ page }) => {
  await page.goto('./?smoke=route-detail-virtual-buses', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(() => {
    const now = Date.now();
    const stops = [{id:'a',seq:1},{id:'b',seq:2},{id:'c',seq:3},{id:'d',seq:4}];
    const etaByStop = new Map([
      ['a',{status:'ready',etas:[{etaSeq:1,iso:new Date(now-60000).toISOString()},{etaSeq:2,iso:new Date(now+120000).toISOString()}]}],
      ['b',{status:'ready',etas:[{etaSeq:1,iso:new Date(now+60000).toISOString()},{etaSeq:2,iso:new Date(now-60000).toISOString()}]}],
      ['c',{status:'ready',etas:[{etaSeq:1,iso:new Date(now+180000).toISOString()},{etaSeq:2,iso:new Date(now+60000).toISOString()}]}],
      ['d',{status:'ready',etas:[{etaSeq:1,iso:new Date(now+240000).toISOString()},{etaSeq:2,iso:new Date(now+120000).toISOString()}]}]
    ]);
    return deriveVirtualBusSegments(stops, etaByStop, now);
  });
  expect(result.map(x => x.fromSeq)).toEqual([1,2]);
});

test('endpoint ETA queues estimate buses on a long adjacent no-stop segment', async ({ page }) => {
  await page.goto('./?smoke=route-detail-long-gap-arrivals', { waitUntil: 'domcontentloaded' });
  const result=await page.evaluate(() => {
    const now=Date.now();
    const stops=[{id:'a',seq:1,cumulativeDistanceMeters:0},{id:'b',seq:2,cumulativeDistanceMeters:8000}];
    const meta={status:'ready',fetchedAt:new Date(now).toISOString(),sourceTimestamp:new Date(now).toISOString()};
    const etaByStop=new Map([['a',{...meta,etas:[
      {etaSeq:1,iso:new Date(now+600000).toISOString()},
      {etaSeq:2,iso:new Date(now+1200000).toISOString()}
    ]}],['b',{...meta,etas:[
      {etaSeq:1,iso:new Date(now+120000).toISOString()},
      {etaSeq:2,iso:new Date(now+660000).toISOString()},
      {etaSeq:3,iso:new Date(now+1320000).toISOString()}
    ]}]]);
    const segments=deriveVirtualBusSegments(stops,etaByStop,now);
    return segments.map(segment=>({
      fromSeq:segment.fromSeq,toSeq:segment.toSeq,etaSeq:segment.etaSeq,
      inferred:segment.inferredFromDownstreamEta,travelMinutes:segment.travelMinutes,
      progress:detailMapEstimatedBusProgress(segment,stops,etaByStop,now),
      markerId:segment.markerId
    }));
  });
  expect(result).toHaveLength(2);
  expect(result.map(segment=>segment.etaSeq)).toEqual([1,2]);
  expect(result.every(segment=>segment.fromSeq===1 && segment.toSeq===2 && segment.inferred && segment.travelMinutes===12)).toBe(true);
  expect(result[0].progress).toBeGreaterThan(result[1].progress);
  expect(new Set(result.map(segment=>segment.markerId)).size).toBe(2);
});

test('map reserves ETA-supported vehicles on long no-stop highway gaps under the marker cap', async ({ page }) => {
  await page.goto('./?smoke=route-detail-highway-gap-budget', { waitUntil:'domcontentloaded' });
  const result=await page.evaluate(() => {
    const city=Array.from({length:10},(_,i)=>({fromSeq:i+1,toSeq:i+2,etaSeq:1,score:82,confidence:'high'}));
    const highway=[
      {fromSeq:12,toSeq:13,etaSeq:1,score:58,inferredFromDownstreamEta:true,distanceMeters:8019,progress:.403,markerId:'long-gap:12:13:1'},
      {fromSeq:12,toSeq:13,etaSeq:2,score:58,inferredFromDownstreamEta:true,distanceMeters:8019,progress:.310,markerId:'long-gap:12:13:2'}
    ];
    const selected=selectDetailMapBusSegments([...city,...highway],8,segment=>segment.progress ?? .5);
    return {count:selected.length,longGap:selected.filter(segment=>segment.inferredFromDownstreamEta).map(segment=>segment.markerId)};
  });
  expect(result.count).toBe(8);
  expect(result.longGap).toEqual(['long-gap:12:13:1','long-gap:12:13:2']);
});

test('distance fallback does not invent buses for a short stop gap', async ({ page }) => {
  await page.goto('./?smoke=route-detail-short-gap-no-bus', { waitUntil: 'domcontentloaded' });
  const result=await page.evaluate(() => {
    const now=Date.now();
    const stops=[{id:'a',seq:1,cumulativeDistanceMeters:0},{id:'b',seq:2,cumulativeDistanceMeters:550}];
    const etaByStop=new Map([['b',{status:'ready',fetchedAt:new Date(now).toISOString(),etas:[{etaSeq:1,iso:new Date(now+120000).toISOString()}]}]]);
    return deriveVirtualBusSegments(stops,etaByStop,now);
  });
  expect(result).toHaveLength(0);
});

test('bus route number fills the compact marker and scales down for longer labels', async ({ page }) => {
  await page.goto('./?smoke=route-detail-map-label-size', { waitUntil: 'domcontentloaded' });
  const result=await page.evaluate(() => ({
    short:detailMapBusNumberFontSize('74X'),
    medium:detailMapBusNumberFontSize('290E'),
    long:detailMapBusNumberFontSize('NR500'),
    icon:detailMapEstimatedBusIcon({route:'74X'},{fromSeq:1,toSeq:2}).options.html
  }));
  expect(result.short).toBeGreaterThanOrEqual(8.5);
  expect(result.short).toBeLessThanOrEqual(9);
  expect(result.medium).toBeLessThanOrEqual(result.short);
  expect(result.long).toBeLessThan(result.medium);
  expect(result.long).toBeGreaterThanOrEqual(4.5);
  expect(result.icon).toContain('font-size:' + result.short + 'px');
});

test('estimated map bus advances along its route as ETA time passes', async ({ page }) => {
  await page.goto('./?smoke=route-detail-map-bus-motion', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(() => {
    const now=Date.now(), stops=[{id:'a',seq:1,lat:22.30,lng:114.20},{id:'b',seq:2,lat:22.31,lng:114.21}];
    const etaByStop=new Map([
      ['a',{etas:[{etaSeq:1,iso:new Date(now-60000).toISOString()}]}],
      ['b',{etas:[{etaSeq:1,iso:new Date(now+180000).toISOString()}]}]
    ]);
    const segment={fromSeq:1,toSeq:2,etaSeq:1};
    const before=detailMapEstimatedBusProgress(segment,stops,etaByStop,now);
    const after=detailMapEstimatedBusProgress(segment,stops,etaByStop,now+60000);
    const line=detailMapPathForBusSegment([[[22.30,114.20],[22.305,114.205],[22.31,114.21]]],stops,0,1);
    const a=detailMapPointAlongPath(line,before), b=detailMapPointAlongPath(line,after);
    return {before,after,a,b,lineLength:line.length};
  });
  expect(result.after).toBeGreaterThan(result.before);
  expect(result.b[0]).toBeGreaterThan(result.a[0]);
  expect(result.lineLength).toBeGreaterThanOrEqual(3);
});

test('custom trip uses the selected intermediate destination instead of the terminal stop', async ({ page }) => {
  await page.goto('./?smoke=route-detail-custom-trip', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(() => {
    const stops = [
      { id:'LONG-STOP-ID-A', seq:1, name:'起點 (A001)', cumulativeDistanceMeters:0 },
      { id:'LONG-STOP-ID-B', seq:2, name:'中途上車站 (B002)', cumulativeDistanceMeters:1200 },
      { id:'LONG-STOP-ID-C', seq:3, name:'中途落車站 (C003)', cumulativeDistanceMeters:3600 },
      { id:'LONG-STOP-ID-D', seq:4, name:'尾站 (D004)', cumulativeDistanceMeters:12000 }
    ];
    routeDetailState.customFromSeq = 2;
    routeDetailState.customToSeq = 3;
    const trip = customTripResult(stops, new Map(), 2, 3);
    const html = customTripPickerDrawer(stops, 2, 3);
    routeDetailState.customFromSeq = null;
    routeDetailState.customToSeq = null;
    const defaultHtml = customTripPanel(stops);
    return { trip, hasSelectedDestination: html.includes('中途落車站') && html.includes('<small>(C003)</small>') && !html.includes('LONG-STOP-ID-C'), defaultsToTerminal: defaultHtml.includes('尾站') };
  });
  expect(result.trip).toMatchObject({ status:'estimate', from:{ seq:2 }, to:{ seq:3 }, minutes:12 });
  expect(result.hasSelectedDestination).toBe(true);
  expect(result.defaultsToTerminal).toBe(true);
});

test('arrow keys move between stops and keep the selected ETA panel in sync', async ({ page }) => {
  await prepare(page);
  await page.locator('[data-detail-id]').click();
  const first = page.locator('[data-detail-stop="1"]');
  await first.focus();
  await first.press('ArrowDown');
  await expect(page.locator('.detail-current-name')).toContainText('第二站');
  await expect(page.locator('[data-detail-stop="2"]')).toBeFocused();
  await page.locator('[data-detail-stop="2"]').press('ArrowUp');
  await expect(page.locator('.detail-current-name')).toContainText('第一站');
  await expect(first).toBeFocused();
});

test('GPS trip marker does not change the manually selected ETA stop', async ({ page }) => {
  await page.addInitScript(() => {
    window.__gps={callbacks:[],next:1};
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
      watchPosition(success){const id=window.__gps.next++;window.__gps.callbacks.push({id,success});return id;},
      clearWatch(){}
    }});
  });
  await prepare(page);
  await page.locator('[data-detail-id]').click();
  await page.locator('[data-detail-stop="2"]').click();
  await expect(page.locator('.detail-current-name')).toContainText('第二站');
  await expect(page.locator('[data-detail-stop="2"]')).toHaveClass(/is-selected/);
  await page.locator('[data-detail-gps]').click();
  await expect.poll(()=>page.evaluate(()=>routeDetailState.gpsStatus)).toBe('watching');
  await page.evaluate(()=>{
    const original=window.renderRouteDetail;
    window.detailRenderCalls=0;
    window.renderRouteDetail=(...args)=>{window.detailRenderCalls++;return original(...args);};
    window.__gps.callbacks[0].success({coords:{latitude:22.305,longitude:114.205,accuracy:12},timestamp:Date.now()});
  });
  expect(await page.evaluate(()=>window.detailRenderCalls)).toBe(0);
  await expect(page.locator('.stop-timeline [data-trip-marker]')).toHaveCount(1);
  await expect(page.locator('[data-trip-marker]')).toHaveCount(1);
  await expect(page.locator('.detail-current-name')).toContainText('第二站');
  await expect(page.locator('[data-detail-stop="2"]')).toHaveClass(/is-selected/);
  expect(await page.evaluate(()=>routeDetailState.selectedSeq)).toBe(2);
});

test('returning to the app closes the screen saver before showing the main UI', async ({ page }) => {
  await page.goto('./?smoke=route-detail-ui', { waitUntil: 'domcontentloaded' });
  const state = await page.evaluate(() => {
    openBusSaver();
    const before = document.getElementById('busSaver').classList.contains('on');
    window.dispatchEvent(new PageTransitionEvent('pageshow'));
    return { before, after: busSaverActive, visible: document.getElementById('busSaver').classList.contains('on') };
  });
  expect(state).toEqual({ before:true, after:false, visible:false });
});

test('screen saver defaults to five minutes without overriding saved preferences', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('screensaver-default-test-cleaned')) return;
    localStorage.removeItem('busboard.preferences.v1');
    sessionStorage.setItem('screensaver-default-test-cleaned', 'true');
  });
  await page.goto('./?smoke=route-detail-ui', { waitUntil:'domcontentloaded' });
  await page.locator('#prefsBtn').click();
  const saverSettings = page.locator('details.settings-group').filter({ hasText:'螢幕保護' });
  await saverSettings.locator('summary').click();
  await expect(page.locator('#busSaverDelay')).toHaveValue('300000');

  await page.evaluate(() => localStorage.setItem('busboard.preferences.v1', JSON.stringify({ screenSaverIdle:45000 })));
  await page.reload({ waitUntil:'domcontentloaded' });
  await page.locator('#prefsBtn').click();
  const reloadedSaverSettings = page.locator('details.settings-group').filter({ hasText:'螢幕保護' });
  await reloadedSaverSettings.locator('summary').click();
  await expect(page.locator('#busSaverDelay')).toHaveValue('45000');
});

test('main-board map opens selectable map with ETA-estimated buses and manual ETA refresh', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('buspulse.first-use-tour.v1','1'));
  const getEtaRequestCount = await prepare(page);
  await page.setViewportSize({ width:320, height:800 });
  await page.evaluate(() => {
    mapEtaEvidence = async () => null;
    mapRoutePath = async (_it, stops) => stops.slice(0,-1).map((stop,i) => [[stop.lat,stop.lng],[stops[i+1].lat,stops[i+1].lng]]);
  });
  const trigger = page.locator('[data-map-id]').first();
  await expect(trigger).toHaveAttribute('aria-label', '在全屏地圖查看路線');
  await trigger.click();
  await expect(page.locator('[data-detail-map-wrap]')).toHaveClass(/open/);
  await expect(page.locator('[data-detail-map-locate]')).toBeVisible();
  await expect(page.locator('[data-detail-map-context] .detail-map-route-number')).toHaveText('74X');
  await expect(page.locator('[data-detail-map-context] .detail-map-context-stop-name')).toContainText('第一站');
  await expect(page.locator('.detail-map-panel.open .detail-eta')).toHaveCount(3);
  await expect.poll(() => page.locator('.detail-map-panel.open .detail-eta strong').first().textContent(), { timeout:10000 }).not.toContain('—');
  await expect(page.locator('.detail-map-panel.open .image-stop-marker-wrap')).toHaveCount(3);
  await expect(page.locator('.detail-map-panel.open .detail-estimated-bus').first()).toBeVisible();
  await expect(page.locator('.detail-map-panel.open .detail-estimated-bus strong').first()).toHaveText('74X');
  const mapRefresh=page.locator('[data-detail-map-refresh]');
  await expect(mapRefresh).toBeVisible();
  await expect(mapRefresh).toHaveAttribute('aria-label','即時更新全部車站 ETA');
  await expect(mapRefresh).toHaveText('');
  await expect(mapRefresh).toHaveCSS('width','30px');
  await expect(mapRefresh).toHaveCSS('height','30px');
  const refreshPaths=await mapRefresh.locator('svg path').evaluateAll(paths=>paths.map(path=>path.getAttribute('d')));
  expect(refreshPaths).toEqual(['M21 2v6h-6','M3 12a9 9 0 0 1 15-6.7L21 8','M3 12a9 9 0 0 0 15 6.7']);
  const legend=page.locator('[data-detail-map-bus-legend]');
  await expect(legend).toBeVisible();
  await expect(legend).toContainText('ETA 推算點');
  const controlsOverlapLegend=await page.evaluate(() => {
    const a=document.querySelector('[data-detail-map-refresh]').getBoundingClientRect();
    const b=document.querySelector('[data-detail-map-bus-legend]').getBoundingClientRect();
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  });
  expect(controlsOverlapLegend).toBe(false);
  const beforeRefresh=getEtaRequestCount();
  const refreshClickedAt=Date.now();
  await mapRefresh.click();
  await expect(mapRefresh).toHaveAttribute('aria-busy','true');
  await expect(mapRefresh).toBeDisabled();
  await expect(mapRefresh.locator('svg')).toHaveCSS('animation-duration','0.8s');
  const elapsedSinceClick=Date.now()-refreshClickedAt;
  if (elapsedSinceClick < 500) await page.waitForTimeout(500-elapsedSinceClick);
  await expect(mapRefresh).toBeDisabled();
  await expect.poll(() => getEtaRequestCount()).toBeGreaterThan(beforeRefresh);
  await expect(mapRefresh).toBeEnabled({ timeout:2500 });
  await page.locator('.detail-map-panel.open .image-stop-marker-wrap').nth(1).click();
  await expect(page.locator('[data-detail-map-context] .detail-map-context-stop-name')).toContainText('第二站');
  await expect(page.locator('.detail-map-panel.open .detail-eta strong').first()).toContainText('3');
  await expect(page.locator('.detail-map-panel.open .image-stop-marker.selected')).toHaveCount(1);
  await expect(page.locator('.detail-map-panel.open .image-stop-marker.selected')).toHaveCSS('background-color','rgb(25, 168, 103)');
  await expect.poll(() => page.evaluate(() => routeDetailState.mapReturnToBoard)).toBe(true);
  await expect(page.locator('.card [data-map-wrap]')).toHaveCount(0);
  await page.locator('[data-detail-map-close]').click();
  await expect(page.locator('#routeDetail')).not.toHaveClass(/on/);
  await expect(page.locator('[data-map-id]').first()).toBeFocused();
});

test('GPS passenger position follows the selected route in a compact rider marker', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('buspulse.first-use-tour.v1','1');
    window.__gps={callbacks:[],next:1};
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
      watchPosition(success){const id=window.__gps.next++;window.__gps.callbacks.push({id,success});return id;},
      clearWatch(){}
    }});
  });
  await prepare(page);
  await page.evaluate(() => {
    mapEtaEvidence=async()=>null;
    mapRoutePath=async(_it,stops)=>stops.slice(0,-1).map((stop,i)=>[[stop.lat,stop.lng],[stops[i+1].lat,stops[i+1].lng]]);
  });
  await page.locator('[data-detail-id]').click();
  await page.locator('[data-detail-map]').click();
  await expect(page.locator('[data-detail-map-wrap]')).toHaveClass(/open/);
  await page.locator('[data-detail-map-locate]').click();
  await expect.poll(()=>page.evaluate(()=>routeDetailState.gpsStatus)).toBe('watching');
  await page.evaluate(()=>window.__gps.callbacks[0].success({coords:{latitude:22.305,longitude:114.206,accuracy:12},timestamp:Date.now()}));
  const rider=page.locator('.detail-map-panel.open .detail-passenger-bus');
  await expect(rider).toBeVisible();
  await expect(rider).toHaveCSS('width','18px');
  await expect(page.locator('[data-detail-map-bus-legend]')).toContainText('GPS 乘搭位置推算');
  const projected=await page.evaluate(()=>{
    const marker=routeDetailBody.querySelector('[data-detail-map-wrap]')?._passengerBusMarker;
    const point=marker?.getLatLng();
    return point?{lat:point.lat,lng:point.lng}:null;
  });
  expect(projected).not.toBeNull();
  expect(projected.lat).toBeGreaterThan(22.304);
  expect(projected.lat).toBeLessThan(22.307);
  expect(projected.lng).toBeGreaterThan(114.204);
  expect(projected.lng).toBeLessThan(114.207);
  await page.locator('[data-detail-map-locate]').click();
  await expect.poll(()=>page.locator('.detail-map-panel.open .detail-passenger-bus').count()).toBe(0);
});

test('floating map GPS and close controls respond to real clicks', async ({ page }) => {
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 22.30, longitude: 114.20 });
  await page.addInitScript(() => {
    window.__gps = { callbacks: [], next: 1 };
    Object.defineProperty(navigator, 'geolocation', { configurable:true, value: {
      watchPosition(success) { const id = window.__gps.next++; window.__gps.callbacks.push({ id, success }); return id; },
      clearWatch() {}
    }});
  });
  await prepare(page);
  await page.locator('[data-detail-id]').click();
  await expect(page.locator('.detail-route-line')).toBeVisible();
  await page.locator('[data-detail-map]').click();
  await expect(page.locator('[data-detail-map-wrap]')).toHaveClass(/open/);
  await expect(page.locator('[data-detail-map-locate]')).toBeVisible();
  await expect(page.locator('[data-detail-map-close]')).toBeVisible();
  await expect(page.locator('[data-detail-map-close]')).toHaveAttribute('aria-label', '關閉路線地圖');
  await expect(page.locator('[data-detail-map-locate]')).toHaveCSS('width', '34px');
  await expect(page.locator('[data-detail-map-locate]')).toHaveCSS('height', '34px');
  await expect(page.locator('[data-detail-map-close]')).toHaveCSS('width', '34px');
  await expect(page.locator('[data-detail-map-locate]')).toHaveCSS('border-top-width', '1px');
  await expect(page.locator('[data-detail-map-locate]')).toHaveCSS('border-top-color', 'rgb(161, 176, 188)');
  await expect(page.locator('[data-detail-map-locate]')).toHaveCSS('box-shadow', 'none');
  await expect(page.locator('[data-detail-map-locate] svg')).toHaveCSS('width', '18px');
  await expect(page.locator('[data-detail-map-close] svg')).toHaveCSS('width', '18px');
  await expect.poll(() => page.locator('[data-detail-map-locate]').evaluate(el => el.textContent.trim())).toBe('');
  await expect.poll(() => page.locator('[data-detail-map-close]').evaluate(el => el.textContent.trim())).toBe('');
  await expect(page.locator('.detail-map-panel.open .map-tools')).toHaveCSS('box-shadow', 'none');
  await expect.poll(() => page.evaluate(() => Boolean(routeDetailBody.querySelector('[data-detail-map-wrap]')?._map)), { timeout:10000 }).toBe(true);
  await page.evaluate(() => { window.__mapRef = routeDetailBody.querySelector('[data-detail-map-wrap]')._map; renderRouteDetail(); });
  await expect.poll(() => page.evaluate(() => routeDetailBody.querySelector('[data-detail-map-wrap]')._map === window.__mapRef)).toBe(true);
  await page.locator('[data-detail-map-locate]').click();
  await expect.poll(() => page.evaluate(() => routeDetailState.gpsStatus)).toBe('watching');
  await expect(page.locator('[data-detail-map-locate]')).toHaveClass(/is-active/);
  await expect(page.locator('[data-detail-map-locate]')).toHaveCSS('border-top-color', 'rgb(161, 176, 188)');
  await expect(page.locator('[data-detail-map-locate]')).toHaveCSS('background-color', 'rgb(247, 249, 252)');
  await expect(page.locator('[data-detail-map-locate]')).toHaveCSS('color', 'rgb(0, 168, 154)');
  await expect.poll(() => page.locator('[data-detail-map-locate]').evaluate(el => el.getBoundingClientRect().width)).toBe(34);
  await expect.poll(() => page.locator('[data-detail-map-locate]').evaluate(el => getComputedStyle(el, '::after').content)).toBe('none');
  await expect.poll(() => page.evaluate(() => Boolean(routeDetailBody.querySelector('[data-detail-map-wrap]')?._map)), { timeout:10000 }).toBe(true);
  await page.evaluate(() => { window.__mapRef = routeDetailBody.querySelector('[data-detail-map-wrap]')._map; });
  await page.evaluate(() => window.__gps.callbacks[0].success({ coords:{ latitude:22.40, longitude:114.30, accuracy:12 }, timestamp:Date.now() }));
  await expect(page.locator('[data-detail-map-context] .detail-map-context-label')).toContainText('GPS 最近車站');
  await expect.poll(() => page.evaluate(() => {
    const wrap=routeDetailBody.querySelector('[data-detail-map-wrap]'), map=wrap?._map;
    if (!map?._loaded) return {loaded:false, marker:Boolean(routeDetailState.mapLocationMarker)};
    const c=map.getCenter();
    return {loaded:true, lat:c.lat, lng:c.lng, zoom:map.getZoom(), marker:Boolean(routeDetailState.mapLocationMarker)};
  }), { timeout:10000 }).toMatchObject({ loaded:true, lat:22.40, lng:114.30, marker:true });
  await expect.poll(() => page.evaluate(() => routeDetailBody.querySelector('[data-detail-map-wrap]')._map === window.__mapRef)).toBe(true);
  await expect.poll(() => page.locator('[data-detail-map-wrap]').evaluate(el => el._map.getZoom())).toBeGreaterThanOrEqual(13);
  await page.locator('[data-detail-map-close]').click();
  await expect(page.locator('[data-detail-map-wrap]')).not.toHaveClass(/open/);
  await expect(page.locator('.detail-map-panel.open')).toHaveCount(0);
});


test('official ETA stays raw when a different arrival moves into the same rank', async ({ page }) => {
  await page.goto('./?smoke=eta-queue-rank-change', { waitUntil:'domcontentloaded' });
  const result=await page.evaluate(() => {
    const now=Date.now();
    routeDetailState.etaHistory.set('a',[{index:0,time:now+60000,at:now}]);
    const expected=new Date(now+12*60000).toISOString();
    const actual=smoothDetailEtas('a',[{iso:expected,etaSeq:1,min:12}])[0];
    return {expected,iso:actual.iso,rawIso:actual.rawIso};
  });
  expect(result.iso).toBe(result.expected);
  expect(result.rawIso).toBe(result.expected);
});

test('missing route geometry shows no estimated map bus or estimate legend', async ({ page }) => {
  await page.addInitScript(()=>localStorage.setItem('buspulse.first-use-tour.v1','1'));
  await prepare(page);
  await page.evaluate(()=>{
    getRouteStopsCached=async()=>validRouteStops([
      {id:'stop-1',seq:1,name:'A',lat:22.30,lng:114.20},
      {id:'stop-2',seq:2,name:'B',lat:22.354,lng:114.20}
    ]);
    mapEtaEvidence=async()=>null;
    mapRoutePath=async()=>[];
  });
  await page.locator('[data-map-id]').first().click();
  await expect(page.locator('[data-detail-map-bus-legend]')).toBeHidden();
  await expect(page.locator('.detail-map-panel.open .detail-estimated-bus')).toHaveCount(0);
});

test('more than eight evidence-backed long sections do not lose whole sections', async ({ page }) => {
  await page.goto('./?smoke=long-gap-adaptive-budget', {waitUntil:'domcontentloaded'});
  const count=await page.evaluate(()=>{
    const gaps=Array.from({length:10},(_,i)=>({fromSeq:i+1,toSeq:i+2,score:58,inferredFromDownstreamEta:true,distanceMeters:6000,markerId:'gap:'+i}));
    return selectDetailMapBusSegments(gaps,8).length;
  });
  expect(count).toBe(10);
});

test('schedule-only long-gap candidates are reserved ahead of crowded city markers', async ({ page }) => {
  await page.goto('./?smoke=scheduled-long-gap-budget', {waitUntil:'domcontentloaded'});
  const result=await page.evaluate(()=>{
    const city=Array.from({length:10},(_,i)=>({fromSeq:i+1,toSeq:i+2,score:82,markerId:'city:'+i}));
    const scheduled={fromSeq:12,toSeq:13,score:32,scoreLabel:'低',travelMinutes:10,scheduleOnly:true,longGapEstimate:true,method:'scheduled-headway-projection',distanceMeters:9000,markerId:'schedule:12:13'};
    const old=globalThis.L; globalThis.L={divIcon:options=>({options})};
    try {
      return {selected:selectDetailMapBusSegments([...city,scheduled],8).map(segment=>segment.markerId),icon:detailMapEstimatedBusIcon({route:'N271'},scheduled).options.html};
    } finally { globalThis.L=old; }
  });
  expect(result.selected).toContain('schedule:12:13');
  expect(result.icon).toContain('schedule-only');
  expect(result.icon).toContain('<small>班</small>');
  expect(result.icon).toContain('按原定班次推算位置');
  expect(result.icon).toContain('首站班距與沿線 ETA 推算');
});

test('verified route geometry supplies road mileage to the long-gap estimator', async ({ page }) => {
  await page.goto('./?smoke=verified-road-distance', {waitUntil:'domcontentloaded'});
  const result=await page.evaluate(()=>{
    const stops=[{id:'A',seq:1,lat:22.30,lng:114.20},{id:'B',seq:2,lat:22.354,lng:114.20}];
    const road=[[22.30,114.20],[22.34,114.20],[22.34,114.24],[22.354,114.20]];
    prepareDetailMapRoadDistances(stops,road);
    return {verified:stops[1].roadGeometryVerified,metres:stops[1].roadDistanceFromPreviousMeters};
  });
  expect(result.verified).toBe(true);
  expect(result.metres).toBeGreaterThan(10000);
});

test('long-gap progress uses true endpoint interpolation without edge compression', async ({ page }) => {
  await page.goto('./?smoke=long-gap-linear-progress',{waitUntil:'domcontentloaded'});
  const result=await page.evaluate(()=>{
    const now=Date.now(), segment={progressStartAt:now,progressEndAt:now+600000};
    return [0,300000,600000].map(offset=>detailMapEstimatedBusProgress(segment,[],new Map(),now+offset));
  });
  expect(result).toEqual([0,.5,1]);
});


test('a valid long highway shape is not rejected by different endpoint ETA queue heads', async ({ page }) => {
  await page.route('https://router.project-osrm.org/**',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({routes:[{distance:21000,duration:1200,geometry:{coordinates:[[114,22.4],[114.1,22.4],[114.2,22.4]]}}]})}));
  await page.goto('./?smoke=long-highway-shape',{waitUntil:'domcontentloaded'});
  const path=await page.evaluate(()=>roadSegmentPath({id:'A',lat:22.4,lng:114},{id:'B',lat:22.4,lng:114.2},new Map([
    ['A',{iso:new Date(Date.now()+60000).toISOString(),etaSeq:1}],
    ['B',{iso:new Date(Date.now()+180000).toISOString(),etaSeq:1}]
  ])));
  expect(path).toEqual([[22.4,114],[22.4,114.1],[22.4,114.2]]);
});
