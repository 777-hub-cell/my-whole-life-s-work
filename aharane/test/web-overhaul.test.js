import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'
import { createChatStore } from '../src/chat-store.js'
import { aggregateMessageActivity } from '../src/message-analytics.js'
const jid='120363000000000001@g.us'
const message=(id,name='Amara',extra={})=>({key:{id,remoteJid:jid,participant:'2348000000003@s.whatsapp.net',fromMe:false},pushName:name,messageTimestamp:1700000000,message:{conversation:'Review'},...extra})
async function withStore(fn){const dir=await mkdtemp(join(tmpdir(),'aharane-web-'));try{await fn(createChatStore({dataDir:dir}),dir)}finally{await rm(dir,{recursive:true,force:true})}}

test('group subject survives different participants, edits, restart and independent accounts',()=>withStore(async(store,dir)=>{
 await store.updateGroupMetadata('private',[{id:jid,subject:'Design collective'}])
 await store.recordMessage({sessionId:'private',message:message('first')})
 await store.recordMessage({sessionId:'private',message:message('second','Tunde')})
 assert.equal((await store.listChats('private'))[0].name,'Design collective')
 assert.equal((await store.getMessages('private',jid))[1].pushName,'Tunde')
 assert.equal((await store.listChats('private'))[0].lastParticipant,'Tunde')
 await store.recordMessage({sessionId:'public',message:message('third','Wrong group title')})
 assert.equal((await store.listChats('public'))[0].name,'WhatsApp group')
 await store.updateGroupMetadata('private',[{id:jid,subject:'New subject'}])
 assert.equal((await createChatStore({dataDir:dir}).listChats('private'))[0].name,'New subject')
 assert.equal((await store.listChats('private',{query:'New subject'})).length,1)
}))

test('sender pushName never renames a direct chat to You on outgoing messages',()=>withStore(async store=>{
 const direct='2348000000003@s.whatsapp.net'
 await store.recordMessage({sessionId:'private',message:{...message('a','Amara'),key:{id:'a',remoteJid:direct,fromMe:false}}})
 await store.recordMessage({sessionId:'private',message:{...message('b','You'),key:{id:'b',remoteJid:direct,fromMe:true},messageTimestamp:1700000001}})
 assert.equal((await store.listChats('private'))[0].name,'Amara')
}))

test('sticker MIME defaults to WebP, transient download retains retry source and cached bytes',()=>withStore(async store=>{
 const sticker=message('sticker','Amara',{message:{ephemeralMessage:{message:{stickerMessage:{fileLength:12,isAnimated:true}}}}})
 await store.recordMessage({sessionId:'private',message:sticker})
 let calls=0
 await assert.rejects(store.downloadMessageMedia('private',jid,'sticker',async()=>{calls++;throw new Error('network')},{}),error=>error.status===502)
 assert.equal((await store.getMessages('private',jid))[0].mediaAvailable,true)
 const bytes=Buffer.from('RIFFfixtureWEBP')
 await store.downloadMessageMedia('private',jid,'sticker',async()=>{calls++;return bytes},{})
 const row=(await store.getMessages('private',jid))[0]
 assert.equal(row.mimeType,'image/webp');assert.ok(row.mediaUrl)
 const media=await store.getMedia('private','sticker');assert.equal(media.mimeType,'image/webp')
 await store.downloadMessageMedia('private',jid,'sticker',async()=>{throw new Error('must be cached')},{})
 assert.equal(calls,3)
}))

test('slow attachment download does not hold incoming append queue; concurrent fetches deduplicate',()=>withStore(async store=>{
 await store.recordMessage({sessionId:'private',message:message('media','Amara',{message:{imageMessage:{mimetype:'image/jpeg',fileLength:4}}})})
 let release,started,calls=0;const active=new Promise(resolve=>started=resolve),block=new Promise(resolve=>release=resolve)
 const download=async()=>{calls++;started();await block;return Buffer.from('JPEG')}
 const first=store.downloadMessageMedia('private',jid,'media',download,{})
 await active;const second=store.downloadMessageMedia('private',jid,'media',download,{})
 try{await Promise.race([store.recordMessage({sessionId:'private',message:message('text')}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Text blocked behind media')),500))])}finally{release()}
 await Promise.all([first,second]);assert.equal(calls,1)
 assert.equal((await store.getMessages('private',jid)).length,2)
}))

test('publication follows durable append, excludes content and provides pipeline timestamps',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aharane-events-'));const events=[]
 try{const store=createChatStore({dataDir:dir,onChange:event=>events.push(event)});await store.recordMessage({sessionId:'private',message:message('one'),receivedAt:123});assert.equal(events.length,1);assert.equal(events[0].receivedAt,123);assert.ok(events[0].publishedAt>=events[0].persistedAt);assert.ok(!JSON.stringify(events).includes('Review'));assert.equal((await createChatStore({dataDir:dir}).getMessages('private',jid)).length,1)}finally{await rm(dir,{recursive:true,force:true})}
})

test('authorship and command outcomes remain stable when WhatsApp echoes a sent message',()=>withStore(async store=>{
 const sent=message('echo','You',{key:{id:'echo',remoteJid:jid,fromMe:true},message:{conversation:'.ping'}})
 await store.recordMessage({sessionId:'private',message:sent,origin:'owner'})
 await store.setCommandOutcome('private',jid,'echo','succeeded')
 await store.recordMessage({sessionId:'private',message:sent})
 const report=await store.analytics({month:'2023-11',now:Date.parse('2023-11-30T00:00:00Z')})
 assert.equal(report.totals.owner,1);assert.equal(report.totals.personal,0);assert.equal(report.totals.commands,1);assert.equal(report.totals.succeeded,1)
}))

test('analytics uses UTC boundaries, deduplicates and labels legacy outbound honestly',()=>{
 const now=Date.parse('2026-11-30T23:00:00Z'),row={accountId:'private',jid,id:'1',timestamp:Date.parse('2026-11-01T00:00:00Z'),fromMe:true,origin:'owner'}
 const rows=[row,row,{...row,id:'2',origin:'bot'},{...row,id:'3',origin:''},{...row,id:'4',commandInvocation:true,commandOutcome:'failed'},{...row,id:'5',timestamp:Date.parse('2026-10-31T23:59:59Z')},{...row,id:'6',accountId:'public'}]
 const report=aggregateMessageActivity(rows,{month:'2026-11',account:'private',now})
 assert.equal(report.days.length,30);assert.equal(report.days[0].owner,2);assert.equal(report.totals.personal,1);assert.equal(report.totals.failed,1);assert.equal(report.totals.bot,1);assert.equal(report.totals.unknownOutbound,1)
 assert.throws(()=>aggregateMessageActivity(rows,{month:'2026-13',now}),/historical month/)
 assert.throws(()=>aggregateMessageActivity(rows,{account:'other',now}),/reporting account/)
 assert.equal(aggregateMessageActivity([],{period:'last30',now}).days.length,30)
 assert.equal(aggregateMessageActivity([],{now}).availableSince,null)
})

test('online web sends continue when encrypted local outbox persistence is unavailable', async () => {
 const bridge = await readFile(new URL('../control-centre/production-bridge.js', import.meta.url), 'utf8')
 const sendStart = bridge.indexOf('async function sendChatP(msg)')
 const sendEnd = bridge.indexOf('function blobDataUrlP', sendStart)
 assert.ok(sendStart >= 0 && sendEnd > sendStart)
 const send = bridge.slice(sendStart, sendEnd)
 assert.match(send, /const durable=await persistOutboxP\(account\)/)
 assert.match(send, /if\(!durable&&!navigator\.onLine\)/)
 assert.ok(send.indexOf('retryOutboxP(item)') > send.indexOf('if(!durable&&!navigator.onLine)'))
 assert.doesNotMatch(send, /if\(!await persistOutboxP\(account\)\)\{items\.pop\(\);throw/)

 const workspace = await readFile(new URL('../control-centre/web-workspace.js', import.meta.url), 'utf8')
 assert.match(workspace, /function portTypesCompatible/)
 assert.match(workspace, /canConnectPort\(W\.pendingSocket,candidate\)/)
 assert.match(workspace, /Connection added; replaced/)
 assert.match(workspace, /watchBuilderGeometry\(\)/)
})

test('live reconnect resynchronises and merging handles identical timestamps and tombstones',async()=>{
 const context={setTimeout,clearTimeout,setInterval,clearInterval,Date,console};context.globalThis=context
 vm.runInNewContext(await readFile(new URL('../control-centre/product-core.js',import.meta.url),'utf8'),context)
 const {mergeMessages,createLiveConnection}=context.AharaneCore
 const merged=mergeMessages([{id:'b',timestamp:1,text:'old'},{id:'c',timestamp:1}],[{id:'a',timestamp:1},{id:'b',timestamp:1,text:'new'}],['c'])
 assert.equal(JSON.stringify(merged.map(row=>row.id)),JSON.stringify(['a','b']));assert.equal(merged[1].text,'new')
 const sockets=[],pending=[];let syncs=0,events=0
 class Socket{constructor(){sockets.push(this);this.readyState=1}close(){this.onclose?.()}send(){}}
 const live=createLiveConnection({url:'ws://local',WebSocket:Socket,onEvent:()=>events++,onSync:()=>syncs++,timers:{setTimeout:fn=>{pending.push(fn);return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}}})
 live.start();sockets[0].onopen();sockets[0].onmessage({data:'{"type":"chat.changed"}'});sockets[0].onmessage({data:'broken'});sockets[0].onclose();pending.shift()();sockets[1].onopen();assert.equal(syncs,2);assert.equal(events,1);live.stop()
})
test('source editor discovery, PWA precache and immutable recovery stay synchronised',async()=>{
 const bridge=await readFile(new URL('../control-centre/production-bridge.js',import.meta.url),'utf8'),sw=await readFile(new URL('../control-centre/sw.js',import.meta.url),'utf8')
 const paths=JSON.parse(bridge.match(/const APP_SOURCE_PATHS=(\[[^;]+\]);/)[1])
 const sandbox={self:{addEventListener(){}}};sandbox.globalThis=sandbox;vm.runInNewContext(sw+'\nglobalThis.shell=APP_SHELL;globalThis.sources=SOURCE_PATHS;',sandbox)
 for(const file of paths){assert.ok(sandbox.shell.includes('/aharane/studio/'+file));assert.equal(sandbox.sources.get('/aharane/studio/'+file),file);assert.ok((await readFile(new URL('../control-centre/'+file,import.meta.url))).length>0)}
 assert.equal(sandbox.sources.has('/aharane/studio/recover.html'),false);assert.equal(sandbox.sources.has('/aharane/studio/sw.js'),false)
 for(const asset of sandbox.shell.filter(path=>path!=='/aharane/studio/'))assert.ok((await readFile(new URL('../control-centre/'+asset.slice('/aharane/studio/'.length),import.meta.url))).length>0)
})
test('unknown prefix-looking text is not reported as an executed command',()=>withStore(async store=>{
 await store.recordMessage({sessionId:'private',message:message('plain','You',{key:{id:'plain',remoteJid:jid,fromMe:true},message:{conversation:'.not_a_registered_command'}}),origin:'owner'})
 const report=await store.analytics({month:'2023-11',now:Date.parse('2023-11-30T00:00:00Z')});assert.equal(report.totals.commands,0);assert.equal(report.totals.personal,1)
}))
test('cached legacy group names cannot turn a participant into the title',async()=>{
 const sandbox={};sandbox.globalThis=sandbox;vm.runInNewContext(await readFile(new URL('../control-centre/product-core.js',import.meta.url),'utf8'),sandbox)
 const name=sandbox.AharaneCore.conversationName
 assert.equal(name({jid,group:true,name:'Latest participant'}),'WhatsApp group')
 assert.equal(name({jid,group:true,name:'Actual subject',subjectKnown:true}),'Actual subject')
 assert.equal(name({jid:'2348000000003@s.whatsapp.net',name:'Amara'}),'Amara')
})
test('history backfill deduplicates overlapping pages and cannot downgrade live content',()=>withStore(async store=>{
 await store.recordMessage({sessionId:'private',message:message('live','Amara',{message:{conversation:'Newer edit'}})})
 const batch=[message('live','Old participant'),message('old-1'),message('old-1'),message('old-2')]
 assert.equal((await store.recordHistoryMessages({sessionId:'private',messages:batch})).added,2)
 assert.equal((await store.recordHistoryMessages({sessionId:'private',messages:batch})).added,0)
 const rows=await store.getMessages('private',jid);assert.equal(rows.length,3);assert.equal(rows.find(row=>row.id==='live').text,'Newer edit');assert.equal((await store.getMessages('public',jid)).length,0)
}))
