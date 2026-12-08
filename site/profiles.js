/* Local-only workspace profiles. This does not protect a public website. */
(function(){
'use strict';
const KEY='stock-local-profiles-v16', ITER=210000;
const validName=s=>/^[a-z0-9_.-]{3,32}$/.test(s);
const validPass=s=>typeof s==='string'&&s.length>=8&&s.length<=128;
const normalize=s=>s.trim().toLowerCase();
const hex=a=>Array.from(new Uint8Array(a),b=>b.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
async function derive(password,salt){
 const c=globalThis.crypto;if(!c?.subtle)throw Error('此瀏覽器或連線不支援本機密碼驗證');
 const key=await c.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 return hex(await c.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:unhex(salt),iterations:ITER},key,256));
}
if(typeof module==='object'&&module.exports){module.exports={validName,validPass,normalize};return}
document.addEventListener('DOMContentLoaded',()=>{
 const el=id=>document.getElementById(id),dialog=el('profileDialog'),name=el('profileName'),pass=el('profilePass'),msg=el('profileMessage'),form=el('profileForm');
 let active='',busy=false;
 function show(s){msg.textContent=s}
 function read(){const a=JSON.parse(localStorage.getItem(KEY)||'[]');if(!Array.isArray(a))throw Error('本機帳號資料格式異常');return a}
 function setBusy(b){busy=b;el('profileLogin').disabled=b;el('profileCreate').disabled=b;el('profileLogout').disabled=b;el('profileChange').disabled=b}
 function select(n){window.StockWorkspace.switchProfile(n);active=n;el('profileOpen').textContent=n?'工作區｜'+n:'本機自選工作區';pass.value=''}
 async function run(create){
  if(busy)return;const n=normalize(name.value),p=pass.value;
  if(!validName(n)||!validPass(p)){show('帳號或密碼格式不符。');return}if(create&&el('profileConfirm').value!==p){show('新增帳號時兩次密碼必須相同。');return}
  setBusy(true);show('本機驗證中…');
  try{
   const list=read(),record=list.find(x=>x.name===n);
   if(create){
    if(record)throw Error('此帳號已存在');
    const salt=hex(globalThis.crypto.getRandomValues(new Uint8Array(16))),verifier=await derive(p,salt);
    const latest=read();if(latest.some(x=>x.name===n))throw Error('此帳號已存在');
    localStorage.setItem(KEY,JSON.stringify([...latest,{name:n,salt,verifier}]));
   }else{
    if(!record||typeof record.salt!=='string'||typeof record.verifier!=='string'||await derive(p,record.salt)!==record.verifier)throw Error('帳號或密碼不符');
   }
   select(n);show(create?'已新增並登入本機工作區':'已登入本機工作區');if(dialog.open)dialog.close();
  }catch(e){show(e.message||'本機操作失敗')}finally{pass.value='';el('profileConfirm').value='';setBusy(false)}
 }
 el('profileOpen').onclick=()=>{name.value=active;pass.value='';el('profileConfirm').value='';show(active?'目前工作區：'+active:'目前為預設本機工作區（非網站登入）');if(!dialog.open)dialog.showModal()};
 form.onsubmit=e=>{e.preventDefault();run(false)};
 el('profileCreate').onclick=()=>run(true);
 el('profileChange').onclick=async()=>{if(busy)return;const n=normalize(name.value),old=pass.value,next=el('profileConfirm').value;if(!validName(n)||!validPass(old)||!validPass(next)||old===next){show('請輸入有效帳號、舊密碼與不同的新密碼（至少8字元）。');return}setBusy(true);try{const record=read().find(x=>x.name===n);if(!record||await derive(old,record.salt)!==record.verifier)throw Error('帳號或舊密碼不符');const salt=hex(globalThis.crypto.getRandomValues(new Uint8Array(16))),verifier=await derive(next,salt),latest=read(),current=latest.find(x=>x.name===n);if(!current||current.verifier!==record.verifier)throw Error('帳號已變更，請重新操作');localStorage.setItem(KEY,JSON.stringify(latest.map(x=>x.name===n?{name:n,salt,verifier}:x)));show('本機密碼已修改。')}catch(e){show(e.message||'修改失敗')}finally{pass.value='';el('profileConfirm').value='';setBusy(false)}};
 el('profileLogout').onclick=()=>{if(!busy){select('');show('已切換訪客');name.value='';dialog.close()}};
 el('profileClose').onclick=()=>{if(!busy){pass.value='';el('profileConfirm').value='';dialog.close()}};
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();else pass.value=''});
});
})();