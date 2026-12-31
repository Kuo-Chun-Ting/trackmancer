# 需要管理者處理的事項

本機版、真人合唱示範和匯出練習頁均免帳號。下列選項依團隊需要啟用。

## 本機部署方式

從 [Docker Compose 啟動說明](README.md#用-docker-compose-啟動) 開始。沿用 piano-accompaniment 本機版的單容器、分階段建置、非 root 帳號、健康檢查與本機連接埠。兩個專案的差異如下。

| 項目 | piano-accompaniment | Trackmancer |
| --- | --- | --- |
| 網站 | Nuxt 需要 Node.js，呼叫 Python 分析 | Node.js 只負責打包。FastAPI 提供 HTML、音軌分離和匯出 |
| 模型 | 約 2.42 GB，先下載到主機再唯讀掛載 | 約 168 MiB，建置時下載並核對 SHA-256，保留在獨立映像層 |
| 使用者資料 | 掛載資料卷與模型目錄 | 唯讀掛載本機曲庫。匯出檔由瀏覽器下載 |

本機版由同一個容器提供首頁和 API。瀏覽器透過 `/api/config` 讀取分享設定。Python 以單一 worker 執行，一次處理一首歌。

Mac 和 Docker 共用 `server/requirements.txt`、`server/models.txt` 與模型下載程式 `server/prepare_models.py`。另用 `server/docker-constraints.txt` 固定 Linux 容器實測的間接套件版本。升級套件時一併檢查這份清單，再用獨立埠驗收。

這份 Compose 只供本機使用。預設沒有掛載 AWS 設定或啟用 S3。下方 S3 範例使用 Mac 啟動腳本。

從舊版升級時，請將啟動設定中的曲庫路徑、儲存貯體與區域依序改用 `TRACKMANCER_LIBRARY`、`TRACKMANCER_BUCKET`、`TRACKMANCER_REGION`，保留原值並重啟服務。舊變數名稱不再生效。未設定時會讀取專案內的 `library/`，並隱藏分享按鈕。

## 前後端分開部署

先用 `.venv/bin/python -m tests.prepare_voices` 產生真人和聲測試檔，再用 `npm run test:deployment` 驗證分開部署的錄音、分離和匯出。測試需安裝 FFmpeg 和 Playwright Chromium。若要分開架設，請將以下範例換成實際網址。

| 設定位置 | 設定值 | 用途 |
| --- | --- | --- |
| 前端打包時 | `VITE_API_ORIGIN=https://api.example.org` | 指定分離與匯出的 API |
| 後端啟動時 | `TRACKMANCER_API_HOST=api.example.org` | 限定 API 收到的主機名稱 |
| 後端啟動時 | `TRACKMANCER_FRONTEND_ORIGIN=https://studio.example.org` | 指定可跨域呼叫的前端來源 |

前端執行 `VITE_API_ORIGIN=https://api.example.org npm run build -- --outDir dist/site`，只發布 `dist/site/`。來源網址不含路徑、末尾斜線或預設埠。本機測試可用 HTTP 的 localhost 或 127.0.0.1。

後端沿用 Docker 映像，在容器啟動時同時提供兩個後端設定。只開放 `/health`、`/api/separate`、`/api/practice`。映像仍內含匯出用的離線播放器。未設兩個變數時維持本機模式。

分離時上傳選定音訊，匯出時會再傳送曲名和分軌。服務在記憶體處理，不儲存歌曲。支援 gzip 的瀏覽器會自動解壓分離結果與練習頁，詳見[實測](VERIFICATION.md#無損傳輸)。電腦版 Chrome 可在 HTTPS 網頁版分享分頁音訊，錄完自動上傳選段。讀取本機曲庫和發布到 S3 保留在本機版。匯出的練習頁可離線開啟。

## 用 GitHub Actions 部署

推送到 `main` 後，[Deploy Trackmancer](https://github.com/Kuo-Chun-Ting/trackmancer/actions/workflows/deploy.yml) 會更新 Azure Container Apps 和 Cloudflare Workers。也可以在該頁選 **Run workflow**，分支選 `main`。同一時間只部署一版，發布前會略過已被取代的提交。

### 第一次部署

1. 在 [GitHub Actions 設定](https://github.com/Kuo-Chun-Ting/trackmancer/settings/secrets/actions) 設定下列項目。不要把金鑰放進程式碼或前端環境變數。

   | 位置 | 名稱 | 用途 |
   | --- | --- | --- |
   | Secrets | `AZURE_CLIENT_ID`、`AZURE_TENANT_ID`、`AZURE_SUBSCRIPTION_ID` | GitHub 以 OIDC 登入 Azure，聯合認證限定這個儲存庫的 `main` 分支 |
   | Secrets | `CLOUDFLARE_API_TOKEN` | 允許在指定帳戶發布 Worker |
   | Variables | `CLOUDFLARE_ACCOUNT_ID` | 指定 Worker 所屬帳戶 |

2. 在 [Azure](https://portal.azure.com/) 確認部署身分對 `trackmancer` 有 Container Apps Contributor，對 `pianoaccompanimentacr` 有 Reader 和 AcrPush。應用程式的系統指派身分需要 AcrPull。兩個專案共用登錄庫，各自使用獨立的映像和應用程式。
3. 在 [Cloudflare](https://dash.cloudflare.com/) 確認帳戶的 workers.dev 子網域。工作流程會核對前端網址並首次建立 `trackmancer` Worker。無須另建 Pages 或連接 GitHub。若變更主機名稱，請同步修改工作流程的 `API_HOST` 和 `FRONTEND_ORIGIN`。

### 驗收與復原

1. 工作流程建置前端及 Linux amd64 映像，執行單元測試，再用 How Long Choir 真人二部和聲驗證映像。測試會確認分軌能重組及匯出，聲部辨識準確度另見 [驗證紀錄](VERIFICATION.md)。
2. 映像推送後，核對登錄庫摘要，再用該摘要更新 Azure。首次會將範例容器替換為 API，埠改為 8765。設定為 4 vCPU、8 GiB、0 至 1 個執行個體。閒置可縮至零，仍可能產生運算、登錄庫與流量費用。
3. [API 健康檢查](https://trackmancer.yellowisland-a6709afb.eastasia.azurecontainerapps.io/health) 回傳 204 後，工作流程驗證跨域、分離、gzip 和離線匯出。通過後才發布 `dist/site/`，比對線上首頁內容與安全標頭。
4. 打開 [Trackmancer](https://trackmancer.halila.workers.dev/)，以有權使用的真人二部和聲驗收分離、播放、靜音與離線開啟。網址可用性以該次 Actions 執行結果為準。

若 Azure 已成功而前端發布失敗，兩端可能暫時不同版。先查看失敗步驟，修好權限或設定後重跑最新的 `main`。要回復程式時，將有問題的提交還原為一個新提交，推送到 `main` 讓兩端一起重新部署。第一次部署前請先確認如何在 Azure 還原範例容器的設定。

## 雲端待辦

待確認

- [ ] 查明公開網站透過 YouTube 播放器錄製和分離音訊的許可範圍，核對[開發者政策 III.E.1、III.I.7](https://developers.google.com/youtube/terms/developer-policies)與所需的書面許可。Chrome 的分頁授權只涵蓋瀏覽器存取。
- [ ] 依用途確認模型授權、署名、錄音權限與上傳告知。確認記錄檔不留曲名或音訊。
- [ ] 實測雲端上傳限制與版本回復。
- [ ] 限制使用者與請求頻率，設定費用警示。來源檢查無法取代身分驗證。
- [ ] 用長短不同的真人和聲實測冷啟動、記憶體、處理時間與費用。確認忙碌、斷線、取消和重試的操作，將連線失敗的英文錯誤改為中文提示。

量測後再決定

- [ ] 若長歌會逾時，再做背景處理、進度查詢和暫存結果清除。
- [ ] 若傳輸太慢，先評估避免匯出時重傳分軌，再評估壓縮上傳與拆分首頁快取。

## 團員用手機開連結

若已有 HTTPS 網站，可直接放置匯出的單一 HTML。只想分享內建導唱時，放置 `dist/index.html` 即可。請確認錄音的分享權限。網站要允許內嵌樣式、程式、WebAssembly 及 data URL 音訊模組。不要把本機 API 或整個專案目錄架到公開網站。

若要在本機版直接建立限時網址，可選用 Amazon S3。這需要團隊的 AWS 帳號、費用承擔者及有權設定儲存空間的管理者。本次未代開帳號或上傳檔案。

1. 選擇一個專用的私人 S3 儲存貯體，保留封鎖所有公開存取。建議將 `practices/` 設為七天後清除的[生命週期規則](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lifecycle-mgmt.html)。若啟用版本控制，另檢查非目前版本的清除設定。
2. 在本機 [AWS 設定檔](https://boto3.amazonaws.com/v1/documentation/api/latest/guide/credentials.html) 設定最小權限，僅授權該貯體的 `practices/*` 物件使用 `s3:PutObject` 與 `s3:GetObject`。避免將存取金鑰寫入前端、專案或對話。
3. 關閉舊服務，在專案根目錄以實際設定啟動。下列名稱為範例。

```sh
TRACKMANCER_BUCKET=your-private-bucket TRACKMANCER_REGION=ap-northeast-1 AWS_PROFILE=choir ./啟動練習室.command
```

4. 用有權分享的內容按「建立分享連結」。確認後才會上傳。先用另一台裝置開啟回傳網址，確認能直接播放和調整各部。若需提前撤下，移除對應物件並檢查已發出的副本。

[預簽網址](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) 最長有效七天，臨時憑證或政策可能讓它提早到期。持有網址的人可存取及下載全部聲部。網址到期不會刪除儲存物件，也無法收回已下載的副本。此功能已用模擬服務驗證，尚未經真實 S3 儲存空間驗收。

## 擴充流行歌曲

一般串流會員資格與播放器 API 金鑰無法讓本工具直接拆分任意串流歌曲。若要讓沒有錄音的團員輸入歌名就練指定原唱，需由曲庫提供者確認可用地區、曲目與版本、取得完整音訊、分離人聲及向團員傳送聲部的權限。取得可用介面或素材後仍需接入並用真人錄音驗收。[現有調查](SONGS.md) 列出參考來源。
