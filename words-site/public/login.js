'use strict';
(function(){
const $=id=>document.getElementById(id);
const emailForm=$('emailForm'),codeForm=$('codeForm'),fb=$('loginFeedback');
let email='';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function show(msg,ok){fb.innerHTML=msg?`<div class="${ok?'login-ok':'save-error'}" role="${ok?'status':'alert'}">${esc(msg)}</div>`:''}
async function post(path,body){let r;try{r=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})}catch{throw Error('網路連線中斷，請稍後再試。')}let j={};try{j=await r.json()}catch{}if(!r.ok)throw Error(j.error||'發生錯誤，請再試一次。');return j}
emailForm.addEventListener('submit',async e=>{e.preventDefault();const b=$('sendBtn');b.disabled=true;show('');try{email=$('email').value.trim();const r=await post('/api/auth/request',{email});emailForm.hidden=true;codeForm.hidden=false;if(r.mode==='passcode'){$('codeLabel').textContent='測試通行碼';$('code').placeholder='測試通行碼';$('code').removeAttribute('inputmode')}else{$('codeLabel').textContent='驗證碼（寄到 '+email+'）'}show(r.message+(r.devCode?'（開發模式驗證碼：'+r.devCode+'）':''),true);$('code').focus()}catch(err){show(err.message)}finally{b.disabled=false}});
codeForm.addEventListener('submit',async e=>{e.preventDefault();const b=$('verifyBtn');b.disabled=true;show('');try{const r=await post('/api/auth/verify',{email,code:$('code').value.trim()});show('登入成功，正在進入…',true);location.href=r.next||'/'}catch(err){show(err.message);b.disabled=false}});
$('backBtn').addEventListener('click',()=>{codeForm.hidden=true;emailForm.hidden=false;$('code').value='';show('');$('email').focus()});
})();
