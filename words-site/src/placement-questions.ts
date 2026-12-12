// 入門測驗題庫（原版內容不變，版本 v1）。
export type PlacementQuestion={id:string,type:'meaning'|'synonym'|'collocation'|'family',wordId:string,word:string,prompt:string,context?:string,options?:string[],answer:string,explanation:string};
export const PLACEMENT_VERSION='v1';
export const placementQuestions:PlacementQuestion[]=[
{id:'q01',type:'meaning',wordId:'0-0',word:'education',prompt:'education 最接近哪個意思？',options:['教育','設備','收入','競爭'],answer:'教育',explanation:'education 是名詞，表示教育，例如 access to education。'},
{id:'q02',type:'family',wordId:'0-0',word:'education',prompt:'The museum offers several ________ activities for children.（education）',answer:'educational',explanation:'activities 前面用形容詞 educational，表示有教育意義的活動。'},
{id:'q03',type:'meaning',wordId:'0-5',word:'employment',prompt:'employment 在這句話中的意思是什麼？',context:'Training can improve employment opportunities.',options:['休閒','就業','環境','健康'],answer:'就業',explanation:'employment opportunities 是「就業機會」。'},
{id:'q04',type:'family',wordId:'0-5',word:'employment',prompt:'The company plans to ________ ten new staff members.（employment）',answer:'employ',explanation:'plans to 後面用原形動詞 employ，表示僱用。'},
{id:'q05',type:'meaning',wordId:'0-11',word:'benefit',prompt:'benefit from 在這句話中的意思是什麼？',context:'Students can benefit from practical training.',options:['拒絕','取代','受益於','依賴'],answer:'受益於',explanation:'benefit from 表示從某事物中受益。'},
{id:'q06',type:'family',wordId:'0-11',word:'benefit',prompt:'Regular feedback is ________ to students.（benefit）',answer:'beneficial',explanation:'be beneficial to 是「對……有益」，beneficial 為形容詞。'},
{id:'q07',type:'meaning',wordId:'0-12',word:'success',prompt:'success 的意思是什麼？',options:['成功','壓力','責任','機會'],answer:'成功',explanation:'success 是名詞；successful 是形容詞，succeed 是動詞。'},
{id:'q08',type:'family',wordId:'0-12',word:'success',prompt:'She completed the course ________.（success）',answer:'successfully',explanation:'副詞 successfully 修飾動詞 completed，表示成功地完成。'},
{id:'q09',type:'meaning',wordId:'1-4',word:'consumption',prompt:'consumption 在這句話中的意思是什麼？',context:'The town wants to reduce energy consumption.',options:['分配','生產','運輸','消耗'],answer:'消耗',explanation:'energy consumption 是能源消耗。'},
{id:'q10',type:'family',wordId:'1-4',word:'consumption',prompt:'These older devices ________ more energy than the new ones.（consumption）',answer:'consume',explanation:'主詞 devices 為複數，這裡需要原形動詞 consume，表示消耗。'},
{id:'q11',type:'synonym',wordId:'3-3',word:'reliability',prompt:'Which expression is closest to “reliability” here?',context:'Teachers help students judge the reliability of online sources.',options:['dependability','popularity','variety','creativity'],answer:'dependability',explanation:'reliability 表示可靠性，在這裡最接近 dependability。'},
{id:'q12',type:'collocation',wordId:'3-3',word:'reliability',prompt:'We should check the reliability ________ this information.',options:['for','of','at','by'],answer:'of',explanation:'the reliability of ... 表示「……的可靠性」。'},
{id:'q13',type:'synonym',wordId:'4-3',word:'cooperation',prompt:'Which expression is closest to “cooperation” here?',context:'The project requires cooperation between several teams.',options:['working separately','working together','following a strict routine','winning a competition'],answer:'working together',explanation:'cooperation 表示合作，而不是 competition（競爭）。'},
{id:'q14',type:'collocation',wordId:'4-3',word:'cooperation',prompt:'Good cooperation ________ the two departments helped the project succeed.',options:['under','from','between','onto'],answer:'between',explanation:'兩個團體之間的合作，可用 cooperation between the two departments。'},
{id:'q15',type:'synonym',wordId:'5-1',word:'participation',prompt:'Which expression is closest to “participation” here?',context:'Public participation helps officials understand local needs.',options:['making rules','giving money','taking part','working alone'],answer:'taking part',explanation:'participation 表示參與，最接近 taking part。'},
{id:'q16',type:'collocation',wordId:'5-1',word:'participation',prompt:'The teacher encourages participation ________ class discussions.',options:['on','with','at','in'],answer:'in',explanation:'participation in ... 表示參與某項活動。'},
{id:'q17',type:'synonym',wordId:'5-17',word:'allocate',prompt:'Which word is closest to “allocate” here?',context:'The council must allocate its limited resources carefully.',options:['distribute','collect','remove','borrow'],answer:'distribute',explanation:'allocate 表示分配，在此與 distribute 最接近。'},
{id:'q18',type:'collocation',wordId:'5-17',word:'allocate',prompt:'The council allocated more funding ________ local schools.',options:['of','at','to','with'],answer:'to',explanation:'allocate something to someone/something 表示把資源分配給某對象。'},
{id:'q19',type:'synonym',wordId:'6-2',word:'expansion',prompt:'Which expression is closest to “expansion” here?',context:'Urban expansion has changed the surrounding countryside.',options:['a decrease in demand','growth in size','a change in ownership','a loss of interest'],answer:'growth in size',explanation:'expansion 表示規模或範圍的擴張，最接近 growth in size。'},
{id:'q20',type:'collocation',wordId:'6-2',word:'expansion',prompt:'Residents discussed the expansion ________ the city.',options:['with','at','of','on'],answer:'of',explanation:'the expansion of ... 表示「……的擴張」。'}
];
export function scorePlacement(answers:Record<string,string>){
 const details=placementQuestions.map(q=>({...q,given:answers[q.id]??'',correct:(answers[q.id]??'').trim().toLowerCase()===q.answer.toLowerCase()}));
 const categories=['meaning','synonym','collocation','family'].map(type=>({type,correct:details.filter(q=>q.type===type&&q.correct).length,total:details.filter(q=>q.type===type).length}));
 const ids=[...new Set(details.map(q=>q.wordId))];
 const masteredWords=ids.filter(id=>details.filter(q=>q.wordId===id).every(q=>q.correct));
 const focusWords=ids.filter(id=>!masteredWords.includes(id));
 return {score:details.filter(q=>q.correct).length,total:details.length,categories,masteredWords,focusWords,details};
}
export function publicQuestions(){return placementQuestions.map(({answer,explanation,...q})=>q)}
