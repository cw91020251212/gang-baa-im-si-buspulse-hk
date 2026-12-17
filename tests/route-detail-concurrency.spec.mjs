import { test, expect } from '@playwright/test';

async function runQueue(page, company) {
  return page.evaluate(async co => {
    stopLoop(); cancelBoardRefresh();
    let active = 0, maxActive = 0, calls = 0, firstUrl = '';
    const originalFetch = window.fetch;
    window.fetch = async url => {
      if (!String(url).includes('/eta/')) return new Response(JSON.stringify({data:[]}), { status:200, headers:{'content-type':'application/json'} });
      calls += 1; active += 1; maxActive = Math.max(maxActive, active);
      if (!firstUrl) firstUrl = String(url);
      await new Promise(resolve => setTimeout(resolve, 12));
      active -= 1;
      const now = Date.now();
      if (co === 'CTB') return new Response(JSON.stringify({ data:[{ dir:'O', eta:new Date(now + 300000).toISOString(), rmk_tc:'' }] }), { status:200, headers:{'content-type':'application/json'} });
      return new Response(JSON.stringify({ data:[{ eta:[{ timestamp:new Date(now + 300000).toISOString(), diff:5 }] }] }), { status:200, headers:{'content-type':'application/json'} });
    };
    routeDetailState.open = true;
    routeDetailState.stops = Array.from({length:7}, (_, i) => ({ seq:i+1, id:co+'-'+(i+1), name:'站'+(i+1) }));
    const it = co === 'CTB'
      ? { co, route:'1', dir:'O', stopId:'selected', stopName:'站1' }
      : { co, route:'G1', route_id:'G1', route_seq:1, dir:'O', stopId:'selected', stopName:'站1' };
    routeDetailState.item = it; routeDetailState.stopsStatus = 'ready'; routeDetailState.selectedSeq = 7;
    routeDetailState.etaByStop.clear(); routeDetailState.selectedStopId = co+'-7';
    const request = beginRouteDetailGeneration();
    routeDetailState.etaRequest = request;
    renderRouteDetail();
    let renderCalls = 0, snapshotWrites = 0;
    const originalRender = window.renderRouteDetail;
    const originalSetItem = Storage.prototype.setItem;
    window.renderRouteDetail = (...args) => { renderCalls++; return originalRender(...args); };
    Storage.prototype.setItem = function(key, value) {
      if (key === 'busboard.eta-snapshot.v1') snapshotWrites++;
      return originalSetItem.call(this, key, value);
    };
    const beforeAlarm = localStorage.getItem('busboard.alarm-plan.v1');
    const beforeGetoff = localStorage.getItem('busboard.getoff.v1');
    await loadRouteDetailEtas(it, request);
    window.fetch = originalFetch;
    window.renderRouteDetail = originalRender;
    Storage.prototype.setItem = originalSetItem;
    return {
      calls, maxActive, firstUrl, renderCalls, snapshotWrites,
      allReady:[...routeDetailState.etaByStop.values()].every(x => x.status === 'ready'),
      alarmUnchanged:beforeAlarm === localStorage.getItem('busboard.alarm-plan.v1'),
      getoffUnchanged:beforeGetoff === localStorage.getItem('busboard.getoff.v1')
    };
  }, company);
}

test('CTB detail ETA uses bounded workers and no alarm or GPS side effects', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('busboard.items.v1', '[]'));
  await page.goto('./?smoke=route-detail-ctb-queue', { waitUntil: 'domcontentloaded' });
  const result = await runQueue(page, 'CTB');
  expect(result.calls).toBe(7);
  expect(result.maxActive).toBeLessThanOrEqual(3);
  expect(result.firstUrl).toContain('CTB-7');
  expect(result.allReady).toBe(true);
  expect(result.renderCalls).toBe(1);
  expect(result.snapshotWrites).toBe(1);
  expect(result.alarmUnchanged).toBe(true);
  expect(result.getoffUnchanged).toBe(true);
});

test('GMB detail ETA uses bounded workers and no alarm or GPS side effects', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('busboard.items.v1', '[]'));
  await page.goto('./?smoke=route-detail-gmb-queue', { waitUntil: 'domcontentloaded' });
  const result = await runQueue(page, 'GMB');
  expect(result.calls).toBe(7);
  expect(result.maxActive).toBeLessThanOrEqual(3);
  expect(result.firstUrl).toContain('/G1/1/7');
  expect(result.allReady).toBe(true);
  expect(result.renderCalls).toBe(1);
  expect(result.snapshotWrites).toBe(1);
  expect(result.alarmUnchanged).toBe(true);
  expect(result.getoffUnchanged).toBe(true);
});

test('newer detail generation wins and closing invalidates the older response', async ({ page }) => {
  await page.goto('./?smoke=route-detail-race', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(() => {
    routeDetailState.open = true;
    const first = beginRouteDetailGeneration();
    const second = beginRouteDetailGeneration();
    const beforeClose = {
      firstCurrent: isCurrentRouteDetailGeneration(first.generation),
      secondCurrent: isCurrentRouteDetailGeneration(second.generation),
      firstAborted: first.signal.aborted
    };
    closeRouteDetail({ history:false });
    return { ...beforeClose, secondAfterClose:isCurrentRouteDetailGeneration(second.generation), secondAborted:second.signal.aborted };
  });
  expect(result.firstCurrent).toBe(false);
  expect(result.secondCurrent).toBe(true);
  expect(result.firstAborted).toBe(true);
  expect(result.secondAfterClose).toBe(false);
  expect(result.secondAborted).toBe(true);
});

test('starting a new detail generation releases the previous ETA busy lock', async ({ page }) => {
  await page.goto('./?smoke=route-detail-generation-busy', { waitUntil:'domcontentloaded' });
  const busy = await page.evaluate(() => {
    routeDetailState.open = true;
    routeDetailState.detailEtaLoading = true;
    beginRouteDetailGeneration();
    return routeDetailState.detailEtaLoading;
  });
  expect(busy).toBe(false);
});

test('expired ETA snapshots are removed at startup without changing the stored key or format', async ({ page }) => {
  await page.addInitScript(() => {
    const now = Date.now();
    const key = 'busboard.eta-snapshot.v1';
    const fresh = { savedAt:now - 60_000, etas:[{ iso:new Date(now + 300_000).toISOString(), min:5 }] };
    localStorage.setItem(key, JSON.stringify({
      expired:{ savedAt:now - 25 * 60_000, etas:fresh.etas },
      fresh
    }));
    const originalSetItem = Storage.prototype.setItem;
    window.snapshotWrites = 0;
    Storage.prototype.setItem = function(name, value) {
      if (name === key) window.snapshotWrites++;
      return originalSetItem.call(this, name, value);
    };
  });
  await page.route(/^https:\/\//, route => route.abort());
  await page.goto('./?smoke=eta-cache-prune', { waitUntil:'domcontentloaded' });
  const result = await page.evaluate(() => ({
    memoryKeys:Object.keys(etaSnapshots).sort(),
    storedKeys:Object.keys(JSON.parse(localStorage.getItem('busboard.eta-snapshot.v1'))).sort(),
    writes:window.snapshotWrites,
    fresh:etaSnapshots.fresh
  }));
  expect(result.memoryKeys).toEqual(['fresh']);
  expect(result.storedKeys).toEqual(['fresh']);
  expect(result.writes).toBe(1);
  expect(result.fresh.etas).toHaveLength(1);
});

test('detail refresh control keeps one full-route sweep in flight', async ({ page }) => {
  await page.goto('./?smoke=route-detail-single-flight', { waitUntil:'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const it = { co:'CTB', route:'1', dir:'O', stopId:'selected', stopName:'站1' };
    routeDetailState.open = true; routeDetailState.item = it; routeDetailState.stopsStatus = 'ready';
    routeDetailState.stops = Array.from({length:7}, (_, i) => ({ seq:i+1, id:'CTB-'+(i+1), name:'站'+(i+1) }));
    routeDetailState.selectedSeq = 1; routeDetailState.selectedStopId = 'CTB-1'; routeDetailState.etaByStop.clear();
    routeDetailState.etaRequest = beginRouteDetailGeneration();
    let calls = 0;
    fetchETA = async () => {
      calls++;
      await new Promise(resolve => setTimeout(resolve, 10));
      return { etas:[{ iso:new Date(Date.now()+300_000).toISOString(), min:5 }], err:null };
    };
    renderRouteDetail();
    routeDetailBody.querySelector('[data-detail-refresh]').click();
    await new Promise(resolve => setTimeout(resolve, 25));
    routeDetailBody.querySelector('[data-detail-refresh]').click();
    await new Promise(resolve => setTimeout(resolve, 120));
    return { calls, busy:routeDetailState.detailEtaLoading };
  });
  expect(result.calls).toBe(7);
  expect(result.busy).toBe(false);
});

test('ten rapid direction switches keep only the newest route generation active', async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('busboard.items.v1', '[]'));
  await page.goto('./?smoke=route-detail-rapid-switch', { waitUntil:'domcontentloaded' });
  const result = await page.evaluate(async () => {
    stopLoop(); cancelBoardRefresh();
    const stops = Array.from({length:7}, (_, i) => ({ seq:i+1, id:'CTB-O-'+(i+1), name:'站'+(i+1) }));
    const reverseStops = Array.from({length:7}, (_, i) => ({ seq:i+1, id:'CTB-I-'+(i+1), name:'反向站'+(i+1) }));
    const originalStops = routeStops, originalFare = loadDetailFare, originalEta = fetchETA;
    routeStopsCache.clear(); routeStopsInFlight.clear();
    let stopLoads = 0, abortedGenerations = 0, etaCalls = 0;
    routeStops = async () => {
      stopLoads++;
      await new Promise(resolve => setTimeout(resolve, 5));
      return reverseStops;
    };
    loadDetailFare = async () => {};
    fetchETA = async () => {
      etaCalls++;
      await new Promise(resolve => setTimeout(resolve, 1));
      return { etas:[{ iso:new Date(Date.now()+300_000).toISOString(), min:5 }], err:null };
    };
    routeDetailState.open = true;
    routeDetailState.item = { co:'CTB', route:'1', dir:'O', bound:'outbound', origin:'起點', dest:'終點', stopId:'CTB-O-1', stopName:'站1' };
    routeDetailState.stops = stops; routeDetailState.stopsStatus = 'ready';
    routeDetailState.selectedSeq = 1; routeDetailState.selectedStopId = 'CTB-O-1'; routeDetailState.etaByStop.clear();
    routeStopsCache.set(routeVariantKey(routeDetailState.item), validRouteStops(stops));
    routeDetailState.etaRequest = beginRouteDetailGeneration();
    renderRouteDetail();
    const switches = [];
    for (let i=0; i<10; i++) {
      switches.push(switchRouteDetailDirection());
      routeDetailState.abortController.signal.addEventListener('abort', () => abortedGenerations++, {once:true});
    }
    await Promise.all(switches);
    await new Promise(resolve => setTimeout(resolve, 40));
    const summary = { stopLoads, abortedGenerations, etaCalls, direction:routeDetailState.item.dir, busy:routeDetailState.detailEtaLoading, allReady:[...routeDetailState.etaByStop.values()].every(x => x.status === 'ready') };
    closeRouteDetailState();
    routeStops = originalStops; loadDetailFare = originalFare; fetchETA = originalEta;
    return summary;
  });
  expect(result).toEqual({ stopLoads:1, abortedGenerations:9, etaCalls:7, direction:'O', busy:false, allReady:true });
});

test('30 minutes of automatic detail refreshes stay bounded and batch DOM/storage work', async ({ page }) => {
  await page.route(/^https:\/\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('busboard.items.v1', '[]'));
  await page.goto('./?smoke=route-detail-30-minute-runtime', { waitUntil:'domcontentloaded' });
  await page.clock.install();
  await page.evaluate(() => {
    stopLoop(); cancelBoardRefresh();
    routeDetailState.open = true;
    routeDetailState.item = { co:'GMB', route:'G1', route_id:'G1', route_seq:1, dir:'O', stopId:'GMB-1', stopName:'站1' };
    routeDetailState.stops = Array.from({length:7}, (_, i) => ({ seq:i+1, id:'GMB-'+(i+1), name:'站'+(i+1) }));
    routeDetailState.stopsStatus = 'ready'; routeDetailState.selectedSeq = 1; routeDetailState.selectedStopId = 'GMB-1';
    routeDetailState.etaByStop.clear(); routeDetailState.etaRequest = beginRouteDetailGeneration();
    routeDetailState.detailLastFetchAt = Date.now();
    renderRouteDetail();
    window.detailCalls = 0; window.detailActive = 0; window.detailMaxActive = 0; window.detailRenders = 0; window.detailCacheWrites = 0;
    fetchETA = async () => {
      window.detailCalls++; window.detailActive++; window.detailMaxActive = Math.max(window.detailMaxActive, window.detailActive);
      try {
        await new Promise(resolve => setTimeout(resolve, 1));
        return { etas:[{ iso:new Date(Date.now()+300_000).toISOString(), min:5 }], err:null };
      } finally { window.detailActive--; }
    };
    const render = window.renderRouteDetail;
    window.renderRouteDetail = (...args) => { window.detailRenders++; return render(...args); };
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'busboard.eta-snapshot.v1') window.detailCacheWrites++;
      return setItem.call(this, key, value);
    };
    startRouteDetailTicker();
  });
  await page.clock.runFor(30 * 60_000);
  await page.clock.runFor(100);
  const result = await page.evaluate(() => ({
    simulatedMinutes:30, apiCalls:window.detailCalls, maxConcurrent:window.detailMaxActive,
    fullRenders:window.detailRenders, cacheWrites:window.detailCacheWrites,
    busy:routeDetailState.detailEtaLoading, allReady:[...routeDetailState.etaByStop.values()].every(x => x.status === 'ready')
  }));
  expect(result).toEqual({ simulatedMinutes:30, apiCalls:210, maxConcurrent:3, fullRenders:30, cacheWrites:30, busy:false, allReady:true });
});

test('closing route detail aborts its outstanding provider ETA request', async ({ page }) => {
  await page.goto('./?smoke=route-detail-abort', { waitUntil:'domcontentloaded' });
  const result = await page.evaluate(async () => {
    let finishFetch;
    window.providerSignal = null;
    window.fetch = (_url, init = {}) => new Promise(resolve => {
      window.providerSignal = init.signal;
      finishFetch = () => resolve(new Response(JSON.stringify({ data:[] }), { status:200, headers:{'content-type':'application/json'} }));
    });
    const it = { co:'CTB', route:'1', dir:'O', stopId:'selected', stopName:'站1' };
    routeDetailState.open = true; routeDetailState.item = it; routeDetailState.stopsStatus = 'ready';
    routeDetailState.stops = [{ seq:1, id:'CTB-1', name:'站1' }];
    const request = beginRouteDetailGeneration(); routeDetailState.etaRequest = request;
    const pending = loadRouteDetailEtas(it, request);
    await new Promise(resolve => setTimeout(resolve, 0));
    closeRouteDetailState();
    const aborted = window.providerSignal?.aborted === true;
    finishFetch();
    await pending;
    return aborted;
  });
  expect(result).toBe(true);
});

test('route stop loader forwards its abort signal to the provider request', async ({ page }) => {
  await page.goto('./?smoke=route-stops-abort', { waitUntil:'domcontentloaded' });
  const result = await page.evaluate(async () => {
    let finishFetch;
    let providerSignal = null;
    window.fetch = (_url, init = {}) => new Promise(resolve => {
      providerSignal = init.signal;
      finishFetch = () => resolve(new Response(JSON.stringify({ data:{ route_stops:[{ stop_seq:1, stop_id:'GMB-1', name_tc:'站1' }] } }), { status:200, headers:{'content-type':'application/json'} }));
    });
    const controller = new AbortController();
    const pending = getRouteStopsCached({ co:'GMB', route:'G1', route_id:'G1', route_seq:1 }, { signal:controller.signal });
    await new Promise(resolve => setTimeout(resolve, 0));
    controller.abort();
    const aborted = providerSignal?.aborted === true;
    finishFetch();
    await pending;
    return aborted;
  });
  expect(result).toBe(true);
});
