import type { AccessDecision } from './access.ts';

/**
 * 登入時決定要用哪個單字站帳號（users 列）。
 *
 * - 有 Zenbu 會員編號（customerId，從購課紀錄來）：先用會員編號找帳號。
 *   找到了但 Email 不同 → 學員在官網改了 Email，把這個帳號的 Email 改成新的，學習紀錄（都掛在 users.id 上）就接得上。
 *   如果新 Email 已經另外有一個帳號（例如之前用白名單登入過），兩個帳號不自動合併，照舊用 Email 那個，並記錄警告。
 * - 沒有會員編號（老師名單、手動白名單）：照舊用 Email 找或建立帳號。
 */
export async function upsertLoginUser(db: D1Database, email: string, access: AccessDecision, now: string) {
  const customerId = access.customerId || null;
  let bindCustomer = customerId;
  if (customerId) {
    const byCustomer = await db.prepare('SELECT id,email FROM users WHERE zenbu_customer_id=?').bind(customerId).first<any>();
    if (byCustomer && byCustomer.email !== email) {
      const clash = await db.prepare('SELECT id FROM users WHERE email=?').bind(email).first<any>();
      if (!clash) {
        await db.prepare('UPDATE users SET email=? WHERE id=?').bind(email, byCustomer.id).run();
      } else {
        console.warn('zenbu customer already bound to another account; keeping the email account unmerged');
        bindCustomer = null;
      }
    }
  }
  await db
    .prepare(
      `INSERT INTO users (id,email,role,access_source,access_until,access_checked_at,created_at,last_login_at,zenbu_customer_id) VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(email) DO UPDATE SET role=excluded.role,access_source=excluded.access_source,access_until=excluded.access_until,access_checked_at=excluded.access_checked_at,last_login_at=excluded.last_login_at,
         zenbu_customer_id=COALESCE(users.zenbu_customer_id,excluded.zenbu_customer_id)`,
    )
    .bind(crypto.randomUUID(), email, access.role, access.source ?? null, access.until ?? null, now, now, now, bindCustomer)
    .run();
  return db.prepare('SELECT id,email,role,zenbu_customer_id FROM users WHERE email=?').bind(email).first<any>();
}

/** 資格重查時補上會員編號（舊帳號在綁定功能上線前就登入過）。已被別的帳號用掉就不綁。 */
export async function bindCustomerId(db: D1Database, userId: string, customerId: string | null | undefined) {
  if (!customerId) return;
  await db
    .prepare('UPDATE users SET zenbu_customer_id=? WHERE id=? AND zenbu_customer_id IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE zenbu_customer_id=?)')
    .bind(customerId, userId, customerId)
    .run();
}
