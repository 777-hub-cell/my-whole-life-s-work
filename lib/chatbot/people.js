// Optional, deployment-specific profile for one or more verified WhatsApp identities.
// There is deliberately no built-in person, relationship or default owner profile.
const digits = value => String(value || '').replace(/\D+/g, '')
const safeText = (value, limit) => String(value ?? '')
  .replace(/[\r\n\[\]]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, limit)

export function createPeople(env = process.env) {
  const numbers = new Set(
    String(env.CHATBOT_PROFILE_NUMBERS || '')
      .split(/[,;\s]+/)
      .map(digits)
      .filter(number => number.length >= 7 && number.length <= 15),
  )
  const name = safeText(env.CHATBOT_PROFILE_NAME, 40)
  const relationship = safeText(env.CHATBOT_PROFILE_RELATIONSHIP, 80)
  const aliases = String(env.CHATBOT_PROFILE_ALIASES || '')
    .split(/[,;\n]+/)
    .map(value => safeText(value, 40))
    .filter(Boolean)
    .slice(0, 5)

  return {
    /** A profile line is added only for a number explicitly configured by this installation. */
    profileLine(personKey) {
      const number = digits(personKey)
      if (!number || !numbers.has(number) || !name) return ''
      const identity = relationship ? name + ', ' + relationship : name
      const aka = aliases.length ? ' Also known as ' + aliases.join(' or ') + '.' : ''
      return '[profile: this is ' + identity + '.' + aka + ' Verified by the configured WhatsApp number.]'
    },
  }
}
