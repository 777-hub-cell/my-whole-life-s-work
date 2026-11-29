import { groupCommand } from '../_group.js'
export default groupCommand({
 name:"setdescription", description:"Change the group description; requires sender and bot administrators.", usage:"setdescription <description>", example:"!setdescription Be kind.",
 adminOnly:true,botAdminRequired:true,capability:"groupUpdateDescription",
 run:async ({reply,rawArgs,socket,chatJid})=>{const value=String(rawArgs||'').trim();if(!value||value.length>2048)return reply('Use !setdescription <text>, at most 2048 characters.');await socket.groupUpdateDescription(chatJid,value);await reply('Group description updated.')},
})
