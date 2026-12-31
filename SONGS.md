# 從選歌開始

第一版的驗收從「已有分軌」開始，漏掉取得素材的負擔。這次從沒有音檔、只知道歌名的團員開始驗收。取得完整音訊後，拆聲部也由軟體處理。

## 來源查證

| 來源 | 能提供的內容 | 對練習的影響 |
| --- | --- | --- |
| [YouTube](https://developers.google.com/youtube/terms/developer-policies) 與 [Spotify](https://developer.spotify.com/policy) | 播放器或歌曲資訊，受各自開發者政策限制 | 分享連結可以指認歌曲，不能當成可分離的錄音。 |
| [Moises](https://help.moises.ai/hc/en-us/articles/18322457396508-How-do-streaming-services-work-and-why-can-t-we-accept-their-URL-links-on-Moises) | 同類服務也說明串流授權和分軌處理的落差 | 不把要求團員另找檔案當成免備檔的解法。 |
| [KaraFun OEM](https://business.karafun.com/oem) | 商業合作方案提供主唱及背景人聲 | 能否再細分和聲、提供哪些語系與版本、是否准許額外處理，需取得合作方確認。 |
| [Open Hymnal](https://openhymnal.org/) | 附編曲來源及公版聲明的數位譜 | 可用已核對的歷史版本做分部導唱。這些是合成音色，和原唱錄音有別。 |

## YouTube 連結能省哪些步驟

本機版和連接分離服務的網頁版讓使用者貼上連結後直接看影片、拖曳範圍和試聽。使用者明確授權分享目前分頁和聲音後，瀏覽器才開始錄製。本機版將錄音交給本機模型，網頁版將選段音訊上傳至分離服務。兩者都不需另找檔案。錄製耗時等於選段時長，模型處理另計。匯入現成音檔、已配對曲庫或記住的瀏覽器副本仍可用。

[YouTube 開發者政策 III.I.7](https://developers.google.com/youtube/terms/developer-policies) 對影音拆分和修改設有限制。使用者同意分享分頁、擁有影片著作權及取得平台許可是不同的事。分頁測試以本機真人二部和聲模擬播放，沒有錄製外站內容，平台許可列入[雲端待辦](SETUP.md#雲端待辦)。

## 開源模型實驗

[Demucs](https://github.com/facebookresearch/demucs) 能把人聲從樂器分出來。接著由 [VESPA](https://github.com/Junst/VESPA) 用 [M0TET](https://github.com/Junst/M0TET) 估計各部音高與音色，再產生最多五條人聲。VESPA 和 M0TET 的程式碼採 MIT，模型分別使用 [VESPA 權重](https://huggingface.co/solbon1212/vespa) 與 [M0TET 權重](https://huggingface.co/solbon1212/m0tet)，限 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 非商業用途。[MedleyVox 原專案](https://github.com/jeonchangbin49/MedleyVox)沒有釋出官方預訓練權重。

[How Long Choir](https://freesound.org/people/f-r-a-g-i-l-e/packs/37942/) 提供八條 CC0 真人演唱分軌。測試只把它們的混音交給模型，保留各軌量測分離效果。預設模式處理 32 秒的 M1、M3 混音時，兩條人聲被拆成三條。關閉最符合 M1 的推桿後，M1 只降低 7.22 dB。不同配法與限制見[驗收紀錄](VERIFICATION.md)。

[MVSEP](https://mvsep.com/algorithms/104) 提供四部合唱分離，但需要把素材交給外部服務。[MelBand RoFormer](https://huggingface.co/KimberleyJSN/melbandroformer) 可用作第一階段。目前沿用本機 Demucs 取出人聲，缺少帶獨立伴奏分軌的真人歌曲，還不能量化去伴奏的效果。兩者都還需要後續處理才能調整同時演唱的不同和聲。

## 內建樂譜來源

合成導唱以 Open Hymnal 的歷史公版四部譜轉錄為準。取四條有音符的聲部，依原譜音高、進入時間和時值合成，不使用現代商業錄音。

| 曲目 | 譜本與編曲 | 來源 |
| --- | --- | --- |
| 奇異恩典 · Amazing Grace | Edwin Othello Excell，1900 編曲，1915 年《Joy to the World》第 209 首 | [譜本說明](https://openhymnal.org/Lyrics/Amazing_Grace-New_Britain.html) · [來源欄](https://openhymnal.org/Abc/Amazing_Grace-New_Britain.abc) |
| 平安夜 · Silent Night | 1908 年《Concordia Kinderchöre》第 42 首，第 54 頁 | [譜本說明](https://openhymnal.org/Lyrics/Silent_Night-Stille_Nacht.html) · [來源欄](https://openhymnal.org/Abc/Silent_Night-Stille_Nacht.abc) |
| 齊來崇拜 · O Come, All Ye Faithful | 1916 年聖公會《A Hymnal》第 72 首 | [譜本說明](https://openhymnal.org/Lyrics/O_Come_All_Ye_Faithful-Adeste_Fideles-Portugese_Hymn.html) · [來源欄](https://openhymnal.org/Abc/O_Come_All_Ye_Faithful-Adeste_Fideles-Portugese_Hymn.abc) |
