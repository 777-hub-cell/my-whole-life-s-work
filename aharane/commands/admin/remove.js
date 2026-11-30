import { groupCommand, isBotParticipant, targetParticipant } from '../_group.js'
export default groupCommand({
 name:"remove",description:"Remove a member from the current group.",
 usage:"remove <participant JID or phone>",example:"!remove 2348012345678",
 adminOnly:true,botAdminRequired:true,capability:'groupParticipantsUpdate',
 async run({reply,rawArgs,socket,chatJid,groupMetadata}) {
   let target
   try {target=targetParticipant(rawArgs,groupMetadata)}catch(error){await reply(error.message);return}
   if(isBotParticipant(target,socket)) {await reply('This command cannot target the bot account.');return}
   if(target.admin==='superadmin') {await reply('The group creator cannot be changed by this command.');return}
   const result=await socket.groupParticipantsUpdate(chatJid,[target.id],"remove")
   if(!Array.isArray(result)||!result.length||result.some(row=>String(row.status)!=='200')) throw new Error('WhatsApp did not confirm the participant change.')
   await reply("Participant remove confirmed." )
 }
})
