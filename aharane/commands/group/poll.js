import { groupCommand } from '../_group.js'
export default groupCommand({
 name:"poll", description:"Create a single-choice group poll with 2–12 unique options.", usage:"poll question | option | option", example:"!poll Lunch? | Rice | Pasta",
 adminOnly:false,botAdminRequired:false,capability:"sendMessage",
 run:async ({reply,rawArgs,socket,chatJid}) => {const values=String(rawArgs||'').split('|').map(v=>v.trim());const [name,...options]=values;if(!name||name.length>120||options.length<2||options.length>12||options.some(v=>!v||v.length>100)||new Set(options.map(v=>v.toLowerCase())).size!==options.length) return reply('Use !poll question | option | option with 2–12 unique options.');await socket.sendMessage(chatJid,{poll:{name,values:options,selectableCount:1}})},
})
