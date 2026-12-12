import { HttpError, type User } from './types';
import { PLACEMENT_VERSION, placementQuestions, publicQuestions, scorePlacement } from './placement-questions';

function result(row: any) {
  return row ? { id: row.id, completedAt: row.completed_at, ...scorePlacement(JSON.parse(row.answers)) } : null;
}

export async function placementSummary(db: D1Database, userId: string) {
  const row = await db
    .prepare('SELECT id,answers,completed_at FROM placement_runs WHERE user_id=? AND completed_at IS NOT NULL AND version=? ORDER BY completed_at DESC,rowid DESC LIMIT 1')
    .bind(userId, PLACEMENT_VERSION)
    .first<any>();
  if (!row) return null;
  const s = result(row)!;
  return { id: s.id, completedAt: s.completedAt, score: s.score, total: s.total, categories: s.categories, masteredWords: s.masteredWords, focusWords: s.focusWords };
}

export async function placementState(db: D1Database, user: User) {
  const [active, last] = await Promise.all([
    db.prepare('SELECT * FROM placement_runs WHERE user_id=? AND version=? AND completed_at IS NULL ORDER BY created_at DESC,rowid DESC LIMIT 1').bind(user.id, PLACEMENT_VERSION).first<any>(),
    db.prepare('SELECT * FROM placement_runs WHERE user_id=? AND version=? AND completed_at IS NOT NULL ORDER BY completed_at DESC,rowid DESC LIMIT 1').bind(user.id, PLACEMENT_VERSION).first<any>(),
  ]);
  return {
    questions: publicQuestions(),
    active: active ? { id: active.id, answers: JSON.parse(active.answers), createdAt: active.created_at } : null,
    last: result(last),
  };
}

async function ownRun(db: D1Database, user: User, id: unknown) {
  if (typeof id !== 'string') throw new HttpError(400, '請先開始測驗。');
  const run = await db.prepare('SELECT * FROM placement_runs WHERE id=? AND user_id=? AND version=?').bind(id, user.id, PLACEMENT_VERSION).first<any>();
  if (!run) throw new HttpError(404, '找不到這份測驗。');
  return run;
}

export async function placementAction(db: D1Database, user: User, body: any) {
  if (body.op === 'start') {
    const state = await placementState(db, user);
    if (state.active) return state;
    await db
      .prepare('INSERT INTO placement_runs (id,user_id,version,answers,created_at) VALUES (?,?,?,?,?)')
      .bind(crypto.randomUUID(), user.id, PLACEMENT_VERSION, '{}', new Date().toISOString())
      .run();
    return placementState(db, user);
  }
  if (body.op === 'answer') {
    const run = await ownRun(db, user, body.runId);
    if (run.completed_at) throw new HttpError(409, '這份測驗已完成，請重新開始一份。');
    const q = placementQuestions.find((q) => q.id === body.questionId);
    if (!q) throw new HttpError(400, '無效的題目。');
    if (typeof body.answer !== 'string' || !body.answer.trim() || body.answer.length > 200) throw new HttpError(400, '請輸入或選擇答案。');
    const answer = body.answer.trim();
    if (q.options && !q.options.includes(answer)) throw new HttpError(400, '請從選項中作答。');
    const updated = await db
      .prepare('UPDATE placement_runs SET answers=json_set(answers, ?, ?) WHERE id=? AND user_id=? AND completed_at IS NULL')
      .bind('$.' + q.id, answer, run.id, user.id)
      .run();
    if (!updated.meta.changes) throw new HttpError(409, '這份測驗已完成，請重新載入。');
    return { saved: true };
  }
  if (body.op === 'complete') {
    const run = await ownRun(db, user, body.runId);
    if (run.completed_at) return { result: result(run) };
    const answers = JSON.parse(run.answers);
    if (!placementQuestions.every((q) => typeof answers[q.id] === 'string' && answers[q.id].trim())) throw new HttpError(400, '請先完成全部 20 題，再查看結果。');
    const completedAt = new Date().toISOString();
    const updated = await db
      .prepare('UPDATE placement_runs SET completed_at=? WHERE id=? AND user_id=? AND answers=? AND completed_at IS NULL')
      .bind(completedAt, run.id, user.id, run.answers)
      .run();
    if (!updated.meta.changes) throw new HttpError(409, '答案剛更新，請再按一次完成測驗。');
    return { result: result({ ...run, completed_at: completedAt }) };
  }
  throw new HttpError(400, '無效的測驗操作。');
}
