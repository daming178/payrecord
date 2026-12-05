# 記帳本

記帳與月度分析的小工具，資料存在 SQLite。

## 啟動

需要 Node.js 22.13 以上（內建 `node:sqlite`，不用安裝任何套件）。

```
node server.js
```

打開 http://localhost:3000 。資料庫檔案在 `data/ledger.db`（不會進 git）。

可用環境變數調整：`PORT`（預設 3000）、`HOST`（預設 127.0.0.1，只有本機能連）、`DB_FILE`。

## API

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET | `/api/entries` | 全部紀錄 |
| PUT | `/api/entries/:id` | 新增或修改一筆：`{type:"out"|"in", cat, note, amt, date:"YYYY-MM-DD", ts}` |
| DELETE | `/api/entries/:id` | 刪除一筆 |
| GET / PUT | `/api/settings` | 每月預算 `{budget}` |

直接用瀏覽器開 `index.html`（不經伺服器）時，資料會改存在瀏覽器的 localStorage。
