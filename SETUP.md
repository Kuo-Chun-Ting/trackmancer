# 需要管理者處理的事項

本機版、真人合唱示範和匯出練習頁均免帳號。下列選項依團隊需要啟用。

## 本機部署方式

從 [Docker Compose 啟動說明](README.md#用-docker-compose-啟動) 開始。沿用 piano-accompaniment 本機版的單容器、分階段建置、非 root 帳號、健康檢查與本機連接埠。兩個專案的差異如下。

| 項目 | piano-accompaniment | Trackmancer |
| --- | --- | --- |
| 網站 | Nuxt 需要 Node.js，呼叫 Python 分析 | Node.js 只負責打包。FastAPI 提供 HTML、音軌分離和匯出 |
| 模型 | 約 2.42 GB，先下載到主機再唯讀掛載 | 約 168 MiB，建置時下載並核對 SHA-256，保留在獨立映像層 |
| 使用者資料 | 掛載資料卷與模型目錄 | 唯讀掛載本機曲庫。匯出檔由瀏覽器下載 |

Trackmancer 的匯出功能需要同一份 HTML 內嵌音軌，瀏覽器也從相同網址呼叫 API。用一個服務就能處理兩者。Python 以單一 worker 執行，保留既有的一次一首限制，避免載入多份模型。

Mac 和 Docker 共用 `server/requirements.txt`、`server/models.txt` 與模型下載程式 `server/prepare_models.py`。另用 `server/docker-constraints.txt` 固定 Linux 容器實測的間接套件版本。升級套件時一併檢查這份清單，再用獨立埠驗收。

piano 的雲端版將靜態網站放在 Cloudflare Pages，API 跑在 Azure Container Apps。這份 Compose 只供本機使用。若要公開服務，須另行處理適用的模型授權、主機與來源驗證、存取權和錄音隱私。預設沒有掛載 AWS 設定或啟用 S3。下方 S3 範例使用 Mac 啟動腳本。

從舊版升級時，請將啟動設定中的曲庫路徑、儲存貯體與區域依序改用 `TRACKMANCER_LIBRARY`、`TRACKMANCER_BUCKET`、`TRACKMANCER_REGION`，保留原值並重啟服務。舊變數名稱不再生效。未設定時會讀取專案內的 `library/`，並隱藏分享按鈕。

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
