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
 validation:null,testResult:null,search:'',category:'All',selectedNodeId:null,
 pendingSocket:null,configNodeId:null,configDraft:null,zoom:.72,drag:null,
 engines:[],enginesReady:false,engine:null,caps:null,engineMode:'list',
 engineMessage:'',engineBusy:false,engineSearch:'',editingId:null,
 editorName:'',editorId:'',editorVersion:'1',editorInputs:'query:string',
 editorOutputs:'results:list',editorHosts:'',
 editorCode:'export async function run(inputs) {\n  return { results: [inputs.query] }\n}',
 engineTestInputs:'{}',engineResult:null,workspaceFraction:.52,resizing:null,
 catalogue:null,catalogueMessage:'',catalogueChecking:false,builderGeneration:0,libraryEngine:null,
 updates:null,updatesBusy:false,updatesError:'',updatesRequestId:null,updatesGeneration:0
};
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=v=>JSON.parse(JSON.stringify(v));
const uid=()=>crypto.randomUUID?crypto.randomUUID():'node-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
const notify=m=>typeof toast==='function'?toast(m):console.info(m);
async function api(path,opts){
 opts=Object.assign({credentials:'same-origin',cache:'no-store'},opts||{});
 opts.headers=Object.assign({Accept:'application/json'},opts.headers||{});
 if(opts.body&&typeof opts.body!=='string'){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(opts.body)}
 const response=await fetch('/aharane/api/'+path,opts),raw=await response.text();
 let data={};try{data=raw?JSON.parse(raw):{}}catch{throw new Error('Aharane returned an invalid response.')}
 if(!response.ok||data.ok===false)throw new Error(data.error||data.message||('Request failed ('+response.status+').'));
 return data;
}

const repositories=new Map();
function repository(account){
 const scope=location.origin+'|'+account;
 if(!repositories.has(scope))repositories.set(scope,window.AharaneLibraryCache.create({storage:localStorage,scope,fetchCatalogue:()=>api('library?account='+account)}));
 return repositories.get(scope);
}
function applyCatalogue(snapshot,account){
 if(account!==W.account)return;
 W.catalogue=snapshot;W.groups=window.AharaneLibraryCache.groups(snapshot,account);
 W.catalogueMessage='Library '+snapshot.envelope.catalogueVersion.slice(0,12)+' · '+(snapshot.cached?'cached; checking for changes':'verified '+new Date(snapshot.fetchedAt).toLocaleTimeString());
}
async function restoreCatalogue(account){
 try{const cached=await repository(account).read();if(cached&&account===W.account){applyCatalogue(cached,account);return true}}catch{}
 return false;
}
async function refreshCatalogue(account=W.account){
 if(!window.AharaneLibraryCache)return false;
 if(account===W.account)W.catalogueChecking=true;
 try{const snapshot=await repository(account).refresh();applyCatalogue(snapshot,account);return true}
 catch(error){if(account===W.account)W.catalogueMessage=(W.catalogue?'Using the last verified Library. ':'Library unavailable. ')+error.message;return false}
 finally{if(account===W.account)W.catalogueChecking=false}
}
function catalogueStatusMarkup(){
 return '<div class="wb-inline-message" role="status">'+esc(W.catalogueMessage||(W.catalogueChecking?'Checking Library…':'No verified Library cached yet.'))+'</div>';
}
function injectUpdatesEntry(){
 const view=document.getElementById('view');if(!view||S.tab!=='more'||S.sub||view.querySelector('[data-open-updates]'))return;
 const card=document.createElement('div');card.className='card list';
 card.innerHTML='<button type="button" class="row" data-open-updates><span class="grow"><div class="t">Updates</div><div class="d">Library, server runtime and Android app versions</div></span><span aria-hidden="true">›</span></button>';
 card.querySelector('button').onclick=openWebUpdates;view.appendChild(card);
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
 if(type.startsWith('trigger.'))return'⚡';
 if(type.startsWith('message.')||type.startsWith('newsletter.'))return'◌';
 if(type.startsWith('contact.')||type.startsWith('group.')||type.startsWith('profile.'))return'♧';
 if(type.startsWith('moderation.'))return'⬡';
 if(type.startsWith('condition.')||type.startsWith('flow.'))return'⑂';
 if(type.startsWith('media.'))return'▧';
 if(type.startsWith('value.'))return'ƒ';
 return'◆';
}
function injectHomeEntry(){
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
 W.workflows=[];W.groups=[];W.customNodes=[];W.catalogue=null;W.catalogueMessage='';W.isNew=true;W.dirty=false;W.message='';
 W.category='All';W.search='';W.selectedNodeId=null;W.pendingSocket=null;W.configNodeId=null;W.configDraft=null;W.validation=null;W.testResult=null;W.zoom=.72;
 openWorkspace('web-builder','home');void loadBuilder();
}
function openWebEngineLibrary(source){
 const fromBuilder=source==='builder';
 W.engineReturn=fromBuilder?'builder':'files';W.returnTab=fromBuilder?'home':'files';
 W.enginesReady=false;W.engines=[];W.engine=null;W.libraryEngine=null;W.caps=null;W.engineResult=null;W.engineMode='list';W.engineMessage='';
 openWorkspace('web-engines',W.returnTab);void loadEngines();
}
function backFromWorkspace(){
 S.sub=null;S.tab=['files','more'].includes(W.returnTab)?W.returnTab:'home';
 W.builderGeneration++;W.updatesGeneration++;
 W.configNodeId=null;W.configDraft=null;W.pendingSocket=null;W.drag=null;
 document.body.classList.remove('aharane-workspace-open');
 renderBase();injectHomeEntry();injectEnginesFolder();injectUpdatesEntry();window.scrollTo(0,0);
}
window.openWebCommandBuilder=openWebCommandBuilder;
window.openWebEngineLibrary=openWebEngineLibrary;

async function loadBuilder(){
 if(W.loading)return;
 const generation=++W.builderGeneration,account=W.account;
 W.loading=true;
 // Read the durable metadata first; this never waits for a server response.
 const restored=await restoreCatalogue(account);
 if(generation!==W.builderGeneration||S.sub!=='web-builder')return;
 if(restored&&!W.draft){W.draft=newDraft(account);W.builderReady=true}
 renderWorkspace();
 const catalogueRequest=refreshCatalogue(account).then(()=>{if(generation===W.builderGeneration&&S.sub==='web-builder')renderWorkspace()});
 try{
  const response=await api('visual-commands?account='+account);
  if(generation!==W.builderGeneration||S.sub!=='web-builder'||W.account!==account)return;
  W.workflows=Array.isArray(response.workflows)?response.workflows:[];
  if(!W.catalogue)W.groups=Array.isArray(response.library)?response.library:[];
  W.customNodes=Array.isArray(response.customNodes)?response.customNodes:[];
  // A background response must not discard edits started against the cached catalogue.
  if(!W.dirty){W.draft=W.workflows[0]?clone(W.workflows[0]):newDraft(account);W.isNew=!W.workflows.length;W.selectedNodeId=W.draft.nodes[0]?.id||null;W.validation=W.draft.validation||null}
  W.message='';W.builderReady=true;
 }catch(error){
  if(generation!==W.builderGeneration||W.account!==account)return;
  W.draft=W.draft||newDraft(account);W.message=error.message;W.messageKind='error';W.builderReady=true;
 }finally{
  await catalogueRequest;
  if(generation===W.builderGeneration){W.loading=false;if(S.sub==='web-builder')renderWorkspace()}
 }
}
function switchBuilderAccount(account){
 if(W.dirty){note('Save your current command before switching accounts.','error');return}
 W.builderGeneration++;W.loading=false;W.account=account;W.workflows=[];W.groups=[];W.customNodes=[];W.catalogue=null;W.catalogueMessage='';W.draft=null;W.builderReady=false;W.isNew=true;W.selectedNodeId=null;W.validation=null;void loadBuilder();
}
function addNode(type){
 if(type==='trigger.message'&&W.account==='private'){note('Private commands are triggered only from the owner self-chat. Message-event triggers are Public only.','error');return}
 const availability=W.catalogue?.availability?.[type];if(availability?.available===false){note(availability.reason||'This capability is unavailable for the selected account.','error');return}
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
 if(definition.deprecated){note('This Library node is deprecated. Existing workflows are preserved; choose a supported node for new work.','error');return}
 if(definition.assetId){node.config.libraryAssetId=definition.assetId;node.config.libraryAssetVersion=definition.version;node.config.librarySchemaVersion=1}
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
 W.draft.nodes.push(node);W.selectedNodeId=node.id;W.pendingSocket=null;markDirty();renderWorkspace();
}
function portMarkup(node,definition,direction){
 const ports=definition?.ports?.[direction]||[];if(!ports.length)return'';
 return '<div class="wb-node-port-list '+(direction==='inputs'?'inputs':'outputs')+'">'+ports.map(port=>{
  const output=direction==='outputs',key=node.id+'|'+port.id+'|'+(output?'out':'in'),pending=W.pendingSocket?.key===key;
  return '<div class="wb-port-row '+(output?'out':'in')+'"><button type="button" class="wb-socket type-'+esc(port.type)+' '+(pending?'pending':'')+'" data-wb-socket data-node="'+esc(node.id)+'" data-socket="'+esc(port.id)+'" data-direction="'+(output?'out':'in')+'" data-type="'+esc(port.type)+'" aria-label="'+(output?'Output ':'Input ')+esc(port.label||port.id)+'"></button><span>'+esc(port.label||port.id)+'</span><small>'+esc(port.type)+'</small></div>';
 }).join('')+'</div>';
}
function renderNode(node,index){
 const definition=def(node.type)||{name:node.type,description:'This saved node type is not in the current library.',category:'Other',ports:{inputs:[],outputs:[]}};
 const errors=(W.validation?.errors||[]).filter(item=>item.nodeId===node.id);
 return '<article class="wb-node-card '+(W.selectedNodeId===node.id?'selected':'')+' accent-'+nodeAccent(node.type,definition.category)+'" data-wb-node="'+esc(node.id)+'" data-wb-open-config="'+esc(node.id)+'" style="left:'+(Number(node.x)||0)+'px;top:'+(Number(node.y)||0)+'px">'+
 '<header class="wb-node-head" data-wb-drag="'+esc(node.id)+'"><span class="wb-node-icon">'+glyph(node.type)+'</span><span class="wb-node-title"><b>'+esc(definition.name||node.type)+'</b><small>'+esc(definition.description||'')+'</small></span><button type="button" class="wb-node-config" data-wb-config="'+esc(node.id)+'" aria-label="Configure '+esc(definition.name||node.type)+'">⋯</button></header>'+
 '<div class="wb-node-code">'+esc(node.type)+((node.config?.engineVersion||node.config?.nodeVersion)?' · v'+esc(node.config.engineVersion||node.config.nodeVersion):'')+'</div><div class="wb-node-ports">'+portMarkup(node,definition,'inputs')+portMarkup(node,definition,'outputs')+'</div>'+
 (errors.length?'<div class="wb-node-warning">'+esc(errors[0].message||'Check this node')+'</div>':'')+
 '<footer class="wb-node-foot"><span>NODE '+String(index+1).padStart(2,'0')+'</span><span>'+esc(definition.category||'Action')+'</span></footer></article>';
}
function libraryMarkup(){
 const categories=['All',...W.groups.map(group=>group.category||group.name).filter(Boolean)];
 const visible=W.groups.map(group=>{
  const name=group.category||group.name;if(W.category!=='All'&&W.category!==name)return'';
  const nodes=(group.nodes||[]).filter(node=>!W.search||String(node.name+' '+node.description+' '+node.type).toLowerCase().includes(W.search.toLowerCase()));
  if(!nodes.length)return'';
  return '<section class="wb-lib-category"><div class="wb-lib-category-title">'+esc(name)+' <small>'+nodes.length+'</small></div><div class="wb-lib-grid">'+nodes.map(node=>'<button type="button" class="wb-lib-node accent-'+nodeAccent(node.type,name)+'" data-wb-add="'+esc(node.type)+'" '+(W.catalogue?.availability?.[node.type]?.available===false?'disabled title="'+esc(W.catalogue.availability[node.type].reason)+'"':'')+'><span class="wb-lib-icon">'+glyph(node.type)+'</span><span><b>'+esc(node.name)+'</b><small>'+esc(W.catalogue?.availability?.[node.type]?.available===false?W.catalogue.availability[node.type].reason:node.description||'')+'</small></span><i>＋</i></button>').join('')+'</div></section>';
 }).join('');
 return '<section class="wb-library-panel"><div class="wb-library-heading"><div><small>AVAILABLE NODES</small><h2>Node library</h2><p>'+W.groups.reduce((sum,group)=>sum+(group.nodes||[]).length,0)+' verified node types</p></div><button type="button" class="wb-text-button" data-wb-manage-engines>My Engines</button></div><label class="wb-search-wrap"><span>⌕</span><input id="wb-search" value="'+esc(W.search)+'" placeholder="Search nodes…" aria-label="Search nodes"></label><div class="wb-category-chips">'+categories.map(category=>'<button type="button" class="'+(W.category===category?'active':'')+'" data-wb-category="'+esc(category)+'">'+esc(category)+'</button>').join('')+'</div><div class="wb-lib-scroll">'+(visible||'<p class="wb-muted">No node types match this search.</p>')+'</div></section>';
}
const NODE_FIELDS={
 'group.updateSubject':[['subject','New group name','text']],
 'group.updateDescription':[['description','New group description','textarea']],
 'group.participantsUpdate':[['action','Action (add/remove/promote/demote)','text'],['participants','Phone numbers, one per line','textarea']],
 'group.settingUpdate':[['setting','Setting (announcement/not_announcement/locked/unlocked)','text']],
 'moderation.blockContact':[['phone','Contact phone number','text']],
 'moderation.unblockContact':[['phone','Contact phone number','text']],
 'profile.updateName':[['name','Profile name','text']],
 'profile.updateStatus':[['status','Profile status','text']],
 'newsletter.create':[['name','Newsletter name','text'],['description','Newsletter description','textarea']],
 'newsletter.follow':[['newsletterJid','Newsletter JID','text']],
 'newsletter.unfollow':[['newsletterJid','Newsletter JID','text']],
 'newsletter.publishText':[['newsletterJid','Newsletter JID','text'],['text','Post text','textarea']],
 'message.sendText':[['text','Message text','textarea']],
 'message.replyText':[['text','Message text','textarea']],
 'message.react':[['emoji','Emoji','text']],
 'message.sendViewOnceText':[['text','View Once text (beta; requires account rollout)','textarea']],
 'media.sendViewOnce':[['kind','Media type','select:kind'],['caption','Caption (optional)','textarea']],
 'media.sendMedia':[['kind','Media type','select:kind'],['caption','Caption (optional)','textarea']],
 'message.editOriginal':[['text','Replacement text','textarea']],
 'message.pinOriginal':[['action','Action (pin/unpin)','text'],['seconds','Duration in seconds','number']],
 'message.keepOriginal':[['action','Action (keep/unkeep)','text']],
 'chat.setDisappearing':[['seconds','Timer seconds','number']],
 'message.sendPoll':[['title','Poll question','text'],['options','Options, one per line','textarea'],['selectableCount','Selectable answers (1–12)','number']],
 'message.sendLocation':[['latitude','Latitude (-90 to 90)','number'],['longitude','Longitude (-180 to 180)','number'],['name','Location label','text']],
 'contact.sendCard':[['name','Contact display name','text'],['phone','Phone number','text']],
 'message.sendButtons':[['text','Message text','textarea'],['buttons','One per line: Label|id','textarea']],
 'condition.equals':[['left','Left value','text'],['right','Right value','text']],
 'condition.contains':[['text','Text to inspect','text'],['search','Contains','text']],
 'variable.set':[['key','Variable name','text'],['value','Value','textarea']],
 'variable.get':[['key','Variable name','text']],
 'counter.increment':[['key','Counter name','text']],
 'flow.delay':[['milliseconds','Wait duration (0–10000 ms)','number']],
 'flow.repeat':[['count','Repeat count (1–10)','number']],
 'media.sendImage':[['caption','Image caption (optional)','textarea']],
 'media.sendImages':[['caption','Image caption (optional)','textarea'],['limit','Maximum messages (1–20)','number']],
 'value.toList':[['separator','List separator (default comma)','text']]
};
function configField(key,label,type,value,options){
 const id='wb-config-'+key,attributes='data-wb-config-field="'+esc(key)+'" data-type="'+type+'"',val=value??'';
 if(type==='boolean')return '<label class="wb-config-field toggle"><span>'+esc(label)+'</span><input type="checkbox" '+attributes+' '+(String(val)==='true'?'checked':'')+'></label>';
 if(type==='number')return '<label class="wb-config-field"><span>'+esc(label)+'</span><input type="number" id="'+id+'" '+attributes+' value="'+esc(val)+'"></label>';
 if(type==='select'||type.startsWith('select:')){
  options=options||(type==='select:kind'?['image','video','audio','document','sticker']:[]);
  return '<label class="wb-config-field"><span>'+esc(label)+'</span><select id="'+id+'" '+attributes+'>'+options.map(option=>'<option value="'+esc(option)+'" '+(val===option?'selected':'')+'>'+esc(option)+'</option>').join('')+'</select></label>';
 }
 if(type==='unsupported')return '<p class="wb-config-note">'+esc(label)+' uses a control this app does not support. Its saved value is preserved.</p>';
 if(type==='json'||type==='list')return '<label class="wb-config-field"><span>'+esc(label)+(type==='list'?' (JSON array)':' (JSON)')+'</span><textarea rows="3" '+attributes+'>'+esc(typeof val==='string'?val:JSON.stringify(val))+'</textarea></label>';
 if(type==='secret-reference')return '<label class="wb-config-field"><span>'+esc(label)+' (stored secret reference only)</span><input type="text" autocomplete="off" '+attributes+' value="'+esc(val)+'" placeholder="Secret reference ID"></label>';
 if(type==='textarea')return '<label class="wb-config-field"><span>'+esc(label)+'</span><textarea id="'+id+'" rows="3" '+attributes+'>'+esc(val)+'</textarea></label>';
 return '<label class="wb-config-field"><span>'+esc(label)+'</span><input type="text" id="'+id+'" '+attributes+' value="'+esc(val)+'"></label>';
}
function configDialogMarkup(){
 const node=W.draft?.nodes.find(item=>item.id===W.configNodeId);if(!node)return'';
 const definition=def(node.type)||{name:node.type,description:'Saved node definition unavailable.',category:'Node',ports:{inputs:[],outputs:[]}};
 const config=W.configDraft||clone(node.config||{});let fields='';
 const add=(key,label,type='text',options)=>{fields+=configField(key,label,type,config[key]??'',options)};
 const published=definition.configurationFields;
 if(Array.isArray(published)&&published.length){published.forEach(field=>{const controls={text:'text',multiline:'textarea',number:'number',boolean:'boolean',select:'select',list:'list',json:'json',media:'text','secret-reference':'secret-reference'};add(field.id,field.label+(field.required?' *':''),controls[field.control]||'unsupported',field.options)})}
 else
 if(node.type==='trigger.command'){add('command','Command name');add('aliases','Aliases, comma-separated or one per line','textarea');add('maxMessagesPerRun','Maximum messages per execution (1–500)','number')}
 else if(node.type==='trigger.message')add('maxMessagesPerRun','Maximum messages per execution (1–500)','number');
 else{
  (NODE_FIELDS[node.type]||[]).forEach(([key,label,type])=>add(key,label,type));
  if(node.type.startsWith('custom.')||node.type.startsWith('engine.'))(definition.ports?.inputs||[]).filter(port=>port.type!=='exec').forEach(port=>add(port.id,port.label+' ('+port.type+')',port.type==='number'?'number':port.type==='list'?'textarea':'text'));
 }
 let extra='';
 if(node.type==='trigger.command'||node.type==='trigger.message'){
  const options=['direct','groups','both'].filter(value=>W.account==='public'||value==='direct'),scope=config.chatScope||'direct';
  extra='<div class="wb-config-section"><h3>Chat scope</h3><div class="wb-scope-options">'+options.map(value=>'<button type="button" class="'+(scope===value?'active':'')+'" data-wb-scope="'+value+'">'+({direct:'Direct',groups:'Groups',both:'Both'}[value])+'</button>').join('')+'</div><p class="wb-config-note">'+(W.account==='private'?'Private commands stay in the owner self-chat.':'Public group execution remains subject to the existing group authorization rules.')+'</p></div>';
 }
 if(node.type==='trigger.command')extra+='<div class="wb-config-section">'+[['requireQuoted','Require a quoted message'],['requireReply','Only accept replies']].map(([key,label])=>'<label class="wb-config-field toggle"><span>'+label+'</span><input type="checkbox" data-wb-config-field="'+key+'" data-type="boolean" '+(String(config[key])==='true'?'checked':'')+'></label>').join('')+'</div>';
 if(Array.isArray(published)&&published.length){
  const fieldIds=new Set(published.map(field=>field.id));
  (NODE_FIELDS[node.type]||[]).filter(([id])=>!fieldIds.has(id)).forEach(([key,label,type])=>add(key,label,type));
  if(node.type==='trigger.command'&&!fieldIds.has('aliases'))add('aliases','Aliases, comma-separated or one per line','textarea');
 }
 const edges=W.draft.edges.filter(edge=>edge.from===node.id||edge.to===node.id);
 return '<div class="wb-modal-scrim" data-wb-modal-close><section class="wb-config-dialog" role="dialog" aria-modal="true" aria-labelledby="wb-config-title"><header><div class="wb-config-icon accent-'+nodeAccent(node.type,definition.category)+'">'+glyph(node.type)+'</div><div class="wb-config-heading"><small>'+esc(definition.category||'NODE')+'</small><h2 id="wb-config-title">'+esc(definition.name||node.type)+'</h2><p>'+esc(definition.description||'')+'</p></div><button type="button" data-wb-cancel-config aria-label="Close">×</button></header><div class="wb-config-meta"><code>'+esc(node.type)+'</code><span>'+(definition.ports?.inputs||[]).length+' inputs · '+(definition.ports?.outputs||[]).length+' outputs</span></div><div class="wb-config-body"><h3>Settings</h3>'+(fields||'<div class="wb-config-note">This node uses connected typed sockets. Connect compatible outputs and inputs on the canvas.</div>')+extra+'<section><h3>Connections <small>'+edges.length+'</small></h3>'+(edges.length?edges.map(edge=>'<div class="wb-config-edge"><span>'+esc(edge.from===node.id?'Output '+edge.fromSocket+' → '+edge.toSocket:'Input '+edge.toSocket+' ← '+edge.fromSocket)+'</span><button type="button" data-wb-remove-edge="'+esc(edge.id)+'">Remove</button></div>').join(''):'<p class="wb-config-note">Tap an output socket, then a compatible input socket on another node to connect them.</p>')+'</section></div><footer><button type="button" class="wb-action danger" data-wb-delete-node>Delete node</button><button type="button" class="wb-action secondary" data-wb-disconnect>Disconnect</button><span></span><button type="button" class="wb-action secondary" data-wb-cancel-config>Cancel</button><button type="button" class="wb-action primary" data-wb-apply-config>Apply changes</button></footer></section></div>';
}
function renderBuilderPage(){
 const workflow=W.draft||newDraft(),nodes=workflow.nodes||[],edges=workflow.edges||[];
 const saved=W.workflows.map(item=>'<option value="'+esc(item.id)+'" '+(!W.isNew&&item.id===workflow.id?'selected':'')+'>'+esc(item.name||item.id)+(item.enabled?' · Active':' · Draft')+'</option>').join('');
 const status=W.message?'<div class="wb-inline-message '+(W.messageKind==='error'?'error':W.messageKind==='success'?'success':'')+'">'+esc(W.message)+'</div>':W.validation?'<div class="wb-inline-message '+(W.validation.valid?'success':'error')+'">'+(W.validation.valid?'Validation passed':'Validation needs attention')+' · '+(W.validation.summary?.errors||0)+' errors · '+(W.validation.summary?.warnings||0)+' warnings</div>':'';
 const issues=[...(W.validation?.errors||[]),...(W.validation?.warnings||[])];
 return '<main class="wb-workspace wb-command-screen"><header class="wb-topbar"><button type="button" class="wb-back" data-wb-back><span>‹</span> Home</button><div class="wb-brand"><small>COMMAND STUDIO</small><h1>Visual command builder</h1></div><div class="wb-top-actions"><label class="wb-account-switch"><span>ACCOUNT</span><select id="wb-account"><option value="private" '+(W.account==='private'?'selected':'')+'>Private</option><option value="public" '+(W.account==='public'?'selected':'')+'>Public</option></select></label><select id="wb-saved" class="wb-saved-select" aria-label="Saved commands"><option value="">Saved commands…</option>'+saved+'</select><button type="button" class="wb-action secondary" data-wb-new>New</button><button type="button" class="wb-action secondary" data-wb-manage-engines>My Engines</button><button type="button" class="wb-action secondary" data-wb-test '+(W.isNew?'disabled':'')+'>Test</button><button type="button" class="wb-action primary" data-wb-save>'+(W.busy?'Saving…':'Save')+'</button></div></header>'+
 '<div class="wb-workflow-strip"><div><span class="wb-live-dot"></span><span>'+(W.account==='private'?'Private self-chat':'Public WhatsApp')+'</span><span class="wb-dot-sep">·</span><span>'+nodes.length+' nodes</span><span class="wb-dot-sep">·</span><span>'+edges.length+' connections</span><span class="wb-dot-sep">·</span><span>'+(W.dirty?'Unsaved changes':'Saved')+'</span></div><label class="wb-workflow-name"><span>COMMAND NAME</span><input id="wb-name" value="'+esc(workflow.name)+'" maxlength="80" placeholder="Name this command"></label><label class="wb-enabled"><input id="wb-enabled" type="checkbox" '+(workflow.enabled?'checked':'')+'><span>Enabled</span></label></div>'+catalogueStatusMarkup()+status+
 '<div class="wb-builder-layout"><section class="wb-canvas-section"><div class="wb-section-toolbar"><div><small>WORKSPACE</small><b>Build your flow</b></div><span class="wb-hint">Drag nodes · tap sockets to connect · tap a node to configure</span><div class="wb-canvas-tools"><button type="button" data-wb-fit>Fit</button><button type="button" data-wb-zoom="-" title="Zoom out">−</button><span id="wb-zoom-label">'+Math.round(W.zoom*100)+'%</span><button type="button" data-wb-zoom="+" title="Zoom in">＋</button></div></div>'+
 '<div class="wb-viewport" id="wb-viewport"><div class="wb-world-frame" id="wb-world-frame"><div class="wb-world" id="wb-world"><svg class="wb-wires" id="wb-wires" viewBox="0 0 2400 1800" preserveAspectRatio="none"></svg>'+(nodes.length?nodes.map(renderNode).join(''):'<div class="wb-canvas-empty"><span>⌘</span><b>Your command starts here</b><p>Add a trigger from the Node Library, then connect it to actions. Select a node to configure it.</p></div>')+'</div></div><div class="wb-canvas-help">Pan around the canvas · drag a node to arrange your command</div></div>'+
 (W.pendingSocket?'<div class="wb-connect-banner">Choose a compatible '+(W.pendingSocket.direction==='out'?'input':'output')+' socket to finish this connection. <button type="button" data-wb-cancel-connect>Cancel</button></div>':'')+'</section><div class="wb-pane-splitter" data-wb-resize role="separator" aria-orientation="horizontal" aria-label="Resize workspace and node library" tabindex="0"><span></span></div>'+libraryMarkup()+'</div>'+
 (issues.length?'<section class="wb-validation-panel"><b>Validation</b>'+issues.map(item=>'<div class="wb-validation-row"><span class="'+(item.severity==='warning'?'warn':'error')+'">'+esc(item.severity||'error')+'</span><div>'+esc(item.message||'')+'<small>'+esc(item.fix||'')+'</small></div></div>').join('')+'</section>':'')+
 (W.testResult?'<section class="wb-test-result"><b>Latest safe test</b><pre>'+esc(JSON.stringify(W.testResult,null,2))+'</pre></section>':'')+(W.configNodeId?configDialogMarkup():'')+'</main>';
}
function applyPaneSplit(){
 const canvas=document.querySelector('.wb-canvas-section'),library=document.querySelector('.wb-library-panel');
 if(!canvas||!library)return;
 const fraction=Math.min(.72,Math.max(.28,Number(W.workspaceFraction)||.52));
 canvas.style.flex=fraction+' 1 0px';
 library.style.flex=(1-fraction)+' 1 0px';
}
function updateZoom(){
 const frame=document.getElementById('wb-world-frame'),world=document.getElementById('wb-world'),label=document.getElementById('wb-zoom-label');
 if(frame){frame.style.width=(2400*W.zoom)+'px';frame.style.height=(1800*W.zoom)+'px'}
 if(world)world.style.transform='scale('+W.zoom+')';
 if(label)label.textContent=Math.round(W.zoom*100)+'%';
}
function drawWires(){
 const world=document.getElementById('wb-world'),svg=document.getElementById('wb-wires');if(!world||!svg)return;
 const rect=world.getBoundingClientRect(),paths=[];
 (W.draft?.edges||[]).forEach(edge=>{
  const from=document.querySelector('[data-wb-socket][data-node="'+CSS.escape(edge.from)+'"][data-socket="'+CSS.escape(edge.fromSocket)+'"][data-direction="out"]');
  const to=document.querySelector('[data-wb-socket][data-node="'+CSS.escape(edge.to)+'"][data-socket="'+CSS.escape(edge.toSocket)+'"][data-direction="in"]');
  if(!from||!to)return;
  const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
  const x1=(a.left+a.width/2-rect.left)/W.zoom,y1=(a.top+a.height/2-rect.top)/W.zoom,x2=(b.left+b.width/2-rect.left)/W.zoom,y2=(b.top+b.height/2-rect.top)/W.zoom;
  const bend=Math.max(38,Math.abs(x2-x1)*.48);
  const color=edge.fromSocket==='yes'?'#27855e':edge.fromSocket==='no'?'#c14e54':from.dataset.type==='string'?'#3f78b9':from.dataset.type==='number'?'#a47a35':from.dataset.type==='boolean'?'#9868a5':from.dataset.type==='message'?'#4a8992':'#64877a';
  paths.push('<path d="M'+x1+' '+y1+' C'+(x1+bend)+' '+y1+' '+(x2-bend)+' '+y2+' '+x2+' '+y2+'" stroke="'+color+'" stroke-width="2.5" fill="none" stroke-linecap="round"/><circle cx="'+x2+'" cy="'+y2+'" r="4" fill="'+color+'"/>');
 });
 svg.innerHTML=paths.join('');
}
function fitCanvas(){
 const viewport=document.getElementById('wb-viewport');if(!viewport||!W.draft?.nodes?.length)return;
 const minX=Math.min(...W.draft.nodes.map(node=>Number(node.x)||0)),minY=Math.min(...W.draft.nodes.map(node=>Number(node.y)||0));
 const maxX=Math.max(...W.draft.nodes.map(node=>(Number(node.x)||0)+270)),maxY=Math.max(...W.draft.nodes.map(node=>(Number(node.y)||0)+190));
 W.zoom=Math.min(1.25,Math.max(.28,Math.min((viewport.clientWidth-100)/(maxX-minX+180),(viewport.clientHeight-90)/(maxY-minY+140))));
 updateZoom();requestAnimationFrame(()=>{viewport.scrollLeft=Math.max(0,minX*W.zoom-60);viewport.scrollTop=Math.max(0,minY*W.zoom-50);drawWires()});
}
function renderWorkspace(){
 nav();if(typeof pill==='function')pill();
 const view=document.getElementById('view');if(!view)return;
 document.body.classList.add('aharane-workspace-open');view.className='pg wb-view';
 if(S.sub==='web-builder'){
  view.innerHTML=W.draft?renderBuilderPage():'<main class="wb-workspace"><div class="wb-topbar"><button class="wb-back" data-wb-back>‹ Home</button><h1>Visual command builder</h1></div><div class="wb-loading">Loading your command library…</div></main>';
  bindBuilder();if(W.draft){applyPaneSplit();updateZoom();requestAnimationFrame(drawWires)}if(!W.builderReady&&!W.loading)void loadBuilder();
 }else if(S.sub==='web-updates'){
  view.innerHTML=renderUpdatesPage();bindUpdatesPage();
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
 for(const field of def(node.type)?.configurationFields||[]){
  const value=config[field.id];
  if(field.required&&(value==null||value==='')){note(field.label+' is required.','error');return}
  if(['json','list'].includes(field.control)&&typeof value==='string'&&value!==''){try{config[field.id]=JSON.parse(value)}catch{note(field.label+' must contain valid JSON.','error');return}}
  if(field.control==='list'&&config[field.id]!=null&&!Array.isArray(config[field.id])){note(field.label+' must contain a JSON array.','error');return}
  if(field.control==='select'&&value!=null&&!(field.options||[]).includes(value)){note('Choose an available option for '+field.label+'.','error');return}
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
 view.onclick=async event=>{
  const button=event.target.closest('[data-wb-back],[data-wb-save],[data-wb-test],[data-wb-add],[data-wb-category],[data-wb-manage-engines],[data-wb-config],[data-wb-open-config],[data-wb-apply-config],[data-wb-cancel-config],[data-wb-delete-node],[data-wb-disconnect],[data-wb-remove-edge],[data-wb-modal-close],[data-wb-socket],[data-wb-new],[data-wb-fit],[data-wb-zoom],[data-wb-cancel-connect],[data-wb-scope]');
  if(!button)return;
  if(button.hasAttribute('data-wb-back')){backFromWorkspace();return}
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
  if(button.hasAttribute('data-wb-new')){if(W.dirty&&!confirm('Discard unsaved command changes and create a new command?'))return;W.draft=newDraft(W.account);W.isNew=true;W.dirty=false;W.validation=null;W.testResult=null;W.selectedNodeId=null;W.message='';renderWorkspace();return}
  if(button.hasAttribute('data-wb-fit')){fitCanvas();return}
  if(button.dataset.wbZoom){W.zoom=Math.min(1.5,Math.max(.28,W.zoom+(button.dataset.wbZoom==='+'?.1:-.1)));updateZoom();requestAnimationFrame(drawWires);return}
  if(button.hasAttribute('data-wb-cancel-connect')){W.pendingSocket=null;renderWorkspace();return}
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
  const handle=event.target.closest('[data-wb-drag]');if(!handle||event.target.closest('button'))return;
  const id=handle.dataset.wbDrag,node=W.draft?.nodes.find(item=>item.id===id);if(!node)return;
  W.drag={nodeId:id,startX:event.clientX,startY:event.clientY,startNodeX:Number(node.x)||0,startNodeY:Number(node.y)||0,moved:false};
  try{handle.setPointerCapture(event.pointerId)}catch{}event.preventDefault();
 };
 view.onpointermove=event=>{
  if(W.resizing){
   const layout=view.querySelector('.wb-builder-layout'),rect=layout?.getBoundingClientRect();
   if(rect&&rect.height>0){W.workspaceFraction=Math.min(.72,Math.max(.28,(event.clientY-rect.top)/rect.height));applyPaneSplit();requestAnimationFrame(drawWires)}
   return;
  }
  if(!W.drag)return;const node=W.draft?.nodes.find(item=>item.id===W.drag.nodeId);if(!node)return;
  const dx=(event.clientX-W.drag.startX)/W.zoom,dy=(event.clientY-W.drag.startY)/W.zoom;
  if(Math.abs(dx)+Math.abs(dy)>3)W.drag.moved=true;
  node.x=Math.max(8,Math.round(W.drag.startNodeX+dx));node.y=Math.max(8,Math.round(W.drag.startNodeY+dy));
  const card=view.querySelector('[data-wb-node="'+CSS.escape(node.id)+'"]');if(card){card.style.left=node.x+'px';card.style.top=node.y+'px'}drawWires();
 };
 view.onpointerup=()=>{if(W.resizing){W.resizing=null;return}if(W.drag){if(W.drag.moved)markDirty();W.drag=null}};
 view.onpointercancel=()=>{if(W.resizing){W.resizing=null;return}if(W.drag){markDirty();W.drag=null}};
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
function renderEngineHeader(){
 return '<header class="wb-topbar"><button type="button" class="wb-back" data-engine-back><span>‹</span> '+(W.engineReturn==='builder'?'Command Builder':'Files')+'</button><div class="wb-brand"><small>REUSABLE CAPABILITIES</small><h1>Engine library</h1></div><div class="wb-top-actions"><button type="button" class="wb-action secondary" data-engine-refresh>Refresh</button><button type="button" class="wb-action primary" data-engine-new>＋ Create Engine</button></div></header>';
}
function renderEngineList(){
 const rows=W.engines.filter(item=>!W.engineSearch||String(item.name+' '+item.id).toLowerCase().includes(W.engineSearch.toLowerCase()));
 return renderEngineHeader()+catalogueStatusMarkup()+renderPublishedEngines()+'<div class="wb-engine-intro"><h2>My Engines</h2><p>Reusable JavaScript capabilities for your commands. Engines run in Aharane’s restricted server-side runtime; the browser never evaluates Engine source.</p></div>'+(W.engineMessage?'<div class="wb-inline-message error">'+esc(W.engineMessage)+'</div>':'')+
 '<div class="wb-engine-list-toolbar"><label class="wb-search-wrap"><span>⌕</span><input id="wb-engine-search" value="'+esc(W.engineSearch)+'" placeholder="Search Engines"></label><span>'+W.engines.length+' saved</span></div>'+
 (rows.length?'<div class="wb-engine-list">'+rows.map(engine=>'<button type="button" class="wb-engine-row" data-engine-open="'+esc(engine.id)+'"><span class="wb-engine-icon">E</span><span class="wb-engine-name"><b>'+esc(engine.name)+'</b><small>'+esc(engine.id)+' · v'+esc(engine.version)+' · '+(engine.inputs||[]).length+' inputs / '+(engine.outputs||[]).length+' outputs</small><small>'+esc(engine.description||'')+'</small></span><span>›</span></button>').join('')+'</div>':'<div class="wb-empty-state"><span>⌘</span><b>No Engines yet</b><p>Create a reusable Engine, define its inputs and outputs, then use it from the Command Builder.</p><button class="wb-action primary" data-engine-new>Create your first Engine</button></div>');
}

function renderPublishedEngines(){
 const engines=(W.catalogue?.assets||[]).filter(item=>item.kind==='engine'&&item.accountScopes.includes(W.account));
 return '<section class="wb-engine-intro"><h2>Server Library</h2><p>Reviewed Engine capabilities and their Builder Nodes share one verified catalogue. Definitions contain metadata; execution stays on the server.</p></section>'+(engines.length?'<div class="wb-engine-list">'+engines.map(engine=>'<button type="button" class="wb-engine-row" data-library-engine="'+esc(engine.id)+'"><span class="wb-engine-icon">E</span><span class="wb-engine-name"><b>'+esc(engine.name)+'</b><small>Engine · '+esc(engine.version)+' · '+engine.operations.length+' operations</small><small>'+esc(engine.description)+'</small></span><span>›</span></button>').join('')+'</div>':'<p class="wb-muted">No verified server catalogue is cached. Refresh to check the authenticated Library service.</p>');
}
function renderPublishedEngineDetail(){
 const engine=W.libraryEngine;if(!engine)return renderEngineHeader();
 const nodes=(W.catalogue?.assets||[]).filter(item=>item.kind==='node'&&item.engineId===engine.id);
 return renderEngineHeader()+catalogueStatusMarkup()+'<section class="wb-engine-detail"><h2>'+esc(engine.name)+'</h2><p>Engine · '+esc(engine.version)+'</p><p>'+esc(engine.description)+'</p><h3>Operations</h3>'+engine.operations.map(op=>'<section class="card" style="padding:14px;margin:12px 0"><b>'+esc(op.id)+'</b><p class="d" style="white-space:normal">Inputs: '+esc(op.inputs.map(port=>port.label+' ('+port.type+')').join(', ')||'None')+'</p><p class="d" style="white-space:normal">Outputs: '+esc(op.outputs.map(port=>port.label+' ('+port.type+')').join(', ')||'None')+'</p><p class="d" style="white-space:normal">Builder Nodes: '+esc(nodes.filter(node=>node.operationId===op.id).map(node=>node.name).join(', ')||'No visual node')+'</p></section>').join('')+'<p class="wb-engine-safety">Choose these Nodes from the Command Builder. Account permissions and runtime capabilities are enforced by the server.</p><button type="button" class="wb-action secondary" data-engine-list>Back to Library</button></section>';
}

function renderEngineEditor(){
 return '<section class="wb-engine-editor"><div class="wb-engine-editor-heading"><div><small>ENGINE MANIFEST</small><h2>'+(W.editingId?'Edit Engine':'Create Engine')+'</h2><p>Define the contract first. Source executes only inside the isolated server sandbox.</p></div><button class="wb-action secondary" data-engine-cancel>Cancel</button></div>'+
 '<div class="wb-engine-form-grid"><label class="wb-config-field"><span>Engine name</span><input id="we-name" value="'+esc(W.editorName)+'" maxlength="80" placeholder="Text transformer"></label><label class="wb-config-field"><span>Engine ID</span><input id="we-id" value="'+esc(W.editorId)+'" maxlength="48" '+(W.editingId?'disabled':'')+' placeholder="text_transform"></label><label class="wb-config-field"><span>Version</span><input id="we-version" inputmode="numeric" value="'+esc(W.editorVersion)+'"></label><label class="wb-config-field"><span>Inputs · id:type</span><input id="we-inputs" value="'+esc(W.editorInputs)+'" placeholder="query:string"></label><label class="wb-config-field"><span>Outputs · id:type</span><input id="we-outputs" value="'+esc(W.editorOutputs)+'" placeholder="results:list"></label><label class="wb-config-field"><span>Approved HTTPS hosts</span><input id="we-hosts" value="'+esc(W.editorHosts)+'" placeholder="api.example.com"></label></div>'+
 '<label class="wb-config-field wb-code-field"><span>Engine source · export async function run(inputs)</span><textarea id="we-code" spellcheck="false" rows="16">'+esc(W.editorCode)+'</textarea></label><div class="wb-engine-safety">External requests require explicit HTTPS host approval. Filesystem, process, shell and WhatsApp access are never granted to Engine code.</div>'+
 '<div class="wb-engine-editor-actions"><button type="button" class="wb-action secondary" data-engine-cancel>Cancel</button><button type="button" class="wb-action primary" data-engine-save '+(W.engineBusy?'disabled':'')+'>'+(W.engineBusy?'Saving…':'Save Engine')+'</button></div></section>';
}
function renderEngineDetail(){
 const engine=W.engine,manifest=engine.manifest||engine;
 return '<section class="wb-engine-detail"><div class="wb-engine-detail-head"><div><small>ENGINE DETAILS</small><h2>'+esc(manifest.name)+'</h2><p>'+esc(manifest.id)+' · version '+esc(manifest.version)+' · revision '+esc(engine.revision||1)+'</p></div><div><button class="wb-action secondary" data-engine-edit>Edit</button> <button class="wb-action danger" data-engine-delete>Delete</button></div></div><p>'+esc(manifest.description||'Reusable capability executed by the server-side sandbox.')+'</p>'+
 '<div class="wb-engine-ports"><section><b>Inputs</b>'+(manifest.inputs||[]).map(port=>'<span>'+esc(port.id)+' · '+esc(port.type)+(port.required===false?' · optional':' · required')+'</span>').join('')+'</section><section><b>Outputs</b>'+(manifest.outputs||[]).map(port=>'<span>'+esc(port.id)+' · '+esc(port.type)+'</span>').join('')+'</section></div>'+
 '<h3>Sandbox capabilities</h3><pre class="wb-json">'+esc(JSON.stringify(W.caps?.capabilities||{permissions:manifest.permissions||[],allowedHosts:manifest.allowedHosts||[]},null,2))+'</pre>'+
 (W.caps?.diagnostics?.findings?.length?'<h3>Static diagnostics</h3>'+W.caps.diagnostics.findings.map(item=>'<div class="wb-config-note">'+esc(item.severity+' · '+item.message)+'</div>').join(''):'')+
 '<label class="wb-config-field"><span>Safe test inputs (JSON)</span><textarea id="wb-engine-inputs" rows="4">'+esc(W.engineTestInputs||'{}')+'</textarea></label><div class="wb-engine-detail-actions"><button class="wb-action primary" data-engine-run>Run saved revision in sandbox</button><button class="wb-action secondary" data-engine-list>Back to library</button></div>'+
 (W.engineResult?'<h3>Latest safe test result</h3><pre class="wb-json">'+esc(JSON.stringify(W.engineResult,null,2))+'</pre>':'')+'<p class="wb-engine-safety">Tests run a saved immutable Engine revision. Source is never evaluated in this browser.</p></section>';
}
function renderEnginePage(){if(W.engineMode==='library-detail')return renderPublishedEngineDetail();if(W.engineMode==='list')return renderEngineList();if(W.engineMode==='editor')return renderEngineHeader()+renderEngineEditor();return renderEngineHeader()+(W.engine?renderEngineDetail():'<div class="wb-loading">'+esc(W.engineMessage||'Loading Engine details…')+'</div>')}
async function loadEngines(){
 if(W.engineBusy)return;W.engineBusy=true;const account=W.account;
 await restoreCatalogue(account);
 if(S.sub==='web-engines')renderWorkspace();
 const catalogueRequest=refreshCatalogue(account);
 try{const result=await api('engines');if(W.account===account){W.engines=Array.isArray(result.engines)?result.engines:[];W.enginesReady=true;W.engineMessage=''}}
 catch(error){W.enginesReady=true;W.engineMessage=error.message}
 finally{await catalogueRequest;W.engineBusy=false;if(S.sub==='web-engines')renderWorkspace()}
}
async function openEngine(id){
 W.engineMode='detail';W.engine=null;W.caps=null;W.engineResult=null;W.engineMessage='';renderWorkspace();
 try{const result=await api('engines/'+encodeURIComponent(id));W.engine=result.engine;W.caps=await api('engines/'+encodeURIComponent(id)+'/capabilities');const manifest=W.engine.manifest||W.engine;W.engineTestInputs=JSON.stringify(Object.fromEntries((manifest.inputs||[]).map(port=>[port.id,port.type==='number'?0:port.type==='boolean'?false:port.type==='list'?[]:'sample'])),null,2)}
 catch(error){W.engineMessage=error.message}
 renderWorkspace();
}
function newEngine(){
 W.editingId=null;W.engineMode='editor';W.engine=null;W.editorName='';W.editorId='';W.editorVersion='1';W.editorInputs='query:string';W.editorOutputs='results:list';W.editorHosts='';
 W.editorCode='export async function run(inputs) {\n  return { results: [inputs.query] }\n}';renderWorkspace();
}
function editEngine(){
 if(!W.engine)return;const engine=W.engine,manifest=engine.manifest||engine;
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
  W.caps=await api('engines/'+encodeURIComponent(id)+'/capabilities');notify('Engine saved');
 }catch(error){W.engineMessage=error.message}
 finally{W.engineBusy=false;renderWorkspace()}
}
async function deleteEngine(){
 if(!W.engine)return;const id=(W.engine.manifest||W.engine).id;
 if(!confirm('Delete Engine "'+id+'"? Existing workflows may prevent deletion.'))return;
 try{await api('engines/'+encodeURIComponent(id),{method:'DELETE',body:{confirm:true}});W.engine=null;W.caps=null;W.engineResult=null;W.engineMode='list';W.engines=await api('engines').then(response=>response.engines||[]);W.engineMessage='Engine deleted.'}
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
  const button=event.target.closest('[data-engine-back],[data-engine-list],[data-engine-refresh],[data-engine-new],[data-engine-open],[data-engine-edit],[data-engine-cancel],[data-engine-save],[data-engine-delete],[data-engine-run],[data-library-engine]');
  if(!button)return;
  if(button.dataset.libraryEngine){W.libraryEngine=W.catalogue?.assets.find(item=>item.kind==='engine'&&item.id===button.dataset.libraryEngine);W.engineMode='library-detail';renderWorkspace();return}
  if(button.hasAttribute('data-engine-back')){if(W.engineReturn==='builder'){S.sub='web-builder';renderWorkspace()}else backFromWorkspace();return}
  if(button.hasAttribute('data-engine-list')){W.engineMode='list';W.engine=null;W.caps=null;W.engineResult=null;renderWorkspace();return}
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

const updateStorageKey='aharane-updates-v1:'+location.origin;
let updatePoll=null;
function openWebUpdates(){
 W.returnTab='more';W.updatesError='';
 try{const cached=JSON.parse(localStorage.getItem(updateStorageKey)||'null');if(cached?.schemaVersion===1)W.updates=cached}catch{}
 openWorkspace('web-updates','more');void loadUpdates(false);
}
function updateRow(title,body){
 return '<section class="card" style="padding:18px;margin-top:14px"><h2 style="margin-top:0">'+esc(title)+'</h2>'+body+'</section>';
}
function detail(label,value){return '<p class="d" style="white-space:normal"><b>'+esc(label)+':</b> '+esc(value==null?'Not available':value)+'</p>'}
function renderUpdatesPage(){
 const status=W.updates,runtime=status?.runtime,android=status?.android,operation=status?.operation;
 const busy=W.updatesBusy;
 let library=detail('Cached catalogue',W.catalogue?.envelope.catalogueVersion||null)+detail('Server catalogue',status?.library?.currentVersion)+detail('Sync',W.catalogueMessage||status?.library?.status||'Not checked');
 let server=detail('Running version',runtime?.currentVersion)+detail('Latest approved version',runtime?.latestVersion)+detail('Status',runtime?.reason||runtime?.status||'Not checked')+(runtime?.releaseNotes?'<p>'+esc(runtime.releaseNotes)+'</p>':'');
 if(runtime?.available&&runtime?.canApply)server+='<button type="button" class="wb-action primary" data-update-runtime '+(busy?'disabled':'')+'>Update now to '+esc(runtime.latestVersion)+'</button><p class="d">The backend may restart and WhatsApp sessions may briefly reconnect.</p>';
 else if(runtime?.available)server+='<p class="d">This account cannot apply this server update.</p>';
 let apk=detail('Package',android?.packageId||'com.aharane.studio')+detail('Latest approved version',android?.latestVersion)+detail('Version code',android?.versionCode)+detail('Status',android?.status||'Not checked');
 if(android?.downloadBytes)apk+=detail('Download',Math.ceil(android.downloadBytes/1024/1024)+' MB');
 if(android?.releaseNotes)apk+='<p>'+esc(android.releaseNotes)+'</p>';
 apk+='<p class="d" style="white-space:normal">Open Updates in the Android app to check the installed version, validate the package and signing certificate, and approve installation in Android.</p>';
 const operationMarkup=operation?updateRow('Last runtime operation',detail('Operation',operation.id)+detail('State',operation.status)+detail('Target',operation.targetVersion)+detail('Updated',operation.updatedAt)+(operation.error?'<p role="alert">'+esc(operation.error)+'</p>':'')):'';
 return '<main class="wb-workspace wb-engine-screen"><header class="wb-topbar"><button type="button" class="wb-back" data-updates-back>‹ More</button><div class="wb-brand"><small>SETTINGS</small><h1>Updates</h1></div><button type="button" class="wb-action primary" data-check-updates '+(busy?'disabled':'')+'>'+(busy?'Checking…':'Check for updates')+'</button></header><p>Check Library definitions, the Aharane server runtime and the Android application separately.</p><p class="d" role="status">'+(busy?'Contacting the authenticated update service…':status?.checkedAt?'Last server check: '+esc(new Date(status.checkedAt).toLocaleString()):'No successful update check yet.')+'</p>'+(W.updatesError?'<div class="wb-inline-message error" role="alert">'+esc(W.updatesError)+' Cached information remains available; use Check for updates to retry.</div>':'')+updateRow('Library updates',library)+updateRow('Aharane server runtime',server)+updateRow('Android app',apk)+operationMarkup+'</main>';
}
async function loadUpdates(check){
 if(W.updatesBusy)return;W.updatesBusy=true;const generation=W.updatesGeneration;
 if(S.sub==='web-updates')renderWorkspace();
 try{
  const response=await api(check?'updates/check':'updates/status',check?{method:'POST',body:{}}:undefined);
  if(response.schemaVersion!==1||!response.runtime||!response.android||!response.library)throw new Error('Unsupported update status response.');
  W.updates=response;W.updatesError='';
  if(response.operation?.requestId&&response.operation.releaseId)W.updatesRequestId={releaseId:response.operation.releaseId,id:response.operation.requestId};
  try{localStorage.setItem(updateStorageKey,JSON.stringify(response))}catch{}
  if(check){await refreshCatalogue(W.account)}
  else{await restoreCatalogue(W.account);void refreshCatalogue(W.account).then(()=>{if(S.sub==='web-updates')renderWorkspace()})}
 }catch(error){W.updatesError=error.message}
 finally{
  W.updatesBusy=false;if(generation===W.updatesGeneration&&S.sub==='web-updates'){renderWorkspace();scheduleUpdatePoll()}
 }
}
function scheduleUpdatePoll(){
 clearTimeout(updatePoll);
 const pending=['staging','preflight','applying','restarting','reconnecting','health-checking','rolling-back','queued','validating'].includes(W.updates?.operation?.status);
 if(pending&&S.sub==='web-updates')updatePoll=setTimeout(()=>{if(S.sub==='web-updates')void loadUpdates(false)},2500);
}
async function applyRuntimeUpdate(){
 const release=W.updates?.runtime;
 if(W.updatesBusy||!release?.available||!release?.canApply||!release.releaseId)return;
 if(!confirm('Update Aharane server to '+release.latestVersion+'? The backend may restart and WhatsApp connections may briefly reconnect. Your sessions and saved data will be preserved.'))return;
 W.updatesBusy=true;W.updatesError='';renderWorkspace();
 try{
  if(!W.updatesRequestId||W.updatesRequestId.releaseId!==release.releaseId)W.updatesRequestId={releaseId:release.releaseId,id:crypto.randomUUID()};
  const response=await api('updates/runtime',{method:'POST',body:{releaseId:release.releaseId,confirmation:'apply-approved-runtime-update',requestId:W.updatesRequestId.id}});
  if(!response.operation)throw new Error('The update service did not return an operation.');
  W.updates.operation=response.operation;
  try{localStorage.setItem(updateStorageKey,JSON.stringify(W.updates))}catch{}
 }catch(error){W.updatesError=error.message}
 finally{W.updatesBusy=false;if(S.sub==='web-updates'){renderWorkspace();scheduleUpdatePoll()}}
}
function bindUpdatesPage(){
 document.getElementById('view').onclick=event=>{
  if(event.target.closest('[data-updates-back]')){clearTimeout(updatePoll);backFromWorkspace();return}
  if(event.target.closest('[data-check-updates]')){void loadUpdates(true);return}
  if(event.target.closest('[data-update-runtime]'))void applyRuntimeUpdate();
 };
}
window.openWebUpdates=openWebUpdates;

function wrappedRender(){
 if(S.sub==='web-builder'||S.sub==='web-engines'||S.sub==='web-updates'){renderWorkspace();return}
 document.body.classList.remove('aharane-workspace-open');
 const result=renderBase();
 injectHomeEntry();injectEnginesFolder();injectUpdatesEntry();
 if(!foregroundCheck)void Promise.resolve().then(checkForegroundCatalogue);
 return result;
}

let foregroundCheck=0;
function checkForegroundCatalogue(){
 if(document.visibilityState!=='visible'||Date.now()-foregroundCheck<300000||document.getElementById('aharane-auth'))return;
 foregroundCheck=Date.now();void refreshCatalogue(W.account).then(()=>{if(['web-builder','web-engines','web-updates'].includes(S.sub))renderWorkspace()});
}
setInterval(checkForegroundCatalogue,300000);
document.addEventListener('visibilitychange',()=>{
 if(document.visibilityState!=='visible'||Date.now()-foregroundCheck<60000||document.getElementById('aharane-auth'))return;
 foregroundCheck=Date.now();
 void refreshCatalogue(W.account).then(()=>{if(['web-builder','web-engines','web-updates'].includes(S.sub))renderWorkspace()});
});
window.render=wrappedRender;
})();