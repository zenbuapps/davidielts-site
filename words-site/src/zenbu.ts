import type { Env } from './types';

/**
 * 所有帶 Zenbu token 的請求都必須經過這裡。
 *
 * 主人提供的 token 是後台全權限，所以程式層面再加一道白名單：
 * 只准打 ace-the-ielts.com 的兩支端點，其他網域、路徑、method 一律拒絕，token 不會送出去。
 *   GET  /v1/courses/admin/enrollments  查購課紀錄
 *   POST /v1/admin/email/send           寄登入驗證碼
 */
export const ZENBU_ORIGIN = 'https://ace-the-ielts.com';
const ALLOWED: ReadonlyArray<{ method: string; path: string }> = [
  { method: 'GET', path: '/v1/courses/admin/enrollments' },
  { method: 'POST', path: '/v1/admin/email/send' },
];

export class ZenbuEndpointBlocked extends Error {}

export function assertAllowedZenbuRequest(method: string, url: string) {
  const u = new URL(url);
  const m = method.toUpperCase();
  const ok = u.origin === ZENBU_ORIGIN && !u.username && !u.password && ALLOWED.some((a) => a.method === m && a.path === u.pathname);
  if (!ok) throw new ZenbuEndpointBlocked(`Zenbu request blocked: ${m} ${u.origin}${u.pathname}`);
}

/** 帶 token 呼叫 Zenbu；不在白名單內的請求直接丟例外、不送出。 */
export async function zenbuFetch(env: Env, method: 'GET' | 'POST', path: string, init: { query?: Record<string, string>; body?: unknown; headers?: Record<string, string> } = {}, fetcher: typeof fetch = fetch) {
  const token = env.ZENBU_API_TOKEN;
  if (!token) throw new Error('ZENBU_API_TOKEN is not set');
  const url = new URL(path, ZENBU_ORIGIN);
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
  assertAllowedZenbuRequest(method, url.toString());
  return fetcher(url.toString(), {
    method,
    redirect: 'manual', // 不跟隨轉址，避免 token 被帶到別的網址
    headers: {
      Accept: 'application/json',
      ...(init.body !== undefined ? { 'Content-Type': 'application/json', Origin: ZENBU_ORIGIN } : {}),
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
