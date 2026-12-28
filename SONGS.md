# 從選歌開始

第一版的驗收從「已有分軌」開始，漏掉取得素材的負擔。這次從沒有音檔、只知道歌名的團員開始驗收。取得完整音訊後，拆聲部也由軟體處理。

## 來源查證

| 來源 | 能提供的內容 | 對練習的影響 |
| --- | --- | --- |
| [YouTube](https://developers.google.com/youtube/terms/developer-policies) 與 [Spotify](https://developer.spotify.com/policy) | 播放器或歌曲資訊，受各自開發者政策限制 | 分享連結可以指認歌曲，不能當成可分離的錄音。 |
| [Moises](https://help.moises.ai/hc/en-us/articles/18322457396508-How-do-streaming-services-work-and-why-can-t-we-accept-their-URL-links-on-Moises) | 同類服務也說明串流授權和分軌處理的落差 | 不把要求團員另找檔案當成免備檔的解法。 |
| [KaraFun OEM](https://business.karafun.com/oem) | 商業合作方案提供主唱及背景人聲 | 能否再細分和聲、提供哪些語系與版本、是否准許額外處理，需取得合作方確認。 |
| [Open Hymnal](https://openhymnal.org/) | 附編曲來源及公版聲明的數位譜 | 可用已核對的歷史版本做分部導唱。這些是合成音色，和原唱錄音有別。 |

## 開源模型實驗

[Demucs](https://github.com/facebookresearch/demucs) 能把人聲從樂器分出來。接著由 [VESPA](https://github.com/Junst/VESPA) 用 [M0TET](https://github.com/Junst/M0TET) 估計各部音高與音色，再產生最多五條人聲。VESPA 和 M0TET 的程式碼採 MIT，模型分別使用 [VESPA 權重](https://huggingface.co/solbon1212/vespa) 與 [M0TET 權重](https://huggingface.co/solbon1212/m0tet)，限 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 非商業用途。[MedleyVox 原專案](https://github.com/jeonchangbin49/MedleyVox)沒有釋出官方預訓練權重。

以兩個合成母音做探測時，固定音高的訊號經 Demucs 後幾乎被分到伴奏，直接以 VESPA 處理則能分辨。改用帶音高滑動的兩個母音和低頻節拍，兩階段模型能辨識兩條主要人聲。這些是測試訊號，不能代表流行歌曲、同音齊唱、混響或大型合唱團的分離品質。

[MVSEP](https://mvsep.com/algorithms/104) 提供四部合唱分離，但需要把素材交給外部服務。[MelBand RoFormer](https://huggingface.co/KimberleyJSN/melbandroformer) 可用作第一階段。本機已有可執行且通過雙聲部測試的 Demucs，沒有再引入另一套去伴奏模型。兩者都還需要後續處理才能調整同時演唱的不同和聲。

## 內建樂譜來源

合成導唱以 Open Hymnal 的歷史公版四部譜轉錄為準。取四條有音符的聲部，依原譜音高、進入時間和時值合成，不使用現代商業錄音。

| 曲目 | 譜本與編曲 | 來源 |
| --- | --- | --- |
| 奇異恩典 · Amazing Grace | Edwin Othello Excell，1900 編曲，1915 年《Joy to the World》第 209 首 | [譜本說明](https://openhymnal.org/Lyrics/Amazing_Grace-New_Britain.html) · [來源欄](https://openhymnal.org/Abc/Amazing_Grace-New_Britain.abc) |
| 平安夜 · Silent Night | 1908 年《Concordia Kinderchöre》第 42 首，第 54 頁 | [譜本說明](https://openhymnal.org/Lyrics/Silent_Night-Stille_Nacht.html) · [來源欄](https://openhymnal.org/Abc/Silent_Night-Stille_Nacht.abc) |
| 齊來崇拜 · O Come, All Ye Faithful | 1916 年聖公會《A Hymnal》第 72 首 | [譜本說明](https://openhymnal.org/Lyrics/O_Come_All_Ye_Faithful-Adeste_Fideles-Portugese_Hymn.html) · [來源欄](https://openhymnal.org/Abc/O_Come_All_Ye_Faithful-Adeste_Fideles-Portugese_Hymn.abc) |
