// 帳號綁定官網會員編號的單元測試：用 node:sqlite 跑真的 migration，模擬 D1，不連雲端。
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { upsertLoginUser, bindCustomerId } from '../src/accounts.ts';

const sqlite = new DatabaseSync(':memory:');
const dir = new URL('../migrations/', import.meta.url);
for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync(new URL(f, dir), 'utf8'));

// 最小的 D1 介面：prepare().bind().first()/all()/run()
const db = {
  prepare(sql) {
    const make = (args) => ({
      bind: (...a) => make(a),
      first: async () => sqlite.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
      run: async () => { const r = sqlite.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
    });
    return make([]);
  },
};
const zenbu = (customerId) => ({ allowed: true, role: 'student', source: 'zenbu', until: null, customerId });
const allow = { allowed: true, role: 'student', source: 'allowlist', until: null };
const teacher = { allowed: true, role: 'teacher', source: 'teacher', until: null };
const now = () => new Date().toISOString();
const count = (sql, ...a) => sqlite.prepare(sql).get(...a).n;

let n = 0;
async function t(name, fn) { await fn(); n++; console.log('  ✓', name); }

await t('購課學員第一次登入：建立帳號並綁定會員編號', async () => {
  const u = await upsertLoginUser(db, 'old@x.com', zenbu('C1'), now());
  assert.equal(u.email, 'old@x.com'); assert.equal(u.zenbu_customer_id, 'C1');
  sqlite.prepare("INSERT INTO attempts (id,user_id,day,word_id,kind,question_key,answer,correct,created_at) VALUES ('a1',?,'2026-12-31','0-0','vocab','0-0','x',1,'t')").run(u.id);
  sqlite.prepare("INSERT INTO cards (user_id,word_id,known,day,updated_at) VALUES (?,'0-1',1,'2026-12-31','t')").run(u.id);
});

await t('同一位學員在官網改 Email：新 Email 對到原本的帳號，學習紀錄還在', async () => {
  const before = sqlite.prepare("SELECT id FROM users WHERE zenbu_customer_id='C1'").get().id;
  const u = await upsertLoginUser(db, 'new@x.com', zenbu('C1'), now());
  assert.equal(u.id, before); assert.equal(u.email, 'new@x.com'); assert.equal(u.zenbu_customer_id, 'C1');
  assert.equal(count("SELECT COUNT(*) n FROM users WHERE email='old@x.com'"), 0);
  assert.equal(count('SELECT COUNT(*) n FROM attempts WHERE user_id=?', u.id), 1);
  assert.equal(count('SELECT COUNT(*) n FROM cards WHERE user_id=?', u.id), 1);
});

await t('再用同一個 Email 登入：還是同一個帳號，不重複建立', async () => {
  const id = sqlite.prepare("SELECT id FROM users WHERE zenbu_customer_id='C1'").get().id;
  assert.equal((await upsertLoginUser(db, 'new@x.com', zenbu('C1'), now())).id, id);
  assert.equal(count("SELECT COUNT(*) n FROM users WHERE zenbu_customer_id='C1'"), 1);
});

await t('白名單、老師帳號沒有會員編號：照舊用 Email', async () => {
  const a = await upsertLoginUser(db, 'allow@x.com', allow, now());
  assert.equal(a.zenbu_customer_id, null);
  assert.equal((await upsertLoginUser(db, 'allow@x.com', allow, now())).id, a.id);
  const tch = await upsertLoginUser(db, 'teacher@x.com', teacher, now());
  assert.equal(tch.role, 'teacher'); assert.equal(tch.zenbu_customer_id, null);
});

await t('新 Email 已經另有帳號：不自動合併，用 Email 那個帳號，會員編號留在原帳號', async () => {
  const d = await upsertLoginUser(db, 'd@x.com', zenbu('C2'), now());
  const b = await upsertLoginUser(db, 'b@x.com', allow, now());
  const u = await upsertLoginUser(db, 'b@x.com', zenbu('C2'), now());
  assert.equal(u.id, b.id); assert.equal(u.zenbu_customer_id, null);
  const dNow = sqlite.prepare('SELECT email,zenbu_customer_id FROM users WHERE id=?').get(d.id);
  assert.equal(dNow.email, 'd@x.com'); assert.equal(dNow.zenbu_customer_id, 'C2');
});

await t('白名單學員後來買課：同一個 Email 補上會員編號', async () => {
  const u = await upsertLoginUser(db, 'allow@x.com', zenbu('C3'), now());
  assert.equal(u.zenbu_customer_id, 'C3');
});

await t('資格重查補綁會員編號：舊帳號補上；已被別的帳號用掉就不綁', async () => {
  sqlite.prepare("INSERT INTO users (id,email,role,created_at) VALUES ('legacy','legacy@x.com','student','t')").run();
  await bindCustomerId(db, 'legacy', 'C2');
  assert.equal(sqlite.prepare("SELECT zenbu_customer_id c FROM users WHERE id='legacy'").get().c, null);
  await bindCustomerId(db, 'legacy', 'C9');
  assert.equal(sqlite.prepare("SELECT zenbu_customer_id c FROM users WHERE id='legacy'").get().c, 'C9');
  await bindCustomerId(db, 'legacy', 'C10');
  assert.equal(sqlite.prepare("SELECT zenbu_customer_id c FROM users WHERE id='legacy'").get().c, 'C9');
});

console.log(`Account binding tests passed: ${n}`);
