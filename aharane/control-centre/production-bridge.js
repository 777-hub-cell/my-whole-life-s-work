(() => {
'use strict';
const API='/aharane/api', Q=s=>document.querySelector(s);
const APP_SOURCE_PATHS=['index.html','styles.css','app.js','production-bridge.js','web-workspace.js','manifest.webmanifest'];
const escP=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pack=JSON.stringify;
// Shared preview callbacks replaced by the live production bridge. Keep these
// bindings declared inside this strict-mode closure before installBridgeP assigns them.
let filesBase, openFileBase, actBase, moreBase, homeBase, bubBase, openChatBase, bindBase, openPairBaseP, drawMsgsBaseP;
const P={runtime:null,snapshot:null,owners:{},env:[],metrics:{},activity:[],packages:[],packageError:'',filesError:'',fileMeta:new Map(),fileData:new Map(),pending:false,stale:false,changedCount:0,uploadProgress:null,chatTimer:null,chatRefreshBusy:false,chatSearchTimer:null,chatSearchQuery:'',chatSearchResults:[],chatSearchLoading:false,chatSearchError:'',messageFingerprints:new Map(),qrTimer:null,statusTimer:null,chatJid:'',chatLoaded:false,visibility:null,visibilityChats:[],selectedMessageIds:new Set(),bulkMode:false,chatAppearance:null,chatAppearanceVersion:1,chatAnimationKey:'',chatAnimationSeen:new Set(),chatAnimationBaseline:true,chatOffline:false,chatCacheError:'',chatLoadStates:new Map(),chatPagination:new Map(),chatOutboxUrls:new Map(),chatReconnectBusy:false,chatHistoryLoading:new Set(),autoMediaObserver:null,autoMediaDownloads:new Set(),autoMediaRetryAt:new Map(),chatMemorySyncedAt:new Map(),chatMediaUrls:new Map(),renderedChatKey:'',renderedChatSignature:'',pairReturn:null};
const fileAutosaveTimersP=new Map(),fileAutosaveBusyP=new Set(),fileAutosaveQueuedP=new Map();
const fileLocalDraftsP=new Map(),fileAutosaveConflictsP=new Set();
const FILE_LOCAL_DRAFTS_KEY='aharane-files-local-drafts-v1';
const FILE_LOCAL_DRAFTS_MAX_BYTES=2*1024*1024;
try{
 const saved=JSON.parse(localStorage.getItem(FILE_LOCAL_DRAFTS_KEY)||'[]');
 if(Array.isArray(saved))for(const item of saved){
  if(item&&typeof item.path==='string'&&typeof item.content==='string'&&item.content.length<=524288){
   fileLocalDraftsP.set(item.path,{content:item.content,baseSha256:String(item.baseSha256||''),updatedAt:Number(item.updatedAt)||Date.now()});
  }
 }
}catch{}
function persistFileLocalDraftsP(){
 try{
  const rows=[...fileLocalDraftsP].map(([path,draft])=>({path,...draft}));
  const raw=JSON.stringify(rows);
  if(new Blob([raw]).size>FILE_LOCAL_DRAFTS_MAX_BYTES)return false;
  localStorage.setItem(FILE_LOCAL_DRAFTS_KEY,raw);
  return true;
 }catch{return false}
}
function saveFileLocalDraftP(path,content,baseSha256){
 const previous=fileLocalDraftsP.get(path);
 fileLocalDraftsP.set(path,{content,baseSha256:previous?.baseSha256||baseSha256||'',updatedAt:Date.now()});
 if(persistFileLocalDraftsP())return true;
 fileLocalDraftsP.delete(path);
 if(previous)fileLocalDraftsP.set(path,previous);
 return false;
}
function removeFileLocalDraftP(path){
 if(!fileLocalDraftsP.delete(path))return;
 persistFileLocalDraftsP();
}
function notifyP(s){if(typeof toast==='function')toast(s);else console.info(s)}
async function apiP(path,options={}){
 const response=await fetch(API+'/'+String(path).replace(/^\/+/,''),{credentials:'same-origin',cache:'no-store',...options,headers:{...(options.body&&!(options.body instanceof ArrayBuffer)&&!(options.body instanceof Blob)?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});
 const type=response.headers.get('content-type')||'',data=type.includes('application/json')?await response.json():null;
 if(!response.ok||data?.ok===false){const error=new Error(data?.error||'Request failed ('+response.status+').');error.status=response.status;throw error}
 return data||{};
}
function stopTimersP(){['chatTimer','qrTimer','statusTimer'].forEach(k=>{if(P[k])clearInterval(P[k]);P[k]=null})}
function loginPanelP(){
 Q('#aharane-auth')?.remove();
 const panel=document.createElement('section');panel.id='aharane-auth';
 panel.innerHTML='<div class="auth-panel"><div class="auth-brand"><span class="mark">'+ico('home')+'</span><span>AHARANE</span></div><h1 id="prod-auth-title">Connect to Aharane</h1><p class="sub" id="prod-auth-sub">Sign in to manage your private bot workspace.</p><form id="prod-auth-form"><div id="prod-code-wrap"><label for="prod-setup-code">One-time setup code</label><input class="field" id="prod-setup-code" type="password" autocomplete="one-time-code" placeholder="Server setup code"></div><label id="prod-pass-label" for="prod-password">Studio password</label><input class="field" id="prod-password" type="password" autocomplete="current-password" minlength="12" maxlength="128" required placeholder="Enter your password"><div id="prod-confirm-wrap"><label for="prod-confirm">Confirm password</label><input class="field" id="prod-confirm" type="password" autocomplete="new-password" minlength="12" maxlength="128" placeholder="Enter it again"></div><button class="btn p" id="prod-auth-button" style="width:100%">Sign in</button></form><p class="d" id="prod-auth-message" role="status"></p><p class="d">Your Studio password protects remote access to this workspace.</p><button class="btn" id="open-local-source" style="width:100%">Open on-device source editor</button><p class="d">Edit the app source stored on this phone, even while the server is offline.</p></div>';
 document.body.appendChild(panel);
}
let authModeP='login';
function setLoginModeP(setup){
 authModeP=setup?'setup':'login';
 Q('#prod-code-wrap').hidden=!setup;Q('#prod-confirm-wrap').hidden=!setup;
 Q('#prod-pass-label').textContent=setup?'Create your Studio password':'Studio password';
 Q('#prod-auth-title').textContent=setup?'Create your Studio password':'Connect to Aharane';
 Q('#prod-auth-sub').textContent=setup?'Choose a private password you will remember.':'Sign in to manage your private bot workspace.';
 Q('#prod-auth-button').textContent=setup?'Create password and connect':'Sign in';
 Q('#prod-setup-code').required=setup;Q('#prod-confirm').required=setup;
 Q('#prod-password').autocomplete=setup?'new-password':'current-password';
 Q('#prod-auth-message').textContent='';
 Q('#prod-auth-form').onsubmit=submitLoginP;
 Q('#open-local-source').onclick=()=>openLocalSourceP();
}
async function submitLoginP(e){
 e.preventDefault();const b=Q('#prod-auth-button'),m=Q('#prod-auth-message');b.disabled=true;m.textContent='Connecting…';
 try{
  if(authModeP==='setup'){
   const password=Q('#prod-password').value;
   if(password!==Q('#prod-confirm').value)throw new Error('The two passwords do not match.');
   await apiP('auth/setup',{method:'POST',body:pack({setupCode:Q('#prod-setup-code').value.trim(),password})});
  }else await apiP('auth/login',{method:'POST',body:pack({password:Q('#prod-password').value})});
  Q('#prod-setup-code').value='';Q('#prod-password').value='';Q('#prod-confirm').value='';
  Q('#aharane-auth')?.remove();document.body.classList.remove('aharane-booting');document.body.classList.add('aharane-authenticated');P.offline=false;await connectLiveP();
 }catch(error){m.textContent=error.message;b.disabled=false}
}
async function showLoginP(){
 await chatStoreP().setMeta('offline-enabled',false).catch(()=>{});
 document.body.classList.remove('aharane-authenticated');document.body.classList.add('aharane-booting');P.offline=false;stopTimersP();
 try{const a=await apiP('auth/status');loginPanelP();setLoginModeP(Boolean(a.setupRequired))}
 catch(error){loginPanelP();setLoginModeP(false);Q('#prod-auth-message').textContent=error.message}
}
async function restoreOfflineWorkspaceP(reason){
 try{
  const unlocked=await chatStoreP().meta('offline-enabled');
  if(unlocked?.value!==true)return false;
  const last=await chatStoreP().meta('active-account');
  const preferred=last?.value==='public'?'public':'private';
  let cachedChats=null,account=preferred;
  for(const candidate of [preferred,preferred==='private'?'public':'private']){
   const cached=await readChatCacheP(candidate,'chat-list','');
   if(cached){cachedChats=cached;account=candidate;break}
  }
  let cachedLibrary=null;
  try{cachedLibrary=await window.AharaneLibraryLocalStore?.read?.()}catch(error){P.libraryCacheError=String(error?.message||error)}
  const hasLibrary=Boolean(cachedLibrary&&(cachedLibrary.groups?.length||cachedLibrary.customNodes?.length||cachedLibrary.engines?.length));
  if(!cachedChats&&!hasLibrary)return false;
  P.owners={};
  P.runtime={accounts:{
   private:{connected:false,registered:true,state:'offline'},
   public:{connected:false,registered:true,state:'offline'},
  }};
  P.snapshot={uptimeSeconds:0};P.metrics={};P.activity=[];P.env=[];
  P.offline=true;P.chatOffline=true;P.chatLoaded=Boolean(cachedChats);P.chatCacheError='';
  P.chatJid='';S.chat=null;S.cacc=account;S.tab=cachedChats?'chats':'home';S.sub=null;
  if(cachedChats)applyChatListP(cachedChats,'');
  document.body.classList.remove('aharane-booting');
  document.body.classList.add('aharane-authenticated');
  render();
  return true;
 }catch(error){P.chatCacheError=String(error?.message||error)}
 return false;
}
function installChatNetworkLifecycleP(){
 if(window.__aharaneChatNetworkLifecycle)return;
 window.__aharaneChatNetworkLifecycle=true;
 window.addEventListener('offline',()=>{
  P.chatOffline=true;
  if(S.chat!==null)renderChatSyncStateP();
  else if(S.tab==='chats')render();
 });
 window.addEventListener('online',async()=>{
  if(P.chatReconnectBusy)return;
  P.chatReconnectBusy=true;
  try{
   await connectLiveP();
   if(!P.offline){
    for(const account of ['private','public']){
     if(P.runtime?.accounts?.[account]?.connected){
      await recoverInterruptedOutboxP(account);
      void flushChatOutboxP(account);
     }
    }
   }
  }catch(error){P.chatOffline=true;notifyP(error.message||'Chat reconnection is unavailable.')}
  finally{P.chatReconnectBusy=false}
 });
}
function installOutboxControlsP(){
 if(window.__aharaneOutboxControls)return;
 window.__aharaneOutboxControls=true;
 document.addEventListener('click',event=>{
  const retry=event.target?.closest?.('[data-outbox-retry]');
  if(!retry)return;
  event.preventDefault();event.stopPropagation();
  const chat=CH[S.chat];
  if(chat?.jid)void retryOutboxItemP(S.cacc==='private'?'private':'public',chat.jid,retry.dataset.outboxRetry);
 },true);
}
async function loadOlderChatHistoryP(){
 const chat=CH[S.chat];if(!chat?.jid||!navigator.onLine)return;
 const account=S.cacc==='private'?'private':'public',key=chatStateKeyP(account,chat.jid);
 const page=P.chatPagination.get(key);
 if(!page?.hasOlder||P.chatHistoryLoading.has(key))return;
 const before=Number(page.oldest?.timestamp)||0,beforeId=String(page.oldest?.id||'');
 if(!before)return;
 const el=Q('#msgs'),oldHeight=el?.scrollHeight||0,oldTop=el?.scrollTop||0;
 P.chatHistoryLoading.add(key);
 try{
  await loadMessagesP(S.chat,before,beforeId);
  if(el&&Q('#msgs')===el)el.scrollTop=oldTop+Math.max(0,el.scrollHeight-oldHeight);
 }finally{P.chatHistoryLoading.delete(key)}
}
async function connectLiveP(){
 try{
  // Fetch independent dashboard resources together to reduce mobile startup latency.
  const initial=await Promise.allSettled([
   apiP('status'),apiP('studio/snapshot'),apiP('owners'),apiP('env'),
   apiP('metrics'),apiP('activity?limit=300'),apiP('update/status'),
   loadPackagesP(),loadTreeP('')
  ]);
  const required=initial.slice(0,4);
  const requiredFailure=required.find(result=>result.status==='rejected');
  if(requiredFailure)throw requiredFailure.reason;
  P.runtime=initial[0].value;P.snapshot=initial[1].value;P.owners=initial[2].value.owners||{};P.env=initial[3].value.env||[];
  P.metrics=initial[4].status==='fulfilled'?initial[4].value:{};
  P.activity=initial[5].status==='fulfilled'?(initial[5].value.entries||[]):[];
  P.pending=initial[6].status==='fulfilled'?Boolean(initial[6].value.manualEdits?.pending):false;
  P.stale=initial[6].status==='fulfilled'?Boolean(initial[6].value.manualEdits?.stale):false;
  if(initial[7].status==='fulfilled'){P.packages=initial[7].value;P.packageError=''}
  else{P.packages=[];P.packageError=initial[7].reason?.message||'Saved packages could not be loaded.'}
  if(initial[8].status==='fulfilled')P.filesError=''
  else P.filesError=initial[8].reason?.message||'Source files could not be loaded.'
  applyRuntimeP();applyEnvP();P.offline=false;P.chatOffline=false;P.chatCacheError='';
  await chatStoreP().setMeta('offline-enabled',true).catch(()=>{});
  document.body.classList.remove('aharane-booting');document.body.classList.add('aharane-authenticated');
  render();
  for(const account of ['private','public'])if(P.runtime?.accounts?.[account]?.connected){void recoverInterruptedOutboxP(account).then(()=>flushChatOutboxP(account)).catch(()=>{})}
  P.statusTimer=setInterval(()=>{if(!document.hidden)refreshRuntimeP().catch(()=>{})},20000);
  if(navigator.serviceWorker)navigator.serviceWorker.register('/aharane/studio/sw.js',{scope:'/aharane/studio/'}).catch(()=>{});
 }catch(error){
  if(error.status===401){await showLoginP();return}
  P.offline=true;
  if(await restoreOfflineWorkspaceP(error))return;
  document.body.classList.remove('aharane-booting');document.body.classList.add('aharane-authenticated');
  Q('#view').innerHTML='<div class="card" style="padding:20px;margin-top:24px"><h1>Studio temporarily unavailable</h1><p class="sub" id="studio-connect-error"></p><button class="btn p" id="studio-retry">Retry connection</button></div>';
  Q('#studio-connect-error').textContent=P.chatCacheError||error.message||'Could not connect to the Aharane service.';
  Q('#studio-retry').onclick=()=>connectLiveP();
 }
}
function applyRuntimeP(){
 const a=P.runtime?.accounts||{};
 accts.splice(0,accts.length,
  {n:'Private account',d:'Private Owner self-chat',on:a.private?.connected?1:0,slot:'private'},
  {n:'Public account',d:'Public WhatsApp bot',on:a.public?.connected?1:0,slot:'public'});
 const connectedCount=Number(Boolean(a.private?.connected))+Number(Boolean(a.public?.connected));
 S.connectedAccountCount=connectedCount;
 S.run=connectedCount>0;
 S.botStatusLabel=connectedCount===2?'2 accounts online':connectedCount===1?'1 account online':'Bots offline';
 if(typeof pill==='function')pill();
 S.t0=Date.now()-Number(P.snapshot?.uptimeSeconds||0)*1000;
 logs=P.activity.slice(0,8).map(x=>[x.message,new Date(x.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})]);
 const series=P.metrics?.hourlyMessages||[];bars=series.length?series.map(n=>Math.max(6,Math.min(100,Number(n)*12+6))):Array(24).fill(6);
}
async function refreshRuntimeP(){
 const [runtime,snapshot]=await Promise.all([apiP('status'),apiP('studio/snapshot')]);
 const previous=P.runtime?.accounts||{};
 P.runtime=runtime;P.snapshot=snapshot;applyRuntimeP();
 if(S.tab==='home'&&!S.sub){render()}
 else if(S.tab==='home'&&S.sub==='pair'){
  const id=accts[S.pi]?.slot==='public'?'public':'private',current=P.runtime?.accounts?.[id]||{};
  if((current.connected&&!previous[id]?.connected)||(current.registered&&!previous[id]?.registered)){
   S.pin=null;S.qrRequested=false;
   if(P.qrTimer){clearInterval(P.qrTimer);P.qrTimer=null}
   render();
  }
 }
 return P.runtime;
}
async function refreshActivityP(){
 const r=await apiP('activity?limit=500');P.activity=r.entries||[];
 LOGS.splice(0,LOGS.length,...P.activity.map(x=>({id:x.id,ts:new Date(x.at).getTime(),lv:x.level,src:x.source,msg:x.message,det:''})));
 lid=LOGS.length;logs=P.activity.slice(0,8).map(x=>[x.message,new Date(x.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})]);
}
function applyEnvP(){
 envs=P.env.map(x=>({k:x.key,v:x.value,s:0,readOnly:Boolean(x.readOnly),scope:x.scope,type:x.type||'text'}));
 const value=key=>String(P.env.find(x=>x.key===key)?.value??'');
 envs.push(
  {k:'PRIVATE_PREFIX',v:value('PRIVATE_COMMAND_PREFIX')||'.',readOnly:true},
  {k:'OWNER_NUMBER',v:P.owners.ownerNumber||P.owners.privateOwnerNumber||''},
  {k:'PUBLIC_PREFIX',v:value('PUBLIC_COMMAND_PREFIX')||'!',readOnly:true},
  {k:'PUBLIC_NUMBER',v:P.owners.publicBotNumber||''}
 );
 envDirty=false;show={}
}
function currentPathP(){return S.path.join('/')}
function updateFileTreeP(path,children){
 let obj=fs;for(const part of path.split('/').filter(Boolean)){if(!obj[part]||typeof obj[part]!=='object')obj[part]={};obj=obj[part]}
 Object.keys(obj).forEach(k=>delete obj[k]);
 for(const item of children||[]){
  const full=String(item.path||[path,item.name].filter(Boolean).join('/'));
  P.fileMeta.set(full,item);
  obj[item.name]=item.type==='folder'?{}:'';
 }
}
window.AharaneFileMeta=path=>P.fileMeta.get(String(path||''))||null;
async function loadTreeP(path=''){const r=await apiP('files/tree?item='+encodeURIComponent(path));updateFileTreeP(path,r.children||[]);P.pending=Boolean(r.pending);P.stale=Boolean(r.stale);P.changedCount=Number(r.changedCount)||0;return r}
async function loadSourceFileP(path){
 const r=await apiP('files/preview?item='+encodeURIComponent(path));P.fileData.set(path,r);
 const parts=path.split('/'),name=parts.pop();let dir=fs;for(const part of parts)dir=dir[part];dir[name]=r.content;return r;
}
function downloadP(name,blob){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
async function downloadSourceFileP(path,name){
 const response=await fetch(API+'/files/download?item='+encodeURIComponent(path),{credentials:'same-origin',cache:'no-store'});
 if(!response.ok){const error=await response.json().catch(()=>({}));throw new Error(error.error||'File download failed ('+response.status+').')}
 const blob=await response.blob();if(!blob.size)throw new Error('The selected file is empty.');
 downloadP(name||path.split('/').pop(),blob);
}
async function exportSelectionZipP(paths,filename='aharane-selection.zip'){
 if(!Array.isArray(paths)||!paths.length)return notifyP('Select files or folders to export.');
 const response=await fetch(API+'/files/export-selection',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','Accept':'application/zip'},body:pack({paths})});
 if(!response.ok){const error=await response.json().catch(()=>({}));throw new Error(error.error||'The selected ZIP could not be created ('+response.status+').')}
 const blob=await response.blob();if(!blob.size||!(response.headers.get('content-type')||'').includes('application/zip'))throw new Error('The server did not return a valid ZIP archive.');
 downloadP(filename,blob);notifyP('Selected files are ready to download.');
}
async function exportBotSourceP(button){
 if(button?.disabled)return;
 if(button)button.disabled=true;
 try{
  const response=await fetch(API+'/files/export',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/zip'}});
  if(!response.ok){
   const type=response.headers.get('content-type')||'';
   const error=type.includes('application/json')?await response.json().catch(()=>({})): {};
   throw new Error(error.error||'The source ZIP could not be created ('+response.status+').');
  }
  const blob=await response.blob();
  if(!blob.size||!((response.headers.get('content-type')||'').includes('application/zip')))throw new Error('The server did not return a valid source ZIP.');
  downloadP('aharane-source.zip',blob);
  notifyP('Full Aharane source ZIP is ready to download.');
 }catch(error){notifyP(error.message)}
 finally{if(button)button.disabled=false}
}
async function loadPackagesP(){
 try{const r=await apiP('files/packages');P.packageError='';return r.packages||[]}
 catch(error){P.packageError=error.message||'Saved ZIP packages could not be loaded.';throw error}
}
function updateUploadProgressP(){
 let holder=Q('#prod-upload-progress'),label=Q('#prod-upload-label'),bar=Q('#prod-upload-bar');
 if(P.uploadProgress&&!holder&&S.tab==='files'){
  holder=document.createElement('div');holder.id='prod-upload-progress';holder.className='card';
  holder.style.cssText='padding:12px;margin:12px 0';
  holder.innerHTML='<div class="d" id="prod-upload-label"></div><div class="pbar" style="margin-top:8px"><i id="prod-upload-bar" style="width:0"></i></div>';
  const host=Q('#view'),list=host?.querySelector('.card.list');
  if(list)host.insertBefore(holder,list);else host?.appendChild(holder);
  label=Q('#prod-upload-label');bar=Q('#prod-upload-bar');
 }
 if(label&&P.uploadProgress){
  label.textContent=(P.uploadProgress.stage==='preparing'?'Preparing ':'Uploading ')+P.uploadProgress.filename+' · '+P.uploadProgress.completed+' of '+P.uploadProgress.total+' parts';
  if(bar)bar.style.width=Math.round(P.uploadProgress.completed/P.uploadProgress.total*100)+'%';
 }
 if(!P.uploadProgress)holder?.remove();
}
async function uploadZipP(file){
 if(file.size<22||file.size>50*1024*1024)throw new Error('ZIP files must be no larger than 50 MB.');
 const count=Math.ceil(file.size/1048576);
 P.uploadProgress={filename:file.name,completed:0,total:count,stage:'preparing'};updateUploadProgressP();
 try{
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  const sum=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join(''),id=crypto.randomUUID();
  P.uploadProgress.stage='uploading';updateUploadProgressP();
  await apiP('update/upload/start',{method:'POST',body:pack({updateId:id,filename:file.name,size:file.size,totalChunks:count,sha256:sum})});
  for(let i=0;i<count;i++){
   const bytes=new Uint8Array(await file.slice(i*1048576,(i+1)*1048576).arrayBuffer());let binary='';
   for(let j=0;j<bytes.length;j+=0x8000)binary+=String.fromCharCode(...bytes.subarray(j,j+0x8000));
   await apiP('update/upload/chunk',{method:'POST',body:pack({updateId:id,index:i,data:btoa(binary)})});
   P.uploadProgress.completed=i+1;updateUploadProgressP();
  }
  P.uploadProgress.stage='validating';updateUploadProgressP();
  const result=await apiP('update/validate',{method:'POST',body:pack({updateId:id})});
  P.packages=await loadPackagesP();return result;
 }finally{P.uploadProgress=null;updateUploadProgressP()}
}
async function pollUpdateP(){
 let lastError=null;
 for(let i=0;i<360;i++){
  await new Promise(r=>setTimeout(r,2000));
  try{
   const status=await apiP('update/status');
   lastError=null;
   if(['succeeded','failed','rolled_back','rollback_failed'].includes(status.update?.status))return status.update;
  }catch(error){
   lastError=error;
   if(error.status===401||error.status===403)throw error;
   if(error.status&&error.status<500&&error.status!==429)throw error;
  }
 }
 if(lastError)throw new Error('Update status is still unreachable after the restart window. Reopen Studio and check Update status before retrying; the deployment may still have completed.');
 throw new Error('The update did not reach a final status within the 12-minute monitoring window. Check Update status before retrying.');
}
async function deployPackageP(id){
 const pkg=P.packages.find(x=>x.updateId===id);if(!pkg)return;
 if(!confirm('Update Aharane to version '+pkg.version+'? The service will restart. WhatsApp sessions and persistent data are preserved.'))return;
 await apiP('update/deploy',{method:'POST',body:pack({updateId:id,confirm:true})});notifyP('Preparing update…');
 const result=await pollUpdateP();notifyP(result.message||result.status);await refreshRuntimeP();P.packages=await loadPackagesP();render();
}
function packagePageP(){
 const rows=P.packages.map(p=>'<div class="row"><span class="ic">'+ico('file')+'</span><span class="grow"><div class="t">'+escP(p.filename)+'</div><div class="d">v'+escP(p.version)+' · '+Number(p.fileCount||0)+' files</div></span><button class="more" data-package="'+escP(p.updateId)+'">⋮</button></div>').join('');
 const body=P.packageError?'<div class="empty">Saved packages could not be loaded: '+escP(P.packageError)+'<div class="btns"><button class="btn sm" id="prod-retry-packages">Retry</button></div></div>':(rows||'<div class="empty">No ZIP update packages saved.</div>');
 return '<button class="btn sm" onclick="S.path=[];render()">Back to files</button><h1 style="margin-top:14px">Update packages</h1><p class="sub">Validated Aharane ZIP packages. Use the three-dot menu to update the bot.</p><div class="card list">'+body+'</div>';
}
window.openPackagePageP=()=>{S.path=['updates'];S.ed=false;render()};
async function applyFilesP(){
 const editor=Q('#ed');
 if(editor)scheduleFileAutosaveP(S.cur,editor.value,0);
 if(!confirm('Apply staged source changes and restart Aharane?'))return;
 try{
  const flushed=await flushAllFileAutosavesP();
  if(!flushed||fileLocalDraftsP.size||fileAutosaveConflictsP.size){
   throw new Error('Some edits are still saved only on this phone or need conflict review. Resolve them before applying.');
  }
  await apiP('files/apply',{method:'POST',body:pack({confirm:true})});
  notifyP('Applying staged changes…');await pollUpdateP();await refreshRuntimeP();render();
 }catch(error){notifyP(error.message)}
}
async function recoverFilesP(){
 const editor=Q('#ed'),editorPath=editor?S.cur:'',editorContent=editor?editor.value:null;
 if(!confirm('Recover the saved draft onto the current Aharane source? Your staged changes will be kept. The running bot will not be restarted.'))return;
 try{
  if(editorPath&&editorContent!==null)scheduleFileAutosaveP(editorPath,editorContent,0);
  const flushed=await flushAllFileAutosavesP();
  if(!flushed)throw new Error('Some edits are still waiting to save. Keep the editor open and retry recovery after the save succeeds.');
  const result=await apiP('files/recover',{method:'POST',body:pack({confirm:true})});
  P.stale=false;P.pending=true;P.changedCount=Number(result.changedCount)||P.changedCount;
  P.fileData.clear();
  if(editorPath&&editorContent!==null){
   await loadSourceFileP(editorPath);
   scheduleFileAutosaveP(editorPath,editorContent,0);
   const ok=await flushFileAutosaveP(editorPath);
   if(!ok)throw new Error('The staged draft was recovered, but the editor text still needs saving. Your device copy remains available.');
  }
  try{await loadTreeP(currentPathP())}
  catch{S.path=[];await loadTreeP('')}
  render();
  notifyP(result.message||'The saved draft was recovered.');
 }catch(error){notifyP(error.message)}
}
async function discardFilesP(){
 if(!confirm('Discard all staged server changes and unsent device drafts? This cannot be undone. The running Aharane version will not be changed.'))return;
 for(const timer of fileAutosaveTimersP.values())clearTimeout(timer);
 fileAutosaveTimersP.clear();
 while(fileAutosaveBusyP.size)await new Promise(resolve=>setTimeout(resolve,25));
 for(const timer of fileAutosaveTimersP.values())clearTimeout(timer);
 fileAutosaveTimersP.clear();
 fileAutosaveQueuedP.clear();
 try{
  await apiP('files/discard',{method:'POST',body:pack({confirm:true})});
  fileAutosaveConflictsP.clear();fileLocalDraftsP.clear();persistFileLocalDraftsP();P.fileData.clear();
  P.pending=false;P.stale=false;P.changedCount=0;
  await loadTreeP(currentPathP());render();notifyP('Staged server and device drafts discarded');
 }catch(error){
  // The server may be unreachable. Restore the retry queue from the still-kept
  // device copies so a failed discard never strands the user's edits.
  for(const [path,draft] of fileLocalDraftsP)scheduleFileAutosaveP(path,draft.content,1000);
  notifyP(error.message);
 }
}
function localDraftBannerP(){
 if(!fileAutosaveConflictsP.has(S.cur))return '';
 return '<div class="note" style="margin:12px 0;padding:12px"><strong>A newer server version exists.</strong><p class="sub">Your unsent copy is preserved on this phone. You can restore it over the staged server version or keep the server version.</p><div class="btns"><button class="btn p" id="prod-restore-device-draft">Restore device draft</button><button class="btn" id="prod-keep-server-version">Keep server version</button></div></div>';
}
function staleDraftBannerP(){
 if(!P.stale)return '';
 return '<div class="note" style="margin:12px 0;padding:12px"><strong>Saved draft is from an older Aharane release.</strong><p class="sub">Your draft is still on the server. Recover it onto the current source before applying it. Recovery keeps your staged file changes and does not restart the bot.</p><div class="btns"><button class="btn p" id="prod-recover-files">Recover draft</button><button class="btn" id="prod-discard-stale-files">Discard draft</button></div></div>';
}
function filesScreenP(){
 const staleBanner=staleDraftBannerP();
 if(S.path[0]==='updates')return staleBanner+packagePageP();
 if(S.ed){
  const editorMarkup=editorOld().replace('id="es">Saved</span>','id="es">Autosave on</span>');
  const conflictLocked=fileAutosaveConflictsP.has(S.cur)
   ?editorMarkup.replace('<textarea class="editor" id="ed"','<textarea class="editor" id="ed" readonly aria-readonly="true"')
   :editorMarkup;
  return conflictLocked+localDraftBannerP()+staleBanner+'<div class="btns"><button class="btn" id="prod-file-save">Save now</button><button class="btn" id="prod-file-download">Download</button></div>';
 }
 let html=filesBase();
 if(!S.path.length){
  const packages=P.packageError
   ?'<p class="sub" id="package-load-error">Saved ZIP packages unavailable: '+escP(P.packageError)+'</p><div class="btns"><button class="btn sm" id="prod-retry-packages">Retry package list</button></div>'
   :'<p class="sub">'+P.packages.length+' saved ZIP package(s)</p>';
  const staged=P.pending?(P.stale
   ?'<div class="d">'+P.changedCount+' staged item(s) awaiting recovery</div>'
   :'<div class="btns"><button class="btn p" id="prod-apply-files">Apply staged changes</button><button class="btn" id="prod-discard-files">Discard staged changes</button><span class="d">'+P.changedCount+' changed item(s)</span></div>'):'';
  html+='<h2>Update packages <button class="btn sm" onclick="openPackagePageP()">View all</button></h2>'+packages+staged;
  if(P.filesError)html+='<div class="note">Could not load this folder: '+escP(P.filesError)+' <button class="btn sm" id="prod-retry-files">Retry</button></div>';
  if(P.uploadProgress)html+='<div class="card" style="padding:12px;margin-top:14px"><div class="d" id="prod-upload-label"></div><div class="pbar" style="margin-top:8px"><i id="prod-upload-bar" style="width:0"></i></div></div>';
 }
 return staleBanner+html;
}
function filePathP(name){return [currentPathP(),name].filter(Boolean).join('/')}
async function openLiveFileP(name){
 const path=filePathP(name),remote=await loadSourceFileP(path);
 openFileBase(name);
 const editor=Q('#ed'),draft=fileLocalDraftsP.get(path);
 if(!editor||!draft)return;
 if(draft.content===remote.content){removeFileLocalDraftP(path);fileAutosaveConflictsP.delete(path);return}
 if(draft.baseSha256===remote.sha256){
  editor.value=draft.content;
  updateSourceMemoryP(path,draft.content);
  scheduleFileAutosaveP(path,draft.content);
  setFileEditorStatusP(path,'Recovered unsent device draft · autosaving…');
 }else{
  fileAutosaveConflictsP.add(path);
  setFileEditorStatusP(path,'Device draft kept · server version changed');
  render();
 }
}
function setFileEditorStatusP(path, message) {
 if (S.cur !== path) return;
 const status=Q('#es');if(status)status.textContent=message;
}
function updateSourceMemoryP(path, content) {
 const parts=path.split('/'),name=parts.pop();let dir=fs;
 for(const part of parts){if(!dir[part]||typeof dir[part]!=='object')return;dir=dir[part]}
 dir[name]=content;
 const previous=P.fileMeta.get(path)||{};
 P.fileMeta.set(path,{...previous,path,name,type:'file',size:new Blob([content]).size,modified:new Date().toISOString(),readOnly:false});
}
async function queueDeviceDraftForSaveP(path){
 const draft=fileLocalDraftsP.get(path);
 if(!draft)return true;
 if(fileAutosaveQueuedP.has(path)||fileAutosaveBusyP.has(path))return true;
 let data=P.fileData.get(path);
 try{if(!data)data=await loadSourceFileP(path)}
 catch{
  fileAutosaveConflictsP.add(path);
  if(S.ed&&S.cur===path)render();
  return false;
 }
 if(!draft.baseSha256||draft.baseSha256!==data.sha256){
  fileAutosaveConflictsP.add(path);
  if(S.ed&&S.cur===path)render();
  return false;
 }
 if(draft.content===data.content){removeFileLocalDraftP(path);return true}
 scheduleFileAutosaveP(path,draft.content,0);
 return true;
}
function clearFileAutosaveTimerP(path){
 const timer=fileAutosaveTimersP.get(path);
 if(timer){clearTimeout(timer);fileAutosaveTimersP.delete(path)}
}
function scheduleFileAutosaveP(path, content, delay=1000, options={}) {
 const data=P.fileData.get(path),previous=fileAutosaveQueuedP.get(path);
 const job={path,content,baseSha256:previous?.baseSha256||data?.sha256||'',allowEmpty:Boolean(options.allowEmpty)};
 fileAutosaveQueuedP.set(path,job);
 const localOk=saveFileLocalDraftP(path,content,job.baseSha256);
 clearFileAutosaveTimerP(path);
 setFileEditorStatusP(path,localOk?'Unsaved changes · autosaving…':'Unsaved changes · device backup unavailable');
 if(delay>=0){
  const timer=setTimeout(()=>{fileAutosaveTimersP.delete(path);void flushFileAutosaveP(path)},delay);
  fileAutosaveTimersP.set(path,timer);
 }
}
async function flushFileAutosavePathP(path){
 clearFileAutosaveTimerP(path);
 if(fileAutosaveBusyP.has(path)){
  while(fileAutosaveBusyP.has(path))await new Promise(resolve=>setTimeout(resolve,25));
 }
 const job=fileAutosaveQueuedP.get(path);
 if(!job)return true;
 const data=P.fileData.get(path);
 if(!data){
  setFileEditorStatusP(path,'Autosave paused · reopen this file to retry');
  return false;
 }
 if(job.content===data.content){
  fileAutosaveQueuedP.delete(path);
  removeFileLocalDraftP(path);
  setFileEditorStatusP(path,'Autosaved to server (staged)');
  return true;
 }
 if(job.content===''&&data.content!==''&&!job.allowEmpty){
  setFileEditorStatusP(path,'Empty file · press Save now to confirm');
  return false;
 }
 fileAutosaveQueuedP.delete(path);
 fileAutosaveBusyP.add(path);
 const button=S.cur===path?Q('#prod-file-save'):null;if(button)button.disabled=true;
 try{
  let verified=null,saveResult=null,lastError=null;
  try{
   saveResult=await apiP('files/content',{method:'PUT',body:pack({path,content:job.content,expectedSha256:data.sha256})});
   verified=await apiP('files/preview?item='+encodeURIComponent(path));
   if(verified.content!==job.content||verified.sha256!==saveResult.sha256)throw new Error('The server read-back did not match the saved content.');
  }catch(error){
   lastError=error;
   // The write may have completed even when the HTTP response was lost or
   // the journal write failed. Verify before retrying or showing failure.
   try{
    const observed=await apiP('files/preview?item='+encodeURIComponent(path));
    if(observed.content===job.content)verified=observed;
    else{
     P.fileData.set(path,observed);
     updateSourceMemoryP(path,observed.content);
     fileAutosaveConflictsP.add(path);
     throw lastError;
    }
   }catch{throw lastError}
  }
  P.fileData.set(path,verified);
  updateSourceMemoryP(path,verified.content);
  P.pending=true;
  P.changedCount=Math.max(P.changedCount,Number(saveResult?.changedCount)||1);
  const currentDraft=fileLocalDraftsP.get(path);
  if(currentDraft?.content===job.content)removeFileLocalDraftP(path);
  else if(currentDraft){
   fileLocalDraftsP.set(path,{...currentDraft,baseSha256:verified.sha256,updatedAt:Date.now()});
   persistFileLocalDraftsP();
   const newer=fileAutosaveQueuedP.get(path);
   if(newer)fileAutosaveQueuedP.set(path,{...newer,baseSha256:verified.sha256});
  }
  if(fileAutosaveQueuedP.has(path)){
   setFileEditorStatusP(path,'Newer edits · autosaving…');
  }else{
   const editor=S.cur===path?Q('#ed'):null;
   setFileEditorStatusP(path,editor&&editor.value!==job.content?'Newer edits · autosaving…':'Autosaved to server (staged)');
   const count=Q('#ec');if(count&&S.cur===path)count.textContent=job.content.split('\n').length+' lines';
  }
  return true;
 }catch(error){
  const newer=fileAutosaveQueuedP.get(path);
  if(!newer||newer.content===job.content)fileAutosaveQueuedP.set(path,job);
  const message=String(error?.message||error).slice(0,110);
  setFileEditorStatusP(path,fileAutosaveConflictsP.has(path)||/changed after you opened|version check/i.test(message)
   ?'Save conflict · device draft preserved for review'
   :'Autosave failed · draft kept on this device: '+message);
  if(fileAutosaveConflictsP.has(path)&&S.cur===path)render();
  return false;
 }finally{
  fileAutosaveBusyP.delete(path);
  if(button)button.disabled=false;
  if(fileAutosaveQueuedP.has(path)&&fileAutosaveQueuedP.get(path).content!==job.content&&!fileAutosaveConflictsP.has(path)){
   const timer=setTimeout(()=>{fileAutosaveTimersP.delete(path);void flushFileAutosaveP(path)},150);
   fileAutosaveTimersP.set(path,timer);
  }
 }
}
async function flushFileAutosaveP(path){
 const targets=Array.isArray(path)?path:(path?[path]:[...new Set([...fileAutosaveQueuedP.keys(),...fileAutosaveBusyP])]);
 const results=await Promise.all([...new Set(targets)].map(flushFileAutosavePathP));
 return results.every(Boolean);
}
async function flushFilePathsP(paths){
 const roots=[...new Set(paths||[])].filter(Boolean);
 const devicePaths=[...fileLocalDraftsP.keys()].filter(path=>roots.some(root=>path===root||path.startsWith(root+'/')));
 for(const path of devicePaths){
  if(fileAutosaveConflictsP.has(path)||!await queueDeviceDraftForSaveP(path))return false;
 }
 const affected=[...new Set([...fileAutosaveQueuedP.keys(),...fileAutosaveBusyP])].filter(path=>roots.some(root=>path===root||path.startsWith(root+'/')));
 const ok=await flushFileAutosaveP(affected);
 return ok&&affected.every(path=>!fileAutosaveQueuedP.has(path)&&!fileAutosaveBusyP.has(path))&&
  ![...fileLocalDraftsP.keys()].some(path=>roots.some(root=>path===root||path.startsWith(root+'/'))) &&
  ![...fileAutosaveConflictsP].some(path=>roots.some(root=>path===root||path.startsWith(root+'/')));
}
function clearFileDraftSubtreeP(path){
 for(const key of [...fileLocalDraftsP.keys()])if(key===path||key.startsWith(path+'/'))removeFileLocalDraftP(key);
 for(const key of [...P.fileData.keys()])if(key===path||key.startsWith(path+'/'))P.fileData.delete(key);
 for(const key of [...fileAutosaveQueuedP.keys()])if(key===path||key.startsWith(path+'/'))fileAutosaveQueuedP.delete(key);
 for(const key of [...fileAutosaveConflictsP])if(key===path||key.startsWith(path+'/'))fileAutosaveConflictsP.delete(key);
}
async function flushAllFileAutosavesP(){
 for(const path of [...fileLocalDraftsP.keys()]){
  if(fileAutosaveConflictsP.has(path)||!await queueDeviceDraftForSaveP(path))return false;
 }
 const ok=await flushFileAutosaveP();
 return ok&&fileAutosaveQueuedP.size===0&&fileLocalDraftsP.size===0&&fileAutosaveConflictsP.size===0;
}
async function restoreDeviceDraftP(){
 const path=S.cur,draft=fileLocalDraftsP.get(path),editor=Q('#ed'),data=P.fileData.get(path);
 if(!draft||!editor||!data)return;
 if(!confirm('Restore the copy saved on this phone over the current staged server file? The draft on this phone will be kept until the new save is verified.'))return;
 if(draft.content===''&&data.content!==''&&!confirm('This will replace the server file with an empty file. Continue?'))return;
 editor.value=draft.content;updateSourceMemoryP(path,draft.content);
 scheduleFileAutosaveP(path,draft.content,0,{allowEmpty:true});
 const ok=await flushFileAutosaveP(path);
 if(ok){fileAutosaveConflictsP.delete(path);render()}else render();
}
function keepServerFileP(){
 const path=S.cur;
 clearFileAutosaveTimerP(path);
 fileAutosaveQueuedP.delete(path);
 const server=P.fileData.get(path);
 if(server)updateSourceMemoryP(path,server.content);
 fileAutosaveConflictsP.delete(path);
 removeFileLocalDraftP(path);
 notifyP('Kept the server version; the device draft was removed.');
 render();
}
async function saveLiveFileP(){
 const editor=Q('#ed'),path=S.cur,data=P.fileData.get(path);
 if(!editor||!data){notifyP('Could not find the open file editor. Reopen the file and try again.');return}
 const content=editor.value;
 if(!content&&data.content&&!confirm('This will replace the existing file with an empty file. Continue?'))return;
 scheduleFileAutosaveP(path,content,0,{allowEmpty:true});
 const ok=await flushFileAutosaveP(path);
 if(ok)notifyP('File saved and verified on the server');
}
function createLiveFileP(type){
 ask(type==='folder'?'New folder':'New file','','Create',async name=>{
  try{await apiP('files',{method:'POST',body:pack({parentPath:currentPathP(),name,type,content:type==='file'?'':''})});await loadTreeP(currentPathP());render()}
  catch(error){notifyP(error.message)}
 });
}
function bindLiveSelectionP(){
 const d=node(S.path),ca=Q('#ca');
 if(ca)ca.onchange=()=>{
  S.ks.forEach(key=>S.sel[key]=ca.checked);
  document.querySelectorAll('[data-ck]').forEach(input=>input.checked=ca.checked);
  selUI();
 };
 document.querySelectorAll('[data-ck]').forEach(input=>input.onchange=()=>{
  S.sel[input.dataset.ck]=input.checked;
  selUI();
 });
 const selected=()=>selK(node(S.path)).map(name=>[...S.path,name].filter(Boolean).join('/'));
 const bd=Q('#bd');if(bd)bd.onclick=()=>{
  const paths=selected();if(!paths.length)return;
  if(!confirm('Delete '+paths.length+' selected item(s)? The change will be staged.'))return;
  void (async()=>{
   try{
    if(!await flushFilePathsP(paths))throw new Error('Save pending edits before deleting the selected items.');
    await apiP('files/delete',{method:'POST',body:pack({paths})});
    for(const path of paths)clearFileDraftSubtreeP(path)
    S.sel={};await loadTreeP(currentPathP());render();notifyP('Selected items deleted and staged');
   }catch(error){notifyP(error.message)}
  })();
 };
 const bm=Q('#bm');if(bm)bm.onclick=()=>ask('Move selected items to folder (for example commands, or root)','','Move',async value=>{
  const paths=selected();if(!paths.length)return;
  try{
   if(!await flushFilePathsP(paths))throw new Error('Save pending edits before moving the selected items.');
   await apiP('files/move',{method:'POST',body:pack({paths,destination:value==='root'||value==='/'?'':value})});
   for(const path of paths)clearFileDraftSubtreeP(path)
   S.sel={};await loadTreeP(currentPathP());render();notifyP('Selected items moved and staged');
  }catch(error){notifyP(error.message)}
 });
 const bz=Q('#bz');if(bz)bz.onclick=()=>exportSelectionZipP(selected(),'aharane-selection.zip').catch(error=>notifyP(error.message));
}
function fileMenuP(name,button){
 closePop();const path=filePathP(name),folder=typeof node(S.path)[name]==='object',actions=folder?['Rename','Move','Download as ZIP']:['Rename','Move','Download','Delete'];
 const popup=document.createElement('div');popup.id='pop';popup.className='pop';popup.setAttribute('role','menu');
 popup.innerHTML=actions.map(a=>'<button role="menuitem" data-file-action="'+a+'"'+(a==='Delete'?' class="del"':'')+'>'+a+'</button>').join('');
 document.body.appendChild(popup);const r=button.getBoundingClientRect(),h=popup.offsetHeight,w=popup.offsetWidth;
 popup.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px';popup.style.top=r.bottom+h+8>innerHeight?Math.max(8,r.top-h-2)+'px':r.bottom+2+'px';
 popup.onclick=async e=>{
  const a=e.target.dataset.fileAction;if(!a)return;closePop();
  try{
   if(a==='Rename')ask('Rename',name,'Save',async value=>{try{if(!await flushFilePathsP([path]))throw new Error('Save the pending edits before renaming this item.');await apiP('files/rename',{method:'POST',body:pack({path,name:value})});await loadTreeP(currentPathP());render()}catch(error){notifyP(error.message)}});
   else if(a==='Move')ask('Move to folder (for example commands or private-commands)','commands','Move',async value=>{try{if(!await flushFilePathsP([path]))throw new Error('Save the pending edits before moving this item.');await apiP('files/move',{method:'POST',body:pack({path,destination:value==='root'?'':value})});await loadTreeP(currentPathP());render()}catch(error){notifyP(error.message)}});
   else if(a==='Download as ZIP'){await exportSelectionZipP([path],name+'.zip')}
   else if(a==='Download'){await downloadSourceFileP(path,name);notifyP('Download started')}
   else if(a==='Delete'){if(!confirm('Delete '+name+'? The change will be staged.'))return;if(!await flushFilePathsP([path]))throw new Error('Save the pending edits before deleting this item.');await apiP('files/delete',{method:'POST',body:pack({paths:[path]})});clearFileDraftSubtreeP(path);await loadTreeP(currentPathP());render()}
  }catch(error){notifyP(error.message)}
 };
}
function packageMenuP(id,button){
 closePop();const popup=document.createElement('div');popup.id='pop';popup.className='pop';popup.innerHTML='<button data-package-action="Update bot">Update bot</button><button class="del" data-package-action="Remove">Remove</button>';document.body.appendChild(popup);
 const r=button.getBoundingClientRect(),w=popup.offsetWidth,h=popup.offsetHeight;popup.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px';popup.style.top=r.bottom+h+8>innerHeight?Math.max(8,r.top-h-2)+'px':r.bottom+2+'px';
 popup.onclick=async e=>{const a=e.target.dataset.packageAction;if(!a)return;closePop();try{if(a==='Update bot')await deployPackageP(id);else if(a==='Remove'&&confirm('Remove this saved ZIP package?')){await apiP('files/packages/remove',{method:'POST',body:pack({updateId:id})});P.packages=await loadPackagesP();render()}}catch(error){notifyP(error.message)}};
}
function accountViewP(){
 const rows=['private','public'].map(id=>{
  const a=P.runtime?.accounts?.[id]||{},state=a.connected?'Connected':a.state||'Offline';
  const pairLabel=a.registered?(a.connected?'Replace link':'Pair again'):['needs-pairing','reconnect-exhausted'].includes(a.state)?'Re-pair':'Link account';
  const pairButton='<button class="btn sm p" data-pair-account="'+id+'">'+pairLabel+'</button>';
  const actions=a.connected
   ?'<button class="btn sm" data-account="'+id+'" data-action="restart">Restart session</button><button class="btn sm d" data-account="'+id+'" data-action="stop">Stop session</button>'
   :a.registered?'<button class="btn sm" data-account="'+id+'" data-action="reconnect">Reconnect</button>':'';
  return '<div class="row"><span class="av">'+(id==='private'?'P':'A')+'<i class="st av-dot '+(a.connected?'':'off')+'"></i></span><span class="grow"><div class="t">'+(id==='private'?'Private account':'Public account')+'</div><div class="d">'+escP(state)+' · '+(a.registered?'Paired':'Not paired')+'</div></span>'+pairButton+'</div>'+(actions?'<div class="row" style="padding-left:64px;flex-wrap:wrap">'+actions+'</div>':'');
 }).join('');
 const privateOwner=P.owners.privateOwnerNumber||P.owners.ownerNumber||'';
 const publicOwner=P.owners.publicOwnerNumber||'';
 return '<button class="btn sm" onclick="S.sub=null;render()">Back to Home</button><h1 style="margin-top:14px">Accounts</h1><p class="sub">Two independent WhatsApp sessions with separate connection status.</p><div class="card list">'+rows+'</div><h2>Owners</h2><p class="sub">Private and Public Owner numbers are independent. The Public Owner may equal its own paired WhatsApp number. Ordinary Public users do not need an allow-list.</p><div class="card list" style="padding:14px"><label class="d" for="owner-private">Private Owner phone number</label><input class="field" id="owner-private" value="'+escP(privateOwner)+'" inputmode="numeric"><div class="env"><label class="d" for="owner-public">Public Owner phone number</label><input class="field" id="owner-public" value="'+escP(publicOwner)+'" inputmode="numeric"></div><div class="env"><label class="d" for="owner-public-bot">Public bot WhatsApp number</label><input class="field" id="owner-public-bot" value="'+escP(P.owners.publicBotNumber||'')+'" disabled><p class="d" style="white-space:normal;margin-top:6px">Change this under Configuration → Public account.</p></div><div class="btns"><button class="btn p" id="save-owners">Save owner settings</button></div></div>';
}

function pairStatusLabelP(a){
 if(a.connected)return 'Connected';
 if(a.state==='needs-pairing')return 'Needs re-pairing';
 if(a.state==='reconnect-exhausted')return 'Three reconnect attempts failed · repair required';
 if(a.registered)return 'Paired · offline';
 const labels={'not-paired':'Not paired',pairing:'Waiting for WhatsApp',connecting:'Connecting to WhatsApp',disconnected:'Connection closed',stopped:'Stopped',degraded:'Connection needs attention'};
 return labels[a.state]||a.state||'Not paired';
}
function pairErrorTextP(error){
 const message=String(error?.message||'Pairing could not be completed.');
 if(/connection closed/i.test(message))return 'WhatsApp closed the pairing connection. Aharane refreshed the account status; retry when WhatsApp is reachable.';
 return message;
}
async function refreshPairViewAfterFailureP(){
 const id=accts[S.pi]?.slot==='public'?'public':'private',before=P.runtime?.accounts?.[id]||{};
 try{await refreshRuntimeP()}catch{}
 const after=P.runtime?.accounts?.[id]||{};
 if(S.tab==='home'&&S.sub==='pair'&&(before.state!==after.state||before.registered!==after.registered||before.connected!==after.connected))render();
}
function pairViewP(){
 const id=accts[S.pi]?.slot==='public'?'public':'private',a=P.runtime?.accounts?.[id]||{};
 const accountLabel=id==='public'?'Public':'Private';
 const number=id==='private'?(P.owners.ownerNumber||P.owners.privateOwnerNumber):P.owners.publicBotNumber;
 const phone=String(number||'').replace(/\D/g,'');
 const isQr=S.pm==='qr';
 const active=Boolean(!a.pairingError&&!a.pairingSucceeded&&(a.pairingInProgress||S.pin||S.qrRequested));
 const statusKind=a.pairingError?'error':(a.pairingSucceeded||a.connected)?'connected':active?'waiting':'idle';
 const statusLabel=a.pairingSucceeded?'Connected':pairStatusLabelP(a);
 const steps=isQr
  ?['Open WhatsApp on the phone you want to link.','Go to Settings, then Linked devices.','Choose Link a device and scan the QR code shown here.']
  :['Open WhatsApp on the phone you want to link.','Go to Settings, then Linked devices.','Choose Link with phone number and enter the pairing code.'];
 const stepMarkup=steps.map((step,index)=>'<li><span class="wa-pair-step-number">'+(index+1)+'</span><span>'+step+'</span></li>').join('');
 let notice='';
 if(a.pairingSucceeded){
  notice='<div class="wa-pair-notice success" role="status"><span class="wa-pair-notice-icon" aria-hidden="true">✓</span><div><strong>WhatsApp is connected</strong><p>The new WhatsApp session is active. The previous authentication was retained.</p></div></div>';
 }else if(a.pairingError){
  notice='<div class="wa-pair-notice error" role="alert"><span class="wa-pair-notice-icon" aria-hidden="true">!</span><div><strong>Pairing needs attention</strong><p>'+escP(a.pairingError)+'</p></div></div>';
 }else if(a.registered){
  notice='<div class="wa-pair-notice connected" role="status"><span class="wa-pair-notice-icon" aria-hidden="true">✓</span><div><strong>'+(a.connected?'Your current session is connected':'This account was linked before')+'</strong><p>Your current WhatsApp session stays available until the replacement link has connected successfully.</p></div></div>';
 }
 let methodPanel='';
 if(!phone){
  methodPanel='<div class="wa-pair-empty"><span class="wa-pair-empty-icon" aria-hidden="true">＋</span><strong>Add the WhatsApp number first</strong><p>Save the '+(id==='private'?'Private Owner':'Public bot')+' number in Configuration. Aharane will use that saved number for pairing.</p><button class="btn p" id="pair-open-config" type="button">Open Configuration</button></div>';
 }else if(a.pairingSucceeded){
  methodPanel='<div class="wa-pair-success-panel"><span class="wa-pair-success-mark" aria-hidden="true">✓</span><strong>Connection complete</strong><p>Your '+accountLabel.toLowerCase()+' WhatsApp account is now linked to Aharane.</p></div>';
 }else if(isQr){
  const qrContent=S.qrRequested&&!a.pairingError
   ?'<span class="wa-pair-spinner" aria-hidden="true"></span><span>Preparing your QR code…</span>'
   :'<span class="wa-pair-qr-placeholder">Your QR code will appear here after you request it.</span>';
  methodPanel='<div class="wa-pair-method-copy"><span class="wa-pair-kicker">SCAN WITH WHATSAPP</span><p>On the phone you want to link, open WhatsApp → Linked devices → Link a device.</p></div>'+
   '<div class="wa-pair-qr-frame" id="prod-qr-panel" role="status" aria-live="polite">'+qrContent+'</div>'+
   '<button class="btn p wa-pair-primary" id="prod-qr-request" type="button" '+(S.qrRequested&&!qrSeenP?'disabled':'')+'>'+(S.qrRequested&&!qrSeenP?'Preparing QR code…':qrSeenP?'Request fresh QR code':'Get QR code')+'</button>'+
   '<p class="wa-pair-footnote">Keep this QR code private. Only scan it from the WhatsApp account you want to connect.</p>';
 }else{
  const code=String(S.pin||'').trim();
  const codePanel=code
   ?'<div class="wa-pair-code-display" role="group" aria-label="Pairing code"><strong>'+escP(code)+'</strong></div>'+
    '<div class="wa-pair-code-actions"><button class="btn" id="prod-copy-code" type="button">Copy code</button><button class="btn" id="prod-pair-code" type="button">Request new code</button></div>'
   :'<button class="btn p wa-pair-primary" id="prod-pair-code" type="button">Get pairing code</button>';
  methodPanel='<div class="wa-pair-method-copy"><span class="wa-pair-kicker">LINK WITH PHONE NUMBER</span><p>On the phone you want to link, open WhatsApp → Linked devices → Link with phone number.</p></div>'+
   (code?'<div class="wa-pair-code-label">Enter this code in WhatsApp</div>':'<div class="wa-pair-code-prompt">A pairing code is only requested when you tap the button below.</div>')+
   codePanel+
   '<p class="wa-pair-footnote">Do not share your pairing code. Enter it only on your own WhatsApp phone.</p>';
 }
 const progress=active&&!a.pairingSucceeded
  ?'<div class="wa-pair-progress" role="status"><span class="wa-pair-spinner" aria-hidden="true"></span><span>Waiting for you to confirm the link in WhatsApp…</span></div>'
  :'';
 const cancel=active&&!a.pairingSucceeded
  ?'<button class="btn wa-pair-cancel" id="prod-cancel-pairing" type="button">Cancel pairing attempt</button>'
  :'';
 const numberMarkup=phone
  ?'<div class="wa-pair-number"><span>WhatsApp number</span><strong>+'+escP(phone)+'</strong></div>'
  :'';
 return '<main class="wa-pair-page" aria-labelledby="wa-pair-title">'+
  '<div class="wa-pair-topbar"><button class="wa-pair-back" id="prod-pair-back" type="button"><span aria-hidden="true">‹</span><span>Back</span></button><span class="wa-pair-top-label">WHATSAPP LINK</span></div>'+
  '<section class="wa-pair-intro"><span class="wa-pair-brand-mark" aria-hidden="true">'+ico('home')+'</span><div class="wa-pair-intro-copy"><h1 id="wa-pair-title">Link '+accountLabel+' account</h1><p>Connect your WhatsApp account to Aharane.</p></div><span class="wa-pair-status '+statusKind+'"><i aria-hidden="true"></i>'+escP(statusLabel)+'</span></section>'+
  numberMarkup+
  notice+
  (phone&&!a.pairingSucceeded?'<div class="wa-pair-method-switch" role="tablist" aria-label="Choose a pairing method"><button type="button" role="tab" aria-selected="'+(!isQr)+'" class="'+(isQr?'':'active')+'" data-pm="pin">Pairing code</button><button type="button" role="tab" aria-selected="'+isQr+'" class="'+(isQr?'active':'')+'" data-pm="qr">QR code</button></div>':'')+
  '<div class="wa-pair-layout"><section class="card wa-pair-code-card" aria-label="'+(isQr?'QR code pairing':'Pairing code connection')+'">'+methodPanel+progress+cancel+'</section>'+
  '<section class="card wa-pair-steps"><div class="wa-pair-steps-heading"><span class="wa-pair-kicker">FOLLOW THESE STEPS</span><h2>Finish on your phone</h2><p>Keep WhatsApp open while you complete the link.</p></div><ol>'+stepMarkup+'</ol><div class="wa-pair-security"><span aria-hidden="true">◇</span><p>Only approve a pairing request that you started. Never share a QR code or pairing code with anyone.</p></div></section></div>'+
  ''+
  '</main>';
}

async function getPairCodeP(){
 const id=accts[S.pi]?.slot==='public'?'public':'private';
 const button=Q('#prod-pair-code');if(button)button.disabled=true;
 try{
  const r=await apiP('accounts/'+id+'/pair-code',{method:'POST',body:pack({})});
  S.pin=r.pairingCode;S.qrRequested=false;await refreshRuntimeP();render();startPairMonitorP();
 }catch(error){
  if(button)button.disabled=false;await refreshPairViewAfterFailureP();notifyP(pairErrorTextP(error));
 }
}
let qrSeenP='';
async function readQrP(){
 const id=accts[S.pi]?.slot==='public'?'public':'private';
 try{
  const r=await apiP('accounts/'+id+'/qr'),el=Q('#prod-qr-panel');
  const account=P.runtime?.accounts?.[id];
  if(account){
   if(r.state){account.state=r.state;account.connected=r.state==='connected'}
   if(typeof r.pairingInProgress==='boolean')account.pairingInProgress=r.pairingInProgress;
   if(typeof r.pairingSucceeded==='boolean')account.pairingSucceeded=r.pairingSucceeded;
   if(typeof r.pairingError==='string')account.pairingError=r.pairingError;
  }
  if(r.pairingSucceeded){
   S.qrRequested=false;
   if(el)el.textContent='Replacement session connected.';
   clearInterval(P.qrTimer);P.qrTimer=null;render();return;
  }
  if(r.pairingError){
   S.qrRequested=false;
   if(el)el.textContent=r.pairingError;
   clearInterval(P.qrTimer);P.qrTimer=null;render();return;
  }
  if(S.pm==='qr'&&el){
   const requestButton=Q('#prod-qr-request');
   if(r.qr&&r.qr!==qrSeenP){
    qrSeenP=r.qr;el.innerHTML=qrSvg(r.qr);
    if(requestButton){requestButton.disabled=false;requestButton.textContent='Request fresh QR code'}
   }else if(!r.qr&&!qrSeenP){
    el.textContent='Waiting for WhatsApp to generate the QR you requested…';
    if(requestButton){requestButton.disabled=true;requestButton.textContent='Preparing QR code…'}
   }
  }
 }catch(error){
  S.qrRequested=false;
  const account=P.runtime?.accounts?.[id];
  if(account){account.pairingInProgress=false;account.pairingError=pairErrorTextP(error)}
  if(Q('#prod-qr-panel'))Q('#prod-qr-panel').textContent=pairErrorTextP(error);
  clearInterval(P.qrTimer);P.qrTimer=null;
  await refreshPairViewAfterFailureP();
  if(S.tab==='home'&&S.sub==='pair')render();
 }
}
function startPairMonitorP(){
 if(P.qrTimer)clearInterval(P.qrTimer);
 qrSeenP='';void readQrP();
 P.qrTimer=setInterval(()=>{if(!document.hidden)void readQrP()},1800);
}
function startQrP(){startPairMonitorP()}
function pairAttemptActiveP(){
 const id=accts[S.pi]?.slot==='public'?'public':'private',account=P.runtime?.accounts?.[id]||{};
 if(account.pairingSucceeded)return false;
 return Boolean(S.pin||S.qrRequested||account.pairingInProgress);
}
async function cancelPairingP(options={}){
 const id=accts[S.pi]?.slot==='public'?'public':'private';
 if(P.qrTimer){clearInterval(P.qrTimer);P.qrTimer=null}
 let cancelled=!pairAttemptActiveP();
 if(!cancelled){
  try{
   await apiP('accounts/'+id+'/cancel-pairing',{method:'POST',body:pack({})});
   cancelled=true;
  }catch(error){notifyP(error.message)}
 }
 if(cancelled){
  const account=P.runtime?.accounts?.[id];
  if(account){
   account.pairingInProgress=false;
   account.pairingError='';
   account.pairingSucceeded=false;
   if(account.state==='pairing'||account.state==='connecting'){
    account.state=account.registered?'disconnected':'not-paired';
   }
  }
  S.pin=null;S.qrRequested=false;qrSeenP='';
 }
 if(!options.silent){await refreshRuntimeP();render()}
 return cancelled;
}
async function selectPairMethodP(method){
 if(!['pin','qr'].includes(method)||method===S.pm)return;
 if(pairAttemptActiveP()){
  const cancelled=await cancelPairingP({silent:true});
  if(!cancelled)return;
 }else{
  if(P.qrTimer){clearInterval(P.qrTimer);P.qrTimer=null}
  S.pin=null;S.qrRequested=false;qrSeenP='';
 }
 S.pm=method;render();
}
async function leavePairingP(){
 const target=P.pairReturn||{tab:'home',sub:null};
 if(pairAttemptActiveP())await cancelPairingP({silent:true});
 else{
  if(P.qrTimer){clearInterval(P.qrTimer);P.qrTimer=null}
  S.pin=null;S.qrRequested=false;qrSeenP='';
 }
 if(target.tab==='home'){S.tab='home';S.sub=target.sub??null}
 else{S.tab=target.tab;S.sub=target.sub??null}
 P.pairReturn=null;
 try{await refreshRuntimeP()}catch(error){notifyP('Could not refresh account status: '+error.message)}
 render();
}

async function requestQrP(){
 const id=accts[S.pi]?.slot==='public'?'public':'private',button=Q('#prod-qr-request');
 if(button)button.disabled=true;
 try{await apiP('accounts/'+id+'/qr',{method:'POST',body:pack({})});S.pin=null;S.qrRequested=true;qrSeenP='';render();startQrP()}
 catch(error){if(button)button.disabled=false;await refreshPairViewAfterFailureP();notifyP(pairErrorTextP(error))}
}
async function repairPairP(){
 const id=accts[S.pi]?.slot==='public'?'public':'private';
 if(!confirm('Start a separate replacement pairing attempt? Your existing WhatsApp authentication and session will stay in place until the new link connects.'))return;
 try{await apiP('accounts/'+id+'/repair',{method:'POST',body:pack({})});S.pin=null;S.qrRequested=false;await refreshRuntimeP();render();notifyP('A separate replacement pairing session is ready. Your existing WhatsApp session remains unchanged until the new link connects.')}
 catch(error){await refreshPairViewAfterFailureP();notifyP(error.message)}
}
async function reconnectPairP(){
 const id=accts[S.pi]?.slot==='public'?'public':'private';
 try{await apiP('accounts/'+id+'/reconnect',{method:'POST',body:pack({})});await refreshRuntimeP();render();notifyP('Reconnect requested')}
 catch(error){await refreshPairViewAfterFailureP();notifyP(error.message)}
}
async function saveOwnersP(){
 try{
  const r=await apiP('owners',{method:'PUT',body:pack({
   privateOwnerNumber:Q('#owner-private').value,
   publicOwnerNumber:Q('#owner-public').value,
   publicBotNumber:P.owners.publicBotNumber||''
  })});
  P.owners=r.owners;
  notifyP('Owner settings saved');
  render();
 }catch(error){notifyP(error.message)}
}

function envViewP(){
 const rows=P.env.map((x,i)=>'<div class="env"><label for="e'+i+'">'+escP(x.key)+(x.readOnly?' · Fixed':'')+'</label><input class="field" id="e'+i+'" data-e="'+i+'" value="'+escP(x.value)+'" '+(x.readOnly?'disabled':'')+' autocomplete="off"></div>').join('');
 const empty=P.env.length?'':'<div class="empty" style="margin:12px 0"><strong>No environment values are available yet.</strong><p class="d" style="white-space:normal;margin-top:6px">When the server exposes managed ENV values, they will appear here. Command prefixes remain fixed by Aharane.</p></div>';
 const save=P.env.length?'<div class="btns"><button class="btn p" id="prod-save-env">Save changes</button></div>':'';
 return '<h1>ENV</h1><p class="sub">Managed environment values for the Private and Public accounts. Command prefixes are fixed by Aharane.</p>'+(rows?'<div class="card list">'+rows+'</div>':empty)+save;
}
async function saveEnvP(){try{const r=await apiP('env',{method:'PUT',body:pack({env:P.env.map((x,i)=>({key:x.key,value:envs[i]?.v??x.value}))})});P.env=r.env||[];applyEnvP();render();notifyP('ENV values saved')}catch(error){notifyP(error.message)}}
async function saveConfigP(){
 const button=Q('#csv');if(button)button.disabled=true;
 try{
  const profile=S.cprof==='public'?'public':'private';
  const clean=value=>String(value||'').replace(/\D/g,'');
  const ownerValue=clean(C.owner);
  if(ownerValue&&!/^\d{7,15}$/.test(ownerValue))throw new Error((profile==='private'?'Owner number':'Public bot WhatsApp number')+' must contain 7–15 digits, including the country code.');
  const owners={
   privateOwnerNumber:profile==='private'?ownerValue:(P.owners.privateOwnerNumber||''),
   publicOwnerNumber:P.owners.publicOwnerNumber||'',
   publicBotNumber:profile==='public'?ownerValue:(P.owners.publicBotNumber||'')
  };
  const ownerResult=await apiP('owners',{method:'PUT',body:pack(owners)});
  P.owners=ownerResult.owners||owners;
  cfgSave();
  const result=await apiP('env',{method:'PUT',body:pack({env:envs.map(x=>({key:x.k,value:x.v}))})});
  P.env=result.env||[];
  applyEnvP();
  loadP(profile);
  C=CS[profile];
  C.owner=profile==='private'?(P.owners.ownerNumber||P.owners.privateOwnerNumber||''):(P.owners.publicBotNumber||'');
  C.prefix=profile==='private'?'.':'!';
  C0=JSON.stringify(C);C0S[profile]=C0;
  cfgDirty(false);
  notifyP((profile==='private'?'Private':'Public')+' configuration saved');
  render();
 }catch(error){notifyP(error.message);if(button)button.disabled=false}
}
function storageViewP(){return '<button class="btn sm" onclick="S.sub=null;render()">Back to More</button><h1 style="margin-top:14px">Storage</h1><p class="sub">Server disk and persistent WhatsApp media.</p><div class="card" style="padding:18px"><div class="big" id="disk-used">Loading…</div><div class="d" id="disk-total">Reading server disk usage</div><div class="sbar" style="margin-top:16px"><i id="disk-bar" style="width:0;background:var(--acc)"></i></div><div class="row"><span class="grow t">Free space</span><span class="d" id="disk-free">—</span></div><div class="row"><span class="grow t">Media files</span><span class="d" id="media-count">—</span></div><div class="row"><span class="grow t">Media size</span><span class="d" id="media-size">—</span></div></div>'}
async function loadStorageP(){try{const r=await apiP('storage'),d=r.disk||{},m=r.media||{},total=Number(d.totalBytes||0),used=Number(d.usedBytes||0);if(Q('#disk-used'))Q('#disk-used').textContent=fsz(used);if(Q('#disk-total'))Q('#disk-total').textContent='of '+fsz(total)+' total disk';if(Q('#disk-free'))Q('#disk-free').textContent=fsz(d.freeBytes||0);if(Q('#media-count'))Q('#media-count').textContent=String(m.files||0);if(Q('#media-size'))Q('#media-size').textContent=fsz(m.bytes||0);if(Q('#disk-bar'))Q('#disk-bar').style.width=(total?Math.min(100,used/total*100):0)+'%'}catch(error){if(Q('#disk-used'))Q('#disk-used').textContent='Unavailable';notifyP(error.message)}}
async function activityPageP(){await refreshActivityP();S.sub='act';S.lq='';S.lf='all';S.ln=60;S.lp=false;render()}
async function clearActivityP(){if(!confirm('Clear saved activity history?'))return;try{await apiP('activity',{method:'DELETE'});await refreshActivityP();render()}catch(error){notifyP(error.message)}}
async function loadAppSourceP(path){
 const response=await fetch('/aharane/studio/'+path,{credentials:'same-origin',cache:'no-store'});
 if(!response.ok)throw new Error('Could not load '+path+' from this device.');
 P.appSourcePath=path;P.appSourceContent=await response.text();P.appSourceOriginal=P.appSourceContent;P.appSourceDirty=false;
}
function appSourceViewP(){
 const rows=APP_SOURCE_PATHS.map(path=>'<button class="btn sm '+(P.appSourcePath===path?'p':'')+'" data-app-source="'+path+'">'+path+'</button>').join('');
 return '<button class="btn sm" id="back-from-app-source">Back to More</button><h1 style="margin-top:14px">Studio source</h1><p class="sub">Edit the app files saved on this phone. These changes are local to this device and do not update the bot server.</p><div class="tabs">'+rows+'</div><textarea class="editor" id="app-source-editor" spellcheck="false" aria-label="Studio application source">'+escP(P.appSourceContent||'Loading source…')+'</textarea><div class="status"><span id="app-source-status">'+(P.appSourceDirty?'Unsaved changes':'Saved on this phone')+'</span><span>'+String((P.appSourceContent||'').split('\\n').length)+' lines</span></div><div class="btns"><button class="btn p" id="save-app-source">Save on this phone</button><button class="btn" id="download-app-source">Download</button><button class="btn d" id="reset-app-source">Reset local edits</button></div>';
}
async function openAppSourceP(path){
 S.sub='source';P.appSourcePath=path||P.appSourcePath||'index.html';P.appSourceContent='Loading source…';P.appSourceDirty=false;render();
 try{await loadAppSourceP(P.appSourcePath);render()}catch(error){notifyP(error.message)}
}
async function openLocalSourceP(){
 P.offline=true;document.body.classList.remove('aharane-booting');document.body.classList.add('aharane-authenticated');
 Q('#aharane-auth')?.remove();
 try{if(navigator.serviceWorker)await navigator.serviceWorker.ready}catch{}
 S.tab='more';await openAppSourceP('index.html');
}
function openLocalSourceDbP(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('aharane-local-studio',2);
  request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains('files'))db.createObjectStore('files',{keyPath:'path'});if(!db.objectStoreNames.contains('appOverrides'))db.createObjectStore('appOverrides',{keyPath:'path'})};
  request.onerror=()=>reject(request.error||new Error('On-device storage is unavailable.'));
  request.onsuccess=()=>resolve(request.result);
 });
}
async function saveAppSourceP(){
 const editor=Q('#app-source-editor');if(!editor)return;
 let db;
 try{
  db=await openLocalSourceDbP();
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('appOverrides','readwrite');
   tx.objectStore('appOverrides').put({path:P.appSourcePath,content:editor.value,updatedAt:new Date().toISOString()});
   tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||new Error('Could not save this source file.'));
  });
  P.appSourceContent=editor.value;P.appSourceDirty=false;
  const label=Q('#app-source-status');if(label)label.textContent='Saved on this phone';
  notifyP('Saved '+P.appSourcePath+' on this phone');
 }catch(error){notifyP(error.message)}finally{db?.close()}
}
async function resetAppSourceP(){
 if(!confirm('Remove all local Studio source overrides and restore the server-provided app files on this phone?'))return;
 let db;
 try{
  db=await openLocalSourceDbP();
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('appOverrides','readwrite');tx.objectStore('appOverrides').clear();
   tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||new Error('Could not reset local source edits.'));
  });
  P.appSourceDirty=false;notifyP('Local source overrides cleared. Reloading the Studio…');location.reload();
 }catch(error){notifyP(error.message)}finally{db?.close()}
}
function moreViewP(){
 if(S.sub==='source')return appSourceViewP();
 if(P.offline)return '<h1>More</h1><p class="sub">On-device Studio source tools.</p><div class="card list"><button class="row" id="offline-open-source"><span class="grow"><div class="t">Studio source</div><div class="d">Edit HTML, CSS and JavaScript saved on this phone</div></span><span class="d">›</span></button></div>';
 const source=moreBase().replace(
  '<p class="sub">Additional tools and information</p>',
  '<p class="sub">Additional tools and information</p><div class="card list"><button class="row" onclick="openAcc()"><span class="grow"><div class="t">Accounts &amp; owners</div><div class="d">Manage both sessions with one shared Owner identity</div></span><span class="d">›</span></button></div>'
 );
 return source+'<h2>Development</h2><div class="card list"><button class="row" id="open-app-source"><span class="grow"><div class="t">Studio source</div><div class="d">Edit the app HTML, CSS and JavaScript on this phone</div></span><span class="d">›</span></button></div><div class="btns" style="margin-top:18px"><button class="btn" id="change-password">Change password</button><button class="btn d" id="sign-out">Sign out</button></div>';
}
function changePasswordP(){
 sheet('<h3>Change Studio password</h3><form id="prod-password-form"><label class="d" for="old-password">Current password</label><input class="field" id="old-password" type="password" required><label class="d" for="new-password" style="display:block;margin-top:12px">New password (12–128 characters)</label><input class="field" id="new-password" type="password" minlength="12" maxlength="128" required><div class="btns"><button class="btn" type="button" onclick="closeSheet()">Cancel</button><button class="btn p">Save password</button></div></form>');
 Q('#prod-password-form').onsubmit=async e=>{e.preventDefault();try{await apiP('auth/change-password',{method:'POST',body:pack({currentPassword:Q('#old-password').value,newPassword:Q('#new-password').value})});closeSheet();notifyP('Password changed')}catch(error){notifyP(error.message)}};
}
async function signOutP(){try{await apiP('auth/logout',{method:'POST',body:pack({})})}catch{}await chatStoreP().setMeta('offline-enabled',false).catch(()=>{});await showLoginP()}
function mapMessageP(row){
 const m={id:row.id||'',d:row.fromMe?'o':'i',t:row.text||'',ts:Number(row.timestamp)||Date.now(),r:row.status==='read',
  mediaAvailable:row.mediaAvailable===true,mediaUnavailable:row.mediaUnavailable||'',ptt:row.ptt===true,dur:Number(row.duration)||0,
  reactions:Array.isArray(row.reactions)?row.reactions:[],starred:row.starred===true,
  quotedMessageId:String(row.quotedMessageId||''),quotedMessageText:String(row.quotedMessageText||'')};
 if(row.viewOnce){
  m.k='once';m.id=row.id;m.type=row.type;m.f=row.type==='video'?'View-once video':'View-once photo';
  m.viewed=row.viewOnceViewed===true;m.unavailable=row.mediaUnavailable||'';
 }else if(row.type==='sticker'||(row.type==='image'&&/sticker/i.test(String(row.fileName||'')))){m.k='sticker';m.u=row.mediaUrl||'';m.f='Sticker'}else if(row.type==='image'){m.k='img';m.u=row.mediaUrl||'';m.f=row.fileName||'Image'}
 else if(row.type==='video'){m.k='vid';m.u=row.mediaUrl||'';m.f=row.fileName||'Video'}
 else if(row.type==='audio'){m.k='vn';m.u=row.mediaUrl||'';m.f=row.fileName||'Audio'}
 else if(row.type==='document'){m.f=row.fileName||'Attachment';m.z=fsz(row.size||0);m.dl=row.mediaUrl||''}
 if(row.pushName)m.s=row.pushName;
 if(row.deletedByRemote===true){m.deletedByRemote=true;m.t='This message was deleted.';m.k='';m.u='';m.dl='';m.f='';m.mediaAvailable=false;m.mediaUnavailable=''}
 return m;
}
function mapMessageBatchP(rows,chat){
 const previous=new Map((chat?.m||[]).filter(message=>message?.id).map(message=>[String(message.id),message]));
 const mapped=(Array.isArray(rows)?rows:[]).map(mapMessageP);
 const byId=new Map(previous);for(const message of mapped)if(message?.id)byId.set(String(message.id),message);
 for(const message of mapped){
  const id=message.quotedMessageId;if(!id)continue;
  const original=byId.get(id);
  const name=original?(original.d==='o'?'You':(original.s||chat?.n||'Contact')):'Original message';
  const preview=original?(original.t||({img:'Photo',vid:'Video',vn:'Voice note'}[original.k]||(original.k==='sticker'?'':('File · '+(original.f||''))))):(message.quotedMessageText||'Message');
  message.q={id,ref:original||{id},n:name,t:preview};
 }
 return mapped;
}
window.openViewOnceP=async function(index){
 const message=CH[S.chat]?.m?.[index];
 if(!message||message.k!=='once'||message.viewed||message.loading||message.unavailable)return;
 message.loading=true;drawMsgs();
 const account=S.cacc==='private'?'private':'public';
 const endpoint=API+'/chats/'+account+'/media/'+encodeURIComponent(message.id)+'/view-once';
 try{
  const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'image/*,video/*'}});
  if(!response.ok){
   const error=await response.json().catch(()=>({}));
   if(response.status===410)message.viewed=true;
   throw new Error(error.error||'This view-once media could not be opened.');
  }
  // The server has now consumed its copy. Never retry or retain this item
  // in the regular message attachment list.
  message.viewed=true;message.loading=false;drawMsgs();
  const blob=await response.blob();
  if(!blob.size)throw new Error('The view-once media was empty.');
  const url=URL.createObjectURL(blob);
  if(typeof window.showViewOnceMedia==='function'){
   window.showViewOnceMedia({name:message.f,k:message.type==='video'?'vid':'img',url,size:blob.size});
  }else URL.revokeObjectURL(url);
 }catch(error){
  message.loading=false;drawMsgs();notifyP(error.message);
 }
};
let visibilityDraftP=null, visibilityChatsDraftP=[];
function visibilityModeP(filter){return filter?.mode==='selected'?'selected':'all'}
function visibilityValueP(filter,jid){const override=(filter?.overrides||[]).find(x=>x.jid===jid);return override?override.visible===true:visibilityModeP(filter)==='all'}
function setVisibilityValueP(filter,jid,visible){filter.overrides=Array.isArray(filter.overrides)?filter.overrides.filter(x=>x.jid!==jid):[];const base=visibilityModeP(filter)==='all';if(visible!==base)filter.overrides.push({jid,visible})}
async function openChatVisibilityP(){
 const account=S.cacc==='private'?'private':'public';
 try{const result=await apiP('chats/'+account+'/visibility');P.visibility=JSON.parse(JSON.stringify(result.visibility||{}));P.visibilityChats=result.chats||[];visibilityDraftP=JSON.parse(JSON.stringify(P.visibility));visibilityChatsDraftP=P.visibilityChats.slice();drawChatVisibilityP(account,'')}
 catch(error){notifyP(error.message)}
}
function drawChatVisibilityP(account,search){
 const label=account==='private'?'Private':'Public';
 const individual=visibilityDraftP.individuals||(visibilityDraftP.individuals={mode:'all',overrides:[]});
 const groups=visibilityDraftP.groups||(visibilityDraftP.groups={mode:'all',overrides:[]});
 const phrase=String(search||'').toLowerCase();
 const matches=visibilityChatsDraftP.filter(chat=>(String(chat.name||'')+' '+String(chat.jid||'')).toLowerCase().includes(phrase));
 const counts={individuals:{shown:0,total:0},groups:{shown:0,total:0}};
 visibilityChatsDraftP.forEach(chat=>{const kind=chat.kind==='groups'?'groups':'individuals';counts[kind].total++;if(visibilityValueP(kind==='groups'?groups:individual,chat.jid))counts[kind].shown++});
 const modeControl=(kind,title,filter)=>'<div class="env"><div class="t">'+title+'</div><div class="d" style="white-space:normal;margin:3px 0 9px">'+counts[kind].shown+' of '+counts[kind].total+' known chats shown</div><div class="seg"><button type="button" data-vis-mode="'+kind+':all" class="'+(visibilityModeP(filter)==='all'?'on':'')+'">Show all</button><button type="button" data-vis-mode="'+kind+':selected" class="'+(visibilityModeP(filter)==='selected'?'on':'')+'">Only selected</button></div></div>';
 const list=matches.length?matches.map(chat=>{
  const kind=chat.kind==='groups'?'groups':'individuals',filter=kind==='groups'?groups:individual,visible=visibilityValueP(filter,chat.jid);
  const title=kind==='groups'?'Group · '+String(chat.jid).split('@')[0].slice(-8):(chat.name||chat.jid);
  return '<label class="row" style="display:flex;align-items:center;gap:12px"><span class="av '+(kind==='groups'?'grp':'')+'">'+(kind==='groups'?ico('grp'):escP(String(chat.name||'?').trim().charAt(0).toUpperCase()))+'</span><span class="grow" style="min-width:0"><span class="t" style="display:block">'+escP(title)+'</span><span class="d" style="display:block">'+(kind==='groups'?'Group chat':escP(chat.jid))+'</span></span><input class="ck" type="checkbox" data-vis-jid="'+escP(chat.jid)+'" data-vis-kind="'+kind+'" '+(visible?'checked':'')+' aria-label="Show '+escP(title)+'"></label>';
 }).join(''):'<div class="empty">No known conversations match. New chats appear here after Aharane receives a message.</div>';
 sheet('<h3>Chat visibility · '+label+'</h3><p class="sub">Choose which conversations appear in this account’s Chats tab. These settings do not grant command access.</p><h2 style="margin-top:12px">Individual chats</h2>'+modeControl('individuals','Individual chats',individual)+'<h2 style="margin-top:16px">Group chats</h2>'+modeControl('groups','Group conversations',groups)+'<h2 style="margin-top:16px">Choose conversations</h2><input class="field" id="vis-search" placeholder="Find a chat by name or number" value="'+escP(search)+'"><div class="card list" style="margin-top:10px">'+list+'</div><p class="d" style="white-space:normal;margin:12px 2px">Checked chats are visible. Uncheck a chat to hide it. Hidden chats remain available here so you can show them again later.</p><div class="btns"><button type="button" class="btn" id="vis-cancel">Cancel</button><button type="button" class="btn p" id="vis-save">Save visibility</button></div>');
 const searchInput=Q('#vis-search');if(searchInput)searchInput.oninput=()=>drawChatVisibilityP(account,searchInput.value);
 document.querySelectorAll('[data-vis-mode]').forEach(button=>button.onclick=()=>{const parts=button.dataset.visMode.split(':');(parts[0]==='groups'?groups:individual).mode=parts[1];drawChatVisibilityP(account,Q('#vis-search')?.value||search)});
 document.querySelectorAll('[data-vis-jid]').forEach(input=>input.onchange=()=>{setVisibilityValueP(input.dataset.visKind==='groups'?groups:individual,input.dataset.visJid,input.checked);drawChatVisibilityP(account,Q('#vis-search')?.value||search)});
 const cancel=Q('#vis-cancel');if(cancel)cancel.onclick=closeSheet;
 const save=Q('#vis-save');if(save)save.onclick=async()=>{save.disabled=true;save.textContent='Saving…';try{const response=await apiP('chats/'+account+'/visibility',{method:'PUT',body:pack({visibility:visibilityDraftP})});P.visibility=response.visibility||visibilityDraftP;visibilityDraftP=null;visibilityChatsDraftP=[];closeSheet();await refreshChatsP();render();notifyP('Chat visibility saved')}catch(error){save.disabled=false;save.textContent='Save visibility';notifyP(error.message)}};
}


function chatStoreP(){
 if(!window.AharaneChatLocalStore)throw new Error('Encrypted chat storage is unavailable in this browser.');
 return window.AharaneChatLocalStore;
}
function chatIdentityP(account){
 if(account==='private')return String(P.owners?.privateOwnerNumber||P.owners?.ownerNumber||'');
 return [P.owners?.publicBotNumber||'',P.owners?.publicOwnerNumber||''].join('|');
}
function chatStateKeyP(account,jid){return account+'|'+jid}
function setChatLoadStateP(account,jid,state){P.chatLoadStates.set(chatStateKeyP(account,jid),state)}
function getChatLoadStateP(account,jid){return P.chatLoadStates.get(chatStateKeyP(account,jid))||''}
function createClientMessageIdP(){
 if(crypto.randomUUID)return crypto.randomUUID().replace(/-/g,'');
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function cacheableChatMessageP(message){
 if(!message?.viewOnce)return message;
 return{id:String(message.id||''),fromMe:message.fromMe===true,timestamp:Number(message.timestamp)||0,type:String(message.type||''),viewOnce:true,viewOnceViewed:message.viewOnceViewed===true,status:String(message.status||''),reactions:Array.isArray(message.reactions)?message.reactions.slice(0,10):[]};
}
function chatDomSignatureP(chat){
 return JSON.stringify((chat?.m||[]).map(message=>[
  message?.id||'',message?.ts||0,message?.d||'',message?.t||'',message?.k||'',message?.u||'',message?.dl||'',
  message?.mediaAvailable===true,message?.mediaUnavailable||'',message?.loading===true,message?.r===true,
  message?.starred===true,message?.reactions||[],message?.localOutboxState||'',message?.q?.id||'',message?.q?.t||''
 ]));
}
async function restoreLocalChatMediaP(account,jid,chat){
 const messages=(Array.isArray(chat?.m)?chat.m:[]).filter(message=>message?.id&&(['sticker','vn','img','vid'].includes(message.k)||message.dl));
 await Promise.all(messages.map(async message=>{
  const key=account+'|'+jid+'|'+String(message.id);
  let url=P.chatMediaUrls.get(key);
  if(!url){
   try{
    const saved=await chatStoreP().readMedia(account,chatIdentityP(account),message.id);
    if(!saved?.blob?.size)return;
    url=URL.createObjectURL(saved.blob);P.chatMediaUrls.set(key,url);
    if(message.k==='vn'&&Array.isArray(saved.waveform)&&saved.waveform.length)message.wf=saved.waveform;
   }catch(error){P.chatCacheError=String(error?.message||error);return}
  }
  if(['sticker','vn','img','vid'].includes(message.k))message.u=url;
  else message.dl=url;
 }));
}
async function writeChatCacheP(account,type,identity,value){
 try{
  const result=await chatStoreP().writeRecord(account,chatIdentityP(account),type,identity,value);
  if(result){P.chatCacheError='';await chatStoreP().setMeta('active-account',account)}
  return result;
 }catch(error){P.chatCacheError=String(error?.message||error);console.warn('[Aharane] Encrypted chat cache write unavailable:',P.chatCacheError);return false}
}
async function readChatCacheP(account,type,identity){
 try{
  const value=await chatStoreP().readRecord(account,chatIdentityP(account),type,identity);
  if(value)P.chatCacheError='';
  return value;
 }catch(error){P.chatCacheError=String(error?.message||error);console.warn('[Aharane] Encrypted chat cache read unavailable:',P.chatCacheError);return null}
}
function mergeChatRowsP(existing,incoming){
 const rows=new Map();
 for(const row of [...(Array.isArray(existing)?existing:[]),...(Array.isArray(incoming)?incoming:[])]){
  const id=String(row?.id||'');if(!id)continue;
  rows.set(id,row);
 }
 return [...rows.values()].sort((a,b)=>(Number(a.timestamp)||0)-(Number(b.timestamp)||0)||String(a.id).localeCompare(String(b.id)));
}
function applyChatListP(payload,current){
 const prefs=payload.preferences||{pinned:[],muted:[],archived:[]},pinned=new Set(prefs.pinned||[]),muted=new Set(prefs.muted||[]),archived=new Set(prefs.archived||[]);
 P.chatPreferences=prefs;CH.splice(0,CH.length,...(payload.chats||[]).map(c=>({jid:c.jid,n:c.name||String(c.jid||'').split('@')[0],g:c.group===true||String(c.jid).endsWith('@g.us'),mem:[],un:Number(c.unreadCount)||0,pinned:pinned.has(c.jid),muted:muted.has(c.jid),archived:archived.has(c.jid),m:[{d:c.fromMe?'o':'i',t:c.lastMessage||'',ts:Number(c.timestamp)||Date.now()}]})));
 if(current&&S.chat!==null){const i=CH.findIndex(c=>c.jid===current);if(i>=0)S.chat=i;else S.chat=null}
}
function outboxMessageP(item){
 const media=item.kind==='media';
 const message={
  id:item.remoteMessageId||('local-'+item.clientMessageId),
  d:'o',t:String(item.text||item.caption||''),ts:Number(item.createdAt)||Date.now(),r:false,
  reactions:[],quotedMessageId:String(item.quotedMessageId||''),quotedMessageText:String(item.quotedMessageText||''),
  localOutboxState:String(item.state||'PENDING'),localOutboxError:String(item.lastError||''),
  localOutboxClientId:String(item.clientMessageId||''),localOutboxMedia:media
 };
 if(media){
  const mime=String(item.mimeType||'application/octet-stream');
  message.f=String(item.fileName||'Attachment');
  message.sz=Number(item.blob?.size)||Number(item.sizeBytes)||0;
  message.z=fsz(message.sz);
  if(mime==='image/webp')message.k='img';
  else if(mime.startsWith('image/'))message.k='img';
  else if(mime.startsWith('video/'))message.k='vid';
  else if(mime.startsWith('audio/')){message.k='vn';message.ptt=item.isVoiceNote===true;message.dur=Math.max(0,Number(item.durationSeconds)||0)}
  if(item.blob instanceof Blob){
   const key=String(item.clientMessageId);
   let url=P.chatOutboxUrls.get(key);
   if(!url){url=URL.createObjectURL(item.blob);P.chatOutboxUrls.set(key,url)}
   message.u=url;message.b=item.blob;
   if(!message.k)message.dl=url;
  }
 }
 if(message.quotedMessageId){
  const original=CH[S.chat]?.m?.find(row=>String(row.id||'')===message.quotedMessageId);
  message.q={id:message.quotedMessageId,ref:original||{id:message.quotedMessageId},n:'You',t:original?(original.t||original.f||'Message'):(message.quotedMessageText||'Message')};
 }
 return message;
}
async function applyOutboxToChatP(chat,account){
 if(!chat?.jid)return;
 try{
  const items=await chatStoreP().listOutbox(account,chatIdentityP(account),chat.jid);
  const byId=new Map((chat.m||[]).filter(row=>row?.id).map(row=>[String(row.id),row]));
  for(const item of items){
   const remoteId=String(item.remoteMessageId||'');
   if(item.state==='SENT'&&remoteId&&byId.has(remoteId)){
    await chatStoreP().deleteOutbox(account,chatIdentityP(account),item.clientMessageId);
    const url=P.chatOutboxUrls.get(item.clientMessageId);if(url){URL.revokeObjectURL(url);P.chatOutboxUrls.delete(item.clientMessageId)}
    continue;
   }
   const message=outboxMessageP(item);
   byId.set(String(message.id),message);
  }
  chat.m=[...byId.values()].sort((a,b)=>(Number(a.ts)||0)-(Number(b.ts)||0)||String(a.id||'').localeCompare(String(b.id||'')));
 }catch(error){P.chatCacheError=String(error?.message||error);console.warn('[Aharane] Encrypted outgoing queue could not be read:',P.chatCacheError)}
}
function renderChatSyncStateP(){
 const chat=S.chat==null?null:CH[S.chat],msgs=Q('#msgs');
 if(!chat||!msgs)return;
 const account=S.cacc==='private'?'private':'public',state=getChatLoadStateP(account,chat.jid);
 let bannerText='';
 if(P.chatOffline&&chat.m.length)bannerText='Offline · showing messages saved on this device. Queued messages will send when the connection returns.';
 else if(state==='cache-error')bannerText='Saved chat data could not be unlocked. Aharane kept the encrypted records and did not replace them.';
 else if(state==='loading'&&!chat.m.length)bannerText='Opening saved conversation…';
 else if(state==='offline-unavailable'&&!chat.m.length)bannerText='No saved message history is available on this device. Reconnect to load this conversation.';
 else if(state==='unavailable'&&!chat.m.length)bannerText='This conversation is no longer available from the linked account.';
 let banner=Q('#chat-sync-state');
 if(bannerText){
  if(!banner){banner=document.createElement('div');banner.id='chat-sync-state';banner.className='chat-sync-state';Q('#msgs')?.parentElement?.insertBefore(banner,msgs)}
  if(state==='loading'&&!chat.m.length){
   banner.classList.add('chat-loading-state');
   banner.setAttribute('role','status');
   banner.setAttribute('aria-live','polite');
   banner.innerHTML='<span class="chat-loading-spinner" aria-hidden="true"></span><span class="chat-loading-copy"><strong>Loading conversation</strong><small>Getting your messages ready…</small></span><span class="chat-loading-skeleton" aria-hidden="true"><i></i><i></i><i></i></span>';
  }else{
   banner.classList.remove('chat-loading-state');
   banner.textContent=bannerText;
  }
 }else banner?.remove();
 const empty=state==='empty'&&chat.m.length===0;
 if(empty&&!msgs.querySelector('.chat-empty-state')){
  msgs.innerHTML='<div class="chat-empty-state"><strong>No messages yet</strong><span>Messages from this conversation will appear here.</span></div>';
 }else if(!empty)msgs.querySelector('.chat-empty-state')?.remove();
}
function applyRemoteDeletionMarkersP(rows,markers){
 const byId=new Map((markers||[]).map(item=>[String(item.messageId||item.id||''),Number(item.deletedAtMillis)||0]));
 return rows.map(row=>byId.has(String(row.id||''))?{...row,deletedByRemote:true,deletedAtMillis:byId.get(String(row.id||''))}:row);
}
async function refreshChatsP(){
 const account=S.cacc==='private'?'private':'public',current=P.chatJid;
 const cached=await readChatCacheP(account,'chat-list','');
 if(cached&&S.cacc===account){
  applyChatListP(cached,current);P.chatLoaded=true;
  if(S.tab==='chats')render();
 }
 try{
  const r=await apiP('chats/'+account+'?limit=500');
  if(S.cacc!==account)return;
  const payload={chats:r.chats||[],preferences:r.preferences||{pinned:[],muted:[],archived:[]}};
  applyChatListP(payload,current);P.messageFingerprints.clear();
  await writeChatCacheP(account,'chat-list','',payload);
  P.chatOffline=false;P.chatLoaded=true;
  await chatStoreP().setMeta('active-account',account);
  return payload;
 }catch(error){
  if(error.status===401)throw error;
  P.chatOffline=true;
  P.chatLoaded=Boolean(cached);
  if(cached){if(S.tab==='chats')render();return cached}
  throw error;
 }
}
async function loadMessagesP(index=S.chat,before=0,beforeId=''){
 let c=CH[index];if(!c?.jid)return;
 const jid=c.jid,account=S.cacc==='private'?'private':'public',fingerprintKey=account+'|'+jid+'|'+(before||'latest');
 P.chatJid=jid;
 const cached=await readChatCacheP(account,'messages',jid);
 let rows=Array.isArray(cached?.messages)?cached.messages.slice():[];
 if(!before){
  if(cached&&Array.isArray(cached.messages)){
   const cachedSignature=chatDomSignatureP(c);
   c.m=mapMessageBatchP(rows,c);
   await restoreLocalChatMediaP(account,jid,c);
   const oldest=cached.oldest||rows.reduce((best,row)=>!best||Number(row.timestamp)<Number(best.timestamp)||(Number(row.timestamp)===Number(best.timestamp)&&String(row.id)<String(best.id))?row:best,null);
   P.chatPagination.set(chatStateKeyP(account,jid),{
    hasOlder:Boolean(cached.hasOlder||cached.hasMore),
    oldest:{timestamp:Number(oldest?.timestamp)||0,id:String(oldest?.id||'')},
    cursor:cached.cursor||{},
   });
   await applyOutboxToChatP(c,account);
   setChatLoadStateP(account,jid,rows.length?'cached':'empty');
   if(S.chat===index&&cachedSignature!==chatDomSignatureP(c))drawMsgs();
  }else{
   // A chat-list preview is not a saved message. Never render it as a
   // conversation bubble when no local history record exists.
   c.m=[];
   await applyOutboxToChatP(c,account);
   setChatLoadStateP(account,jid,P.chatCacheError?'cache-error':'loading');
   if(S.chat===index)drawMsgs();
  }
 }
  if(!before&&cached&&Number(cached.syncedAt)>0&&Date.now()-Number(cached.syncedAt)<30000){
   P.chatMemorySyncedAt.set(account+'|'+jid,Number(cached.syncedAt));
   await applyOutboxToChatP(c,account);
   P.chatOffline=!navigator.onLine;
   setChatLoadStateP(account,jid,c.m.length?'ready':'empty');
   P.messageFingerprints.set(fingerprintKey,JSON.stringify(rows.map(m=>[m.id,m.timestamp,m.type,m.text,m.status,m.mediaUrl,m.viewOnceViewed,m.reactions,m.mediaAvailable,m.ptt,m.quotedMessageId,m.quotedMessageText,m.deletedByRemote])));
   if(S.chat===index)drawMsgs();
   return c.m;
  }

 try{
  const base='chats/'+account+'/'+encodeURIComponent(jid);
  let payload,initialFetch=false;
  if(before){
   let query='?before='+encodeURIComponent(before)+'&limit=200';
   if(beforeId)query+='&beforeId='+encodeURIComponent(beforeId);
   payload=await apiP(base+'/sync'+query);
  }else if(cached){
   let cursor=cached.cursor||{};
   if(!Number(cursor.timestamp)&&rows.length){
    const newest=rows.reduce((best,row)=>!best||Number(row.timestamp)>Number(best.timestamp)||(Number(row.timestamp)===Number(best.timestamp)&&String(row.id)>String(best.id))?row:best,null);
    cursor={timestamp:Number(newest?.timestamp)||0,id:String(newest?.id||'')};
   }
   let query='?limit=200';
   if(Number(cursor.timestamp)>0)query+='&after='+encodeURIComponent(cursor.timestamp)+'&afterId='+encodeURIComponent(cursor.id||'');
   payload=await apiP(base+'/sync'+query);
  }else{
   payload=await apiP(base+'/sync?limit=500');
   initialFetch=true;
   void apiP(base+'/messages?limit=1').catch(()=>{});
  }
  if(S.cacc!==account||CH[index]?.jid!==jid)return;
  let incoming=[...(payload.messages||[]),...(!before?(payload.pollUpdates||[]):[])];
  let deleted=[...(payload.deletedMessageIds||[])],remoteDeleted=[...(payload.remoteDeletedMessages||[])];
  let page=payload,rounds=0;
  if(!before){
   while(page.hasNewer&&page.messages?.length&&rounds<4){
    const last=(page.messages||[]).reduce((best,row)=>!best||Number(row.timestamp)>Number(best.timestamp)||(Number(row.timestamp)===Number(best.timestamp)&&String(row.id)>String(best.id))?row:best,null);
    if(!last)break;
    page=await apiP(base+'/sync?after='+encodeURIComponent(Number(last.timestamp)||0)+'&afterId='+encodeURIComponent(String(last.id||''))+'&limit=200');
    incoming.push(...(page.messages||[]),...(page.pollUpdates||[]));
    deleted.push(...(page.deletedMessageIds||[]));remoteDeleted.push(...(page.remoteDeletedMessages||[]));
    rounds++;
   }
  }
  const previousViewSignature=chatDomSignatureP(c);
  rows=mergeChatRowsP(rows,incoming);
  const deletedSet=new Set(deleted.map(String));
  if(deletedSet.size)rows=rows.filter(row=>!deletedSet.has(String(row.id||'')));
  rows=applyRemoteDeletionMarkersP(rows,remoteDeleted);
  const newest=rows.reduce((best,row)=>!best||Number(row.timestamp)>Number(best.timestamp)||(Number(row.timestamp)===Number(best.timestamp)&&String(row.id)>String(best.id))?row:best,null);
  const oldest=rows.reduce((best,row)=>!best||Number(row.timestamp)<Number(best.timestamp)||(Number(row.timestamp)===Number(best.timestamp)&&String(row.id)<String(best.id))?row:best,null);
  const previousCursor=cached?.cursor||{};
  const cursor=before
   ?{timestamp:Number(previousCursor.timestamp)||Number(newest?.timestamp)||0,id:String(previousCursor.id||newest?.id||'')}
   :{timestamp:Number(newest?.timestamp)||Number(previousCursor.timestamp)||0,id:String(newest?.id||previousCursor.id||'')};
  const hasOlder=before?Boolean(payload.hasOlder):Boolean(cached?.hasOlder||payload.hasOlder||(initialFetch&&incoming.length>=500));
  const nextCache={
   messages:rows.map(cacheableChatMessageP),
   cursor,
   oldest:{timestamp:Number(oldest?.timestamp)||0,id:String(oldest?.id||'')},
   hasOlder,
   syncedAt:Date.now(),
   hasCachedHistory:true,
  };
  await writeChatCacheP(account,'messages',jid,nextCache);
  P.chatPagination.set(chatStateKeyP(account,jid),{hasOlder,oldest:nextCache.oldest,cursor});
  c=CH[index];c.m=mapMessageBatchP(rows,c);
  await restoreLocalChatMediaP(account,jid,c);
  if(before&&P.chatAnimationKey===account+'|'+jid)for(const message of c.m)if(message?.id)P.chatAnimationSeen.add(String(message.id));
  await applyOutboxToChatP(c,account);
  P.messageFingerprints.set(fingerprintKey,JSON.stringify(rows.map(m=>[m.id,m.timestamp,m.type,m.text,m.status,m.mediaUrl,m.viewOnceViewed,m.reactions,m.mediaAvailable,m.ptt,m.quotedMessageId,m.quotedMessageText,m.deletedByRemote])));
  P.chatOffline=false;
  if(!before)P.chatMemorySyncedAt.set(account+'|'+jid,Date.now());
  setChatLoadStateP(account,jid,c.m.length?'ready':'empty');
  if(S.chat===index&&previousViewSignature!==chatDomSignatureP(c))drawMsgs();
  if(!before&&P.chatAnimationKey===account+'|'+jid)P.chatAnimationBaseline=false;
  return c.m;
 }catch(error){
  if(error.status===401){void showLoginP();throw error}
  if(S.cacc!==account||CH[index]?.jid!==jid)return;
  P.chatOffline=!navigator.onLine||!error.status||error.status>=500;
  await applyOutboxToChatP(c,account);
  if(error.status===404)setChatLoadStateP(account,jid,'unavailable');
  else if(c.m.length)setChatLoadStateP(account,jid,'cached-offline');
  else if(cached&&Array.isArray(cached.messages)&&cached.messages.length===0)setChatLoadStateP(account,jid,'empty');
  else setChatLoadStateP(account,jid,P.chatCacheError?'cache-error':'offline-unavailable');
  if(S.chat===index)drawMsgs();
  return c.m;
 }
}
async function retryOutboxItemP(account,jid,clientMessageId){
 await chatStoreP().updateOutbox(account,chatIdentityP(account),jid,clientMessageId,{state:'PENDING',lastError:'',nextAttemptAt:0});
 await flushChatOutboxP(account,jid,clientMessageId,true);
}
async function removeOutboxItemP(account,jid,clientMessageId){
 const url=P.chatOutboxUrls.get(clientMessageId);if(url){URL.revokeObjectURL(url);P.chatOutboxUrls.delete(clientMessageId)}
 await chatStoreP().deleteOutbox(account,chatIdentityP(account),clientMessageId);
 const chat=CH[S.chat];if(chat?.jid===jid){await applyOutboxToChatP(chat,account);if(S.chat!==null)drawMsgs()}
}
async function flushChatOutboxP(account,jid='',onlyId='',force=false){
 if(!navigator.onLine||!P.runtime?.accounts?.[account]?.connected)return;
 let items;
 try{items=await chatStoreP().listOutbox(account,chatIdentityP(account),jid||undefined)}catch(error){P.chatCacheError=String(error?.message||error);return}
 for(const item of items){
  if(onlyId&&item.clientMessageId!==onlyId)continue;
  if(['SENT','SENDING','UNCERTAIN'].includes(item.state))continue;
  if(item.state==='FAILED'&&!force)continue;
  if(Number(item.nextAttemptAt)>Date.now()&&!force)continue;
  try{
   await chatStoreP().updateOutbox(account,chatIdentityP(account),item.jid,item.clientMessageId,{state:'SENDING',lastError:''});
   const base='chats/'+account+'/'+encodeURIComponent(item.jid);
   let response;
   if(item.kind==='text'){
    response=await apiP(base+'/send',{method:'POST',body:pack({text:item.text,quotedMessageId:item.quotedMessageId||'',clientMessageId:item.clientMessageId})});
   }else{
    if(!(item.blob instanceof Blob)||!item.blob.size)throw new Error('The queued attachment is missing from encrypted local storage.');
    response=await apiP(base+'/media',{method:'POST',body:await item.blob.arrayBuffer(),headers:{
     'Content-Type':item.mimeType||'application/octet-stream',
     'X-Media-Type':item.mimeType||'application/octet-stream',
     'X-File-Name':encodeURIComponent(item.fileName||'attachment'),
     'X-Caption':item.caption||'',
     'X-Voice-Note':item.isVoiceNote?'true':'false',
     'X-Duration-Seconds':String(item.durationSeconds||0),
     'X-Client-Message-Id':item.clientMessageId,
    }});
   }
   await chatStoreP().updateOutbox(account,chatIdentityP(account),item.jid,item.clientMessageId,{
    state:'SENT',lastError:'',remoteMessageId:String(response.message||''),nextAttemptAt:0,
   });
   const current=CH[S.chat];
   if(current?.jid===item.jid&&S.cacc===account){
    P.messageFingerprints.delete(account+'|'+item.jid+'|latest');
    await loadMessagesP(S.chat);
   }
  }catch(error){
   if(error.status===401){await chatStoreP().updateOutbox(account,chatIdentityP(account),item.jid,item.clientMessageId,{state:'PENDING',lastError:'Sign in again to send this saved message.'});void showLoginP();return}
   const uncertain=error.status===409;
   const permanent=Number(error.status)>=400&&Number(error.status)<500&&!uncertain;
   const attempts=(Number(item.attempts)||0)+1;
   const nextAttemptAt=Date.now()+Math.min(5*60*1000,5000*Math.pow(2,Math.min(attempts-1,6)));
   await chatStoreP().updateOutbox(account,chatIdentityP(account),item.jid,item.clientMessageId,{
    state:uncertain?'UNCERTAIN':permanent?'FAILED':'PENDING',
    attempts,nextAttemptAt,
    lastError:uncertain?'The server cannot confirm whether this message was delivered. Aharane will not resend it automatically. Check the conversation first.':String(error?.message||'Message remains safely queued on this device.'),
   });
   if(!navigator.onLine||!error.status||Number(error.status)>=500)P.chatOffline=!navigator.onLine||!error.status;
   const current=CH[S.chat];
   if(current?.jid===item.jid&&S.cacc===account){await applyOutboxToChatP(current,account);drawMsgs()}
  }
 }
}
async function recoverInterruptedOutboxP(account){
 try{
  const items=await chatStoreP().listOutbox(account,chatIdentityP(account));
  for(const item of items)if(item.state==='SENDING'){
   await chatStoreP().updateOutbox(account,chatIdentityP(account),item.jid,item.clientMessageId,{state:'PENDING',lastError:'Recovered an interrupted send; retry will reuse its original ID.'});
  }
 }catch(error){P.chatCacheError=String(error?.message||error)}
}
async function sendChatP(msg){
 const c=CH[S.chat];if(!c?.jid)throw new Error('Open a conversation first.');
 const account=S.cacc==='private'?'private':'public';
 const quoted=msg.q||S.rp||null;
 const quotedMessageId=String(quoted?.ref?.id||quoted?.id||'');
 const quotedMessageText=String(quoted?.t||quoted?.ref?.t||'');
 const isMedia=msg.b instanceof Blob;
 if(!msg.t&&!isMedia)return;
 const clientMessageId=createClientMessageIdP();
 const item={
  account,jid:c.jid,clientMessageId,kind:isMedia?'media':'text',
  text:isMedia?'':String(msg.t||''),caption:isMedia?String(msg.caption||''):'',
  quotedMessageId,quotedMessageText,
  createdAt:Number(msg.ts)||Date.now(),
  state:'PENDING',attempts:0,nextAttemptAt:0,lastError:'',remoteMessageId:'',
  mimeType:isMedia?(msg.b.type||'application/octet-stream'):'',
  fileName:isMedia?String(msg.f||'attachment'):'',
  isVoiceNote:isMedia&&msg.ptt===true,
  durationSeconds:isMedia?Math.max(0,Number(msg.dur)||0):0,
  blob:isMedia?msg.b:null,
 };
 await chatStoreP().enqueueOutbox(account,chatIdentityP(account),item);
 S.rp=null;if(typeof rpDraw==='function')rpDraw();
 P.messageFingerprints.delete(account+'|'+c.jid+'|latest');
 await applyOutboxToChatP(c,account);
 setChatLoadStateP(account,c.jid,c.m.length?'ready':'cached');
 if(S.chat!==null)drawMsgs();
 if(typeof animateLatestChatMessage==='function')animateLatestChatMessage('sending');
 if(!navigator.onLine||!P.runtime?.accounts?.[account]?.connected){
  notifyP('Saved securely on this device · will send when the account reconnects.');
 }else{
  void flushChatOutboxP(account,c.jid,clientMessageId);
 }
 return true;
}
async function attachLiveP(file){try{await sendChatP({b:file,f:file.name,ts:Date.now()})}catch(error){notifyP(error.message)}}
async function attachLiveP(file){try{await sendChatP({b:file,f:file.name})}catch(error){notifyP(error.message)}}
function switchChatsP(){P.bulkMode=false;P.selectedMessageIds.clear();S.cacc=S.cacc==='private'?'public':'private';S.chat=null;P.chatJid='';P.chatSearchQuery='';P.chatSearchResults=[];P.chatSearchError='';P.openChatSearchResults=[];P.openChatQuery='';P.messageFingerprints.clear();refreshChatsP().then(render).catch(e=>notifyP(e.message))}
async function toggleChatPreferenceP(index,kind){
 const chat=CH[index];if(!chat?.jid)return;
 const account=S.cacc==='private'?'private':'public',field=kind==='pin'?'pinned':'muted',next=!chat[field];
 try{await apiP('chats/'+account+'/preferences',{method:'PUT',body:pack({jid:chat.jid,[field]:next})});await refreshChatsP();render();notifyP((next?'Added to ':'Removed from ')+(field==='pinned'?'pinned chats':'muted chats'))}
 catch(error){notifyP(error.message)}
}
function bindChatRowsP(){
 document.querySelectorAll('.chat-row-wrap').forEach(wrap=>{
  const row=wrap.querySelector('.row');if(!row)return;
  let startX=0,startY=0,moved=false;
  row.onpointerdown=event=>{startX=event.clientX;startY=event.clientY;moved=false};
  row.onpointerup=event=>{const dx=event.clientX-startX,dy=event.clientY-startY;if(Math.abs(dx)>48&&Math.abs(dx)>Math.abs(dy)*1.4){wrap.classList.toggle('swiped',dx<0);wrap.dataset.swipeHandled='1';moved=true}};
  row.onclick=()=>{if(wrap.dataset.swipeHandled==='1'){wrap.dataset.swipeHandled='0';return}if(wrap.classList.contains('swiped'))return;openChat(Number(row.dataset.c))};
 });
 document.querySelectorAll('[data-chat-pref]').forEach(button=>button.onclick=event=>{event.preventDefault();event.stopPropagation();const index=Number(button.dataset.chatIndex),kind=button.dataset.chatPref;if(kind==='archive')void toggleChatArchiveP(index);else if(kind==='unread')void markChatUnreadP(index);else void toggleChatPreferenceP(index,kind)});
}
let messageMenuOutsideP=null;
let chatListMenuOutsideP=null;
function closeChatListMenuP(){
 document.getElementById('chat-list-more-menu')?.remove();
 if(chatListMenuOutsideP){document.removeEventListener('pointerdown',chatListMenuOutsideP,true);chatListMenuOutsideP=null}
}
function openChatListMenuP(anchor){
 closeChatListMenuP();
 const menu=document.createElement('div');menu.id='chat-list-more-menu';menu.className='pop chat-list-more-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','More chat options');
 menu.innerHTML='<button type="button" role="menuitem" data-chat-list-action="visibility"><span aria-hidden="true">☷</span> Chat visibility</button><button type="button" role="menuitem" data-chat-list-action="starred"><span aria-hidden="true">★</span> Starred messages</button>';
 document.body.appendChild(menu);
 const rect=anchor?.getBoundingClientRect?.()||{left:innerWidth-56,right:innerWidth-8,top:8,bottom:54};
 const width=Math.min(232,innerWidth-16),height=menu.offsetHeight;
 menu.style.width=width+'px';
 menu.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.right-width))+'px';
 menu.style.top=rect.bottom+height+8>innerHeight?Math.max(8,rect.top-height-8)+'px':Math.min(innerHeight-height-8,rect.bottom+6)+'px';
 menu.onclick=event=>{
  const action=event.target.closest('[data-chat-list-action]')?.dataset.chatListAction;
  if(!action)return;
  closeChatListMenuP();
  if(action==='visibility')void openChatVisibilityP();
  else if(action==='starred')void openStarredMessagesP();
 };
 chatListMenuOutsideP=event=>{if(!event.target.closest('#chat-list-more-menu')&&!event.target.closest('#chat-list-more'))closeChatListMenuP()};
 document.addEventListener('pointerdown',chatListMenuOutsideP,true);
 menu.querySelector('button')?.focus({preventScroll:true});
}
function closeMessageMenuP(){
 document.getElementById('chat-message-pop')?.remove();
 if(messageMenuOutsideP){document.removeEventListener('pointerdown',messageMenuOutsideP,true);messageMenuOutsideP=null}
}
window.openMessageMenuP=function(index,anchor){
 const message=CH[S.chat]?.m?.[index];if(!message?.id)return notifyP('This message is not available for actions.');
 closeMessageMenuP();
 const menu=document.createElement('div');menu.id='chat-message-pop';menu.className='pop chat-message-pop';menu.setAttribute('role','menu');
 const quickEmojis=['❤️','👍','😂','😮','😢','🙏'];
 const moreEmojis=['😍','🥰','😎','😭','😅','😆','😡','🤔','🙌','👏','🤝','💯','✨','💚','💙','💜','👀','✅','🎯','⭐','🌹','🥳','🤗','😴'];
 const mine=message.reactions?.find(item=>item.actor==='You')?.emoji||'';
 const emojiButton=emoji=>'<button type="button" data-message-emoji="'+emoji+'" aria-label="React with '+emoji+'" aria-pressed="'+(mine===emoji)+'" class="'+(mine===emoji?'selected':'')+'">'+emoji+'</button>';
 menu.innerHTML='<div class="message-emoji-row">'+quickEmojis.map(emojiButton).join('')+
  '<button type="button" data-message-emoji-more aria-label="More emojis" aria-expanded="false">＋</button></div>'+
  '<div class="message-emoji-more" hidden>'+moreEmojis.map(emojiButton).join('')+'</div>'+
  '<button type="button" data-message-action="copy">Copy</button><button type="button" data-message-action="forward">Forward</button><button type="button" data-message-action="star">'+(message.starred?'Unstar':'Star')+'</button><button type="button" data-message-action="select">Select messages</button><button type="button" data-message-action="delete" class="del">Delete</button>';
 document.body.appendChild(menu);
 const placeMenu=()=>{
  const rect=anchor?.getBoundingClientRect?.()||{left:12,right:220,top:100,bottom:150};
  const width=menu.offsetWidth,height=menu.offsetHeight;
  menu.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.left))+'px';
  menu.style.top=rect.bottom+height+8>innerHeight?Math.max(8,rect.top-height-8)+'px':Math.min(innerHeight-height-8,rect.bottom+6)+'px';
 };
 placeMenu();
 menu.onclick=event=>{
  const more=event.target.closest('[data-message-emoji-more]');
  if(more){
   const panel=menu.querySelector('.message-emoji-more');
   panel.hidden=!panel.hidden;more.setAttribute('aria-expanded',String(!panel.hidden));
   menu.classList.toggle('show-more',!panel.hidden);placeMenu();return;
  }
  const emoji=event.target.closest('[data-message-emoji]')?.dataset.messageEmoji;
  const action=event.target.closest('[data-message-action]')?.dataset.messageAction;
  if(!emoji&&!action)return;closeMessageMenuP();
  if(emoji)void messageActionP('reaction',index,emoji);else void messageActionP(action,index);
 };
 messageMenuOutsideP=event=>{if(!event.target.closest('#chat-message-pop'))closeMessageMenuP()};
 document.addEventListener('pointerdown',messageMenuOutsideP,true);
};
async function messageActionP(action,index,emoji=''){
 const chat=CH[S.chat],message=chat?.m?.[index];if(!chat?.jid||!message?.id)return;
 if(action==='select'){P.bulkMode=true;P.selectedMessageIds.add(message.id);drawMsgs();updateBulkBarP();return}
 if(action==='copy'){
  const text=message.t||(message.k==='sticker'?'':message.f||({img:'Photo',vid:'Video',vn:'Voice note'}[message.k]||'Attachment'));
  if(!text){notifyP('This media message has no text to copy.');return}
  try{await navigator.clipboard.writeText(text);notifyP('Message copied')}catch{notifyP('Copy is not available in this browser')}
  return;
 }
 const account=S.cacc==='private'?'private':'public',base='chats/'+account+'/'+encodeURIComponent(chat.jid);
 if(action==='star'){try{const starred=!message.starred;await apiP(base+'/star',{method:'POST',body:pack({messageId:message.id,starred})});message.starred=starred;drawMsgs();notifyP(starred?'Message starred':'Message unstarred')}catch(error){notifyP(error.message)}return}
 if(action==='forward'){
  const choices=CH.map((target,i)=>'<button type="button" class="row" data-forward-target="'+i+'"><span class="av">'+escP(target.n.slice(0,1))+'</span><span class="grow"><span class="t">'+escP(target.n)+'</span><span class="d">'+(target.g?'Group':'Chat')+'</span></span></button>').join('');
  sheet('<h3>Forward to</h3><div class="card list">'+choices+'</div><div class="btns"><button class="btn" type="button" onclick="closeSheet()">Cancel</button></div>');
  Q('#sheet')?.querySelectorAll('[data-forward-target]').forEach(button=>button.onclick=async()=>{
   const target=CH[Number(button.dataset.forwardTarget)];if(!target?.jid)return;
   try{await apiP(base+'/forward',{method:'POST',body:pack({messageId:message.id,targetJid:target.jid})});closeSheet();notifyP('Message forwarded')}
   catch(error){notifyP(error.message)}
  });
  return;
 }
 if(action==='delete'){
  sheet('<h3>Delete message?</h3><p class="sub">Your own sent message is revoked for everyone when WhatsApp allows it. An incoming message is deleted for this linked account only; other participants still keep it.</p><div class="btns"><button class="btn" type="button" onclick="closeSheet()">Cancel</button><button class="btn d" id="confirm-chat-delete" type="button">Delete</button></div>');
  Q('#confirm-chat-delete').onclick=async()=>{
   try{await apiP(base+'/delete',{method:'POST',body:pack({messageId:message.id})});closeSheet();P.messageFingerprints.delete(account+'|'+chat.jid+'|latest');await loadMessagesP(S.chat,0);notifyP('Message deleted')}
   catch(error){notifyP(error.message)}
  };
  return;
 }
 if(action==='reaction'){
  const mine=Array.isArray(message.reactions)?message.reactions.find(item=>item.actor==='You'):null;
  const nextEmoji=mine?.emoji===emoji?'':emoji;
  try{await apiP(base+'/reaction',{method:'POST',body:pack({messageId:message.id,emoji:nextEmoji})});P.messageFingerprints.delete(account+'|'+chat.jid+'|latest');await loadMessagesP(S.chat,0)}
  catch(error){notifyP(error.message)}
 }
}
document.addEventListener('click',event=>{
 const chip=event.target?.closest?.('[data-reaction-chip]');
 if(!chip)return;
 const index=Number(chip.dataset.reactionIndex),emoji=String(chip.dataset.reactionChip||'');
 if(!Number.isInteger(index)||index<0||!emoji)return;
 event.preventDefault();event.stopPropagation();
 void messageActionP('reaction',index,emoji);
},true);

async function chatAudioWaveformP(blob){
 const AudioContextCtor=window.AudioContext||window.webkitAudioContext;
 if(!AudioContextCtor||!(blob instanceof Blob)||!blob.size)return [];
 let context;
 try{
  context=new AudioContextCtor();
  const decoded=await context.decodeAudioData(await blob.arrayBuffer());
  const samples=decoded.getChannelData(0),count=30,bars=[];
  for(let i=0;i<count;i++){
   const start=Math.floor(i*samples.length/count),end=Math.max(start+1,Math.floor((i+1)*samples.length/count));
   let peak=0;
   for(let j=start;j<end;j++)peak=Math.max(peak,Math.abs(samples[j]||0));
   bars.push(Math.max(4,Math.min(30,4+Math.round(peak*52))));
  }
  return bars;
 }catch{return []}
 finally{try{await context?.close()}catch{}}
}
async function downloadChatMediaP(index,automatic=false){
 const chat=CH[S.chat],message=chat?.m?.[index];if(!chat?.jid||!message?.id||message.loading)return;
 const account=S.cacc==='private'?'private':'public',key=account+'|'+chat.jid+'|'+message.id;
 if(P.chatMediaUrls.has(key))return;
 if(automatic){
  if(P.autoMediaDownloads.has(key)||(P.autoMediaRetryAt.get(key)||0)>Date.now())return;
  P.autoMediaDownloads.add(key);
 }
 message.loading=true;drawMsgs();
 const endpoint='chats/'+account+'/'+encodeURIComponent(chat.jid)+'/media/'+encodeURIComponent(message.id)+'/download';
 try{
  if(!message.u&&!message.dl)await apiP(endpoint,{method:'POST',body:pack({})});
  try{
   const response=await fetch(API+'/chats/'+account+'/media/'+encodeURIComponent(message.id),{credentials:'same-origin',cache:'no-store'});
   if(!response.ok)throw new Error('Downloaded media could not be read from Aharane storage.');
   const blob=await response.blob();
   if(blob.size){
    const waveform=message.k==='vn'?await chatAudioWaveformP(blob):[];
    await chatStoreP().writeMedia(account,chatIdentityP(account),message.id,blob,{mimeType:blob.type,fileName:message.f||'attachment',waveform});
    if(waveform.length)message.wf=waveform;
    const localUrl=URL.createObjectURL(blob),previous=P.chatMediaUrls.get(key);
    if(previous)URL.revokeObjectURL(previous);
    P.chatMediaUrls.set(key,localUrl);
   }
  }catch(cacheError){P.chatCacheError=String(cacheError?.message||cacheError)}
  P.messageFingerprints.delete(account+'|'+chat.jid+'|latest');
  await loadMessagesP(S.chat,0);
  if(!automatic)notifyP(P.chatMediaUrls.has(key)?'Media downloaded and saved on this device':'Media downloaded');
 }catch(error){
  const current=CH[S.chat]?.jid===chat.jid?CH[S.chat].m.find(item=>item.id===message.id):null;
  if(current)current.loading=false;else message.loading=false;
  if(automatic)P.autoMediaRetryAt.set(key,Date.now()+120000);
  drawMsgs();
  if(!automatic)notifyP(error.message);
 }finally{
  if(automatic)P.autoMediaDownloads.delete(key);
 }
}
window.downloadChatMediaP=downloadChatMediaP;
function setOpenChatSearchCountP(){
 const output=Q('#chat-search-count');if(!output)return;
 const matches=P.openChatSearchResults||[],index=Number(P.openChatSearchIndex)||0;
 output.textContent=matches.length?(index+1)+' of '+matches.length:'0 matches';
}
async function focusOpenChatSearchP(index){
 const matches=P.openChatSearchResults||[];if(!matches.length)return;
 P.openChatSearchIndex=(index+matches.length)%matches.length;
 const hit=matches[P.openChatSearchIndex],chat=CH[S.chat];if(!chat)return;
 let messageIndex=chat.m.findIndex(message=>message.id===hit.id);
 if(messageIndex<0){
  const account=S.cacc==='private'?'private':'public';
  P.messageFingerprints.delete(account+'|'+chat.jid+'|'+(Number(hit.timestamp)+1));
  await loadMessagesP(S.chat,Number(hit.timestamp)+1);
  messageIndex=chat.m.findIndex(message=>message.id===hit.id);
 }
 document.querySelectorAll('#msgs .chat-search-hit,#msgs .chat-search-hit-current').forEach(node=>node.classList.remove('chat-search-hit','chat-search-hit-current'));
 const target=Q('#msgs .b[data-i="'+messageIndex+'"]');
 if(target){target.classList.add('chat-search-hit-current');target.scrollIntoView({block:'center',behavior:'smooth'})}
 setOpenChatSearchCountP();
}
function scheduleOpenChatSearchP(value){
 const query=String(value||'').trim(),chat=CH[S.chat];P.openChatQuery=query;P.openChatSearchResults=[];P.openChatSearchIndex=0;setOpenChatSearchCountP();
 if(P.openChatSearchTimer)clearTimeout(P.openChatSearchTimer);
 if(query.length<2)return;
 P.openChatSearchTimer=setTimeout(async()=>{
  if(S.chat===null||P.openChatQuery!==query)return;
  const account=S.cacc==='private'?'private':'public',current=CH[S.chat];
  try{
   const response=await apiP('chats/'+account+'/'+encodeURIComponent(current.jid)+'/search?q='+encodeURIComponent(query)+'&limit=100');
   if(P.openChatQuery!==query||S.chat===null||CH[S.chat]?.jid!==current.jid)return;
   P.openChatSearchResults=response.results||[];P.openChatSearchIndex=0;setOpenChatSearchCountP();
   if(P.openChatSearchResults.length)await focusOpenChatSearchP(0);
  }catch(error){notifyP(error.message)}
 },350);
}
function bindConversationSearchP(){
 const toggle=Q('#chat-search-toggle'),bar=Q('#chat-searchbar'),input=Q('#chat-search-input');
 if(toggle)toggle.onclick=()=>{if(!bar)return;bar.hidden=!bar.hidden;if(!bar.hidden)input?.focus()};
 if(input)input.oninput=()=>scheduleOpenChatSearchP(input.value);
 if(input)input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();void focusOpenChatSearchP((Number(P.openChatSearchIndex)||0)+1)}};
 const previous=Q('#chat-search-prev'),next=Q('#chat-search-next'),close=Q('#chat-search-close');
 if(previous)previous.onclick=()=>void focusOpenChatSearchP((Number(P.openChatSearchIndex)||0)-1);
 if(next)next.onclick=()=>void focusOpenChatSearchP((Number(P.openChatSearchIndex)||0)+1);
 if(close)close.onclick=()=>{if(bar)bar.hidden=true;if(input)input.value='';scheduleOpenChatSearchP('');document.querySelectorAll('#msgs .chat-search-hit,#msgs .chat-search-hit-current').forEach(node=>node.classList.remove('chat-search-hit','chat-search-hit-current'))};
}
function observeVisibleAutoChatMediaP(){
 P.autoMediaObserver?.disconnect();P.autoMediaObserver=null;
 const root=Q('#msgs');
 if(!root||S.chat===null||S.tab!=='chats'||!navigator.onLine||P.chatOffline||typeof IntersectionObserver==='undefined')return;
 const account=S.cacc==='private'?'private':'public';
 const eligible=message=>{
  if(!message||message.mediaAvailable!==true||message.mediaUnavailable||message.loading||!message.id)return false;
  const automaticKind=message.k==='sticker'||message.k==='vn';
  const alreadyDownloaded=Boolean(message.u||message.dl);
  if(!automaticKind&&!alreadyDownloaded)return false;
  const key=account+'|'+CH[S.chat]?.jid+'|'+String(message.id);
  return !P.chatMediaUrls.has(key);
 };
 P.autoMediaObserver=new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(!entry.isIntersecting)continue;
   const index=Number(entry.target.dataset.i),message=CH[S.chat]?.m[index];
   if(eligible(message))void downloadChatMediaP(index,true);
  }
 },{root,rootMargin:'120px 0px',threshold:0.05});
 root.querySelectorAll('.b[data-i]').forEach(b=>{
  const index=Number(b.dataset.i),message=CH[S.chat]?.m[index];
  if(eligible(message))P.autoMediaObserver.observe(b);
 });
}
function preserveChatScrollDrawP(){
 const el=Q('#msgs'),top=el?.scrollTop||0,wasNearBottom=el?el.scrollHeight-el.scrollTop-el.clientHeight<120:true;
 const chat=S.chat==null?null:CH[S.chat];
 const chatKey=chat?(S.cacc+'|'+String(chat.jid||chat.n||S.chat)):'';
 if(chatKey!==P.chatAnimationKey){
  P.chatAnimationKey=chatKey;
  P.chatAnimationSeen=new Set();
  P.chatAnimationBaseline=true;
 }
 drawMsgsBaseP();
 renderChatSyncStateP();
 observeVisibleAutoChatMediaP();
 if(chat&&el){
  const messages=Array.isArray(chat.m)?chat.m:[];
  if(P.chatAnimationBaseline){
   for(const message of messages)if(message?.id)P.chatAnimationSeen.add(String(message.id));
   if(messages.length)P.chatAnimationBaseline=false;
  }else{
   const added=messages.filter(message=>message?.id&&!P.chatAnimationSeen.has(String(message.id)));
   for(const message of messages)if(message?.id)P.chatAnimationSeen.add(String(message.id));
   for(const message of added){
    const id=String(message.id);
    const bubble=[...el.querySelectorAll('.b[data-message-id]')].find(node=>node.dataset.messageId===id);
    const unit=bubble?.closest('.message-unit');
    if(!unit)continue;
    const direction=message.d==='o'?'sending':'receiving';
    unit.classList.add('chat-message-enter','chat-message-'+direction);
    unit.addEventListener('animationend',event=>{
     if(event.target===unit)unit.classList.remove('chat-message-enter','chat-message-'+direction);
    },{once:true});
   }
  }
 }
 if(el&&!wasNearBottom){el.scrollTop=top;Q('#jump')?.classList.add('on')}
 if(chat){P.renderedChatKey=chatKey;P.renderedChatSignature=chatDomSignatureP(chat)}
}
function renderKeepingChatSearchP(){
 const old=Q('#cq'),focused=old===document.activeElement,start=old?.selectionStart,end=old?.selectionEnd;
 render();
 if(focused){const next=Q('#cq');if(next){next.focus({preventScroll:true});try{next.setSelectionRange(start,end)}catch{}}}
}
function chatSearchPanelP(){
 const query=P.chatSearchQuery;
 if(!query)return '';
 let body='';
 if(query.length<2)body='<div class="empty">Type at least two characters to search saved messages.</div>';
 else if(P.chatSearchLoading)body='<div class="empty">Searching message history…</div>';
 else if(P.chatSearchError)body='<div class="empty">Search unavailable: '+escP(P.chatSearchError)+'</div>';
 else if(!P.chatSearchResults.length)body='<div class="empty">No stored messages match “'+escP(query)+'”. Search includes older saved messages, not only the latest preview.</div>';
 else body=P.chatSearchResults.map(hit=>'<button class="row" data-search-jid="'+escP(hit.jid)+'" data-search-before="'+escP(String(Number(hit.timestamp||0)+1))+'"><span class="av '+(String(hit.jid).endsWith('@g.us')?'grp':'')+'">'+(String(hit.jid).endsWith('@g.us')?ico('grp'):escP(String(hit.pushName||hit.jid).charAt(0).toUpperCase()))+'</span><span class="grow"><span class="t" style="display:block">'+escP(hit.pushName||hit.jid)+'</span><span class="d" style="display:block;white-space:normal">'+escP(hit.text||hit.fileName||('Attachment · '+hit.type))+'</span></span><span class="d">'+rel(hit.timestamp)+'</span></button>').join('');
 return '<div style="margin:0 0 14px"><div class="d" style="margin:0 2px 6px">Message matches</div><div class="card list">'+body+'</div></div>';
}
function updateChatSearchPanelP(){
 const target=Q('#chat-search-results');if(!target)return;
 target.innerHTML=chatSearchPanelP();
 target.querySelectorAll('[data-search-jid]').forEach(button=>button.onclick=()=>openChatSearchHitP(button.dataset.searchJid,button.dataset.searchBefore).catch(error=>notifyP(error.message)));
}
function scheduleChatSearchP(value){
 const query=String(value||'').trim();P.chatSearchQuery=query;P.chatSearchResults=[];P.chatSearchError='';P.chatSearchLoading=query.length>=2;
 if(P.chatSearchTimer)clearTimeout(P.chatSearchTimer);
 updateChatSearchPanelP();
 if(query.length<2)return;
 P.chatSearchTimer=setTimeout(async()=>{
  const account=S.cacc==='private'?'private':'public';
  try{
   const result=await apiP('chats/'+account+'/search?q='+encodeURIComponent(query)+'&limit=60');
   if(P.chatSearchQuery!==query||S.cacc!==account)return;
   P.chatSearchResults=result.results||[];P.chatSearchLoading=false;updateChatSearchPanelP();
  }catch(error){
   if(P.chatSearchQuery!==query)return;
   P.chatSearchError=error.message;P.chatSearchLoading=false;updateChatSearchPanelP();
  }
 },400);
}
async function openChatSearchHitP(jid,before){
 let index=CH.findIndex(c=>c.jid===jid);
 if(index<0){await refreshChatsP();index=CH.findIndex(c=>c.jid===jid)}
 if(index<0)return notifyP('That conversation is no longer visible.');
 openChatBase(index);
 const account=S.cacc==='private'?'private':'public';
 P.messageFingerprints.delete(account+'|'+jid+'|'+(Number(before)||'latest'));
 await loadMessagesP(index,Number(before)||0);
}
async function accountActionP(id,action){try{await apiP('accounts/'+id+'/'+action,{method:'POST',body:pack({})});await refreshRuntimeP();render();notifyP('Account '+action+' requested')}catch(error){notifyP(error.message)}}
function bindProductionP(){
 const pairingOpen=S.tab==='home'&&S.sub==='pair';
 document.body.classList.toggle('aharane-pairing-open',pairingOpen);
 const bottomNavigation=Q('#nav');
 if(bottomNavigation)bottomNavigation.style.display=pairingOpen?'none':'';
 bindChatAppearancePageP();
 const exportSource=Q('#export-bot-source');if(exportSource)exportSource.onclick=()=>exportBotSourceP(exportSource);
 document.querySelectorAll('[data-open]').forEach(b=>b.onclick=async()=>{const name=b.dataset.open;if(typeof node(S.path)[name]==='object'){S.path.push(name);S.sel={};try{await loadTreeP(currentPathP())}catch(e){notifyP(e.message)}render()}else openLiveFileP(name).catch(e=>notifyP(e.message))});
 document.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>fileMenuP(b.dataset.m,b));
 document.querySelectorAll('[data-package]').forEach(b=>b.onclick=()=>packageMenuP(b.dataset.package,b));
 document.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>{const wrap=b.closest('.chat-row-wrap');if(wrap?.dataset.swipeHandled==='1'){wrap.dataset.swipeHandled='0';return}if(wrap?.classList.contains('swiped'))return;openChat(+b.dataset.c)});
 document.querySelectorAll('[data-pair-account]').forEach(b=>b.onclick=()=>openPair(b.dataset.pairAccount==='private'?0:1));
 document.querySelectorAll('[data-account]').forEach(b=>b.onclick=()=>accountActionP(b.dataset.account,b.dataset.action));
 const owner=Q('#save-owners');if(owner)owner.onclick=saveOwnersP;
 const env=Q('#prod-save-env');if(env)env.onclick=saveEnvP;
 const saveConfig=Q('#csv');if(saveConfig)saveConfig.onclick=saveConfigP;
 document.querySelectorAll('[data-e]').forEach(input=>input.oninput=()=>{const row=envs[Number(input.dataset.e)];if(row&&!row.readOnly){row.v=input.value;envDirty=true}});
 const fileEditor=Q('#ed');if(fileEditor){
  const editorPath=S.cur;
  fileEditor.oninput=()=>{
   const [directory,name]=getFile(editorPath);directory[name]=fileEditor.value;
   const count=Q('#ec');if(count)count.textContent=fileEditor.value.split('\n').length+' lines';
   scheduleFileAutosaveP(editorPath,fileEditor.value);
  };
  fileEditor.onblur=()=>{void flushFileAutosaveP(editorPath)};
 }
 const save=Q('#prod-file-save');if(save)save.onclick=saveLiveFileP;
 const discard=Q('#prod-discard-files');if(discard)discard.onclick=discardFilesP;
 const discardStale=Q('#prod-discard-stale-files');if(discardStale)discardStale.onclick=discardFilesP;
 const recover=Q('#prod-recover-files');if(recover)recover.onclick=recoverFilesP;
 const restoreDevice=Q('#prod-restore-device-draft');if(restoreDevice)restoreDevice.onclick=restoreDeviceDraftP;
 const keepServer=Q('#prod-keep-server-version');if(keepServer)keepServer.onclick=keepServerFileP;
 const down=Q('#prod-file-download');if(down)down.onclick=()=>downloadSourceFileP(S.cur,S.cur.split('/').pop()).catch(e=>notifyP(e.message));
 const upload=Q('#upl');if(upload)upload.onchange=async e=>{
  const files=[...e.target.files];e.target.value='';
  for(const file of files){
   try{
    if(/\.zip$/i.test(file.name)){
     const result=await uploadZipP(file);notifyP('Validated '+file.name+' ('+result.fileCount+' files)');
    }else{
     if(!/\.(js|mjs|cjs|json|md|html|css|txt|yml|yaml)$/i.test(file.name))throw new Error('Only approved source and text files can be uploaded.');
     await apiP('files',{method:'POST',body:pack({parentPath:currentPathP(),name:file.name,type:'file',content:await file.text()})});
     notifyP('Uploaded '+file.name);
    }
   }catch(error){notifyP(error.message)}
  }
  try{await loadTreeP(currentPathP());P.packages=await loadPackagesP();P.packageError='';P.filesError='';render()}
  catch(error){P.packageError=error.message;notifyP(error.message)}
 };
 const search=Q('#cq');if(search)search.oninput=()=>{S.cq=search.value;scheduleChatSearchP(search.value)};
 const swap=Q('#chsw');if(swap)swap.onclick=switchChatsP;
 const moreChats=Q('#chat-list-more');if(moreChats)moreChats.onclick=()=>{const menu=Q('#chat-list-more-menu');if(menu)closeChatListMenuP();else openChatListMenuP(moreChats)};
 const visibility=Q('#chat-visibility');if(visibility)visibility.onclick=()=>openChatVisibilityP();
 const pair=Q('#prod-pair-code');if(pair)pair.onclick=getPairCodeP;
 const qr=Q('#prod-qr-request');if(qr)qr.onclick=requestQrP;
 const cancelPair=Q('#prod-cancel-pairing');if(cancelPair)cancelPair.onclick=cancelPairingP;
 const pairBack=Q('#prod-pair-back');if(pairBack)pairBack.onclick=leavePairingP;
 const repair=Q('#prod-pair-repair');if(repair)repair.onclick=repairPairP;
 const reconnect=Q('#prod-pair-reconnect');if(reconnect)reconnect.onclick=reconnectPairP;
 const openConfig=Q('#pair-open-config');if(openConfig)openConfig.onclick=()=>{
  S.cprof=S.pi===1?'public':'private';C=CS[S.cprof];
  C.owner=S.cprof==='private'?(P.owners.ownerNumber||P.owners.privateOwnerNumber||''):(P.owners.publicBotNumber||'');C.prefix=S.cprof==='private'?'.':'!';
  C0=JSON.stringify(C);C0S[S.cprof]=C0;cfgD=false;DS[S.cprof]=false;openCfg();
 };
 const copy=Q('#prod-copy-code');if(copy)copy.onclick=()=>navigator.clipboard?.writeText(S.pin||'').then(()=>notifyP('Pairing code copied')).catch(()=>notifyP('Select and copy the code'));
 document.querySelectorAll('[data-pm]').forEach(b=>b.onclick=()=>selectPairMethodP(b.dataset.pm));
 const clear=Q('#lcl');if(clear)clear.onclick=clearActivityP;
 const starred=Q('#chat-starred');if(starred)starred.onclick=()=>openStarredMessagesP();
 const appearanceList=Q('#chat-appearance-list');if(appearanceList)appearanceList.remove();
 if(S.chat!==null){ensureChatToolsP();updateBulkBarP()}
 const source=Q('#open-app-source');if(source)source.onclick=()=>openAppSourceP('index.html');
 const localSource=Q('#offline-open-source');if(localSource)localSource.onclick=()=>openAppSourceP('index.html');
 const backSource=Q('#back-from-app-source');if(backSource)backSource.onclick=()=>{S.sub=null;render()};
 document.querySelectorAll('[data-app-source]').forEach(b=>b.onclick=()=>openAppSourceP(b.dataset.appSource));
 const editor=Q('#app-source-editor');if(editor)editor.oninput=()=>{P.appSourceDirty=true;const status=Q('#app-source-status');if(status)status.textContent='Unsaved changes'};
 const saveSource=Q('#save-app-source');if(saveSource)saveSource.onclick=saveAppSourceP;
 const downloadSource=Q('#download-app-source');if(downloadSource)downloadSource.onclick=()=>downloadP(P.appSourcePath,new Blob([Q('#app-source-editor')?.value||''],{type:'text/plain'}));
 const resetSource=Q('#reset-app-source');if(resetSource)resetSource.onclick=resetAppSourceP;
 const change=Q('#change-password');if(change)change.onclick=changePasswordP;
 const logout=Q('#sign-out');if(logout)logout.onclick=signOutP;
 const apply=Q('#prod-apply-files');if(apply)apply.onclick=applyFilesP;
 const retryPackages=Q('#prod-retry-packages');if(retryPackages)retryPackages.onclick=async()=>{retryPackages.disabled=true;try{P.packages=await loadPackagesP();P.packageError='';render()}catch(error){P.packageError=error.message;notifyP(error.message)}finally{retryPackages.disabled=false}};
 const retryFiles=Q('#prod-retry-files');if(retryFiles)retryFiles.onclick=async()=>{try{await loadTreeP(currentPathP());P.filesError='';render()}catch(error){P.filesError=error.message;notifyP(error.message)}};
 if(!(Q('#prod-qr-panel')&&S.sub==='pair')&&P.qrTimer){clearInterval(P.qrTimer);P.qrTimer=null}
 if(S.tab==='files'&&S.path[0]==='updates'&&!P.packagesLoading){
  P.packagesLoading=true;
  loadPackagesP().then(x=>{P.packages=x;P.packageError='';if(S.tab==='files'&&S.path[0]==='updates')render()}).catch(()=>{}).finally(()=>{P.packagesLoading=false});
 }
 if(S.tab==='chats'&&!P.chatLoaded){
  refreshChatsP().then(()=>{P.chatLoaded=true;if(S.tab==='chats')render()}).catch(error=>{P.chatLoaded=false;notifyP(error.message)});
 }
 if(S.tab==='chats'&&!P.chatTimer)P.chatTimer=setInterval(async()=>{
  if(document.hidden||P.chatRefreshBusy||!navigator.onLine)return;
  if(P.offline){P.chatRefreshBusy=true;try{await connectLiveP()}finally{P.chatRefreshBusy=false}return}
  if(P.chatOffline)return;
  P.chatRefreshBusy=true;
  try{
   if(S.chat!==null){await loadMessagesP(S.chat);await flushChatOutboxP(S.cacc==='private'?'private':'public',CH[S.chat]?.jid||'')}
   else if(!Q('#cq')||document.activeElement!==Q('#cq')){
    await refreshChatsP();
    if(S.tab==='chats'&&!P.chatSearchQuery)render();
   }
  }catch{}
  finally{P.chatRefreshBusy=false}
 },15000);
 if(S.tab==='chats')bindChatRowsP();
 if(S.chat!==null)bindConversationSearchP();
 if(S.tab!=='chats'&&P.chatTimer){clearInterval(P.chatTimer);P.chatTimer=null}
}
function homeViewP(){
 const accounts=['private','public'].map(id=>{
  const a=P.runtime?.accounts?.[id]||{},name=id==='private'?'Private WhatsApp':'Public WhatsApp';
  const state=a.connected?'Connected':['needs-pairing','reconnect-exhausted'].includes(a.state)?'Needs re-pairing':a.registered?'Paired · offline':'Not paired';
  const tone=a.connected?'':(a.state==='needs-pairing'?'off':'warn');
  let action='';
  if(a.connected)action='<button class="btn sm" data-pair-account="'+id+'">Manage</button><button class="btn sm" data-account="'+id+'" data-action="stop">Stop</button>';
  else if(a.state==='needs-pairing')action='<button class="btn sm d" data-pair-account="'+id+'">Re-pair</button>';
  else if(a.registered)action='<button class="btn sm p" data-account="'+id+'" data-action="reconnect">Reconnect</button>';
  else action='<button class="btn sm p" data-pair-account="'+id+'">Link account</button>';
  return '<div class="row"><span class="av">'+(id==='private'?'P':'A')+'<i class="st av-dot '+(a.connected?'':'off')+'"></i></span><span class="grow"><div class="t">'+name+'</div><div class="d">'+escP(state)+'</div></span><span class="btns" style="margin:0;gap:6px;flex-wrap:wrap">'+action+'</span></div>';
 }).join('');
 const serviceOnline=Boolean(P.runtime)&&!P.offline;
 const service=serviceOnline?'Connected to Aharane service':'Service unavailable';
 const owner=P.owners.ownerNumber||P.owners.privateOwnerNumber||P.owners.publicOwnerNumber;
 const ownerStatus=owner?'Configured':'Needs configuration';
 const publicBot=P.owners.publicBotNumber?'Configured':'Needs configuration';
 return '<h1>Welcome back</h1><p class="sub">Your Aharane workspace.</p><div class="card" style="padding:16px"><div class="row" style="padding:4px 0"><span class="grow"><div class="t">Aharane service</div><div class="d">'+service+'</div></span><span class="pill '+(serviceOnline?'':'off')+'"><span class="dot"></span>'+(serviceOnline?'Online':'Offline')+'</span></div><div class="d" style="white-space:normal;margin-top:8px">Private and Public are independent WhatsApp sessions. An offline account does not stop the other one.</div></div><h2>WhatsApp accounts</h2><div class="card list">'+accounts+'</div><h2>Setup</h2><div class="card list"><button class="row" onclick="openCfg()"><span class="ic">'+ico('cfg')+'</span><span class="grow"><div class="t">Configuration</div><div class="d" style="white-space:normal;line-height:1.4">Shared Owner · '+ownerStatus+' · Public bot number · '+publicBot+'</div></span><span class="d">›</span></button></div><h2>Recent activity</h2><div class="card log" id="log">'+(logs.length?logs.map(l=>'<div><b>'+escP(l[1]||'now')+'</b>  '+escP(l[0])+'</div>').join(''):'<div class="d" style="padding:12px">No recent activity yet.</div>')+'</div>';
}

function installFileSaveLifecycleP(){
 if(window.__aharaneFileSaveLifecycle)return;
 window.__aharaneFileSaveLifecycle=true;
 window.addEventListener('online',()=>{void flushAllFileAutosavesP()});
 window.addEventListener('pagehide',()=>{void flushAllFileAutosavesP()});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')void flushAllFileAutosavesP()});
 window.addEventListener('offline',()=>{
  for(const path of fileAutosaveQueuedP.keys())setFileEditorStatusP(path,'Offline · draft saved on this device');
 });
}

const CHAT_APPEARANCE_DEFAULTS_P = {
 theme:'system',wallpaper:'default',incomingBubble:'#ffffff',outgoingBubble:'#d9f4e5',
 textScale:100,bubbleRadius:18,messageSpacing:'comfortable',chatDensity:'comfortable',
 showTimestamps:true,showPreviews:true,showAvatars:true,reduceMotion:false,largerText:false,customWallpaperMime:''
};
let appearanceDraftP=null;
function chatBubbleTextColorP(value){
 let hex=String(value||'').trim().replace(/^#/,'');
 if(/^[0-9a-f]{3}$/i.test(hex))hex=hex.split('').map(char=>char+char).join('');
 if(!/^[0-9a-f]{6}$/i.test(hex))return '#17221c';
 const channels=[0,2,4].map(index=>parseInt(hex.slice(index,index+2),16)/255);
 const linear=channels.map(channel=>channel<=.04045?channel/12.92:Math.pow((channel+.055)/1.055,2.4));
 const luminance=.2126*linear[0]+.7152*linear[1]+.0722*linear[2];
 return luminance>.179?'#17221c':'#f7fbf9';
}
function applyChatAppearanceP(value){
 const a={...CHAT_APPEARANCE_DEFAULTS_P,...(value||{})},root=document.documentElement,chat=Q('#chat'),msgs=Q('#msgs');
 P.chatAppearance=a;
 // App theme belongs to the main Appearance settings. Chat preferences must
 // never override an explicit Light or Dark choice.
 root.style.setProperty('--chat-incoming',a.incomingBubble);
 root.style.setProperty('--chat-outgoing',a.outgoingBubble);
 root.style.setProperty('--chat-incoming-text',chatBubbleTextColorP(a.incomingBubble));
 root.style.setProperty('--chat-outgoing-text',chatBubbleTextColorP(a.outgoingBubble));
 root.style.setProperty('--chat-text-scale',(Number(a.textScale)||100)+'%');
 root.style.setProperty('--chat-bubble-radius',(Number(a.bubbleRadius)||18)+'px');
 root.style.setProperty('--chat-message-gap',a.messageSpacing==='compact'?'3px':a.messageSpacing==='spacious'?'11px':'6px');
 root.style.setProperty('--chat-row-height',a.chatDensity==='compact'?'58px':'72px');
 root.dataset.chatLargerText=a.largerText?'true':'false';
 root.dataset.chatReducedMotion=a.reduceMotion?'true':'false';
 root.dataset.chatShowPreviews=a.showPreviews?'true':'false';
 root.dataset.chatShowAvatars=a.showAvatars?'true':'false';
 root.dataset.chatShowTimestamps=a.showTimestamps?'true':'false';
 if(chat){
  chat.dataset.showTimestamps=a.showTimestamps?'true':'false';
  chat.dataset.showPreviews=a.showPreviews?'true':'false';
  chat.dataset.showAvatars=a.showAvatars?'true':'false';
 }
 if(msgs){
  const backgrounds={
   default:'none',
   sage:'linear-gradient(145deg,#e6eee8,#f1f4ef)',
   sand:'linear-gradient(145deg,#f3eadc,#f8f4ec)',
   slate:'linear-gradient(145deg,#e5e9ed,#f2f4f6)',
   lavender:'linear-gradient(145deg,#ece8f3,#f6f3fa)',
   dots:'radial-gradient(circle,#8b9b91 1px,transparent 1.5px)',
   grid:'linear-gradient(#a1aea5 1px,transparent 1px),linear-gradient(90deg,#a1aea5 1px,transparent 1px)',
   custom:'none'
  };
  msgs.style.backgroundColor=a.wallpaper==='default'?'var(--bg)':a.wallpaper==='sage'?'#eef3ef':a.wallpaper==='sand'?'#f6f0e5':a.wallpaper==='slate'?'#edf0f3':a.wallpaper==='lavender'?'#f1edf7':'#edf1ed';
  msgs.style.backgroundImage=a.wallpaper==='custom'?'url("'+API+'/chat-appearance/wallpaper?v='+encodeURIComponent(P.chatAppearanceVersion||'1')+'")':(backgrounds[a.wallpaper]||'none');
  msgs.style.backgroundSize=a.wallpaper==='dots'?'18px 18px':a.wallpaper==='grid'?'22px 22px,22px 22px':a.wallpaper==='custom'?'cover':'auto';
  msgs.style.backgroundPosition='center';
  msgs.style.backgroundAttachment='local';
 }
}
function appearanceOptionsP(){
 const a=appearanceDraftP||{...CHAT_APPEARANCE_DEFAULTS_P};
 const choices=(field,items)=>'<div class="appearance-choices">'+items.map(([value,label])=>'<button type="button" class="appearance-choice '+(a[field]===value?'on':'')+'" data-app-choice="'+field+'" data-value="'+value+'">'+label+'</button>').join('')+'</div>';
 const toggle=(field,label,description)=>'<label class="appearance-toggle"><span><b>'+label+'</b><small>'+description+'</small></span><input type="checkbox" data-app-input="'+field+'" '+(a[field]?'checked':'')+'></label>';
 return '<section class="chat-appearance-page" id="chat-appearance-page">'+
  '<button class="btn sm" type="button" data-app-action="back">Back to More</button><h1 style="margin-top:14px">Chat appearance</h1><p class="sub">Changes apply across Private and Public chat views.</p>'+
  '<h2>Chat wallpaper</h2><div class="card appearance-page-card">'+choices('wallpaper',[['default','Default'],['sage','Sage'],['sand','Sand'],['slate','Slate'],['lavender','Lavender'],['dots','Dots'],['grid','Grid'],['custom','Custom']])+'<div class="appearance-inline"><button class="btn sm" type="button" data-app-action="upload">Choose image</button><button class="btn sm" type="button" data-app-action="clear-wallpaper">Remove custom image</button><input type="file" id="appearance-upload" accept="image/jpeg,image/png,image/webp" hidden></div></div>'+
  '<h2>Message bubbles</h2><div class="card appearance-page-card"><div class="appearance-colours"><label>Incoming <input type="color" data-app-input="incomingBubble" value="'+escP(a.incomingBubble)+'"></label><label>Outgoing <input type="color" data-app-input="outgoingBubble" value="'+escP(a.outgoingBubble)+'"></label></div>'+
  '<label class="appearance-range"><span>Text size <b data-app-value="textScale">'+Number(a.textScale)+'%</b></span><input type="range" min="80" max="130" step="5" data-app-input="textScale" value="'+Number(a.textScale)+'"></label>'+
  '<label class="appearance-range"><span>Bubble roundness <b data-app-value="bubbleRadius">'+Number(a.bubbleRadius)+' px</b></span><input type="range" min="8" max="28" step="2" data-app-input="bubbleRadius" value="'+Number(a.bubbleRadius)+'"></label>'+
  '<div class="appearance-preview"><div class="d">Preview</div><div class="appearance-preview-bubble">Incoming message</div><div class="appearance-preview-bubble outgoing">Your message</div></div></div>'+
  '<h2>Message spacing</h2><div class="card appearance-page-card">'+choices('messageSpacing',[['compact','Compact'],['comfortable','Comfortable'],['spacious','Spacious']])+'</div>'+
  '<h2>Chat list</h2><div class="card appearance-page-card">'+choices('chatDensity',[['compact','Compact'],['comfortable','Comfortable']])+
  toggle('showTimestamps','Show message times','Display the time under each message')+
  toggle('showPreviews','Show message previews','Show the latest message in the chat list')+
  toggle('showAvatars','Show profile pictures','Keep contact and group avatars visible')+
  toggle('largerText','Larger interface text','Increase text size across the chat view')+
  toggle('reduceMotion','Reduce motion','Use fewer movement and transition effects')+'</div>'+
  '<div class="btns chat-appearance-actions"><button class="btn" type="button" data-app-action="reset">Reset</button><span class="grow"></span><button class="btn" type="button" data-app-action="cancel">Discard</button><button class="btn p" type="button" data-app-action="save">Save changes</button></div>'+
  '</section>';
}
function chatAppearanceViewP(){return appearanceOptionsP()}
window.chatAppearanceViewP=chatAppearanceViewP;
function leaveChatAppearanceP(){
 appearanceDraftP=null;applyChatAppearanceP(P.chatAppearance||CHAT_APPEARANCE_DEFAULTS_P);
 S.sub=null;render();scrollTo(0,0);
}
function bindChatAppearancePageP(){
 const root=Q('#chat-appearance-page');if(!root)return;
 root.querySelectorAll('[data-app-choice]').forEach(button=>button.onclick=()=>{
  appearanceDraftP[button.dataset.appChoice]=button.dataset.value;applyChatAppearanceP(appearanceDraftP);render();
 });
 root.oninput=event=>{
  const input=event.target.closest('[data-app-input]');if(!input)return;
  const key=input.dataset.appInput;
  appearanceDraftP[key]=input.type==='checkbox'?input.checked:(input.type==='range'?Number(input.value):input.value);
  applyChatAppearanceP(appearanceDraftP);
  const display=root.querySelector('[data-app-value="'+key+'"]');
  if(display)display.textContent=key==='textScale'?input.value+'%':input.value+' px';
 };
 root.querySelectorAll('[data-app-action]').forEach(button=>button.onclick=async()=>{
  const action=button.dataset.appAction;
  if(action==='back'||action==='cancel'){leaveChatAppearanceP();return}
  if(action==='upload'){Q('#appearance-upload')?.click();return}
  if(action==='reset'){appearanceDraftP={...CHAT_APPEARANCE_DEFAULTS_P};applyChatAppearanceP(appearanceDraftP);render();return}
  if(action==='clear-wallpaper'){
   button.disabled=true;
   try{const r=await apiP('chat-appearance/wallpaper',{method:'DELETE'});appearanceDraftP=r.appearance||{...appearanceDraftP,wallpaper:'default'};P.chatAppearanceVersion=Date.now();applyChatAppearanceP(appearanceDraftP);render();notifyP('Custom wallpaper removed')}
   catch(error){button.disabled=false;notifyP(error.message)}
   return;
  }
  if(action==='save'){
   button.disabled=true;button.textContent='Saving changes…';
   try{
    const r=await apiP('chat-appearance',{method:'PUT',body:pack({appearance:appearanceDraftP})});
    P.chatAppearance=r.appearance||appearanceDraftP;P.chatAppearanceVersion=Date.now();applyChatAppearanceP(P.chatAppearance);appearanceDraftP=null;S.sub=null;render();scrollTo(0,0);notifyP('Chat appearance saved');
   }catch(error){button.disabled=false;button.textContent='Save changes';notifyP(error.message)}
  }
 });
 const upload=Q('#appearance-upload');if(upload)upload.onchange=async()=>{
  const file=upload.files?.[0];upload.value='';if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>2*1024*1024){notifyP('Choose a JPG, PNG or WebP image up to 2 MB.');return}
  try{const r=await apiP('chat-appearance/wallpaper',{method:'POST',body:file,headers:{'Content-Type':file.type}});appearanceDraftP=r.appearance||appearanceDraftP;P.chatAppearanceVersion=Date.now();applyChatAppearanceP(appearanceDraftP);render();notifyP('Wallpaper image saved')}
  catch(error){notifyP(error.message)}
 };
}
async function loadChatAppearanceP(){
 try{const r=await apiP('chat-appearance');P.chatAppearance={...CHAT_APPEARANCE_DEFAULTS_P,...(r.appearance||{})};P.chatAppearanceVersion=Date.now();applyChatAppearanceP(P.chatAppearance);return P.chatAppearance}
 catch(error){notifyP(error.message);return null}
}
async function openChatAppearanceP(){
 const loaded=await loadChatAppearanceP();if(!loaded)return;
 appearanceDraftP={...loaded};S.sub='chatappearance';render();scrollTo(0,0);
}
window.openChatAppearanceP=openChatAppearanceP;
const STICKER_EMOJI_GROUPS_P={
 Faces:['😀','😃','😄','😁','😆','😂','🤣','😊','😉','😍','🥰','😘','😎','🥳','😭','😴','🤔','🙄','😤','🥺'],
 Reactions:['👍','👎','👏','🙌','🙏','🤝','💪','✌️','🤞','🫶','❤️','🧡','💛','💚','💙','💜','✨','🔥','💯','🎉'],
 Animals:['🐶','🐱','🐼','🐸','🦊','🐻','🐵','🐧','🐥','🦄','🐢','🦋','🐝','🐙','🦖','🐳'],
 Food:['🍕','🍔','🍟','🌮','🍿','🍩','🍪','🍉','🍓','🍇','🍍','🥑','☕','🧋','🍰','🎂'],
 Objects:['💎','👑','🎁','🎈','🎯','⚽','🏆','💡','📌','💤','🚀','🌈','☀️','🌙','⭐','🌻']
};
let stickerTrayCategoryP='Faces';
function renderStickerTrayP(){
 const root=Q('#chat-sticker-tray');if(!root)return;
 const categories=Object.keys(STICKER_EMOJI_GROUPS_P);
 root.innerHTML='<div class="sticker-tray-head"><b>Sticker tray</b><span class="grow"></span><button type="button" data-sticker-upload>Use WebP sticker</button><button type="button" data-sticker-close aria-label="Close sticker tray">×</button></div>'+
  '<div class="sticker-tray-tabs" role="tablist">'+categories.map(category=>'<button type="button" role="tab" aria-selected="'+(category===stickerTrayCategoryP)+'" class="'+(category===stickerTrayCategoryP?'active':'')+'" data-sticker-category="'+category+'">'+category+'</button>').join('')+'</div>'+
  '<div class="sticker-tray-grid">'+STICKER_EMOJI_GROUPS_P[stickerTrayCategoryP].map(emoji=>'<button type="button" data-sticker-emoji="'+emoji+'" aria-label="Send '+emoji+' sticker">'+emoji+'</button>').join('')+'</div>'+
  '<input type="file" data-sticker-file accept="image/webp" hidden>';
 root.querySelectorAll('[data-sticker-category]').forEach(button=>button.onclick=()=>{stickerTrayCategoryP=button.dataset.stickerCategory;renderStickerTrayP()});
 root.querySelector('[data-sticker-close]')?.addEventListener('click',()=>setStickerTrayOpenP(false));
 root.querySelector('[data-sticker-upload]')?.addEventListener('click',()=>root.querySelector('[data-sticker-file]')?.click());
 root.querySelector('[data-sticker-file]')?.addEventListener('change',async event=>{
  const file=event.target.files?.[0];event.target.value='';if(!file)return;
  if(file.type!=='image/webp'){notifyP('Choose a WebP sticker file.');return}
  setStickerTrayOpenP(false);
  try{await sendChatP({b:file,f:file.name||'sticker.webp',ts:Date.now()})}catch(error){notifyP(error.message)}
 });
 root.querySelectorAll('[data-sticker-emoji]').forEach(button=>button.onclick=async()=>{
  const emoji=button.dataset.stickerEmoji;if(!emoji)return;
  root.querySelectorAll('[data-sticker-emoji]').forEach(item=>item.disabled=true);
  try{
   const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
   const context=canvas.getContext('2d');if(!context)throw new Error('Sticker rendering is unavailable in this browser.');
   context.clearRect(0,0,512,512);context.textAlign='center';context.textBaseline='middle';context.font='330px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
   context.lineJoin='round';context.lineWidth=30;context.strokeStyle='#ffffff';context.shadowColor='rgba(0,0,0,.16)';context.shadowBlur=22;context.strokeText(emoji,256,258);context.shadowBlur=0;context.fillText(emoji,256,258);
   const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Could not render this emoji as a sticker.')),'image/webp',.92));
   if(blob.type!=='image/webp')throw new Error('This browser cannot create WebP stickers. Choose a WebP sticker file instead.');
   setStickerTrayOpenP(false);await sendChatP({b:blob,f:'emoji-sticker.webp',ts:Date.now()});
  }catch(error){notifyP(error.message);root.querySelectorAll('[data-sticker-emoji]').forEach(item=>item.disabled=false)}
 });
}
function setStickerTrayOpenP(open){
 const root=Q('#chat-sticker-tray'),button=Q('#chat-sticker-toggle');if(!root||!button)return;
 root.hidden=!open;button.setAttribute('aria-expanded',String(Boolean(open)));
 if(open){renderStickerTrayP();root.scrollIntoView({block:'nearest',behavior:'smooth'})}
}
function ensureStickerTrayP(){
 const chat=Q('#chat'),form=Q('#cf'),input=Q('#ci');if(!chat||!form||!input)return;
 if(!Q('#chat-sticker-tray')){const tray=document.createElement('section');tray.id='chat-sticker-tray';tray.className='sticker-tray';tray.hidden=true;tray.setAttribute('aria-label','Sticker tray');chat.insertBefore(tray,form)}
 if(!Q('#chat-sticker-toggle')){const button=document.createElement('button');button.type='button';button.id='chat-sticker-toggle';button.className='ib sticker-tray-toggle';button.textContent='🙂';button.setAttribute('aria-label','Open sticker tray');button.setAttribute('aria-expanded','false');form.insertBefore(button,input);button.onclick=()=>setStickerTrayOpenP(Q('#chat-sticker-tray')?.hidden!==false)}
 if(!Q('#chat-sticker-tray').dataset.ready){Q('#chat-sticker-tray').dataset.ready='1';renderStickerTrayP()}
}
function ensureChatToolsP(){
 const header=Q('.ch');if(!header)return;
 ensureStickerTrayP();
 const search=Q('#chat-search-toggle');
 const tools=[
  ['chat-info-action','Chat information','<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>'],
  ['chat-gallery-action','Shared media','<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/>']
 ];
 for(const [id,label,path] of tools)if(!Q('#'+id)){
  const b=document.createElement('button');b.type='button';b.className='ib';b.id=id;b.setAttribute('aria-label',label);b.title=label;
  b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+path+'</svg>';
  header.insertBefore(b,search||null);
 }
 const chat=Q('#chat');
 if(chat&&!Q('#chat-bulkbar')){
  const bar=document.createElement('div');bar.id='chat-bulkbar';bar.hidden=true;
  const msgs=Q('#msgs');chat.insertBefore(bar,msgs||null);
 }
 if(!Q('#msgs')?.dataset.bulkBound){
  const messages=Q('#msgs');if(messages){messages.dataset.bulkBound='1';messages.addEventListener('click',event=>{
   const button=event.target.closest('[data-bulk-toggle]');if(!button)return;
   event.preventDefault();event.stopPropagation();toggleBulkMessageP(Number(button.dataset.bulkToggle));
  })}
 }
 const info=Q('#chat-info-action');if(info)info.onclick=()=>openChatInfoP();
 const gallery=Q('#chat-gallery-action');if(gallery)gallery.onclick=()=>openChatGalleryP();
 const messages=Q('#msgs');
 if(messages&&!messages.dataset.localHistoryBound){
  messages.dataset.localHistoryBound='1';
  messages.addEventListener('scroll',()=>{if(messages.scrollTop<80)void loadOlderChatHistoryP()},{passive:true});
 }
}
async function openChatInfoP(){
 const chat=CH[S.chat];if(!chat?.jid)return;
 try{
  const account=S.cacc==='private'?'private':'public',r=await apiP('chats/'+account+'/'+encodeURIComponent(chat.jid)+'/info'),info=r.info||{};
  const picture=String(info.pictureUrl||'').startsWith('https:')?'<img class="chat-info-picture" src="'+escP(info.pictureUrl)+'" alt="">':'<div class="chat-info-picture fallback">'+escP((info.name||chat.n||'?').charAt(0).toUpperCase())+'</div>';
  const participants=(info.participants||[]).map(person=>'<div class="chat-info-person"><span>'+escP(String(person.id||'').replace(/@.*$/,''))+'</span><small>'+(person.superAdmin?'Group creator':person.admin?'Admin':'Member')+'</small></div>').join('');
  sheet('<div class="chat-info-panel">'+picture+'<h3>'+escP(info.name||chat.n)+'</h3><p class="sub">'+(info.group?'Group conversation':'WhatsApp contact')+'</p><div class="chat-info-actions"><button class="btn sm" data-info-action="gallery">Shared media</button><button class="btn sm" data-info-action="export">Export chat</button></div>'+
  '<div class="chat-info-row"><span>WhatsApp ID</span><b>'+escP(info.jid||chat.jid)+'</b></div>'+
  (info.description?'<div class="chat-info-row"><span>Description</span><p>'+escP(info.description)+'</p></div>':'')+
  (info.createdAt?'<div class="chat-info-row"><span>Created</span><b>'+new Date(info.createdAt).toLocaleDateString()+'</b></div>':'')+
  (info.group?'<div class="chat-info-row"><span>Participants</span><b>'+Number(info.participantCount||0)+'</b></div><div class="chat-info-people">'+participants+'</div>':'')+
  '<div class="btns"><button class="btn" type="button" onclick="closeSheet()">Close</button><span class="grow"></span></div></div>');
  Q('#sheet')?.querySelectorAll('[data-info-action]').forEach(b=>b.onclick=()=>{const a=b.dataset.infoAction;closeSheet();if(a==='gallery')openChatGalleryP();else if(a==='export')openChatExportChoiceP()});
 }catch(error){notifyP(error.message)}
}
async function openChatGalleryP(){
 const chat=CH[S.chat];if(!chat?.jid)return;
 try{
  const account=S.cacc==='private'?'private':'public',r=await apiP('chats/'+account+'/'+encodeURIComponent(chat.jid)+'/gallery?limit=300'),items=r.items||[];
  const cards=items.map((item,index)=>{
   const label=item.type==='image'?'Photo':item.type==='video'?'Video':item.type==='audio'?'Audio':item.type==='sticker'?'Sticker':'Document';
   const preview=item.mediaUrl&&['image','sticker'].includes(item.type)?'<img src="'+escP(item.mediaUrl)+'" alt="" loading="lazy">':item.mediaUrl&&item.type==='video'?'<video src="'+escP(item.mediaUrl)+'#t=0.1" muted preload="metadata"></video>':'<span>'+label+'</span>';
   return '<button type="button" class="chat-gallery-item" data-gallery-index="'+index+'" '+(!item.mediaUrl?'data-gallery-download="'+index+'"':'')+'>'+preview+'<small>'+escP(item.fileName||label)+'</small></button>';
  }).join('');
  sheet('<div class="chat-gallery-panel"><h3>Shared media</h3><p class="sub">'+items.length+' saved or available attachments</p><div class="chat-gallery-grid">'+(cards||'<div class="empty">No shared media has been saved for this chat yet.</div>')+'</div><div class="btns"><button class="btn" type="button" onclick="closeSheet()">Close</button><span class="grow"></span><button class="btn p" type="button" data-gallery-export>Export chat</button></div></div>');
  Q('#sheet')?.querySelectorAll('[data-gallery-index]').forEach(button=>button.onclick=()=>{
   const item=items[Number(button.dataset.galleryIndex)];if(!item)return;
   if(item.mediaUrl){
    closeSheet();
    if(['image','sticker'].includes(item.type))openMv([{name:item.fileName||item.type,k:'img',url:item.mediaUrl,size:item.size}],0);
    else if(item.type==='video')openMv([{name:item.fileName||item.type,k:'vid',url:item.mediaUrl,size:item.size}],0);
    else window.open(item.mediaUrl,'_blank','noopener');
   }else if(item.mediaAvailable){void downloadGalleryItemP(item.id)}
   else notifyP(item.mediaUnavailable||'This attachment is not available.');
  });
  const exp=Q('[data-gallery-export]');if(exp)exp.onclick=()=>{closeSheet();openChatExportChoiceP()};
 }catch(error){notifyP(error.message)}
}
async function downloadGalleryItemP(messageId){
 const chat=CH[S.chat];if(!chat?.jid)return;
 const account=S.cacc==='private'?'private':'public';
 try{await apiP('chats/'+account+'/'+encodeURIComponent(chat.jid)+'/media/'+encodeURIComponent(messageId)+'/download',{method:'POST',body:pack({})});notifyP('Media downloaded');openChatGalleryP()}
 catch(error){notifyP(error.message)}
}
async function openChatExportChoiceP(){
 sheet('<h3>Export conversation</h3><p class="sub">Create a ZIP containing the saved message history and media already downloaded into Studio. You can also ask WhatsApp for remaining media first; this may use mobile data and take longer.</p><div class="chat-export-choice"><button class="row" type="button" data-export-mode="saved"><span class="grow"><b class="t">Saved media only</b><small class="d">Fast export using files already stored here</small></span><span>›</span></button><button class="row" type="button" data-export-mode="all"><span class="grow"><b class="t">Try to include available WhatsApp media</b><small class="d">Downloads missing attachments before building the ZIP</small></span><span>›</span></button></div><div class="btns"><button class="btn" type="button" onclick="closeSheet()">Cancel</button></div>');
 Q('#sheet')?.querySelectorAll('[data-export-mode]').forEach(b=>b.onclick=()=>{const all=b.dataset.exportMode==='all';closeSheet();void exportChatBundleP(all)});
}
async function exportChatBundleP(includePending){
 const chat=CH[S.chat];if(!chat?.jid)return;
 const account=S.cacc==='private'?'private':'public',base='chats/'+account+'/'+encodeURIComponent(chat.jid);
 try{
  notifyP(includePending?'Preparing WhatsApp media for export…':'Preparing chat export…');
  let data=await apiP(base+'/export?limit=5000');
  if(includePending){
   const pending=(data.messages||[]).filter(message=>message.mediaAvailable&&!message.mediaUrl);
   for(let index=0;index<pending.length;index++){
    try{await apiP(base+'/media/'+encodeURIComponent(pending[index].id)+'/download',{method:'POST',body:pack({})})}catch{}
   }
   data=await apiP(base+'/export?limit=5000');
  }
  const zip=typeof JSZip==='function'?new JSZip():null;
  if(!zip){
   downloadP('aharane-chat-export.json',new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
   notifyP('JSON export saved. ZIP media packaging is unavailable in this browser.');return;
  }
  const media=zip.folder('media'),manifest=JSON.parse(JSON.stringify(data)),included=[];
  for(const message of manifest.messages||[]){
   if(!message.mediaUrl)continue;
   try{
    const response=await fetch(message.mediaUrl,{credentials:'same-origin',cache:'no-store'});
    if(!response.ok)continue;
    const blob=await response.blob(),safe=(String(message.fileName||message.type||'attachment').replace(/[^a-z0-9._-]/gi,'_').slice(0,90)||'attachment');
    const name=String(message.timestamp||Date.now())+'-'+String(message.id||included.length)+'-'+safe;
    media.file(name,blob);message.exportMediaPath='media/'+name;included.push(message.id);
   }catch{}
  }
  manifest.mediaIncluded=included.length;manifest.messagesIncluded=(manifest.messages||[]).length;
  zip.file('chat-history.json',JSON.stringify(manifest,null,2));
  zip.file('README.txt','Aharane WhatsApp chat export\\nAccount: '+account+'\\nConversation: '+chat.n+'\\nExported: '+data.exportedAt+'\\nMedia files included: '+included.length+'\\nMissing or unavailable media: '+(data.missingMedia||[]).length+'\\n\\nView-once messages are excluded from media downloads.');
  const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:5}});
  const name='aharane-chat-'+String(chat.n||'conversation').replace(/[^a-z0-9_-]/gi,'_').slice(0,36)+'-'+new Date().toISOString().slice(0,10)+'.zip';
  downloadP(name,blob);
  notifyP('Chat export ready · '+included.length+' media files included');
 }catch(error){notifyP(error.message)}
}
async function openStarredMessagesP(){
 const account=S.cacc==='private'?'private':'public';
 try{
  const r=await apiP('chats/'+account+'/starred?limit=200'),messages=r.messages||[];
  const html=messages.map((message,index)=>'<button type="button" class="row" data-starred-index="'+index+'"><span class="ic">★</span><span class="grow"><span class="t" style="display:block">'+escP(message.pushName||message.jid.split('@')[0])+'</span><span class="d" style="display:block;white-space:normal">'+escP(message.text||message.fileName||('Attachment · '+message.type))+'</span></span><span class="d">'+rel(message.timestamp)+'</span></button>').join('');
  sheet('<h3>Starred messages</h3><div class="card list">'+(html||'<div class="empty">No starred messages yet. Long-press a message and choose Star.</div>')+'</div><div class="btns"><button class="btn" type="button" onclick="closeSheet()">Close</button></div>');
  Q('#sheet')?.querySelectorAll('[data-starred-index]').forEach(button=>button.onclick=async()=>{
   const message=messages[Number(button.dataset.starredIndex)];if(!message)return;
   closeSheet();await openMessageInChatP(message.jid,message.id,message.timestamp);
  });
 }catch(error){notifyP(error.message)}
}
async function openMessageInChatP(jid,messageId,timestamp){
 try{
  await refreshChatsP();const index=CH.findIndex(chat=>chat.jid===jid);
  if(index<0){notifyP('That conversation is hidden or no longer available.');return}
  S.fl=CH[index].archived?'archived':'all';openChat(index);
  await loadMessagesP(index,Number(timestamp||0)+1);
  const messageIndex=CH[index].m.findIndex(message=>message.id===messageId);
  const target=messageIndex>=0?Q('#msgs .b[data-i="'+messageIndex+'"]'):null;
  if(target){target.scrollIntoView({block:'center',behavior:'smooth'});target.classList.add('flash')}
 }catch(error){notifyP(error.message)}
}
async function toggleChatArchiveP(index){
 const chat=CH[index];if(!chat?.jid)return;
 const account=S.cacc==='private'?'private':'public',archived=!chat.archived;
 try{
  await apiP('chats/'+account+'/'+encodeURIComponent(chat.jid)+'/archive',{method:'POST',body:pack({archived})});
  S.fl=archived?'archived':'all';await refreshChatsP();render();notifyP(archived?'Chat archived in WhatsApp':'Chat unarchived');
 }catch(error){notifyP(error.message)}
}
async function markChatUnreadP(index){
 const chat=CH[index];if(!chat?.jid)return;
 const account=S.cacc==='private'?'private':'public';
 try{await apiP('chats/'+account+'/'+encodeURIComponent(chat.jid)+'/mark-unread',{method:'POST',body:pack({})});await refreshChatsP();render();notifyP('Chat marked unread')}
 catch(error){notifyP(error.message)}
}
function updateBulkBarP(){
 const bar=Q('#chat-bulkbar');if(!bar)return;
 const count=P.selectedMessageIds?.size||0;
 bar.hidden=!P.bulkMode||!count;
 if(!P.bulkMode){bar.innerHTML='';return}
 bar.innerHTML='<div class="chat-bulk-inner"><b>'+count+' selected</b><button type="button" data-bulk-action="star">Star</button><button type="button" data-bulk-action="copy">Copy</button><button type="button" data-bulk-action="forward">Forward</button><button type="button" data-bulk-action="delete" class="danger">Delete</button><button type="button" data-bulk-action="cancel" aria-label="Cancel selection">×</button></div>';
 bar.querySelectorAll('[data-bulk-action]').forEach(button=>button.onclick=()=>runBulkActionP(button.dataset.bulkAction));
}
function toggleBulkMessageP(index){
 const message=CH[S.chat]?.m?.[index];if(!message?.id)return;
 P.bulkMode=true;P.selectedMessageIds=P.selectedMessageIds||new Set();
 if(P.selectedMessageIds.has(message.id))P.selectedMessageIds.delete(message.id);else P.selectedMessageIds.add(message.id);
 if(!P.selectedMessageIds.size)P.bulkMode=false;
 drawMsgs();updateBulkBarP();
}
function selectedMessagesP(){
 const selected=P.selectedMessageIds||new Set();return (CH[S.chat]?.m||[]).filter(message=>selected.has(message.id));
}
function clearBulkSelectionP(){P.bulkMode=false;P.selectedMessageIds=new Set();drawMsgs();updateBulkBarP()}
async function runBulkActionP(action){
 const chat=CH[S.chat],messages=selectedMessagesP();if(!chat?.jid||!messages.length)return;
 const account=S.cacc==='private'?'private':'public',base='chats/'+account+'/'+encodeURIComponent(chat.jid);
 if(action==='cancel'){clearBulkSelectionP();return}
 if(action==='copy'){
  const value=messages.map(message=>message.t||message.f||message.k||'Attachment').join('\\n');
  try{await navigator.clipboard.writeText(value);notifyP('Selected messages copied');clearBulkSelectionP()}catch{notifyP('Copy is not available in this browser')}return;
 }
 if(action==='star'){
  try{for(const message of messages)await apiP(base+'/star',{method:'POST',body:pack({messageId:message.id,starred:true})});P.messageFingerprints.delete(account+'|'+chat.jid+'|latest');await loadMessagesP(S.chat,0);clearBulkSelectionP();notifyP('Messages starred')}
  catch(error){notifyP(error.message)}return;
 }
 if(action==='forward'){
  const targets=CH.map((target,index)=>'<button type="button" class="row" data-bulk-target="'+index+'"><span class="av">'+escP(target.n.slice(0,1))+'</span><span class="grow"><span class="t">'+escP(target.n)+'</span><span class="d">'+(target.g?'Group':'Chat')+'</span></span></button>').join('');
  sheet('<h3>Forward '+messages.length+' messages</h3><div class="card list">'+targets+'</div><div class="btns"><button class="btn" type="button" onclick="closeSheet()">Cancel</button></div>');
  Q('#sheet')?.querySelectorAll('[data-bulk-target]').forEach(button=>button.onclick=async()=>{
   const target=CH[Number(button.dataset.bulkTarget)];if(!target?.jid)return;
   try{for(const message of messages)await apiP(base+'/forward',{method:'POST',body:pack({messageId:message.id,targetJid:target.jid})});closeSheet();clearBulkSelectionP();notifyP('Selected messages forwarded')}
   catch(error){notifyP(error.message)}
  });return;
 }
 if(action==='delete'){
  sheet('<h3>Delete '+messages.length+' messages?</h3><p class="sub">Your sent messages are revoked for everyone when WhatsApp allows it. Incoming messages are deleted for this linked account only.</p><div class="btns"><button class="btn" type="button" onclick="closeSheet()">Cancel</button><button class="btn d" id="bulk-delete-confirm">Delete</button></div>');
  Q('#bulk-delete-confirm').onclick=async()=>{
   try{for(const message of messages)await apiP(base+'/delete',{method:'POST',body:pack({messageId:message.id})});closeSheet();P.messageFingerprints.delete(account+'|'+chat.jid+'|latest');await loadMessagesP(S.chat,0);clearBulkSelectionP();notifyP('Selected messages deleted')}
   catch(error){notifyP(error.message)}
  };
 }
}

function installBridgeP(){
 installFileSaveLifecycleP();installChatNetworkLifecycleP();installOutboxControlsP();
 const configViewBaseP=cfgV;
 switchProf=function(){
  DS[S.cprof]=cfgD;C0S[S.cprof]=C0;
  const next=S.cprof==='public'?'private':'public';
  S.cprof=next;C=CS[next];
  if(!DS[next]){
   loadP(next);
   C=CS[next];
   C.owner=next==='private'?(P.owners.ownerNumber||P.owners.privateOwnerNumber||''):(P.owners.publicBotNumber||'');
   C.prefix=next==='private'?'.':'!';
   C0=JSON.stringify(C);C0S[next]=C0;
  }else C0=C0S[next];
  cfgD=Boolean(DS[next]);
  render();toast((next==='public'?'Public':'Private')+' configuration');
 };
 cfgV=function(){
  // Preserve the original Configuration page. Prefixes are fixed in the
  // runtime (. for Private, ! for Public), so display them read-only.
  return configViewBaseP().replace('data-cf="prefix"','data-cf="prefix" readonly aria-readonly="true"');
 };
 openCfg=function(){
  if(!cfgD){
   cfgLoad();C=CS[S.cprof];
   C.owner=S.cprof==='private'?(P.owners.ownerNumber||P.owners.privateOwnerNumber||''):(P.owners.publicBotNumber||'');
   C.prefix=S.cprof==='private'?'.':'!';
   C0=JSON.stringify(C);C0S[S.cprof]=C0;
  }
  S.sub='cfg';render();scrollTo(0,0);
 };
 filesBase=filesV;openFileBase=openF;actBase=actV;moreBase=moreV;homeBase=home;bubBase=bub;bindSel=bindLiveSelectionP;
 exportZip=function(source,filename){
  const paths=Object.keys(source||{}).map(name=>[...S.path,name].filter(Boolean).join('/'));
  exportSelectionZipP(paths,filename).catch(error=>notifyP(error.message));
 };
 openPairBaseP=openPair;openPair=async function(i){
  const returnTab=S.tab||'home',returnSub=S.sub??null;
  P.pairReturn={tab:returnTab,sub:returnSub};
  if(P.qrTimer){clearInterval(P.qrTimer);P.qrTimer=null}
  S.pin=null;S.qrRequested=false;S.tab='home';S.sub='pair';S.pi=i;
  try{await refreshRuntimeP()}catch(error){notifyP('Could not refresh account status: '+error.message)}
  openPairBaseP(i);
 };
 const chatsBaseP=chatsV;chatsV=function(){
  let html=chatsBaseP().replace('</button></div><p class="sub">','</button><button class="modeb" id="chat-list-more" aria-label="More chat options" aria-haspopup="menu" aria-expanded="false" title="More"><svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="19" r="1.7"/></svg></button></div><p class="sub">');
  const accountId=S.cacc==='public'?'public':'private';
  const account=P.runtime?.accounts?.[accountId]||{};
  if(P.runtime&&!P.offline&&CH.length===0&&!String(S.cq||'').trim()&&(S.fl||'all')==='all'&&!account.connected){
   const accountName=accountId==='public'?'Public':'Private';
   const needsRepair=['needs-pairing','reconnect-exhausted'].includes(account.state);
   const linking=['pairing','connecting'].includes(account.state);
   let title='Link your '+accountName+' WhatsApp account';
   let copy='Connect this session to start receiving and viewing conversations.';
   let action='<button class="btn p sm" data-pair-account="'+accountId+'">Link account</button>';
   if(needsRepair){
    title='Re-pair your '+accountName+' WhatsApp account';
    copy='This session needs a fresh WhatsApp link before its conversations can load.';
    action='<button class="btn p sm" data-pair-account="'+accountId+'">Re-pair account</button>';
   }else if(linking){
    title='Finish linking your '+accountName+' account';
    copy='Complete the WhatsApp pairing steps. Your conversations will appear here when the session connects.';
    action='<button class="btn p sm" data-pair-account="'+accountId+'">Continue pairing</button>';
   }else if(account.registered){
    title=accountName+' WhatsApp account is offline';
    copy='Reconnect this session to load its conversations.';
    action='<button class="btn p sm" data-account="'+accountId+'" data-action="reconnect">Reconnect account</button>';
   }
   const empty='<div class="chats-empty" aria-live="polite"><span class="chats-empty-mark">'+ico('chats')+'</span><strong>'+title+'</strong><p>'+copy+'</p>'+action+'</div>';
   const start=html.indexOf('<div class="chats-empty">'),end=start<0?-1:html.indexOf('</div>',start)+6;
   if(start>=0&&end>start)html=html.slice(0,start)+empty+html.slice(end);
  }
  if(P.chatOffline||P.offline)html='<div class="offline-chat-banner" role="status">Offline · showing conversations saved on this device.</div>'+html;
  return html.replace('<div class="card list">','<div id="chat-search-results">'+chatSearchPanelP()+'</div><div class="card list">');
 };
 filesV=filesScreenP;envV=envViewP;accV=accountViewP;pairV=pairViewP;moreV=moreViewP;storV=storageViewP;
 home=homeViewP;
 openAct=activityPageP;openStor=function(){S.sub='stor';render();loadStorageP()};
 newAcc=function(){notifyP('Aharane uses two separate accounts: Private and Public.')};
 finishPair=function(){refreshRuntimeP().then(render)};
 unlink=function(i){accountActionP(accts[i]?.slot,'stop')};
 pinPane=pairViewP;qrPane=pairViewP;newQr=startQrP;
 svc=async action=>{try{await Promise.all(['private','public'].map(id=>apiP('accounts/'+id+'/'+(action==='start'?'reconnect':action),{method:'POST',body:pack({})})));await refreshRuntimeP();render()}catch(e){notifyP(e.message)}};
 openChatBase=openChat;openChat=function(i){
  const target=CH[i],animationAccount=S.cacc==='private'?'private':'public',memoryKey=target?.jid?animationAccount+'|'+target.jid:'';
  const hasLocalMessages=Array.isArray(target?.m)&&target.m.some(message=>message?.id||message?.localOutboxClientId);
  const lastMemorySync=Number(P.chatMemorySyncedAt.get(memoryKey)||0);
  const memoryFresh=hasLocalMessages&&lastMemorySync>0&&Date.now()-lastMemorySync<30000;
  const reuseRenderedDom=P.renderedChatKey===memoryKey&&P.renderedChatSignature===chatDomSignatureP(target)&&Boolean(Q('#msgs')?.children.length);
  if(target?.jid){setChatLoadStateP(animationAccount,target.jid,hasLocalMessages?'ready':'loading');if(!hasLocalMessages)target.m=[]}
  P.chatAnimationKey=animationAccount+'|'+String(target?.jid||target?.n||i);
  P.chatAnimationSeen=new Set((target?.m||[]).filter(message=>message?.id).map(message=>String(message.id)));
  P.chatAnimationBaseline=true;P.bulkMode=false;P.selectedMessageIds.clear();
  if(reuseRenderedDom){
   const draw=drawMsgs;drawMsgs=function(){};
   try{openChatBase(i)}finally{drawMsgs=draw}
   renderChatSyncStateP();observeVisibleAutoChatMediaP();
  }else openChatBase(i);
  ensureChatToolsP();updateBulkBarP();
  if(P.chatAppearance)applyChatAppearanceP(P.chatAppearance);else void loadChatAppearanceP();
  P.openChatSearchResults=[];P.openChatQuery='';
  if(Q('#chat-searchbar'))Q('#chat-searchbar').hidden=true;
  if(Q('#chat-search-input'))Q('#chat-search-input').value='';
  bindConversationSearchP();
  P.renderedChatKey=memoryKey;P.renderedChatSignature=chatDomSignatureP(target);
  if(!memoryFresh)loadMessagesP(i).catch(error=>notifyP(error.message));
 };
 switchChats=switchChatsP;sendMsg=msg=>sendChatP(msg).catch(e=>{notifyP(e.message);throw e});attach=attachLiveP;
 bub=function(msg,first,last,index){
  const starred=msg.starred?'<span class="star-indicator" aria-label="Starred">★</span>':'';
  const select=P.bulkMode&&msg.id?'<button type="button" class="msg-select-marker '+(P.selectedMessageIds.has(msg.id)?'selected':'')+'" data-bulk-toggle="'+index+'" aria-label="Select message">'+(P.selectedMessageIds.has(msg.id)?'✓':'')+'</button>':'';
  if(msg.dl)return '<div class="message-unit '+(msg.d==='o'?'outgoing':'incoming')+'"><div class="b '+(msg.d==='o'?'o ':'')+(first?'f ':'')+(last?'l':'')+'" data-i="'+index+'" data-message-id="'+escP(msg.id||'')+'"><button type="button" class="message-quick-actions" data-message-menu="'+index+'" aria-label="More message actions">☺</button>'+select+starred+'<a href="'+escP(msg.dl)+'" download="'+escP(msg.f||'attachment')+'" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">'+escP(msg.f||'Attachment')+'</a><span class="mt">'+fmtT(msg.ts)+'</span></div>'+reactionMarkup(msg.reactions,index)+'</div>';
  let html=bubBase(msg,first,last,index);
  if(starred)html=html.replace('<span class="mt">',starred+'<span class="mt">');
  if(select)html=html.replace(/(<div class="b [^"]*"[^>]*>)/, '$1'+select);
  if(msg.localOutboxState){
   const state=msg.localOutboxState;
   const label=state==='SENT'?'Sent':state==='SENDING'?'Sending…':state==='FAILED'?'Not sent':state==='UNCERTAIN'?'Delivery uncertain · check this chat':'Waiting to send';
   const retry=state==='FAILED'?'<button type="button" data-outbox-retry="'+escP(msg.localOutboxClientId)+'">Retry</button>':'';
   html=html.replace('<span class="mt">','<small class="outbox-state '+(state==='FAILED'||state==='UNCERTAIN'?'uncertain':'')+'">'+escP(label)+(retry?' '+retry:'')+'</small><span class="mt">');
  }
  return html;
 };
 openF=openLiveFileP;mk=t=>createLiveFileP(t==='dir'?'folder':'file');menu=fileMenuP;
 drawMsgsBaseP=drawMsgs;drawMsgs=preserveChatScrollDrawP;
 bindBase=bind;bind=function(){bindBase();bindProductionP()};
 LOGS.splice(0,LOGS.length);logs=[];CH.splice(0,CH.length);chats=[];fs={};S.path=[];envs=[];envDirty=false;
}
function injectStyleP(){
 const style=document.createElement('style');style.id='aharane-prod-auth-style';
 style.textContent='body:not(.aharane-authenticated) .app,body:not(.aharane-authenticated) .nav{visibility:hidden}#aharane-auth{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:22px;background:var(--bg);color:var(--ink)}#aharane-auth .auth-panel{width:min(100%,420px);background:var(--surf);border:1px solid var(--line);border-radius:18px;padding:24px;box-shadow:var(--sh)}#aharane-auth .auth-brand{display:flex;align-items:center;gap:10px;font:700 20px var(--disp);margin-bottom:24px}#aharane-auth label{display:block;font:600 13px var(--body);margin:12px 0 7px}#aharane-auth .field{margin-bottom:4px}#aharane-auth .btn{margin-top:16px}#aharane-auth [hidden]{display:none!important}';
 style.textContent+=' .offline-chat-banner,.chat-sync-state{margin:8px 12px;padding:9px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surf);color:var(--mut);font:500 12px/1.45 var(--body)}.chat-empty-state{min-height:42vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:24px;text-align:center;color:var(--mut)}.chat-empty-state strong{color:var(--ink);font:700 15px var(--body)}.outbox-state{display:block;margin:5px 0 0;color:var(--mut);font:500 10px/1.4 var(--body)}.outbox-state button{margin-left:6px;padding:2px 7px;border:1px solid var(--line);border-radius:8px;background:var(--surf);color:var(--ink);font:600 10px var(--body)}.outbox-state.uncertain{color:var(--bad)}';
 document.head.appendChild(style);
}
async function bootP(){
 if(navigator.serviceWorker)navigator.serviceWorker.register('/aharane/studio/sw.js',{scope:'/aharane/studio/'}).catch(()=>{});
 try{
  injectStyleP();installBridgeP();
  if(!navigator.onLine&&await restoreOfflineWorkspaceP(new Error('The browser is offline.')))return;
  let auth;
  try{auth=await apiP('auth/status')}
  catch(error){
   if(error.status===401){loginPanelP();setLoginModeP(false);return}
   if(await restoreOfflineWorkspaceP(error))return;
   throw error;
  }
  if(auth.setupRequired){loginPanelP();setLoginModeP(true);return}
  document.body.classList.add('aharane-authenticated');
  await connectLiveP();
 }catch(error){
  try{
   if(error.status!==401&&await restoreOfflineWorkspaceP(error))return;
   loginPanelP();setLoginModeP(false);
   Q('#prod-auth-message').textContent='Studio startup failed: '+String(P.chatCacheError||error?.message||error);
  }catch{}
 }
}
window.AharaneStudio={signOut:signOutP,refresh:refreshRuntimeP,openSource:openAppSourceP};
window.openAppSourceP=openAppSourceP;
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bootP,{once:true});else bootP();
})();