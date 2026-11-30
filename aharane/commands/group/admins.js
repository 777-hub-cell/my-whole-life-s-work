import { groupCommand } from '../_group.js'
export default groupCommand({
 name:"admins", description:"List current group administrators.", usage:"admins", example:"!admins",
 adminOnly:false,botAdminRequired:false,
 run:async ({reply,groupMetadata:m}) => reply(m.participants.filter(p=>['admin','superadmin'].includes(p.admin)).map(p=>p.id).join('\n') || 'No administrators were reported.'),
})
