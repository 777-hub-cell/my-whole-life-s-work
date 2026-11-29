import { groupCommand } from '../_group.js'
export default groupCommand({
 name:"members", description:"List current group participant IDs.", usage:"members", example:"!members",
 adminOnly:false,botAdminRequired:false,
 run:async ({reply,groupMetadata:m}) => { const ids=m.participants.map(p=>p.id); for(let i=0;i<ids.length;i+=50) await reply(ids.slice(i,i+50).join('\n')); },
})
