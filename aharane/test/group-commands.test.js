import test from 'node:test'
import assert from 'node:assert/strict'
import { loadCommandRegistry, dispatchCommand } from '../src/command-registry.js'
import { authorizeGroupCommand } from '../src/group-command-authorization.js'
const registry=await loadCommandRegistry(new URL('../commands/',import.meta.url),{scope:'public'})
const group='120363000000000001@g.us', sender='2348077777777@s.whatsapp.net', bot='2348099999999@s.whatsapp.net', target='2348011111111@s.whatsapp.net'
const proof=over=>({source:'direct',sessionId:'public',remoteJid:group,participantJid:sender,senderJid:sender,ownJid:bot,message:{key:{id:'m1',remoteJid:group,participant:sender,fromMe:false},message:{conversation:'!rules'}},...over})
const fixture=(senderAdmin=null,botAdmin='admin')=>({id:group,subject:'Weekend plans',desc:'Be kind.',creation:0,participants:[{id:sender,admin:senderAdmin},{id:bot,admin:botAdmin},{id:target,admin:null}]})
function connection(metadata) {
  const calls=[]
  const socket={groupMetadata:async jid=>{calls.push(['metadata',jid]);return metadata}}
  for(const name of ['groupUpdateSubject','groupUpdateDescription','groupSettingUpdate','sendMessage']) socket[name]=async(...args)=>{calls.push([name,...args]);return {key:{id:'sent'}}}
  socket.groupParticipantsUpdate=async(...args)=>{calls.push(['groupParticipantsUpdate',...args]);return [{jid:target,status:'200'}]}
  return {socket,calls}
}
test('ordinary group participant commands work without admin authority',async()=>{
 const {socket,calls}=connection(fixture())
 const replies=[]
 for(const command of ['rules','groupinfo','admins','members','poll Lunch? | Rice | Pasta','ping','sum 2 3']) {
  assert.equal(await dispatchCommand({registry,rawText:'!'+command,auth:proof(),context:{socket,reply:async v=>replies.push(v)}}),true,command)
 }
 assert.ok(replies.includes('Be kind.'))
 assert.ok(replies.includes('5'))
 assert.ok(replies.some(v=>v.includes('Members: 3')))
 assert.ok(calls.some(c=>c[0]==='sendMessage'&&c[2].poll.name==='Lunch?'))
})
test('all group admin operations require verified sender AND bot administrators',async()=>{
 for(const command of ['setsubject New title','setdescription New rules','announcement admins','remove '+target,'promote '+target,'demote '+target]) {
  for(const [role,botRole,allowed] of [[null,'admin',false],['admin',null,false],['admin','admin',true]]) {
    const {socket,calls}=connection(fixture(role,botRole))
    const result=await dispatchCommand({registry,rawText:'!'+command,auth:proof(),context:{socket,reply:async()=>{}}})
    assert.equal(result,allowed,command+' sender='+role+' bot='+botRole)
    assert.equal(calls.filter(c=>c[0]!=='metadata').length,allowed?1:0)
  }
 }
})
test('group proof fails closed for forged source, session, sender or metadata',async()=>{
 const command=registry.commands.get('setsubject')
 const {socket}=connection(fixture('admin'))
 for(const auth of [
   proof({source:'api'}),proof({sessionId:'private'}),proof({participantJid:target}),
   proof({ownJid:''}),proof({message:{key:{id:'m',remoteJid:group,participant:sender,fromMe:true},message:{conversation:'!setsubject'}}}),
   proof({remoteJid:'120363999999999999@g.us'}),
 ]) assert.equal((await authorizeGroupCommand(auth,command,socket)).allow,false)
 for(const metadata of [null,{...fixture('admin'),id:'wrong@g.us'},{...fixture('admin'),participants:[]}]){
   assert.equal((await authorizeGroupCommand(proof(),command,connection(metadata).socket)).allow,false)
 }
 assert.equal((await authorizeGroupCommand(proof(),command,{groupMetadata:async()=>{throw new Error('offline')}})).reason,'group-metadata-unavailable')
 assert.equal((await authorizeGroupCommand(proof(),command,{groupMetadata:socket.groupMetadata})).reason,'group-capability-unavailable')
})
test('caller-supplied admin flags never grant group authority',async()=>{
 const {socket}=connection(fixture())
 const denied=[]
 assert.equal(await dispatchCommand({registry,rawText:'!setsubject Forged',auth:proof(),context:{socket,isAdmin:true,isGroupAdmin:true,isPublicOwner:true,groupMetadata:fixture('admin'),reply:async()=>{throw new Error('must not run')}},onDenied:d=>denied.push(d.reason)}),false)
 assert.deepEqual(denied,['group-admin-required'])
})
test('group help omits admin commands for ordinary members and shows them for administrators',async()=>{
 for(const [role,visible] of [[null,false],['admin',true]]) {
  const {socket}=connection(fixture(role))
  let output
  await dispatchCommand({registry,rawText:'!help',auth:proof(),context:{socket,reply:async v=>{output=v}}})
  assert.equal(output.includes('!setsubject'),visible)
  assert.ok(output.includes('!poll'))
 }
})
test('group-only operations deny direct messages and private account dispatch',async()=>{
 const jid=sender
 const direct=proof({remoteJid:jid,participantJid:undefined,message:{key:{id:'m',remoteJid:jid,fromMe:false},message:{conversation:'!rules'}}})
 assert.equal(await dispatchCommand({registry,rawText:'!rules',auth:direct}),false)
 assert.equal(await dispatchCommand({registry,rawText:'!ping',auth:proof({sessionId:'private'}),context:{socket:connection(fixture()).socket}}),false)
})
test('group participant changes reject absent targets and unconfirmed transport results',async()=>{
 const {socket,calls}=connection(fixture('admin'))
 let output
 await dispatchCommand({registry,rawText:'!remove 2348000000000',auth:proof(),context:{socket,reply:async v=>{output=v}}})
 assert.match(output,/current group participant/)
 assert.equal(calls.filter(c=>c[0]==='groupParticipantsUpdate').length,0)
 socket.groupParticipantsUpdate=async()=>[{status:'403'}]
 await dispatchCommand({registry,rawText:'!remove '+target,auth:proof(),context:{socket,reply:async v=>{output=v}}})
 assert.match(output,/failed/)
})
test('poll rejects duplicate options without sending',async()=>{
 const {socket,calls}=connection(fixture())
 let output
 await dispatchCommand({registry,rawText:'!poll Lunch | Rice | rice',auth:proof(),context:{socket,reply:async v=>{output=v}}})
 assert.match(output,/unique options/)
 assert.equal(calls.filter(c=>c[0]==='sendMessage').length,0)
})
test('remove and demote refuse to target the bot account itself',async()=>{
 for(const command of ['remove','demote']) {
  const {socket,calls}=connection(fixture('admin'))
  socket.user={id:bot.replace('@',':7@')}
  let output
  await dispatchCommand({registry,rawText:'!'+command+' '+bot,auth:proof(),context:{socket,reply:async v=>{output=v}}})
  assert.match(output,/cannot target the bot account/,command)
  assert.equal(calls.filter(c=>c[0]==='groupParticipantsUpdate').length,0,command)
 }
})
