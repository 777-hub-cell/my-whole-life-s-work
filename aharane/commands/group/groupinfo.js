import { groupCommand } from '../_group.js'
export default groupCommand({
 name:"groupinfo", description:"Show the current group title and member count.", usage:"groupinfo", example:"!groupinfo",
 adminOnly:false,botAdminRequired:false,
 run:async ({reply,groupMetadata:m}) => reply(m.subject+'\nMembers: '+m.participants.length+'\nCreated: '+(m.creation?new Date(m.creation*1000).toISOString():'Unavailable')),
})
