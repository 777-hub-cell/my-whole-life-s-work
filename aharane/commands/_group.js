export function groupCommand(definition) {
  return {allowGroups:true,groupOnly:true,category:definition.adminOnly?'admin':'group',...definition,
    async run(context) {
      try {await definition.run(context)} catch {await context.reply('The group operation failed. Check current permissions and connection, then retry.')}
    }
  }
}
export function targetParticipant(rawArgs, metadata) {
  const value=String(rawArgs||'').trim()
  const jid=/^\d{7,15}$/.test(value)?value+'@s.whatsapp.net':value
  const found=metadata.participants.find(p=>[p.id,p.phoneNumber,p.lid].includes(jid))
  if(!found) throw new Error('Supply the exact JID or phone number of a current group participant.')
  return found
}
