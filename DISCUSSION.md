# Claude 協作紀錄

以下逐輪保留 Claude 的原文。首輪是提案，實際範圍以[設計文件](DESIGN.md)及[驗收紀錄](VERIFICATION.md)為準。

## 第 1 輪

> **建議做手機優先的網頁 App，匯入各聲部音檔。**
>
> - **不採用**：YouTube 條款禁止拆分或替換音軌，Spotify 禁止混音，嵌入也調不了單一聲部；Chrome 擴充不支援手機；原生 App 上架需帳號，延後。
> - **只有混音檔**：先用 MVSEP 網站拆成四聲部再匯入，有伴奏須先抽人聲。可能串音，App 標示「AI 估計」。
> - **設計**：各聲部獨立音量、可同時靜音多個、段落循環；App 不上傳音檔。
> - **驗收**：任意組合歸零後殘留 ≤ −80 dBFS（聽不見）；跳轉 50 次後聲部偏移 ≤ 1 ms；離線可播；iPhone、Android 真機播完 5 軌 × 5 分鐘。拆分檔不驗乾淨度。
> - **未實測**：MVSEP 免帳號使用、iPhone 鎖屏播放。開工前請使用者先試拆一首。
>
> 來源：[YouTube 政策 III.I.7](https://developers.google.com/youtube/terms/developer-policies)、[YouTube 播放器 API](https://developers.google.com/youtube/iframe_api_reference)、[Spotify 政策（2027-01-07 生效版）](https://developer.spotify.com/policy)、[Spotify 嵌入 API](https://developer.spotify.com/documentation/embeds/references/iframe-api)、[Chrome 擴充安裝](https://support.google.com/chrome_webstore/answer/2664769)、[Apple 帳號比較](https://developer.apple.com/support/compare-memberships/)、[MVSEP SATB 模型](https://mvsep.com/algorithms/104)、[MVSEP 方案](https://mvsep.com/en/plans)、[VESPA 論文](https://arxiv.org/html/2612.13907v1)（另一模型，四聲部真實合唱 SI-SDR 僅 0.4–2.8 dB）

### Codex 判斷

手機優先，桌機共用同一份網頁。採用現成播放器及 MIDI 解析器，讓團員不用等外部分軌服務就能試唱。只持有混音時需另備分軌，外部分離服務不在驗收範圍內。

## 第 2 輪

> 同意。以下連同門檻、未驗收項目先寫入 DESIGN.md：
>
> 1. 限制解碼總量：8 軌 5 分鐘立體聲約 920 MB，iPhone 恐閃退。
> 2. 只有混音時，加註可自行用外部工具拆軌，但可能串音。
> 3. 加測 file:// 開啟；手機以 HTTPS 為準。
> 4. 歸零後 200 ms 內達標。
> 5. 單檔附套件授權。

### Codex 判斷

採納五項條件，數位測試與實機操作分開列示。解碼後依最長軌道和聲部數檢查記憶體預算。

## 第 3 輪

> 有兩項，未實機重現：
>
> 1. iPhone 靜音模式無聲，自動鎖屏會中斷。支援時設 audioSession 為 playback，並用 Wake Lock。
> 2. resume() 失敗一次就無法再播：player.ts:52 清掉 pending，重試送出已轉移的 PCM。只有初始化失敗才清。

### Codex 判斷

重現音訊恢復失敗的問題並修正，補上三個環境的回歸測試。支援 Audio Session 的瀏覽器在首次播放時要求媒體播放模式。未強制保持螢幕亮起，手機鎖屏與靜音開關的實際行為尚待真機驗證。

## 重新檢查取得歌曲的門檻

使用者指出，一般聽眾通常沒有分軌或多軌 MIDI，連取得一首完整歌曲的檔案也可能很困難。以下討論延續同一個 Claude 對話，使用 Opus、Max。原先要求團員自行拆檔的設計已被取代。

## 第 4 輪

> 沒做到，我先前提議使用者自備分軌是錯的。
>
> **提案：首頁改成搜尋框，輸入歌名或貼連結就能練。**
>
> - **歌曲來源**：搜尋 Wikimedia Commons 中允許改作的錄音，免檔案、免帳號。Internet Archive 有疑似誤標授權的商業專輯，只收逐首核對過的。YouTube、Spotify 連結依條款不能取音，只用歌名找授權版本；流行歌多半找不到，須明說。
> - **拆和音**：MelBand RoFormer（MIT）先去伴奏，VESPA 再自動拆出最多 5 部（程式 MIT、權重 CC BY-NC 4.0，免帳號下載，限非商業）。
> - **先親測**：有一首 CC BY-SA 四重唱附各聲部對照，先在這台 Mac 拆好給使用者聽，通過才做搜尋。
> - **標準**：拆出四部；歸零聲部至少降 10 dB，其他變動 3 dB 內，全開等於原曲。
> - **界限**：模型適合五人以內重唱；大合唱、重殘響較差，歸零仍有殘音。我尚未實跑。
>
> 來源：[VESPA](https://github.com/Junst/VESPA)、[VESPA 權重](https://huggingface.co/solbon1212/vespa)、[VESPA 論文](https://arxiv.org/html/2612.13907v1)（真實合唱四聲部 SI-SDR 僅 0.4–2.8 dB）、[M0TET 適用範圍](https://github.com/Junst/M0TET)、[MelBand RoFormer](https://huggingface.co/KimberleyJSN/melbandroformer)、[四重唱素材](https://archive.org/details/CopyingIsNotTheftForBarbershopQuartet)、[YouTube 服務條款](https://www.youtube.com/t/terms)、[Spotify 使用者規範](https://www.spotify.com/us/legal/user-guidelines/)

### Codex 判斷

原先的流程把取得分軌的工作留給了團員。重新以「只有歌名」和「只有完整混音」兩個情境比較。選用可查證版本的公版四部樂譜、已授權的本機錄音和練團收音。對完整錄音採用已在本機運作的 Demucs、VESPA 與 M0TET。真人四重唱與串流音源沒有納入本次測試。

## 第 5 輪

> 同意，補三點：
>
> 1. 加測公版譜合成的整首四部混音，含中途不換軌；未過就不宣稱最多五部。
> 2. 本機服務只供親測；手機錄音和播放需 HTTPS，另行部署。
> 3. 明說曲庫僅三首聖歌，流行歌免檔仍做不到；真人拆軌標「實驗性」。

### Codex 判斷

首頁提供歌名搜尋、練習連結和三首完整導唱。本機加入單曲與收音。32 秒雙部加節拍的測試要求目標聲部下降至少 10 dB，其他來源變動不超過 3 dB，並檢查全開時的重組誤差。四部測試另外逐段核對軌道順序及記錄串音。

## 第 6 輪

> 另一部仍在原位，較像串音，非互換。
>
> 1. 驗證：窗口對齊分段並排除同音段，逐窗一對一配對，有變才算互換；其餘算串音，另驗歸零降幅。
> 2. 改善：分段重疊 3 秒，用重疊區波形接軌，不只靠音色。
> 3. 另兩首驗收，互換須為 0。

### Codex 判斷

固定長度分段會讓最後一句太短。平均切段也曾造成《平安夜》第一段的中間兩部配對錯誤。保留模型的音色比對，加上至少三秒的重疊波形比對和交叉淡入淡出。三首曲目均檢查推論窗與非重疊段，另行揭露短窗不符的數量。未從測試中排除同音。

## 第 7 輪

> 同意，補三點：
>
> 1. 領唱者未必有 HTTPS 站，仍是門檻。須能一鍵產生連結，帳號最後補；補上前不可宣稱開連結即練。本輪無法上網，託管方案未查證。
> 2. 加測三分鐘五部加殘差，限制檔案大小，以手機尺寸從 HTTPS 開啟。
> 3. 曲名須跳脫 `</script>`；匯出檔保留「AI 估計」和授權。

### Codex 判斷

已支援一次分離、匯出單一練習網頁。團員能在桌機開檔，或使用團隊託管的 HTTPS 網址。提供選用的 S3 分享功能，限定明確確認後才上傳。未配置真實儲存空間，驗收採用模擬上傳與手機視窗。
