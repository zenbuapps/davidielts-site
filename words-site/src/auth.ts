import { HttpError, type Env, type User } from './types';
import { checkAccess, isTeacherEmail, listFromEnv, normaliseEmail, type AccessProvider } from './access';
import { sendLoginCode } from './mail';

/**
 * 登入：Email 驗證碼（6 位數，10 分鐘有效）＋ HttpOnly session cookie。
 * 身分只來自我們自己簽發、存在 D1 的 session，不讀任何外部平台塞進來的標頭。
 */
export const SESSION_COOKIE = '__Host-words_session';
const CODE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ACCESS_RECHECK_MS = 12 * 60 * 60 * 1000;
const MAX_CODES_PER_EMAIL_PER_HOUR = 5;
const MAX_CODES_PER_IP_PER_HOUR = 20;
const MAX_ATTEMPTS_PER_CODE = 5;
const MAX_FAILURES_PER_EMAIL_PER_HOUR = 10;
const MAX_FAILURES_PER_IP_PER_HOUR = 30;

export interface AuthDeps {
  providers?: AccessProvider[];
  fetcher?: typeof fetch;
}

const enc = new TextEncoder();
async function sha256(value: string) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(value));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomToken(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function randomCode() {
  const a = crypto.getRandomValues(new Uint32Array(1));
  return String(a[0] % 1_000_000).padStart(6, '0');
}
function timingSafeEqual(a: string, b: string) {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
function hourAgo() {
  return new Date(Date.now() - 60 * 60 * 1000).toISOString();
}
export function clientIp(request: Request) {
  return request.headers.get('cf-connecting-ip') || '';
}

const GENERIC_SENT = '如果這個 Email 有家教班資格，驗證碼已經寄出，請到信箱收信（也看一下垃圾郵件）。';

async function tooManyFailures(db: D1Database, email: string, ip: string) {
  const since = hourAgo();
  const [byEmail, byIp] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS n FROM auth_failures WHERE email=? AND created_at>?').bind(email, since).first<any>(),
    ip ? db.prepare('SELECT COUNT(*) AS n FROM auth_failures WHERE ip=? AND created_at>?').bind(ip, since).first<any>() : Promise.resolve({ n: 0 }),
  ]);
  return (byEmail?.n ?? 0) >= MAX_FAILURES_PER_EMAIL_PER_HOUR || (byIp?.n ?? 0) >= MAX_FAILURES_PER_IP_PER_HOUR;
}
async function recordFailure(db: D1Database, email: string, ip: string) {
  await db.prepare('INSERT INTO auth_failures (email,ip,created_at) VALUES (?,?,?)').bind(email, ip || null, new Date().toISOString()).run();
}

export async function requestCode(env: Env, request: Request, body: any, deps: AuthDeps = {}) {
  const email = normaliseEmail(body?.email);
  if (!email) throw new HttpError(400, '請輸入正確的 Email。');
  const db = env.DB, ip = clientIp(request), since = hourAgo();

  // 測試帳號：不寄信，改用通行碼登入。
  if (isTestAccount(env, email)) return { sent: true, mode: 'passcode', message: '這是測試帳號，請輸入測試通行碼。' };

  const [byEmail, byIp] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS n FROM login_codes WHERE email=? AND created_at>?').bind(email, since).first<any>(),
    ip ? db.prepare('SELECT COUNT(*) AS n FROM login_codes WHERE ip=? AND created_at>?').bind(ip, since).first<any>() : Promise.resolve({ n: 0 }),
  ]);
  if ((byEmail?.n ?? 0) >= MAX_CODES_PER_EMAIL_PER_HOUR || (byIp?.n ?? 0) >= MAX_CODES_PER_IP_PER_HOUR) {
    throw new HttpError(429, '驗證碼要求太頻繁，請一小時後再試。');
  }

  const access = await checkAccess(env, email, deps.providers);
  if (!access.allowed) {
    // 不告訴對方「這個 Email 沒買課」，避免被拿來查誰是學生；回應和成功時一樣。
    return { sent: true, mode: 'code', message: GENERIC_SENT };
  }

  const id = crypto.randomUUID(), code = randomCode(), now = new Date();
  await db
    .prepare('INSERT INTO login_codes (id,email,code_hash,expires_at,ip,created_at) VALUES (?,?,?,?,?,?)')
    .bind(id, email, await sha256(`${id}:${code}`), new Date(now.getTime() + CODE_TTL_MS).toISOString(), ip || null, now.toISOString())
    .run();

  if (env.DEV_SHOW_CODE === '1') return { sent: true, mode: 'code', message: GENERIC_SENT, devCode: code };

  let sent = false;
  try {
    sent = await sendLoginCode(env, email, code, id, deps.fetcher);
  } catch (e) {
    console.error('login code email failed:', (e as Error).message);
    throw new HttpError(502, '驗證信暫時寄不出去，請稍後再試。');
  }
  if (!sent) throw new HttpError(503, '目前還不能寄驗證信，請先聯絡老師。');
  return { sent: true, mode: 'code', message: GENERIC_SENT };
}

function isTestAccount(env: Env, email: string) {
  return !!env.TEST_LOGIN_PASSCODE && listFromEnv(env.TEST_ACCOUNT_EMAILS).includes(email);
}

export async function verifyCode(env: Env, request: Request, body: any, deps: AuthDeps = {}) {
  const email = normaliseEmail(body?.email);
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  if (!email || !code || code.length > 64) throw new HttpError(400, '請輸入 Email 和驗證碼。');
  const db = env.DB, ip = clientIp(request);
  if (await tooManyFailures(db, email, ip)) throw new HttpError(429, '錯誤次數太多，請一小時後再試。');

  if (isTestAccount(env, email)) {
    if (!timingSafeEqual(code, env.TEST_LOGIN_PASSCODE!)) {
      await recordFailure(db, email, ip);
      throw new HttpError(400, '通行碼不正確。');
    }
  } else {
    if (!/^\d{6}$/.test(code)) throw new HttpError(400, '驗證碼是 6 位數字。');
    const row = await db
      .prepare('SELECT id,code_hash,attempts FROM login_codes WHERE email=? AND used_at IS NULL AND expires_at>? ORDER BY created_at DESC LIMIT 1')
      .bind(email, new Date().toISOString())
      .first<any>();
    if (!row || row.attempts >= MAX_ATTEMPTS_PER_CODE) {
      await recordFailure(db, email, ip);
      throw new HttpError(400, '驗證碼已失效，請重新取得。');
    }
    if (!timingSafeEqual(await sha256(`${row.id}:${code}`), row.code_hash)) {
      await db.prepare('UPDATE login_codes SET attempts=attempts+1 WHERE id=?').bind(row.id).run();
      await recordFailure(db, email, ip);
      throw new HttpError(400, '驗證碼不正確。');
    }
    const used = await db.prepare('UPDATE login_codes SET used_at=? WHERE id=? AND used_at IS NULL').bind(new Date().toISOString(), row.id).run();
    if (!used.meta.changes) throw new HttpError(400, '驗證碼已使用過，請重新取得。');
  }

  // 登入當下再確認一次資格（購課可能剛過期或被退款）。
  const access = await checkAccess(env, email, deps.providers);
  if (!access.allowed) throw new HttpError(403, '這個 Email 目前沒有家教班單字站的使用資格，請聯絡老師。');

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO users (id,email,role,access_source,access_until,access_checked_at,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(email) DO UPDATE SET role=excluded.role,access_source=excluded.access_source,access_until=excluded.access_until,access_checked_at=excluded.access_checked_at,last_login_at=excluded.last_login_at`,
    )
    .bind(crypto.randomUUID(), email, access.role, access.source ?? null, access.until ?? null, now, now, now)
    .run();
  const user = await db.prepare('SELECT id,email,role FROM users WHERE email=?').bind(email).first<any>();

  const token = randomToken();
  await db
    .prepare('INSERT INTO sessions (token_hash,user_id,created_at,expires_at,last_seen_at) VALUES (?,?,?,?,?)')
    .bind(await sha256(token), user.id, now, new Date(Date.now() + SESSION_TTL_MS).toISOString(), now)
    .run();
  return { token, user: { email: user.email, role: user.role } };
}

export function sessionCookie(token: string) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}`;
}
export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

function readCookie(request: Request, name: string) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

/** 讀 session cookie → 回傳登入者；沒登入或資格失效回 null。 */
export async function currentUser(env: Env, request: Request, deps: AuthDeps = {}): Promise<User | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || token.length > 128) return null;
  const db = env.DB, hash = await sha256(token), nowIso = new Date().toISOString();
  const row = await db
    .prepare('SELECT s.token_hash,s.expires_at,u.id,u.email,u.role,u.access_source,u.access_until,u.access_checked_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?')
    .bind(hash)
    .first<any>();
  if (!row || row.expires_at <= nowIso) return null;

  // 老師身分以設定檔為準，拿掉名單就立刻失效。
  const teacher = isTeacherEmail(env, row.email);
  let role: User['role'] = teacher ? 'teacher' : 'student';

  const stale = !row.access_checked_at || Date.now() - Date.parse(row.access_checked_at) > ACCESS_RECHECK_MS;
  const expired = row.access_until && Date.parse(row.access_until) <= Date.now();
  const demoted = row.role === 'teacher' && !teacher;
  if (stale || expired || demoted) {
    const access = await checkAccess(env, row.email, deps.providers);
    if (!access.allowed && access.error && !expired && !demoted) {
      // 查詢來源暫時故障（例如 Zenbu 連不上）：已登入且資格未到期的學生先照常使用，下次再查。
      return { id: row.id, email: row.email, role };
    }
    if (!access.allowed) {
      await db.prepare('DELETE FROM sessions WHERE user_id=?').bind(row.id).run();
      return null;
    }
    role = access.role;
    await db
      .prepare('UPDATE users SET role=?,access_source=?,access_until=?,access_checked_at=? WHERE id=?')
      .bind(access.role, access.source ?? null, access.until ?? null, nowIso, row.id)
      .run();
  }
  return { id: row.id, email: row.email, role };
}

export async function logout(env: Env, request: Request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token && token.length <= 128) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(token)).run();
}
