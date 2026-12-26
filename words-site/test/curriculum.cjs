const fs=require('node:fs'),assert=require('node:assert/strict');
const lessons=JSON.parse(fs.readFileSync(require('node:path').join(__dirname,'../src/curriculum.json'),'utf8'));
assert.equal(lessons.length,28);
const ids=new Set(),terms=new Set();
for(const l of lessons){
 assert.equal(l.words.length,20);assert.equal(l.families.length,5);assert.equal(l.questions.length,5);assert.equal(l.synonyms.length,5);
 const text=l.articles.flatMap(a=>a.body).join(' ').toLowerCase();
 for(const w of l.words){assert.equal(w.word,w.word.trim());assert(!ids.has(w.id));ids.add(w.id);terms.add(w.word);const variants=[w.word,w.word+'s',w.word+'es',...(w.word.endsWith('y')?[w.word.slice(0,-1)+'ies']:[])];assert(variants.some(v=>new RegExp('\\b'+v+'\\b','i').test(text)),`Reading missing ${w.word}`);assert(w.example&&w.collocation&&w.meaning)}
 for(const q of l.questions){assert(q[0].includes('________'));assert(l.words.some(w=>w.id===q[4]));assert(l.families.some(f=>f.forms.some(form=>form[0]===q[2])))}
 for(const q of l.synonyms){assert.equal(q.options.length,4);assert.equal(new Set(q.options).size,4);assert(q.options.includes(q.answer));}
 for(const a of l.articles)for(const q of a.questions){assert(q[2]>=0&&q[2]<q[1].length);assert(q[3]);}
}
const original=JSON.parse(fs.readFileSync(require('node:path').join(__dirname,'weeks-one-three-baseline.json'),'utf8'));assert.deepEqual(lessons.slice(0,21),original,'Published Weeks 1–3 content and IDs must remain unchanged');
assert.equal(ids.size,560);assert.equal(terms.size,560,'No duplicated core entries');
console.log('Curriculum passed: 560 unique core words, 140 word-family exercises, 140 synonym questions; every reading covers its 20-word list.');
