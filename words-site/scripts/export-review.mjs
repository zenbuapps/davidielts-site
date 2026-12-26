// 匯出「老師抽查清單」：全部 28 組的單字、詞性變化題、同義詞題、閱讀文章與閱讀題，以及入門測驗 20 題。
// 用法：node scripts/export-review.mjs <輸出 .md 路徑> [header.md]
// 同時在同一個資料夾輸出一份同名 .csv（每一列一個項目，方便在試算表逐項勾選）。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { placementQuestions } from '../src/placement-questions.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lessons = JSON.parse(readFileSync(join(root, 'src/curriculum.json'), 'utf8'));
const out = process.argv[2];
if (!out) throw new Error('請指定輸出路徑');
const header = process.argv[3] ? readFileSync(process.argv[3], 'utf8') : '';

const md = [];
const csv = [['編號', '組別', '主題', '類型', '項目', '內容', '正確答案', '說明', '抽查結果（OK／要改）', '老師備註']];
const cell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const mdEsc = (s) => String(s ?? '').replace(/\|/g, '\\|');
const L = (n) => String.fromCharCode(65 + n);

let articleCount = 0, readingQ = 0;
md.push(header.trim(), '');
md.push('## 目錄', '');
md.push('| 組 | 主題 | 閱讀文章 |', '| --- | --- | --- |');
for (const l of lessons) md.push(`| [第 ${l.id + 1} 組](#lesson-${l.id + 1}) | ${l.title}（${l.english}） | ${l.articles.map((a) => mdEsc(a.title)).join('；')} |`);
md.push('| [入門測驗](#placement) | 20 題 | — |', '');

for (const l of lessons) {
  const n = l.id + 1, theme = `${l.title}（${l.english}）`;
  md.push(`<a id="lesson-${n}"></a>`, '', `## 第 ${n} 組：${l.title}｜${l.english}`, '');
  md.push(`- [ ] 第 ${n} 組全部看完`, '');

  md.push(`### ${n}-A 單字（20 個）`, '', '- [ ] 單字、詞性、中文、搭配詞、例句都正確', '');
  md.push('| # | 單字 | 詞性 | 中文 | 搭配詞 | 例句 |', '| --- | --- | --- | --- | --- | --- |');
  l.words.forEach((w, i) => {
    md.push(`| ${i + 1} | **${mdEsc(w.word)}** | ${mdEsc(w.pos)} | ${mdEsc(w.meaning)} | ${mdEsc(w.collocation)}（${mdEsc(w.translation)}） | ${mdEsc(w.example)} |`);
    csv.push([`${n}-W${i + 1}`, n, theme, '單字', w.word, `${w.pos} ${w.meaning}｜${w.collocation}（${w.translation}）｜${w.example}`, w.meaning, '', '', '']);
  });
  md.push('');

  md.push(`### ${n}-B 詞性變化填空（5 題）`, '');
  l.questions.forEach((q, i) => {
    const alts = (q[5] || []).length ? `（也接受：${q[5].join('、')}）` : '';
    md.push(`- [ ] **B${i + 1}.** ${q[0]}（提示字：${q[1]}）  `, `  答案：**${q[2]}**${alts}　說明：${q[3]}`);
    csv.push([`${n}-B${i + 1}`, n, theme, '詞性變化', `提示字 ${q[1]}`, q[0], q[2] + alts, q[3], '', '']);
  });
  md.push('', `<details><summary>詞性表（${l.families.length} 組）</summary>`, '');
  for (const f of l.families) md.push(`- **${mdEsc(f.word)}**：${f.forms.map((x) => `${x[0]} (${x[1]}) ${x[2]}，例：${x[3]}`).join('；')}`);
  md.push('', '</details>', '');

  md.push(`### ${n}-C 英文同義詞（5 題）`, '');
  l.synonyms.forEach((q, i) => {
    md.push(`- [ ] **C${i + 1}.** ${q.sentence}  `, `  “${q.word}” 最接近：${q.options.map((o) => (o === q.answer ? `**${o}** ✔` : o)).join(' ／ ')}　說明：${q.explanation}`);
    csv.push([`${n}-C${i + 1}`, n, theme, '同義詞', q.word, `${q.sentence}｜選項：${q.options.join(' / ')}`, q.answer, q.explanation, '', '']);
  });
  md.push('');

  l.articles.forEach((a, ai) => {
    articleCount++;
    md.push(`### ${n}-D${ai + 1} 閱讀：${a.title}`, '', a.subtitle ? `*${a.subtitle}*` : '', '');
    md.push(`- [ ] 文章內容正確、自然，沒有抄自既有教材`);
    md.push(`- [ ] 題目與答案正確`, '');
    for (const p of a.body) md.push(`> ${p}`, '>');
    md.pop();
    md.push('');
    csv.push([`${n}-D${ai + 1}`, n, theme, '閱讀文章', a.title, a.body.join('\n\n'), '', a.subtitle || '', '', '']);
    a.questions.forEach((q, qi) => {
      readingQ++;
      md.push(`${qi + 1}. ${q[0]}  `, `   ${q[1].map((o, oi) => (oi === q[2] ? `**${L(oi)}. ${o}** ✔` : `${L(oi)}. ${o}`)).join('　')}  `, `   說明：${q[3]}`);
      csv.push([`${n}-D${ai + 1}-Q${qi + 1}`, n, theme, '閱讀題', a.title, `${q[0]}｜${q[1].map((o, oi) => `${L(oi)}. ${o}`).join(' / ')}`, `${L(q[2])}. ${q[1][q[2]]}`, q[3], '', '']);
    });
    md.push('');
  });
}

md.push('<a id="placement"></a>', '', '## 入門測驗（20 題）', '', '- [ ] 入門測驗全部看完', '');
const typeLabel = { meaning: '字義', synonym: '同義詞', collocation: '搭配詞', family: '詞性變化' };
placementQuestions.forEach((q, i) => {
  const opts = q.options ? `　選項：${q.options.map((o) => (o === q.answer ? `**${o}** ✔` : o)).join(' ／ ')}` : `　答案：**${q.answer}**`;
  md.push(`- [ ] **P${i + 1}（${typeLabel[q.type]}）** ${q.prompt}${q.context ? `　句子：${q.context}` : ''}  `, `  ${opts}　說明：${q.explanation}`);
  csv.push([`P${i + 1}`, '入門測驗', '', typeLabel[q.type], q.word, `${q.prompt}${q.context ? `｜${q.context}` : ''}${q.options ? `｜選項：${q.options.join(' / ')}` : ''}`, q.answer, q.explanation, '', '']);
});
md.push('');

const totals = `總計：${lessons.length} 組、${lessons.length * 20} 個單字、${lessons.reduce((n, l) => n + l.questions.length, 0)} 題詞性變化、${lessons.reduce((n, l) => n + l.synonyms.length, 0)} 題同義詞、${articleCount} 篇閱讀、${readingQ} 題閱讀題、入門測驗 ${placementQuestions.length} 題。`;
const text = md.join('\n').replace('{{TOTALS}}', totals);
writeFileSync(out, text);
writeFileSync(out.replace(/\.md$/, '.csv'), '﻿' + csv.map((r) => r.map(cell).join(',')).join('\r\n'));
console.log(totals);
