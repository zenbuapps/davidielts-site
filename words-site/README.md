# 家教班每日單字站（words-site）

ace-the-ielts.com「雅思 AT／GT 家教班」學生專用的每日單字練習網站。
教材與學習邏輯來自 `ace-ielts-source`（ChatGPT Sites 版），這裡改寫成獨立的 Cloudflare Worker + D1，換掉登入、加上老師後台。

- 教材：4 週、28 組、560 字；每組 5 題詞性變化、5 題英文同義詞、1～2 篇閱讀；入門測驗 20 題。
- 節奏：一天一組 20 字（每個有登入的台北日開下一組），28 組學完只剩複習。
- 正式網址預定 `words.ace-the-ielts.com`；測試期用 workers.dev 網址。

## 和原版的差別

| 項目 | 原版 | 這版 |
| --- | --- | --- |
| 框架 | vinext（Next.js 相容）+ React，688 個套件、npm audit 35 個漏洞 | 純 Worker，沒有執行期依賴；開發只用 wrangler、typescript、workers-types，npm audit 0 |
| 登入 | 相信 `oai-authenticated-user-id` 標頭（離開 ChatGPT Sites 就能被偽造） | Email 驗證碼 + 自己簽發的 HttpOnly session；完全不讀外部身分標頭 |
| 誰能進 | 有 ChatGPT 帳號、拿到連結的人 | 老師名單、手動白名單、Zenbu 購課紀錄（AT／GT 家教班有效報名） |
| 老師後台 | 沒有 | `/admin`：學生進度、每次測驗成績、待加強的字、白名單管理、CSV 匯出 |
| 選義測驗 | 干擾選項固定是本組前兩字、三選一 | 隨機抽 3 個不同意思的字，四選一 |

## 程式結構

| 路徑 | 用途 |
| --- | --- |
| `src/index.ts` | 路由、安全標頭、跨站檢查 |
| `src/auth.ts` | 驗證碼、session、登入頻率限制、資格定期重查 |
| `src/access.ts` | 「誰能進站」提供者：老師 → 白名單 → Zenbu 購課（可替換） |
| `src/mail.ts` | 寄驗證碼（走 Zenbu 交易信 API） |
| `src/service.ts`、`src/placement.ts`、`src/learning.ts` | 每日任務、判分、閱讀、入門測驗（原版邏輯） |
| `src/admin.ts` | 老師後台 API |
| `src/html.ts` | 頁面 HTML |
| `src/curriculum.json`、`src/placement-questions.ts` | 教材（原版內容未改） |
| `public/` | 前端 JS／CSS（`app.js`、`placement.js` 為原版修改；`login.js`、`admin.js` 新增） |
| `migrations/` | D1 資料表 |
| `scripts/export-review.mjs` | 匯出老師抽查清單（Markdown + CSV） |
| `test/` | 教材檢查、Zenbu 單元測試、整合測試 |

## 登入與資格

1. 學生輸入 Email → `POST /api/auth/request`。不論有沒有資格，回應都一樣（避免被拿來查誰是學生）；有資格才產生驗證碼並寄出。
2. 輸入 6 位數驗證碼 → `POST /api/auth/verify`，成功後發 30 天的 `__Host-words_session` cookie。
3. 資格每 12 小時重查一次；白名單移除、購課到期或退款後，下一次請求就會被登出。老師身分以 `TEACHER_EMAILS` 為準，拿掉就立刻失效。
4. 限制：驗證碼 10 分鐘有效、每碼最多猜 5 次；同一 Email 每小時最多 5 次寄碼；同一 IP 每小時最多 20 次寄碼、30 次失敗。

資格來源（任一個通過就放行）：

- `TEACHER_EMAILS`（設定檔變數）：老師，可進 `/admin`。
- D1 `allowlist` 表：老師在後台手動加的 Email，可設到期日。
- Zenbu Site：設了 `ZENBU_API_TOKEN` 才啟用。查 `GET /v1/courses/admin/enrollments?courseId=…&status=active&search=<email>`，再逐筆比對 Email 完全相同、已開通、未到期。課程 ID 在 `ZENBU_COURSE_IDS`。

測試期另有「測試通行碼」：`TEST_ACCOUNT_EMAILS` 裡的 Email 可以用 `TEST_LOGIN_PASSCODE` 代替驗證碼（仍然要在老師名單或白名單內）。**正式開放前把這兩個設定刪掉。**

## 設定與金鑰

`wrangler.jsonc` 的 `vars` 放不機密的設定。金鑰一律用 secret，不進程式碼：

```bash
# Zenbu token（主人建立，權限只勾 courses:read 和 email:send），從鑰匙圈直接 pipe：
security find-generic-password -a orca-bots -s ielts-words-zenbu-token -w | npx wrangler secret put ZENBU_API_TOKEN
# 測試通行碼（正式開放前 `wrangler secret delete TEST_LOGIN_PASSCODE`）：
security find-generic-password -a orca-bots -s ielts-words-test-passcode -w | npx wrangler secret put TEST_LOGIN_PASSCODE
```

## 開發與測試

```bash
npm install
npm test               # 教材檢查 + 語法 + 型別 + Zenbu 單元測試 + 整合測試（本機 D1，不連雲端）
```

本機手動試用：建 `.dev.vars`（不會進 git）寫 `DEV_SHOW_CODE=1` 和 `TEACHER_EMAILS=你的信箱`，然後

```bash
npm run db:migrate:local
npm run dev
```

`DEV_SHOW_CODE=1` 會把驗證碼直接顯示在登入頁，**只能用在本機**。

## 部署

```bash
npx wrangler d1 create ielts-words        # 把回傳的 database_id 填進 wrangler.jsonc
npm run db:migrate:remote
npx wrangler deploy
```

正式網址：在 `wrangler.jsonc` 加上
`"routes": [{ "pattern": "words.ace-the-ielts.com", "custom_domain": true }]`。
Worker 必須部署在 ace-the-ielts.com 這個 zone 所在的 Cloudflare 帳號。

## 抽查清單

```bash
node scripts/export-review.mjs <輸出.md> [開頭說明.md]
```

會輸出 Markdown（每組、每篇文章、每題都有勾選框）和同名 CSV（每列一個項目，最後兩欄給老師填）。

## 擴充教材

沿用原版規則：只能在 `curriculum.json` 後面加組，不能改既有組別、單字 ID、題目順序，否則已存的學習紀錄會對不上。`test/curriculum.cjs` 會檢查前三週內容沒有被改動。
