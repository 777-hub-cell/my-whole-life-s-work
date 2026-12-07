/** Local integration harness. Temporary data only; no deployed accounts touched. */
import http from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile, mkdir, cp, symlink, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes, scryptSync, createHmac } from 'node:crypto'
import { createChatStore } from '../src/chat-store.js'
import { WebSocket, WebSocketServer } from 'ws'
import { saveOwnerConfig } from '../src/owner-config.js'
const dataDir = await mkdtemp(join(tmpdir(), 'aharane-e2e-'))
const sessionKey=randomBytes(32),salt=randomBytes(16),expiry=Math.floor(Date.now()/1000)+3600
const admin=expiry+'.'+createHmac('sha256',sessionKey).update('aharane-admin-session-v2:'+expiry).digest('base64url')
await writeFile(join(dataDir,'admin-auth.json'),JSON.stringify({salt:salt.toString('base64url'),sessionKey:sessionKey.toString('base64url'),passwordHash:scryptSync('local-test-password',salt,64).toString('base64url')}),{mode:0o600})
const port = Number(process.env.TEST_PORT || 8791), backendPort = port + 1
await mkdir(join(dataDir,'whatsapp-auth-private'),{recursive:true})
await writeFile(join(dataDir,'whatsapp-auth-private','creds.json'),JSON.stringify({registered:false,me:{id:'2348000000001@s.whatsapp.net'}}),{mode:0o600})
const store = createChatStore({ dataDir })
await store.init()
await saveOwnerConfig(join(dataDir,'owner-config.json'),{ownerNumber:'2348000000001',privateOwnerNumber:'2348000000001',publicOwnerNumber:'2348000000001',publicBotNumber:'2348000000002'})
const group='120363000000000001@g.us', direct='2348000000003@s.whatsapp.net'
await store.updateGroupMetadata('private',[{id:group,subject:'Design collective'}])
for(let i=0;i<130;i++)await store.recordMessage({sessionId:'private',message:{key:{id:'fixture-'+String(i).padStart(4,'0'),remoteJid:group,fromMe:i%3===0,participant:'2348000000003@s.whatsapp.net'},pushName:i%2?'Amara':'Tunde',messageTimestamp:Math.floor(Date.now()/1000)-140+i,message:i===129?{extendedTextMessage:{text:'Design review 129',contextInfo:{stanzaId:'fixture-0128',quotedMessage:{conversation:'Design review 128'}}}}:{conversation:'Design review '+i}},origin:i%3===0?'owner':''})
await store.applyReaction('private',group,'fixture-0128','👍','Fixture participant')
await store.recordMessage({sessionId:'private',message:{key:{id:'fixture-direct',remoteJid:direct,fromMe:false},pushName:'Amara',messageTimestamp:Math.floor(Date.now()/1000),message:{conversation:'Ready for the next review?'}}})
await store.recordMessage({sessionId:'private',message:{key:{id:'fixture-sticker',remoteJid:group,fromMe:false,participant:direct},pushName:'Amara',messageTimestamp:Math.floor(Date.now()/1000),message:{stickerMessage:{mimetype:'image/webp',fileLength:200,url:'https://media.invalid/test',mediaKey:Buffer.alloc(32)}}}})
await store.recordMessage({sessionId:'public',message:{key:{id:'fixture-public',remoteJid:direct,fromMe:false},pushName:'Amara',messageTimestamp:Math.floor(Date.now()/1000),message:{conversation:'!ping'}}})
await store.setCommandOutcome('public',direct,'fixture-public','succeeded')
const appBase=join(dataDir,'installation'),release=join(appBase,'releases','fixture')
await mkdir(release,{recursive:true})
for(const item of ['src','control-centre','public','scripts','test','examples','commands','private-commands','plugins','lib','docs','dev','e2e','package.json','package-lock.json','README.md'])await cp(new URL('../'+item,import.meta.url),join(release,item),{recursive:true}).catch(error=>{if(error.code!=='ENOENT')throw error})
await symlink(release,join(appBase,'current'))
const backend=spawn(process.execPath,['--import','./dev/fixture-loader.mjs','src/index.js'],{cwd:new URL('../',import.meta.url),env:{...process.env,AHARANE_HOST:'127.0.0.1',AHARANE_PORT:String(backendPort),AHARANE_DATA_DIR:dataDir,AHARANE_APP_BASE:appBase,AHARANE_ADMIN_TOKEN:admin,LOG_LEVEL:'error'},stdio:['ignore','inherit','inherit']})
let swVersion=0
const server=http.createServer((req,res)=>{
 if(req.url==='/__test__/sw-version'&&req.method==='POST'){swVersion++;res.writeHead(200);res.end(String(swVersion));return}
 if(swVersion&&req.url.split('?')[0]==='/aharane/studio/sw.js'){readFile(new URL('../control-centre/sw.js',import.meta.url),'utf8').then(source=>{res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});res.end(source.replace(/shell-v\d+/,version=>version+'-test-'+swVersion))});return}
 if(process.env.BASELINE_UI_DIR&&req.url.startsWith('/aharane/studio/')){
  const path=req.url.split('?')[0].slice('/aharane/studio/'.length)||'index.html';if(path.includes('..')){res.writeHead(400);res.end();return}
  readFile(join(process.env.BASELINE_UI_DIR,path)).then(bytes=>{res.writeHead(200,{'Content-Type':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.html')?'text/html':'application/octet-stream'});res.end(bytes)}).catch(()=>{res.writeHead(404);res.end()});return
 }

 if(req.url==='/__test__/incoming'&&req.method==='POST'){
  let body='';req.on('data',chunk=>body+=chunk);req.on('end',async()=>{try{const {text,id,subject}=JSON.parse(body);if(subject)await store.updateGroupMetadata('private',[{id:group,subject}]);else await store.recordMessage({sessionId:'private',message:{key:{id:id||'live-'+Date.now(),remoteJid:group,fromMe:false,participant:direct},pushName:'New participant',messageTimestamp:Math.floor(Date.now()/1000),message:{conversation:text||'Live message'}}});for(const client of testWss.clients)client.send(JSON.stringify({type:'chat.changed',data:{accountId:'private',jid:group,receivedAt:Date.now()}}));res.writeHead(200,{'Content-Type':'application/json'});res.end('{"ok":true}')}catch(error){res.writeHead(400);res.end(error.message)}});return
 }
 if(req.url==='/__test__/reset-sticker'&&req.method==='POST'){
 store.recordMessage({sessionId:'private',message:{key:{id:'fixture-sticker',remoteJid:group,fromMe:false,participant:direct},pushName:'Amara',messageTimestamp:Math.floor(Date.now()/1000),message:{stickerMessage:{mimetype:'image/webp',fileLength:200,fileName:'sticker-'+Date.now()+'.webp'}}}}).then(()=>{res.writeHead(200);res.end('ok')});return
 }
 if(req.url==='/__test__/materialize-sticker'&&req.method==='POST'){
  const bytes=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64');
  store.downloadMessageMedia('private',group,'fixture-sticker',async()=>bytes,{}).then(()=>{res.writeHead(200);res.end('ok')}).catch(error=>{res.writeHead(500);res.end(error.message)});return
 }
 const path=req.url.startsWith('/aharane/')?req.url.slice('/aharane'.length):req.url
 const proxy=http.request({host:'127.0.0.1',port:backendPort,path,method:req.method,headers:{...req.headers,authorization:'Bearer '+admin}},upstream=>{res.writeHead(upstream.statusCode,upstream.headers);upstream.pipe(res)});proxy.on('error',()=>{res.writeHead(503);res.end('Starting local test service')});req.pipe(proxy)
})
const testWss=new WebSocketServer({noServer:true})
server.on('upgrade',(req,socket,head)=>testWss.handleUpgrade(req,socket,head,client=>{
 const upstream=new WebSocket('ws://127.0.0.1:'+backendPort+'/ws',{headers:{authorization:'Bearer '+admin}})
 upstream.on('message',data=>{if(client.readyState===1)client.send(data.toString())});client.on('message',data=>{if(upstream.readyState===1)upstream.send(data.toString())});upstream.on('close',()=>client.close());client.on('close',()=>upstream.close());upstream.on('error',()=>client.close())
}))
server.listen(port,'127.0.0.1',()=>console.log('Local integration server: http://127.0.0.1:'+port+'/aharane/studio/'))
let stopped=false
async function stop(){if(stopped)return;stopped=true;server.close();backend.kill('SIGTERM');await new Promise(resolve=>backend.once('exit',resolve));await rm(dataDir,{recursive:true,force:true});process.exit(0)}
process.on('SIGINT',stop);process.on('SIGTERM',stop)
