import { HttpError, type Env, type User } from './types';
import { normaliseEmail } from './access';
import { lessons, wordMap } from './learning';
import { PLACEMENT_VERSION, scorePlacement } from './placement-questions';

/** 老師後台 API。呼叫前 index.ts 已確認 user.role === 'teacher'。 */

const KIND_LABEL: Record<string, string> = { vocab: '單字選義', family: '詞性變化', synonym: '英文同義詞', reading: '閱讀理解' };

export async function listStudents(env: Env) {
  const db = env.DB;
  const [users, plans, attempts, cards, placements] = await Promise.all([
    db.prepare("SELECT u.id,u.email,u.role,u.access_source,u.access_until,u.created_at,u.last_login_at,s.nickname,s.started_day FROM users u LEFT JOIN students s ON s.user_id=u.id ORDER BY u.created_at").all<any>(),
    db.prepare('SELECT user_id,MAX(lesson) AS max_lesson,COUNT(*) AS days,MAX(day) AS last_day FROM plans WHERE lesson>=0 GROUP BY user_id').all<any>(),
    db.prepare("SELECT user_id,COUNT(*) AS total,SUM(correct) AS correct,MAX(day) AS last_day,COUNT(DISTINCT day) AS active_days FROM attempts GROUP BY user_id").all<any>(),
    db.prepare('SELECT user_id,COUNT(*) AS seen,SUM(CASE WHEN known=1 THEN 1 ELSE 0 END) AS known FROM cards GROUP BY user_id').all<any>(),
    db.prepare('SELECT user_id,answers,completed_at FROM placement_runs WHERE completed_at IS NOT NULL AND version=? ORDER BY completed_at').bind(PLACEMENT_VERSION).all<any>(),
  ]);
  const by = <T extends { user_id: string }>(rows: T[]) => new Map(rows.map((r) => [r.user_id, r]));
  const p = by(plans.results), a = by(attempts.results), c = by(cards.results);
  const lastPlacement = new Map<string, any>();
  for (const r of placements.results) lastPlacement.set(r.user_id, r);
  return {
    lessonCount: lessons.length,
    students: users.results.map((u) => {
      const pl = p.get(u.id), at = a.get(u.id), cd = c.get(u.id), pr = lastPlacement.get(u.id);
      const ps = pr ? scorePlacement(JSON.parse(pr.answers)) : null;
      return {
        id: u.id,
        email: u.email,
        role: u.role,
        nickname: u.nickname || '',
        accessSource: u.access_source,
        accessUntil: u.access_until,
        startedDay: u.started_day || null,
        lastLoginAt: u.last_login_at,
        lessonsOpened: pl ? Number(pl.max_lesson) + 1 : 0,
        studyDays: pl?.days ?? 0,
        lastActiveDay: [pl?.last_day, at?.last_day].filter(Boolean).sort().pop() || null,
        attempts: at?.total ?? 0,
        correct: at?.correct ?? 0,
        accuracy: at?.total ? Math.round((100 * (at.correct ?? 0)) / at.total) : null,
        cardsSeen: cd?.seen ?? 0,
        cardsKnown: cd?.known ?? 0,
        placement: ps ? { score: ps.score, total: ps.total, completedAt: pr.completed_at } : null,
      };
    }),
  };
}

export async function studentDetail(env: Env, id: string) {
  const db = env.DB;
  const u = await db.prepare('SELECT u.id,u.email,u.role,u.access_source,u.access_until,u.created_at,u.last_login_at,s.nickname,s.started_day FROM users u LEFT JOIN students s ON s.user_id=u.id WHERE u.id=?').bind(id).first<any>();
  if (!u) throw new HttpError(404, '找不到這位學生。');
  const [plans, attempts, cards, placements] = await Promise.all([
    db.prepare('SELECT day,lesson FROM plans WHERE user_id=? ORDER BY day DESC').bind(id).all<any>(),
    db.prepare('SELECT day,word_id,kind,question_key,answer,correct,created_at FROM attempts WHERE user_id=? ORDER BY created_at').bind(id).all<any>(),
    db.prepare('SELECT word_id,known,day FROM cards WHERE user_id=?').bind(id).all<any>(),
    db.prepare('SELECT id,answers,created_at,completed_at FROM placement_runs WHERE user_id=? AND version=? ORDER BY created_at DESC').bind(id, PLACEMENT_VERSION).all<any>(),
  ]);

  // 每天每種題型的成績（一次「測驗」= 某天某題型的作答，全部作答與第一次作答分開算）。
  const daily = new Map<string, any>();
  const firstTry = new Set<string>();
  for (const r of attempts.results) {
    const key = `${r.day}|${r.kind}`;
    if (!daily.has(key)) daily.set(key, { day: r.day, kind: r.kind, kindLabel: KIND_LABEL[r.kind] || r.kind, total: 0, correct: 0, firstTotal: 0, firstCorrect: 0 });
    const d = daily.get(key);
    d.total++;
    d.correct += r.correct ? 1 : 0;
    const qk = `${r.day}|${r.kind}|${r.question_key}`;
    if (!firstTry.has(qk)) {
      firstTry.add(qk);
      d.firstTotal++;
      d.firstCorrect += r.correct ? 1 : 0;
    }
  }
  const lessonByDay = new Map(plans.results.map((p) => [p.day, p.lesson]));

  // 目前仍答錯（最後一次作答是錯的）的字。
  const latest = new Map<string, any>();
  for (const r of attempts.results) if (r.kind !== 'reading') latest.set(`${r.word_id}:${r.kind}`, r);
  const weak = new Map<string, Set<string>>();
  for (const r of latest.values()) if (!r.correct) { if (!weak.has(r.word_id)) weak.set(r.word_id, new Set()); weak.get(r.word_id)!.add(KIND_LABEL[r.kind] || r.kind); }
  for (const c of cards.results) if (!c.known) { if (!weak.has(c.word_id)) weak.set(c.word_id, new Set()); weak.get(c.word_id)!.add('單字卡自評不熟'); }

  return {
    student: {
      id: u.id, email: u.email, role: u.role, nickname: u.nickname || '', accessSource: u.access_source, accessUntil: u.access_until,
      startedDay: u.started_day, createdAt: u.created_at, lastLoginAt: u.last_login_at,
    },
    plans: plans.results.map((p) => ({ day: p.day, lesson: p.lesson, title: p.lesson >= 0 ? `第 ${p.lesson + 1} 組 · ${lessons[p.lesson]?.title ?? ''}` : '複習日（教材已學完）' })),
    scores: [...daily.values()]
      .sort((a, b) => (a.day === b.day ? a.kind.localeCompare(b.kind) : b.day.localeCompare(a.day)))
      .map((d) => ({ ...d, lesson: lessonByDay.get(d.day) ?? null })),
    placements: placements.results.map((r) => {
      const s = scorePlacement(JSON.parse(r.answers));
      return { id: r.id, startedAt: r.created_at, completedAt: r.completed_at, score: r.completed_at ? s.score : null, total: s.total, categories: r.completed_at ? s.categories : null, answered: Object.keys(JSON.parse(r.answers)).length };
    }),
    weakWords: [...weak].map(([wid, kinds]) => {
      const w = wordMap.get(wid);
      return { id: wid, word: w?.word ?? wid, meaning: w?.meaning ?? '', kinds: [...kinds] };
    }),
    cards: { seen: cards.results.length, known: cards.results.filter((c) => c.known).length },
  };
}

export async function listAllowlist(env: Env) {
  const rows = await env.DB.prepare('SELECT email,note,expires_at,added_by,created_at FROM allowlist ORDER BY created_at DESC').all<any>();
  return { allowlist: rows.results };
}

export async function addAllowlist(env: Env, teacher: User, body: any) {
  const emails: string[] = (Array.isArray(body?.emails) ? body.emails : String(body?.emails ?? body?.email ?? '').split(/[\s,;]+/))
    .map((e: unknown) => normaliseEmail(e))
    .filter((e: string | null): e is string => !!e);
  if (!emails.length) throw new HttpError(400, '請輸入至少一個正確的 Email。');
  if (emails.length > 200) throw new HttpError(400, '一次最多 200 個 Email。');
  const note = String(body?.note ?? '').trim().slice(0, 100);
  let expires: string | null = null;
  if (body?.expiresAt) {
    const t = Date.parse(String(body.expiresAt));
    if (Number.isNaN(t)) throw new HttpError(400, '到期日格式不正確。');
    expires = new Date(t).toISOString();
  }
  const now = new Date().toISOString();
  await env.DB.batch(
    emails.map((e) =>
      env.DB.prepare('INSERT INTO allowlist (email,note,expires_at,added_by,created_at) VALUES (?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET note=excluded.note,expires_at=excluded.expires_at').bind(e, note, expires, teacher.email, now),
    ),
  );
  return { added: emails.length };
}

export async function removeAllowlist(env: Env, body: any) {
  const email = normaliseEmail(body?.email);
  if (!email) throw new HttpError(400, '請輸入正確的 Email。');
  await env.DB.prepare('DELETE FROM allowlist WHERE email=?').bind(email).run();
  // 讓已登入的人下次請求時重新檢查資格。
  await env.DB.prepare('UPDATE users SET access_checked_at=NULL WHERE email=?').bind(email).run();
  return { removed: true };
}

function csvCell(v: unknown) {
  const s = v == null ? '' : String(v);
  // 防 CSV 公式注入
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export async function exportCsv(env: Env) {
  const { students } = await listStudents(env);
  const header = ['Email', '暱稱', '身分', '資格來源', '資格到期', '開始日', '最後登入', '最後學習日', '已開組數', '學習天數', '作答次數', '答對次數', '正確率%', '單字卡看過', '單字卡熟悉', '入門測驗分數'];
  const lines = [header.join(',')];
  for (const s of students) {
    lines.push(
      [s.email, s.nickname, s.role === 'teacher' ? '老師' : '學生', s.accessSource, s.accessUntil, s.startedDay, s.lastLoginAt, s.lastActiveDay, s.lessonsOpened, s.studyDays, s.attempts, s.correct, s.accuracy, s.cardsSeen, s.cardsKnown, s.placement ? `${s.placement.score}/${s.placement.total}` : '']
        .map(csvCell)
        .join(','),
    );
  }
  return '﻿' + lines.join('\r\n');
}
