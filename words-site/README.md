# 家教班每日單字站（words-site）

ace-the-ielts.com「雅思 AT／GT 家教班」學生專用的每日單字練習網站。
教材與學習邏輯來自 `ace-ielts-source`（ChatGPT Sites 版），這裡改寫成獨立的 Cloudflare Worker + D1，換掉登入、加上老師後台。

- 教材：4 週、28 組、560 字；每組 5 題詞性變化、5 題英文同義詞、1～2 篇閱讀；入門測驗 20 題。
- 節奏：一天一組 20 字（每個有登入的台北日開下一組），28 組學完只剩複習。
- 正式網址 `https://words.ace-the-ielts.com`（2026-12-14 正式開放給家教班學生）。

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
| `src/index.ts` | 路由、安全標頭（CSP 外部來源只開 Google 字型：`fonts.googleapis.com` 樣式、`fonts.gstatic.com` 字型檔）、跨站檢查 |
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
4. 入口：學生用 `/login`；老師用 `/admin`（未登入時是「老師後台登入」頁，同一套驗證碼，頁面上有「學生請由這裡登入」連到 `/login`）。已登入的學生打開 `/admin` 會看到「這裡是老師後台」說明頁（403），只有「回到我的學習頁」，不顯示登入表單。
5. 驗證信主旨固定為「ACE IELTS 單字站登入驗證碼」，驗證碼只放內文（避免在鎖定畫面／通知預覽被看到）。
6. 限制：驗證碼 10 分鐘有效、每碼最多猜 5 次；同一 Email 每小時最多 5 次寄碼；同一 IP 每小時最多 20 次寄碼、30 次失敗。

資格來源（任一個通過就放行）：

- `TEACHER_EMAILS`（設定檔變數）：老師，可進 `/admin`。
- D1 `allowlist` 表：老師在後台手動加的 Email，可設到期日。
- Zenbu Site：設了 `ZENBU_API_TOKEN` 才啟用。查 `GET /v1/courses/admin/enrollments?courseId=…&status=active&search=<email>`，再逐筆比對 Email 完全相同、已開通、未到期。課程 ID 在 `ZENBU_COURSE_IDS`。

程式仍保留「測試通行碼」機制（`TEST_ACCOUNT_EMAILS` 裡的 Email 可用 `TEST_LOGIN_PASSCODE` 代替驗證碼），但正式開放後兩者都已清空／刪除，所以完全不作用；不要再設。

## Zenbu token 的安全限制

主人提供的 `ZENBU_API_TOKEN` 是 **Zenbu 後台全權限 token**。為了把風險收在最小，所有帶 token 的請求都必須經過 `src/zenbu.ts` 的白名單，只准：

| method | 端點 | 用途 |
| --- | --- | --- |
| GET | `https://ace-the-ielts.com/v1/courses/admin/enrollments` | 查 AT／GT 家教班購課紀錄 |
| POST | `https://ace-the-ielts.com/v1/admin/email/send` | 寄登入驗證碼 |

其他網域、路徑、method 一律在送出前丟例外，token 不會離開 Worker；也不跟隨轉址（`redirect: 'manual'`）。`test/zenbu.test.mjs` 有測這道白名單，打包後的程式也只出現這兩個 `/v1/` 路徑。日後若改成只有 `courses:read`＋`email:send` 的限縮 token，直接換 secret 即可，程式不用改。

## 設定與金鑰

`wrangler.jsonc` 的 `vars` 放不機密的設定。金鑰一律用 secret，不進程式碼：

```bash
# Zenbu token，從鑰匙圈直接 pipe：
security find-generic-password -a orca-bots -s ielts-words-zenbu-token -w | npx wrangler secret put ZENBU_API_TOKEN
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

Worker 必須部署在 ace-the-ielts.com 這個 zone 所在的 Cloudflare 帳號（000Powerhouse）。`wrangler.jsonc` 已設好 workers.dev 和 `words.ace-the-ielts.com` 自訂網域。

```bash
npx wrangler d1 create ielts-words        # 把回傳的 database_id 填進 wrangler.jsonc
CLOUDFLARE_ACCOUNT_ID=<000Powerhouse 帳號 ID> scripts/deploy.sh   # Cloudflare token 從鑰匙圈 orca-bots/cloudflare-ielts-words 臨時覆蓋
```

`scripts/deploy.sh` 會套用 D1 migration、部署、從鑰匙圈設 `ZENBU_API_TOKEN`。

## 目前狀態（2026-12-14 正式開放）

- 老師（`TEACHER_EMAILS`）：Rosa `yayahsu5@gmail.com`、David `Youthwilldance@gmail.com`、Pallas `pallas.pyw@gmail.com`。比對不分大小寫；改名單要改 `wrangler.jsonc` 再部署。
- 學生：ace-the-ielts.com「雅思AT家教班」「雅思GT家教班」有效報名者，自動放行；其他人可由老師在後台白名單手動加。
- 已移除：`TEST_ACCOUNT_EMAILS` 清空、`TEST_LOGIN_PASSCODE` secret 刪除、白名單的 `student-test@ace-the-ielts.com` 刪除、`teacher-test@ace-the-ielts.com` 不再是老師（D1 `users`／`sessions` 的測試帳號紀錄也一併刪除）。鑰匙圈的 `ielts-words-test-passcode` 保留但不再使用。

## 抽查清單

```bash
node scripts/export-review.mjs <輸出.md> [開頭說明.md]
```

會輸出 Markdown（每組、每篇文章、每題都有勾選框）和同名 CSV（每列一個項目，最後兩欄給老師填）。

## 擴充教材

沿用原版規則：只能在 `curriculum.json` 後面加組，不能改既有組別、單字 ID、題目順序，否則已存的學習紀錄會對不上。`test/curriculum.cjs` 會檢查前三週內容沒有被改動。
