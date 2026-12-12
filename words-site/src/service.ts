import { HttpError, type User } from './types';
import { placementSummary } from './placement';
import { lessons, allWords, wordMap, taipeiDay, grade, buildReading } from './learning';

/**
 * 每日學習邏輯（從原版 lib/service.ts 移植，行為不變）：
 * 每個「有登入的台北日」開下一組 20 字，一天最多一組；28 組用完後只剩複習（lesson=-1）。
 * 所有查詢都用登入者的 users.id 過濾。
 */
export async function ensureStudent(db: D1Database, user: User) {
  const day = taipeiDay(), now = new Date().toISOString();
  await db.prepare('INSERT INTO students (user_id,nickname,started_day,created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO NOTHING').bind(user.id, '', day, now).run();
  let plan = await db.prepare('SELECT * FROM plans WHERE user_id=? AND day=?').bind(user.id, day).first<any>();
  if (!plan) {
    const prev = await db.prepare('SELECT MAX(lesson) AS latest FROM plans WHERE user_id=?').bind(user.id).first<any>();
    const next = (prev?.latest ?? -1) + 1;
    const lesson = next < lessons.length ? next : -1;
    await db.prepare('INSERT INTO plans (user_id,day,lesson,created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id,day) DO NOTHING').bind(user.id, day, lesson, now).run();
    plan = await db.prepare('SELECT * FROM plans WHERE user_id=? AND day=?').bind(user.id, day).first<any>();
  }
  // 教材之後若再往後加組，已學完的學生可以馬上接續。
  if (plan?.lesson === -1) {
    const previous = await db.prepare('SELECT MAX(lesson) AS latest FROM plans WHERE user_id=? AND lesson>=0').bind(user.id).first<any>();
    const next = (previous?.latest ?? -1) + 1;
    if (next < lessons.length) {
      await db.prepare('UPDATE plans SET lesson=? WHERE user_id=? AND day=? AND lesson=-1').bind(next, user.id, day).run();
      plan = await db.prepare('SELECT * FROM plans WHERE user_id=? AND day=?').bind(user.id, day).first<any>();
    }
  }
  return plan;
}

export async function dashboard(db: D1Database, user: User) {
  const plan = await ensureStudent(db, user), day = taipeiDay();
  const l = lessons[plan.lesson < 0 ? lessons.length - 1 : Math.min(plan.lesson, lessons.length - 1)];
  const [student, attempts, cards, history, oldPlan, placement] = await Promise.all([
    db.prepare('SELECT nickname,started_day FROM students WHERE user_id=?').bind(user.id).first<any>(),
    db.prepare('SELECT word_id,kind,question_key,correct,day,created_at FROM attempts WHERE user_id=? ORDER BY created_at,rowid').bind(user.id).all<any>(),
    db.prepare('SELECT word_id,known,day FROM cards WHERE user_id=?').bind(user.id).all<any>(),
    db.prepare("SELECT day,COUNT(*) AS total,SUM(CASE WHEN correct=0 THEN 1 ELSE 0 END) AS wrong_attempts,COUNT(DISTINCT CASE WHEN correct=0 AND kind IN ('vocab','family','synonym') THEN word_id END) AS wrong_words FROM attempts WHERE user_id=? GROUP BY day ORDER BY day DESC LIMIT 30").bind(user.id).all<any>(),
    db.prepare('SELECT lesson,day FROM plans WHERE user_id=? AND day<? AND lesson>=0 AND lesson<? ORDER BY day DESC LIMIT 1').bind(user.id, day, lessons.length).first<any>(),
    placementSummary(db, user.id),
  ]);
  const latest = new Map<string, any>();
  for (const a of attempts.results) if (a.kind !== 'reading') latest.set(`${a.word_id}:${a.kind}`, a);
  const weak = new Map<string, Set<string>>();
  for (const a of latest.values()) if (!a.correct) { if (!weak.has(a.word_id)) weak.set(a.word_id, new Set()); weak.get(a.word_id)!.add(a.kind); }
  for (const c of cards.results) if (!c.known) { if (!weak.has(c.word_id)) weak.set(c.word_id, new Set()); weak.get(c.word_id)!.add('card'); }
  const daily = attempts.results.filter((a) => a.day === day), byKey = new Map<string, boolean>();
  for (const a of daily) byKey.set(`${a.kind}:${a.question_key}`, !!a.correct);
  const focus = new Set(placement?.focusWords || []), mastered = new Set(placement?.masteredWords || []);
  const practiceWords = l.words.filter((w: any) => !mastered.has(w.id) || weak.has(w.id)).sort((a: any, b: any) => Number(focus.has(b.id)) - Number(focus.has(a.id)));
  return {
    curriculum: { lessonCount: lessons.length, wordCount: allWords.length },
    placement,
    practiceWords,
    user: { email: user.email, nickname: student?.nickname || '', startedDay: student?.started_day, role: user.role },
    day,
    plan: { lesson: plan.lesson, reviewOnly: plan.lesson < 0, title: l.title, english: l.english },
    lesson: l,
    seen: cards.results.filter((c) => l.words.some((w: any) => w.id === c.word_id)).map((c) => c.word_id),
    review: [...weak].map(([id, kinds]) => ({ ...wordMap.get(id), kinds: [...kinds] })).filter((w) => w.word),
    daily: {
      attempts: daily.length,
      wrongWords: new Set(daily.filter((a) => !a.correct && a.kind !== 'reading').map((a) => a.word_id)).size,
      wrongAttempts: daily.filter((a) => !a.correct).length,
      familyCorrect: l.questions.filter((_: any, i: number) => byKey.get(`family:${l.id}:${i}`)).length,
    },
    answers: Object.fromEntries(byKey),
    history: history.results,
    readingSource: oldPlan ? { lesson: oldPlan.lesson, day: oldPlan.day, preview: false } : { lesson: l.id, day, preview: true },
  };
}

async function ensureWordAllowed(db: D1Database, userId: string, wordId: string) {
  const w = wordMap.get(wordId);
  if (!w) throw new HttpError(400, '無效的單字。');
  const li = Number(wordId.split('-')[0]);
  const p = await db.prepare('SELECT 1 AS found FROM plans WHERE user_id=? AND lesson=? LIMIT 1').bind(userId, li).first();
  if (!p) throw new HttpError(403, '請先開始這一組教材。');
  return w;
}

export async function recordAttempt(db: D1Database, user: User, body: any) {
  await ensureStudent(db, user);
  if (!/^[0-9a-f-]{36}$/i.test(body.requestId || '')) throw new HttpError(400, '請重新送出答案。');
  let result: any;
  const { kind, key } = body, answer = String(body.answer ?? '').slice(0, 300);
  if (kind === 'reading') {
    const [rid, ai, qi] = String(key).split(':');
    const reading = await db.prepare('SELECT content FROM readings WHERE id=? AND user_id=?').bind(rid, user.id).first<any>();
    if (!reading) throw new HttpError(404, '請先開啟閱讀教材。');
    const data = JSON.parse(reading.content), q = data.articles[Number(ai)]?.questions[Number(qi)];
    if (!q) throw new HttpError(400, '無效的閱讀題目。');
    result = { wordId: '', correct: Number(answer) === q[2], expected: String.fromCharCode(65 + q[2]), explanation: q[3] };
  } else {
    try { result = grade(kind, String(key), answer); } catch (e) { throw new HttpError(400, (e as Error).message); }
    await ensureWordAllowed(db, user.id, result.wordId);
  }
  const id = user.id + ':' + body.requestId;
  await db
    .prepare('INSERT INTO attempts (id,user_id,day,word_id,kind,question_key,answer,correct,created_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
    .bind(id, user.id, taipeiDay(), result.wordId, kind, String(key), answer, result.correct ? 1 : 0, new Date().toISOString())
    .run();
  return result;
}

export async function recordCard(db: D1Database, user: User, body: any) {
  await ensureStudent(db, user);
  await ensureWordAllowed(db, user.id, String(body.wordId));
  if (typeof body.known !== 'boolean') throw new HttpError(400, '請選擇熟悉程度。');
  await db
    .prepare('INSERT INTO cards (user_id,word_id,known,day,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id,word_id) DO UPDATE SET known=excluded.known,day=excluded.day,updated_at=excluded.updated_at')
    .bind(user.id, body.wordId, body.known ? 1 : 0, taipeiDay(), new Date().toISOString())
    .run();
  return { saved: true };
}

export async function readingFor(db: D1Database, user: User) {
  const data = await dashboard(db, user), source = data.readingSource, day = taipeiDay();
  // 閱讀 id 不含 Email／帳號以外的資訊；查詢時一律再比對 user_id。
  const id = `${user.id}.${day}.${source.lesson}`;
  let row = await db.prepare('SELECT content FROM readings WHERE id=? AND user_id=?').bind(id, user.id).first<any>();
  if (!row) {
    const content = JSON.stringify(buildReading(source.lesson));
    await db.prepare('INSERT INTO readings (id,user_id,day,source_lesson,content,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(id, user.id, day, source.lesson, content, new Date().toISOString()).run();
    row = { content };
  }
  return { ...JSON.parse(row.content), id, preview: source.preview, sourceDay: source.day };
}

export async function profile(db: D1Database, user: User, body: any) {
  await ensureStudent(db, user);
  const nickname = String(body.nickname || '').trim();
  if (!nickname || nickname.length > 30) throw new HttpError(400, '請輸入 1～30 個字的學習暱稱。');
  await db.prepare('UPDATE students SET nickname=? WHERE user_id=?').bind(nickname, user.id).run();
  return { saved: true };
}

export async function familyFor(db: D1Database, user: User, lesson: number) {
  if (!Number.isInteger(lesson) || !lessons[lesson]) throw new HttpError(400, '找不到這組教材。');
  await ensureStudent(db, user);
  await ensureWordAllowed(db, user.id, `${lesson}-0`);
  return { id: lesson, questions: lessons[lesson].questions, families: lessons[lesson].families, synonyms: lessons[lesson].synonyms };
}
