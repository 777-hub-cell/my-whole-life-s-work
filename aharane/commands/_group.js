export function groupCommand(definition) {
  return {allowGroups:true,groupOnly:true,category:definition.adminOnly?'admin':'group',...definition,
    async run(context) {
      try {await definition.run(context)} catch {await context.reply('The group operation failed. Check current permissions and connection, then retry.')}
    }
  }
}
const stripDevice = value => String(value || '').replace(/:\d+(?=@)/, '')
/** True when the participant is the linked bot account itself (id, LID or phone number, device suffix ignored). */
export function isBotParticipant(participant, socket) {
  const own = [socket?.user?.id, socket?.user?.lid].map(stripDevice).filter(Boolean)
  return [participant?.id, participant?.lid, participant?.phoneNumber].map(stripDevice).filter(Boolean).some(id => own.includes(id))
}
export function targetParticipant(rawArgs, metadata) {
  const value=String(rawArgs||'').trim()
  const jid=/^\d{7,15}$/.test(value)?value+'@s.whatsapp.net':value
  const found=metadata.participants.find(p=>[p.id,p.phoneNumber,p.lid].includes(jid))
  if(!found) throw new Error('Supply the exact JID or phone number of a current group participant.')
  return found
}
