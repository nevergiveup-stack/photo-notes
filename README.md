# 照片筆記

把想看的書、電影、店家、待辦拍下來或貼上截圖，加上主題與說明，之後用畫廊或條列找回來。

網址：<https://nevergiveup-stack.github.io/photo-notes/>

- 純靜態網頁，沒有伺服器、沒有建置步驟。推到 `main` 就會更新 GitHub Pages。
- 照片縮到長邊 1600 px，存成 WebP（Safari 不支援輸出 WebP，改存 JPEG）。
- `config.js` 的 `clientId` 留空是試用模式，資料只存在瀏覽器；填入後可登入 Google，存到各自的 Drive。

## 接上 Google Drive

1. 在 [Google Cloud Console](https://console.cloud.google.com/) 建立專案，啟用 Google Drive API。
2. 設定 OAuth 同意畫面（External），範圍只加 `https://www.googleapis.com/auth/drive.file`。
3. 建立「網頁應用程式」的 OAuth 用戶端 ID，「已授權的 JavaScript 來源」填 `https://nevergiveup-stack.github.io`。
4. 把用戶端 ID 填進 `config.js`。用戶端 ID 是公開資訊；不要把用戶端密鑰放進來，這個工具用不到。

## 檔案

| 檔案 | 用途 |
| --- | --- |
| `app.js` | 畫面、拍照、貼上、篩選 |
| `drive.js` | Google 登入與 Drive 同步 |
| `db.js` | 瀏覽器內的資料庫 |
| `sw.js` | 離線開啟、接收 Android 分享的圖片 |
| `style.css` | 外觀，顏色集中在最上面的變數 |

每張照片在 Drive 是一個圖檔：說明在檔案的「說明」欄，主題、日期、完成狀態在 `appProperties`。同一張照片在兩台裝置都改過時，以較晚的修改為準。
