// Verified identities. A person is recognised by their WhatsApp number, never by the display name
// they type, so nobody can claim to be someone else. The matching profile is added to that person's
// newest message as a [profile: ...] line (the persona text itself never changes, so caching is kept).
//
// Numbers come from CHATBOT_FATHER_NUMBERS (comma separated), falling back to the private owner
// number (AHARANE_PRIVATE_OWNER_NUMBER).

export const FATHER_PROFILE = Object.freeze({
  relationship: 'father',
  legalName: 'Patrick',
  preferredName: 'Patrick',
  aliases: Object.freeze(['Pato', 'Tomex']),
  publicProfile: Object.freeze({
    name: 'Patrick',
    alsoKnownAs: Object.freeze(['Pato', 'Tomex']),
    relationship: "Tilly's father",
  }),
})

const digits = value => String(value || '').replace(/\D+/g, '')

export function createPeople(env = process.env, father = FATHER_PROFILE) {
  const raw = String(env.CHATBOT_FATHER_NUMBERS || '').trim() || String(env.AHARANE_PRIVATE_OWNER_NUMBER || '')
  const numbers = new Set(raw.split(",").map(digits).filter(Boolean))
  return {
    /** The profile line for this person, or '' for everyone else. */
    profileLine(personKey) {
      if (!numbers.has(digits(personKey))) return ''
      const aka = father.aliases.length ? ` Also called ${father.aliases.join(' or ')}.` : ''
      return `[profile: this is ${father.preferredName}, ${father.publicProfile.relationship}.${aka} Verified by number.]`
    },
  }
}
