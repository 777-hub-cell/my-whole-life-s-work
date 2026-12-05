import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const modulePath=process.argv[2]?pathToFileURL(resolve(process.argv[2])).href:new URL('../src/chat-store.js',import.meta.url).href
const {createChatStore}=await import(modulePath)
const dir=await mkdtemp(join(tmpdir(),'aharane-benchmark-')),store=createChatStore({dataDir:dir,logger:{warn(){}}}),jid='2348000000003@s.whatsapp.net'
const make=(id,media=false)=>({key:{id,remoteJid:jid,fromMe:false},messageTimestamp:Math.floor(Date.now()/1000),message:media?{imageMessage:{mimetype:'image/jpeg',fileLength:4}}:{conversation:'synthetic benchmark'}})
const latencies=[]
try{
 for(let i=0;i<10;i++){
  await store.recordMessage({sessionId:'private',message:make('image-'+i,true)})
  let started;const ready=new Promise(resolve=>started=resolve)
  const pending=store.downloadMessageMedia('private',jid,'image-'+i,async()=>{started();await new Promise(resolve=>setTimeout(resolve,200));return Buffer.from('JPEG')},{})
  await ready;const at=performance.now();await store.recordMessage({sessionId:'private',message:make('text-'+i)});latencies.push(performance.now()-at);await pending
 }
 const at=performance.now();await Promise.all(Array.from({length:100},(_,i)=>store.recordMessage({sessionId:'private',message:make('burst-'+i)})));const burstMs=performance.now()-at
 const rows=await store.getMessages('private',jid,{limit:500});latencies.sort((a,b)=>a-b)
 console.log(JSON.stringify({scenario:'Text persistence during a controlled 200 ms attachment retrieval',samples:latencies.length,p50Ms:+latencies[4].toFixed(3),p95Ms:+latencies[9].toFixed(3),burst100Ms:+burstMs.toFixed(3),storedMessages:rows.length},null,2))
}finally{await rm(dir,{recursive:true,force:true})}
