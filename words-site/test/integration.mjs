// 整合測試：用 wrangler dev（本機模擬 Worker + D1，資料放在暫存資料夾）跑完整流程。
// 不連任何雲端資源，也不寄信（DEV_SHOW_CODE=1 讓驗證碼直接回在回應裡）。
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const state = mkdtempSync(join(tmpdir(), 'words-it-'));
const port = 8900 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
const wrangler = join(root, 'node_modules', '.bin', 'wrangler');
const TEACHER = 'teacher@test.local', STUDENT = 'student@test.local', OTHER = 'other@test.local', STRANGER = 'stranger@test.local', TESTER = 'tester@test.local';
const PASS = 'it-passcode-' + Math.random().toString(36).slice(2);

const envFile = join(state, '.dev.vars');
writeFileSync(envFile, `DEV_SHOW_CODE=1\nTEACHER_EMAILS=${TEACHER}\nTEST_ACCOUNT_EMAILS=${TESTER}\nTEST_LOGIN_PASSCODE=${PASS}\n`);

const mig = spawnSync(wrangler, ['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state], { cwd: root, encoding: 'utf8', env: { ...process.env, CI: '1', WRANGLER_HIDE_BANNER: 'true' } });
if (mig.status !== 0) { console.error(mig.stdout, mig.stderr); process.exit(1); }

const dev = spawn(wrangler, ['dev', '--local', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', state, '--env-file', envFile, '--inspector-port', '0'], { cwd: root, env: { ...process.env, CI: '1', WRANGLER_HIDE_BANNER: 'true' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
dev.stdout.on('data', (d) => (log += d));
dev.stderr.on('data', (d) => (log += d));

async function waitReady() {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(base + '/login'); if (r.status === 200) return; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('wrangler dev did not start:\n' + log);
}

class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body, origin = base, headers = {} } = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (body !== undefined) { h['content-type'] = 'application/json'; if (origin) h.origin = origin; }
    const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const set = r.headers.get('set-cookie');
    if (set) { const v = set.split(';')[0]; this.cookie = v.endsWith('=') ? '' : v; }
    const type = r.headers.get('content-type') || '';
    const data = type.includes('json') ? await r.json() : await r.text();
    return { status: r.status, data, headers: r.headers };
  }
  async login(email) {
    const a = await this.req('/api/auth/request', { method: 'POST', body: { email } });
    assert.equal(a.status, 200, JSON.stringify(a.data));
    assert.ok(a.data.devCode, 'dev code returned for allowed email ' + email);
    const v = await this.req('/api/auth/verify', { method: 'POST', body: { email, code: a.data.devCode } });
    assert.equal(v.status, 200, JSON.stringify(v.data));
    assert.ok(this.cookie.startsWith('__Host-words_session='));
    return v.data;
  }
}

let passed = 0;
async function t(name, fn) { await fn(); passed++; console.log('  ✓', name); }

try {
  await waitReady();
  const teacher = new Client(), student = new Client(), other = new Client(), anon = new Client();

  await t('未登入：首頁導到登入頁、API 回 401', async () => {
    const r = await anon.req('/');
    assert.equal(r.status, 303); assert.equal(r.headers.get('location'), '/login');
    assert.equal((await anon.req('/api/bootstrap')).status, 401);
    const adm = await anon.req('/admin');
    assert.equal(adm.status, 200);
    assert.ok(adm.data.includes('老師後台登入') && adm.data.includes('id="emailForm"'), '未登入 /admin 顯示老師後台登入');
    assert.ok(adm.data.includes('學生請由這裡登入') && adm.data.includes('href="/login"'), '未登入 /admin 有學生登入連結');
  });

  await t('CSP 只多開 Google 字型兩個來源', async () => {
    const csp = (await anon.req('/login')).headers.get('content-security-policy');
    assert.match(csp, /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com;/);
    assert.match(csp, /font-src 'self' https:\/\/fonts\.gstatic\.com;/);
    assert.match(csp, /script-src 'self' 'unsafe-inline';/);
    assert.match(csp, /connect-src 'self';/);
    assert.match(csp, /img-src 'self' data:;/);
  });

  await t('偽造 oai-authenticated-user-id 標頭沒有作用', async () => {
    const r = await anon.req('/api/bootstrap', { headers: { 'oai-authenticated-user-id': 'x', 'oai-authenticated-user-email': STUDENT } });
    assert.equal(r.status, 401);
  });

  await t('沒有資格的 Email：回應和成功一樣，但不會產生驗證碼', async () => {
    const r = await anon.req('/api/auth/request', { method: 'POST', body: { email: STRANGER } });
    assert.equal(r.status, 200); assert.equal(r.data.devCode, undefined);
    const v = await anon.req('/api/auth/verify', { method: 'POST', body: { email: STRANGER, code: '123456' } });
    assert.equal(v.status, 400); assert.equal(anon.cookie, '');
  });

  await t('跨站送出被擋', async () => {
    const r = await anon.req('/api/auth/request', { method: 'POST', body: { email: TEACHER }, origin: 'https://evil.example' });
    assert.equal(r.status, 403);
  });

  await t('老師用驗證碼登入、進後台', async () => {
    const v = await teacher.login(TEACHER);
    assert.equal(v.user.role, 'teacher'); assert.equal(v.next, '/admin');
    assert.equal((await teacher.req('/admin')).status, 200);
    // 老師也能用學生畫面（同一個帳號兩邊都能進），頁首有切換入口
    const home = await teacher.req('/');
    assert.equal(home.status, 200); assert.ok(home.data.includes('切換到老師後台'));
    const tb = await teacher.req('/api/bootstrap');
    assert.equal(tb.status, 200); assert.equal(tb.data.lesson.words.length, 20);
    assert.ok((await teacher.req('/admin')).data.includes('切換到學生畫面'));
    const s = await teacher.req('/api/admin/students');
    assert.equal(s.status, 200);
  });

  await t('老師把學生加進白名單', async () => {
    const r = await teacher.req('/api/admin/allowlist', { method: 'POST', body: { emails: `${STUDENT}\n${OTHER.toUpperCase()}`, note: 'IT' } });
    assert.equal(r.status, 200); assert.equal(r.data.added, 2);
    const l = await teacher.req('/api/admin/allowlist');
    assert.deepEqual(l.data.allowlist.map((a) => a.email).sort(), [OTHER, STUDENT]);
  });

  await t('驗證碼錯誤會被擋，用過的碼不能再用', async () => {
    const c = new Client();
    const a = await c.req('/api/auth/request', { method: 'POST', body: { email: STUDENT } });
    const wrong = a.data.devCode === '000000' ? '111111' : '000000';
    assert.equal((await c.req('/api/auth/verify', { method: 'POST', body: { email: STUDENT, code: wrong } })).status, 400);
    assert.equal((await c.req('/api/auth/verify', { method: 'POST', body: { email: STUDENT, code: a.data.devCode } })).status, 200);
    const again = new Client();
    assert.equal((await again.req('/api/auth/verify', { method: 'POST', body: { email: STUDENT, code: a.data.devCode } })).status, 400);
  });

  await t('學生登入、讀今日任務；學生不能進後台', async () => {
    const v = await student.login(STUDENT);
    assert.equal(v.user.role, 'student');
    const b = await student.req('/api/bootstrap');
    assert.equal(b.status, 200); assert.equal(b.data.plan.lesson, 0); assert.equal(b.data.lesson.words.length, 20);
    assert.equal((await student.req('/api/admin/students')).status, 403);
    const sa = await student.req('/admin');
    assert.equal(sa.status, 403);
    assert.ok(sa.data.includes('這裡是老師後台') && sa.data.includes(STUDENT) && sa.data.includes('回到我的學習頁'), '學生開 /admin 看到說明頁');
    assert.ok(!sa.data.includes('id="emailForm"') && !sa.data.includes('請先登入'), '學生開 /admin 不顯示登入表單');
  });

  let attemptId;
  await t('作答記分、重送不重複記錄', async () => {
    const b = (await student.req('/api/bootstrap')).data;
    const w = b.lesson.words[0];
    attemptId = crypto.randomUUID();
    const r1 = await student.req('/api/attempt', { method: 'POST', body: { requestId: attemptId, kind: 'vocab', key: w.id, answer: w.meaning } });
    assert.equal(r1.status, 200); assert.equal(r1.data.correct, true);
    await student.req('/api/attempt', { method: 'POST', body: { requestId: attemptId, kind: 'vocab', key: w.id, answer: w.meaning } });
    const wrong = await student.req('/api/attempt', { method: 'POST', body: { requestId: crypto.randomUUID(), kind: 'family', key: '0:0', answer: 'nope' } });
    assert.equal(wrong.data.correct, false);
    const b2 = (await student.req('/api/bootstrap')).data;
    assert.equal(b2.daily.attempts, 2);
    assert.equal((await student.req('/api/card', { method: 'POST', body: { wordId: w.id, known: false } })).status, 200);
    assert.equal((await student.req('/api/profile', { method: 'POST', body: { nickname: '小明' } })).status, 200);
  });

  await t('不能跳到還沒開始的教材記分', async () => {
    const r = await student.req('/api/attempt', { method: 'POST', body: { requestId: crypto.randomUUID(), kind: 'vocab', key: '5-0', answer: 'x' } });
    assert.equal(r.status, 403);
  });

  await t('閱讀與入門測驗', async () => {
    const rd = await student.req('/api/reading');
    assert.equal(rd.status, 200); assert.ok(rd.data.articles.length >= 1);
    const ans = await student.req('/api/attempt', { method: 'POST', body: { requestId: crypto.randomUUID(), kind: 'reading', key: `${rd.data.id}:0:0`, answer: String(rd.data.articles[0].questions[0][2]) } });
    assert.equal(ans.data.correct, true);
    const st = await student.req('/api/placement', { method: 'POST', body: { op: 'start' } });
    assert.equal(st.status, 200);
    const run = st.data.active.id;
    for (const q of st.data.questions) {
      const r = await student.req('/api/placement', { method: 'POST', body: { op: 'answer', runId: run, questionId: q.id, answer: q.options ? q.options[0] : 'test' } });
      assert.equal(r.status, 200);
    }
    const done = await student.req('/api/placement', { method: 'POST', body: { op: 'complete', runId: run } });
    assert.equal(done.status, 200); assert.equal(done.data.result.total, 20);
  });

  await t('兩個學生資料隔離', async () => {
    await other.login(OTHER);
    const b = (await other.req('/api/bootstrap')).data;
    assert.equal(b.daily.attempts, 0); assert.equal(b.user.nickname, '');
    const rd = (await student.req('/api/reading')).data;
    const steal = await other.req('/api/attempt', { method: 'POST', body: { requestId: crypto.randomUUID(), kind: 'reading', key: `${rd.id}:0:0`, answer: '0' } });
    assert.equal(steal.status, 404);
  });

  await t('老師後台看得到學生進度與每次成績、CSV 匯出', async () => {
    const s = await teacher.req('/api/admin/students');
    const me = s.data.students.find((x) => x.email === STUDENT);
    assert.ok(me); assert.equal(me.nickname, '小明'); assert.equal(me.lessonsOpened, 1); assert.equal(me.placement.total, 20);
    const d = await teacher.req('/api/admin/student?id=' + me.id);
    assert.equal(d.status, 200);
    const vocab = d.data.scores.find((x) => x.kind === 'vocab');
    assert.equal(vocab.firstCorrect, 1); assert.equal(vocab.firstTotal, 1);
    assert.ok(d.data.weakWords.length >= 1);
    assert.equal(d.data.placements[0].score != null, true);
    const csv = await teacher.req('/api/admin/export.csv');
    assert.equal(csv.status, 200); assert.ok(String(csv.data).includes(STUDENT));
  });

  await t('移出白名單後，學生下一次請求就被登出', async () => {
    assert.equal((await teacher.req('/api/admin/allowlist/remove', { method: 'POST', body: { email: OTHER } })).status, 200);
    assert.equal((await other.req('/api/bootstrap')).status, 401);
  });

  await t('測試帳號用通行碼登入（需在白名單）', async () => {
    const c = new Client();
    const a = await c.req('/api/auth/request', { method: 'POST', body: { email: TESTER } });
    assert.equal(a.data.mode, 'passcode');
    assert.equal((await c.req('/api/auth/verify', { method: 'POST', body: { email: TESTER, code: 'wrong' } })).status, 400);
    assert.equal((await c.req('/api/auth/verify', { method: 'POST', body: { email: TESTER, code: PASS } })).status, 403, 'not allowlisted yet');
    await teacher.req('/api/admin/allowlist', { method: 'POST', body: { emails: TESTER } });
    assert.equal((await c.req('/api/auth/verify', { method: 'POST', body: { email: TESTER, code: PASS } })).status, 200);
  });

  await t('登出後 session 失效', async () => {
    const saved = student.cookie;
    const r = await student.req('/api/auth/logout', { method: 'POST', origin: base, headers: { origin: base } });
    assert.equal(r.status, 303);
    const c = new Client(); c.cookie = saved;
    assert.equal((await c.req('/api/bootstrap')).status, 401);
  });

  await t('同一 Email 一小時最多要 5 次驗證碼', async () => {
    const c = new Client();
    let last;
    for (let i = 0; i < 6; i++) last = await c.req('/api/auth/request', { method: 'POST', body: { email: TEACHER } });
    assert.equal(last.status, 429);
  });

  console.log(`Integration passed: ${passed} checks.`);
} catch (e) {
  console.error('FAILED:', e);
  console.error(log.slice(-3000));
  process.exitCode = 1;
} finally {
  dev.kill('SIGTERM');
  rmSync(state, { recursive: true, force: true });
}
