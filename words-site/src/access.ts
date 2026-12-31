import type { Env, Role } from './types';
import { zenbuFetch } from './zenbu.ts';

/**
 * 「誰可以進站」的判斷，做成可替換的提供者（provider）。
 *
 * 依序檢查：老師名單 → 手動白名單 → Zenbu Site 購課紀錄（有設 ZENBU_API_TOKEN 才啟用）。
 * 任一個說可以就放行。之後要換成別的會員系統，只要新增一個 AccessProvider。
 */
export interface AccessDecision {
  allowed: boolean;
  role: Role;
  /** teacher / allowlist / zenbu */
  source?: string;
  /** 權限到期時間（ISO），null = 不限 */
  until?: string | null;
  /** Zenbu 會員編號（只有從購課紀錄放行時才有），用來在學員改 Email 後找回同一個帳號。 */
  customerId?: string | null;
  /** 有某個來源查詢失敗（例如 Zenbu 暫時連不上），結果可能不準。 */
  error?: boolean;
}

export interface AccessProvider {
  name: string;
  check(email: string): Promise<AccessDecision | null>;
}

export function normaliseEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function listFromEnv(value: string | undefined): string[] {
  return (value || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isTeacherEmail(env: Env, email: string) {
  return listFromEnv(env.TEACHER_EMAILS).includes(email);
}

class TeacherProvider implements AccessProvider {
  name = 'teacher';
  env: Env;
  constructor(env: Env) {
    this.env = env;
  }
  async check(email: string) {
    return isTeacherEmail(this.env, email) ? { allowed: true, role: 'teacher' as Role, source: 'teacher', until: null } : null;
  }
}

class AllowlistProvider implements AccessProvider {
  name = 'allowlist';
  db: D1Database;
  constructor(db: D1Database) {
    this.db = db;
  }
  async check(email: string) {
    const row = await this.db.prepare('SELECT expires_at FROM allowlist WHERE email=?').bind(email).first<any>();
    if (!row) return null;
    if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return null;
    return { allowed: true, role: 'student' as Role, source: 'allowlist', until: row.expires_at ?? null };
  }
}

/**
 * Zenbu Site 購課紀錄：用權限只有 courses:read 的後台 API token 查
 * GET /v1/courses/admin/enrollments?courseId=…&status=active&search=<email>
 * 搜尋是模糊比對，所以回來後一定要再逐筆比對 Email 完全相同，並確認未到期、已開通。
 */
export class ZenbuEnrollmentProvider implements AccessProvider {
  name = 'zenbu';
  env: Env;
  fetcher: typeof fetch;
  constructor(env: Env, fetcher: typeof fetch = fetch) {
    this.env = env;
    this.fetcher = fetcher;
  }

  async check(email: string): Promise<AccessDecision | null> {
    if (!this.env.ZENBU_API_TOKEN) return null;
    const now = Date.now();
    let best: AccessDecision | null = null;
    for (const courseId of listFromEnv(this.env.ZENBU_COURSE_IDS)) {
      const res = await zenbuFetch(this.env, 'GET', '/v1/courses/admin/enrollments', { query: { courseId, status: 'active', limit: '50', search: email } }, this.fetcher);
      if (!res.ok) throw new Error(`Zenbu enrollment lookup failed: HTTP ${res.status}`);
      const body: any = await res.json();
      for (const row of body?.data ?? []) {
        const e = row?.enrollment, c = row?.customer;
        if (!e || !c || String(c.email || '').trim().toLowerCase() !== email) continue;
        if (e.courseId !== courseId || e.status !== 'active') continue;
        if (e.activateAt && Date.parse(e.activateAt) > now) continue;
        if (e.expiresAt && Date.parse(e.expiresAt) <= now) continue;
        const until = e.expiresAt ?? null;
        const customerId = String(c.id || e.customerId || '') || null;
        if (!best || (best.until && (!until || until > best.until))) best = { allowed: true, role: 'student', source: 'zenbu', until, customerId };
      }
    }
    return best;
  }
}

export function accessProviders(env: Env): AccessProvider[] {
  return [new TeacherProvider(env), new AllowlistProvider(env.DB), new ZenbuEnrollmentProvider(env)];
}

export async function checkAccess(env: Env, email: string, providers = accessProviders(env)): Promise<AccessDecision> {
  let error = false;
  for (const p of providers) {
    try {
      const d = await p.check(email);
      if (d?.allowed) return d;
    } catch (e) {
      // 一個來源掛掉不影響其他來源；記錄但不洩漏細節給使用者。
      error = true;
      console.error(`access provider ${p.name} failed:`, (e as Error).message);
    }
  }
  return { allowed: false, role: 'student', error };
}
