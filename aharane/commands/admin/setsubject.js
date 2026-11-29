import { groupCommand } from '../_group.js'
export default groupCommand({
 name:"setsubject", description:"Change the group title; requires sender and bot administrators.", usage:"setsubject <new title>", example:"!setsubject Weekend plans",
 adminOnly:true,botAdminRequired:true,capability:"groupUpdateSubject",
 run:async ({reply,rawArgs,socket,chatJid})=>{const value=String(rawArgs||'').trim();if(!value||value.length>100)return reply('Use !setsubject <title>, at most 100 characters.');await socket.groupUpdateSubject(chatJid,value);await reply('Group title updated.')},
})
