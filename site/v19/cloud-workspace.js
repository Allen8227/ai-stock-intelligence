'use strict';
(async()=>{const $=id=>document.getElementById(id);
 async function api(p,method='GET',data){const r=await fetch('/v19/api/'+p,{method,credentials:'same-origin',cache:'no-store',headers:data?{'content-type':'application/json'}:{},body:data?JSON.stringify(data):undefined});if(r.status===401||r.status===403){location.replace('/v19/');throw Error('登入已失效')}const x=await r.json();if(!r.ok)throw Error(x.error||'雲端設定異常');return x}
 try{const [{user},{prefs}]=await Promise.all([api('session'),api('prefs')]);let queue=Promise.resolve();const status=document.createElement('small');status.setAttribute('role','status');status.textContent='雲端設定已讀取';$('profileOpen').after(status);
 window.StockCloud={changed(){const snapshot=window.StockWorkspace.cloudPrefs();status.textContent='儲存中…';queue=queue.catch(()=>{}).then(()=>api('prefs','PUT',snapshot)).then(()=>{status.textContent='雲端已同步'}).catch(e=>{status.textContent='同步失敗：'+e.message})}};
 window.StockWorkspace.applyCloudPrefs(prefs);$('profileOpen').textContent='會員｜'+user.email;$('profileOpen').onclick=()=>location.assign('/v19/');document.body.style.visibility='visible';setInterval(()=>{if(!document.hidden)api('session').catch(e=>{status.textContent=e.message})},60000)
 }catch(e){document.body.style.visibility='hidden';location.replace('/v19/?error=workspace')}
})();