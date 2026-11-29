import { groupCommand } from '../_group.js'
export default groupCommand({
 name:"rules", description:"Show the current group description.", usage:"rules", example:"!rules",
 adminOnly:false,botAdminRequired:false,
 run:async ({reply,groupMetadata:m}) => reply(m.desc || 'This group has no description.'),
})
