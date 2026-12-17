# BusPulse HK 效能診斷與重構結果

## 結果摘要

已在本機分支 `perf/runtime-efficiency-audit` 完成重構，基準為 `origin/main` 的 `8963ce3`。完整可執行程式碼保留在 `index.html`；沒有以片段代碼或省略段落取代。改動集中於路線詳情畫面更新、ETA 快取寫入、背景輪詢與 GPS 更新，不改 API 回應契約、主要操作流程或使用者資料格式。

定量測試顯示，7 站 CTB/GMB 詳情在 30 分鐘測試中共發出 210 次站點 ETA 請求，最大併發 3；完整詳情 render 為 30 次、ETA 快取同步寫入為 30 次。相對於舊碼的工作量推算，分別少約 91.7% 與 85.7%。這些數字是 Playwright 虛擬時鐘模擬與程式碼路徑比較，不是實機效能或 FPS 量測。

60fps、零掉幀、10 倍提升、耗電量及中階 Android 實際流暢度都未在真機量測，不能宣稱已達標。修正換向測試 fixture 的站點 ID 後，最終完整 `npm test` 為 241 passed、2 skipped；兩項 skip 是需明確開啟實際 LandsD 請求的 live integration tests。

## 病灶與修復對照

| 實際位置 | 舊有工作路徑與問題 | 修復 | 證據／界線 |
| --- | --- | --- | --- |
| `startRouteDetailTicker()`、`loadRouteDetailEtas()`、`applyDetailEtaResult()`、`renderRouteDetail()` | 詳情頁每 15 秒以 `renderRouteDetail()` 全量重建 `routeDetailBody`；CTB/GMB 每站 ETA 回來時亦逐站 render，批次結尾再 render。全量 `innerHTML` 重建會拆除並重建站點列、詳情面板及地圖 DOM，重新執行控制項綁定；此處確認的是重複 DOM churn，並非已證實的永久 listener 記憶體洩漏。 | 加入 `updateRouteDetailCountdowns()`、`updateDetailStopRow()`、`updateDetailEtaView()`、`updateDetailTripMarker()` 等局部更新。ETA 逐站回來時更新對應列／面板，一輪完成後才完整 render 一次；15 秒倒數只更新倒數與站點列。 | 30 分鐘模擬中完整 render 30 次。GPS 回報測試明確攔截 `renderRouteDetail()`，結果為 0 次，且 marker、手動選站與 ETA 選取保持正確。 |
| `cacheEta()`、`saveEtaSnapshots()`、`loadRouteDetailEtas()` | 每個站點 ETA 更新都同步序列化並寫入 `localStorage`。7 站、每分鐘一輪會令 CTB/GMB 路徑每輪寫 7 次。 | 加入 dirty flag；單站更新先改記憶體，整輪完成才一次寫入。啟動時只修剪無效或超過 20 分鐘的 ETA 快取。 | 7 站 × 30 輪：舊版推算 210 次、新版測試量得 30 次。僅 ETA 快取的過期／無效條目會被清理。 |
| `startLoop()`、`stopLoop()`、`refresh()`、`resumeBoard()` 與 `visibilitychange` | 頁面隱藏期間輪詢 timer、活動請求與復原重試仍可能耗用資源；睡眠後網絡請求也可能無限等待。 | 隱藏時清除輪詢 timer、取消看板批次並 abort 活動請求、清除短重試及詳情 ticker；回到前景時合併重複 lifecycle 事件、重新載入一次，正常輪詢仍為 25 秒。活動批次有 deadline；恢復失敗最多兩次短重試。 | 虛擬隱藏 5 分鐘測試：隱藏時取消 1 個活動批次，期間沒有新輪詢；返回後啟動一批，之後恢復 25 秒輪詢。這是虛擬時鐘／瀏覽器測試，不是真實手機背景運行。 |
| `beginRouteDetailGeneration()`、`loadRouteDetailEtas()`、`switchRouteDetailDirection()` | 快速切換時，舊 ETA 請求若晚回可能污染新方向；資料載入也必須避免為相同方向重複取不變的站點清單。 | 新 generation 會 abort 舊 ETA 請求；以 generation 檢查阻止舊結果更新 UI。方向站點資料使用 `routeStopsCache`／`routeStopsInFlight` 共用，因其為靜態方向資料，不隨 ETA generation 取消。KMB、CTB、GMB 站點載入均傳遞 abort signal，ETA worker 仍最多 3 個。 | 10 次快速換向測試：1 次站點清單載入、9 個舊 generation 失效、最後方向 7 站 ETA 全部 ready，沒有 busy 殘留。修正後的 fixture 使用與測試站點一致的 `CTB-O-1`。 |
| `acceptDetailLocation()`、`detailLocationError()`、`closeRouteDetailState()`、看板地圖清理路徑 | GPS 位置每次變更都會重建整個詳情 DOM；看板刪除路線並重繪時也須確保地圖 GPS watcher 釋放。 | GPS 狀態只替換 GPS panel、行程 marker 和地圖控制；詳情關閉清掉 GPS watcher；看板重建時清除被刪路線的 map watcher。 | GPS marker 測試證明不用完整 render；地圖回歸測試刪除路線後檢查 watcher 已清理。 |

**量化口徑。** 舊碼推算採 CTB/GMB、7 站、30 次每分鐘 ETA sweep：舊路徑每站完成一次完整 render，另有批次結尾 render，共 8 次／輪；15 秒 ticker 另 render 4 次／分鐘。因此 30 分鐘為 `30 × (8 + 4) = 360` 次。新測試攔截到每輪一次完整 render，共 30 次，差異約 91.7%。舊快取寫入推算為 `7 × 30 = 210` 次；新測得每輪一次，共 30 次，差異約 85.7%。這是源碼路徑計數，不是舊版本瀏覽器實測。API 請求沒有宣稱減少：需要的 210 次站點查詢保留，最大併發仍為 3。

## 遺留清理紀錄

- 將 ETA 批次中的逐站完整重繪改為局部更新，保留每批完成時一次完整 render；15 秒 timer 改成局部倒數／列更新。
- 將每站 `localStorage` 寫入合併為每個 ETA 批次一次；快取格式保持 `{ savedAt, etas }`。
- 將詳情請求的忙碌狀態與按鈕鎖定收斂到 `refreshRouteDetailEtas()`，確保快速重試、手動更新和背景取消共享同一個 single-flight 狀態。
- 共用同一路線方向的 in-flight 靜態站點清單，避免快速反覆換向造成重複載入；過期 generation 不得覆寫目前畫面。
- GPS 更新不再重建完整詳情頁；補上看板地圖 GPS watcher 清理回歸測試。
- 沒有找到足以支持大範圍 CSS 重寫、強制 reflow 定罪或更換動畫的量測證據；本次沒有改動 CSS，也沒有引入依賴或改 API 格式。
- 完整套件刻意略過 2 個需 `BUSPULSE_LIVE_LANDSD=1` 才會發送實際 LandsD 請求的 live integration tests；其餘自動測試由 `npm test` 執行。

## 四項壓力情境

1. **連續切換路線 10 次：** Playwright 以 7 站 fixture 快速呼叫 10 次方向切換；1 次載入方向站點資料，9 個舊 generation 被淘汰，最後方向 7 站 ETA 均 ready，`detailEtaLoading` 歸零。屬於受控瀏覽器測試。
2. **自動更新 30 分鐘：** Playwright 虛擬時鐘前進 30 分鐘，觀察 210 次 ETA worker 呼叫、最大併發 3、30 次完整 render、30 次 ETA 快取寫入；所有站點 ready，無 busy 殘留。不是 30 分鐘真機實測。
3. **背景 5 分鐘再返回：** Playwright 虛擬時間測試確認隱藏時取消活動看板請求並停止輪詢，沒有請求風暴；返回後恢復一批更新和 25 秒循環。真實 Android 的作業系統凍結／喚醒行為仍未實測。
4. **API 不穩／逾時：** `tests/board-resume.spec.mjs` 覆蓋 provider 忽略 abort 時的 deadline、暫時網絡錯誤、空回應、活動請求取消、回前景短重試與恢復；測試確認重試有上限，正常輪詢不會建立重複 loop。

## 原有功能與資料相容性

| 核對範圍 | 結果 |
| --- | --- |
| 路線詳情：方向切換、站點選取、三格 ETA、手動全路線更新、本站重試、鍵盤上下移動 | 由詳情核心與 UI 回歸測試覆蓋；快速操作後選站與結果一致。 |
| ETA 資料：KMB route ETA 分組、CTB/GMB 站點請求、provider timestamp、失敗／過期快取提示 | 保留 API response 結構與現有狀態表示；worker 上限 3。 |
| GPS／地圖／行程 marker／看板地圖 watcher | 局部 GPS 更新測試與地圖回歸測試通過；刪除路線會釋放 watcher。 |
| 使用者儲存資料 | 比較固定 localStorage 字串鍵名未見增刪；收藏路線、警報、設定、紀錄資料結構未變。ETA 快取 key 維持 `busboard.eta-snapshot.v1`，entry 維持 `{ savedAt, etas }`，沒有資料遷移。 |
| 手機／桌面版面 | Chromium 1440×900 看板及詳情 smoke 無水平溢位，載入 3 個站點與 3 張 ETA 卡；另有 320px 手機地圖版面檢查。這不等同於中階 Android 真機測試。 |
| 完整專案回歸 | 最終完整 `npm test`：241 passed、2 skipped；包含 Cesium 準備、語法、3D runtime 及 Playwright。換向測試 fixture ID 修正後，單獨回歸亦為 1 passed。 |

## 其他已知事項

`npm audit --omit=dev` 顯示現有相依樹中的 `dompurify@3.4.17` 有高嚴重度公告，受影響範圍含 `<3.5.0`，來源為 Cesium engine 的相依套件。本效能分支沒有升級依賴；需另立相依更新並跑完整回歸。

## 交付狀態

完整程式碼在本分支 `index.html`，測試與診斷報告一併保存在分支工作樹。已執行 `git diff --check` 並通過。這是本機分支；尚未推送、合併到 `main` 或部署 GitHub Pages。
