import { join } from 'node:path'
import { createJsonState } from '../util/json-state.js'

// Stable identity for a person: the number part of a WhatsApp id. Used for notes and commands.
export const personKeyFrom = jid => String(jid || '').split('@')[0].split(':')[0]

const normalise = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const clean = (text, limit) => {
  const value = String(text || '').replace(/\s+/g, ' ').trim()
  return value.length > limit ? value.slice(0, limit - 1) + '…' : value
}

const TAG = /\[\[\s*mem(?:ory)?\s*:\s*([^\]]{2,400}?)\s*\]\]/gi
const DANGLING_TAG = /\[\[\s*mem[^\]]*$/i

/** Pulls the model's hidden [[mem: ...]] notes out of a reply. Returns the clean reply and the notes. */
export function extractMemoryTags(reply, maxNotes = 3) {
  const notes = []
  let text = String(reply || '').replace(TAG, (_, note) => { notes.push(note); return '' })
  text = text.replace(DANGLING_TAG, '')
  return { text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), notes: notes.slice(0, maxNotes) }
}

/**
 * Private notes about each person, keyed by who they are (not by chat), so they follow the person
 * from group to group. Every note remembers where it was learned:
 *   - 'dm'    notes are shown only in a direct chat with that person (never leaked into a group),
 *             unless includeDmInGroups is turned on;
 *   - 'group' notes are shown to that same person anywhere, tagged with the group they came from.
 * Notes are only ever written to the profile of the person who sent the message.
 */
export function createMemoryStore({
  dataDir,
  maxNotes = 40,
  maxNoteChars = 160,
  maxPeople = 5000,
  promptChars = 700,
  includeDmInGroups = false,
  now = Date.now,
} = {}) {
  let people = {}
  const store = dataDir ? createJsonState({ file: join(dataDir, 'chatbot-memory.json'), delayMs: 5000, snapshot: () => ({ version: 1, people }) }) : null

  function prunePeople() {
    const keys = Object.keys(people)
    if (keys.length <= maxPeople) return
    keys.sort((a, b) => (people[a].touched || 0) - (people[b].touched || 0))
    for (const key of keys.slice(0, keys.length - maxPeople)) delete people[key]
  }

  return {
    async load() {
      const saved = await store?.load()
      if (saved?.people && typeof saved.people === 'object') {
        people = saved.people
        // Older Tilly builds saved roast-level judgements as if they were lasting preferences.
        // Remove those style directives on load; factual notes and explicit boundaries stay.
        const obsoleteStyleNote = /\\b(?:rude to tilly|roast hard|loves your roasts|full treatment|be savage)\\b/i
        let changed = false
        for (const person of Object.values(people)) {
          if (!person || !Array.isArray(person.notes)) continue
          const before = person.notes.length
          person.notes = person.notes.filter(note => !obsoleteStyleNote.test(String(note?.t || '')))
          if (person.notes.length !== before) changed = true
        }
        if (changed) store?.touch()
      }
    },
    add(personKey, text, { kind = 'dm', id = '', label = '', name = '' } = {}) {
      const key = personKeyFrom(personKey)
      const note = clean(text, maxNoteChars)
      if (!key || normalise(note).length < 3) return false
      const person = (people[key] ||= { name: '', notes: [], touched: 0 })
      if (name) person.name = clean(name, 40)
      person.touched = now()
      const wanted = normalise(note)
      const existing = person.notes.find(item => {
        const other = normalise(item.t)
        return other === wanted || other.includes(wanted) || wanted.includes(other)
      })
      const source = kind === 'group' ? { s: 'g', id: String(id), l: clean(label, 40) } : { s: 'd' }
      if (existing) {
        if (normalise(note).length >= normalise(existing.t).length) existing.t = note
        existing.at = now()
        Object.assign(existing, source)
      } else {
        person.notes.push({ t: note, at: now(), ...source })
        while (person.notes.length > maxNotes) person.notes.shift()
      }
      prunePeople()
      store?.touch()
      return true
    },
    /**
     * Notes to show the model for this person in this chat, as one short string ('' when none).
     * Newest notes win when the budget runs out; the result keeps oldest-first order.
     */
    notesFor(personKey, { isGroup = false, chatId = '' } = {}) {
      const person = people[personKeyFrom(personKey)]
      if (!person?.notes.length) return ''
      const visible = person.notes.filter(note => note.s === 'g' || !isGroup || includeDmInGroups)
      const lines = []
      let used = 0
      for (let i = visible.length - 1; i >= 0; i--) {
        const note = visible[i]
        const where = note.s === 'g' && note.id !== chatId ? ` (from group "${note.l || 'another group'}")` : ''
        const line = note.t + where
        if (used + line.length > promptChars && lines.length) break
        lines.push(line)
        used += line.length + 2
      }
      return lines.reverse().join('; ')
    },
    list(personKey, { isGroup = false, chatId = '' } = {}) {
      const person = people[personKeyFrom(personKey)]
      return (person?.notes || [])
        .filter(note => note.s === 'g' || !isGroup || includeDmInGroups)
        .map(note => note.t + (note.s === 'g' && note.id !== chatId ? ` (from group "${note.l || 'another group'}")` : ''))
    },
    forget(personKey, query = '') {
      const key = personKeyFrom(personKey)
      const person = people[key]
      if (!person) return 0
      const needle = normalise(query)
      const before = person.notes.length
      person.notes = needle ? person.notes.filter(note => !normalise(note.t).includes(needle)) : []
      if (!person.notes.length) delete people[key]
      store?.touch()
      return before - person.notes.length
    },
    people: () => Object.keys(people).length,
    flush: () => store?.flush(),
  }
}
