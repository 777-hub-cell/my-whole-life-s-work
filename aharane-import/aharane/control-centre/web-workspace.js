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
 loading:false,builderRequest:0,busy:false,builderReady:false,message:'',messageKind:'info',
 validation:null,testResult:null,search:'',category:'All',selectedNodeId:null,
 pendingSocket:null,selectedEdgeId:null,ghost:null,justDragged:false,configNodeId:null,configDraft:null,zoom:.72,drag:null,
 engines:[],enginesReady:false,engine:null,caps:null,engineMode:'list',
 engineMessage:'',engineBusy:false,engineSearch:'',editingId:null,nodePackReport:null,
 editorName:'',editorId:'',editorVersion:'1',editorInputs:'query:string',
 editorOutputs:'results:list',editorHosts:'',
 editorCode:'export async function run(inputs) {\n  return { results: [inputs.query] }\n}',
 engineTestInputs:'{}',engineResult:null,workspaceFraction:.52,resizing:null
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
 if(!response.ok||data?.ok===false)throw new Error(data.error||data.result?.error||data.message||('Request failed ('+response.status+').'));
 return data;
}
async function openCommandDirectory(){
 sheet('<h3>Command directory</h3><p class="sub">Loading registered '+W.account+' commands…</p>');
 try{
  const response=await api('commands/catalog?account='+W.account),prefix=response.prefix;
  sheet('<h3>'+esc(W.account==='private'?'Private commands':'Public commands')+'</h3><p class="sub">Registered backend commands use <code>'+esc(prefix)+'</code>. Visual workflows remain editable in the builder.</p><input class="field" id="command-directory-search" placeholder="Find a command" aria-label="Find a command"><div id="command-directory-results"></div><button class="btn" onclick="closeSheet()">Close</button>');
  const draw=()=>{const query=document.getElementById('command-directory-search').value.toLowerCase(),rows=(response.commands||[]).filter(command=>(command.name+' '+command.description).toLowerCase().includes(query));document.getElementById('command-directory-results').innerHTML=rows.map(command=>'<article class="command-directory-row"><code>'+esc(prefix+command.name)+'</code><p>'+esc(command.description)+'</p>'+(command.usage?'<small>Usage: '+esc(command.usage)+'</small>':'<small>No declared arguments.</small>')+(command.ownerOnly?'<small>Owner permission required</small>':'')+'<button class="btn sm" data-copy-command="'+esc(prefix+command.name)+'">Copy command</button></article>').join('')||'<div class="empty">No registered commands for this account. Create a visual workflow to add one.</div>';document.querySelectorAll('[data-copy-command]').forEach(button=>button.onclick=()=>navigator.clipboard.writeText(button.dataset.copyCommand).then(()=>notify('Command copied')).catch(()=>notify('Clipboard unavailable. Select the command text to copy.')))};
  document.getElementById('command-directory-search').oninput=draw;draw();
 }catch(error){sheet('<h3>Command directory unavailable</h3><p>'+esc(error.message)+'</p><button class="btn" onclick="closeSheet()">Close</button>')}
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
function markDirty(){
 W.dirty=true;W.validation=null;W.testResult=null;
 const label=document.getElementById('wb-save-state');if(label)label.textContent='Unsaved changes';
 const test=document.querySelector('[data-wb-test]');if(test)test.disabled=true;
 document.querySelector('.wb-test-result')?.remove();
}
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
 if(type.startsWith('trigger.'))return ico('bolt');
 if(type.startsWith('message.')||type.startsWith('newsletter.'))return ico('msg');
 if(type.startsWith('contact.')||type.startsWith('group.')||type.startsWith('profile.'))return ico('people');
 if(type.startsWith('moderation.'))return ico('shield');
 if(type.startsWith('condition.')||type.startsWith('flow.'))return ico('branch');
 if(type.startsWith('media.'))return ico('image');
 if(type.startsWith('value.'))return ico('func');
 return ico('diamond');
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
 W.workflows=[];W.groups=[];W.customNodes=[];W.isNew=true;W.dirty=false;W.message='';
 W.category='All';W.search='';W.selectedNodeId=null;W.pendingSocket=null;W.configNodeId=null;W.configDraft=null;W.validation=null;W.testResult=null;W.zoom=.72;
 openWorkspace('web-builder','home');void loadBuilder();
}
function openWebEngineLibrary(source){
 const fromBuilder=source==='builder';
 W.engineReturn=fromBuilder?'builder':'files';W.returnTab=fromBuilder?'home':'files';
 W.enginesReady=false;W.engines=[];W.engine=null;W.caps=null;W.engineResult=null;W.engineMode='list';W.engineMessage='';
 openWorkspace('web-engines',W.returnTab);void loadEngines();
}
function openNodeStudio(){
 if(!window.AharaneNodeStudio){note('Node Studio could not be loaded.','error');return}
 S.sub='web-node-studio';
 window.AharaneNodeStudio.open({api,view:()=>document.getElementById('view'),back:()=>{S.sub='web-engines';renderWorkspace();void loadEngines()}});
}
function backFromWorkspace(){
 if(S.sub==='web-builder'&&W.dirty&&!confirm('Discard unsaved command changes?'))return;
 S.sub=null;S.tab=W.returnTab==='files'?'files':'home';
 W.configNodeId=null;W.configDraft=null;W.pendingSocket=null;W.drag=null;
 document.body.classList.remove('aharane-workspace-open');
 renderBase();injectHomeEntry();injectEnginesFolder();window.scrollTo(0,0);
}
window.openWebCommandBuilder=openWebCommandBuilder;
window.openWebEngineLibrary=openWebEngineLibrary;

async function loadBuilder(){
 const account=W.account,request=++W.builderRequest;W.loading=true;renderWorkspace();
 try{
  const response=await api('visual-commands?account='+account);
  if(S.sub!=='web-builder'||account!==W.account||request!==W.builderRequest)return;
  W.workflows=Array.isArray(response.workflows)?response.workflows:[];
  W.groups=Array.isArray(response.library)?response.library:[];
  W.customNodes=Array.isArray(response.customNodes)?response.customNodes:[];
  W.draft=W.workflows[0]?clone(W.workflows[0]):newDraft(W.account);
  W.isNew=!W.workflows.length;W.dirty=false;W.selectedNodeId=W.draft.nodes[0]?.id||null;
  W.validation=W.draft.validation||null;W.message='';W.builderReady=true;
 }catch(error){
  if(request!==W.builderRequest)return;
  W.draft=W.draft||newDraft(W.account);W.message=error.message;W.messageKind='error';W.builderReady=true;
 }finally{if(request===W.builderRequest){W.loading=false;renderWorkspace()}}
}
function loadWorkflow(id){
 const workflow=W.workflows.find(item=>item.id===id&&item.account===W.account);
 if(!workflow){note('This saved command is not available for the selected account.','error');return}
 if(W.dirty&&!confirm('Discard unsaved command changes and open this saved definition?')){renderWorkspace();return}
 W.draft=clone(workflow);W.isNew=false;W.dirty=false;W.selectedNodeId=W.draft.nodes[0]?.id||null;W.validation=W.draft.validation||null;W.testResult=null;W.configNodeId=null;W.configDraft=null;W.pendingSocket=null;W.message='';renderWorkspace();
}
function switchBuilderAccount(account){
 if(W.dirty){note('Save your current command before switching accounts.','error');return}
 W.account=account;W.workflows=[];W.groups=[];W.customNodes=[];W.draft=null;W.builderReady=false;W.isNew=true;W.selectedNodeId=null;W.validation=null;void loadBuilder();
}
function addNode(type){
 if(type==='trigger.message'&&W.account==='private'){note('Private commands are triggered only from the owner self-chat. Message-event triggers are Public only.','error');return}
 const definition=def(type);if(!definition){note('That node is not in the verified node library.','error');return}
 const index=W.draft.nodes.length,viewportWidth=document.getElementById('wb-viewport')?.clientWidth||window.innerWidth,columns=viewportWidth<700?1:3,column=index%columns,row=Math.floor(index/columns);
 const node={id:uid(),type,x:columns===1?70:85+column*350,y:90+row*(columns===1?250:290),config:{}};
 const defaults={
  'trigger.command':{command:'hello',aliases:'',chatScope:'direct',maxMessagesPerRun:'10',requireQuoted:'false',requireReply:'false'},
  'trigger.message':{chatScope:'direct',maxMessagesPerRun:'10'},
  'trigger.reply':{chatScope:'both',maxMessagesPerRun:'10'},'trigger.reaction':{chatScope:'both',maxMessagesPerRun:'10',reactionAction:'any'},'trigger.media':{chatScope:'both',maxMessagesPerRun:'10',mediaTypes:'any'},
  'message.reactTo':{emoji:'👍'},'content.save':{collection:'default'},'content.get':{collection:'default'},'content.delete':{collection:'default'},
  'data.math':{operation:'add'},'data.textTransform':{operation:'trim'},'data.filterList':{mode:'contains'},'condition.compare':{operation:'equals'},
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
 W.draft.nodes.push(node);W.selectedNodeId=node.id;W.pendingSocket=null;markDirty();renderWorkspace();
}

const TYPE_NAMES={exec:'flow',string:'text',boolean:'yes/no',number:'number',message:'message',list:'list',media:'media',image:'image'};
const typeName=type=>TYPE_NAMES[type]||String(type||'value');
const WIRE_COLORS={exec:'#64877a',string:'#3f78b9',number:'#a47a35',boolean:'#9868a5',message:'#4a8992',list:'#c0793f',media:'#5b7fc9',image:'#5b7fc9'};
function nodeTag(node){
 if(!node)return'Missing node';
 const index=(W.draft?.nodes||[]).indexOf(node)+1,definition=def(node.type);
 return(definition?.name||node.type)+' #'+index;
}
function portInfo(nodeId,direction,socketId){
 const node=(W.draft?.nodes||[]).find(item=>item.id===nodeId),definition=node?def(node.type):null;
 const ports=definition?.ports?.[direction==='out'?'outputs':'inputs']||[],port=ports.find(item=>item.id===socketId);
 return{node,definition,port,label:port?.label||socketId,type:port?.type||'',tag:nodeTag(node)};
}
function edgeColor(edge,type){
 return edge.fromSocket==='yes'?'#27855e':edge.fromSocket==='no'?'#c14e54':(WIRE_COLORS[type]||'#64877a');
}
function describeEdgeFor(edge,nodeId){
 const from=portInfo(edge.from,'out',edge.fromSocket),to=portInfo(edge.to,'in',edge.toSocket);
 return edge.from===nodeId?'Out · '+from.label+'  →  '+to.tag+' · '+to.label:'In · '+to.label+'  ←  '+from.tag+' · '+from.label;
}
function socketLinks(nodeId,socketId,output){
 return(W.draft?.edges||[]).filter(edge=>output?(edge.from===nodeId&&edge.fromSocket===socketId):(edge.to===nodeId&&edge.toSocket===socketId));
}
function isCompatible(port,node,output){
 const pending=W.pendingSocket;if(!pending)return false;
 return !connectionProblem(pending,{direction:output?'out':'in',type:port.type,nodeId:node.id,socketId:port.id});
}

const TYPE_HELP={
 exec:['Flow','Decides which node runs next. Connect a Next output to the following node’s In.'],
 string:['Text','Words or characters, such as a message body, a name or a phone number.'],
 number:['Number','A numeric value such as a count, a delay or a coordinate.'],
 boolean:['Yes / No','A true-or-false result.'],
 message:['Message','A WhatsApp message with its sender, chat, text and attachments.'],
 list:['List','Several values in order, such as a set of options.'],
 media:['Media','An image, video, audio clip or document.'],
 image:['Image','A single picture.']
};
const tip={el:null,timer:0};
function hideTip(){clearTimeout(tip.timer);tip.timer=0;if(tip.el){tip.el.remove();tip.el=null}}
function showTip(anchor,html){
 hideTip();if(!anchor||!anchor.isConnected)return;
 const el=document.createElement('div');el.className='wb-tip';el.setAttribute('role','tooltip');el.innerHTML=html;document.body.appendChild(el);tip.el=el;
 const a=anchor.getBoundingClientRect(),t=el.getBoundingClientRect();
 const left=Math.max(8,Math.min(window.innerWidth-t.width-8,a.left+a.width/2-t.width/2));
 let top=a.top-t.height-12;if(top<8)top=a.bottom+12;
 el.style.left=left+'px';el.style.top=top+'px';
}
function socketTipHtml(sock){
 const output=sock.dataset.direction==='out',info=portInfo(sock.dataset.node,sock.dataset.direction,sock.dataset.socket);
 const help=TYPE_HELP[info.type]||[typeName(info.type),'A '+typeName(info.type)+' value.'];
 const links=socketLinks(sock.dataset.node,sock.dataset.socket,output).map(edge=>{const other=output?portInfo(edge.to,'in',edge.toSocket):portInfo(edge.from,'out',edge.fromSocket);return(output?'→ ':'← ')+other.tag+' · '+other.label});
 const rule=output?'Drag to a '+help[0].toLowerCase()+' input on another node.':'Accepts '+help[0].toLowerCase()+' outputs from other nodes.';
 return '<div class="wb-tip-head" style="--sock:'+(WIRE_COLORS[info.type]||'#64877a')+'"><span class="wb-tip-dot"></span><b>'+esc(info.label)+'</b><small>'+(output?'Output':'Input')+' · '+esc(help[0])+'</small></div><p>'+esc(info.port?.description||help[1])+'</p><p class="wb-tip-rule">'+esc(rule)+'</p>'+(links.length?'<ul>'+links.map(line=>'<li>'+esc(line)+'</li>').join('')+'</ul>':'<p class="wb-tip-empty">Not connected yet</p>');
}
function wireTipHtml(edgeId){
 const edge=(W.draft?.edges||[]).find(item=>item.id===edgeId);if(!edge)return'';
 const from=portInfo(edge.from,'out',edge.fromSocket),to=portInfo(edge.to,'in',edge.toSocket),help=TYPE_HELP[from.type]||[typeName(from.type),''];
 return '<div class="wb-tip-head" style="--sock:'+edgeColor(edge,from.type)+'"><span class="wb-tip-dot"></span><b>'+esc(help[0])+' connection</b></div><p><b>From</b> '+esc(from.tag+' · '+from.label)+'</p><p><b>To</b> '+esc(to.tag+' · '+to.label)+'</p><p class="wb-tip-rule">Tap to select, then ✕ to remove.</p>';
}
function socketRef(button){
 return{nodeId:button.dataset.node,socketId:button.dataset.socket,direction:button.dataset.direction,type:button.dataset.type,key:button.dataset.node+'|'+button.dataset.socket+'|'+button.dataset.direction};
}
function portMarkup(node,definition,direction){
 const output=direction==='outputs',ports=definition?.ports?.[direction]||[];
 return '<div class="wb-node-port-list '+(output?'outputs':'inputs')+'">'+ports.map(port=>{
  const dir=output?'out':'in',key=node.id+'|'+port.id+'|'+dir,pending=W.pendingSocket?.key===key,links=socketLinks(node.id,port.id,output);
  const mode=!W.pendingSocket||pending?'':isCompatible(port,node,output)?'compatible':'incompatible';
  const peers=links.map(edge=>{const other=output?portInfo(edge.to,'in',edge.toSocket):portInfo(edge.from,'out',edge.fromSocket);return(output?'→ ':'← ')+other.tag+' · '+other.label});
  const linkLine=peers.length?'<em class="wb-port-link">'+esc(peers[0])+(peers.length>1?' <span>+'+(peers.length-1)+'</span>':'')+'</em>':'';
  const aria=(output?'Output ':'Input ')+(port.label||port.id)+', '+typeName(port.type)+(peers.length?', connected: '+peers.join('; '):', not connected');
  const socket='<button type="button" class="wb-socket type-'+esc(port.type)+(links.length?' connected':'')+(pending?' pending':'')+(mode?' '+mode:'')+'" data-wb-socket data-node="'+esc(node.id)+'" data-socket="'+esc(port.id)+'" data-direction="'+dir+'" data-type="'+esc(port.type)+'" aria-label="'+esc(aria)+'"></button>';
  const text='<span class="wb-port-text"><span class="wb-port-main"><b>'+esc(port.label||port.id)+'</b><small>'+esc(typeName(port.type))+'</small></span>'+linkLine+'</span>';
  return '<div class="wb-port-row type-'+esc(port.type)+' '+dir+(links.length?' linked':'')+(mode?' '+mode:'')+(pending?' pending':'')+'">'+(output?text+socket:socket+text)+'</div>';
 }).join('')+'</div>';
}
function renderNode(node,index){
 const definition=def(node.type)||{name:node.type,description:'This saved node type is not in the current library.',category:'Other',ports:{inputs:[],outputs:[]}};
 const errors=(W.validation?.errors||[]).filter(item=>item.nodeId===node.id);
 return '<article class="wb-node-card '+(W.selectedNodeId===node.id?'selected':'')+' accent-'+nodeAccent(node.type,definition.category)+'" data-wb-node="'+esc(node.id)+'" data-wb-open-config="'+esc(node.id)+'" style="left:'+(Number(node.x)||0)+'px;top:'+(Number(node.y)||0)+'px">'+
 '<header class="wb-node-head" data-wb-drag="'+esc(node.id)+'"><span class="wb-node-icon">'+glyph(node.type)+'</span><span class="wb-node-title"><b>'+esc(definition.name||node.type)+'</b><small>'+esc(definition.description||'')+'</small></span><button type="button" class="wb-node-config" data-wb-config="'+esc(node.id)+'" aria-label="Configure '+esc(definition.name||node.type)+'">⋯</button></header>'+
 '<div class="wb-node-code">'+esc(node.type)+((node.config?.engineVersion||node.config?.nodeVersion)?' · v'+esc(node.config.engineVersion||node.config.nodeVersion):'')+'</div><div class="wb-node-ports">'+portMarkup(node,definition,'inputs')+portMarkup(node,definition,'outputs')+'</div>'+
 (errors.length?'<div class="wb-node-warning">'+esc(errors[0].message||'Check this node')+'</div>':'')+
 '<footer class="wb-node-foot"><span>#'+(index+1)+'</span><span>'+esc(definition.category||'Action')+'</span></footer></article>';
}
function libraryMarkup(){
 const categories=['All',...W.groups.map(group=>group.category||group.name).filter(Boolean)];
 const visible=W.groups.map(group=>{
  const name=group.category||group.name;if(W.category!=='All'&&W.category!==name)return'';
  const nodes=(group.nodes||[]).filter(node=>!W.search||String(node.name+' '+node.description+' '+node.type).toLowerCase().includes(W.search.toLowerCase()));
  if(!nodes.length)return'';
  return '<section class="wb-lib-category"><div class="wb-lib-category-title">'+esc(name)+' <small>'+nodes.length+'</small></div><div class="wb-lib-grid">'+nodes.map(node=>'<button type="button" class="wb-lib-node accent-'+nodeAccent(node.type,name)+'" data-wb-add="'+esc(node.type)+'"><span class="wb-lib-icon">'+glyph(node.type)+'</span><span><b>'+esc(node.name)+'</b><small>'+esc(node.description||'')+'</small></span><i>＋</i></button>').join('')+'</div></section>';
 }).join('');
 return '<section class="wb-library-panel"><div class="wb-library-heading"><div><small>AVAILABLE NODES</small><h2>Node library</h2><p>'+W.groups.reduce((sum,group)=>sum+(group.nodes||[]).length,0)+' verified node types</p></div><button type="button" class="wb-text-button" data-wb-manage-engines>My Engines</button></div><label class="wb-search-wrap"><span>⌕</span><input id="wb-search" value="'+esc(W.search)+'" placeholder="Search nodes…" aria-label="Search nodes"></label><div class="wb-category-chips">'+categories.map(category=>'<button type="button" class="'+(W.category===category?'active':'')+'" data-wb-category="'+esc(category)+'">'+esc(category)+'</button>').join('')+'</div><div class="wb-lib-scroll">'+(visible||'<p class="wb-muted">No node types match this search.</p>')+'</div></section>';
}
const SCOPED_TRIGGERS=new Set(['trigger.command','trigger.message','trigger.reply','trigger.reaction','trigger.media']);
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
 'value.toList':[['separator','List separator (default comma)','text']],
 'trigger.reply':[['onlyQuotedMedia','Only replies to media','boolean'],['onlyOnMyMessages','Only replies to my own messages','boolean'],['maxMessagesPerRun','Maximum messages per execution (1–500)','number']],
 'trigger.reaction':[['emojis','Only these emojis (comma-separated, blank = any)','text'],['reactionAction','React action','select:any|added|removed'],['onlyOnMyMessages','Only reactions to my own messages','boolean'],['maxMessagesPerRun','Maximum messages per execution (1–500)','number']],
 'trigger.media':[['mediaTypes','Media types (any, image, video, audio, document, sticker)','text'],['maxMessagesPerRun','Maximum messages per execution (1–500)','number']],
 'message.reactTo':[['emoji','Emoji','text']],
 'media.sendRef':[['kind','Send as (blank = keep type)','select:|image|video|audio|document|sticker'],['voiceNote','Send audio as voice note','boolean'],['quote','Reply to the triggering message','boolean']],
 'content.save':[['collection','Collection (lowercase, e.g. notes)','text'],['key','Key (blank = auto)','text'],['tags','Tags, comma-separated (max 8)','text']],
 'content.get':[['collection','Collection','text'],['key','Key','text']],
 'content.list':[['collection','Collection (blank = all)','text'],['tag','Tag filter','text'],['limit','How many (1–100)','number']],
 'content.delete':[['collection','Collection','text'],['key','Key','text']],
 'flow.callWorkflow':[['workflowId','Workflow ID to call','text'],['input','Input passed to it','textarea']],
 'data.getPath':[['path','Path, e.g. user.name or items.0','text']],
 'data.template':[['template','Template; use {{a}}, {{b}}, {{c}}','textarea'],['a','Value a','text'],['b','Value b','text'],['c','Value c','text']],
 'data.math':[['operation','Operation','select:add|subtract|multiply|divide|remainder|min|max|round'],['a','Value a','text'],['b','Value b','text']],
 'data.textTransform':[['operation','Operation','select:trim|uppercase|lowercase|reverse|firstLine|collapse'],['text','Text','textarea']],
 'data.listItem':[['index','Position (0 = first, -1 = last)','number']],
 'data.filterList':[['mode','Keep items that','select:contains|startsWith|endsWith|excludes|nonEmpty'],['text','Text to match','text']],
 'condition.compare':[['operation','Compare','select:equals|notEquals|contains|startsWith|endsWith|greater|less|greaterOrEqual|lessOrEqual'],['left','Left value','text'],['right','Right value','text']],
 'condition.messageType':[['types','Message types, comma-separated (text, image, video, audio, document, sticker…)','text']],
 'condition.senderIs':[['senders','Phone numbers, comma-separated','text']],
 'condition.timeWindow':[['startHour','Start hour (0–24)','number'],['endHour','End hour (0–24)','number'],['days','Days (mon,tue,… blank = every day)','text'],['utcOffsetMinutes','UTC offset in minutes (e.g. 60)','number']]
};
function configField(key,label,type,value){
 const id='wb-config-'+key,attributes='data-wb-config-field="'+esc(key)+'" data-type="'+type+'"',val=value??'';
 if(type==='boolean')return '<label class="wb-config-field toggle"><span>'+esc(label)+'</span><input type="checkbox" '+attributes+' '+(String(val)==='true'?'checked':'')+'></label>';
 if(type==='number')return '<label class="wb-config-field"><span>'+esc(label)+'</span><input type="number" id="'+id+'" '+attributes+' value="'+esc(val)+'"></label>';
 if(type.startsWith('select:')){
  const options=type==='select:kind'?['image','video','audio','document','sticker']:type.slice(7).split('|');
  return '<label class="wb-config-field"><span>'+esc(label)+'</span><select id="'+id+'" '+attributes+'>'+options.map(option=>'<option value="'+option+'" '+(val===option?'selected':'')+'>'+option+'</option>').join('')+'</select></label>';
 }
 if(type==='textarea')return '<label class="wb-config-field"><span>'+esc(label)+'</span><textarea id="'+id+'" rows="3" '+attributes+'>'+esc(val)+'</textarea></label>';
 return '<label class="wb-config-field"><span>'+esc(label)+'</span><input type="text" id="'+id+'" '+attributes+' value="'+esc(val)+'"></label>';
}
function configDialogMarkup(){
 const node=W.draft?.nodes.find(item=>item.id===W.configNodeId);if(!node)return'';
 const definition=def(node.type)||{name:node.type,description:'Saved node definition unavailable.',category:'Node',ports:{inputs:[],outputs:[]}};
 const config=W.configDraft||clone(node.config||{});let fields='';
 const add=(key,label,type='text')=>{fields+=configField(key,label,type,config[key]??'')};
 if(node.type==='trigger.command'){add('command','Command name');add('aliases','Aliases, comma-separated or one per line','textarea');add('maxMessagesPerRun','Maximum messages per execution (1–500)','number')}
 else if(node.type==='trigger.message')add('maxMessagesPerRun','Maximum messages per execution (1–500)','number');
 else{
  (NODE_FIELDS[node.type]||[]).forEach(([key,label,type])=>add(key,label,type));
  if(node.type.startsWith('engine.'))(definition.configSchema||[]).forEach(field=>add(field.id,field.label+(field.type==='select'?'':''),field.type==='number'?'number':field.type==='boolean'?'boolean':field.type==='select'?'select:'+(field.options||[]).join('|'):'text'));
  if(node.type.startsWith('custom.')||node.type.startsWith('engine.'))(definition.ports?.inputs||[]).filter(port=>port.type!=='exec').forEach(port=>add(port.id,port.label+' ('+port.type+')',port.type==='number'?'number':port.type==='list'?'textarea':'text'));
 }
 let extra='';
 if(SCOPED_TRIGGERS.has(node.type)){
  const options=['direct','groups','both'].filter(value=>W.account==='public'||value==='direct'),scope=config.chatScope||'direct';
  extra='<div class="wb-config-section"><h3>Chat scope</h3><div class="wb-scope-options">'+options.map(value=>'<button type="button" class="'+(scope===value?'active':'')+'" data-wb-scope="'+value+'">'+({direct:'Direct',groups:'Groups',both:'Both'}[value])+'</button>').join('')+'</div><p class="wb-config-note">'+(W.account==='private'?'Private commands stay in the owner self-chat.':'Public group execution remains subject to the existing group authorization rules.')+'</p></div>';
 }
 if(node.type==='trigger.command')extra+='<div class="wb-config-section">'+[['requireQuoted','Require a quoted message'],['requireReply','Only accept replies']].map(([key,label])=>'<label class="wb-config-field toggle"><span>'+label+'</span><input type="checkbox" data-wb-config-field="'+key+'" data-type="boolean" '+(String(config[key])==='true'?'checked':'')+'></label>').join('')+'</div>';
 const edges=W.draft.edges.filter(edge=>edge.from===node.id||edge.to===node.id);
 return '<div class="wb-modal-scrim" data-wb-modal-close><section class="wb-config-dialog" role="dialog" aria-modal="true" aria-labelledby="wb-config-title"><header><div class="wb-config-icon accent-'+nodeAccent(node.type,definition.category)+'">'+glyph(node.type)+'</div><div class="wb-config-heading"><small>'+esc(definition.category||'NODE')+'</small><h2 id="wb-config-title">'+esc(definition.name||node.type)+'</h2><p>'+esc(definition.description||'')+'</p></div><button type="button" data-wb-cancel-config aria-label="Close">×</button></header><div class="wb-config-meta"><code>'+esc(node.type)+'</code><span>'+(definition.ports?.inputs||[]).length+' inputs · '+(definition.ports?.outputs||[]).length+' outputs</span></div><div class="wb-config-body"><h3>Settings</h3>'+(fields||'<div class="wb-config-note">This node uses connected typed sockets. Connect compatible outputs and inputs on the canvas.</div>')+extra+'<section><h3>Connections <small>'+edges.length+'</small></h3>'+(edges.length?edges.map(edge=>'<div class="wb-config-edge"><span>'+esc(describeEdgeFor(edge,node.id))+'</span><button type="button" data-wb-remove-edge="'+esc(edge.id)+'">Remove</button></div>').join(''):'<p class="wb-config-note">Tap an output socket, then a compatible input socket on another node to connect them.</p>')+'</section></div><footer><button type="button" class="wb-action danger" data-wb-delete-node>Delete node</button><button type="button" class="wb-action secondary" data-wb-disconnect>Disconnect</button><span></span><button type="button" class="wb-action secondary" data-wb-cancel-config>Cancel</button><button type="button" class="wb-action primary" data-wb-apply-config>Apply changes</button></footer></section></div>';
}
function renderBuilderPage(){
 const workflow=W.draft||newDraft(),nodes=workflow.nodes||[],edges=workflow.edges||[];
 const saved=W.workflows.map(item=>'<option value="'+esc(item.id)+'" '+(!W.isNew&&item.id===workflow.id?'selected':'')+'>'+esc(item.name||item.id)+(item.enabled?' · Active':' · Draft')+'</option>').join('');
 const status=W.message?'<div class="wb-inline-message '+(W.messageKind==='error'?'error':W.messageKind==='success'?'success':'')+'">'+esc(W.message)+'</div>':W.validation?'<div class="wb-inline-message '+(W.validation.valid?'success':'error')+'">'+(W.validation.valid?'Validation passed':'Validation needs attention')+' · '+(W.validation.summary?.errors||0)+' errors · '+(W.validation.summary?.warnings||0)+' warnings</div>':'';
 const issues=[...(W.validation?.errors||[]),...(W.validation?.warnings||[])];
 return '<main class="wb-workspace wb-command-screen"><header class="wb-topbar"><button type="button" class="wb-back" data-wb-back><span>‹</span> Home</button><div class="wb-brand"><small>COMMAND STUDIO</small><h1>Visual command builder</h1></div><div class="wb-top-actions"><button type="button" class="wb-action secondary" data-wb-catalog>Command directory</button><label class="wb-account-switch"><span>ACCOUNT</span><select id="wb-account"><option value="private" '+(W.account==='private'?'selected':'')+'>Private</option><option value="public" '+(W.account==='public'?'selected':'')+'>Public</option></select></label><select id="wb-saved" class="wb-saved-select" aria-label="Saved commands"><option value="">Saved commands…</option>'+saved+'</select><button type="button" class="wb-action secondary" data-wb-new>New</button><button type="button" class="wb-action secondary" data-wb-manage-engines>My Engines</button><button type="button" class="wb-action secondary" data-wb-test '+(W.isNew||W.dirty||W.busy?'disabled':'')+'>Test</button><button type="button" class="wb-action primary" data-wb-save>'+(W.busy?'Saving…':'Save')+'</button></div></header>'+
 '<div class="wb-command-preview"><span>COMMAND PREVIEW</span><code>'+esc((W.account==='private'?'.':'!')+(nodes.find(node=>node.type==='trigger.command')?.config?.command||'command'))+'</code><small>'+(W.account==='private'?'Owner self-chat only':'Public account · existing authorization applies')+'</small></div><div class="wb-workflow-strip"><div><span class="wb-live-dot"></span><span>'+(W.account==='private'?'Private self-chat':'Public WhatsApp')+'</span><span class="wb-dot-sep">·</span><span>'+nodes.length+' nodes</span><span class="wb-dot-sep">·</span><span>'+edges.length+' connections</span><span class="wb-dot-sep">·</span><span id="wb-save-state">'+(W.dirty?'Unsaved changes':W.isNew?'New draft':'Saved')+'</span></div><label class="wb-workflow-name"><span>COMMAND NAME</span><input id="wb-name" value="'+esc(workflow.name)+'" maxlength="80" placeholder="Name this command"></label><label class="wb-enabled"><input id="wb-enabled" type="checkbox" '+(workflow.enabled?'checked':'')+'><span>Enabled</span></label></div>'+status+
 '<div class="wb-builder-layout"><section class="wb-canvas-section"><div class="wb-section-toolbar"><div><small>WORKSPACE</small><b>Build your flow</b></div><span class="wb-hint">Drag nodes · drag from a socket to connect · tap a node to configure</span><div class="wb-canvas-tools"><button type="button" data-wb-fit>Fit</button><button type="button" data-wb-zoom="-" title="Zoom out">−</button><span id="wb-zoom-label">'+Math.round(W.zoom*100)+'%</span><button type="button" data-wb-zoom="+" title="Zoom in">＋</button></div></div>'+
 '<div class="wb-viewport" id="wb-viewport"><div class="wb-world-frame" id="wb-world-frame"><div class="wb-world" id="wb-world"><svg class="wb-wires" id="wb-wires" viewBox="0 0 2400 1800" preserveAspectRatio="none"></svg><div class="wb-wire-labels" id="wb-wire-labels"></div>'+(nodes.length?nodes.map(renderNode).join(''):'<div class="wb-canvas-empty"><span>⌘</span><b>Your command starts here</b><p>Add a trigger from the Node Library, then connect it to actions. Select a node to configure it.</p></div>')+'</div></div><div class="wb-canvas-help" aria-hidden="true">'+['exec','string','message','number','boolean'].map(type=>'<span class="wb-legend-item" style="--dot:'+WIRE_COLORS[type]+'"><i></i>'+typeName(type)+'</span>').join('')+'</div></div>'+
 (W.pendingSocket?(()=>{const info=portInfo(W.pendingSocket.nodeId,W.pendingSocket.direction,W.pendingSocket.socketId);return'<div class="wb-connect-banner" role="status"><span>Connecting <b>'+esc(info.tag)+' · '+esc(info.label)+'</b> <em>'+esc(typeName(W.pendingSocket.type))+'</em> — tap a glowing '+(W.pendingSocket.direction==='out'?'input':'output')+' socket</span><button type="button" data-wb-cancel-connect>Cancel</button></div>'})():'')+'</section><div class="wb-pane-splitter" data-wb-resize role="separator" aria-orientation="horizontal" aria-label="Resize workspace and node library" tabindex="0"><span></span></div>'+libraryMarkup()+'</div>'+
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
 if(world){world.style.transform='scale('+W.zoom+')';world.style.setProperty('--inv',String(Math.min(1.6,Math.max(1,1/W.zoom))));world.dataset.far=W.zoom<.5?'true':'false'}
 if(label)label.textContent=Math.round(W.zoom*100)+'%';
}
function socketCenter(el,screenToCanvas){
 const box=el.getBoundingClientRect();
 return new DOMPoint(box.left+box.width/2,box.top+box.height/2).matrixTransform(screenToCanvas);
}
function drawWires(){
 const world=document.getElementById('wb-world'),svg=document.getElementById('wb-wires'),labels=document.getElementById('wb-wire-labels');if(!world||!svg)return;
 const matrix=svg.getScreenCTM();if(!matrix)return;const screenToCanvas=matrix.inverse();
 const focusEdge=W.selectedEdgeId,focusNode=W.selectedNodeId,hasFocus=Boolean(focusEdge||focusNode);
 const bendOf=(x1,x2)=>Math.max(48,Math.abs(x2-x1)*.5);
 const curve=(x1,y1,x2,y2)=>{const bend=bendOf(x1,x2);return'M'+x1+' '+y1+' C'+(x1+bend)+' '+y1+' '+(x2-bend)+' '+y2+' '+x2+' '+y2};
 const bez=(a,b,t)=>{const bend=bendOf(a.x,b.x),u=1-t;return{x:u*u*u*a.x+3*u*u*t*(a.x+bend)+3*u*t*t*(b.x-bend)+t*t*t*b.x,y:u*u*u*a.y+3*u*u*t*a.y+3*u*t*t*b.y+t*t*t*b.y}};
 const items=[];
 (W.draft?.edges||[]).forEach(edge=>{
  const from=document.querySelector('[data-wb-socket][data-node="'+CSS.escape(edge.from)+'"][data-socket="'+CSS.escape(edge.fromSocket)+'"][data-direction="out"]');
  const to=document.querySelector('[data-wb-socket][data-node="'+CSS.escape(edge.to)+'"][data-socket="'+CSS.escape(edge.toSocket)+'"][data-direction="in"]');
  if(!from||!to)return;
  const a=socketCenter(from,screenToCanvas),b=socketCenter(to,screenToCanvas),picked=edge.id===focusEdge;
  const related=picked||(!focusEdge&&focusNode&&(edge.from===focusNode||edge.to===focusNode));
  items.push({edge,a,b,picked,color:edgeColor(edge,from.dataset.type),state:related?'active':hasFocus?'dim':'',source:portInfo(edge.from,'out',edge.fromSocket),target:portInfo(edge.to,'in',edge.toSocket)});
 });
 // --- label layout: slide each label along its wire, then stack, to avoid overlaps ---
 const inv=Math.min(1.6,Math.max(1,1/W.zoom)),far=W.zoom<.5,gap=6;
 const nodes=[...world.querySelectorAll('.wb-node-card')].map(el=>({x:el.offsetLeft,y:el.offsetTop,w:el.offsetWidth,h:el.offsetHeight})).filter(r=>r.w>0&&r.h>0);
 const placed=[],previous=W.labelT||{},nextT={};
 const overlap=(r,o)=>Math.max(0,Math.min(r.x+r.w,o.x+o.w)-Math.max(r.x,o.x))*Math.max(0,Math.min(r.y+r.h,o.y+o.h)-Math.max(r.y,o.y));
 const order=items.slice().sort((x,y)=>(y.picked-x.picked)||(Number(y.state==='active')-Number(x.state==='active')));
 order.forEach(item=>{
  const width=(far?34:Math.min(300,(item.source.label.length+item.target.label.length)*6.4+52))*inv,height=28*inv;
  const box=(x,y)=>({x:x-width/2-gap,y:y-height/2-gap,w:width+gap*2,h:height+gap*2});
  const cost=r=>placed.reduce((sum,o)=>sum+overlap(r,o)*4,0)+nodes.reduce((sum,o)=>sum+overlap(r,o),0);
  const ts=[.5,.42,.58,.34,.66,.27,.73,.22,.78];if(previous[item.edge.id]!=null)ts.unshift(previous[item.edge.id]);
  let best=null;
  for(const t of ts){const pt=bez(item.a,item.b,t),c=cost(box(pt.x,pt.y));if(!best||c<best.c){best={t,x:pt.x,y:pt.y,c}}if(c===0)break}
  if(best.c>0){
   const step=height+gap,base=bez(item.a,item.b,best.t);
   for(const k of [1,-1,2,-2,3,-3,4,-4]){const c=cost(box(base.x,base.y+k*step));if(c<best.c){best={t:best.t,x:base.x,y:base.y+k*step,c,base}}if(c===0)break}
  }
  const onCurve=bez(item.a,item.b,best.t);
  item.px=Math.round(best.x);item.py=Math.round(best.y);item.leader=Math.hypot(best.x-onCurve.x,best.y-onCurve.y)>height*.6?onCurve:null;
  if(!item.leader)nextT[item.edge.id]=best.t;
  placed.push(box(best.x,best.y));
 });
 W.labelT=nextT;
 const paths=[],pills=[];
 items.forEach(item=>{
  const{edge,a,b,picked,color,state,source,target}=item,d=curve(a.x,a.y,b.x,b.y),summary=source.tag+' · '+source.label+' → '+target.tag+' · '+target.label;
  paths.push('<g class="wb-wire '+state+(picked?' picked':'')+'" style="--wire:'+color+'" data-wb-wire="'+esc(edge.id)+'"><path class="wb-wire-hit" d="'+d+'"/><path class="wb-wire-glow" d="'+d+'"/><path class="wb-wire-line" d="'+d+'"/><circle class="wb-wire-start" cx="'+a.x+'" cy="'+a.y+'" r="4"/><circle class="wb-wire-end" cx="'+b.x+'" cy="'+b.y+'" r="5.5"/>'+(item.leader?'<path class="wb-wire-leader" d="M'+Math.round(item.leader.x)+' '+Math.round(item.leader.y)+' L'+item.px+' '+item.py+'"/><circle class="wb-wire-tick" cx="'+Math.round(item.leader.x)+'" cy="'+Math.round(item.leader.y)+'" r="3"/>':'')+'</g>');
  pills.push('<div class="wb-wire-pill '+state+(picked?' picked':'')+'" data-wb-pill="'+esc(edge.id)+'" style="left:'+item.px+'px;top:'+item.py+'px;--wire:'+color+'"><button type="button" class="wb-pill-main" data-wb-wire="'+esc(edge.id)+'" aria-label="Connection: '+esc(summary)+'"><span class="wb-pill-short">'+esc(source.label)+'</span><i>→</i><span class="wb-pill-short">'+esc(target.label)+'</span><span class="wb-pill-long">'+esc(summary)+'</span></button>'+(picked?'<button type="button" class="wb-pill-x" data-wb-remove-edge="'+esc(edge.id)+'" aria-label="Remove this connection">✕</button>':'')+'</div>');
 });
 const pending=W.pendingSocket;
 if(pending&&W.ghost){
  const el=document.querySelector('[data-wb-socket][data-node="'+CSS.escape(pending.nodeId)+'"][data-socket="'+CSS.escape(pending.socketId)+'"][data-direction="'+pending.direction+'"]');
  if(el){const a=socketCenter(el,screenToCanvas),g=W.ghost,out=pending.direction==='out';paths.push('<path class="wb-wire-ghost" style="--wire:'+(WIRE_COLORS[pending.type]||'#64877a')+'" d="'+(out?curve(a.x,a.y,g.x,g.y):curve(g.x,g.y,a.x,a.y))+'"/>')}
 }
 svg.innerHTML=paths.join('');if(labels)labels.innerHTML=pills.join('');
}
function fitCanvas(){
 const viewport=document.getElementById('wb-viewport');if(!viewport||!W.draft?.nodes?.length)return;
 const cards=[...viewport.querySelectorAll('.wb-node-card')];if(!cards.length)return;
 const left=Math.min(...cards.map(card=>card.offsetLeft)),top=Math.min(...cards.map(card=>card.offsetTop));
 const right=Math.max(...cards.map(card=>card.offsetLeft+card.offsetWidth)),bottom=Math.max(...cards.map(card=>card.offsetTop+card.offsetHeight));
 const margin=14;
 W.zoom=Math.min(1.25,Math.max(.28,Math.min((viewport.clientWidth-2*margin)/(right-left),(viewport.clientHeight-2*margin)/(bottom-top))));
 updateZoom();requestAnimationFrame(()=>{
  viewport.scrollLeft=Math.max(0,(left+right)*W.zoom/2-viewport.clientWidth/2);
  viewport.scrollTop=Math.max(0,(top+bottom)*W.zoom/2-viewport.clientHeight/2);
  drawWires();
 });
}
let wireObserver, resizeFrame;
function observePorts(view) {
 wireObserver?.disconnect();cancelAnimationFrame(resizeFrame);
 if (!window.ResizeObserver || !view.querySelector('#wb-world')) return;
 wireObserver=new ResizeObserver(()=>{
  cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(drawWires);
 });
 for(const card of view.querySelectorAll('.wb-node-card')) wireObserver.observe(card);
}
function renderWorkspace(){
 hideTip();nav();if(typeof pill==='function')pill();
 const view=document.getElementById('view');if(!view)return;
 document.body.classList.add('aharane-workspace-open');view.className='pg wb-view';
 if(S.sub==='web-builder'){
  const keep=(()=>{const vp=document.getElementById('wb-viewport'),lib=document.querySelector('.wb-lib-scroll'),chips=document.querySelector('.wb-category-chips');return W.draft&&vp?{l:vp.scrollLeft,t:vp.scrollTop,ll:lib?lib.scrollTop:0,cl:chips?chips.scrollLeft:0}:null})();
  view.innerHTML=W.draft?renderBuilderPage():'<main class="wb-workspace"><div class="wb-topbar"><button class="wb-back" data-wb-back>‹ Home</button><h1>Visual command builder</h1></div><div class="wb-loading">Loading your command library…</div></main>';
  bindBuilder();if(W.draft){applyPaneSplit();updateZoom();if(keep){const vp=document.getElementById('wb-viewport'),lib=document.querySelector('.wb-lib-scroll'),chips=document.querySelector('.wb-category-chips');if(vp){vp.scrollLeft=keep.l;vp.scrollTop=keep.t}if(lib)lib.scrollTop=keep.ll;if(chips)chips.scrollLeft=keep.cl}requestAnimationFrame(drawWires)}observePorts(view);if(!W.builderReady&&!W.loading)void loadBuilder();
 }else if(S.sub==='web-engines'){
  view.innerHTML='<main class="wb-workspace wb-engine-screen">'+renderEnginePage()+'</main>';
  bindEnginePage();if(!W.enginesReady&&!W.engineBusy)void loadEngines();
 }else if(S.sub==='web-node-studio'){
  window.AharaneNodeStudio&&window.AharaneNodeStudio.redraw();
 }
}
function connectSockets(button){
 const current={nodeId:button.dataset.node,socketId:button.dataset.socket,direction:button.dataset.direction,type:button.dataset.type,key:button.dataset.node+'|'+button.dataset.socket+'|'+button.dataset.direction};
 if(!W.pendingSocket){W.pendingSocket=current;renderWorkspace();return}
 const first=W.pendingSocket;if(first.key===current.key){W.pendingSocket=null;renderWorkspace();return}
 tryConnect(first,current);
}
function connectionProblem(first,current){
 return AharaneCore.connectionProblem(first,current,W.draft.edges,edge=>portInfo(edge.from,'out',edge.fromSocket).type==='exec');
}
function tryConnect(first,current){
 const problem=connectionProblem(first,current);
 if(problem){W.pendingSocket=null;W.ghost=null;note(problem,'error');return}
 const output=first.direction==='out'?first:current.direction==='out'?current:null;
 const input=first.direction==='in'?first:current.direction==='in'?current:null;
 W.draft.edges.push({id:uid(),from:output.nodeId,fromSocket:output.socketId,to:input.nodeId,toSocket:input.socketId});
 const made=W.draft.edges[W.draft.edges.length-1],from=portInfo(made.from,'out',made.fromSocket),to=portInfo(made.to,'in',made.toSocket);W.pendingSocket=null;W.ghost=null;W.selectedEdgeId=made.id;markDirty();W.message='Connected '+from.tag+' · '+from.label+' → '+to.tag+' · '+to.label;W.messageKind='success';renderWorkspace();
}
function updateConfigField(target){
 if(!W.configDraft)return;
 const type=target.dataset.type||'text',key=target.dataset.wbConfigField;
 W.configDraft[key]=type==='boolean'?target.checked:type==='number'?(target.value===''?'':Number(target.value)):target.value;
}
function applyNodeConfig(){
 const node=W.draft.nodes.find(item=>item.id===W.configNodeId);if(!node)return;
 const config=clone(W.configDraft||{});
 if(node.type==='trigger.command'){
  config.command=String(config.command||'').trim().replace(/^[.!]+/,'');
  config.aliases=(Array.isArray(config.aliases)?config.aliases:String(config.aliases||'').split(/[,\n]/)).map(value=>String(value).trim()).filter(Boolean);
  config.requireQuoted=config.requireQuoted===true||String(config.requireQuoted)==='true';
  config.requireReply=config.requireReply===true||String(config.requireReply)==='true';
  if(!config.command){note('Command name is required.','error');return}
  W.draft.name=config.command;
 }
 if(SCOPED_TRIGGERS.has(node.type)){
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
function syncSocketStates(){
 const pending=W.pendingSocket;
 document.querySelectorAll('#wb-world .wb-port-row').forEach(row=>{
  const sock=row.querySelector('[data-wb-socket]');if(!sock)return;
  const key=sock.dataset.node+'|'+sock.dataset.socket+'|'+sock.dataset.direction,isPending=Boolean(pending&&pending.key===key);
  const ok=Boolean(pending&&!isPending&&!connectionProblem(pending,socketRef(sock)));
  row.classList.toggle('pending',isPending);row.classList.toggle('compatible',ok);row.classList.toggle('incompatible',Boolean(pending)&&!isPending&&!ok);
  sock.classList.toggle('pending',isPending);sock.classList.toggle('compatible',ok);sock.classList.toggle('incompatible',Boolean(pending)&&!isPending&&!ok);
 });
}
function linkTargetAt(x,y){
 const el=typeof document.elementFromPoint==='function'?document.elementFromPoint(x,y):null;if(!el)return null;
 return el.closest('[data-wb-socket]')||el.closest('.wb-port-row')?.querySelector('[data-wb-socket]')||null;
}
function setGhostFrom(event){
 const world=document.getElementById('wb-world');if(!world)return;
 const box=world.getBoundingClientRect();W.ghost={x:(event.clientX-box.left)/W.zoom,y:(event.clientY-box.top)/W.zoom};
 if(!W.ghostFrame)W.ghostFrame=requestAnimationFrame(()=>{W.ghostFrame=0;drawWires()});
}
function moveLink(event){
 const link=W.linkDrag,dist=Math.hypot(event.clientX-link.startX,event.clientY-link.startY);
 if(!link.active){
  if(dist<7)return;
  link.active=true;clearTimeout(W.pressTimer);hideTip();W.pendingSocket=link.ref;W.selectedEdgeId=null;
  document.body.classList.add('wb-linking');syncSocketStates();
 }
 setGhostFrom(event);
 const viewport=document.getElementById('wb-viewport');
 if(viewport){const box=viewport.getBoundingClientRect(),edge=44;
  if(event.clientX<box.left+edge)viewport.scrollLeft-=14;else if(event.clientX>box.right-edge)viewport.scrollLeft+=14;
  if(event.clientY<box.top+edge)viewport.scrollTop-=14;else if(event.clientY>box.bottom-edge)viewport.scrollTop+=14;
 }
 const target=linkTargetAt(event.clientX,event.clientY);
 document.querySelectorAll('.wb-port-row.hover-target').forEach(row=>row.classList.remove('hover-target'));
 if(target&&target.classList.contains('compatible'))target.closest('.wb-port-row')?.classList.add('hover-target');
}
function finishLink(event,cancel){
 const link=W.linkDrag;W.linkDrag=null;if(!link)return;
 clearTimeout(W.pressTimer);document.body.classList.remove('wb-linking');
 try{link.el.releasePointerCapture(link.pointerId)}catch{}
 if(!link.active)return;
 W.justDragged=true;setTimeout(()=>{W.justDragged=false},140);
 const first=W.pendingSocket,target=cancel?null:linkTargetAt(event.clientX,event.clientY);
 W.ghost=null;
 if(first&&target){const second=socketRef(target);if(second.key!==first.key){tryConnect(first,second);return}}
 W.pendingSocket=null;renderWorkspace();
}
function installTips(){
 if(window.__aharaneBuilderTips)return;window.__aharaneBuilderTips=true;
 const idle=()=>S.sub==='web-builder'&&W.draft&&!W.linkDrag?.active&&!W.drag&&!W.configNodeId;
 document.addEventListener('pointerover',event=>{
  if(!idle()||event.pointerType==='touch')return;
  const row=event.target.closest?.('.wb-port-row'),pill=event.target.closest?.('.wb-pill-main');
  if(row){const sock=row.querySelector('[data-wb-socket]');if(!sock)return;clearTimeout(tip.timer);tip.timer=setTimeout(()=>{if(idle())showTip(sock,socketTipHtml(sock))},280)}
  else if(pill){clearTimeout(tip.timer);tip.timer=setTimeout(()=>{if(idle())showTip(pill,wireTipHtml(pill.dataset.wbWire))},280)}
 });
 document.addEventListener('pointerout',event=>{
  if(event.pointerType==='touch')return;
  const from=event.target.closest?.('.wb-port-row,.wb-pill-main');if(!from)return;
  const into=event.relatedTarget?.closest?.('.wb-port-row,.wb-pill-main');if(into===from)return;
  hideTip();
 });
 document.addEventListener('focusin',event=>{const sock=event.target.closest?.('[data-wb-socket]');if(sock&&idle()&&sock.matches(':focus-visible'))showTip(sock,socketTipHtml(sock))});
 document.addEventListener('focusout',event=>{if(event.target.closest?.('[data-wb-socket]'))hideTip()});
 window.addEventListener('scroll',hideTip,true);
}
function bindBuilder(){
 const view=document.getElementById('view');if(!view)return;
 installTips();
 if(!window.__aharaneBuilderKeys){window.__aharaneBuilderKeys=true;document.addEventListener('keydown',event=>{
  if(S.sub!=='web-builder'||!W.draft||W.configNodeId)return;
  const tag=(event.target.tagName||'').toLowerCase();if(tag==='input'||tag==='textarea'||tag==='select')return;
  if(event.key==='Escape')hideTip();
  if(event.key==='Escape'&&(W.pendingSocket||W.selectedEdgeId||W.selectedNodeId)){W.pendingSocket=null;W.ghost=null;W.selectedEdgeId=null;W.selectedNodeId=null;renderWorkspace()}
  else if((event.key==='Delete'||event.key==='Backspace')&&W.selectedEdgeId){event.preventDefault();W.draft.edges=W.draft.edges.filter(edge=>edge.id!==W.selectedEdgeId);W.selectedEdgeId=null;markDirty();renderWorkspace()}
 })}
 view.onclick=async event=>{
  const button=event.target.closest('[data-wb-catalog],[data-wb-back],[data-wb-save],[data-wb-test],[data-wb-add],[data-wb-category],[data-wb-manage-engines],[data-wb-config],[data-wb-open-config],[data-wb-apply-config],[data-wb-cancel-config],[data-wb-delete-node],[data-wb-disconnect],[data-wb-remove-edge],[data-wb-modal-close],[data-wb-socket],[data-wb-new],[data-wb-fit],[data-wb-zoom],[data-wb-cancel-connect],[data-wb-scope],[data-wb-wire]');
  if(W.busy)return;
  if(!button){if(event.target.closest('#wb-viewport')&&(W.selectedNodeId||W.selectedEdgeId||W.pendingSocket)&&!W.justDragged){W.selectedNodeId=null;W.selectedEdgeId=null;W.pendingSocket=null;W.ghost=null;renderWorkspace()}return}
  if(button.dataset.wbWire&&!button.dataset.wbRemoveEdge){W.selectedEdgeId=W.selectedEdgeId===button.dataset.wbWire?null:button.dataset.wbWire;W.selectedNodeId=null;renderWorkspace();return}
  if(button.dataset.wbOpenConfig&&W.justDragged)return;
  if(button.hasAttribute('data-wb-back')){backFromWorkspace();return}
  if(button.hasAttribute('data-wb-save')){await saveWorkflow();return}
  if(button.hasAttribute('data-wb-test')){await testWorkflow();return}
  if(button.dataset.wbAdd){addNode(button.dataset.wbAdd);return}
  if(button.dataset.wbCategory){W.category=button.dataset.wbCategory;renderWorkspace();return}
  if(button.hasAttribute('data-wb-catalog')){void openCommandDirectory();return}
  if(button.hasAttribute('data-wb-manage-engines')){openWebEngineLibrary('builder');return}
  if(button.dataset.wbScope){W.configDraft.chatScope=button.dataset.wbScope;renderWorkspace();return}
  if(button.dataset.wbConfig||button.dataset.wbOpenConfig){const id=button.dataset.wbConfig||button.dataset.wbOpenConfig,node=W.draft.nodes.find(item=>item.id===id);if(node){W.selectedNodeId=id;W.selectedEdgeId=null;W.configNodeId=id;W.configDraft=clone(node.config||{});renderWorkspace()}return}
  if(button.hasAttribute('data-wb-cancel-config')){W.configNodeId=null;W.configDraft=null;renderWorkspace();return}
  if(button.hasAttribute('data-wb-modal-close')&&event.target===button){W.configNodeId=null;W.configDraft=null;renderWorkspace();return}
  if(button.hasAttribute('data-wb-apply-config')){applyNodeConfig();return}
  if(button.hasAttribute('data-wb-delete-node')){deleteConfiguredNode();return}
  if(button.hasAttribute('data-wb-disconnect')){const id=W.configNodeId;W.draft.edges=W.draft.edges.filter(edge=>edge.from!==id&&edge.to!==id);W.configNodeId=null;W.configDraft=null;W.pendingSocket=null;markDirty();renderWorkspace();return}
  if(button.dataset.wbRemoveEdge){W.draft.edges=W.draft.edges.filter(edge=>edge.id!==button.dataset.wbRemoveEdge);if(W.selectedEdgeId===button.dataset.wbRemoveEdge)W.selectedEdgeId=null;markDirty();renderWorkspace();return}
  if(button.hasAttribute('data-wb-socket')){if(W.justDragged)return;connectSockets(button);return}
  if(button.hasAttribute('data-wb-new')){if(W.dirty&&!confirm('Discard unsaved command changes and create a new command?'))return;W.draft=newDraft(W.account);W.isNew=true;W.dirty=false;W.validation=null;W.testResult=null;W.selectedNodeId=null;W.message='';renderWorkspace();return}
  if(button.hasAttribute('data-wb-fit')){fitCanvas();return}
  if(button.dataset.wbZoom){W.zoom=Math.min(1.5,Math.max(.28,W.zoom+(button.dataset.wbZoom==='+'?.1:-.1)));updateZoom();requestAnimationFrame(drawWires);return}
  if(button.hasAttribute('data-wb-cancel-connect')){W.pendingSocket=null;W.ghost=null;renderWorkspace();return}
 };
 view.onchange=event=>{
  const target=event.target;if(W.busy)return;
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
  const socket=event.target.closest('[data-wb-socket]');
  if(socket&&event.button===0&&W.draft){
   hideTip();W.linkDrag={pointerId:event.pointerId,ref:socketRef(socket),startX:event.clientX,startY:event.clientY,active:false,el:socket};
   try{socket.setPointerCapture(event.pointerId)}catch{}
   if(event.pointerType==='touch'){clearTimeout(W.pressTimer);W.pressTimer=setTimeout(()=>{if(W.linkDrag&&!W.linkDrag.active){W.justDragged=true;showTip(socket,socketTipHtml(socket));setTimeout(hideTip,2600);setTimeout(()=>{W.justDragged=false},2700)}},480)}
   return;
  }
  const splitter=event.target.closest('[data-wb-resize]');
  if(splitter){W.resizing={pointerId:event.pointerId};try{splitter.setPointerCapture(event.pointerId)}catch{}event.preventDefault();return}
  const handle=event.target.closest('[data-wb-drag]');if(!handle||event.target.closest('button'))return;
  const id=handle.dataset.wbDrag,node=W.draft?.nodes.find(item=>item.id===id);if(!node)return;
  W.drag={nodeId:id,startX:event.clientX,startY:event.clientY,startNodeX:Number(node.x)||0,startNodeY:Number(node.y)||0,moved:false};
  try{handle.setPointerCapture(event.pointerId)}catch{}event.preventDefault();
 };
 view.onpointermove=event=>{
  if(W.linkDrag){moveLink(event);return}
  if(W.pendingSocket&&!W.drag&&!W.resizing){const world=document.getElementById('wb-world');if(world){const box=world.getBoundingClientRect();W.ghost={x:(event.clientX-box.left)/W.zoom,y:(event.clientY-box.top)/W.zoom};if(!W.ghostFrame){W.ghostFrame=requestAnimationFrame(()=>{W.ghostFrame=0;drawWires()})}}return}
  if(W.resizing){
   const layout=view.querySelector('.wb-builder-layout'),rect=layout?.getBoundingClientRect();
   if(rect&&rect.height>0){W.workspaceFraction=Math.min(.72,Math.max(.28,(event.clientY-rect.top)/rect.height));applyPaneSplit();requestAnimationFrame(drawWires)}
   return;
  }
  if(!W.drag)return;const node=W.draft?.nodes.find(item=>item.id===W.drag.nodeId);if(!node)return;
  const dx=(event.clientX-W.drag.startX)/W.zoom,dy=(event.clientY-W.drag.startY)/W.zoom;
  if(Math.abs(dx)+Math.abs(dy)>3)W.drag.moved=true;
  const cardSize=view.querySelector('[data-wb-node="'+CSS.escape(node.id)+'"]');
  node.x=Math.min(2400-(cardSize?.offsetWidth||200),Math.max(8,Math.round(W.drag.startNodeX+dx)));
  node.y=Math.min(1800-(cardSize?.offsetHeight||150),Math.max(8,Math.round(W.drag.startNodeY+dy)));
  const card=view.querySelector('[data-wb-node="'+CSS.escape(node.id)+'"]');if(card){card.style.left=node.x+'px';card.style.top=node.y+'px'}drawWires();
 };
 view.onpointerup=event=>{if(W.linkDrag){finishLink(event,false);return}if(W.resizing){W.resizing=null;return}if(W.drag){if(W.drag.moved){markDirty();W.justDragged=true;setTimeout(()=>{W.justDragged=false},80)}W.drag=null}};
 view.onpointercancel=event=>{if(W.linkDrag){finishLink(event,true);return}if(W.resizing){W.resizing=null;return}if(W.drag){markDirty();W.drag=null}};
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
 if(W.busy)return;
 if(W.isNew||W.dirty){note('Save this revision before testing it.','error');return}
 W.busy=true;W.message='Running safe test…';renderWorkspace();
 try{W.testResult=await api('visual-commands/'+encodeURIComponent(W.draft.id)+'/test',{method:'POST',body:{}});W.message='Safe test completed. Live WhatsApp actions are suppressed.';W.messageKind='success'}
 catch(error){W.message=error.message;W.messageKind='error'}
 finally{W.busy=false;renderWorkspace()}
}
function renderEngineHeader(){
 return '<header class="wb-topbar"><button type="button" class="wb-back" data-engine-back><span>‹</span> '+(W.engineReturn==='builder'?'Command Builder':'Files')+'</button><div class="wb-brand"><small>REUSABLE CAPABILITIES</small><h1>Engine library</h1></div><div class="wb-top-actions"><button type="button" class="wb-action secondary" data-engine-studio>Node Studio</button><button type="button" class="wb-action secondary" data-engine-refresh '+(W.engineBusy?'disabled':'')+'>Reload server nodes</button><button type="button" class="wb-action primary" data-engine-new>＋ Create Engine</button></div></header>';
}
function renderEngineList(){
 const rows=W.engines.filter(item=>!W.engineSearch||String(item.name+' '+item.id).toLowerCase().includes(W.engineSearch.toLowerCase()));
 const packReport=W.nodePackReport||{};
 const packErrors=Array.isArray(packReport.errors)?packReport.errors:[];
 const packSummary=(Number(packReport.packs?.length)||0)+' packs · '+(Number(packReport.loadedEngines)||0)+' installed · '+(Number(packReport.updatedEngines)||0)+' updated · '+(Number(packReport.unchangedEngines)||0)+' unchanged';
 return renderEngineHeader()+'<div class="wb-engine-intro"><h2>Engines</h2><p>Reusable JavaScript capabilities for your commands. Engines run in Aharane’s restricted server-side runtime; the browser never evaluates Engine source. Server-managed node packs are JSON files in <code>DATA_DIR/node-packs</code>. Edit them on your server, then reload the library here. Node code stays inside the Engine sandbox and can use only explicitly approved capabilities.</p><p class="wb-muted">'+esc(packSummary)+'</p>'+(packErrors.length?'<div class="wb-inline-message error">'+packErrors.map(item=>esc((item.file?item.file+': ':'')+item.error)).join('<br>')+'</div>':'')+'</div>'+(W.engineMessage?'<div class="wb-inline-message error">'+esc(W.engineMessage)+'</div>':'')+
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
 return '<section class="wb-engine-detail"><div class="wb-engine-detail-head"><div><small>ENGINE DETAILS</small><h2>'+esc(manifest.name)+'</h2><p>'+esc(manifest.id)+' · version '+esc(manifest.version)+' · revision '+esc(engine.revision||1)+'</p></div><div><button class="wb-action secondary" data-engine-edit>Edit</button> <button class="wb-action danger" data-engine-delete>Delete</button></div></div><p>'+esc(manifest.description||'Reusable capability executed by the server-side sandbox.')+'</p>'+
 '<div class="wb-engine-ports"><section><b>Inputs</b>'+(manifest.inputs||[]).map(port=>'<span>'+esc(port.id)+' · '+esc(port.type)+(port.required===false?' · optional':' · required')+'</span>').join('')+'</section><section><b>Outputs</b>'+(manifest.outputs||[]).map(port=>'<span>'+esc(port.id)+' · '+esc(port.type)+'</span>').join('')+'</section></div>'+
 '<h3>Sandbox capabilities</h3><pre class="wb-json">'+esc(JSON.stringify(W.caps?.capabilities||{permissions:manifest.permissions||[],allowedHosts:manifest.allowedHosts||[]},null,2))+'</pre>'+
 (W.caps?.diagnostics?.findings?.length?'<h3>Static diagnostics</h3>'+W.caps.diagnostics.findings.map(item=>'<div class="wb-config-note">'+esc(item.severity+' · '+item.message)+'</div>').join(''):'')+
 '<label class="wb-config-field"><span>Safe test inputs (JSON)</span><textarea id="wb-engine-inputs" rows="4">'+esc(W.engineTestInputs||'{}')+'</textarea></label><div class="wb-engine-detail-actions"><button class="wb-action primary" data-engine-run>Run saved revision in sandbox</button><button class="wb-action secondary" data-engine-list>Back to library</button></div>'+
 (W.engineResult?'<h3>Latest safe test result</h3><pre class="wb-json">'+esc(JSON.stringify(W.engineResult,null,2))+'</pre>':'')+'<p class="wb-engine-safety">Tests run a saved immutable Engine revision. Source is never evaluated in this browser.</p></section>';
}
function renderEnginePage(){if(W.engineMode==='list')return renderEngineList();if(W.engineMode==='editor')return renderEngineHeader()+renderEngineEditor();return renderEngineHeader()+(W.engine?renderEngineDetail():'<div class="wb-loading">'+esc(W.engineMessage||'Loading Engine details…')+'</div>')}
async function loadEngines(){
 if(W.engineBusy)return;W.engineBusy=true;renderWorkspace();
 try{
  const [result,packs]=await Promise.all([api('engines'),api('node-packs')]);
  W.engines=Array.isArray(result.engines)?result.engines:[];W.nodePackReport=packs;W.enginesReady=true;W.engineMessage='';
 }catch(error){W.enginesReady=true;W.engineMessage=error.message}
 finally{W.engineBusy=false;renderWorkspace()}
}
async function reloadServerNodes(){
 if(W.engineBusy)return;W.engineBusy=true;W.engineMessage='Reloading server-managed nodes…';renderWorkspace();
 try{
  const report=await api('node-packs/reload',{method:'POST',body:{}});
  W.nodePackReport=report;
  const engines=await api('engines');W.engines=Array.isArray(engines.engines)?engines.engines:[];W.enginesReady=true;
  if(W.engineReturn==='builder'){
   const builder=await api('visual-commands?account='+encodeURIComponent(W.account));
   W.groups=Array.isArray(builder.library)?builder.library:W.groups;
   W.customNodes=Array.isArray(builder.customNodes)?builder.customNodes:W.customNodes;
  }
  const errors=Array.isArray(report.errors)?report.errors:[];
  W.engineMessage=errors.length?'Reload completed with '+errors.length+' pack error(s).':
   'Server nodes reloaded: '+report.loadedEngines+' installed, '+report.updatedEngines+' updated, '+report.unchangedEngines+' unchanged.';
 }catch(error){W.engineMessage=error.message}
 finally{W.engineBusy=false;renderWorkspace()}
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
  const button=event.target.closest('[data-engine-back],[data-engine-studio],[data-engine-list],[data-engine-refresh],[data-engine-new],[data-engine-open],[data-engine-edit],[data-engine-cancel],[data-engine-save],[data-engine-delete],[data-engine-run]');
  if(!button)return;
  if(button.hasAttribute('data-engine-studio')){openNodeStudio();return}
  if(button.hasAttribute('data-engine-back')){if(W.engineReturn==='builder'){S.sub='web-builder';renderWorkspace()}else backFromWorkspace();return}
  if(button.hasAttribute('data-engine-list')){W.engineMode='list';W.engine=null;W.caps=null;W.engineResult=null;renderWorkspace();return}
  if(button.hasAttribute('data-engine-refresh')){await reloadServerNodes();return}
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