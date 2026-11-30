(function(){
'use strict';
if(window.__aharaneWebWorkspaceInstalled)return;
window.__aharaneWebWorkspaceInstalled=true;

// Match the native app: five main destinations only. The Builder and Engines
// are full-screen work areas opened from Home and Files.
Object.keys(T).forEach(k=>delete T[k]);
Object.assign(T,{home:'Home',files:'Files',chats:'Chats',env:'ENV',more:'More'});
const renderBase=render;
const W={
 returnTab:'home',engineReturn:'files',account:'private',
 workflows:[],groups:[],customNodes:[],draft:null,isNew:true,dirty:false,
 loading:false,busy:false,builderReady:false,message:'',messageKind:'info',
 validation:null,testResult:null,search:'',category:'All',selectedNodeId:null,moreOpen:false,
 pendingSocket:null,configNodeId:null,configDraft:null,zoom:.78,drag:null,panDrag:null,canvasPointers:new Map(),pinch:null,
 engines:[],enginesReady:false,engine:null,caps:null,engineMode:'list',
 engineMessage:'',engineBusy:false,engineSearch:'',editingId:null,
 editorName:'',editorId:'',editorVersion:'1',editorInputs:'query:string',
 editorOutputs:'results:list',editorHosts:'',
 editorCode:'export async function run(inputs) {\n  return { results: [inputs.query] }\n}',
 engineTestInputs:'{}',engineResult:null,workspaceFraction:.56,resizing:null,libraryStale:false,libraryMeta:null,libraryCacheError:'',engineCachedOnly:false
};
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=v=>JSON.parse(JSON.stringify(v));
const uid=()=>crypto.randomUUID?crypto.randomUUID():'node-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
const WEB_LIBRARY_CACHE_KEY='aharane-web-node-library-v1';
function readNodeLibraryCache(){try{const value=JSON.parse(localStorage.getItem(WEB_LIBRARY_CACHE_KEY)||'null');return value?.version===1&&Array.isArray(value.groups)?value:null}catch{return null}}
function saveNodeLibraryCache(groups,customNodes){try{localStorage.setItem(WEB_LIBRARY_CACHE_KEY,JSON.stringify({version:1,groups,customNodes:Array.isArray(customNodes)?customNodes:[],savedAt:Date.now()}));return true}catch{return false}}
function libraryStoreP(){return window.AharaneLibraryLocalStore||null}
async function readLibrarySnapshotP(){
 const store=libraryStoreP();if(!store)return null;
 try{return await store.read()}
 catch(error){W.libraryCacheError=String(error?.message||error);return null}
}
function applyLibrarySnapshotP(snapshot,stale=true){
 if(!snapshot)return false;
 W.groups=snapshot.groups;W.customNodes=snapshot.customNodes;W.engines=snapshot.engines;
 W.libraryMeta={catalogueVersion:snapshot.catalogueVersion,sha256:snapshot.sha256,savedAt:snapshot.savedAt,schemaVersion:snapshot.schemaVersion};
 W.libraryStale=Boolean(stale);W.libraryCacheError='';
 return true;
}
async function writeLibrarySnapshotP(patch={}){
 const current=await readLibrarySnapshotP();
 const legacy=readNodeLibraryCache();
 const input={
  groups:patch.groups??current?.groups??legacy?.groups??W.groups??[],
  customNodes:patch.customNodes??current?.customNodes??legacy?.customNodes??W.customNodes??[],
  engines:patch.engines??current?.engines??W.engines??[],
 };
 const store=libraryStoreP();
 if(!store||!store.validate(input))throw new Error('The new Library catalogue failed validation; the last known-good snapshot was retained.');
 const meta=await store.write(input);
 W.libraryMeta=meta;W.libraryStale=false;W.libraryCacheError='';
 return meta;
}
function libraryCacheStatusP(){
 if(W.libraryStale)return '<div class="wb-library-cache-status" role="status">Using your saved node library while offline</div>';
 if(W.libraryCacheError)return '<div class="wb-library-cache-status" role="status">Your saved node library is safe. Refresh will retry.</div>';
 return '';
}
const notify=m=>typeof toast==='function'?toast(m):console.info(m);
async function api(path,opts){
 opts=Object.assign({credentials:'same-origin',cache:'no-store'},opts||{});
 opts.headers=Object.assign({Accept:'application/json'},opts.headers||{});
 if(opts.body&&typeof opts.body!=='string'){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(opts.body)}
 const response=await fetch('/aharane/api/'+path,opts),raw=await response.text();
 let data={};try{data=raw?JSON.parse(raw):{}}catch{throw new Error('Aharane returned an invalid response.')}
 if(!response.ok)throw new Error(data.error||data.message||('Request failed ('+response.status+').'));
 return data;
}
function newDraft(account=W.account){
 const now=new Date().toISOString();
 return{id:uid(),name:'Untitled command',account,enabled:false,schemaVersion:2,version:2,revision:1,nodes:[],edges:[],createdAt:now,updatedAt:now};
}
function def(type){
 for(const group of W.groups)for(const node of group.nodes||[])if(node.type===type)return node;
 const custom=W.customNodes.find(node=>node.type===type||node.id===type);
 return custom?.definition||custom||null;
}
function selectedNode(){return W.draft?.nodes.find(node=>node.id===W.selectedNodeId)||null}
function markDirty(){W.dirty=true;W.validation=null;W.testResult=null}
function note(message,kind='info'){W.message=message;W.messageKind=kind;renderWorkspace()}
function nodeAccent(type,category){
 const value=String(category||type||'').toLowerCase();
 if(value.includes('trigger')||value.includes('event'))return'trigger';
 if(value.includes('message')||value.includes('newsletter'))return'message';
 if(value.includes('contact')||value.includes('chat')||value.includes('profile'))return'people';
 if(value.includes('group')||value.includes('participant'))return'group';
 if(value.includes('condition')||value.includes('compar'))return'condition';
 if(value.includes('flow'))return'flow';
 if(value.includes('variable')||value.includes('conversion'))return'variable';
 if(value.includes('media')||value.includes('attachment')||value.includes('view once'))return'media';
 return'tool';
}
function glyph(type){
 let body='';
 if(type.startsWith('trigger.'))body='<path d="M13 2 5 13h6l-1 9 9-12h-6z"/>';
 else if(type.startsWith('message.')||type.startsWith('newsletter.'))body='<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 13h5"/>';
 else if(type.startsWith('contact.')||type.startsWith('group.')||type.startsWith('profile.'))body='<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>';
 else if(type.startsWith('moderation.'))body='<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>';
 else if(type.startsWith('condition.')||type.startsWith('flow.'))body='<path d="m12 3 9 9-9 9-9-9z"/><path d="M12 8v8M8 12h8"/>';
 else if(type.startsWith('media.'))body='<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/>';
 else body='<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="5"/>';
 return '<svg class="wb-node-glyph" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+body+'</svg>';
}function injectHomeEntry(){
 const view=document.getElementById('view');if(!view||S.tab!=='home'||S.sub)return;
 const heading=[...view.querySelectorAll('h2')].find(el=>el.textContent.trim()==='Setup');
 const card=heading?.nextElementSibling;
 if(!card?.classList.contains('card')||card.querySelector('[data-open-web-builder]'))return;
 const row=document.createElement('button');
 row.type='button';row.className='row';row.dataset.openWebBuilder='1';
 row.innerHTML='<span class="ic" aria-hidden="true">⌘</span><span class="grow"><div class="t">Visual command builder</div><div class="d" style="white-space:normal;line-height:1.4">Create WhatsApp commands with connected workflow nodes</div></span><span class="d">›</span>';
 row.onclick=openWebCommandBuilder;card.appendChild(row);
}
function injectEnginesFolder(){
 const view=document.getElementById('view');
 if(!view||S.tab!=='files'||S.sub||S.ed||(S.path||[]).length)return;
 const list=view.querySelector('.file-list');if(!list)return;
 const existing=list.querySelector('[data-open="Engines"]');
 if(existing){const wrapper=existing.parentElement?.tagName==='DIV'?existing.parentElement:null;if(wrapper)wrapper.remove()}
 if(list.querySelector('[data-open-engine-library]'))return;
 const row=document.createElement('div');row.className='row';row.style.cssText='padding:0 4px 0 14px';
 row.innerHTML='<span class="ic dir" aria-hidden="true">▰</span><button type="button" class="row" style="border:0;padding:8px 0" data-open-engine-library><span class="ic" aria-hidden="true">E</span><span class="grow"><div class="t">Engines</div><div class="d">Open reusable Engine library</div></span></button><span class="d">›</span>';
 row.querySelector('[data-open-engine-library]').onclick=()=>openWebEngineLibrary('files');
 list.appendChild(row);
}
function openWorkspace(subpage,returnTab){
 W.returnTab=returnTab;S.sub=subpage;
 document.body.classList.add('aharane-workspace-open');
 renderWorkspace();window.scrollTo(0,0);
}
function openWebCommandBuilder(){
 W.returnTab='home';W.account='private';W.builderReady=false;W.loading=false;W.draft=null;
 W.workflows=[];const cachedLibrary=readNodeLibraryCache();W.groups=cachedLibrary?.groups||[];W.customNodes=cachedLibrary?.customNodes||[];W.isNew=true;W.dirty=false;W.message='';W.libraryStale=Boolean(cachedLibrary);W.libraryMeta=null;
 W.category='All';W.search='';W.selectedNodeId=null;W.pendingSocket=null;W.configNodeId=null;W.configDraft=null;W.validation=null;W.testResult=null;W.zoom=.72;
 openWorkspace('web-builder','home');void loadBuilder();
}
function openWebEngineLibrary(source){
 const fromBuilder=source==='builder';
 W.engineReturn=fromBuilder?'builder':'files';W.returnTab=fromBuilder?'home':'files';
 W.enginesReady=false;W.engines=[];W.engine=null;W.caps=null;W.engineResult=null;W.engineMode='list';W.engineMessage='';
 openWorkspace('web-engines',W.returnTab);void loadEngines();
}
function backFromWorkspace(){
 S.sub=null;S.tab=W.returnTab==='files'?'files':'home';
 W.configNodeId=null;W.configDraft=null;W.pendingSocket=null;W.drag=null;
 document.body.classList.remove('aharane-workspace-open');
 renderBase();injectHomeEntry();injectEnginesFolder();window.scrollTo(0,0);
}
window.openWebCommandBuilder=openWebCommandBuilder;
window.openWebEngineLibrary=openWebEngineLibrary;

async function loadBuilder(){
 if(W.loading)return;W.loading=true;renderWorkspace();
 let cached=null;
 try{
  cached=await readLibrarySnapshotP();
  if(S.sub!=='web-builder')return;
  if(cached){
   applyLibrarySnapshotP(cached,true);
   W.draft=W.draft||newDraft(W.account);W.isNew=!W.workflows.length;W.builderReady=true;
   renderWorkspace();
  }
  const response=await api('visual-commands?account='+W.account);
  if(S.sub!=='web-builder')return;
  const groups=Array.isArray(response.library)&&response.library.length
   ?response.library:(cached?.groups?.length?cached.groups:(W.groups||[]));
  const customNodes=Array.isArray(response.customNodes)?response.customNodes:(cached?.customNodes||W.customNodes||[]);
  const store=libraryStoreP();
  if(store&&!store.validate({groups,customNodes,engines:cached?.engines||W.engines||[]})){
   throw new Error('The server returned a Library catalogue that did not pass client schema validation.');
  }
  W.workflows=Array.isArray(response.workflows)?response.workflows:[];
  W.groups=groups;W.customNodes=customNodes;saveNodeLibraryCache(W.groups,W.customNodes);
  try{await writeLibrarySnapshotP({groups:W.groups,customNodes:W.customNodes,engines:cached?.engines||W.engines||[]})}
  catch(error){W.libraryCacheError=String(error?.message||error)}
  W.libraryStale=false;
  W.draft=W.workflows[0]?clone(W.workflows[0]):newDraft(W.account);
  W.isNew=!W.workflows.length;W.dirty=false;W.selectedNodeId=W.draft.nodes[0]?.id||null;
  W.validation=W.draft.validation||null;W.message='';W.builderReady=true;
 }catch(error){
  W.draft=W.draft||newDraft(W.account);W.message=error.message;W.messageKind=cached||W.groups.length?'info':'error';W.libraryStale=Boolean(cached||W.groups.length);W.builderReady=true;
 }finally{W.loading=false;renderWorkspace()}
}
function switchBuilderAccount(account){
 if(W.dirty){note('Save your current command before switching accounts.','error');return}
 W.account=account;W.workflows=[];W.groups=[];W.customNodes=[];W.draft=null;W.builderReady=false;W.isNew=true;W.selectedNodeId=null;W.validation=null;void loadBuilder();
}
function addNode(type){
 if(type==='trigger.message'&&W.account==='private'){note('Private commands are triggered only from the owner self-chat. Message-event triggers are Public only.','error');return}
 const definition=def(type);if(!definition){note('That node is not in the verified node library.','error');return}
 const index=W.draft.nodes.length,viewportWidth=document.getElementById('wb-viewport')?.clientWidth||window.innerWidth,columns=viewportWidth<700?1:3,column=index%columns,row=Math.floor(index/columns);
 const node={id:uid(),type,x:columns===1?70:85+column*305,y:90+row*(columns===1?180:230),config:{}};
 const defaults={
  'trigger.command':{command:'hello',aliases:'',chatScope:'direct',maxMessagesPerRun:'10',requireQuoted:'false',requireReply:'false'},
  'trigger.message':{chatScope:'direct',maxMessagesPerRun:'10'},
  'message.sendText':{text:'Hello, {{sender}}!'},'message.replyText':{text:'Hello, {{sender}}!'},
  'message.react':{emoji:'👍'},'message.sendViewOnceText':{text:'This message can be opened once.'},
  'media.sendViewOnce':{kind:'image',caption:''},'media.sendMedia':{kind:'image',caption:''},
  'message.editOriginal':{text:'Updated message'},'message.pinOriginal':{seconds:'86400',action:'pin'},
  'message.keepOriginal':{action:'keep'},'chat.setDisappearing':{seconds:'86400'},
  'message.sendPoll':{title:'Quick question?',options:'Option A\nOption B',selectableCount:'1'},
  'message.sendLocation':{latitude:'6.5244',longitude:'3.3792',name:'Lagos'},
  'contact.sendCard':{name:'Contact name',phone:'2348012345678'},
  'message.sendButtons':{text:'Choose an option',buttons:'Yes|yes\nNo|no'},
  'group.updateSubject':{subject:'Group name'},'group.updateDescription':{description:'Group description'},
  'group.participantsUpdate':{action:'promote',participants:'2348012345678'},
  'group.settingUpdate':{setting:'announcement'},'moderation.blockContact':{phone:'2348012345678'},
  'moderation.unblockContact':{phone:'2348012345678'},'profile.updateName':{name:'Aharane'},
  'profile.updateStatus':{status:'Available'},'newsletter.create':{name:'My newsletter',description:'Updates'},
  'newsletter.follow':{newsletterJid:''},'newsletter.unfollow':{newsletterJid:''},
  'newsletter.publishText':{newsletterJid:'',text:'Hello from Aharane'},
  'condition.equals':{left:'',right:''},'condition.contains':{text:'{{message.text}}',search:''},
  'variable.set':{key:'value',value:''},'variable.get':{key:'count'},'counter.increment':{key:'count'},
  'flow.delay':{milliseconds:'1000'},'flow.repeat':{count:'2'},
  'media.sendImage':{caption:''},'media.sendImages':{caption:'',limit:'10'},'value.toList':{separator:','}
 };
 Object.assign(node.config,defaults[type]||{});
 if(type.startsWith('custom.'))node.config.nodeVersion=String(definition.version||1);
 if(type.startsWith('engine.'))node.config.engineVersion=String(definition.version||1);
 const definitions=W.groups.flatMap(group=>group.nodes||[]);
 const needsExec=(definition.ports?.inputs||[]).some(port=>port.id==='in'&&port.type==='exec');
 const previous=[...W.draft.nodes].reverse().find(source=>{
  const sourceDef=definitions.find(item=>item.type===source.type)||def(source.type);
  return sourceDef?.ports?.outputs?.some(port=>port.id==='next'&&port.type==='exec')&&
    !W.draft.edges.some(edge=>edge.from===source.id&&edge.fromSocket==='next');
 });
 if(needsExec&&previous){
  W.draft.edges.push({id:uid(),from:previous.id,fromSocket:'next',to:node.id,toSocket:'in'});
 }
 W.draft.nodes.push(node);if(type==='trigger.command')W.draft.name=String(node.config.command||'hello');W.selectedNodeId=node.id;W.pendingSocket=null;markDirty();renderWorkspace();
}
function portMarkup(node,definition,direction){
 const ports=definition?.ports?.[direction]||[];if(!ports.length)return'';
 return '<div class="wb-node-port-list '+(direction==='inputs'?'inputs':'outputs')+'">'+ports.map(port=>{
  const output=direction==='outputs',key=node.id+'|'+port.id+'|'+(output?'out':'in'),pending=W.pendingSocket?.key===key;
  const label=esc(port.label||port.id),nodeId=esc(node.id),socketId=esc(port.id),socketType=esc(port.type);
  const row='<div class="wb-port-row '+(output?'out':'in')+' '+(pending?'pending':'')+'" data-wb-socket data-node="'+nodeId+'" data-socket="'+socketId+'" data-direction="'+(output?'out':'in')+'" data-type="'+socketType+'" role="button" tabindex="0" aria-label="'+(output?'Output ':'Input ')+label+'">';
  const dot='<span class="wb-socket type-'+socketType+' '+(pending?'pending':'')+'" data-wb-wire-anchor data-node="'+nodeId+'" data-socket="'+socketId+'" data-direction="'+(output?'out':'in')+'" data-type="'+socketType+'"></span>';
  const labelMarkup='<span class="wb-port-label">'+label+'</span>';
  return row+(output?labelMarkup+dot:dot+labelMarkup)+'</div>';
 }).join('')+'</div>';
}
function nodeSummary(node){
 const value=key=>node.config?.[key]==null?'':String(node.config[key]);
 const cap=value=>value?value.charAt(0).toUpperCase()+value.slice(1):'';
 switch(node.type){
  case'trigger.command':return'.'+value('command')+' command';
  case'trigger.message':return'On authorized incoming message';
  case'message.sendText':case'message.replyText':return value('text')||'Connect text input';
  case'message.react':return'React '+value('emoji');
  case'message.sendViewOnceText':return'View Once text';
  case'media.sendViewOnce':return'View Once '+value('kind');
  case'media.sendMedia':return'Send '+value('kind');
  case'message.editOriginal':return'Edit triggering message';
  case'message.deleteOriginal':return'Delete triggering message';
  case'message.pinOriginal':return cap(value('action')||'pin')+' triggering message';
  case'message.keepOriginal':return cap(value('action')||'keep')+' triggering message';
  case'chat.setDisappearing':return'Timer '+value('seconds')+' seconds';
  case'message.sendPoll':return'Poll: '+value('title');
  case'media.forwardOriginal':return'Forward original message and media';
  case'group.getInfo':return'Group metadata';
  case'group.updateSubject':return'Set group name';
  case'group.updateDescription':return'Set group description';
  case'group.participantsUpdate':return value('action')+' participants';
  case'group.settingUpdate':return'Group setting: '+value('setting');
  case'moderation.blockContact':return'Block '+value('phone');
  case'moderation.unblockContact':return'Unblock '+value('phone');
  case'profile.updateName':return'Profile name: '+value('name');
  case'profile.updateStatus':return'Profile status';
  case'newsletter.create':return'Create: '+value('name');
  case'newsletter.follow':return'Follow newsletter';
  case'newsletter.unfollow':return'Unfollow newsletter';
  case'newsletter.publishText':return'Publish newsletter text';
  case'message.sendLocation':return'Location: '+value('name');
  case'contact.sendCard':return'Contact: '+value('name');
  case'message.sendButtons':return'Buttons: '+value('buttons').split(String.fromCharCode(10)).join(', ');
  case'message.quotedText':return'Quoted message text';
  case'condition.equals':return value('left')+' = '+value('right');
  case'condition.contains':return'Contains '+value('search');
  case'condition.isOwner':return'Account owner check';
  case'condition.isGroupAdmin':return'Group administrator check';
  case'variable.set':return'Set '+value('key');
  case'variable.get':return'Get '+value('key');
  case'counter.increment':return'Counter '+value('key');
  case'value.toText':return'Convert number to text';
  case'value.toNumber':return'Convert text to number';
  case'value.toBoolean':return'Convert text to boolean';
  case'value.toList':return'Split text using '+(value('separator')||',');
  case'flow.delay':return'Wait '+value('milliseconds')+' ms';
  case'flow.repeat':return'Repeat '+value('count')+' times';
  case'flow.repeatEnd':return'Return to Repeat';
  case'flow.end':return'Stop execution';
  default:return node.type;
 }
}
function renderNode(node,index){
 const definition=def(node.type)||{name:node.type,description:'This saved node type is not in the current library.',category:'Other',ports:{inputs:[],outputs:[]}};
 const errors=(W.validation?.errors||[]).filter(item=>item.nodeId===node.id);
 const version=(node.config?.engineVersion||node.config?.nodeVersion)?' · v'+esc(node.config.engineVersion||node.config.nodeVersion):'';
 const group=W.groups.find(item=>(item.nodes||[]).some(entry=>entry.type===node.type));
 const category=esc(definition.category||group?.category||group?.name||'Action');
 return '<article class="wb-node-card '+(W.selectedNodeId===node.id?'selected':'')+' accent-'+nodeAccent(node.type,definition.category)+'" data-wb-node="'+esc(node.id)+'" data-wb-open-config="'+esc(node.id)+'" title="'+esc(definition.description||'')+'" style="left:'+(Number(node.x)||0)+'px;top:'+(Number(node.y)||0)+'px">'+
 '<header class="wb-node-head" data-wb-drag="'+esc(node.id)+'"><span class="wb-node-icon">'+glyph(node.type)+'</span><span class="wb-node-title"><small>'+category+version+'</small><b>'+esc(definition.name||node.type)+'</b></span>'+(errors.length?'<span class="wb-node-error-dot" aria-label="Node has validation errors">!</span>':'')+'</header>'+
 '<div class="wb-node-code" aria-hidden="true">'+esc(node.type)+version+'</div><div class="wb-node-summary">'+esc(nodeSummary(node))+'</div><div class="wb-node-ports">'+portMarkup(node,definition,'inputs')+portMarkup(node,definition,'outputs')+'</div>'+
 (errors.length?'<div class="wb-node-warning">'+esc(errors[0].message||'Check this node')+'</div>':'')+'</article>';
}function libraryMarkup(){
 const categories=['All',...W.groups.map(group=>group.category||group.name).filter(Boolean)];
 const visible=W.groups.map(group=>{
  const name=group.category||group.name;if(W.category!=='All'&&W.category!==name)return'';
  const nodes=(group.nodes||[]).filter(node=>!W.search||String(node.name+' '+node.description+' '+node.type).toLowerCase().includes(W.search.toLowerCase()));
  if(!nodes.length)return'';
  return '<section class="wb-lib-category"><div class="wb-lib-category-title">'+esc(name)+' <small>'+nodes.length+'</small></div><div class="wb-lib-grid">'+nodes.map(node=>'<button type="button" class="wb-lib-node accent-'+nodeAccent(node.type,name)+'" data-wb-add="'+esc(node.type)+'"><span class="wb-lib-icon">'+glyph(node.type)+'</span><span><b>'+esc(node.name)+'</b><small>'+esc(node.description||'')+'</small></span><i>＋</i></button>').join('')+'</div></section>';
 }).join('');
 return '<section class="wb-library-panel">'+libraryCacheStatusP()+'<div class="wb-library-heading"><div><small>NODE LIBRARY</small><h2>Available nodes</h2><p>'+W.groups.reduce((sum,group)=>sum+(group.nodes||[]).length,0)+' nodes ready to add</p></div></div><label class="wb-search-wrap"><span>⌕</span><input id="wb-search" value="'+esc(W.search)+'" placeholder="Search nodes…" aria-label="Search nodes"></label><div class="wb-category-chips">'+categories.map(category=>'<button type="button" class="'+(W.category===category?'active':'')+'" data-wb-category="'+esc(category)+'">'+esc(category)+'</button>').join('')+'</div><div class="wb-lib-scroll">'+(visible||'<p class="wb-muted">No node types match this search.</p>')+'</div></section>';
}
const NODE_EXTRA_FIELDS={
 'trigger.command':[['command','Command name','text'],['aliases','Aliases, comma-separated or one per line','textarea'],['maxMessagesPerRun','Maximum messages per execution (1–500)','number']],
 'trigger.message':[['maxMessagesPerRun','Maximum messages per execution (1–500)','number']],
 'group.participantsUpdate':[['action','Participant action','select:participant-action']],
 'media.sendMedia':[['kind','Media type','select:kind']],
 'media.sendViewOnce':[['kind','Media type','select:view-once-kind']],
 'message.pinOriginal':[['action','Action','select:pin-action']],
 'message.keepOriginal':[['action','Action','select:keep-action']],
 'media.sendImages':[['limit','Maximum messages (1–20)','number']],
 'variable.set':[['key','Variable name','text']],
 'variable.get':[['key','Variable name','text']],
 'counter.increment':[['key','Counter name','text']]
};
const FIELD_OPTIONS={
 'select:kind':['image','video','audio','document','sticker'],
 'select:view-once-kind':['image','video','audio'],
 'select:participant-action':['add','remove','promote','demote'],
 'select:pin-action':['pin','unpin'],
 'select:keep-action':['keep','unkeep'],
 'select:group-setting':['announcement','not_announcement','locked','unlocked']
};
const LONG_TEXT_FIELDS=new Set(['text','description','options','buttons','participants','caption','value']);
function portConfigField(node,port,config){
 if(!port||port.type==='exec')return'';
 const key=String(port.id||''),label=String(port.label||key)+(port.required===false?' (optional)':'');
 if(['image','media'].includes(port.type)||(['media.sendImages'].includes(node.type)&&key==='images')||(['value.toText','value.toNumber','value.toBoolean','value.toList'].includes(node.type)&&key==='value')){
  return '<div class="wb-config-note"><b>'+esc(label)+'</b><br>Connect a compatible '+esc(port.type)+' output to this input on the canvas.</div>';
 }
 let type='text';
 if(node.type==='group.settingUpdate'&&key==='setting')type='select:group-setting';
 else if(port.type==='number')type='number';
 else if(port.type==='boolean')type='boolean';
 else if(port.type==='json')type='json';
 else if(port.type==='list')type=node.type.startsWith('engine.')||node.type.startsWith('custom.')?'list-json':'textarea';
 else if(LONG_TEXT_FIELDS.has(key))type='textarea';
 return configField(key,label,type,config[key]??(type==='list-json'?'[]':type==='json'?'{}':''));
}
function parseStructuredConfig(value,type){
 if(type==='list-json'){
  const parsed=JSON.parse(String(value || '[]'));
  if(!Array.isArray(parsed))throw new Error('This input must be a JSON array.');
  return parsed;
 }
 return JSON.parse(String(value || '{}'));
}
function configField(key,label,type,value){
 const id='wb-config-'+key,attributes='data-wb-config-field="'+esc(key)+'" data-type="'+type+'"';let val=value??'';
 if(type==='boolean')return '<label class="wb-config-field toggle"><span>'+esc(label)+'</span><input type="checkbox" '+attributes+' '+(String(val)==='true'?'checked':'')+'></label>';
 if(type==='number')return '<label class="wb-config-field"><span>'+esc(label)+'</span><input type="number" id="'+id+'" '+attributes+' value="'+esc(val)+'"></label>';
 if(type.startsWith('select:')){
  const options=FIELD_OPTIONS[type]||[];
  return '<label class="wb-config-field"><span>'+esc(label)+'</span><select id="'+id+'" '+attributes+'>'+options.map(option=>'<option value="'+option+'" '+(val===option?'selected':'')+'>'+option+'</option>').join('')+'</select></label>';
 }
 if((type==='list-json'&&Array.isArray(val))||(type==='json'&&val&&typeof val==='object'))val=JSON.stringify(val,null,2);
 if(type==='textarea'||type==='json'||type==='list-json')return '<label class="wb-config-field"><span>'+esc(label)+'</span><textarea id="'+id+'" rows="3" '+attributes+' placeholder="'+(type==='list-json'?'Valid JSON array':type==='json'?'Valid JSON':'')+'">'+esc(val)+'</textarea></label>';
 return '<label class="wb-config-field"><span>'+esc(label)+'</span><input type="text" id="'+id+'" '+attributes+' value="'+esc(val)+'"></label>';
}
function configDialogMarkup(){
 const node=W.draft?.nodes.find(item=>item.id===W.configNodeId);if(!node)return'';
 const definition=def(node.type)||{name:node.type,description:'Saved node definition unavailable.',category:'Node',ports:{inputs:[],outputs:[]}};
 const config=W.configDraft||clone(node.config||{}),definitionAvailable=Boolean(def(node.type));let fields='';
 const rendered=new Set();
 (definition.ports?.inputs||[]).forEach(port=>{
  if(port.type==='exec'||rendered.has(port.id))return;
  fields+=portConfigField(node,port,config);rendered.add(port.id);
 });
 (NODE_EXTRA_FIELDS[node.type]||[]).forEach(([key,label,type])=>{
  if(rendered.has(key))return;
  fields+=configField(key,label,type,config[key]??'');rendered.add(key);
 });
 let extra='';
 if(node.type==='trigger.command'||node.type==='trigger.message'){
  const options=['direct','groups','both'].filter(value=>W.account==='public'||value==='direct'),scope=config.chatScope||'direct';
  extra='<div class="wb-config-section"><h3>Chat scope</h3><div class="wb-scope-options">'+options.map(value=>'<button type="button" class="'+(scope===value?'active':'')+'" data-wb-scope="'+value+'">'+({direct:'Direct',groups:'Groups',both:'Both'}[value])+'</button>').join('')+'</div><p class="wb-config-note">'+(W.account==='private'?'Private commands stay in the owner self-chat.':'Public group execution remains subject to the existing group authorization rules.')+'</p></div>';
 }
 if(node.type==='trigger.command')extra+='<div class="wb-config-section">'+[['requireQuoted','Require a quoted message'],['requireReply','Only accept replies']].map(([key,label])=>'<label class="wb-config-field toggle"><span>'+label+'</span><input type="checkbox" data-wb-config-field="'+key+'" data-type="boolean" '+(String(config[key])==='true'?'checked':'')+'></label>').join('')+'</div>';
 const edges=W.draft.edges.filter(edge=>edge.from===node.id||edge.to===node.id);
 return '<div class="wb-modal-scrim" data-wb-modal-close><section class="wb-config-dialog" role="dialog" aria-modal="true" aria-labelledby="wb-config-title"><header><div class="wb-config-icon accent-'+nodeAccent(node.type,definition.category)+'">'+glyph(node.type)+'</div><div class="wb-config-heading"><small>'+esc(definition.category||'NODE')+'</small><h2 id="wb-config-title">'+esc(definition.name||node.type)+'</h2><p>'+esc(definition.description||'')+'</p></div><button type="button" data-wb-cancel-config aria-label="Close">×</button></header><div class="wb-config-meta"><code>'+esc(node.type)+'</code><span>'+(definition.ports?.inputs||[]).length+' inputs · '+(definition.ports?.outputs||[]).length+' outputs</span></div><div class="wb-config-body"><h3>Settings</h3>'+(fields||(definitionAvailable?'<div class="wb-config-note">This node uses connected typed sockets. Connect compatible outputs and inputs on the canvas.</div>':'<div class="wb-config-note">This saved node type is not in the current verified library. Its existing settings are preserved below. Restore its definition before replacing it.</div><pre class="wb-json">'+esc(JSON.stringify(config,null,2))+'</pre>'))+extra+'<section><h3>Connections <small>'+edges.length+'</small></h3>'+(edges.length?edges.map(edge=>'<div class="wb-config-edge"><span>'+esc(edge.from===node.id?'Output '+edge.fromSocket+' → '+edge.toSocket:'Input '+edge.toSocket+' ← '+edge.fromSocket)+'</span><button type="button" data-wb-remove-edge="'+esc(edge.id)+'">Remove</button></div>').join(''):'<p class="wb-config-note">Tap an output socket, then a compatible input socket on another node to connect them.</p>')+'</section></div><footer><button type="button" class="wb-action danger" data-wb-delete-node>Delete node</button><button type="button" class="wb-action secondary" data-wb-disconnect>Disconnect</button><span></span><button type="button" class="wb-action secondary" data-wb-cancel-config>Cancel</button><button type="button" class="wb-action primary" data-wb-apply-config>Apply changes</button></footer></section></div>';
}
function renderBuilderPage(){
 const workflow=W.draft||newDraft(),nodes=workflow.nodes||[],edges=workflow.edges||[];
 const saved=W.workflows.map(item=>'<option value="'+esc(item.id)+'" '+(!W.isNew&&item.id===workflow.id?'selected':'')+'>'+esc(item.name||item.id)+(item.enabled?' · Active':' · Draft')+'</option>').join('');
 const status=W.message?'<div class="wb-inline-message '+(W.messageKind==='error'?'error':W.messageKind==='success'?'success':'')+'">'+esc(W.message)+'</div>':W.validation?'<div class="wb-inline-message '+(W.validation.valid?'success':'error')+'">'+(W.validation.valid?'Validation passed':'Validation needs attention')+' · '+(W.validation.summary?.errors||0)+' errors · '+(W.validation.summary?.warnings||0)+' warnings</div>':'';
 const issues=[...(W.validation?.errors||[]),...(W.validation?.warnings||[])],stateText=W.dirty?'Unsaved changes':workflow.enabled?'Active':'Saved draft';
 const accountIcon=W.account==='private'?'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';
 const enabledIcon=workflow.enabled?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14M17 5v14"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 12 7-12 7z"/></svg>';
 return '<main class="wb-workspace wb-command-screen">'+
 '<header class="wb-native-topbar"><div class="wb-native-left"><button type="button" class="wb-native-back" data-wb-back aria-label="Back to Home">‹</button><div class="wb-native-heading"><h1>Command builder</h1><div class="wb-native-status"><span class="wb-native-status-dot '+(W.dirty?'dirty':workflow.enabled?'active':'')+'"></span><span>'+esc(stateText)+'</span></div></div></div><div class="wb-native-top-actions"><button type="button" class="wb-action secondary" data-wb-test '+(W.isNew||W.busy?'disabled':'')+'>▶ Test</button><button type="button" class="wb-action primary" data-wb-save '+(W.busy?'disabled':'')+'>'+(W.busy?'Saving…':'Save')+'</button><div class="wb-native-more-wrap"><button type="button" class="wb-native-more" data-wb-more-toggle aria-label="More command actions" aria-expanded="'+(W.moreOpen?'true':'false')+'">⋯</button>'+(W.moreOpen?'<div class="wb-native-more-menu"><button type="button" data-wb-new>＋ New command</button>'+(W.isNew?'':'<button type="button" class="danger" data-wb-delete-workflow>Delete command</button>')+'</div>':'')+'</div></div></header>'+
 '<section class="wb-native-account-row"><div class="wb-account-person"><button type="button" class="wb-account-icon wb-account-switch-icon" data-wb-account-toggle aria-label="Switch to '+(W.account==='private'?'Public':'Private')+' WhatsApp">'+accountIcon+'</button><div class="wb-account-copy"><b>'+(W.account==='private'?'Private WhatsApp':'Public WhatsApp')+'</b><small>Switch account</small></div></div><div class="wb-native-enabled"><button type="button" class="wb-enabled-toggle" data-wb-enabled-toggle aria-label="'+(workflow.enabled?'Pause command':'Activate command')+'">'+enabledIcon+'</button><span class="wb-account-state '+(workflow.enabled?'active':'')+'">'+(workflow.enabled?'Active':'Paused')+'</span><input id="wb-enabled" type="checkbox" '+(workflow.enabled?'checked':'')+' hidden></div><select id="wb-account" aria-label="WhatsApp account" hidden><option value="private" '+(W.account==='private'?'selected':'')+'>Private</option><option value="public" '+(W.account==='public'?'selected':'')+'>Public</option></select></section>'+
 '<section class="wb-native-project-row"><select id="wb-saved" class="wb-saved-select" aria-label="Saved commands"><option value="">Saved commands…</option>'+saved+'</select><div class="wb-top-actions wb-native-engine-actions"><button type="button" class="wb-action secondary wb-engine-button" data-wb-manage-engines>Engine library</button></div></section>'+
 status+(issues.length?'<div class="wb-native-validation" role="status"><b>'+(issues[0].severity==='warning'?'Warning':'Needs attention')+'</b><span>'+esc(issues[0].message||'Check this command')+'</span></div>':'')+
 '<div class="wb-builder-layout"><section class="wb-canvas-section"><div class="wb-section-toolbar"><div><small>WORKSPACE</small><b>'+nodes.length+' nodes · '+edges.length+' wires</b></div><span class="wb-hint">Drag nodes · tap matching sockets to connect · tap a node to configure</span><div class="wb-canvas-tools"><button type="button" data-wb-fit title="Fit workspace">Fit</button><button type="button" data-wb-zoom="-" title="Zoom out">−</button><span id="wb-zoom-label">'+Math.round(W.zoom*100)+'%</span><button type="button" data-wb-zoom="+" title="Zoom in">＋</button></div></div><div class="wb-viewport" id="wb-viewport"><div class="wb-world-frame" id="wb-world-frame"><div class="wb-world" id="wb-world"><svg class="wb-wires" id="wb-wires" viewBox="0 0 2400 1800" preserveAspectRatio="none"></svg>'+(nodes.length?nodes.map(renderNode).join(''):'<div class="wb-canvas-empty"><span>⌘</span><b>Your command starts here</b><p>Add a trigger from the Node Library, then connect it to actions. Select a node to configure it.</p></div>')+'</div></div><div class="wb-canvas-help">Drag empty space to pan · move nodes · pinch to zoom</div></div>'+(W.pendingSocket?'<div class="wb-connect-banner">Choose a compatible '+(W.pendingSocket.direction==='out'?'input':'output')+' socket to finish this connection. <button type="button" data-wb-cancel-connect>Cancel</button></div>':'')+'</section><div class="wb-pane-splitter" data-wb-resize role="separator" aria-orientation="horizontal" aria-label="Resize workspace and node library" tabindex="0"><span></span></div>'+libraryMarkup()+'</div>'+(W.testResult?'<section class="wb-test-result"><b>Latest safe test</b><pre>'+esc(JSON.stringify(W.testResult,null,2))+'</pre></section>':'')+(W.configNodeId?configDialogMarkup():'')+'</main>';
}function applyPaneSplit(){
 const canvas=document.querySelector('.wb-canvas-section'),library=document.querySelector('.wb-library-panel');
 if(!canvas||!library)return;
 const fraction=Math.min(.72,Math.max(.28,Number(W.workspaceFraction)||.56));
 canvas.style.flex=fraction+' 1 0px';
 library.style.flex=(1-fraction)+' 1 0px';
}
function canvasDimensions(){
 const nodes=W.draft?.nodes||[];
 return{
  width:Math.max(2400,...nodes.map(node=>Math.ceil((Number(node.x)||0)+430))),
  height:Math.max(1800,...nodes.map(node=>Math.ceil((Number(node.y)||0)+390)))
 };
}
function updateZoom(){
 const frame=document.getElementById('wb-world-frame'),world=document.getElementById('wb-world'),svg=document.getElementById('wb-wires'),label=document.getElementById('wb-zoom-label');
 const size=canvasDimensions();
 if(frame){frame.style.width=(size.width*W.zoom)+'px';frame.style.height=(size.height*W.zoom)+'px'}
 if(world){world.style.width=size.width+'px';world.style.height=size.height+'px';world.style.transform='scale('+W.zoom+')'}
 if(svg){svg.setAttribute('viewBox','0 0 '+size.width+' '+size.height);svg.style.width=size.width+'px';svg.style.height=size.height+'px'}
 if(label)label.textContent=Math.round(W.zoom*100)+'%';
}
function zoomCanvasAt(clientX,clientY,nextZoom){
 const viewport=document.getElementById('wb-viewport');if(!viewport)return;
 const previous=W.zoom,next=Math.min(1.5,Math.max(.28,Number(nextZoom)||previous));
 if(next===previous)return;
 const rect=viewport.getBoundingClientRect();
 const anchorX=Number.isFinite(clientX)?clientX-rect.left-viewport.clientLeft:viewport.clientWidth/2;
 const anchorY=Number.isFinite(clientY)?clientY-rect.top-viewport.clientTop:viewport.clientHeight/2;
 const worldX=(viewport.scrollLeft+anchorX)/previous,worldY=(viewport.scrollTop+anchorY)/previous;
 W.zoom=next;updateZoom();
 viewport.scrollLeft=Math.max(0,worldX*next-anchorX);
 viewport.scrollTop=Math.max(0,worldY*next-anchorY);
 requestAnimationFrame(drawWires);
}
function drawWires(){
 const svg=document.getElementById('wb-wires');if(!svg)return;
 const rect=svg.getBoundingClientRect(),viewBox=svg.viewBox?.baseVal;
 const scaleX=(Number(viewBox?.width)||2400)/Math.max(1,rect.width);
 const scaleY=(Number(viewBox?.height)||1800)/Math.max(1,rect.height);
 const nodes=W.draft?.nodes||[],paths=[];
 const portLabel=(nodeId,socketId,direction)=>{
  const node=nodes.find(item=>item.id===nodeId),definition=node?def(node.type):null;
  const list=definition?.ports?.[direction==='out'?'outputs':'inputs']||[];
  const port=list.find(item=>item.id===socketId);return String(port?.label||port?.id||socketId);
 };
 (W.draft?.edges||[]).forEach(edge=>{
  const from=document.querySelector('[data-wb-wire-anchor][data-node="'+CSS.escape(edge.from)+'"][data-socket="'+CSS.escape(edge.fromSocket)+'"][data-direction="out"]');
  const to=document.querySelector('[data-wb-wire-anchor][data-node="'+CSS.escape(edge.to)+'"][data-socket="'+CSS.escape(edge.toSocket)+'"][data-direction="in"]');
  if(!from||!to)return;
  const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
  const x1=(a.left+a.width/2-rect.left)*scaleX,y1=(a.top+a.height/2-rect.top)*scaleY;
  const x2=(b.left+b.width/2-rect.left)*scaleX,y2=(b.top+b.height/2-rect.top)*scaleY;
  const dx=x2-x1,backward=dx<0,bend=Math.max(44,Math.min(180,Math.abs(dx)*.48));
  const c1x=x1+(backward?-bend:bend),c2x=x2+(backward?-bend:bend);
  const color=edge.fromSocket==='yes'?'#27855e':edge.fromSocket==='no'?'#c14e54':from.dataset.type==='string'?'#3f78b9':from.dataset.type==='number'?'#a47a35':from.dataset.type==='boolean'?'#9868a5':from.dataset.type==='message'?'#4a8992':'#64877a';
  const sourceLabel=portLabel(edge.from,edge.fromSocket,'out'),targetLabel=portLabel(edge.to,edge.toSocket,'in');
  const fullLabel=sourceLabel+' → '+targetLabel,label=fullLabel.length>38?fullLabel.slice(0,35)+'…':fullLabel;
  const midX=.125*x1+.375*c1x+.375*c2x+.125*x2,midY=(y1+y2)/2;
  const width=Math.max(82,Math.min(290,label.length*6.8+18)),height=24,top=midY-27;
  paths.push('<path d="M'+x1+' '+y1+' C'+c1x+' '+y1+' '+c2x+' '+y2+' '+x2+' '+y2+'" stroke="'+color+'" stroke-width="3" fill="none" stroke-linecap="round"><title>'+esc(fullLabel)+' ('+esc(from.dataset.type||'')+')</title></path>'+
   '<circle cx="'+x1+'" cy="'+y1+'" r="3.5" fill="'+color+'"/><circle cx="'+x2+'" cy="'+y2+'" r="4.5" fill="var(--surf)" stroke="'+color+'" stroke-width="2.5"/>'+
   '<g class="wb-wire-label" aria-label="'+esc(fullLabel)+'"><rect x="'+(midX-width/2)+'" y="'+(top-height/2)+'" width="'+width+'" height="'+height+'" rx="8" fill="var(--surf)" stroke="'+color+'" stroke-width="1.2"/><text x="'+midX+'" y="'+(top+4)+'" text-anchor="middle" fill="var(--ink)" font-size="11" font-family="var(--body)">'+esc(label)+'</text><title>'+esc(fullLabel)+'</title></g>');
 });
 svg.innerHTML=paths.join('');
}
function fitCanvas(){
 const viewport=document.getElementById('wb-viewport');if(!viewport)return;
 const nodes=W.draft?.nodes||[];
 if(!nodes.length){W.zoom=.72;updateZoom();viewport.scrollLeft=0;viewport.scrollTop=0;requestAnimationFrame(drawWires);return}
 const minX=Math.min(...nodes.map(node=>Number(node.x)||0)),minY=Math.min(...nodes.map(node=>Number(node.y)||0));
 const maxX=Math.max(...nodes.map(node=>(Number(node.x)||0)+270)),maxY=Math.max(...nodes.map(node=>(Number(node.y)||0)+220));
 const spanX=Math.max(270,maxX-minX),spanY=Math.max(220,maxY-minY);
 const availableWidth=Math.max(120,viewport.clientWidth-100),availableHeight=Math.max(120,viewport.clientHeight-100);
 W.zoom=Math.min(1.25,Math.max(.28,Math.min(availableWidth/spanX,availableHeight/spanY)));
 updateZoom();
 requestAnimationFrame(()=>{
  viewport.scrollLeft=Math.max(0,((minX+maxX)/2)*W.zoom-viewport.clientWidth/2);
  viewport.scrollTop=Math.max(0,((minY+maxY)/2)*W.zoom-viewport.clientHeight/2);
  drawWires();
 });
}
function renderWorkspace(){
 const priorViewport=document.getElementById('wb-viewport');
 const priorScrollLeft=priorViewport?.scrollLeft||0,priorScrollTop=priorViewport?.scrollTop||0;
 nav();if(typeof pill==='function')pill();
 const view=document.getElementById('view');if(!view)return;
 document.body.classList.add('aharane-workspace-open');view.className='pg wb-view';
 if(S.sub==='web-builder'){
  view.innerHTML=W.draft?renderBuilderPage():'<main class="wb-workspace"><div class="wb-topbar"><button class="wb-back" data-wb-back>‹ Home</button><h1>Visual command builder</h1></div><div class="wb-loading">Loading your command library…</div></main>';
  bindBuilder();if(W.draft){
   applyPaneSplit();updateZoom();
   requestAnimationFrame(()=>{
    const viewport=document.getElementById('wb-viewport');
    if(viewport){viewport.scrollLeft=Math.min(priorScrollLeft,Math.max(0,viewport.scrollWidth-viewport.clientWidth));viewport.scrollTop=Math.min(priorScrollTop,Math.max(0,viewport.scrollHeight-viewport.clientHeight))}
    drawWires();
   });
  }if(!W.builderReady&&!W.loading)void loadBuilder();
 }else if(S.sub==='web-engines'){
  view.innerHTML='<main class="wb-workspace wb-engine-screen">'+renderEnginePage()+'</main>';
  bindEnginePage();if(!W.enginesReady&&!W.engineBusy)void loadEngines();
 }
}
function connectSockets(button){
 const current={nodeId:button.dataset.node,socketId:button.dataset.socket,direction:button.dataset.direction,type:button.dataset.type,key:button.dataset.node+'|'+button.dataset.socket+'|'+button.dataset.direction};
 if(!W.pendingSocket){W.pendingSocket=current;renderWorkspace();return}
 const first=W.pendingSocket;if(first.key===current.key){W.pendingSocket=null;renderWorkspace();return}
 const output=first.direction==='out'?first:current.direction==='out'?current:null;
 const input=first.direction==='in'?first:current.direction==='in'?current:null;
 if(!output||!input||output.type!==input.type||output.nodeId===input.nodeId){note('Connect an output to a matching input on a different node.','error');W.pendingSocket=null;return}
 if(W.draft.edges.some(edge=>edge.from===output.nodeId&&edge.fromSocket===output.socketId&&edge.to===input.nodeId&&edge.toSocket===input.socketId)){note('That connection already exists.','error');W.pendingSocket=null;return}
 W.draft.edges.push({id:uid(),from:output.nodeId,fromSocket:output.socketId,to:input.nodeId,toSocket:input.socketId});
 W.pendingSocket=null;markDirty();W.message='Connection added.';renderWorkspace();
}
function updateConfigField(target){
 if(!W.configDraft)return;
 const type=target.dataset.type||'text',key=target.dataset.wbConfigField;
 W.configDraft[key]=type==='boolean'?target.checked:type==='number'?(target.value===''?'':Number(target.value)):target.value;
}
function applyNodeConfig(){
 const node=W.draft.nodes.find(item=>item.id===W.configNodeId);if(!node)return;
 const config=clone(W.configDraft||{});
 if(node.type.startsWith('engine.')||node.type.startsWith('custom.')){
  for(const field of document.querySelectorAll('[data-wb-config-field][data-type="json"],[data-wb-config-field][data-type="list-json"]')){
   const key=field.dataset.wbConfigField;
   try{config[key]=parseStructuredConfig(config[key],field.dataset.type)}catch(error){note('Invalid '+key+' input: '+error.message,'error');return}
  }
 }
 if(node.type==='trigger.command'){
  config.command=String(config.command||'').trim().replace(/^\.+/,'');
  config.aliases=(Array.isArray(config.aliases)?config.aliases:String(config.aliases||'').split(/[,\n]/)).map(value=>String(value).trim()).filter(Boolean);
  config.requireQuoted=config.requireQuoted===true||String(config.requireQuoted)==='true';
  config.requireReply=config.requireReply===true||String(config.requireReply)==='true';
  if(!config.command){note('Command name is required.','error');return}
  W.draft.name=config.command;
 }
 if(node.type==='trigger.command'||node.type==='trigger.message'){
  config.maxMessagesPerRun=Number(config.maxMessagesPerRun==null?10:config.maxMessagesPerRun);
  if(W.account==='private')config.chatScope='direct';
  else config.chatScope=config.chatScope||'direct';
 }
 node.config=config;W.configNodeId=null;W.configDraft=null;markDirty();W.message='Node configuration applied.';renderWorkspace();
}
function deleteConfiguredNode(){
 const id=W.configNodeId;if(!id)return;
 W.draft.nodes=W.draft.nodes.filter(node=>node.id!==id);
 W.draft.edges=W.draft.edges.filter(edge=>edge.from!==id&&edge.to!==id);
 if(W.selectedNodeId===id)W.selectedNodeId=null;
 W.configNodeId=null;W.configDraft=null;W.pendingSocket=null;markDirty();renderWorkspace();
}
function bindBuilder(){
 const view=document.getElementById('view');if(!view)return;
 if(view.dataset.wbSocketCapture!=='1'){
  view.dataset.wbSocketCapture='1';
  view.addEventListener('click',event=>{
   const socket=event.target?.closest?.('[data-wb-socket]');
   if(!socket||!view.contains(socket))return;
   event.preventDefault();event.stopPropagation();connectSockets(socket);
  },true);
  view.addEventListener('keydown',event=>{
   const socket=event.target?.closest?.('[data-wb-socket]');
   if(!socket||!view.contains(socket)||(event.key!=='Enter'&&event.key!==' '))return;
   event.preventDefault();event.stopPropagation();connectSockets(socket);
  },true);
 }
 view.onclick=async event=>{
  const button=event.target.closest('[data-wb-back],[data-wb-save],[data-wb-test],[data-wb-add],[data-wb-category],[data-wb-manage-engines],[data-wb-more-toggle],[data-wb-account-toggle],[data-wb-enabled-toggle],[data-wb-delete-workflow],[data-wb-config],[data-wb-open-config],[data-wb-apply-config],[data-wb-cancel-config],[data-wb-delete-node],[data-wb-disconnect],[data-wb-remove-edge],[data-wb-modal-close],[data-wb-new],[data-wb-fit],[data-wb-zoom],[data-wb-cancel-connect],[data-wb-scope]');
  if(!button)return;
  if(button.hasAttribute('data-wb-back')){backFromWorkspace();return}
  if(button.hasAttribute('data-wb-more-toggle')){W.moreOpen=!W.moreOpen;renderWorkspace();return}
  if(button.hasAttribute('data-wb-account-toggle')){switchBuilderAccount(W.account==='private'?'public':'private');return}
  if(button.hasAttribute('data-wb-enabled-toggle')){W.draft.enabled=!W.draft.enabled;markDirty();renderWorkspace();return}
  if(button.hasAttribute('data-wb-delete-workflow')){await deleteWorkflow();return}
  if(button.hasAttribute('data-wb-save')){await saveWorkflow();return}
  if(button.hasAttribute('data-wb-test')){await testWorkflow();return}
  if(button.dataset.wbAdd){addNode(button.dataset.wbAdd);return}
  if(button.dataset.wbCategory){W.category=button.dataset.wbCategory;renderWorkspace();return}
  if(button.hasAttribute('data-wb-manage-engines')){openWebEngineLibrary('builder');return}
  if(button.dataset.wbScope){W.configDraft.chatScope=button.dataset.wbScope;renderWorkspace();return}
  if(button.dataset.wbConfig||button.dataset.wbOpenConfig){const id=button.dataset.wbConfig||button.dataset.wbOpenConfig,node=W.draft.nodes.find(item=>item.id===id);if(node){W.selectedNodeId=id;W.configNodeId=id;W.configDraft=clone(node.config||{});renderWorkspace()}return}
  if(button.hasAttribute('data-wb-cancel-config')){W.configNodeId=null;W.configDraft=null;renderWorkspace();return}
  if(button.hasAttribute('data-wb-modal-close')&&event.target===button){W.configNodeId=null;W.configDraft=null;renderWorkspace();return}
  if(button.hasAttribute('data-wb-apply-config')){applyNodeConfig();return}
  if(button.hasAttribute('data-wb-delete-node')){deleteConfiguredNode();return}
  if(button.hasAttribute('data-wb-disconnect')){const id=W.configNodeId;W.draft.edges=W.draft.edges.filter(edge=>edge.from!==id&&edge.to!==id);W.configNodeId=null;W.configDraft=null;W.pendingSocket=null;markDirty();renderWorkspace();return}
  if(button.dataset.wbRemoveEdge){W.draft.edges=W.draft.edges.filter(edge=>edge.id!==button.dataset.wbRemoveEdge);markDirty();renderWorkspace();return}
  if(button.hasAttribute('data-wb-socket')){connectSockets(button);return}
  if(button.hasAttribute('data-wb-new')){if(W.dirty&&!confirm('Discard unsaved command changes and create a new command?'))return;W.moreOpen=false;W.draft=newDraft(W.account);W.isNew=true;W.dirty=false;W.validation=null;W.testResult=null;W.selectedNodeId=null;W.message='';renderWorkspace();return}
  if(button.hasAttribute('data-wb-fit')){fitCanvas();return}
  if(button.dataset.wbZoom){zoomCanvasAt(null,null,W.zoom+(button.dataset.wbZoom==='+'?.1:-.1));return}
  if(button.hasAttribute('data-wb-cancel-connect')){W.pendingSocket=null;renderWorkspace();return}
 };
 view.onwheel=event=>{
  if(!event.ctrlKey&&!event.metaKey)return;
  if(!event.target.closest('#wb-viewport'))return;
  event.preventDefault();
  const factor=event.deltaY<0?1.08:1/1.08;
  zoomCanvasAt(event.clientX,event.clientY,W.zoom*factor);
 };
 view.onchange=event=>{
  const target=event.target;
  if(target.id==='wb-account'){switchBuilderAccount(target.value);return}
  if(target.id==='wb-saved'&&target.value)loadWorkflow(target.value);
  if(target.id==='wb-enabled'&&W.draft){W.draft.enabled=target.checked;markDirty()}
  if(target.dataset.wbConfigField)updateConfigField(target);
 };
 view.oninput=event=>{
  const target=event.target;
  if(target.id==='wb-name'&&W.draft){W.draft.name=target.value;markDirty();return}
  if(target.id==='wb-search'){W.search=target.value;const position=target.selectionStart;renderWorkspace();const next=document.getElementById('wb-search');if(next){next.focus();next.setSelectionRange(position,position)}return}
  if(target.dataset.wbConfigField)updateConfigField(target);
 };
 view.onpointerdown=event=>{
  const splitter=event.target.closest('[data-wb-resize]');
  if(splitter){W.resizing={pointerId:event.pointerId};try{splitter.setPointerCapture(event.pointerId)}catch{}event.preventDefault();return}
  const handle=event.target.closest('[data-wb-drag]');
  if(handle&&!event.target.closest('button')){
   const id=handle.dataset.wbDrag,node=W.draft?.nodes.find(item=>item.id===id);if(!node)return;
   W.drag={nodeId:id,startX:event.clientX,startY:event.clientY,startNodeX:Number(node.x)||0,startNodeY:Number(node.y)||0,moved:false};
   try{handle.setPointerCapture(event.pointerId)}catch{}event.preventDefault();return;
  }
  const viewport=event.target.closest('#wb-viewport');
  if(!viewport||event.target.closest('.wb-node-card'))return;
  if(event.pointerType==='touch'){
   if(W.canvasPointers.size>=2)return;
   W.canvasPointers.set(event.pointerId,{x:event.clientX,y:event.clientY,viewport});
   try{viewport.setPointerCapture(event.pointerId)}catch{}
   if(W.canvasPointers.size===1){
    W.panDrag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,startLeft:viewport.scrollLeft,startTop:viewport.scrollTop,viewport,moved:false};
    viewport.classList.add('is-panning');
   }else{
    const points=[...W.canvasPointers.entries()],a=points[0][1],b=points[1][1],rect=viewport.getBoundingClientRect();
    const anchorX=(a.x+b.x)/2-rect.left-viewport.clientLeft,anchorY=(a.y+b.y)/2-rect.top-viewport.clientTop;
    W.pinch={pointerIds:[points[0][0],points[1][0]],startDistance:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)),startZoom:W.zoom,worldX:(viewport.scrollLeft+anchorX)/W.zoom,worldY:(viewport.scrollTop+anchorY)/W.zoom,viewport};
    W.panDrag=null;viewport.classList.remove('is-panning');
   }
   event.preventDefault();return;
  }
  if(event.pointerType==='mouse'&&event.button!==0)return;
  W.panDrag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,startLeft:viewport.scrollLeft,startTop:viewport.scrollTop,viewport,moved:false};
  viewport.classList.add('is-panning');
  try{viewport.setPointerCapture(event.pointerId)}catch{}event.preventDefault();
 };
 view.onpointermove=event=>{
  if(event.pointerType==='touch'&&W.canvasPointers.has(event.pointerId)){
   W.canvasPointers.set(event.pointerId,{x:event.clientX,y:event.clientY,viewport:W.pinch?.viewport||W.panDrag?.viewport});
   if(W.pinch){
    const [firstId,secondId]=W.pinch.pointerIds,a=W.canvasPointers.get(firstId),b=W.canvasPointers.get(secondId),viewport=W.pinch.viewport;
    if(a&&b){
     const rect=viewport.getBoundingClientRect(),anchorX=(a.x+b.x)/2-rect.left-viewport.clientLeft,anchorY=(a.y+b.y)/2-rect.top-viewport.clientTop;
     const distance=Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)),next=Math.min(1.5,Math.max(.28,W.pinch.startZoom*distance/W.pinch.startDistance));
     if(next!==W.zoom){W.zoom=next;updateZoom()}
     viewport.scrollLeft=Math.max(0,W.pinch.worldX*next-anchorX);
     viewport.scrollTop=Math.max(0,W.pinch.worldY*next-anchorY);
     requestAnimationFrame(drawWires);
    }
    return;
   }
   if(W.panDrag&&event.pointerId===W.panDrag.pointerId){
    const dx=event.clientX-W.panDrag.startX,dy=event.clientY-W.panDrag.startY;
    if(Math.abs(dx)+Math.abs(dy)>2)W.panDrag.moved=true;
    W.panDrag.viewport.scrollLeft=W.panDrag.startLeft-dx;
    W.panDrag.viewport.scrollTop=W.panDrag.startTop-dy;
   }
   return;
  }
  if(W.panDrag&&event.pointerId===W.panDrag.pointerId){
   const dx=event.clientX-W.panDrag.startX,dy=event.clientY-W.panDrag.startY;
   if(Math.abs(dx)+Math.abs(dy)>2)W.panDrag.moved=true;
   W.panDrag.viewport.scrollLeft=W.panDrag.startLeft-dx;
   W.panDrag.viewport.scrollTop=W.panDrag.startTop-dy;
   return;
  }
  if(W.resizing){
   const layout=view.querySelector('.wb-builder-layout'),rect=layout?.getBoundingClientRect();
   if(rect&&rect.height>0){W.workspaceFraction=Math.min(.72,Math.max(.28,(event.clientY-rect.top)/rect.height));applyPaneSplit();requestAnimationFrame(drawWires)}
   return;
  }
  if(!W.drag)return;const node=W.draft?.nodes.find(item=>item.id===W.drag.nodeId);if(!node)return;
  const dx=(event.clientX-W.drag.startX)/W.zoom,dy=(event.clientY-W.drag.startY)/W.zoom;
  if(Math.abs(dx)+Math.abs(dy)>3)W.drag.moved=true;
  node.x=Math.max(8,Math.round(W.drag.startNodeX+dx));node.y=Math.max(8,Math.round(W.drag.startNodeY+dy));
  const card=view.querySelector('[data-wb-node="'+CSS.escape(node.id)+'"]');if(card){card.style.left=node.x+'px';card.style.top=node.y+'px'}
  updateZoom();drawWires();
 };
 view.onpointerup=event=>{
  if(W.canvasPointers.has(event.pointerId)){
   W.canvasPointers.delete(event.pointerId);
   if(W.pinch){
    const viewport=W.pinch.viewport;W.pinch=null;W.panDrag=null;
    if(W.canvasPointers.size===1){
     const [pointerId,point]=[...W.canvasPointers.entries()][0];
     W.panDrag={pointerId,startX:point.x,startY:point.y,startLeft:viewport.scrollLeft,startTop:viewport.scrollTop,viewport,moved:false};
     viewport.classList.add('is-panning');
    }else viewport.classList.remove('is-panning');
   }else if(W.panDrag&&event.pointerId===W.panDrag.pointerId){
    W.panDrag.viewport.classList.remove('is-panning');W.panDrag=null;
   }
   return;
  }
  if(W.panDrag&&event.pointerId===W.panDrag.pointerId){W.panDrag.viewport.classList.remove('is-panning');W.panDrag=null;return}
  if(W.resizing){W.resizing=null;return}
  if(W.drag){if(W.drag.moved)markDirty();W.drag=null}
 };
 view.onpointercancel=event=>{
  if(W.canvasPointers.has(event.pointerId)){
   W.canvasPointers.delete(event.pointerId);
   if(W.pinch){
    const viewport=W.pinch.viewport;W.pinch=null;W.panDrag=null;
    if(W.canvasPointers.size===1){
     const [pointerId,point]=[...W.canvasPointers.entries()][0];
     W.panDrag={pointerId,startX:point.x,startY:point.y,startLeft:viewport.scrollLeft,startTop:viewport.scrollTop,viewport,moved:false};
     viewport.classList.add('is-panning');
    }else viewport.classList.remove('is-panning');
   }else if(W.panDrag&&event.pointerId===W.panDrag.pointerId){
    W.panDrag.viewport.classList.remove('is-panning');W.panDrag=null;
   }
   return;
  }
  if(W.panDrag&&event.pointerId===W.panDrag.pointerId){W.panDrag.viewport.classList.remove('is-panning');W.panDrag=null;return}
  if(W.resizing){W.resizing=null;return}
  if(W.drag){markDirty();W.drag=null}
 };
}
async function saveWorkflow(){
 if(W.busy||!W.draft)return;W.busy=true;renderWorkspace();
 try{
  const workflow=clone(W.draft);workflow.name=String(document.getElementById('wb-name')?.value||workflow.name||'Untitled command').trim();workflow.enabled=Boolean(document.getElementById('wb-enabled')?.checked);workflow.account=W.account;
  const isNew=W.isNew,path=isNew?'visual-commands':'visual-commands/'+encodeURIComponent(workflow.id);
  const response=await api(path,{method:isNew?'POST':'PUT',body:isNew?{workflow}:{workflow,expectedRevision:workflow.revision}});
  W.draft=response.workflow;W.validation=response.validation||null;W.isNew=false;W.dirty=false;
  const index=W.workflows.findIndex(item=>item.id===W.draft.id);if(index>=0)W.workflows[index]=clone(W.draft);else W.workflows.unshift(clone(W.draft));
  W.message='Command saved successfully.';W.messageKind='success';notify('Command saved');
 }catch(error){W.message=error.message;W.messageKind='error'}
 finally{W.busy=false;renderWorkspace()}
}
async function testWorkflow(){
 if(W.isNew){note('Save this command before testing it.','error');return}
 W.busy=true;W.message='Running safe test…';renderWorkspace();
 try{W.testResult=await api('visual-commands/'+encodeURIComponent(W.draft.id)+'/test',{method:'POST',body:{}});W.message='Safe test completed. Live WhatsApp actions are suppressed.';W.messageKind='success'}
 catch(error){W.message=error.message;W.messageKind='error'}
 finally{W.busy=false;renderWorkspace()}
}
async function deleteWorkflow(){
 if(W.busy||W.isNew||!W.draft)return;
 if(!confirm('Delete this saved command? This cannot be undone.'))return;
 const id=W.draft.id;W.busy=true;renderWorkspace();
 try{await api('visual-commands/'+encodeURIComponent(id),{method:'DELETE'});W.workflows=W.workflows.filter(item=>item.id!==id);W.draft=newDraft(W.account);W.isNew=true;W.dirty=false;W.validation=null;W.testResult=null;W.selectedNodeId=null;W.configNodeId=null;W.configDraft=null;W.moreOpen=false;W.message='Command deleted.';W.messageKind='success'}
 catch(error){W.message=error.message;W.messageKind='error'}
 finally{W.busy=false;renderWorkspace()}
}
function renderEngineHeader(){
 return '<header class="wb-topbar"><button type="button" class="wb-back" data-engine-back><span>‹</span> '+(W.engineReturn==='builder'?'Command Builder':'Files')+'</button><div class="wb-brand"><small>REUSABLE CAPABILITIES</small><h1>Engine library</h1></div><div class="wb-top-actions"><button type="button" class="wb-action secondary" data-engine-refresh>Refresh</button><button type="button" class="wb-action primary" data-engine-new '+(!navigator.onLine?'disabled title="Connect to Aharane to create an Engine"':'')+'>＋ Create Engine</button></div></header>';
}
function renderEngineList(){
 const rows=W.engines.filter(item=>!W.engineSearch||String(item.name+' '+item.id).toLowerCase().includes(W.engineSearch.toLowerCase()));
 return renderEngineHeader()+'<div class="wb-engine-intro">'+libraryCacheStatusP()+'<h2>Engines</h2><p>Reusable JavaScript capabilities for your commands. Engines run in Aharane’s restricted server-side runtime; the browser never evaluates Engine source.</p></div>'+(W.engineMessage?'<div class="wb-inline-message error">'+esc(W.engineMessage)+'</div>':'')+
 '<div class="wb-engine-list-toolbar"><label class="wb-search-wrap"><span>⌕</span><input id="wb-engine-search" value="'+esc(W.engineSearch)+'" placeholder="Search Engines"></label><span>'+W.engines.length+' saved</span></div>'+
 (rows.length?'<div class="wb-engine-list">'+rows.map(engine=>'<button type="button" class="wb-engine-row" data-engine-open="'+esc(engine.id)+'"><span class="wb-engine-icon">E</span><span class="wb-engine-name"><b>'+esc(engine.name)+'</b><small>'+esc(engine.id)+' · v'+esc(engine.version)+' · '+(engine.inputs||[]).length+' inputs / '+(engine.outputs||[]).length+' outputs</small><small>'+esc(engine.description||'')+'</small></span><span>›</span></button>').join('')+'</div>':'<div class="wb-empty-state"><span>⌘</span><b>No Engines yet</b><p>Create a reusable Engine, define its inputs and outputs, then use it from the Command Builder.</p><button class="wb-action primary" data-engine-new>Create your first Engine</button></div>');
}
function renderEngineEditor(){
 return '<section class="wb-engine-editor"><div class="wb-engine-editor-heading"><div><small>ENGINE MANIFEST</small><h2>'+(W.editingId?'Edit Engine':'Create Engine')+'</h2><p>Define the contract first. Source executes only inside the isolated server sandbox.</p></div><button class="wb-action secondary" data-engine-cancel>Cancel</button></div>'+
 '<div class="wb-engine-form-grid"><label class="wb-config-field"><span>Engine name</span><input id="we-name" value="'+esc(W.editorName)+'" maxlength="80" placeholder="Text transformer"></label><label class="wb-config-field"><span>Engine ID</span><input id="we-id" value="'+esc(W.editorId)+'" maxlength="48" '+(W.editingId?'disabled':'')+' placeholder="text_transform"></label><label class="wb-config-field"><span>Version</span><input id="we-version" inputmode="numeric" value="'+esc(W.editorVersion)+'"></label><label class="wb-config-field"><span>Inputs · id:type</span><input id="we-inputs" value="'+esc(W.editorInputs)+'" placeholder="query:string"></label><label class="wb-config-field"><span>Outputs · id:type</span><input id="we-outputs" value="'+esc(W.editorOutputs)+'" placeholder="results:list"></label><label class="wb-config-field"><span>Approved HTTPS hosts</span><input id="we-hosts" value="'+esc(W.editorHosts)+'" placeholder="api.example.com"></label></div>'+
 '<label class="wb-config-field wb-code-field"><span>Engine source · export async function run(inputs)</span><textarea id="we-code" spellcheck="false" rows="16">'+esc(W.editorCode)+'</textarea></label><div class="wb-engine-safety">External requests require explicit HTTPS host approval. Filesystem, process, shell and WhatsApp access are never granted to Engine code.</div>'+
 '<div class="wb-engine-editor-actions"><button type="button" class="wb-action secondary" data-engine-cancel>Cancel</button><button type="button" class="wb-action primary" data-engine-save '+(W.engineBusy?'disabled':'')+'>'+(W.engineBusy?'Saving…':'Save Engine')+'</button></div></section>';
}
function renderEngineDetail(){
 const engine=W.engine,manifest=engine.manifest||engine;
 const actions=W.engineCachedOnly
  ?'<button class="wb-action secondary" data-engine-list>Back to library</button>'
  :'<button class="wb-action secondary" data-engine-edit>Edit</button> <button class="wb-action danger" data-engine-delete>Delete</button>';
 const testing=W.engineCachedOnly
  ?'<div class="wb-inline-message">Cached Engine manifest · connect to Aharane to view full details, edit source, or run this Engine.</div>'
  :'<label class="wb-config-field"><span>Safe test inputs (JSON)</span><textarea id="wb-engine-inputs" rows="4">'+esc(W.engineTestInputs||'{}')+'</textarea></label><div class="wb-engine-detail-actions"><button class="wb-action primary" data-engine-run>Run saved revision in sandbox</button><button class="wb-action secondary" data-engine-list>Back to library</button></div>';
 return '<section class="wb-engine-detail"><div class="wb-engine-detail-head"><div><small>ENGINE DETAILS</small><h2>'+esc(manifest.name)+'</h2><p>'+esc(manifest.id)+' · version '+esc(manifest.version)+' · revision '+esc(engine.revision||1)+'</p></div><div>'+actions+'</div></div><p>'+esc(manifest.description||'Reusable capability executed by the server-side sandbox.')+'</p>'+
 '<div class="wb-engine-ports"><section><b>Inputs</b>'+(manifest.inputs||[]).map(port=>'<span>'+esc(port.id)+' · '+esc(port.type)+(port.required===false?' · optional':' · required')+'</span>').join('')+'</section><section><b>Outputs</b>'+(manifest.outputs||[]).map(port=>'<span>'+esc(port.id)+' · '+esc(port.type)+'</span>').join('')+'</section></div>'+
 '<h3>Sandbox capabilities</h3><pre class="wb-json">'+esc(JSON.stringify(W.caps?.capabilities||{permissions:manifest.permissions||[],allowedHosts:manifest.allowedHosts||[]},null,2))+'</pre>'+
 (W.caps?.diagnostics?.findings?.length?'<h3>Static diagnostics</h3>'+W.caps.diagnostics.findings.map(item=>'<div class="wb-config-note">'+esc(item.severity+' · '+item.message)+'</div>').join(''):'')+
 testing+
 (W.engineResult?'<h3>Latest safe test result</h3><pre class="wb-json">'+esc(JSON.stringify(W.engineResult,null,2))+'</pre>':'')+'<p class="wb-engine-safety">Tests run a saved immutable Engine revision. Source is never evaluated in this browser.</p></section>';
}
function renderEnginePage(){if(W.engineMode==='list')return renderEngineList();if(W.engineMode==='editor')return renderEngineHeader()+renderEngineEditor();return renderEngineHeader()+(W.engine?renderEngineDetail():'<div class="wb-loading">'+esc(W.engineMessage||'Loading Engine details…')+'</div>')}
async function loadEngines(){
 if(W.engineBusy)return;W.engineBusy=true;renderWorkspace();
 let cached=null;
 try{
  cached=await readLibrarySnapshotP();
  if(S.sub==='web-engines'&&cached){
   applyLibrarySnapshotP(cached,true);W.enginesReady=true;W.engineMessage='';renderWorkspace();
  }
  const result=await api('engines');
  const engines=Array.isArray(result.engines)?result.engines:null;
  const store=libraryStoreP();
  if(!engines||(store&&!store.validate({groups:cached?.groups||W.groups||[],customNodes:cached?.customNodes||W.customNodes||[],engines}))){
   throw new Error('The server Engine catalogue did not pass client schema validation.');
  }
  W.engines=engines;W.enginesReady=true;W.engineMessage='';
  if(store){
   try{await writeLibrarySnapshotP({engines:W.engines})}
   catch(error){W.libraryCacheError=String(error?.message||error)}
  }else{
   W.libraryStale=false;
   W.libraryCacheError='Persistent browser Library storage is unavailable; showing live server data only.';
  }
 }catch(error){
  W.enginesReady=true;
  if(cached){applyLibrarySnapshotP(cached,true);W.engineMessage=''}
  else W.engineMessage=error.message;
 }finally{W.engineBusy=false;renderWorkspace()}
}
async function openEngine(id){
 const cached=W.engines.find(item=>String(item.id)===String(id))||null;
 W.engineMode='detail';W.engine=null;W.engineCachedOnly=false;W.caps=null;W.engineResult=null;W.engineMessage='';renderWorkspace();
 try{
  const result=await api('engines/'+encodeURIComponent(id));
  W.engine=result.engine;W.engineCachedOnly=false;
  W.caps=await api('engines/'+encodeURIComponent(id)+'/capabilities');
  const manifest=W.engine.manifest||W.engine;
  W.engineTestInputs=JSON.stringify(Object.fromEntries((manifest.inputs||[]).map(port=>[port.id,port.type==='number'?0:port.type==='boolean'?false:port.type==='list'?[]:'sample'])),null,2);
 }catch(error){
  if(cached){
   W.engine=cached;W.engineCachedOnly=true;
   W.caps={capabilities:{permissions:cached.permissions||[],allowedHosts:cached.allowedHosts||[],executionAvailable:false}};
   W.engineMessage='';
  }else W.engineMessage=error.message;
 }
 renderWorkspace();
}
function newEngine(){
 if(!navigator.onLine){W.engineMessage='Connect to Aharane before creating an Engine.';renderWorkspace();return}
 W.engineCachedOnly=false;W.editingId=null;W.engineMode='editor';W.engine=null;W.editorName='';W.editorId='';W.editorVersion='1';W.editorInputs='query:string';W.editorOutputs='results:list';W.editorHosts='';
 W.editorCode='export async function run(inputs) {\n  return { results: [inputs.query] }\n}';renderWorkspace();
}
function editEngine(){
 if(!W.engine||W.engineCachedOnly)return;const engine=W.engine,manifest=engine.manifest||engine;
 W.editingId=manifest.id;W.engineMode='editor';W.editorName=manifest.name||'';W.editorId=manifest.id||'';W.editorVersion=String(manifest.version||1);
 W.editorInputs=(manifest.inputs||[]).map(port=>port.id+':'+port.type).join(', ');W.editorOutputs=(manifest.outputs||[]).map(port=>port.id+':'+port.type).join(', ');
 W.editorHosts=(manifest.allowedHosts||[]).join(', ');W.editorCode=String(engine.code||'');renderWorkspace();
}
function parsePorts(value){
 const seen=new Set();
 return String(value||'').split(',').map(part=>part.trim()).filter(Boolean).map(part=>{
  const [id,type,...rest]=part.split(':').map(item=>item.trim());
  if(!id||!type||rest.length||! /^[a-z][a-zA-Z0-9_]{0,31}$/.test(id)||seen.has(id)||!['string','number','boolean','json','text','image','media','list'].includes(type))throw new Error('Ports must use unique id:type entries, for example query:string, results:list.');
  seen.add(id);return{id,type,required:true};
 });
}
async function saveEngine(){
 try{
  const name=document.getElementById('we-name')?.value.trim()||'',id=document.getElementById('we-id')?.value.trim()||'',version=Number(document.getElementById('we-version')?.value),code=document.getElementById('we-code')?.value||'';
  const inputs=parsePorts(document.getElementById('we-inputs')?.value),outputs=parsePorts(document.getElementById('we-outputs')?.value),allowedHosts=(document.getElementById('we-hosts')?.value||'').split(/[,\n]+/).map(value=>value.trim().toLowerCase()).filter(Boolean);
  if(!name||!id||!Number.isSafeInteger(version)||version<1)throw new Error('Enter an Engine name, a valid ID and a positive version.');
  if(!outputs.length)throw new Error('An Engine requires at least one output port.');
  if(!code.trim())throw new Error('Engine source cannot be empty.');
  if(W.editingId&&id!==W.editingId)throw new Error('An Engine ID cannot be changed after creation.');
  const manifest={id,name,version,entryPoint:'run',inputs,outputs,permissions:allowedHosts.length?['network.fetch']:[],allowedHosts,timeoutMs:10000,maxResults:10};
  const previous=W.engine,m=previous?.manifest||previous,body=W.editingId?{manifest,code,expectedVersion:m?.version,expectedRevision:previous?.revision}:{manifest,code};
  W.engineBusy=true;renderWorkspace();
  const result=await api(W.editingId?'engines/'+encodeURIComponent(W.editingId):'engines',{method:W.editingId?'PUT':'POST',body});
  W.engine=result.engine;W.engineMode='detail';W.engineMessage='Engine saved.';W.engines=await api('engines').then(response=>response.engines||[]);
  try{await writeLibrarySnapshotP({engines:W.engines})}catch(error){W.libraryCacheError=String(error?.message||error)}
  W.caps=await api('engines/'+encodeURIComponent(id)+'/capabilities');notify('Engine saved');
 }catch(error){W.engineMessage=error.message}
 finally{W.engineBusy=false;renderWorkspace()}
}
async function deleteEngine(){
 if(!W.engine)return;const id=(W.engine.manifest||W.engine).id;
 if(!confirm('Delete Engine "'+id+'"? Existing workflows may prevent deletion.'))return;
 try{await api('engines/'+encodeURIComponent(id),{method:'DELETE',body:{confirm:true}});W.engine=null;W.caps=null;W.engineResult=null;W.engineMode='list';W.engines=await api('engines').then(response=>response.engines||[]);try{await writeLibrarySnapshotP({engines:W.engines})}catch(error){W.libraryCacheError=String(error?.message||error)}W.engineMessage='Engine deleted.'}
 catch(error){W.engineMessage=error.message}
 renderWorkspace();
}
async function runEngine(){
 if(!W.engine)return;
 try{W.engineTestInputs=document.getElementById('wb-engine-inputs')?.value||'{}';const inputs=JSON.parse(W.engineTestInputs),manifest=W.engine.manifest||W.engine;W.engineResult=await api('engines/'+encodeURIComponent(manifest.id)+'/run',{method:'POST',body:{revision:W.engine.revision,inputs}});W.engineMessage=W.engineResult.ok?'Safe Engine test succeeded.':'Test result: '+W.engineResult.outcome}
 catch(error){W.engineMessage=error.message}
 renderWorkspace();
}
function bindEnginePage(){
 const view=document.getElementById('view');if(!view)return;
 view.onclick=async event=>{
  const button=event.target.closest('[data-engine-back],[data-engine-list],[data-engine-refresh],[data-engine-new],[data-engine-open],[data-engine-edit],[data-engine-cancel],[data-engine-save],[data-engine-delete],[data-engine-run]');
  if(!button)return;
  if(button.hasAttribute('data-engine-back')){if(W.engineReturn==='builder'){S.sub='web-builder';renderWorkspace()}else backFromWorkspace();return}
  if(button.hasAttribute('data-engine-list')){W.engineMode='list';W.engine=null;W.engineCachedOnly=false;W.caps=null;W.engineResult=null;renderWorkspace();return}
  if(button.hasAttribute('data-engine-refresh')){W.enginesReady=false;await loadEngines();return}
  if(button.hasAttribute('data-engine-new')){newEngine();return}
  if(button.dataset.engineOpen){await openEngine(button.dataset.engineOpen);return}
  if(button.hasAttribute('data-engine-edit')){editEngine();return}
  if(button.hasAttribute('data-engine-cancel')){W.engineMode=W.engine?'detail':'list';renderWorkspace();return}
  if(button.hasAttribute('data-engine-save')){await saveEngine();return}
  if(button.hasAttribute('data-engine-delete')){await deleteEngine();return}
  if(button.hasAttribute('data-engine-run')){await runEngine();return}
 };
 view.oninput=event=>{
  if(event.target.id==='wb-engine-search'){W.engineSearch=event.target.value;const position=event.target.selectionStart;renderWorkspace();const input=document.getElementById('wb-engine-search');if(input){input.focus();input.setSelectionRange(position,position)}}
 };
}
function wrappedRender(){
 if(S.sub==='web-builder'||S.sub==='web-engines'){renderWorkspace();return}
 document.body.classList.remove('aharane-workspace-open');
 const result=renderBase();
 injectHomeEntry();injectEnginesFolder();
 return result;
}
window.render=wrappedRender;
})();