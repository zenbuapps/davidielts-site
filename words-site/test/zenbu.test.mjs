// Zenbu 購課查詢與寄信的單元測試：用假的 fetch，不連線、不寄信。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ZenbuEnrollmentProvider, isTeacherEmail, normaliseEmail, listFromEnv } from '../src/access.ts';
import { sendLoginCode } from '../src/mail.ts';
import { assertAllowedZenbuRequest, zenbuFetch } from '../src/zenbu.ts';

const AT = 'e346098f-5863-4f9c-a278-2b02a1381555', GT = 'da2629c0-849a-431c-879e-400ab960c431';
const env = { ZENBU_API_TOKEN: 'fake-token', ZENBU_COURSE_IDS: `${AT},${GT}` };
const future = new Date(Date.now() + 86400e3).toISOString(), past = new Date(Date.now() - 86400e3).toISOString();
const row = (courseId, email, extra = {}) => ({ enrollment: { courseId, status: 'active', expiresAt: future, activateAt: null, customerId: 'cust-' + email, ...extra }, customer: { id: 'cust-' + email, email } });

function fakeFetch(byCourse, calls = []) {
  return async (url, init) => {
    calls.push({ url: String(url), init });
    const u = new URL(url);
    return new Response(JSON.stringify({ data: byCourse[u.searchParams.get('courseId')] ?? [] }), { status: 200 });
  };
}

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };

await t('AT 家教班有效報名 → 放行，帶到期日；查詢帶 token、status=active、search=email', async () => {
  const calls = [];
  const p = new ZenbuEnrollmentProvider(env, fakeFetch({ [AT]: [row(AT, 'A@x.com')] }, calls));
  const d = await p.check('a@x.com');
  assert.equal(d.allowed, true); assert.equal(d.source, 'zenbu'); assert.equal(d.until, future);
  assert.equal(d.customerId, 'cust-A@x.com', '帶回官網會員編號');
  assert.equal(calls.length, 2);
  const u = new URL(calls[0].url);
  assert.equal(u.pathname, '/v1/courses/admin/enrollments');
  assert.equal(u.searchParams.get('status'), 'active'); assert.equal(u.searchParams.get('search'), 'a@x.com');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer fake-token');
  assert.equal(calls[0].init.method, 'GET'); assert.equal(calls[0].init.redirect, 'manual');
});
await t('模糊搜尋撈到別人（Email 不完全相同）→ 不放行', async () => {
  const p = new ZenbuEnrollmentProvider(env, fakeFetch({ [AT]: [row(AT, 'xa@x.com'), row(AT, 'a@x.com.tw')] }));
  assert.equal(await p.check('a@x.com'), null);
});
await t('已過期、尚未開通、狀態非 active、別門課 → 不放行', async () => {
  const p = new ZenbuEnrollmentProvider(env, fakeFetch({ [AT]: [row(AT, 'a@x.com', { expiresAt: past }), row(AT, 'a@x.com', { activateAt: future }), row(AT, 'a@x.com', { status: 'refunded' }), row(GT, 'a@x.com')] }));
  assert.equal(await p.check('a@x.com'), null);
});
await t('GT 家教班永久（expiresAt null）→ 放行、不限期', async () => {
  const p = new ZenbuEnrollmentProvider(env, fakeFetch({ [GT]: [row(GT, 'a@x.com', { expiresAt: null })] }));
  const d = await p.check('a@x.com'); assert.equal(d.allowed, true); assert.equal(d.until, null);
});
await t('沒設 token → 不查詢', async () => {
  let called = false;
  const p = new ZenbuEnrollmentProvider({ ...env, ZENBU_API_TOKEN: '' }, async () => { called = true; });
  assert.equal(await p.check('a@x.com'), null); assert.equal(called, false);
});
await t('Zenbu 回錯誤 → 丟出例外（由上層記錄後當作沒資格）', async () => {
  const p = new ZenbuEnrollmentProvider(env, async () => new Response('no', { status: 403 }));
  await assert.rejects(() => p.check('a@x.com'));
});
await t('寄驗證碼：打 /v1/admin/email/send，帶 Idempotency-Key，驗證碼只在內文、不在主旨', async () => {
  const calls = [];
  const ok = await sendLoginCode(env, 'a@x.com', '123456', 'idem-1', async (url, init) => { calls.push({ url, init }); return new Response('{}', { status: 200 }); });
  assert.equal(ok, true);
  assert.equal(calls[0].url, 'https://ace-the-ielts.com/v1/admin/email/send');
  assert.equal(calls[0].init.headers['Idempotency-Key'], 'idem-1');
  const body = JSON.parse(calls[0].init.body); assert.equal(body.to, 'a@x.com'); assert.ok(body.html.includes('123456'));
  assert.ok(!body.subject.includes('123456'), '主旨不可含驗證碼'); assert.equal(body.subject, 'ACE IELTS 單字站登入驗證碼'); assert.ok(body.text.includes('123456'));
  assert.equal(await sendLoginCode({ ...env, ZENBU_API_TOKEN: '' }, 'a@x.com', '1', 'k'), false);
});
await t('token 白名單：只准兩支端點，其他網域／路徑／method 一律擋下且不送出', async () => {
  assertAllowedZenbuRequest('GET', 'https://ace-the-ielts.com/v1/courses/admin/enrollments?x=1');
  assertAllowedZenbuRequest('POST', 'https://ace-the-ielts.com/v1/admin/email/send');
  for (const [m, u] of [
    ['POST', 'https://ace-the-ielts.com/v1/courses/admin/enrollments'],
    ['GET', 'https://ace-the-ielts.com/v1/admin/email/send'],
    ['GET', 'https://ace-the-ielts.com/v1/admin/media'],
    ['DELETE', 'https://ace-the-ielts.com/v1/courses/admin/enrollments'],
    ['GET', 'https://ace-the-ielts.com/v1/courses/admin/enrollments/123'],
    ['GET', 'https://ace-the-ielts.com/v1/courses/admin/../admin/enrollments-x'],
    ['GET', 'https://evil.example/v1/courses/admin/enrollments'],
    ['GET', 'http://ace-the-ielts.com/v1/courses/admin/enrollments'],
    ['GET', 'https://ace-the-ielts.com.evil.example/v1/courses/admin/enrollments'],
  ]) assert.throws(() => assertAllowedZenbuRequest(m, u), new RegExp('blocked'), `${m} ${u}`);
  let sent = false;
  await assert.rejects(() => zenbuFetch(env, 'GET', '/v1/admin/me/tokens', {}, async () => { sent = true; }));
  await assert.rejects(() => zenbuFetch(env, 'GET', 'https://evil.example/v1/courses/admin/enrollments', {}, async () => { sent = true; }));
  assert.equal(sent, false);
});
await t('正式設定：三位老師＋主人（不分大小寫）、沒有測試通行碼帳號', async () => {
  const cfg = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  const vars = cfg.vars;
  for (const e of ['yayahsu5@gmail.com', 'YayaHsu5@Gmail.com', 'Youthwilldance@gmail.com', 'youthwilldance@gmail.com', 'pallas.pyw@gmail.com', ' PALLAS.PYW@GMAIL.COM ', 'hi@wpsite.pro', 'HI@WPSITE.PRO']) {
    assert.equal(isTeacherEmail(vars, normaliseEmail(e)), true, e);
  }
  for (const e of ['teacher-test@ace-the-ielts.com', 'student-test@ace-the-ielts.com', 'someone@gmail.com']) assert.equal(isTeacherEmail(vars, normaliseEmail(e)), false, e);
  assert.equal(listFromEnv(vars.TEACHER_EMAILS).length, 4);
  assert.deepEqual(listFromEnv(vars.TEST_ACCOUNT_EMAILS), []);
});
console.log(`Zenbu unit tests passed: ${n}`);
