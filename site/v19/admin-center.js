'use strict';
(async()=>{
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 const api=async(path,method='GET',data)=>{const res=await fetch('/v19/api/'+path,{method,credentials:'same-origin',cache:'no-store',headers:data?{'content-type':'application/json'}:{},body:data?JSON.stringify(data):undefined});if(res.status===401){location.replace('/v19/');throw Error('登入已失效')}const x=await res.json();if(!res.ok)throw Error(x.error||'操作失敗');return x};
 let session;try{session=await api('session')}catch{return}
 if(session.user?.role!=='admin')return;
 const target=document.getElementById('status');if(!target)return;
 const panel=el('div',undefined,'panel');panel.id='memberCenter';const head=el('div',undefined,'panelhead'),title=el('h2','會員管理中心');head.append(title);panel.append(head);
 const note=el('p','正在讀取會員清單…', 'muted');note.setAttribute('role','status');panel.append(note);
 const link=el('a','Supabase 會員後台','linklike');link.href='https://supabase.com/dashboard/project/cpfgypazsjofckjqfcgg/auth/users';link.target='_blank';link.rel='noopener noreferrer';
 if(!session.admin_management){note.textContent='會員管理尚未啟用，請完成伺服器安全設定。';panel.append(link);target.prepend(panel);return}
 const metrics=el('div',undefined,'metricrow');const filters=el('div',undefined,'filters');const query=el('input');query.placeholder='搜尋會員信箱';query.type='search';query.autocomplete='off';query.setAttribute('aria-label','搜尋會員信箱');const refresh=el('button','更新清單');refresh.type='button';filters.append(query,refresh);
 const wrap=el('div',undefined,'tablewrap');const table=el('table');wrap.append(table);panel.append(metrics,filters,wrap);
 const form=el('form',undefined,'filters');const email=el('input');email.type='email';email.required=true;email.maxLength=254;email.placeholder='新會員電子郵件';email.autocomplete='off';const pwd=el('input');pwd.type='password';pwd.minLength=12;pwd.maxLength=72;pwd.required=true;pwd.placeholder='初始密碼（至少12字元）';pwd.autocomplete='new-password';const add=el('button','新增一般會員');add.type='submit';form.noValidate=true;form.classList.add('memberCreateForm');const emailLabel=el('label','新會員信箱');emailLabel.append(email);const passLabel=el('label','初始密碼（必填，至少12字元）');passLabel.append(pwd);form.append(emailLabel,passLabel,add);const help=el('small','新增時必須填寫信箱及初始密碼，朋友登入後可修改密碼。');
 const create=el('div');create.append(el('h3','新增會員'),form,help);panel.append(create);target.prepend(panel);
 let members=[],busy=false,loaded=false;const style=el('style');style.textContent='#memberCenter .memberCreateForm{display:grid;grid-template-columns:1fr 1fr auto;align-items:end;gap:10px;margin-bottom:8px}#memberCenter .memberCreateForm label{display:grid;gap:4px;font-size:12px;color:var(--muted)}#memberCenter .memberCreateForm input{width:100%;min-width:0}#memberCenter .memberCreateForm button{min-height:40px}#memberCenter .memberRowStatus{white-space:normal}@media(max-width:700px){#memberCenter .memberCreateForm{grid-template-columns:1fr}#memberCenter .memberCreateForm button{width:100%}}';panel.append(style);
 function metric(k,v){const n=el('div');n.append(el('small',k),el('strong',String(v)));return n}
 function cell(row,value){const n=el('td');if(typeof value==='string')n.textContent=value;else n.append(value);row.append(n);return n}
 function render(){
 metrics.replaceChildren(metric('會員（本頁）',loaded?members.length:'—'),metric('已啟用',loaded?members.filter(m=>m.active).length:'—'),metric('未啟用',loaded?members.filter(m=>!m.active).length:'—'));
 const thead=el('thead'),heading=el('tr');for(const s of ['電子郵件','權限','狀態','最後登入','操作'])heading.append(el('th',s));thead.append(heading);
 const body=el('tbody'),q=query.value.trim().toLowerCase();
 for(const m of members.filter(x=>x.email.toLowerCase().includes(q))){
  const row=el('tr');cell(row,m.email);cell(row,m.role==='admin'?'最高管理員':m.role==='member'?'一般會員':'未開通');cell(row,m.active?'已啟用':'未啟用');cell(row,m.last_sign_in_at?new Date(m.last_sign_in_at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}):'尚無');
  if(m.role==='admin'){cell(row,'受保護');body.append(row);continue}
  const actions=el('div',undefined,'filters');const toggle=el('button',m.active?'停用':'啟用');toggle.type='button';toggle.disabled=busy;
  toggle.onclick=()=>mutate('admin/active',{id:m.id,active:!m.active},(m.active?'停用':'啟用')+' '+m.email+'？');
  const reset=el('button','重設密碼');reset.type='button';reset.disabled=busy||m.role!=='member';reset.onclick=()=>openReset(m);actions.append(toggle,reset);cell(row,actions);body.append(row)
 }
 if(!body.children.length){const row=el('tr'),td=el('td',loaded?'沒有符合的會員':'會員清單尚未成功讀取','empty');td.colSpan=5;row.append(td);body.append(row)}
 table.replaceChildren(thead,body);add.disabled=busy;refresh.disabled=busy;
 }
 async function load(){const x=await api('admin/members');members=x.members;loaded=true;render();note.textContent='已取得 '+members.length+' 名會員'+(members.length>=100?'（目前僅顯示前100名）':'')}
 async function mutate(path,data,msg){if(busy||!confirm(msg))return false;busy=true;render();note.textContent='處理中…';try{await api(path,'POST',data);try{await load();note.textContent='操作成功｜'+note.textContent}catch(e){note.textContent='操作已成功，但清單更新失敗：'+e.message}return true}catch(e){note.textContent=e.message;return false}finally{busy=false;render()}}
 function openReset(m){const dlg=el('dialog');dlg.style.maxWidth='min(92vw,420px)';const f=el('form');const p=el('input');p.type='password';p.required=true;p.minLength=12;p.maxLength=72;p.autocomplete='new-password';p.placeholder='新密碼（至少12字元）';const ok=el('button','確認重設');ok.type='submit';const cancel=el('button','取消');cancel.type='button';cancel.onclick=()=>dlg.close();f.append(el('h2','重設會員密碼'),el('p',m.email),p,ok,cancel);dlg.append(f);document.body.append(dlg);dlg.addEventListener('close',()=>{p.value='';dlg.remove()});f.onsubmit=async e=>{e.preventDefault();ok.disabled=true;try{if(await mutate('admin/reset',{id:m.id,password:p.value},'重設密碼？既有登入憑證可能仍有效，若要立即拒絕存取請先停用會員。'))dlg.close()}finally{p.value='';ok.disabled=false}};dlg.showModal()}
 query.oninput=render;refresh.onclick=()=>{if(!busy)load().catch(e=>note.textContent=e.message)};
 form.onsubmit=async e=>{e.preventDefault();if(!email.validity.valid||!email.value.trim()){note.textContent='請填寫有效的新會員電子郵件。';email.focus();return}if(pwd.value.length<12||new TextEncoder().encode(pwd.value).length>72){note.textContent='請填寫至少12字元、最多72位元組的初始密碼。';pwd.focus();return}try{if(await mutate('admin/create',{email:email.value.trim(),password:pwd.value},'新增此一般會員？請確認信箱屬於本人。')){email.value='';query.value='';render()}}finally{pwd.value=''}};
 try{await load()}catch(e){note.textContent=e.message;render()}
})();
