import { groupCommand } from '../_group.js'
export default groupCommand({
 name:"announcement", description:"Set who can send messages: admins or everyone.", usage:"announcement admins|everyone", example:"!announcement admins",
 adminOnly:true,botAdminRequired:true,capability:"groupSettingUpdate",
 run:async ({reply,rawArgs,socket,chatJid})=>{const value=String(rawArgs||'').trim().toLowerCase();if(!['admins','everyone'].includes(value))return reply('Use !announcement admins or !announcement everyone.');await socket.groupSettingUpdate(chatJid,value==='admins'?'announcement':'not_announcement');await reply('Group sending permissions updated.')},
})
