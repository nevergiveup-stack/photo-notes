# 開發說明

給想了解程式或自己架設一份的人。一般使用請看[首頁說明](../README.md)。

- 純靜態網頁，沒有伺服器、沒有建置步驟。推到 `main` 就會更新 GitHub Pages。
- 照片縮到長邊 1600 px，存成 WebP（Safari 不支援輸出 WebP，改存 JPEG）。
- `config.js` 的 `clientId` 留空是試用模式，資料只存在瀏覽器；填入後可登入 Google，存到各自的 Drive。

## 接上 Google Drive

1. 在 [Google Cloud Console](https://console.cloud.google.com/) 建立專案，啟用 Google Drive API。
2. 在 [Google Auth Platform](https://console.cloud.google.com/auth/overview) 填基本資料，目標對象選「外部」。
3. 在[品牌](https://console.cloud.google.com/auth/branding)填：
   - 首頁：`https://nevergiveup-stack.github.io/photo-notes/`
   - 隱私權政策：`https://nevergiveup-stack.github.io/photo-notes/privacy.html`
   - 服務條款（要求時才填）：`https://nevergiveup-stack.github.io/photo-notes/terms.html`
   - 已授權網域：`nevergiveup-stack.github.io`
   - 標誌先留空。
4. 在[目標對象](https://console.cloud.google.com/auth/audience)發布應用程式。還不能發布時，先把自己加為測試使用者。
5. 建立「網頁應用程式」的 OAuth 用戶端 ID，「已授權的 JavaScript 來源」填 `https://nevergiveup-stack.github.io`。
6. 把用戶端 ID 填進 `config.js`。用戶端 ID 是公開資訊；不要把用戶端密鑰放進來，這個工具用不到。

只使用 `https://www.googleapis.com/auth/drive.file` 這個範圍。

## 檔案

| 檔案 | 用途 |
| --- | --- |
| `app.js` | 畫面、拍照、貼上、篩選 |
| `drive.js` | Google 登入與 Drive 同步 |
| `db.js` | 瀏覽器內的資料庫 |
| `version.txt` | 目前版號。改版時和 `app.js` 的 `VERSION`、`sw.js` 一起更新，開著的網頁才會自動換新版 |
| `sw.js` | 離線開啟、接收 Android 分享的圖片 |
| `style.css` | 外觀，顏色集中在最上面的變數 |

每張照片在 Drive 是一個圖檔：說明在檔案的「說明」欄，主題、子清單、日期、完成狀態在 `appProperties`。同一張照片在兩台裝置都改過時，以較晚的修改為準。
