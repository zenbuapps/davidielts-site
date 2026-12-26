import type { Env } from './types';
import { zenbuFetch } from './zenbu.ts';

/**
 * 寄登入驗證碼。走 Zenbu Site 的交易信 API（POST /v1/admin/email/send），
 * 用 ace-the-ielts.com 已驗證的寄件網域寄出；token 要有 email:send 權限。
 * 沒設 token 時回 false，由呼叫端決定怎麼處理（正式環境會提示「寄信尚未設定」）。
 */
export async function sendLoginCode(env: Env, email: string, code: string, idempotencyKey: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!env.ZENBU_API_TOKEN) return false;
  const name = env.MAIL_FROM_NAME || 'ACE IELTS 單字站';
  const html = `<div style="font-family:system-ui,-apple-system,'PingFang TC','Noto Sans TC',sans-serif;font-size:16px;line-height:1.7;color:#1f2937">
<p>你好，</p>
<p>你的${name}登入驗證碼是：</p>
<p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:16px 0">${code}</p>
<p>驗證碼 10 分鐘內有效。如果不是你本人要登入，可以直接忽略這封信。</p>
</div>`;
  const res = await zenbuFetch(env, 'POST', '/v1/admin/email/send', {
    headers: { 'Idempotency-Key': idempotencyKey },
    // 主旨不放驗證碼，避免在手機鎖定畫面／通知預覽被旁人看到；驗證碼只放在內文。
    body: { to: email, subject: `${name}登入驗證碼`, html, text: `你的${name}登入驗證碼是 ${code}，10 分鐘內有效。` },
  }, fetcher);
  if (!res.ok) throw new Error(`Zenbu email send failed: HTTP ${res.status}`);
  return true;
}
