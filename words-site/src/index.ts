import { HttpError, type Env, type User } from './types';
import { currentUser, requestCode, verifyCode, sessionCookie, clearSessionCookie, logout, type AuthDeps } from './auth';
import { dashboard, recordAttempt, recordCard, readingFor, profile, familyFor } from './service';
import { placementState, placementAction } from './placement';
import { listStudents, studentDetail, listAllowlist, addAllowlist, removeAllowlist, exportCsv } from './admin';
import { appPage, loginPage, adminPage, adminLoginPage, adminForbiddenPage } from './html';

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000',
  // 原版前端用 inline onclick，所以 script-src 需要 'unsafe-inline'。
  // 外部來源只開 Google 字型（style.css @import 的 fonts.googleapis.com 樣式表、fonts.gstatic.com 字型檔），其餘一律只允許同源。
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const NO_CACHE = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

function json(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...NO_CACHE, ...SECURITY_HEADERS, ...extra } });
}
function html(body: string, status = 200, extra: Record<string, string> = {}) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...NO_CACHE, ...SECURITY_HEADERS, ...extra } });
}
function redirect(location: string, extra: Record<string, string> = {}) {
  return new Response(null, { status: 303, headers: { Location: location, ...NO_CACHE, ...SECURITY_HEADERS, ...extra } });
}

function fail(e: unknown) {
  const status = e instanceof HttpError ? e.status : 500;
  if (status === 500) console.error('API failed:', (e as Error)?.message);
  return json({ error: status === 500 ? '雲端儲存暫時無法使用，請重試。' : (e as Error).message }, status);
}

/** 寫入一律檢查來源網域，並限定 JSON、4KB 以內。 */
async function readJsonBody(request: Request, url: URL) {
  const origin = request.headers.get('origin');
  if (!origin || origin !== url.origin) throw new HttpError(403, '請從網站內送出。');
  if (!request.headers.get('content-type')?.includes('application/json')) throw new HttpError(415, '請以正確格式送出。');
  const text = await request.text();
  if (text.length > 8192) throw new HttpError(413, '內容過長。');
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new HttpError(400, '格式不正確。');
  }
}

export async function handle(request: Request, env: Env, deps: AuthDeps = {}): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  try {
    // ── 登入 ──
    if (path === '/api/auth/request' && method === 'POST') return json(await requestCode(env, request, await readJsonBody(request, url), deps));
    if (path === '/api/auth/verify' && method === 'POST') {
      const r = await verifyCode(env, request, await readJsonBody(request, url), deps);
      return json({ ok: true, user: r.user, next: r.user.role === 'teacher' ? '/admin' : '/' }, 200, { 'Set-Cookie': sessionCookie(r.token) });
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      // 登出用一般表單送出（同源），檢查 Origin 防跨站強制登出。
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) throw new HttpError(403, '請從網站內登出。');
      await logout(env, request);
      return redirect('/login', { 'Set-Cookie': clearSessionCookie() });
    }

    const user = await currentUser(env, request, deps);

    // ── 頁面 ──
    if (method === 'GET' && (path === '/login' || path === '/login/')) return user ? redirect(user.role === 'teacher' ? '/admin' : '/') : html(loginPage());
    if (method === 'GET' && path === '/') return user ? html(appPage(user)) : redirect('/login');
    if (method === 'GET' && (path === '/admin' || path === '/admin/')) {
      // 未登入：老師後台專用的登入頁（同一套驗證碼登入），並提供學生登入的連結。
      if (!user) return html(adminLoginPage());
      // 已登入的學生：說明這裡是老師後台，提供回學習頁與登出，不顯示登入表單。
      if (user.role !== 'teacher') return html(adminForbiddenPage(user), 403);
      return html(adminPage(user));
    }

    if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);

    // ── 學習 API ──
    if (!user) throw new HttpError(401, '請先登入，再開始學習。');
    if (path.startsWith('/api/admin/')) return await adminApi(request, env, user, url, path, method);

    const action = path.slice('/api/'.length);
    if (method === 'GET') {
      if (action === 'placement') return json(await placementState(env.DB, user));
      if (action === 'bootstrap') return json(await dashboard(env.DB, user));
      if (action === 'family') return json(await familyFor(env.DB, user, Number(url.searchParams.get('lesson'))));
      if (action === 'reading') return json(await readingFor(env.DB, user));
      if (action === 'me') return json({ email: user.email, role: user.role });
      throw new HttpError(404, '找不到這個功能。');
    }
    if (method === 'POST') {
      const body = await readJsonBody(request, url);
      if (action === 'placement') return json(await placementAction(env.DB, user, body));
      if (action === 'attempt') return json(await recordAttempt(env.DB, user, body));
      if (action === 'card') return json(await recordCard(env.DB, user, body));
      if (action === 'profile') return json(await profile(env.DB, user, body));
      throw new HttpError(404, '找不到這個功能。');
    }
    throw new HttpError(405, '不支援這個操作。');
  } catch (e) {
    return fail(e);
  }
}

async function adminApi(request: Request, env: Env, user: User, url: URL, path: string, method: string) {
  if (user.role !== 'teacher') throw new HttpError(403, '只有老師帳號可以使用後台。');
  const action = path.slice('/api/admin/'.length);
  if (method === 'GET') {
    if (action === 'students') return json(await listStudents(env));
    if (action === 'student') return json(await studentDetail(env, String(url.searchParams.get('id') || '')));
    if (action === 'allowlist') return json(await listAllowlist(env));
    if (action === 'export.csv') {
      return new Response(await exportCsv(env), {
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="words-students-${new Date().toISOString().slice(0, 10)}.csv"`, ...NO_CACHE, ...SECURITY_HEADERS },
      });
    }
  }
  if (method === 'POST') {
    const body = await readJsonBody(request, url);
    if (action === 'allowlist') return json(await addAllowlist(env, user, body));
    if (action === 'allowlist/remove') return json(await removeAllowlist(env, body));
  }
  throw new HttpError(404, '找不到這個功能。');
}

export default {
  fetch(request: Request, env: Env) {
    return handle(request, env);
  },
} satisfies ExportedHandler<Env>;
