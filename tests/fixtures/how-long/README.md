# How Long Choir 人聲分軌

感謝 [f-r-a-g-i-l-e](https://freesound.org/people/f-r-a-g-i-l-e/) 錄製並分享 [How Long Choir](https://freesound.org/people/f-r-a-g-i-l-e/packs/37942/)。作者將八軌分別以 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 公開，並希望使用者註明來源。本目錄保存 Freesound 各頁提供的 Ogg 預覽檔（44.1 kHz、立體聲、有損壓縮）。

| 測試代號 | 作者標示的聲部 | 檔名與來源 |
| --- | --- | --- |
| H1 | High 1 | [679482.ogg](https://freesound.org/people/f-r-a-g-i-l-e/sounds/679482/) |
| H2 | High 2 | [679479.ogg](https://freesound.org/people/f-r-a-g-i-l-e/sounds/679479/) |
| M1 | Middle 1 | [679484.ogg](https://freesound.org/people/f-r-a-g-i-l-e/sounds/679484/) |
| M2 | Middle 2 | [679480.ogg](https://freesound.org/people/f-r-a-g-i-l-e/sounds/679480/) |
| M3 | Middle 3 | [679478.ogg](https://freesound.org/people/f-r-a-g-i-l-e/sounds/679478/) |
| M4 | Middle 4 | [679483.ogg](https://freesound.org/people/f-r-a-g-i-l-e/sounds/679483/) |
| L1 | Low 1 | [679485.ogg](https://freesound.org/people/f-r-a-g-i-l-e/sounds/679485/) |
| L2 | Low 2 | [679481.ogg](https://freesound.org/people/f-r-a-g-i-l-e/sounds/679481/) |

## 和聲與量測範圍

[測試程式](../../voices.py) 對齊同一首歌的不同聲部，保留各軌相對音量。模型只收到混音。各分軌用來比對聲部歸屬及靜音後的殘留量。

- 前 32 秒切成 320 個不重疊的 100 毫秒區間。以各軌最大區間標準差的 7% 為活動門檻，八軌同時達標的有 310 個區間。
- 另將 M1 與 M3 降至 8 kHz，逐區間用自相關估計基頻。兩軌在 320 個區間都相差至少兩個半音，確認這組二部和聲有不同旋律同時演唱。
- 作者將錄音標為女聲、演唱、和聲與殘響。來源未列出演唱人數，也未說明調音或移調方式。不同配法都取自同一首歌，無法據此評估其他歌曲或樂器伴奏的分離效果。
