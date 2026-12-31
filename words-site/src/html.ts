import type { User } from './types';
import { lessons, allWords } from './learning';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const weeks = Math.ceil(lessons.length / 7);
const V = '14';

function head(title: string, extraCss = '') {
  return `<!doctype html><html lang="zh-Hant" data-lessons="${lessons.length}" data-words="${allWords.length}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/style.css?v=${V}">${extraCss}</head>`;
}

function header(user: User | null) {
  const account = user
    ? `<span id="sync" class="badge">正在讀取雲端進度…</span>${user.role === 'teacher' ? '<a href="/admin" class="account-link">切換到老師後台</a>' : ''}<form method="post" action="/api/auth/logout" class="inline-form"><button class="account-link linklike">登出</button></form>`
    : '<span id="sync" class="badge">請先登入</span>';
  return `<header><a class="brand" href="/" aria-label="ACE IELTS 家教班每日單字"><img class="brand-logo" src="/brand/ace-ielts-logo.webp" alt="ACE IELTS 大衛雅思" width="152" height="55"><span class="brand-sub">家教班每日單字</span></a><div class="account">${account}</div></header>`;
}

/** 頁尾：比照官網深藍頁尾（白色 logo、導覽連結、公司資訊）。note 放各頁自己的說明。 */
function footer(note = '') {
  return `<footer class="site-footer"><div class="foot-inner"><div class="foot-brand"><img src="/brand/ace-ielts-logo-white.webp" alt="ACE IELTS 大衛雅思" width="132" height="48"><p>家教班專屬的每日單字練習。每天 20 字，從認得走向會用。</p></div><div class="foot-col"><h4>ACE IELTS</h4><a href="https://ace-the-ielts.com/">官網首頁</a><a href="https://ace-the-ielts.com/tutoring">雅思家教班</a><a href="https://line.me/R/ti/p/%40045guaae" target="_blank" rel="noopener noreferrer">加入 LINE 諮詢</a></div></div>${note ? `<div class="foot-note">${note}</div>` : ''}<div class="foot-bottom"><span>修煉有意思股份有限公司 · Powerhouse © 2026</span><span>聯絡信箱：<a href="mailto:info@ace-the-ielts.com">info@ace-the-ielts.com</a></span></div></footer>`;
}
const mascot = (name: string, cls: string) => `<img class="mascot ${cls}" src="/brand/mascot-${name}.webp" alt="" aria-hidden="true">`;

export function appPage(user: User) {
  return `${head('ACE THE IELTS · 家教班每日單字')}<body>${header(user)}<div class="layout"><aside><div class="eyebrow">YOUR LEARNING SPACE</div><nav id="nav"><a href="#home">今日任務</a><a href="#placement">入門測驗</a><a href="#words">單字學習</a><a href="#families">詞性變化</a><a href="#reading">閱讀複習</a><a href="#review">我的紀錄</a></nav><div class="aside-note"><span>✦</span><p>每天一點累積，<br>讓英文慢慢成為你的。</p><small>${weeks} 週 · ${lessons.length} 組主題 · ${allWords.length} 字</small></div></aside><main id="app">${mascot('phone', 'mascot-loading')}<div class="eyebrow">WELCOME TO YOUR LEARNING SPACE</div><h1>正在準備你的學習空間。</h1><p class="muted">正在讀取你的教材與進度。</p><noscript><p class="note">此網站需要啟用 JavaScript 才能作答及保存進度，請用 Safari 或 Chrome 開啟。</p></noscript></main></div>${footer(`目前教材：${weeks} 週、${lessons.length} 組、${allWords.length} 個核心字。閱讀使用預先編寫的文章，不使用即時 AI 生成。進度保存於雲端，學生本人與家教班老師可以查看。<span id="storage-note"></span>`)}<script src="/placement.js?v=${V}" defer></script><script src="/app.js?v=${V}" defer></script></body></html>`;
}

const LOGIN_FORMS = `<form id="emailForm" class="login-form" autocomplete="on"><label for="email">Email</label><input id="email" name="email" type="email" inputmode="email" autocomplete="email" required maxlength="254" placeholder="you@example.com"><button class="btn" id="sendBtn">寄驗證碼</button></form><form id="codeForm" class="login-form" hidden><label for="code" id="codeLabel">驗證碼</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength="64" placeholder="6 位數字"><button class="btn" id="verifyBtn">登入</button><button type="button" class="btn secondary" id="backBtn">換一個 Email</button></form><div id="loginFeedback" aria-live="polite"></div>`;

export function loginPage(message = '') {
  return `${head('登入 · ACE THE IELTS 家教班單字')}<body>${header(null)}<main class="login-wrap"><section class="card login-card">${mascot('host', 'mascot-login')}<div class="eyebrow">TUTORING CLASS ONLY</div><h1>家教班每日單字</h1><p class="muted">請用你在 ace-the-ielts.com 購買「雅思 AT／GT 家教班」時的 Email 登入。我們會寄一組 6 位數驗證碼到你的信箱。</p>${message ? `<div class="save-error" role="alert">${esc(message)}</div>` : ''}${LOGIN_FORMS}<p class="note">只有家教班學生可以使用。收不到信請看垃圾郵件，或聯絡老師確認購課 Email。</p><p class="login-alt">老師請由 <a href="/admin">老師後台登入</a></p></section></main>${footer()}<script src="/login.js?v=${V}" defer></script></body></html>`;
}

/** /admin 未登入時：老師後台專用登入頁（同一套 Email 驗證碼），並清楚導引學生到學生登入頁。 */
export function adminLoginPage() {
  return `${head('老師後台登入 · ACE THE IELTS 家教班單字')}<body>${header(null).replace('<span id="sync" class="badge">請先登入</span>', '<span class="badge">老師後台</span>')}<main class="login-wrap"><section class="card login-card">${mascot('host', 'mascot-login')}<div class="eyebrow">TEACHERS ONLY</div><h1>老師後台登入</h1><p class="muted">這是家教班老師查看學生進度的後台。請輸入老師的 Email，我們會寄一組 6 位數驗證碼到你的信箱。</p><p class="login-switch">學生請由這裡登入 → <a class="btn secondary" href="/login">學生登入</a></p>${LOGIN_FORMS}<p class="note">只有家教班老師可以進入後台。</p></section></main>${footer()}<script src="/login.js?v=${V}" defer></script></body></html>`;
}

/** /admin 已登入的學生：說明這裡是老師後台，不顯示登入表單。 */
export function adminForbiddenPage(user: User) {
  return `${head('老師後台 · ACE THE IELTS 家教班單字')}<body>${header(user).replace('<span id="sync" class="badge">正在讀取雲端進度…</span>', '<span class="badge">已登入</span>')}<main class="login-wrap"><section class="card login-card">${mascot('phone', 'mascot-login')}<div class="eyebrow">TEACHERS ONLY</div><h1>這裡是老師後台</h1><p class="muted">你目前用學生帳號 <b>${esc(user.email)}</b> 登入，學習進度都還在，不需要重新登入。老師後台只開放給家教班老師。</p><div class="actions" style="justify-content:flex-start"><a class="btn" href="/">回到我的學習頁 →</a></div><p class="note">如果你是老師、想換成老師帳號，請先按右上角「登出」，再到 <a href="/admin">老師後台登入</a>。</p></section></main>${footer()}</body></html>`;
}

export function adminPage(user: User) {
  return `${head('老師後台 · ACE THE IELTS 家教班單字', `<link rel="stylesheet" href="/admin.css?v=${V}">`)}<body>${header(user).replace('<span id="sync" class="badge">正在讀取雲端進度…</span>', '<span class="badge">老師後台</span>').replace('<a href="/admin" class="account-link">切換到老師後台</a>', '<a href="/" class="account-link">切換到學生畫面</a>')}<main id="admin" class="admin-main"><h1>老師後台</h1><p class="muted">載入中…</p></main>${footer()}<script src="/admin.js?v=${V}" defer></script></body></html>`;
}
