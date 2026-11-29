import { groupCommand, targetParticipant } from '../_group.js'
export default groupCommand({
 name:"promote",description:"Promote a member in the current group.",
 usage:"promote <participant JID or phone>",example:"!promote 2348012345678",
 adminOnly:true,botAdminRequired:true,capability:'groupParticipantsUpdate',
 async run({reply,rawArgs,socket,chatJid,groupMetadata}) {
   let target
   try {target=targetParticipant(rawArgs,groupMetadata)}catch(error){await reply(error.message);return}
   if(target.admin==='superadmin') {await reply('The group creator cannot be changed by this command.');return}
   const result=await socket.groupParticipantsUpdate(chatJid,[target.id],"promote")
   if(!Array.isArray(result)||!result.length||result.some(row=>String(row.status)!=='200')) throw new Error('WhatsApp did not confirm the participant change.')
   await reply("Participant promote confirmed." )
 }
})
