# 知味員工系統（zhiwei-clock）

知味門市的員工系統，從 LINE 開啟（LIFF），員工不用另外帳號密碼。

## 功能

| 功能 | 誰可以用 |
| --- | --- |
| 打卡系統（上班／下班，GPS 定位） | 所有員工 |
| 員工專區：請假、加班、補卡申請，今日出勤、薪資、特休、打卡紀錄（可匯出 Excel） | 所有員工 |
| 主管審核員工的申請；查看其他員工的打卡紀錄 | 店長、管理員 |
| 查看其他員工的薪資 | 店長 |
| 每日銷售紀錄（可補登過去日期）、買菜金記帳、設備清潔紀錄、工作守則 | 所有員工 |
| 點單統計 | 所有員工 |
| 點單紀錄（暫存在手機 2 小時，按「全部送出」才寫入）、買菜金報告 | 店長 |

## 架構

- **前端**：這個 repo。純 HTML／CSS／JavaScript，沒有建置步驟，放在 GitHub Pages。
- **後台**：Google Apps Script（正式、測試兩個專案），資料存在 Google 試算表。後台程式在另一個 repo。
- **登入**：前端把 LINE ID token 送給後台，後台驗證身分並檢查員工名單與權限，前端不做權限判斷。

```
index.html        所有畫面（各功能是一個區塊，切換顯示）
css/styles.css    樣式
js/config.js      LIFF ID、後台網址、測試環境切換
js/main.js        啟動：LIFF 初始化、讀取員工資料
js/common.js      共用：送資料到後台、切換畫面、提示視窗
js/events.js      按鈕事件（data-click／data-change，因為 CSP 不允許行內程式）
js/role.js        職權（店長、管理員）與對應的選單
js/*.js           其他各功能各一個檔案（clock、leave、sales、petty-cash、order-entry…）
```

## 本機測試

1. 照 `local-secret.example.json` 建立 `local-secret.json`，填入測試環境後台的 `LOCAL_MOCK_SECRET`（這個檔案已列入 `.gitignore`，不要上傳）。
2. 在 repo 上一層資料夾執行：

   ```bash
   python3 -m http.server 8000 --bind 127.0.0.1 --directory zhiwei-clock
   ```

3. 打開 http://localhost:8000 。本機會跳過 LINE 登入、用假的測試員工，而且一律連到**測試環境**，不會寫到正式資料。可用 `?mockUserId=...&mockName=...` 換測試身分。

從 LINE 開啟時在網址加上 `?env=dev` 也會改連測試環境（畫面上方會有紅色「測試環境」標示）。

## 上線

- 合併到 `main` 後 GitHub Pages 會自動更新，員工重新打開 LINE 頁面就是新版。
- 改了 js／css 要同時更新 `index.html` 裡的 `?v=` 版本字串，避免手機用到舊的快取。
- 需要後台配合的功能：**先更新後台（先測試環境、再正式環境），再合併前端**。
