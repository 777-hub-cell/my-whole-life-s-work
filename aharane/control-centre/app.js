
const $=s=>document.querySelector(s),esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const I={lock:'<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>',vn:'<path d="M9 18V6l10-2v12M9 18a3 3 0 11-3-3 3 3 0 013 3zM19 16a3 3 0 11-3-3 3 3 0 013 3z"/>',cfg:'<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',grp:'<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0112 0M16 5a3 3 0 010 6M18 14a5 5 0 013 6"/>',home:'<path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z"/>',files:'<path d="M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',env:'<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',chats:'<path d="M4 5h16v11H9l-5 4z"/>',more:'<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',file:'<path d="M6 3h8l5 5v13H6zM14 3v5h5"/>',pin:'<path d="m8 4 8 0-1 6 3 3v2H6v-2l3-3zM12 15v5"/>',mute:'<path d="M4 10v4h4l5 4V6l-5 4H4zM17 9l5 6M22 9l-5 6"/>',close:'<path d="M6 6l12 12M18 6 6 18"/>'};
const ico=k=>`<svg viewBox="0 0 24 24">${I[k]}</svg>`;
let fs={admin:{'auth.js':"module.exports = (id) => OWNERS.includes(id);\n"},media:{},commands:{'anime.js':"module.exports = async (client, message) => {\n  await message.reply('Anime search');\n};\n",'help.js':"module.exports = async (client, message) => {\n  await message.reply('Type .menu for commands');\n};\n",'ping.js':"const command = {\n  name: 'ping',\n  description:\n    'Check bot status',\n  async execute(client, message) {\n    const start = Date.now();\n    await message.reply(\n      'Bot is online!'\n    );\n  }\n};",'play.js':"const command = {\n  name: 'play',\n  description: 'Play a track',\n  async execute(client, message, args) {\n    await message.reply(`Searching for ${args.join(' ')}`);\n  }\n};",'sticker.js':"const command = {\n  name: 'sticker',\n  description: 'Turn an image into a sticker',\n  async execute(client, message) {\n    const media = await message.downloadMedia();\n    await message.reply(media, { asSticker: true });\n  }\n};",'menu.js':"module.exports = async (client, message) => {\n  await message.reply('Aharane menu');\n};\n"},plugins:{},'config.js':"module.exports = {\n  name: 'Aharane',\n  prefix: '.',\n  port: 8790\n};\n",'index.js':"const config = require('./config');\nconsole.log(`${config.name} is starting`);\n",'package.json':'{\n  "name": "aharane",\n  "version": "1.0.0",\n  "main": "index.js"\n}\n','README.md':"# Aharane\nPrivate WhatsApp bot.\n"};
let envs=[{k:'BOT_NAME',v:'Aharane'},{k:'PREFIX',v:'.'},{k:'OWNER_NUMBER',v:'2348012345678'},{k:'MODE',v:'private'},{k:'AUTO_READ',v:'true'},{k:'SHOW_TYPING',v:'true'},{k:'REJECT_CALLS',v:'true'},{k:'ALWAYS_ONLINE',v:'false'},{k:'COMMAND_COOLDOWN',v:'3'},{k:'WELCOME_MESSAGE',v:'Welcome, @user! Type .menu to see what I can do.'},{k:'SESSION_SECRET',v:'k29x-83hd-77qa',s:1},{k:'MEGA_EMAIL',v:''},{k:'MEGA_PASSWORD',v:'',s:1},{k:'PORT',v:'8790'},{k:'LOG_LEVEL',v:'info'}],envDirty=false,show={};
let chats=[{n:'Mira',m:[['i','Hey, are you around?'],['o','Yes, I’m here.']]},{n:'Quincy',m:[['i','Did the menu update go out?']]},{n:'Family group',m:[['i','Dinner at 7?']]},{n:'Work group',m:[['i','Standup moved to 10.']]}];
let S={tab:'home',path:[],open:['commands/ping.js','commands/play.js','commands/sticker.js'],cur:'commands/ping.js',sel:{},ex:false,xp:{commands:true},pn:false,pt:'p',pr:[],q:'',cq:'',run:true,t0:Date.now()-(3*864e5+4*36e5),ed:false,chat:null};
let bars=Array.from({length:24},(_,i)=>20+Math.round(Math.abs(Math.sin(i*1.3))*60+Math.random()*20));
let logs=[['Almighty session connected'],['Bot service started'],['Loaded 24 commands']];
const T={home:'Home',files:'Files',env:'ENV',chats:'Chats',more:'More'};
const accts=[{n:'Almighty',d:'Private account',on:1,slot:'private'},{n:'Balance',d:'Public account',on:0,slot:'public'}];
function save(k,v){try{localStorage.setItem(k,v)}catch(e){}}
function toast(t){const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(toast.h);toast.h=setTimeout(()=>e.classList.remove('on'),1800)}
function sheet(h){$('#sheet').innerHTML=h;$('#scrim').classList.add('open')}
function closeSheet(){$('#scrim').classList.remove('open')}
$('#scrim').onclick=e=>{if(e.target.id==='scrim')closeSheet()};
document.addEventListener('keydown',e=>{if(MV&&!$('#scrim').classList.contains('open')){if(e.key==='Escape')closeMv();else if(e.key==='ArrowRight')mvGo(1);else if(e.key==='ArrowLeft')mvGo(-1);else if(e.key===' '){const v=$('#mvvid');if(v){e.preventDefault();v.paused?v.play():v.pause()}}return}if(e.key==='Escape'){closeSheet();closePop()}});
function ask(title,val,cta,cb){sheet(`<h3>${title}</h3><form id="af"><input class="field" id="av" value="${esc(val)}" autocomplete="off" aria-label="${title}"><div class="btns"><button type="button" class="btn" onclick="closeSheet()">Cancel</button><button class="btn p">${cta}</button></div></form>`);const i=$('#av');i.focus();i.select();$('#af').onsubmit=e=>{e.preventDefault();const v=i.value.trim();if(v){closeSheet();cb(v)}}}
const node=p=>p.reduce((o,k)=>o[k],fs);
function getFile(p){const a=p.split('/'),n=a.pop();return[node(a),n]}
function up(){const s=Math.floor((Date.now()-S.t0)/1e3),d=Math.floor(s/86400),h=String(Math.floor(s%86400/3600)).padStart(2,'0'),m=String(Math.floor(s%3600/60)).padStart(2,'0'),x=String(s%60).padStart(2,'0');return`${d}d ${h}:${m}:${x}`}
function pill(){
 const p=$('#pill');
 if(!p)return;
 const showStatus=S.tab==='home'&&!S.sub;
 p.hidden=!showStatus;
 if(!showStatus)return;
 const label=S.botStatusLabel||(S.run?'At least one bot online':'Bots offline');
 p.className='stbtn '+(S.run?'running':'offline');
 p.setAttribute('aria-label',label);
 p.title=label;
 p.innerHTML='<i class="st '+(S.run?'live':'off')+'"></i><span>'+label+'</span>';
 p.onclick=()=>go('home');
}
function go(t){S.tab=t;S.ed=false;S.sub=null;NK='tab';render();scrollTo(0,0)}
function nav(){$('#nav').innerHTML=Object.keys(T).map(k=>`<button class="${S.tab===k?'on':''}" onclick="go('${k}')" ${S.tab===k?'aria-current="page"':''}>${ico(k)}${T[k]}</button>`).join('')}
function render(){nav();pill();const v=$('#view');v.className='pg';v.innerHTML=({home:()=>S.sub==='cfg'?cfgV():S.sub==='acc'?accV():S.sub==='pair'?pairV():home(),files:filesV,env:envV,chats:chatsV,more:()=>S.sub==='chatappearance'&&window.chatAppearanceViewP?window.chatAppearanceViewP():S.sub==='ap'?apV():S.sub==='act'?actV():S.sub==='stor'?storV():moreV()})[S.tab]();bind();wsDraw();syncNav()}
function home(){return`<h1>Welcome back</h1><p class="sub">Your private bot workspace.</p>
<div class="card hero ${S.run?'':'off-state'}"><div class="state" style="display:flex;align-items:center;gap:10px"><i class="st ${S.run?'live':'off'}" role="img" aria-label="${S.run?'Running':'Stopped'}"></i>Aharane bot</div><div class="up">${S.run?'Up <span id="up">'+up()+'</span>':'&nbsp;'}</div>
<div class="bars" aria-hidden="true">${bars.map(b=>`<i style="height:${S.run?b:6}%"></i>`).join('')}</div><div class="cap"><span>Messages handled, last 24 hours</span><b>${S.run?bars.reduce((a,b)=>a+b*3,0).toLocaleString():0}</b></div>
<div class="btns">${S.run?`<button class="btn" onclick="svc('restart')">Restart</button><button class="btn d" onclick="svc('stop')">Stop</button>`:`<button class="btn p" onclick="svc('start')">Start bot</button>`}</div></div>
<h2>Accounts</h2><div class="card list">${accts.map((a,i)=>`<button class="row" onclick="openPair(${i})"><span class="av">${a.n[0]}</span><div class="grow"><div class="t">${a.n}</div><div class="d">${a.d}</div></div><i class="st ${a.on?'':'off'}" role="img" aria-label="${a.on?'Connected':'Offline'}"></i><span class="d">›</span></button>`).join('')}</div>
<h2>Setup</h2><div class="card list"><button class="row" onclick="openCfg()"><span class="ic">${ico('cfg')}</span><span class="grow"><div class="t">Configuration</div><div class="d">Prefix, access and bot behavior</div></span><span class="d">›</span></button></div><h2>Recent activity <button class="btn sm" onclick="go('more');openAct()">View all</button></h2><div class="card log" id="log">${logs.map(l=>`<div><b>${l[1]||'now'}</b>  ${esc(l[0])}</div>`).join('')}</div>
`}
function svc(a){if(a==='stop'){S.run=false;logs.unshift(['Service stopped',clock()])}else if(a==='start'){S.run=true;S.t0=Date.now();logs.unshift(['Service started',clock()])}else{S.t0=Date.now();logs.unshift(['Service restarted',clock()])}toast(a==='stop'?'Bot stopped':a==='start'?'Bot started':'Bot restarted');render()}
const clock=()=>new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
function sorted(o){return Object.keys(o).sort((a,b)=>(typeof o[b]==='object')-(typeof o[a]==='object')||a.localeCompare(b))}
function filesV(){const d=node(S.path),q=S.q.toLowerCase(),ks=sorted(d).filter(k=>k.toLowerCase().includes(q));
const empty= q
 ? `<div class="files-empty"><span class="files-empty-mark">${ico('files')}</span><strong>No files found</strong><p>Try a different name or clear your search.</p><button class="btn sm" id="clear-file-search">Clear search</button></div>`
 : `<div class="files-empty"><span class="files-empty-mark">${ico('files')}</span><strong>This folder is empty</strong><p>Create a file or folder, or upload your existing bot source.</p><button class="btn p sm" onclick="mk('file')">Create file</button></div><div class="editor-quick"><span><b>Code editor</b><small>Open your source editor</small></span><button class="btn sm" onclick="S.ed=true;render()">Open editor</button></div>`;
return`<h1>Files</h1><p class="sub">Browse and edit Aharane source files.</p><input class="field" id="fq" placeholder="Search files and folders" aria-label="Search files" value="${esc(S.q)}">
<div class="btns" style="margin:12px 0 0;flex-wrap:wrap"><button class="btn sm" onclick="mk('file')">New file</button><button class="btn sm" onclick="$('#upl').click()">Upload</button><button class="btn sm" onclick="mk('dir')">New folder</button><button class="btn sm" id="export-bot-source">Export Bot Source</button></div>
<div class="crumbs" style="flex:1;min-width:0"><button onclick="cd(-1)">root</button>${S.path.map((p,i)=>`<span>/</span><button onclick="cd(${i})">${esc(p)}</button>`).join('')}</div>
${selBar(d,ks)}<div class="card list file-list">${ks.length?ks.map(k=>{const dir=typeof d[k]==='object';return`<div class="row" style="padding:0 4px 0 14px"><input type="checkbox" class="ck" data-ck="${esc(k)}" ${S.sel[k]?'checked':''} aria-label="Select ${esc(k)}"><button class="row" style="border:0;padding:8px 0" data-open="${esc(k)}"><span class="ic ${dir?'dir':''}">${dir?ico('files'):(thumb(d[k])||ico('file'))}</span><span class="grow"><div class="t">${esc(k)}</div><div class="d">${dir?'Open folder':(window.AharaneFileMeta?.([...S.path,k].join('/'))?.size!=null?fsz(window.AharaneFileMeta([...S.path,k].join('/')).size):(mediaInfo(d[k])||d[k].length+' characters'))}</div></span></button><button class="more" data-m="${esc(k)}" aria-label="Actions for ${esc(k)}">⋮</button></div>`}).join(''):empty}</div>`}
function cd(i){S.path=i<0?[]:S.path.slice(0,i+1);S.q='';S.sel={};render()}
function mk(t){ask(t==='dir'?'New folder':'New file','',"Create",n=>{const d=node(S.path);if(d[n]!==undefined)return toast('That name already exists');d[n]=t==='dir'?{}:'';toast('Created '+n);render()})}
function openF(k){const mv=node(S.path)[k];if(typeof mv==='string'&&mv.startsWith('@media:'))return openMedia(k);const p=[...S.path,k].join('/');if(!S.open.includes(p))S.open.push(p);S.cur=p;S.ed=true;S.tab='files';render()}
const selK=d=>Object.keys(S.sel).filter(k=>S.sel[k]&&d[k]!==undefined);
function selBar(d,ks){S.ks=ks;const n=selK(d).length;if(!ks.length&&!n)return '';return`<div class="sel">${ks.length?`<label><input type="checkbox" class="ck" id="ca" ${ks.every(k=>S.sel[k])?'checked':''}> Select all</label>`:''}<span class="grow"></span>${n?`<span class="d">${n} selected</span><button class="btn sm" id="bm">Move</button><button class="btn sm" id="bz">ZIP</button><button class="btn sm d" id="bd">Delete</button>`:''}</div>`}
function selUI(){const d=node(S.path);$('.sel').outerHTML=selBar(d,S.ks);bindSel()}
function bindSel(){const d=node(S.path),ca=$('#ca');if(ca)ca.onchange=()=>{S.ks.forEach(k=>S.sel[k]=ca.checked);document.querySelectorAll('[data-ck]').forEach(c=>c.checked=ca.checked);selUI()};
const bd=$('#bd');if(bd)bd.onclick=()=>{const n=selK(d);sheet(`<h3>Delete ${n.length} item${n.length>1?'s':''}?</h3><p class="sub">This removes them from the bot’s files.</p><div class="btns"><button class="btn" onclick="closeSheet()">Cancel</button><button class="btn d" id="m5">Delete</button></div>`);$('#m5').onclick=()=>{n.forEach(k=>delete d[k]);S.sel={};closeSheet();toast('Deleted '+n.length);render()}};
const bz=$('#bz');if(bz)bz.onclick=()=>{const o={};selK(d).forEach(k=>o[k]=d[k]);exportZip(o,'aharane-selection.zip')};
const bm=$('#bm');if(bm)bm.onclick=()=>ask('Move to folder (e.g. commands, or root)','','Move',v=>moveTo(selK(d),d,v))}
function moveTo(ns,d,v){const parts=v==='root'||v==='/'?[]:v.split('/').filter(Boolean);let t;try{t=node(parts)}catch(e){}if(!t||typeof t!=='object')return toast('Folder not found');if(t===d)return toast('Already in that folder');if(ns.some(k=>typeof d[k]==='object'&&within(d[k],t)))return toast('Can’t move a folder into itself');if(ns.some(k=>t[k]!==undefined))return toast('A name already exists there');ns.forEach(k=>{t[k]=d[k];delete d[k]});S.sel={};toast('Moved '+ns.length);render()}
async function exportZip(){return toast('Connect to Aharane to export selected source files. The live Studio creates the ZIP on the server.')}
const PD={theme:'system',accent:'',zoom:1,rad:1,dn:1,et:'dark',ef:14,ln:1},ACC=[['Teal',''],['Blue','#2f6fed'],['Violet','#7c4dff'],['Orange','#e8590c'],['Rose','#d6336c'],['Slate','#5b6b72']];
let P=Object.assign({},PD);
try{const raw=localStorage.getItem('aharane-prefs');if(raw)Object.assign(P,JSON.parse(raw));else{const t=localStorage.getItem('aharane-theme');if(t)P.theme=t.toLowerCase()}}catch(e){}
const LH=()=>Math.round(P.ef*1.5);
function applyPrefs(){if(P.et==='midnight')P.et='amoled';const r=document.documentElement,s=r.style;P.theme==='system'?r.removeAttribute('data-theme'):r.dataset.theme=P.theme;
if(P.accent){const h=P.accent,n=parseInt(h.slice(1),16),l=((n>>16&255)*.299+(n>>8&255)*.587+(n&255)*.114)/255;s.setProperty('--acc',h);s.setProperty('--on',l>.6?'#0b1210':'#fff');s.setProperty('--soft','color-mix(in srgb,'+h+' 16%,var(--surf))')}else['--acc','--on','--soft'].forEach(k=>s.removeProperty(k));
s.setProperty('--zm',P.zoom);s.setProperty('--rs',P.rad);s.setProperty('--dn',P.dn);s.setProperty('--efp',P.ef+'px');s.setProperty('--lh',LH()+'px');
const w=$('#ws');if(w){w.dataset.et=P.et;w.dataset.ln=P.ln?'on':'off'}
try{localStorage.setItem('aharane-prefs',JSON.stringify(P))}catch(e){}}
applyPrefs();
function h2x(h,s,l){s/=100;l/=100;const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l),f=n=>l-a*Math.max(-1,Math.min(k(n)-3,Math.min(9-k(n),1)));return'#'+[f(0),f(8),f(4)].map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('')}
function x2h(hex){const n=parseInt(hex.slice(1),16),r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255,mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2,d=mx-mn;let h=0,s=0;if(d){s=d/(1-Math.abs(2*l-1));h=mx===r?((g-b)/d+(g<b?6:0)):mx===g?(b-r)/d+2:(r-g)/d+4;h*=60}return[Math.round(h),Math.round(s*100),Math.round(l*100)]}
function cpanel(){const c=P.accent||'#0e7a5c',[h,s,l]=x2h(c),sl=(id,t,max,v,bg)=>`<label class="cl">${t}<input type="range" id="${id}" min="0" max="${max}" value="${v}" style="background:${bg}"></label>`;return`<div class="cp"><div class="cpt"><span class="cprev" id="cprev" style="background:${c}"></span><input class="field" id="chex" value="${c}" maxlength="7" autocapitalize="off" spellcheck="false" aria-label="Hex color"></div>${sl('cph','Hue',360,h,'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)')}${sl('cps','Saturation',100,s,'linear-gradient(90deg,'+h2x(h,0,l)+','+h2x(h,100,l)+')')}${sl('cpl','Lightness',100,l,'linear-gradient(90deg,#000,'+h2x(h,s,50)+',#fff)')}</div>`}
const fmtS=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
const genPin=()=>{const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<8;i++)s+=a[Math.floor(Math.random()*a.length)];return s};
function qrSvg(t){try{const q=qrcode(0,'M');q.addData(t);q.make();const n=q.getModuleCount();let p='';for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))p+=`M${c},${r}h1v1h-1z`;return`<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="Pairing QR code"><path d="${p}" fill="#000"/></svg>`}catch(e){return'<div class="empty">QR code unavailable</div>'}}
function newQr(){S.qs='aharane-'+Math.random().toString(36).slice(2,12)+'-'+Date.now();S.qt=60;const b=$('#qrbox');if(b)b.innerHTML=qrSvg(S.qs);const t=$('#qrt');if(t)t.textContent=S.qt}
function openAcc(){S.sub='acc';render();scrollTo(0,0)}
function openPair(i){S.pi=i;S.pm=S.pm||'pin';S.pin=null;S.qs=null;S.qx=0;S.sub='pair';render();scrollTo(0,0)}
function newAcc(){ask('Account name','','Continue',n=>{accts.push({n,d:'Linked account',on:0});openPair(accts.length-1)})}
function unlink(i){sheet(`<h3>Unlink ${esc(accts[i].n)}?</h3><p class="sub">The bot will stop using this number until you pair it again.</p><div class="btns"><button class="btn" onclick="closeSheet()">Cancel</button><button class="btn d" id="ul">Unlink</button></div>`);$('#ul').onclick=()=>{accts[i].on=0;closeSheet();toast('Account unlinked');render()}}
function finishPair(){const a=accts[S.pi];a.on=1;toast(a.n+' linked');S.sub=null;render()}
function accV(){return`<button class="btn sm" onclick="S.sub=null;render()">Close</button><h1 style="margin-top:14px">Accounts</h1><p class="sub">Link and manage the WhatsApp numbers your bot runs on.</p><div class="card list">${accts.map((a,i)=>`<div class="row"><span class="av">${esc(a.n[0])}<i class="st av-dot ${a.on?'':'off'}" role="img" aria-label="${a.on?'Connected':'Offline'}"></i></span><div class="grow"><div class="t">${esc(a.n)}</div><div class="d">${esc(a.d)}</div></div><button class="btn sm ${a.on?'':'p'}" onclick="openPair(${i})">${a.on?'Re-link':'Pair'}</button>${a.on?`<button class="btn sm d" onclick="unlink(${i})">Unlink</button>`:''}</div>`).join('')}</div><div class="btns"><button class="btn p" onclick="newAcc()">Add account</button></div>`}
function qrOld(){return`<div class="qrw" id="qrbox">${qrSvg(S.qs)}</div><p class="d" style="text-align:center;margin:14px 0 0;white-space:normal">New code in <b id="qrt">${S.qt}</b>s <button class="btn sm" onclick="newQr()" style="margin-left:6px">Refresh</button></p><p class="d" style="text-align:center;margin:8px 0 0;white-space:normal">Preview code. Your live bot supplies the real one.</p>`}
function reqOk(){const w=S.lr?Math.ceil((30000-(Date.now()-S.lr))/1000):0;if(w>0){toast('Wait '+w+'s before requesting another code');return false}S.lr=Date.now();return true}
function qrPane(){if(!S.qs)return`<div class="empty" style="padding:6px 0 16px">${S.qx?'That QR code expired.':'No number needed. Scan it from the phone you want to link.'}</div><button class="btn p" style="width:100%" id="gqr">${S.qx?'Get new QR code':'Get QR code'}</button><p class="d" style="text-align:center;margin:12px 0 0;white-space:normal">Request a code only when you’re ready to link.</p>`;
return`<div class="qrw" id="qrbox">${qrSvg(S.qs)}</div><p class="d" style="text-align:center;margin:14px 0 0">Expires in <b id="qrt">${S.qt}</b>s</p><p class="d" style="text-align:center;margin:8px 0 0;white-space:normal">Preview code. Your live bot supplies the real one.</p>`}
function pinOld(){if(!S.pin)return`<label for="pnum" class="t" style="display:block;margin-bottom:8px">Phone number to link</label><input class="field" id="pnum" inputmode="numeric" placeholder="2348012345678" value="${esc(S.pnum||'')}" autocomplete="off"><p class="d" style="white-space:normal;margin:8px 0 14px">Digits only, with country code.</p><button class="btn p" style="width:100%" id="gpin">Get pairing code</button>`;
return`<div class="d" style="text-align:center;white-space:normal">Enter this code on ${esc(S.pnum)}</div><div class="pin" role="img" aria-label="Pairing code ${S.pin.split('').join(' ')}">${[...S.pin].map((c,i)=>(i===4?'<span class="pd">-</span>':'')+'<b>'+c+'</b>').join('')}</div><div class="btns" style="justify-content:center"><button class="btn" id="cpin">Copy code</button><button class="btn" id="npin">New code</button></div><p class="d" style="text-align:center;margin:12px 0 0">Expires in <b id="pint">${fmtS(S.pt)}</b></p><p class="d" style="text-align:center;margin:8px 0 0;white-space:normal">Preview code. Your live bot supplies the real one.</p>`}
function ownerNum(){const a=accts[S.pi]||accts[0],x=envs.find(e=>e.k===(a.slot==='public'?'PUBLIC_NUMBER':'OWNER_NUMBER'));return x?x.v.replace(/\D/g,''):''}
function pinPane(){const o=ownerNum();if(!o)return`<div class="empty" style="padding:8px 0 16px">Add the ${accts[S.pi].slot==='public'?'public account':'owner'} number in Configuration to get a pairing code.</div><button class="btn p" style="width:100%" onclick="cfgFor(${S.pi})">Open Configuration</button>`;
if(!S.pin)return`<div class="d" style="text-align:center;margin-bottom:14px">For +${o}</div><button class="btn p" style="width:100%" id="gpin">Get pairing code</button><p class="d" style="text-align:center;margin:12px 0 0;white-space:normal">Request a code only when you’re ready to link.</p>`;
return`<div class="d" style="text-align:center;white-space:normal">Code for +${o}</div><div class="pin" role="img" aria-label="Pairing code ${S.pin.split('').join(' ')}">${[...S.pin].map((c,i)=>(i===4?'<span class="pd">-</span>':'')+'<b>'+c+'</b>').join('')}</div><div class="btns" style="justify-content:center"><button class="btn" id="cpin">Copy code</button><button class="btn" id="npin">New code</button></div><p class="d" style="text-align:center;margin:12px 0 0">Expires in <b id="pint">${fmtS(S.pt)}</b></p><p class="d" style="text-align:center;margin:8px 0 0;white-space:normal">Preview code. Your live bot supplies the real one.</p>`}
function pairV(){
const a=accts[S.pi],m=S.pm,qr=m==='qr';
const steps=qr
?['Open WhatsApp on the phone you want to link.','Go to Settings, then Linked devices.','Choose Link a device and scan the QR code shown here.']
:['Open WhatsApp on the phone you want to link.','Go to Settings, then Linked devices.','Choose Link with phone number instead and enter the pairing code.'];
return`<div class="pair-heading"><div><p class="eyebrow">WHATSAPP CONNECTION</p><h1>Link ${a.slot==='public'?'public':'private'} account</h1><p class="sub"><i class="st ${a.on?'':'off'}" role="img" aria-label="${a.on?'Connected':'Offline'}"></i> Choose how to link this number.</p></div><button class="close-page" onclick="S.sub=null;render()" aria-label="Close pairing page" title="Close">${ico('close')}</button></div>
<div class="seg pair-method"><button class="${m==='pin'?'on':''}" data-pm="pin">Pairing code</button><button class="${m==='qr'?'on':''}" data-pm="qr">QR code</button></div>
<div class="pair-layout"><div class="card pair-code-card">${qr?qrPane():pinPane()}</div>
<section class="card pair-steps"><h2>How to connect</h2><ol>${steps.map((step,i)=>`<li><span class="step-num">${i+1}</span><span>${step}</span></li>`).join('')}</ol><p>Only approve the pairing request on your own phone. Keep your QR code and pairing code private.</p></section></div>
<div class="pair-actions"><button class="btn" onclick="S.sub=null;render()">Close</button>${a.on?'<button class="btn d" onclick="unlink('+S.pi+')">Unlink account</button>':''}</div>`;
}

const LOGS=[];let lid=0,VNI=null,VR=1,REC=null,REC_HOLD=false,REC_REQUEST=false;
function pushLog(lv,src,msg,det,ts){LOGS.unshift({id:++lid,ts:ts||Date.now(),lv,src,msg,det});if(LOGS.length>500)LOGS.pop();if(S.tab==='more'&&S.sub==='act'&&!S.lp&&$('#lg'))lgDraw()}
(function(){const T=[['info','cmd','Command .ping ran'],['info','msg','Message handled'],['info','cmd','Command .menu ran'],['info','session','Session keep-alive'],['info','msg','Menu sent to a chat'],['warn','session','Slow response from WhatsApp (1.8s)'],['info','system','Config reloaded'],['warn','cmd','Command .play timed out'],['error','system','Message send failed','Error: Connection Closed\n  at sendMessage (lib/socket.js:212)\nRetrying in 5s'],['info','system','Bot service started']];let t=Date.now()-6*36e5,x=7;const a=[];while(t<Date.now()-30000){x=(x*9301+49297)%233280;const e=T[x%T.length];a.push({id:++lid,ts:t,lv:e[0],src:e[1],msg:e[2],det:e[3]});t+=60000+(x%240000)}a.reverse();LOGS.push(...a)})();
const lgF=()=>{const q=(S.lq||'').toLowerCase(),f=S.lf||'all';return LOGS.filter(l=>(f==='all'||l.lv===f)&&(!q||(l.msg+' '+l.src).toLowerCase().includes(q)))};
const lgText=a=>a.map(l=>`${new Date(l.ts).toISOString()} ${l.lv.toUpperCase()} [${l.src}] ${l.msg}${l.det?'\n'+l.det:''}`).join('\n');
async function saveFile(name,blob){try{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);toast('Download started')}catch(e){toast('Download unavailable')}}
function openAct(){S.sub='act';S.lq='';S.lf='all';S.ln=60;S.lp=false;render();scrollTo(0,0)}
function actV(){const cnt=k=>LOGS.filter(l=>k==='all'||l.lv===k).length;return`<button class="btn sm" onclick="S.sub=null;render()">Close</button><h1 style="margin-top:14px">Activity and logs</h1><p class="sub" id="lgsub"></p><input class="field" id="lq" placeholder="Search logs" aria-label="Search logs" value="${esc(S.lq||'')}" style="margin-bottom:12px"><div class="seg" style="margin-bottom:12px">${[['all','All'],['info','Info'],['warn','Warnings'],['error','Errors']].map(([v,t])=>`<button class="${(S.lf||'all')===v?'on':''}" data-lf="${v}">${t} <span class="kk">${cnt(v)}</span></button>`).join('')}</div><div class="btns" style="margin:0 0 12px;flex-wrap:wrap"><button class="btn sm" id="lpz"></button><button class="btn sm" id="lcp">Copy</button><button class="btn sm" id="lex">Export</button><button class="btn sm d" id="lcl">Clear</button></div><div class="card list" id="lg"></div>`}
function lgDraw(){const a=lgF(),n=S.ln||60,el=$('#lg');if(!el)return;$('#lgsub').textContent=a.length+' entries'+(S.lp?' · paused':'');el.innerHTML=a.length?a.slice(0,n).map(l=>`<button class="row lr" data-lx="${l.id}"><i class="st ${l.lv==='error'?'off':l.lv==='warn'?'warn':''}" role="img" aria-label="${l.lv}"></i><span class="grow"><div class="t lm">${esc(l.msg)}</div><div class="d"><span class="mono">${fmtT(l.ts)}</span> · ${esc(l.src)}</div>${S.le&&S.le[l.id]&&l.det?`<pre class="det">${esc(l.det)}</pre>`:''}</span></button>`).join('')+(a.length>n?'<button class="row" id="lmo"><span class="grow t" style="text-align:center;color:var(--acc)">Show more</span></button>':''):'<div class="empty">No log entries match.</div>';el.querySelectorAll('[data-lx]').forEach(b=>b.onclick=()=>{S.le=S.le||{};S.le[b.dataset.lx]=!S.le[b.dataset.lx];lgDraw()});const mo=$('#lmo');if(mo)mo.onclick=()=>{S.ln=n+60;lgDraw()};$('#lpz').innerHTML=S.lp?'Resume':'<i class="st live" style="width:9px;height:9px"></i> Live'}
const SC=[['text','Code and text','#3b82f6'],['img','Images','#0e7a5c'],['vid','Videos','#d6336c'],['aud','Audio','#e0a100']],MG={on:false,auto:'off',inc:{src:1,media:1,env:0},hist:[],busy:0,pg:0};
function storStats(){const cat={text:0,img:0,vid:0,aud:0},files=[];(function w(o,p){for(const k in o){const v=o[k];if(typeof v==='object')w(v,p+k+'/');else if(isMed(v)){const m=medOf(v);if(m){cat[m.k]+=m.size;files.push({path:p+k,name:k,k:m.k,size:m.size})}}else{const s=new Blob([v]).size;cat.text+=s;files.push({path:p+k,name:k,k:'text',size:s})}}})(fs,'');return{cat,files,total:cat.text+cat.img+cat.vid+cat.aud}}
function openStor(){S.sub='stor';render();scrollTo(0,0)}
function openPath(p){const a=p.split('/'),n=a.pop();S.path=a;openF(n)}
function storV(){const st=storStats(),lim=(S.slim||1024)*1048576,fo={};st.files.forEach(f=>{const s=f.path.includes('/')?f.path.split('/')[0]:'Root files';fo[s]=(fo[s]||0)+f.size});
return`<button class="btn sm" onclick="S.sub=null;render()">Close</button><h1 style="margin-top:14px">Storage</h1><p class="sub">What the bot’s files take up.</p><div class="card" style="padding:18px"><div class="big">${fsz(st.total)}</div><div class="d" style="margin-bottom:12px">of ${fsz(lim)} limit <button class="btn sm" id="slim" style="margin-left:6px">Change</button></div><div class="sbar" id="sbar">${SC.map(([k,,c])=>st.cat[k]?`<i style="flex:${st.cat[k]};background:${c}"></i>`:'').join('')}<i style="flex:${Math.max(1,lim-st.total)};background:var(--line)"></i></div>${SC.map(([k,n,c])=>`<div class="row" style="padding:6px 0;min-height:42px"><i class="st" style="color:${c}"></i><span class="grow t">${n}</span><span class="d">${fsz(st.cat[k])}</span></div>`).join('')}</div>`+
`<h2>Largest files</h2><div class="card list">${st.files.length?st.files.slice().sort((a,b)=>b.size-a.size).slice(0,5).map(f=>`<button class="row" data-op="${esc(f.path)}"><span class="ic">${ico(f.k==='aud'?'vn':'file')}</span><span class="grow"><div class="t">${esc(f.name)}</div><div class="d">${esc(f.path)}</div></span><span class="d">${fsz(f.size)}</span></button>`).join(''):'<div class="empty">No files yet.</div>'}</div><h2>By folder</h2><div class="card list">${Object.entries(fo).sort((a,b)=>b[1]-a[1]).map(([n,s])=>`<div class="row"><span class="ic dir">${ico('files')}</span><span class="grow t">${esc(n)}</span><span class="d">${fsz(s)}</span></div>`).join('')}</div>`+mgV()}
function mgV(){const e=envs.find(x=>x.k==='MEGA_EMAIL'),p=envs.find(x=>x.k==='MEGA_PASSWORD'),ready=e&&e.v&&p&&p.v,tg=(k,t,d)=>`<div class="row"><span class="grow"><div class="t">${t}</div><div class="d" style="white-space:normal">${d}</div></span><button class="tgl ${MG.inc[k]?'on':''}" role="switch" aria-checked="${!!MG.inc[k]}" aria-label="${t}" data-mgt="${k}"></button></div>`;
let h=`<h2><span>MEGA backup</span><i class="st ${MG.on?'':'off'}" role="img" aria-label="${MG.on?'Connected to MEGA':'Not connected to MEGA'}"></i></h2><div class="card list">`;
if(!MG.on)h+=`<div class="env"><div class="d" style="white-space:normal;margin:0 0 12px">Back up the bot’s files to your MEGA account. The studio reads <span class="kk">MEGA_EMAIL</span> and <span class="kk">MEGA_PASSWORD</span> from ENV, so your password stays with your other secrets.</div>${ready?'<button class="btn p" id="mgc" style="width:100%">Connect to MEGA</button>':'<button class="btn" id="mge" style="width:100%">Add credentials in ENV</button>'}</div>`;
else{const em=e.v,i=em.indexOf('@'),mk=i>1?em[0]+'***'+em.slice(i):em;h+=`<div class="row"><span class="grow"><div class="t">${esc(mk)}</div><div class="d">MEGA account</div></span><button class="btn sm d" id="mgd">Disconnect</button></div>`+tg('src','Source files','Commands, config and other code.')+tg('media','Media','Images, videos and audio.')+tg('env','ENV values','Includes your secrets. Keep off unless the archive is encrypted.')+`<div class="env"><div class="t" style="margin-bottom:8px">Automatic backup</div><div class="seg">${[['off','Off'],['daily','Daily'],['weekly','Weekly']].map(([v,t])=>`<button class="${MG.auto===v?'on':''}" data-mga="${v}">${t}</button>`).join('')}</div></div><div class="env">${MG.busy?`<div class="d" style="margin-bottom:8px">Backing up…</div><div class="pbar"><i id="mgp" style="width:${MG.pg}%"></i></div>`:'<button class="btn p" id="mgb" style="width:100%">Back up now</button>'}</div>`+(MG.hist.length?MG.hist.map(x=>`<div class="row"><span class="grow"><div class="t">${new Date(x.ts).toLocaleDateString([],{day:'numeric',month:'short'})}, ${fmtT(x.ts)}</div><div class="d">${fsz(x.sz)}</div></span><button class="btn sm" data-mgr="${fmtT(x.ts)}">Restore</button></div>`).join(''):'<div class="empty" style="padding:16px">No backups yet.</div>');}
return h+'</div><p class="d" style="margin:10px 2px 0;white-space:normal">Preview only. Nothing is uploaded until the live studio is connected.</p>'}
function mgBackup(){toast('MEGA backup is not connected in this production build.');}
function storBind(){const g=s=>$(s),all=(s,f)=>document.querySelectorAll(s).forEach(f);g('#slim').onclick=()=>ask('Disk limit in MB',String(S.slim||1024),'Save',v=>{const n=+v;if(!(n>0))return toast('Enter a number');S.slim=n;render()});all('[data-op]',b=>b.onclick=()=>openPath(b.dataset.op));
const c=g('#mgc');if(c)c.onclick=()=>{MG.on=true;pushLog('info','system','Connected to MEGA');toast('Connected to MEGA');render()};const e=g('#mge');if(e)e.onclick=()=>go('env');
const d=g('#mgd');if(d)d.onclick=()=>{sheet(`<h3>Disconnect MEGA?</h3><p class="sub">Backups already in MEGA stay there. Automatic backups will stop.</p><div class="btns"><button class="btn" onclick="closeSheet()">Cancel</button><button class="btn d" id="mgy">Disconnect</button></div>`);g('#mgy').onclick=()=>{MG.on=false;MG.auto='off';closeSheet();toast('Disconnected');render()}};
all('[data-mgt]',b=>b.onclick=()=>{MG.inc[b.dataset.mgt]=!MG.inc[b.dataset.mgt];b.classList.toggle('on',!!MG.inc[b.dataset.mgt]);b.setAttribute('aria-checked',!!MG.inc[b.dataset.mgt])});all('[data-mga]',b=>b.onclick=()=>{MG.auto=b.dataset.mga;all('[data-mga]',x=>x.classList.toggle('on',x===b))});
const bk=g('#mgb');if(bk)bk.onclick=mgBackup;all('[data-mgr]',b=>b.onclick=()=>{sheet(`<h3>Restore this backup?</h3><p class="sub">Files in the bot will be replaced with the backup from ${esc(b.dataset.mgr)}.</p><div class="btns"><button class="btn" onclick="closeSheet()">Cancel</button><button class="btn p" id="mgz">Restore</button></div>`);g('#mgz').onclick=()=>{closeSheet();toast('Restore started (preview)');pushLog('warn','system','Restore from MEGA requested')}})}
const fmtDur=s=>{s=Math.round(s||0);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')},wfSeed=seed=>{let n=0;for(const c of String(seed??''))n=(Math.imul(n,31)+c.charCodeAt(0))>>>0;return Array.from({length:30},()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return 5+(n%24)})};
const MICI='<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg>',SENDI='<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const vnb=(m,ix)=>`<div class="vn ${m.u?'':'pending'}" data-vn="${ix}"><button type="button" class="vnp" aria-label="${m.u?'Play voice note':m.loading?'Downloading voice note':'Voice note unavailable'}" ${m.u?'':'disabled'}>${vico('play')}</button><div class="wf" role="slider" tabindex="${m.u?'0':'-1'}" aria-label="Voice note playback progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-disabled="${m.u?'false':'true'}">${(m.wf||(m.wf=wfSeed(m.id||m.ts||ix))).map(h=>`<i style="height:${h}px"></i>`).join('')}</div><button type="button" class="vns" aria-label="Playback speed">1x</button><span class="vnd">${m.u?fmtDur(m.dur):m.mediaUnavailable?'—':'…'}</span></div>`;
const VA=new Audio();
function vnPaint(){
 if(S.chat==null)return;
 document.querySelectorAll('[data-vn]').forEach(b=>{
  const ix=+b.dataset.vn,m=CH[S.chat]?.m[ix];if(!m)return;
  const act=VNI===ix,d=(act&&VA.duration)||m.dur||0,p=act&&d?Math.max(0,Math.min(1,VA.currentTime/d)):0,bars=b.querySelectorAll('.wf i');
  const n=Math.floor(p*bars.length);bars.forEach((x,i)=>x.classList.toggle('on',i<n));
  b.classList.toggle('act',act);
  const play=b.querySelector('.vnp');
  if(play){play.innerHTML=vico(act&&!VA.paused?'pause':'play');play.setAttribute('aria-label',!m.u?'Voice note unavailable':act&&!VA.paused?'Pause voice note':'Play voice note')}
  const waveform=b.querySelector('.wf');
  if(waveform){waveform.setAttribute('aria-valuenow',String(Math.round(p*100)));waveform.setAttribute('aria-valuetext',fmtDur(act?VA.currentTime:0)+' of '+fmtDur(d))}
  const remaining=act&&VA.currentTime>0?Math.max(0,d-VA.currentTime):d;
  const duration=b.querySelector('.vnd');if(duration&&m.u)duration.textContent=fmtDur(remaining);
  const speed=b.querySelector('.vns');if(speed)speed.textContent=VR+'x';
 });
}
VA.ontimeupdate=VA.onplay=VA.onpause=VA.onended=vnPaint;
function vnBind(){
 document.querySelectorAll('[data-vn]').forEach(b=>{
  const ix=+b.dataset.vn,wave=b.querySelector('.wf'),speed=b.querySelector('.vns');
  if(speed)speed.onclick=ev=>{ev.stopPropagation();VR=VR===1?1.5:VR===1.5?2:1;VA.playbackRate=VR;vnPaint()};
  if(wave)wave.onkeydown=event=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)||VNI!==ix||!VA.duration)return;
   event.preventDefault();
   if(event.key==='Home')VA.currentTime=0;
   else if(event.key==='End')VA.currentTime=VA.duration;
   else VA.currentTime=Math.max(0,Math.min(VA.duration,VA.currentTime+(event.key==='ArrowRight'?5:-5)));
  };
  b.onclick=event=>{
   const m=CH[S.chat]?.m[ix],target=event.target.closest('.wf');
   if(!m?.u)return;
   if(target&&VNI===ix&&VA.duration){
    const rect=target.getBoundingClientRect();
    VA.currentTime=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))*VA.duration;
    return;
   }
   if(VNI===ix&&!VA.paused){VA.pause();return}
   if(VNI!==ix){VA.pause();VA.src=m.u;VNI=ix;VA.playbackRate=VR}
   else if(VA.ended)VA.currentTime=0;
   VA.play().catch(()=>toast('Can’t play this voice note here'));
  };
 });
 vnPaint();
}
function recStop(send=true){
 if(!REC)return;
 const current=REC;current.send=send&&Date.now()-current.t0>=700;
 if(!current.send&&send)toast('Hold a little longer to record a voice note');
 if(current.mr.state!=='inactive')current.mr.stop();
}
async function recStart(){
 if(REC||REC_REQUEST)return;
 REC_REQUEST=true;
 if(!navigator.mediaDevices||!window.MediaRecorder){REC_REQUEST=false;REC_HOLD=false;return toast('Voice notes aren’t available in this view')}
 let stream;
 try{
  stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
  if(!REC_HOLD){stream.getTracks().forEach(track=>track.stop());REC_REQUEST=false;return}
  const preferred=['audio/ogg;codecs=opus','audio/webm;codecs=opus'].find(type=>MediaRecorder.isTypeSupported?.(type))
  const mr=new MediaRecorder(stream,preferred?{mimeType:preferred}:undefined),chunks=[]
  let context=null,analyser=null
  try{const Ctx=window.AudioContext||window.webkitAudioContext;if(Ctx){context=new Ctx();const source=context.createMediaStreamSource(stream);analyser=context.createAnalyser();analyser.fftSize=128;source.connect(analyser)}}catch{}
  REC={mr,s:stream,ch:chunks,t0:Date.now(),send:true,context,analyser,frame:0,tm:setInterval(()=>{$('#rect').textContent=fmtDur((Date.now()-REC.t0)/1000)},200)}
  const waveform=Array.from({length:28},()=>'<i></i>').join('')
  $('#rec').innerHTML='<i class="st off live" role="img" aria-label="Recording"></i><b id="rect">0:00</b><div class="rec-waveform" id="rec-waveform">'+waveform+'</div><span class="grow"></span><button type="button" class="btn sm" id="recx">Cancel</button><button type="button" class="btn sm p" id="recs">Send</button>'
  $('#recx').onclick=()=>recStop(false);$('#recs').onclick=()=>recStop(true);$('#cf').classList.add('recording')
  if(analyser){const data=new Uint8Array(analyser.frequencyBinCount);const draw=()=>{if(!REC||REC.analyser!==analyser)return;analyser.getByteFrequencyData(data);const bars=$('#rec-waveform')?.children;if(bars)Array.from(bars).forEach((bar,i)=>{const v=data[Math.min(data.length-1,Math.floor(i*data.length/bars.length))]||0;bar.style.height=(4+v/255*23)+'px'});REC.frame=requestAnimationFrame(draw)};REC.frame=requestAnimationFrame(draw)}
  mr.ondataavailable=event=>{if(event.data?.size)chunks.push(event.data)}
  mr.onstop=()=>{const r=REC;if(!r)return;clearInterval(r.tm);cancelAnimationFrame(r.frame);r.s.getTracks().forEach(track=>track.stop());r.context?.close().catch(()=>{});REC=null;REC_REQUEST=false;$('#cf').classList.remove('recording');if(!r.send||!chunks.length)return;const blob=new Blob(chunks,{type:mr.mimeType||'audio/webm'}),duration=(Date.now()-r.t0)/1000;sendMsg({d:'o',k:'vn',b:blob,dur:duration,ptt:true,f:'Voice note',z:fsz(blob.size),sz:blob.size,ts:Date.now()})}
  mr.start(100)
 }catch(error){stream?.getTracks().forEach(track=>track.stop());REC_REQUEST=false;REC_HOLD=false;$('#cf').classList.remove('recording');toast('Microphone access was blocked')}
}
$('#recx').onclick=()=>recStop(false);$('#recs').onclick=()=>recStop(true);
$('#cs').onpointerdown=event=>{if($('#ci').value.trim())return;event.preventDefault();REC_HOLD=true;try{$('#cs').setPointerCapture(event.pointerId)}catch{};recStart()}
$('#cs').onpointerup=event=>{if(!REC_HOLD)return;event.preventDefault();REC_HOLD=false;recStop(true)}
$('#cs').onpointercancel=()=>{REC_HOLD=false;recStop(false)}
$('#cs').onclick=event=>{if(!$('#ci').value.trim()){event.preventDefault();event.stopPropagation()}}
function wavData(sec){const sr=8000,n=sr*sec,ab=new ArrayBuffer(44+n*2),v=new DataView(ab),w=(o,s)=>[...s].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));w(0,'RIFF');v.setUint32(4,36+n*2,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*2,true);const nt=[262,330,392,330,294,349,440,349];for(let i=0;i<n;i++){const t=i/sr,f=nt[Math.floor(t*2)%8],ph=(t*2)%1,env=Math.min(1,ph*8)*Math.max(0,1-ph*.9);v.setInt16(44+i*2,Math.sin(2*Math.PI*f*t)*env*9000,true)}const u=new Uint8Array(ab);let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return{url:'data:audio/wav;base64,'+btoa(s),blob:new Blob([ab],{type:'audio/wav'}),size:ab.byteLength}}
function seedVn(){const a=wavData(4);CH[0].m.push({d:'i',k:'vn',f:'Voice note',u:a.url,b:a.blob,sz:a.size,z:fsz(a.size),dur:4,ts:NW-20*6e4});fs.media['voice-sample.wav']=addMedia({k:'aud',name:'voice-sample.wav',url:a.url,blob:a.blob,size:a.size});CH[0].m[1].q={n:'Mira',t:CH[0].m[0].t,ref:CH[0].m[0]}}
let SKIP=0,NK=null;const HS=['home'],hname=()=>location.hash.slice(1)||'home',SUBN={cfg:()=>'configuration',pair:()=>'pair-'+S.pi,ap:()=>'appearance',chatappearance:()=>'chat-appearance',act:()=>'activity',stor:()=>'storage',acc:()=>'accounts'};
function navName(){if(S.chat!=null)return'chat-'+S.chat;if(S.ed)return'editor';if(S.sub&&SUBN[S.sub])return SUBN[S.sub]();if(S.tab==='files'&&S.path.length)return'files-'+S.path.length;return S.tab}
function pushNav(n){HS.push(n);try{history.pushState(null,'','#'+n)}catch(e){}}
function replNav(n){HS[HS.length-1]=n;try{history.replaceState(null,'','#'+n)}catch(e){}}
function backN(k){SKIP=1;HS.length-=k;history.go(-k);setTimeout(()=>{if(SKIP){SKIP=0;syncNav()}},500)}
function syncNav(){if(SKIP)return;const n=navName(),top=HS[HS.length-1],k=NK;NK=null;if(n===top)return;if(n==='home'){if(HS.length>1)backN(HS.length-1);else replNav('home');return}if(HS[HS.length-2]===n){backN(1);return}if(k==='tab'){if(HS.length===1)pushNav(n);else if(HS.length===2)replNav(n);else{NK='tab';backN(HS.length-2)}return}pushNav(n)}
function syncHS(){const n=hname(),i=HS.lastIndexOf(n);if(i>=0)HS.length=i+1;else{HS.length=1;HS[0]=n}}
function closeTop(){if($('#scrim').classList.contains('open')){closeSheet();return true}if($('#pop')){closePop();return true}if(MV){closeMv();return true}if(S.ed&&S.ex){S.ex=false;$('#xp').classList.remove('open');$('#xs').classList.remove('open');return true}if(S.ed&&S.pn){S.pn=false;$('#pn').classList.remove('open');return true}return false}
function chatClose(){VA.pause();VNI=null;$('#chat').classList.remove('open');$('.nav').style.display='';S.chat=null}
function restore(n){const m=n.match(/^([a-z]+)(?:-(\d+))?$/)||[],b=m[1]||n,k=m[2]==null?null:+m[2];closeSheet();closePop();if(MV)closeMv();S.ed=false;S.sub=null;if(S.chat!=null&&b!=='chat')chatClose();
if(T[b]){S.tab=b;if(b==='files')S.path=k==null?[]:S.path.slice(0,k)}else if(b==='configuration'){S.tab='home';S.sub='cfg'}else if(b==='pair'){S.tab='home';S.sub='pair';S.pi=k||0}else if(b==='accounts'){S.tab='home';S.sub='acc'}else if(b==='appearance'){S.tab='more';S.sub='ap'}else if(b==='chat-appearance'){S.tab='more';S.sub='chatappearance'}else if(b==='activity'){S.tab='more';S.sub='act'}else if(b==='storage'){S.tab='more';S.sub='stor'}else if(b==='editor'){S.tab='files';S.ed=true}else if(b==='chat'){S.tab='chats';if(S.chat!==k){if(S.chat!=null)chatClose();openChat(k)}}else S.tab='home';render()}
addEventListener('popstate',()=>{if(SKIP){SKIP=0;syncHS();syncNav();return}if(closeTop()){try{history.pushState(null,'','#'+HS[HS.length-1])}catch(e){}return}syncHS();restore(hname())});
const lbl=m=>m.t||({img:'Photo',vid:'Video',vn:'Voice note',sticker:'Sticker'}[m.k])||('File · '+(m.f||''));
const qblk=q=>{
 const messages=CH[S.chat]?.m||[],qid=String(q?.id||q?.ref?.id||'');
 const i=qid?messages.findIndex(item=>String(item.id||'')===qid):messages.indexOf(q?.ref);
 const ref=i>=0?messages[i]:(q?.ref||null);
 const name=q?.n||(ref?(ref.d==='o'?'You':(ref.s||CH[S.chat]?.n||'Contact')):'Original message');
 const preview=q?.t||(ref?lbl(ref):'Message');
 const col=name==='You'?'var(--acc)':sCol(name);
 return `<div class="qb" ${i>=0?'data-qi="'+i+'" role="button" tabindex="0" aria-label="Jump to quoted message"':''} style="border-left-color:${col}"><div class="qn" style="color:${col}">${esc(name)}</div><div class="qt">${esc(preview)}</div></div>`;
};
const reactionMarkup=(reactions,index)=>{
 const groups=new Map();
 for(const reaction of Array.isArray(reactions)?reactions:[]){
  const emoji=String(reaction?.emoji||'').trim();if(!emoji)continue;
  const actor=String(reaction?.actor||'Contact').trim()||'Contact';
  const group=groups.get(emoji)||{emoji,actors:[],mine:false};
  if(!group.actors.includes(actor))group.actors.push(actor);
  if(actor==='You')group.mine=true;
  groups.set(emoji,group);
 }
 if(!groups.size)return '';
 return `<div class="reaction-chips" role="group" aria-label="Message reactions">${[...groups.values()].map(group=>`<button type="button" class="reaction-chip${group.mine?' mine':''}" data-reaction-chip="${esc(group.emoji)}" data-reaction-index="${index}" aria-pressed="${group.mine}" title="${esc(group.actors.join(', '))}" aria-label="${esc(group.actors.join(', '))} reacted with ${esc(group.emoji)}">${esc(group.emoji)}${group.actors.length>1?`<small>${group.actors.length}</small>`:''}</button>`).join('')}</div>`;
};
function rpDraw(){
 const r=$('#rpb');if(!S.rp){r.classList.remove('on');r.innerHTML='';return}
 const name=S.rp.n||'Original message',col=name==='You'?'var(--acc)':sCol(name);
 r.classList.add('on');
 r.innerHTML=`<div class="rpi" style="border-left-color:${col}"><div class="rp-label">Replying to ${esc(name)}</div><div class="qt">${esc(S.rp.t||'Message')}</div></div><button type="button" class="ib" id="rpx" aria-label="Cancel reply"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
 $('#rpx').onclick=()=>{S.rp=null;rpDraw();grow()};grow()
}
function setReply(i){const c=CH[S.chat],m=c.m[i];if(!m)return;S.rp={id:String(m.id||''),n:m.d==='o'?'You':(m.s||c.n),t:lbl(m),ref:m};rpDraw();$('#ci').focus()}
{const ms=$('#msgs');let g=null,holdTimer=null;const clearHold=()=>{if(holdTimer)clearTimeout(holdTimer);holdTimer=null};
const rowBubble=target=>{const row=target.closest('.message-unit');return row?{row,b:row.querySelector('.b[data-i]')}:null};
ms.onpointerdown=e=>{
 const found=rowBubble(e.target);if(!found?.b||e.target.closest('button,.wf,.reaction-chips'))return;
 g={row:found.row,b:found.b,x:e.clientX,y:e.clientY,d:0,on:0,id:e.pointerId,held:false};
 holdTimer=setTimeout(()=>{if(!g||g.id!==e.pointerId)return;g.held=true;if(typeof window.openMessageMenuP==='function')window.openMessageMenuP(+g.b.dataset.i,g.b)},520);
};
ms.onpointermove=e=>{
 if(!g||e.pointerId!==g.id)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(Math.abs(dx)>9||Math.abs(dy)>9)clearHold();
 if(g.held)return;
 if(!g.on){
  if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){g=null;return}
  if(dx>12&&dx>Math.abs(dy)*1.5){g.on=1;try{ms.setPointerCapture(e.pointerId)}catch(x){}g.b.style.transition='none';g.b.classList.add('sw')}
  else return;
 }
 g.d=Math.max(0,Math.min(88,dx*.7));
 g.b.style.transform='translateX('+g.d+'px)';
 g.b.classList.toggle('rdy',g.d>=48);
};
const end=e=>{
 clearHold();if(!g||e.pointerId!==g.id)return;
 const current=g;current.b.style.transition='transform .18s';current.b.style.transform='';
 if(!current.held&&current.on&&current.d>=48){setReply(+current.b.dataset.i);try{navigator.vibrate&&navigator.vibrate(12)}catch(x){}}
 current.b.classList.remove('rdy','sw');g=null;
};
ms.onpointerup=ms.onpointercancel=end;
ms.oncontextmenu=e=>{const found=rowBubble(e.target),b=found?.b;if(!b)return;e.preventDefault();clearHold();if(g)g.held=true;if(typeof window.openMessageMenuP==='function')window.openMessageMenuP(+b.dataset.i,b)};
ms.ondblclick=e=>{const found=rowBubble(e.target),b=found?.b;if(b&&!e.target.closest('button,.vn')&&typeof window.openMessageMenuP!=='function')setReply(+b.dataset.i)};
}
const CHS={private:null,public:null},mkPub=()=>[{n:'Tunde',on:1,un:1,m:[{d:'i',t:'Hi, is the blue sneaker still available?',ts:NW-50*6e4}]},{n:'Orders group',g:1,on:1,un:0,mem:['Ngozi','Sam'],m:[{d:'i',s:'Ngozi',t:'Order 1042 has been paid.',ts:NW-2*HR},{d:'o',t:'Thanks, packing it now.',ts:NW-2*HR+3e5,r:1}]},{n:'Bisi',on:0,un:0,m:[{d:'o',t:'Your order has shipped.',ts:NW-DY,r:1}]}];S.cacc='private';
function switchChats(){const n=S.cacc==='private'?'public':'private';CHS[S.cacc]=CH.slice();if(!CHS[n])CHS[n]=mkPub();CH.splice(0,CH.length,...CHS[n]);S.cacc=n;S.cq='';S.fl='all';render();toast((n==='public'?'Public':'Private')+' account chats')}
function openAp(){S.sub='ap';render();scrollTo(0,0)}
function apV(){const seg=(k,o)=>`<div class="seg" role="group">${o.map(([v,l])=>`<button class="${String(P[k])===String(v)?'on':''}" data-p="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
const row=(t,d,c)=>`<div class="env"><div class="t">${t}</div><div class="d" style="white-space:normal;margin:2px 0 10px">${d}</div>${c}</div>`;
const custom=P.accent&&!ACC.some(a=>a[1]===P.accent);
return`<button class="btn sm" onclick="S.sub=null;render()">Close</button><h1 style="margin-top:14px">Appearance</h1><p class="sub">Changes apply instantly and are remembered.</p><h2>App</h2><div class="card list">`+
row('Theme','Light, dark, or follow your phone.',seg('theme',[['system','System'],['light','Light'],['dark','Dark'],['amoled','AMOLED']]))+
row('Accent color','Used for buttons, active tabs and highlights.',`<div class="sw">${ACC.map(([n,c])=>`<button class="sws ${P.accent===c?'on':''}" data-ac="${c}" style="background:${c||'#0e7a5c'}" aria-label="${n}"></button>`).join('')}<button class="sws cust ${custom||S.cp?'on':''}" id="cpb" aria-label="Custom color"></button></div>${custom||S.cp?cpanel():''}`)+
row('Interface size','Scales text and spacing across the app.',seg('zoom',[[.9,'Small'],[1,'Default'],[1.15,'Large'],[1.3,'Largest']]))+
row('Corners','Roundness of cards and buttons.',seg('rad',[[.3,'Sharp'],[1,'Default'],[1.5,'Round']]))+
row('Spacing','Row height in lists.',seg('dn',[[.8,'Compact'],[1,'Comfortable'],[1.15,'Roomy']]))+
`</div><h2>Code editor</h2><div class="card list">`+
row('Color scheme','The editor has its own look, separate from the app.',seg('et',[['dark','Dark+'],['amoled','AMOLED'],['light','Light']]))+
row('Font size',`<span id="efv">${P.ef}px</span>`,`<input type="range" min="11" max="20" step="1" value="${P.ef}" id="efr" style="width:100%;accent-color:var(--acc)" aria-label="Editor font size">`)+
row('Line numbers','Show the numbered gutter beside your code.',seg('ln',[[1,'On'],[0,'Off']]))+
`</div><div class="btns"><button class="btn" id="apr">Reset to defaults</button></div>`}
const CDEF=()=>({name:'Aharane',prefix:'.',owner:'',autoread:true,typing:true,reject:true,online:false,cooldown:3,welcome:'Welcome, @user! Type .menu to see what I can do.'}),CS={private:CDEF(),public:CDEF()},C0S={private:'',public:''},DS={private:false,public:false};S.cprof='private';let C=CS.private,C0='',cfgD=false;
function cfgDirty(v){cfgD=v;DS[S.cprof]=v;const sb=$('#sbar2');if(sb)sb.classList.toggle('show',v);const s=$('#csv'),d=$('#cds');[s,d].forEach(b=>{if(b){b.disabled=!v;b.style.opacity=v?1:.5}})}
const MAP0=[['name','BOT_NAME','s'],['prefix','PREFIX','s'],['owner','NUMBER','s'],['autoread','AUTO_READ','b'],['typing','SHOW_TYPING','b'],['reject','REJECT_CALLS','b'],['online','ALWAYS_ONLINE','b'],['cooldown','COMMAND_COOLDOWN','n'],['welcome','WELCOME_MESSAGE','s']],keyOf=(p,f)=>{const s=MAP0.find(m=>m[0]===f)[1];return f==='owner'&&p==='private'?'OWNER_NUMBER':p.toUpperCase()+'_'+s},ek=k=>keyOf(S.cprof,k);
function loadP(p){const c=CS[p];MAP0.forEach(([k,s,t])=>{const x=envs.find(v=>v.k===keyOf(p,k));if(!x)return;c[k]=t==='b'?x.v==='true':t==='n'?(+x.v||0):x.v});C0S[p]=JSON.stringify(c)}
function cfgLoad(){loadP(S.cprof);C0=C0S[S.cprof];cfgD=false;DS[S.cprof]=false}
function switchProf(){DS[S.cprof]=cfgD;C0S[S.cprof]=C0;const n=S.cprof==='private'?'public':'private';S.cprof=n;C=CS[n];if(!DS[n])loadP(n);C0=C0S[n];cfgD=DS[n];render();toast((n==='public'?'Public':'Private')+' configuration')}
function cfgFor(i){if(S.cprof!==accts[i].slot)switchProf();openCfg()}
function cfgSave(){const c=C,p=S.cprof;MAP0.forEach(([k,s,t])=>{const v=t==='b'?String(!!c[k]):String(c[k]),key=keyOf(p,k),x=envs.find(a=>a.k===key);x?x.v=v:envs.push({k:key,v})})}
(function(){const ren={BOT_NAME:1,PREFIX:1,AUTO_READ:1,SHOW_TYPING:1,REJECT_CALLS:1,ALWAYS_ONLINE:1,COMMAND_COOLDOWN:1,WELCOME_MESSAGE:1};envs=envs.filter(e=>e.k!=='MODE');envs.forEach(e=>{if(ren[e.k])e.k='PRIVATE_'+e.k});loadP('private');Object.assign(CS.public,{prefix:'!',autoread:false,online:true,cooldown:5,welcome:'Hi! Send !menu to see what I can do.'});['private','public'].forEach(p=>{const c=CS[p];MAP0.forEach(([k,s,t])=>{const key=keyOf(p,k);if(!envs.find(x=>x.k===key))envs.push({k:key,v:t==='b'?String(!!c[k]):String(c[k])})})});C0S.public=JSON.stringify(CS.public);C0=C0S.private})();
function openCfg(){if(!cfgD)cfgLoad();S.sub='cfg';render();scrollTo(0,0)}
function editCfg(){S.path=[];S.sub=null;openF('config.js')}
function cfgV(){const tg=(k,t,d)=>`<div class="row"><span class="grow"><div class="t">${t}</div><div class="d" style="white-space:normal">${d} <span class="kk">${ek(k)}</span></div></span><button class="tgl ${C[k]?'on':''}" role="switch" aria-checked="${!!C[k]}" aria-label="${t}" data-tg="${k}"></button></div>`;
const f=(k,t,ph,x='')=>`<div class="env"><label for="c_${k}" style="display:block;font:600 13px var(--body);margin-bottom:7px">${t} <span class="kk">${ek(k)}</span></label><input class="field" id="c_${k}" data-cf="${k}" value="${esc(C[k])}" placeholder="${ph}" ${x}></div>`;
return`<button class="btn sm" onclick="S.sub=null;render()">Close</button><div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:14px 0 4px"><h1 style="margin:0">Configuration</h1><button class="modeb" id="cmode" aria-label="Switch to ${S.cprof==='public'?'private':'public'} configuration">${ico(S.cprof==='public'?'globe':'lock')}</button></div><p class="sub">${S.cprof==='public'?'Public account':'Private account'} · changes sync with the ENV tab.</p><h2>General</h2><div class="card list">`+
f('name','Bot name','Aharane')+f('prefix','Command prefix','.','maxlength="3"')+f('owner',S.cprof==='public'?'Account number':'Owner number','2348012345678','inputmode="numeric"')+
`</div>`+
`<h2>Behavior</h2><div class="card list">`+tg('autoread','Mark messages as read','Show blue ticks when the bot sees a message.')+tg('typing','Show typing','Display “typing…” while the bot prepares a reply.')+tg('reject','Decline calls','Automatically reject incoming calls.')+tg('online','Always online','Keep the bot’s status as online.')+
`<div class="env"><div class="t">Command cooldown <span class="kk">COMMAND_COOLDOWN</span> <span id="ccv" class="d">${C.cooldown}s</span></div><div class="d" style="margin:2px 0 8px">Wait time between commands from the same person.</div><input type="range" id="ccd" min="0" max="10" value="${C.cooldown}" style="width:100%;accent-color:var(--acc)" aria-label="Command cooldown"></div></div>`+
`<h2>Messages</h2><div class="card list"><div class="env"><label for="c_welcome" style="display:block;font:600 13px var(--body);margin-bottom:7px">Welcome message <span class="kk">WELCOME_MESSAGE</span></label><textarea class="field" id="c_welcome" data-cf="welcome" rows="3" style="resize:vertical">${esc(C.welcome)}</textarea></div></div>`+
`<h2>Advanced</h2><div class="card list"><button class="row" onclick="editCfg()"><span class="ic">${ico('file')}</span><span class="grow"><div class="t">Edit config.js</div><div class="d">Open the file in the code editor</div></span><span class="d">›</span></button></div><div style="height:84px"></div><div class="savebar ${cfgD?'show':''}" id="sbar2"><span class="d" style="display:flex;align-items:center;gap:8px;white-space:nowrap"><i class="st warn"></i>Unsaved</span><span class="grow"></span><button class="btn" id="cds">Discard</button><button class="btn p" id="csv">Save changes</button></div>`}
function closePop(){const p=$('#pop');if(p)p.remove()}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#pop')&&!e.target.closest('[data-m]'))closePop()});
addEventListener('scroll',closePop,true);addEventListener('resize',closePop);
const within=(o,t)=>o===t||Object.values(o).some(v=>typeof v==='object'&&within(v,t));
function menu(k,b){closePop();const d=node(S.path),m=document.createElement('div');m.id='pop';m.className='pop';m.setAttribute('role','menu');
m.innerHTML=['Rename','Duplicate','Move','Download as ZIP','Delete'].map(x=>`<button role="menuitem" data-a="${x}"${x==='Delete'?' class="del"':''}>${x}</button>`).join('');
document.body.appendChild(m);const r=b.getBoundingClientRect(),h=m.offsetHeight,w=m.offsetWidth;
m.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px';m.style.top=(r.bottom+h+8>innerHeight?Math.max(8,r.top-h-2):r.bottom+2)+'px';
m.onclick=e=>{const a=e.target.dataset.a;if(!a)return;closePop();rowAct(a,k,d)};m.querySelector('button').focus({preventScroll:true})}
function rowAct(a,k,d){
if(a==='Rename')ask('Rename',k,'Save',n=>{if(d[n]!==undefined)return toast('That name already exists');d[n]=d[k];delete d[k];toast('Renamed');render()});
else if(a==='Duplicate'){const n=k.replace(/(\.[^.]+)?$/,' copy$1');d[n]=JSON.parse(JSON.stringify(d[k]));toast('Duplicated');render()}
else if(a==='Move')ask('Move to folder (e.g. commands, or root)','','Move',v=>{const parts=v==='root'||v==='/'?[]:v.split('/').filter(Boolean);let t;try{t=node(parts)}catch(e){}if(!t||typeof t!=='object')return toast('Folder not found');if(typeof d[k]==='object'&&within(d[k],t))return toast('Can’t move a folder into itself');if(t[k]!==undefined)return toast('That name already exists there');t[k]=d[k];delete d[k];toast('Moved '+k);render()});
else if(a==='Download as ZIP')exportZip({[k]:d[k]},k.replace(/\.[^.]+$/,'')+'.zip');
else{sheet(`<h3>Delete ${esc(k)}?</h3><p class="sub">This removes it from the bot’s files.</p><div class="btns"><button class="btn" onclick="closeSheet()">Cancel</button><button class="btn d" id="m4">Delete</button></div>`);$('#m4').onclick=()=>{delete d[k];closeSheet();toast('Deleted '+k);render()}}}
function menuOld(k){sheet(`<h3>${esc(k)}</h3><button class="row" id="m1">Rename</button><button class="row" id="m2">Duplicate</button><button class="row" id="m3" style="color:var(--bad)">Delete</button>`);
const d=node(S.path);
$('#m1').onclick=()=>{closeSheet();ask('Rename',k,'Save',n=>{if(d[n]!==undefined)return toast('That name already exists');d[n]=d[k];delete d[k];toast('Renamed');render()})};
$('#m2').onclick=()=>{closeSheet();const n=k.replace(/(\.[^.]+)?$/,' copy$1');d[n]=JSON.parse(JSON.stringify(d[k]));toast('Duplicated');render()};
$('#m3').onclick=()=>{sheet(`<h3>Delete ${esc(k)}?</h3><p class="sub">This removes it from the bot’s files.</p><div class="btns"><button class="btn" onclick="closeSheet()">Cancel</button><button class="btn d" id="m4">Delete</button></div>`);$('#m4').onclick=()=>{delete d[k];S.open=S.open.filter(o=>o!==[...S.path,k].join('/'));closeSheet();toast('Deleted '+k);render()}}}
function editorOld(){const [d,n]=getFile(S.cur),txt=d&&typeof d[n]==='string'?d[n]:'';
return`<button class="btn sm" onclick="S.ed=false;render()">Close editor</button><h1 style="margin-top:14px;font-size:24px">Code editor</h1><div class="tabs">${S.open.map(p=>`<button class="${p===S.cur?'on':''}" data-t="${esc(p)}">${esc(p.split('/').pop())}</button>`).join('')}</div>
<textarea class="editor" id="ed" spellcheck="false" aria-label="Editing ${esc(S.cur)}">${esc(txt)}</textarea><div class="status"><span id="es">Saved</span><span id="ec">${txt.split('\n').length} lines</span></div>`}
function envOld(){return`<h1>ENV</h1><p class="sub">Configure bot environment variables.</p><div class="note">Secret values stay hidden until you tap Show.</div><div class="card list">${envs.map((e,i)=>`<div class="env"><label for="e${i}">${esc(e.k)}${e.s?`<button data-s="${i}">${show[i]?'Hide':'Show'}</button>`:''}</label><input class="field" id="e${i}" data-e="${i}" type="${e.s&&!show[i]?'password':'text'}" value="${esc(e.v)}" autocomplete="off"></div>`).join('')}</div>
<div class="btns"><button class="btn" onclick="addEnv()">Add variable</button><button class="btn p" id="se" ${envDirty?'':'disabled style="opacity:.5"'}>Save changes</button></div>`}
function hl(t,f){if(!/\.(js|json)$/.test(f))return esc(t);const re=/(\/\/.*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\b(const|let|var|function|async|await|return|if|else|for|while|new|class|throw|try|catch|of|in|typeof)\b|\b(true|false|null|undefined)\b|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_$][\w$]*)(?=\()/g;let o='',i=0,m;while(m=re.exec(t)){o+=esc(t.slice(i,m.index));const c=m[1]?'c':m[2]?'s':m[3]||m[4]?'k':m[5]?'n':'f';o+=`<span class="${c}">${esc(m[0])}</span>`;i=re.lastIndex}return o+esc(t.slice(i))}
function lint(t,f){const p=[];if(/\.json$/.test(f)){try{JSON.parse(t||'null')}catch(e){p.push([1,e.message])}return p}if(!/\.js$/.test(f))return p;const st=[],pair={')':'(',']':'[','}':'{'};let ln=1,q=null,cm=null;for(let i=0;i<t.length;i++){const c=t[i],n=t[i+1];if(c==='\n'){ln++;if(cm==='l')cm=null;if(q&&q!=='`'){p.push([ln-1,'Unterminated string']);q=null}continue}if(cm){if(cm==='b'&&c==='*'&&n==='/'){cm=null;i++}continue}if(q){if(c==='\\')i++;else if(c===q)q=null;continue}if(c==='/'&&n==='/'){cm='l';continue}if(c==='/'&&n==='*'){cm='b';i++;continue}if(c==="'"||c==='"'||c==='`'){q=c;continue}if('([{'.includes(c))st.push([c,ln]);else if(')]}'.includes(c)){const s=st.pop();if(!s||s[0]!==pair[c])p.push([ln,`Unexpected '${c}'`])}}st.forEach(s=>p.push([s[1],`Unclosed '${s[0]}'`]));return p}
const exists=p=>{try{const[d,n]=getFile(p);return typeof d[n]==='string'}catch(e){return false}};
function tree(o,pre,d){return sorted(o).map(k=>{const p=pre?pre+'/'+k:k,dir=typeof o[k]==='object',op=S.xp[p];return`<button class="xr ${p===S.cur?'on':''}" style="padding-left:${12+d*16}px" data-xp="${esc(p)}" data-dir="${dir?1:0}"><span class="ch">${dir?(op?'▾':'▸'):''}</span>${esc(k)}</button>`+(dir&&op?tree(o[k],p,d+1):'')}).join('')}
function ins(s){const ta=$('#wta');ta.setRangeText(s,ta.selectionStart,ta.selectionEnd,'end');ta.dispatchEvent(new Event('input'))}
function caret(){const ta=$('#wta'),c=$('#code'),ln=ta.value.slice(0,ta.selectionStart).split('\n').length,y=12+ln*LH();if(y>c.scrollTop+c.clientHeight-8)c.scrollTop=y-c.clientHeight+8;else if(y-LH()<c.scrollTop)c.scrollTop=Math.max(0,y-2*LH())}
function wsSync(){const ta=$('#wta');if(!ta)return;const t=ta.value,n=t.split('\n').length;$('#hl').innerHTML=hl(t,S.cur)+'\n ';$('#gut').textContent=Array.from({length:n},(_,i)=>i+1).join('\n');S.pr=lint(t,S.cur);$('#sbp').textContent='Problems & Console · '+S.pr.length;if(S.pn)pnBody()}
function pnBody(){const b=$('#pb');if(!b)return;b.innerHTML=S.pt==='p'?(S.pr.length?S.pr.map(p=>`<button class="pr" data-ln="${p[0]}"><span class="pe">●</span><span class="grow">${esc(p[1])}</span><span style="color:var(--wm)">Line ${p[0]}</span></button>`).join(''):'<div class="pr" style="color:var(--wm)">No problems in this file.</div>'):logs.slice(0,12).map(l=>`<div class="pr"><span style="color:var(--wm)">${l[1]||'earlier'}</span>${esc(l[0])}</div>`).join('')+'<div class="pr" style="color:var(--wm)">The live studio streams the bot’s console here.</div>';b.querySelectorAll('[data-ln]').forEach(x=>x.onclick=()=>goLine(+x.dataset.ln))}
function goLine(n){const ta=$('#wta'),v=ta.value.split('\n');let i=0;for(let k=0;k<n-1;k++)i+=v[k].length+1;ta.focus();ta.setSelectionRange(i,i+(v[n-1]||'').length);$('#code').scrollTop=Math.max(0,(n-3)*LH())}
function wsDraw(){const w=$('#ws');S.open=S.open.filter(exists);if(S.ed&&!exists(S.cur))S.cur=S.open[S.open.length-1];if(S.ed&&!S.cur)S.ed=false;if(!S.ed){w.style.display='none';document.body.classList.remove('typing');return}
const f=S.cur,[d,n]=getFile(f),lang={js:'JavaScript',json:'JSON',md:'Markdown'}[f.split('.').pop()]||'Plain text';w.style.display='flex';
w.innerHTML=`<div class="wb"><button class="wi" id="wx" aria-label="Toggle explorer">${ico('files')}</button><div class="bc"><button id="wh">Home</button>${f.split('/').map(x=>`<span>/</span><i>${esc(x)}</i>`).join('')}</div><span class="sv" id="sv">Saved</span><button class="wi" id="wc" aria-label="Close editor">✕</button></div>
<div class="wt">${S.open.map(p=>`<div class="tb ${p===f?'on':''}"><button data-wt="${esc(p)}">${esc(p.split('/').pop())}</button><button class="x" data-wk="${esc(p)}" aria-label="Close ${esc(p)}">×</button></div>`).join('')}</div>
<div class="wm"><div class="code" id="code"><div class="gut" id="gut"></div><div class="cw"><pre class="hl" id="hl"></pre><textarea id="wta" wrap="off" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" aria-label="Editing ${esc(f)}"></textarea></div></div><div class="xp ${S.ex?'open':''}" id="xp"><div class="xh">Explorer<button class="wi" id="xc" aria-label="Close explorer">✕</button></div><div class="xt">${tree(fs,'',0)}</div></div><div class="xs ${S.ex?'open':''}" id="xs"></div></div>
<div class="keys" id="keys">${['Tab','{','}','(',')','[',']',';',"'",'"','=','>','.','`'].map(k=>`<button data-k="${k}">${k}</button>`).join('')}</div>
<div class="pn ${S.pn?'open':''}" id="pn"><div class="ph"><button data-pt="p" class="${S.pt==='p'?'on':''}">Problems</button><button data-pt="c" class="${S.pt==='c'?'on':''}">Console</button><span class="sp"></span><button id="pxc" aria-label="Close panel">✕</button></div><div class="pb" id="pb"></div></div>
<div class="sb"><button id="sbp"></button><span>${lang} · Auto-save on</span></div>`;
const ta=$('#wta');ta.value=typeof d[n]==='string'?d[n]:'';wsSync();
const xt=()=>{$('#xp').classList.toggle('open',S.ex);$('#xs').classList.toggle('open',S.ex)};
$('#wx').onclick=()=>{S.ex=!S.ex;xt()};$('#xc').onclick=$('#xs').onclick=()=>{S.ex=false;xt()};
$('#wh').onclick=()=>go('home');$('#wc').onclick=()=>{S.ed=false;render()};
$('#xp').onclick=e=>{const b=e.target.closest('[data-xp]');if(!b)return;const p=b.dataset.xp;if(b.dataset.dir==='1'){S.xp[p]=!S.xp[p];$('.xt').innerHTML=tree(fs,'',0)}else{const q2=p.split('/'),nm=q2.pop();let dd;try{dd=node(q2)}catch(x){}if(dd&&isMed(dd[nm])){S.ex=false;xt();openMedia(nm,q2);return}if(!S.open.includes(p))S.open.push(p);S.cur=p;S.ex=false;wsDraw()}};
w.querySelectorAll('[data-wt]').forEach(b=>b.onclick=()=>{S.cur=b.dataset.wt;wsDraw()});
w.querySelectorAll('[data-wk]').forEach(b=>b.onclick=()=>{const p=b.dataset.wk;S.open=S.open.filter(o=>o!==p);if(S.cur===p)S.cur=S.open[S.open.length-1];if(!S.cur)S.ed=false;S.ed?wsDraw():render()});
$('#sbp').onclick=()=>{S.pn=!S.pn;$('#pn').classList.toggle('open',S.pn);pnBody()};$('#pxc').onclick=()=>{S.pn=false;$('#pn').classList.remove('open')};
w.querySelectorAll('[data-pt]').forEach(b=>b.onclick=()=>{S.pt=b.dataset.pt;w.querySelectorAll('[data-pt]').forEach(x=>x.classList.toggle('on',x===b));pnBody()});
w.querySelectorAll('[data-k]').forEach(b=>{b.onmousedown=e=>e.preventDefault();b.onclick=()=>{ta.focus();ins(b.dataset.k==='Tab'?'  ':b.dataset.k)}});
let sh;ta.oninput=()=>{const[dd,nn]=getFile(S.cur);dd[nn]=ta.value;wsSync();const sv=$('#sv');sv.textContent='Saving…';clearTimeout(sh);sh=setTimeout(()=>{const e=$('#sv');if(e)e.textContent='Saved'},600);caret()};
ta.onkeydown=e=>{if(e.key==='Tab'){e.preventDefault();ins('  ')}else if(e.key==='Enter'){const v=ta.value,s=ta.selectionStart,ls=v.lastIndexOf('\n',s-1)+1,ind=v.slice(ls,s).match(/^\s*/)[0]+(v[s-1]==='{'?'  ':'');e.preventDefault();ins('\n'+ind)}};
ta.onkeyup=ta.onclick=caret;
ta.onfocus=()=>{w.classList.add('kb');document.body.classList.add('typing')};ta.onblur=()=>setTimeout(()=>{if(document.activeElement!==ta){w.classList.remove('kb');document.body.classList.remove('typing')}},120);
const a=w.querySelector('.tb.on');if(a)a.scrollIntoView({inline:'center',block:'nearest'});pnBody()}
const normKey=n=>n.toUpperCase().replace(/[^A-Z0-9_]/g,'_');
function envV(){const sh=i=>show[i]||S.sa;return`<h1>ENV</h1><p class="sub">Edit any variable. Configuration reads and writes these too.</p>${envs.some(e=>e.s)?`<div class="btns" style="margin:0 0 12px"><button class="btn sm" id="sall">${S.sa?'Hide all secrets':'Show all secrets'}</button></div>`:''}<div class="card list">${envs.length?envs.map((e,i)=>`<div class="env"><label for="e${i}">${esc(e.k)}<span style="display:flex;gap:2px;align-items:center">${e.s?`<button data-s="${i}">${sh(i)?'Hide':'Show'}</button>`:''}<button class="more2" data-em="${i}" aria-label="Actions for ${esc(e.k)}">⋮</button></span></label><input class="field" id="e${i}" data-e="${i}" type="${e.s&&!sh(i)?'password':'text'}" value="${esc(e.v)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>`).join(''):'<div class="empty">No variables yet.</div>'}</div><div class="btns"><button class="btn" id="adde">Add variable</button><button class="btn p" id="se" ${envDirty?'':'disabled style="opacity:.5"'}>Save changes</button></div>`}
function envMenu(i,b){closePop();const e=envs[i],m=document.createElement('div');m.id='pop';m.className='pop';m.setAttribute('role','menu');m.innerHTML=['Copy value',e.s?'Make visible':'Mark as secret','Rename','Delete'].map(x=>`<button role="menuitem" data-a="${x}"${x==='Delete'?' class="del"':''}>${x}</button>`).join('');document.body.appendChild(m);const r=b.getBoundingClientRect(),h=m.offsetHeight,w=m.offsetWidth;m.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px';m.style.top=(r.bottom+h+8>innerHeight?Math.max(8,r.top-h-2):r.bottom+2)+'px';m.onclick=ev=>{const a=ev.target.dataset.a;if(!a)return;closePop();envAct(a,i)}}
async function envAct(a,i){const e=envs[i];if(a==='Copy value'){try{await navigator.clipboard.writeText(e.v);toast('Value copied')}catch(x){toast('Couldn’t copy')}}
else if(a==='Mark as secret'||a==='Make visible'){e.s=e.s?0:1;envDirty=true;render()}
else if(a==='Rename')ask('Rename variable',e.k,'Save',n=>{n=normKey(n.trim());if(!n)return;if(envs.some((x,j)=>j!==i&&x.k===n))return toast('That name already exists');e.k=n;envDirty=true;render()});
else{sheet(`<h3>Delete ${esc(e.k)}?</h3><p class="sub">The bot will no longer see this variable.</p><div class="btns"><button class="btn" onclick="closeSheet()">Cancel</button><button class="btn d" id="de">Delete</button></div>`);$('#de').onclick=()=>{envs.splice(i,1);envDirty=true;closeSheet();render()}}}
function addEnv2(){sheet(`<h3>Add variable</h3><form id="nf"><label class="t" for="nk" style="display:block;margin:0 0 6px">Name</label><input class="field" id="nk" placeholder="API_KEY" autocapitalize="characters" autocomplete="off"><label class="t" for="nv" style="display:block;margin:12px 0 6px">Value</label><input class="field" id="nv" autocomplete="off" autocapitalize="off"><label style="display:flex;align-items:center;gap:10px;margin:14px 0 0"><input type="checkbox" class="ck" id="ns"> Keep this value secret</label><div class="btns"><button type="button" class="btn" onclick="closeSheet()">Cancel</button><button class="btn p">Add</button></div></form>`);$('#nk').focus();$('#nf').onsubmit=e=>{e.preventDefault();const k=normKey($('#nk').value.trim());if(!k)return toast('Enter a name');if(envs.some(x=>x.k===k))return toast('That name already exists');envs.push({k,v:$('#nv').value,s:$('#ns').checked?1:0});envDirty=true;closeSheet();render()}}
function addEnv(){ask('New variable name','','Add',n=>{envs.push({k:n.toUpperCase().replace(/\s+/g,'_'),v:''});envDirty=true;render()})}
function chatsOld(){const q=S.cq.toLowerCase(),l=chats.map((c,i)=>[c,i]).filter(([c])=>c.n.toLowerCase().includes(q));
return`<h1>Chats</h1><p class="sub">Conversations from connected accounts.</p><input class="field" id="cq" placeholder="Search chats" aria-label="Search chats" value="${esc(S.cq)}" style="margin-bottom:14px"><div class="card list">${l.length?l.map(([c,i])=>`<button class="row" data-c="${i}"><span class="av">${c.n[0]}</span><span class="grow"><div class="t">${c.n}</div><div class="d">${esc(c.m[c.m.length-1][1])}</div></span></button>`).join(''):'<div class="empty">No chats match.</div>'}</div>`}
function openChatOld(i){S.chat=i;$('#cn').textContent=chats[i].n;drawMsgs();$('#chat').classList.add('open');$('.nav').style.display='none'}
function drawMsgsOld(){const m=$('#msgs');m.innerHTML=chats[S.chat].m.map(x=>`<div class="b ${x[0]==='o'?'o':''}">${esc(x[1])}</div>`).join('');m.scrollTop=m.scrollHeight}
$('#cb').onclick=()=>{VA.pause();VNI=null;$('#chat').classList.remove('open');$('.nav').style.display='';S.chat=null;render()};
const NW=Date.now(),HR=36e5,DY=864e5;
const CH=[{n:'Mira',on:1,un:0,m:[{d:'i',t:'Hey, are you around?',ts:NW-DY-3*HR},{d:'o',t:'Yes, I’m here.',ts:NW-DY-3*HR+6e4,r:1},{d:'i',t:'Can you send me the menu?',ts:NW-42*6e4},{d:'o',t:'Sending it now.',ts:NW-40*6e4,r:1}]},{n:'Quincy',on:0,un:2,m:[{d:'i',t:'Did the menu update go out?',ts:NW-3*HR},{d:'i',t:'Some people still see the old one.',ts:NW-3*HR+4*6e4}]},{n:'Family group',g:1,on:1,un:0,mem:['Mum','Tobi','Ada'],m:[{d:'i',s:'Mum',t:'Dinner at 7?',ts:NW-5*HR},{d:'i',s:'Tobi',t:'I’ll bring the drinks.',ts:NW-5*HR+60e3},{d:'i',s:'Tobi',t:'Should I get extra ice?',ts:NW-5*HR+90e3},{d:'o',t:'Works for me.',ts:NW-5*HR+2*6e4,r:1}]},{n:'Work group',g:1,on:0,un:2,mem:['Dayo','Quincy'],m:[{d:'i',s:'Dayo',t:'Standup moved to 10.',ts:NW-2*DY},{d:'i',s:'Quincy',t:'Noted, thanks.',ts:NW-2*DY+3e5}]}];
const fmtT=t=>new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
const dayL=t=>{const d=new Date(t),n=new Date(),s=x=>x.toDateString();return s(d)===s(n)?'Today':s(d)===s(new Date(n-864e5))?'Yesterday':d.toLocaleDateString([],{day:'numeric',month:'short'})};
const rel=t=>{const d=dayL(t);return d==='Today'?fmtT(t):d};
const tick=m=>`<i class="tk ${m.r?'rd':''}" aria-label="${m.r?'Read':'Sent'}">${m.r?'✓✓':'✓'}</i>`;
const sCol=s=>{let h=0;for(const c of s)h=(h*31+c.charCodeAt(0))%360;return`hsl(${h} 62% 52%)`};
const avDot=c=>`<i class="st av-dot ${c.on?'':'off'}" role="img" aria-label="${c.on?'Online':'Offline'}"></i>`;
function chatsV(){const q=S.cq.toLowerCase(),fl=S.fl||'all',last=c=>c.m[c.m.length-1];
const l=CH.map((c,i)=>[c,i]).filter(([c])=>(!q||c.n.toLowerCase().includes(q)||c.m.some(x=>(x.t||x.f||'').toLowerCase().includes(q)))&&(fl==='all'&&!c.archived||fl==='archived'&&c.archived||fl==='unread'&&c.un&&!c.archived||fl==='groups'&&c.g&&!c.archived)).sort((a,b)=>(Number(!!b[0].pinned)-Number(!!a[0].pinned))||last(b[0]).ts-last(a[0]).ts);
const un=CH.reduce((a,c)=>a+c.un,0);
const emptyTitle=q?'No chats match your search':fl==='unread'?'No unread chats':fl==='groups'?'No groups yet':fl==='archived'?'No archived chats':CH.length===0?'No conversations yet':'No chats in this filter';
const emptyCopy=q?'Try a different name or clear your search.':fl==='unread'?'Unread conversations will appear here.':fl==='groups'?'Group conversations will appear here.':fl==='archived'?'Archived conversations will appear here.':CH.length===0?'New conversations will appear here when this account receives a message.':'Try another inbox filter.';
const emptyState='<div class="chats-empty"><span class="chats-empty-mark">'+ico('chats')+'</span><strong>'+emptyTitle+'</strong><p>'+emptyCopy+'</p>'+(q?'<button class="btn sm" id="clear-chat-search">Clear search</button>':'')+'</div>';
return`<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:4px 0"><h1 style="margin:0">Chats</h1><button class="modeb" id="chsw" aria-label="Switch to ${S.cacc==='public'?'private':'public'} account chats">${ico(S.cacc==='public'?'globe':'lock')}<i class="st av-dot ${accts.find(a=>a.slot===S.cacc).on?'':'off'}" role="img" aria-label="${accts.find(a=>a.slot===S.cacc).on?'Connected':'Offline'}"></i></button></div><p class="sub">${accts.find(a=>a.slot===S.cacc).n} · ${CH.length} conversations${un?' · '+un+' unread':''}</p><input class="field" id="cq" placeholder="Search chats and messages" aria-label="Search chats" value="${esc(S.cq)}" style="margin-bottom:12px"><div class="seg" style="margin-bottom:14px">${[['all','All'],['unread','Unread'],['groups','Groups'],['archived','Archived']].map(([v,t])=>`<button class="${fl===v?'on':''}" data-fl="${v}">${t}</button>`).join('')}</div><div class="card list">${l.length?l.map(([c,i])=>{const m=last(c),o=m.d==='o';return`<div class="chat-row-wrap" data-chat-row="${i}"><button class="row" data-c="${i}"><span class="av ${c.g?'grp':''}">${c.g?ico('grp'):c.n[0]}${avDot(c)}</span><span class="grow"><div class="t">${esc(c.n)}</div><div class="d">${o?tick(m)+' ':(c.g&&m.s?esc(m.s)+': ':'')}${esc(m.t||'Attachment · '+m.f)}</div></span><span class="meta"><span class="chat-meta-icons" aria-label="${[c.pinned?'Pinned':'',c.muted?'Muted':''].filter(Boolean).join(', ')}">${c.pinned?ico('pin'):''}${c.muted?ico('mute'):''}</span><span class="d">${rel(m.ts)}</span>${c.un?`<b class="bd">${c.un}</b>`:''}</span></button><div class="chat-row-actions"><button type="button" data-chat-pref="pin" data-chat-index="${i}">${c.pinned?'Unpin':'Pin'}</button><button type="button" data-chat-pref="mute" data-chat-index="${i}">${c.muted?'Unmute':'Mute'}</button><button type="button" data-chat-pref="archive" data-chat-index="${i}">${c.archived?'Unarchive':'Archive'}</button><button type="button" data-chat-pref="unread" data-chat-index="${i}">Mark unread</button></div></div>`}).join(''):emptyState}</div>`}
function openChat(i){S.chat=i;const c=CH[i];c.un=0;$('#cn').textContent=c.n;$('#cm').textContent=c.g?c.mem.join(', ')+', You':'';const a=$('#ca');a.className='av '+(c.g?'grp':'');a.innerHTML=(c.g?ico('grp'):c.n[0])+avDot(c);drawMsgs();$('#chat').classList.add('open');$('.nav').style.display='none';$('#ci').value='';S.rp=null;rpDraw();grow();syncNav()}
function bub(m,f,l,ix){
 const o=m.d==='o',direction=o?'outgoing':'incoming';
 const body=m.k==='once'?`${m.t?`<div>${esc(m.t)}</div>`:''}<button type="button" class="once-open" data-once="${ix}" ${m.viewed||m.unavailable||m.loading?'disabled':''}>${m.viewed?'Already opened':m.loading?'Opening…':m.unavailable?'Unavailable':'View once'}</button>`
  :m.k==='vn'?vnb(m,ix)
  :m.k==='sticker'?(m.u?mth(m,ix):'<div class="sticker-placeholder" role="img" aria-label="Sticker">✦</div>')
  :m.mediaUnavailable?'<div class="media-pending">Media unavailable</div>'
  :m.mediaAvailable&&!m.u?'<div class="media-pending">'+(m.k==='img'?'Photo':m.k==='vid'?'Video':esc(m.f||'Attachment'))+' · loading</div>'
  :m.u?mth(m,ix):m.f?`<div class="att"><span class="ic">${ico('file')}</span><span class="grow"><div class="t">${esc(m.f)}</div><div class="d" style="color:inherit;opacity:.7">${m.z}</div></span></div>`:esc(m.t);
 return `<div class="message-unit ${direction}"><div class="b ${o?'o':''} ${f?'f':''} ${l?'l':''} ${m.k==='sticker'?'sticker-bubble':''}" data-i="${ix}" data-message-id="${esc(m.id||'')}"><button type="button" class="message-quick-actions" data-message-menu="${ix}" aria-label="More message actions">☺</button>${!o&&f&&CH[S.chat].g&&m.s?`<div class="sn" style="color:${sCol(m.s)}">${esc(m.s)}</div>`:''}${m.q?qblk(m.q):''}${body}${m.mediaAvailable&&!m.u&&!m.dl&&m.k!=='once'&&m.k!=='sticker'&&!(m.k==='vn'&&m.ptt)?'<button type="button" class="media-download" data-download="'+ix+'">Download media</button>':''}<span class="mt">${fmtT(m.ts)}${o?' '+tick(m):''}</span></div>${reactionMarkup(m.reactions,ix)}</div>`;
}
function animateLatestChatMessage(direction){
 const rows=$('#msgs')?.querySelectorAll('.message-unit');
 const unit=rows?.[rows.length-1];
 if(!unit)return;
 const motion='chat-message-'+(direction==='sending'?'sending':'receiving');
 unit.classList.add('chat-message-enter',motion);
 unit.addEventListener('animationend',event=>{
  if(event.target===unit)unit.classList.remove('chat-message-enter',motion);
 },{once:true});
}
function drawMsgs(){const c=CH[S.chat],m=$('#msgs');let h='',ld='';c.m.forEach((x,i)=>{const d=dayL(x.ts);if(d!==ld){h+=`<div class="day">${d}</div>`;ld=d}const p=c.m[i-1],n=c.m[i+1];h+=bub(x,!p||p.d!==x.d||p.s!==x.s||dayL(p.ts)!==d,!n||n.d!==x.d||n.s!==x.s||dayL(n.ts)!==d,i)});if(c.ty)h+='<div class="b ty f l" aria-label="Typing"><i></i><i></i><i></i></div>';m.innerHTML=h;m.querySelectorAll('[data-mv]').forEach(b=>b.onclick=()=>openChatMv(+b.dataset.mv));m.querySelectorAll('[data-once]').forEach(b=>b.onclick=()=>{if(typeof window.openViewOnceP==='function')window.openViewOnceP(+b.dataset.once)});m.querySelectorAll('[data-download]').forEach(b=>b.onclick=()=>{if(typeof window.downloadChatMediaP==='function')window.downloadChatMediaP(+b.dataset.download)});m.querySelectorAll('[data-message-menu]').forEach(b=>b.onclick=e=>{e.preventDefault();e.stopPropagation();const bubble=b.closest('.b[data-i]');if(typeof window.openMessageMenuP==='function')window.openMessageMenuP(+b.dataset.messageMenu,bubble);else setReply(+b.dataset.messageMenu)});vnBind();m.querySelectorAll('[data-qi]').forEach(b=>b.onclick=e=>{e.stopPropagation();const t=m.querySelector('.b[data-i="'+b.dataset.qi+'"]');if(t){t.scrollIntoView({block:'center',behavior:'smooth'});t.classList.add('flash');setTimeout(()=>t.classList.remove('flash'),1100)}});m.scrollTop=m.scrollHeight;$('#jump').classList.remove('on')}
function grow(){const t=$('#ci');t.style.height='auto';t.style.height=Math.min(t.scrollHeight,120)+'px';const has=!!t.value.trim();$('#cs').disabled=false;$('#cs').innerHTML=has?SENDI:MICI;$('#cs').setAttribute('aria-label',has?'Send message':'Record voice note');$('#jump').style.bottom=($('#cf').offsetHeight+$('#rpb').offsetHeight+10)+'px'}
function sendMsg(m){const i=S.chat,c=CH[i];if(S.rp){m.q=S.rp;S.rp=null;rpDraw()}c.m.push(m);drawMsgs();animateLatestChatMessage('sending');clearTimeout(c.h1);clearTimeout(c.h2);c.h1=setTimeout(()=>{c.ty=true;if(S.chat===i)drawMsgs()},900);c.h2=setTimeout(()=>{c.ty=false;c.m.forEach(x=>{if(x.d==='o')x.r=1});const R=['Got it.','Okay, thanks.','Noted.','On it.','Sounds good.'];c.m.push({d:'i',t:m.f?'Received.':R[Math.floor(Math.random()*R.length)],ts:Date.now(),s:c.g?c.mem[Math.floor(Math.random()*c.mem.length)]:undefined});if(S.chat===i){drawMsgs();animateLatestChatMessage('receiving')}else c.un++},2600)}
$('#cf').onsubmit=e=>{e.preventDefault();const t=$('#ci'),v=t.value.trim();if(!v)return;const before=t.value,result=sendMsg({d:'o',t:v,ts:Date.now()});if(result&&typeof result.then==='function'){result.then(()=>{if(t.value===before)t.value='';grow()}).catch(()=>{});}else{t.value='';grow()}t.focus()};
$('#ci').oninput=grow;$('#ci').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&matchMedia('(pointer:fine)').matches){e.preventDefault();if($('#ci').value.trim())$('#cf').requestSubmit()}};
$('#cat').onclick=()=>$('#cfile').click();
const MEDIA={};let mvn=0,MV=null,mvT;
const fsz=b=>b<1024?b+' B':b<1048576?Math.round(b/1024)+' KB':(b/1048576).toFixed(1)+' MB';
const isMed=v=>typeof v==='string'&&v.startsWith('@media:'),medOf=v=>isMed(v)?MEDIA[v.slice(7)]:null;
const addMedia=m=>{const id='m'+(++mvn);MEDIA[id]=m;return'@media:'+id};
const thumb=v=>{const m=medOf(v);if(!m)return'';if(m.k==='aud')return ico('vn');return m.k==='img'?`<img class="th" src="${m.url}" alt="">`:`<video class="th" src="${m.url}#t=0.1" muted preload="metadata"></video>`};
const mediaInfo=v=>{if(!isMed(v))return'';const m=medOf(v);return m?({img:'Image',vid:'Video',aud:'Audio'}[m.k])+' · '+fsz(m.size):'Media'};
const svgArt=(a,b,t)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><circle cx="620" cy="150" r="100" fill="#fff" fill-opacity=".18"/><circle cx="160" cy="470" r="140" fill="#fff" fill-opacity=".12"/><text x="60" y="320" font-family="Arial,sans-serif" font-size="72" font-weight="700" fill="#fff">${t}</text></svg>`;
const svgUrl=s=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s);
[['banner.svg','#0e7a5c','#0b3d5c','Aharane'],['menu-art.svg','#7c4dff','#d6336c','Menu'],['welcome.svg','#e8590c','#f59f00','Welcome']].forEach(([n,a,b,t])=>{const s=svgArt(a,b,t);fs.media[n]=addMedia({k:'img',name:n,url:svgUrl(s),blob:new Blob([s],{type:'image/svg+xml'}),size:s.length})});
{const s=svgArt('#2f6fed','#7c4dff','Hello');CH[0].m.push({d:'i',f:'hello-card.svg',z:'2 KB',k:'img',u:svgUrl(s),b:new Blob([s],{type:'image/svg+xml'}),sz:s.length,ts:NW-30*6e4})}
function openMedia(k,parts){const d=node(parts||S.path),names=sorted(d).filter(n=>isMed(d[n]));openMv(names.map(n=>{const m=medOf(d[n])||{};return{name:n,k:m.k,url:m.url,blob:m.blob,size:m.size}}),Math.max(0,names.indexOf(k)))}
function openChatMv(ix){const ms=CH[S.chat].m.map((m,i)=>[m,i]).filter(([m])=>m.u);openMv(ms.map(([m])=>({name:m.f,k:m.k,url:m.u,blob:m.b,size:m.sz})),Math.max(0,ms.findIndex(x=>x[1]===ix)))}
const mth=(m,ix)=>m.k==='sticker'
 ? `<button class="mth sticker-media" data-mv="${ix}" aria-label="Open sticker"><img src="${m.u}" alt="Sticker" loading="lazy"></button>`
 : `<button class="mth" data-mv="${ix}" aria-label="Open ${esc(m.f)}">${m.k==='vid'?`<video src="${m.u}#t=0.1" muted preload="metadata" playsinline></video><i class="pl"></i>`:`<img src="${m.u}" alt="${esc(m.f)}">`}</button><div class="cap2">${esc(m.f)}</div>`;
function attach(f){const base={d:'o',f:f.name,z:fsz(f.size),ts:Date.now(),sz:f.size,b:f};if(f.type.startsWith('image/')){const r=new FileReader();r.onload=()=>sendMsg({...base,k:'img',u:r.result});r.readAsDataURL(f)}else if(f.type.startsWith('audio/')){const r=new FileReader();r.onload=()=>{const a=new Audio(r.result),go=d=>sendMsg({...base,k:'vn',u:r.result,dur:d});a.onloadedmetadata=()=>go(a.duration||0);a.onerror=()=>go(0)};r.readAsDataURL(f)}else if(f.type.startsWith('video/'))sendMsg({...base,k:'vid',u:URL.createObjectURL(f)});else sendMsg(base)}
$('#cfile').onchange=e=>{[...e.target.files].forEach(attach);e.target.value=''};
$('#upl').onchange=e=>{const d=node(S.path);let n=0;[...e.target.files].forEach(f=>{let name=f.name;for(let i=2;d[name]!==undefined;i++)name=f.name.replace(/(\.[^.]+)?$/,' '+i+'$1');const k=f.type.startsWith('image/')?'img':f.type.startsWith('video/')?'vid':f.type.startsWith('audio/')?'aud':null;if(k==='img'||k==='aud'){const r=new FileReader();r.onload=()=>{d[name]=addMedia({k,name,url:r.result,blob:f,size:f.size});if(S.tab==='files'&&!S.ed)render()};r.readAsDataURL(f)}else if(k==='vid')d[name]=addMedia({k,name,url:URL.createObjectURL(f),blob:f,size:f.size});else if(f.size<5e5)f.text().then(t=>{d[name]=t;if(S.tab==='files'&&!S.ed)render()});else return toast(f.name+' is too large');n++});e.target.value='';if(n)toast('Added '+n+' file'+(n>1?'s':''));render()};
const VI={play:'<path d="M8 5v14l11-7z" fill="currentColor"/>',pause:'<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/>',vol:'<path d="M4 9v6h4l5 4V5L8 9zM16 8a5 5 0 010 8"/>',mute:'<path d="M4 9v6h4l5 4V5L8 9zM17 9l4 6M21 9l-4 6"/>',fs:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'};
const vico=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${VI[k]}</svg>`;
const G={s:1,x:0,y:0,p:new Map(),d0:0,s0:1,gx:0,gy:0,sx:0,sy:0,lt:0,lx:0,t0:0};
const tf=()=>{const i=$('#mvimg');if(i)i.style.transform=`translate(${G.x}px,${G.y}px) scale(${G.s})`},gReset=()=>{G.s=1;G.x=0;G.y=0;G.p.clear()};
function openMv(items,i){MV={items,i};$('#mv').classList.remove('hid');$('#mv').classList.add('open');showMv()}
window.showViewOnceMedia=function(item){openMv([{...item,oneTime:true}],0)};
function closeMv(){const v=$('#mvvid');if(v)v.pause();const it=MV&&MV.items[MV.i];if(it?.oneTime&&it.url?.startsWith('blob:'))URL.revokeObjectURL(it.url);$('#mvd').style.display='';$('#mv').classList.remove('open');MV=null;$('#mvs').innerHTML='';$('#mvc').innerHTML=''}
function mvGo(d){if(!MV)return;const j=MV.i+d;if(j<0||j>=MV.items.length)return;const v=$('#mvvid');if(v)v.pause();MV.i=j;showMv()}
function mvHide(){clearTimeout(mvT);mvT=setTimeout(()=>{const v=$('#mvvid');if(v&&!v.paused)$('#mv').classList.add('hid')},3000)}
function showMv(){const it=MV.items[MV.i],n=MV.items.length,pre=n>1?`${MV.i+1} of ${n} \u00b7 `:'';gReset();$('#mvd').style.display=it.oneTime?'none':'';$('#mvn').textContent=it.name;$('#mvi').textContent=pre+(it.size?fsz(it.size):'');$('#mvprev').style.display=MV.i>0?'':'none';$('#mvnext').style.display=MV.i<n-1?'':'none';const s=$('#mvs'),c=$('#mvc');c.innerHTML='';
if(!it.url){s.innerHTML='<div class="mvm">Preview unavailable</div>';return}
if(it.k==='img'){s.innerHTML=`<img id="mvimg" src="${it.url}" alt="${esc(it.name)}" draggable="false" ${it.oneTime?'oncontextmenu="return false"':''}>`;const im=$('#mvimg');im.onload=()=>{$('#mvi').textContent=pre+im.naturalWidth+' \u00d7 '+im.naturalHeight+(it.size?' \u00b7 '+fsz(it.size):'')};im.onerror=()=>{s.innerHTML='<div class="mvm">This image can\u2019t be shown</div>'}}
else{s.innerHTML=`<video id="mvvid" src="${it.url}" playsinline preload="metadata"></video><button class="bigp" id="bigp" aria-label="Play">${vico('play')}</button>`;c.innerHTML=`<div class="vc"><input type="range" id="vs" min="0" max="1000" value="0" aria-label="Seek"><div class="vr"><span id="vt">0:00 / 0:00</span><span class="grow"></span><button id="vsp" aria-label="Playback speed">1x</button><button id="vm" aria-label="Mute">${vico('vol')}</button><button id="vfs" aria-label="Full screen">${vico('fs')}</button></div><div class="vr c"><button id="vb">\u221210s</button><button class="vp" id="vp" aria-label="Play">${vico('play')}</button><button id="vf">+10s</button></div></div>`;vbind(pre,it)}}
function vbind(pre,it){const v=$('#mvvid'),sp=[1,1.25,1.5,2,.5];let si=0;const tm=x=>{x=Math.max(0,Math.floor(x||0));return Math.floor(x/60)+':'+String(x%60).padStart(2,'0')},upd=()=>{$('#vt').textContent=tm(v.currentTime)+' / '+tm(v.duration);if(v.duration)$('#vs').value=v.currentTime/v.duration*1000},pl=()=>v.paused?v.play().catch(()=>{}):v.pause();
v.onloadedmetadata=()=>{upd();$('#mvi').textContent=pre+(v.videoWidth?v.videoWidth+' \u00d7 '+v.videoHeight+' \u00b7 ':'')+tm(v.duration)+(it.size?' \u00b7 '+fsz(it.size):'')};v.ontimeupdate=upd;
v.onplay=()=>{$('#vp').innerHTML=vico('pause');$('#bigp').style.display='none';mvHide()};v.onpause=()=>{$('#vp').innerHTML=vico('play');$('#bigp').style.display='';$('#mv').classList.remove('hid')};
v.onerror=()=>{$('#mvs').innerHTML='<div class="mvm">This video can\u2019t be played in this view</div>';$('#mvc').innerHTML=''};
$('#vs').oninput=e=>{if(v.duration)v.currentTime=e.target.value/1000*v.duration};$('#vp').onclick=$('#bigp').onclick=pl;
$('#vb').onclick=()=>v.currentTime=Math.max(0,v.currentTime-10);$('#vf').onclick=()=>v.currentTime=Math.min(v.duration||0,v.currentTime+10);
$('#vsp').onclick=e=>{si=(si+1)%sp.length;v.playbackRate=sp[si];e.target.textContent=sp[si]+'x'};$('#vm').onclick=()=>{v.muted=!v.muted;$('#vm').innerHTML=vico(v.muted?'mute':'vol')};
$('#vfs').onclick=()=>{try{(v.requestFullscreen||v.webkitEnterFullscreen).call(v)}catch(e){toast('Full screen isn\u2019t available here')}}}
async function mvDl(){const it=MV&&MV.items[MV.i];if(it?.oneTime)return toast('View-once media cannot be downloaded');if(!it)return toast('Nothing to download');try{const blob=it.blob instanceof Blob?it.blob:it.url?await fetch(it.url,{credentials:'same-origin',cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('Media download failed ('+r.status+').');return r.blob()}):null;if(!blob?.size)return toast('Nothing to download');await saveFile(it.name||'attachment',blob)}catch(e){toast(e.message||'Download unavailable')}}
$('#mvx').onclick=closeMv;$('#mvprev').onclick=()=>mvGo(-1);$('#mvnext').onclick=()=>mvGo(1);$('#mvd').onclick=mvDl;
{const st=$('#mvs');
st.onpointerdown=e=>{if(e.target.closest('button'))return;st.setPointerCapture(e.pointerId);G.p.set(e.pointerId,{x:e.clientX,y:e.clientY});if(G.p.size===2){const[a,b]=[...G.p.values()];G.d0=Math.hypot(a.x-b.x,a.y-b.y);G.s0=G.s}else{G.sx=e.clientX;G.sy=e.clientY;G.gx=G.x;G.gy=G.y;G.t0=Date.now()}};
st.onpointermove=e=>{if(!G.p.has(e.pointerId)||!$('#mvimg'))return;G.p.set(e.pointerId,{x:e.clientX,y:e.clientY});if(G.p.size===2){const[a,b]=[...G.p.values()];G.s=Math.min(6,Math.max(1,G.s0*Math.hypot(a.x-b.x,a.y-b.y)/G.d0));if(G.s===1){G.x=0;G.y=0}tf()}else if(G.s>1){G.x=G.gx+e.clientX-G.sx;G.y=G.gy+e.clientY-G.sy;tf()}};
st.onpointerup=st.onpointercancel=e=>{const had=G.p.has(e.pointerId);G.p.delete(e.pointerId);if(!had||G.p.size)return;const dx=e.clientX-G.sx,dy=e.clientY-G.sy,tap=Math.hypot(dx,dy)<10&&Date.now()-G.t0<350;
if(tap){const now=Date.now(),dbl=now-G.lt<300&&Math.abs(e.clientX-G.lx)<40;G.lt=dbl?0:now;G.lx=e.clientX;const later=()=>setTimeout(()=>{if(G.lt===now)$('#mv').classList.toggle('hid')},300);
if($('#mvimg')){if(dbl){G.s=G.s>1?1:2.5;if(G.s===1){G.x=0;G.y=0}tf()}else later()}
else{const v=$('#mvvid');if(!v)return;const r=st.getBoundingClientRect(),fx=(e.clientX-r.left)/r.width;if(dbl){if(fx<.35)v.currentTime=Math.max(0,v.currentTime-10);else if(fx>.65)v.currentTime=Math.min(v.duration||0,v.currentTime+10);else v.paused?v.play().catch(()=>{}):v.pause()}else later()}}
else if(G.s===1&&Math.abs(dx)>60&&Math.abs(dy)<90)mvGo(dx<0?1:-1)};
st.onwheel=e=>{if(!$('#mvimg'))return;e.preventDefault();G.s=Math.min(6,Math.max(1,G.s*(e.deltaY<0?1.15:.87)));if(G.s===1){G.x=0;G.y=0}tf()}}
$('#msgs').onscroll=()=>{const m=$('#msgs');$('#jump').classList.toggle('on',m.scrollHeight-m.scrollTop-m.clientHeight>160)};
$('#jump').onclick=()=>{const m=$('#msgs');m.scrollTo({top:m.scrollHeight,behavior:'smooth'})};
function moreV(){const sec=(t,r)=>`<h2 style="margin:22px 0 8px;font-size:14px;color:var(--mut)">${t}</h2><div class="card list">${r.map(x=>`<button class="row" onclick="${x[2]}"><span class="grow"><div class="t">${x[0]}</div><div class="d" style="white-space:normal">${x[1]}</div></span><span class="d">›</span></button>`).join('')}</div>`;
return`<h1>More</h1><p class="sub">Additional tools and information</p>${sec('Tools',[['Activity and logs','Review bot activity and diagnostic records','openAct()'],['Storage information','View disk and storage usage','openStor()']])}${sec('Settings',[['Appearance','Choose the app theme, accent, text size and editor settings','openAp()'],['Chat appearance','Set message colors, wallpaper, spacing and chat display options','openChatAppearanceP()']])}${sec('Support',[['Help','Guidance for using Aharane Studio','helpS()'],['About Aharane','Version and application information','aboutS()']])}`}
function stor(){let f=0,d=0,b=0;(function w(o){for(const k in o){if(typeof o[k]==='object'){d++;w(o[k])}else{f++;b+=new Blob([o[k]]).size}}})(fs);const r=(a,c)=>`<div class="row"><span class="grow t">${a}</span><span class="d">${c}</span></div>`;sheet(`<h3>Storage information</h3>${r('Files',f)}${r('Folders',d)}${r('Source size',b<1024?b+' B':(b/1024).toFixed(1)+' KB')}<p class="d" style="margin:12px 0 0;white-space:normal">Server disk usage appears in the live studio.</p>`)}
function helpS(){sheet(`<h3>Help</h3>${[['Accounts','Set one shared Owner number in More → Accounts & owners. Both sessions use that same Owner identity; the Public bot WhatsApp number is separate and is set in Public Configuration. Pairing codes and QR codes are only requested when you tap Get pairing code or Get QR code.'],['Configuration','Choose Private or Public, edit the settings, then tap Save changes. Closing the Android keyboard does not discard your draft.'],['Files','Tap a folder to browse it. Tap a source file to edit it. Changes autosave to staging after you pause typing. Use Save now for an immediate save; Apply staged changes validates and activates the edits.'],['ENV','ENV is the separate environment-values screen. Configuration controls and ENV values are related, but they are not the same screen.'],['Chats','Search saved message history, open a conversation, read and reply. Your reading position is preserved while new messages arrive.']].map(x=>`<div class="row"><span class="grow"><div class="t">${x[0]}</div><div class="d" style="white-space:normal">${x[1]}</div></span></div>`).join('')}`)}
function aboutS(){sheet(`<h3>About Aharane</h3><div class="row"><span class="grow t">Aharane Local Studio</span><span class="d">v1.0.0</span></div><p class="d" style="margin:12px 0 0;white-space:normal">Aharane Local Studio manages two separate WhatsApp accounts, bot configuration, source files and conversations. Bot source and account data are stored on the Aharane server. Local Studio source overrides are stored on this phone.</p>`)}
function moreOld(){return`<h1>More</h1><p class="sub">Studio preferences and account tools.</p><div class="card list">${[['Accounts','acc()'],['Appearance','theme()'],['Activity','act()'],['Help','toast(\'Guides arrive with the live studio\')'],['Change password','toast(\'Available in the live studio\')']].map(x=>`<button class="row" onclick="${x[1]}"><span class="grow t">${x[0]}</span><span class="d">${x[0]==='Appearance'?(document.documentElement.dataset.theme||'System'):'›'}</span></button>`).join('')}</div><div class="btns"><button class="btn d" onclick="toast('Signed out · Prototype')">Log out</button></div><p class="d" style="margin-top:22px">Aharane Local Studio · v1.0</p>`}
function acc(){sheet(`<h3>Accounts</h3>${accts.map((a,i)=>`<div class="row"><span class="av">${a.n[0]}</span><div class="grow"><div class="t">${a.n}</div><div class="d">${a.d}</div></div><i class="st ${a.on?'':'off'}" role="img" aria-label="${a.on?'Connected':'Disconnected'}"></i><button class="btn sm" data-a="${i}">${a.on?'Repair':'Pair'}</button></div>`).join('')}`);document.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>{const a=accts[b.dataset.a];closeSheet();toast(a.on?'Session repaired':'Pairing code ready');if(!a.on){a.on=1;render()}})}
function act(){sheet(`<h3>Activity and logs</h3>${logs.map(l=>`<div class="row"><span class="grow">${esc(l[0])}</span><span class="d">${l[1]||'earlier'}</span></div>`).join('')}`)}
function theme(){sheet(`<h3>Appearance</h3>${['System','Light','Dark'].map(t=>`<button class="row" data-th="${t}"><span class="grow t">${t==='System'?'Match system':t}</span><span style="color:var(--acc)">${(document.documentElement.dataset.theme||'system')===t.toLowerCase()?'✓':''}</span></button>`).join('')}`);document.querySelectorAll('[data-th]').forEach(b=>b.onclick=()=>{const t=b.dataset.th,r=document.documentElement;t==='System'?r.removeAttribute('data-theme'):r.dataset.theme=t.toLowerCase();save('aharane-theme',t);closeSheet();render()})}
function bind(){const q=(s,f)=>document.querySelectorAll(s).forEach(f);
q('[data-open]',b=>b.onclick=()=>{const k=b.dataset.open;typeof node(S.path)[k]==='object'?(S.path.push(k),S.q='',S.sel={},render()):openF(k)});
q('[data-m]',b=>b.onclick=()=>menu(b.dataset.m,b));
q('[data-tg]',b=>b.onclick=()=>{const k=b.dataset.tg;C[k]=!C[k];cfgDirty(true);b.classList.toggle('on',C[k]);b.setAttribute('aria-checked',C[k])});
q('[data-cf]',i=>i.oninput=()=>{C[i.dataset.cf]=i.value;cfgDirty(true)});
q('[data-cm]',b=>b.onclick=()=>{C.mode=b.dataset.cm;cfgDirty(true);document.querySelectorAll('[data-cm]').forEach(x=>x.classList.toggle('on',x===b))});
const ccd=$('#ccd');if(ccd)ccd.oninput=()=>{C.cooldown=+ccd.value;$('#ccv').textContent=C.cooldown+'s';cfgDirty(true)};
const csv=$('#csv');if(csv)csv.onclick=()=>{if(!String(C.prefix).trim())return toast('Command prefix can’t be empty');if(C.owner&&!/^\d{7,15}$/.test(C.owner))return toast('Owner number: digits only, with country code');C0=JSON.stringify(C);cfgSave();cfgDirty(false);toast((S.cprof==='public'?'Public':'Private')+' configuration saved')};
const cds=$('#cds');if(cds)cds.onclick=()=>{C=CS[S.cprof]=JSON.parse(C0);cfgDirty(false);render()};
q('[data-fl]',b=>b.onclick=()=>{S.fl=b.dataset.fl;render()});
q('[data-em]',b=>b.onclick=()=>envMenu(+b.dataset.em,b));
const cmo=$('#cmode');if(cmo)cmo.onclick=switchProf;const chs=$('#chsw');if(chs)chs.onclick=switchChats;
if($('#lg')){const lq=$('#lq');lq.oninput=()=>{S.lq=lq.value;S.ln=60;lgDraw()};q('[data-lf]',b=>b.onclick=()=>{S.lf=b.dataset.lf;S.ln=60;render()});$('#lpz').onclick=()=>{S.lp=!S.lp;lgDraw()};$('#lcp').onclick=async()=>{try{await navigator.clipboard.writeText(lgText(lgF()));toast('Logs copied')}catch(e){toast('Couldn’t copy')}};$('#lex').onclick=()=>saveFile('aharane-logs.log',new Blob([lgText(lgF())],{type:'text/plain'}));$('#lcl').onclick=()=>{sheet(`<h3>Clear all logs?</h3><p class="sub">This removes the entries shown here. It can’t be undone.</p><div class="btns"><button class="btn" onclick="closeSheet()">Cancel</button><button class="btn d" id="lcy">Clear</button></div>`);$('#lcy').onclick=()=>{LOGS.length=0;logs.length=0;closeSheet();toast('Logs cleared');render()}};lgDraw()}
if($('#sbar'))storBind();
const sall=$('#sall');if(sall)sall.onclick=()=>{S.sa=!S.sa;render()};
const adde=$('#adde');if(adde)adde.onclick=addEnv2;
q('[data-pm]',b=>b.onclick=()=>{S.pm=b.dataset.pm;render()});
const pn=$('#pnum');if(pn)pn.oninput=()=>{S.pnum=pn.value};
const gp=$('#gpin');if(gp)gp.onclick=()=>{if(!reqOk())return;S.pin=genPin();S.pt=120;render()};
const gq=$('#gqr');if(gq)gq.onclick=()=>{if(!reqOk())return;S.qx=0;newQr();render()};
const cp2=$('#cpin');if(cp2)cp2.onclick=async()=>{try{await navigator.clipboard.writeText(S.pin);toast('Code copied')}catch(e){toast('Couldn’t copy. Select the code instead')}};
const np=$('#npin');if(np)np.onclick=()=>{if(!reqOk())return;S.pin=genPin();S.pt=120;render()};
const cpb=$('#cpb');if(cpb)cpb.onclick=()=>{S.cp=true;if(!P.accent){P.accent='#0e7a5c';applyPrefs()}render()};
if($('#cph')){const up=()=>{const a=+$('#cph').value,b=+$('#cps').value,l=+$('#cpl').value,c=h2x(a,b,l);P.accent=c;applyPrefs();$('#cprev').style.background=c;$('#chex').value=c;$('#cps').style.background='linear-gradient(90deg,'+h2x(a,0,l)+','+h2x(a,100,l)+')';$('#cpl').style.background='linear-gradient(90deg,#000,'+h2x(a,b,50)+',#fff)'};['#cph','#cps','#cpl'].forEach(s=>$(s).oninput=up);$('#chex').oninput=e=>{let v=e.target.value.trim();if(v[0]!=='#')v='#'+v;if(/^#[0-9a-fA-F]{6}$/.test(v)){P.accent=v.toLowerCase();applyPrefs();const[a,b,l]=x2h(P.accent);$('#cph').value=a;$('#cps').value=b;$('#cpl').value=l;$('#cprev').style.background=P.accent}}}
q('[data-p]',b=>b.onclick=()=>{const k=b.dataset.p,v=b.dataset.v;P[k]=(k==='et'||k==='theme')?v:+v;applyPrefs();render()});
q('[data-ac]',b=>b.onclick=()=>{S.cp=false;P.accent=b.dataset.ac;applyPrefs();render()});
const ai=$('#acc');if(ai){ai.oninput=()=>{P.accent=ai.value;applyPrefs()};ai.onchange=()=>render()}
const er=$('#efr');if(er)er.oninput=()=>{P.ef=+er.value;$('#efv').textContent=P.ef+'px';applyPrefs()};
const ar=$('#apr');if(ar)ar.onclick=()=>{P=Object.assign({},PD);applyPrefs();render();toast('Appearance reset')};
q('[data-ck]',c=>c.onchange=()=>{S.sel[c.dataset.ck]=c.checked;selUI()});if($('#ca'))bindSel();
q('[data-t]',b=>b.onclick=()=>{S.cur=b.dataset.t;render()});
q('[data-c]',b=>b.onclick=()=>openChat(+b.dataset.c));
q('[data-s]',b=>b.onclick=()=>{show[b.dataset.s]=!show[b.dataset.s];render()});
q('[data-e]',i=>i.oninput=()=>{envs[i.dataset.e].v=i.value;if(!envDirty){envDirty=true;const s=$('#se');s.disabled=false;s.style.opacity=1}});
const se=$('#se');if(se)se.onclick=()=>{envDirty=false;toast('Changes saved');render()};
const fq=$('#fq');if(fq)fq.oninput=()=>{S.q=fq.value;const p=fq.selectionStart;render();const n=$('#fq');n.focus();n.setSelectionRange(p,p)};
const clearFileSearch=$('#clear-file-search');if(clearFileSearch)clearFileSearch.onclick=()=>{S.q='';render()};
const cq=$('#cq');if(cq)cq.oninput=()=>{S.cq=cq.value;const p=cq.selectionStart;render();const n=$('#cq');n.focus();n.setSelectionRange(p,p)};
const clearChatSearch=$('#clear-chat-search');if(clearChatSearch)clearChatSearch.onclick=()=>{S.cq='';render()};
const ed=$('#ed');if(ed)ed.oninput=()=>{const[d,n]=getFile(S.cur);d[n]=ed.value;$('#ec').textContent=ed.value.split('\n').length+' lines';$('#es').textContent='Saved'};
}
setInterval(()=>{const u=$('#up');if(u&&S.run)u.textContent=up()},1000);

applyPrefs();
try{history.replaceState(null,'','#home')}catch(e){}const h=location.hash.slice(1);if(T[h])S.tab=h;
render();
