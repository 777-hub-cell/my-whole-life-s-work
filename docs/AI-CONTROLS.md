# AI controls, memory and group summaries

## Turn the AI on or off (owner only)

Send these from the **private account's self-chat** (prefix `.`). The choice is saved and survives restarts.

| Command | Effect |
| --- | --- |
| `.ai off dm` / `.ai on dm` | All direct chats |
| `.ai off groups` / `.ai on groups` | Every group (also clears per-group exceptions) |
| `.ai off all` / `.ai on all` | Direct chats and all groups |
| `.ai off group Football` | One group, by name (or by the last digits of its id) |
| `.ai on group Football` | One group back on, even when groups are off in general |
| `.ai status` | Current switches and exceptions |
| `.ai groups [filter]` | Known groups with their state |

When the AI is off for a chat the bot stays silent there: no replies, no memory, no summaries, and no group text is saved. Switching a group (or all groups) off deletes the group text already saved.

## What the bot remembers

* **Per chat (short term):** the recent conversation, kept in order so the provider's prompt cache hits. In a group every line is labelled with the speaker, and two members with the same display name get different labels. History is saved to disk and lasts 24 h by default.
* **Per person (long term):** short notes (max 40, 160 characters each) keyed by the person's number, not by the chat. A note is only ever filed under the person who sent the message, so nobody can write into someone else's profile.
  * Notes learned in a **DM** are shown only in a DM with that person.
  * Notes learned in a **group** follow that person to other groups and DMs, tagged with where they came from ("from group Pet Lovers"), so the bot can tell dog-group from cat-group.
  * `!memory` shows your notes, `!forgetme` erases them, `!forgetme <word>` erases matching ones.

## Group summaries

`!summary`, `!summary 12h`, `!summary 2d` (alias `!recap`), or in plain words: "tilly summarise the last 12 hours", "tilly catch me up". The bot keeps a text-only log of group messages (default 48 h, max 800 per group) while the AI is on for that group, and sends it to the model only when someone asks. Repeat requests with no new messages are answered from a cache; there is a short per-group cooldown; very long chats are summarised in chunks and merged. The bot can only summarise messages sent while it was in the group.

## Token cost notes

DeepSeek-V4.1-Flash (`deepseek-flash`) lists, per million tokens, input cache-hit $0.003 (off-peak) / $0.006 (peak), cache-miss $0.15 / $0.30 and output $0.60 / $1.20; peak is 01:00-04:00 and 06:00-10:00 UTC on weekdays. A cache hit costs about 2% of a miss, and output costs 4x a miss. So the design is: keep the start of every request identical (persona, then append-only history); keep replies short; add memory notes only to the newest turn; spend nothing on group chat until someone asks for a summary.

Settings are in `.env.example` (`CHATBOT_MEMORY*`, `CHATBOT_GROUP_LOG*`, `CHATBOT_TIMEZONE`, `CHATBOT_HISTORY_TTL_MINUTES`).

## Names, not numbers

When someone tags a person, replies to a message, or just talks, the model is shown display names instead of numbers or LIDs: `@Bayo`, `[quoting Chidi's message: "..."]`, `Ada: ...`. Names come from your saved contacts first, then the name each person last used on WhatsApp (the same directory the Studio chat list uses, which links a person's phone number and LID). Unknown numeric mentions and unnamed senders are anonymised with a short label such as `Member ·123`; full numbers are not sent to the model for those labels. Summaries resolve names the same way.

## Names in commands

Every command now gets `ctx.senderName` (the sender's name) and `await ctx.nameOf(jidOrNumber)` (a name, or `''` when unknown). Group moderation targets (`!kick`, `!warn`, `!promote`, `!demote`) carry `displayName`. `!kick` now says "Removed *Bayo*". Tags in `!warn`, `!promote` and `!demote` now use the same id as the tagged member, so WhatsApp shows the person's name instead of a number (before, a LID group member was tagged with a phone number that did not match, so it showed as a plain number).

## Where shared code lives

`lib/` is the shared-code folder (there is no `utils/` or `helpers/`): `lib/chatbot/`, `lib/command/`, `lib/env/`, `lib/group/`, `lib/media/`, `lib/runtime/`, `lib/sticker/`, `lib/whatsapp/`, and `lib/util/` for small generic helpers such as the saved-JSON writer. Command helpers (like the group target parsers in `lib/group/targets.js`) live in `lib/`, not beside the commands. Files in `commands/` starting with `_` are still skipped by the loader.
