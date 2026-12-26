import curriculum from './curriculum.json';
export const lessons = curriculum as any[];
export const allWords = lessons.flatMap((l) => l.words);
export const wordMap = new Map<string, any>(allWords.map((w) => [w.id, w]));
export function taipeiDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function normalise(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}
export function grade(kind: string, key: string, answer: string) {
  if (kind === 'vocab') {
    const w = wordMap.get(key);
    if (!w) throw Error('找不到這個單字。');
    return { wordId: w.id, correct: normalise(answer) === normalise(w.meaning), expected: w.meaning, explanation: `${w.collocation} — ${w.example}` };
  }
  if (kind === 'synonym') {
    const [li, qi] = key.split(':').map(Number);
    const q = lessons[li]?.synonyms?.[qi];
    if (!q) throw Error('找不到這道題目。');
    return { wordId: q.wordId, correct: normalise(answer) === normalise(q.answer), expected: q.answer, explanation: q.explanation };
  }
  if (kind === 'family') {
    const [li, qi] = key.split(':').map(Number);
    const q = lessons[li]?.questions[qi];
    if (!q) throw Error('找不到這道題目。');
    return { wordId: q[4], correct: [q[2], ...(q[5] || [])].some((v: string) => normalise(answer) === normalise(v)), expected: q[2], explanation: q[3] };
  }
  throw Error('題型不正確。');
}
export function buildReading(lessonId: number) {
  const l = lessons[lessonId];
  if (!l) throw Error('找不到閱讀教材。');
  return { source: 'curated', sourceLesson: lessonId, theme: l.title, english: l.english, targetWords: l.words, articles: l.articles };
}
