import type { Env } from './types';

/**
 * 寄登入驗證碼。走 Zenbu Site 的交易信 API（POST /v1/admin/email/send），
 * 用 ace-the-ielts.com 已驗證的寄件網域寄出；token 要有 email:send 權限。
 * 沒設 token 時回 false，由呼叫端決定怎麼處理（正式環境會提示「寄信尚未設定」）。
 */
export async function sendLoginCode(env: Env, email: string, code: string, idempotencyKey: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const token = env.ZENBU_API_TOKEN;
  if (!token) return false;
  const origin = (env.ZENBU_SITE_ORIGIN || 'https://ace-the-ielts.com').replace(/\/$/, '');
  const name = env.MAIL_FROM_NAME || 'ACE IELTS 單字站';
  const html = `<div style="font-family:system-ui,-apple-system,'PingFang TC','Noto Sans TC',sans-serif;font-size:16px;line-height:1.7;color:#1f2937">
<p>你好，</p>
<p>你的${name}登入驗證碼是：</p>
<p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:16px 0">${code}</p>
<p>驗證碼 10 分鐘內有效。如果不是你本人要登入，可以直接忽略這封信。</p>
</div>`;
  const res = await fetcher(`${origin}/v1/admin/email/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: origin,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ to: email, subject: `${name}登入驗證碼 ${code}`, html, text: `你的${name}登入驗證碼是 ${code}，10 分鐘內有效。` }),
  });
  if (!res.ok) throw new Error(`Zenbu email send failed: HTTP ${res.status}`);
  return true;
}
