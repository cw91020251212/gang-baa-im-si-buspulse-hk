import { test, expect } from '@playwright/test';

test('opening the KMB 1A setup map initializes a Hong Kong center and useful zoom', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('buspulse.first-use-tour.v1', '1');
  });
  await page.route('**/v1/transport/kmb/route/', route => route.fulfill({ json: { data: [
    { route:'1A', bound:'O', service_type:'1', orig_tc:'尖沙咀碼頭', dest_tc:'中秀茂坪' }
  ] } }));
  await page.route('**/v1/transport/kmb/route-stop/**', route => route.fulfill({ json: { data: [
    { seq:1, stop:'1A001' }, { seq:2, stop:'1A002' }, { seq:3, stop:'1A003' }
  ] } }));
  await page.route('**/v1/transport/kmb/stop', route => route.fulfill({ json: { data: [
    { stop:'1A001', name_tc:'尖沙咀碼頭', name_en:'Star Ferry', lat:'22.293', long:'114.169' },
    { stop:'1A002', name_tc:'佐敦道', name_en:'Jordan Road', lat:'22.305', long:'114.172' },
    { stop:'1A003', name_tc:'旺角登打士街', name_en:'Dundas Street', lat:'22.319', long:'114.169' }
  ] } }));
  await page.route('**/v1/transport/kmb/route-eta/**', route => route.fulfill({ json:{ data:[] } }));
  await page.route('https://data.hkbus.app/routeFareList.json', route => route.fulfill({ json:{ routeList:{} } }));
  await page.route('https://hkbus.github.io/route-waypoints/**', route => route.fulfill({ status:404, body:'' }));
  await page.route('https://router.project-osrm.org/**', route => route.fulfill({ json:{ routes:[] } }));
  await page.route('**.tile.openstreetmap.org/**', route => route.abort());

  await page.goto('./?smoke=setup-map-initialization', { waitUntil:'domcontentloaded' });
  await page.locator('#fab').click();
  await page.locator('#addBtn').click();
  await page.locator('#rIn').fill('1A');
  await page.locator('#goBtn').click();
  await page.locator('[data-v]').first().click();
  await expect(page.locator('#setupMapBtn')).toBeVisible();
  await page.locator('#setupMapBtn').click();
  await expect(page.locator('#setupMapWrap .leaflet-container')).toBeVisible();

  const view = await page.evaluate(() => {
    try {
      return { center:setupMapInstance.getCenter(), zoom:setupMapInstance.getZoom() };
    } catch (error) {
      return { initializationError:error.message };
    }
  });
  expect(view.initializationError, 'the setup map must be initialized before its center and zoom are read').toBeUndefined();
  expect(view.center.lat).toBeGreaterThan(22);
  expect(view.center.lat).toBeLessThan(23);
  expect(view.center.lng).toBeGreaterThan(113);
  expect(view.center.lng).toBeLessThan(115);
  expect(view.zoom).toBeGreaterThan(10);
  await expect(page.locator('#setupMapWrap .route-map')).toHaveAttribute('data-ready', '1');
});
