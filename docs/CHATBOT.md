# Chatbot (bot side)

Chat first. No function calling. The only outside lookup is an explicit web search request, answered through Groq (see "Web search" below). Public account only.

## When it answers
- Someone **replies** to one of the bot's messages (checked against WhatsApp's own reply metadata).
- Someone **@mentions** the bot.
- Someone **says its name** as a whole word (`CHATBOT_NAMES`, default `tilly`).
- Optional: every message in a direct chat (`CHATBOT_DM_ALWAYS=true`).

Commands (`!ping`, `!sticker`, ...) always win; a command is never sent to the AI.
Only senders who may use public commands can trigger it.

## Token and cache design
Each request is `system persona` + `history` + `new turn`.
- The persona is first and byte-identical every time (`lib/chatbot/persona.js`). Never put dates,
  names or counters in it.
- History is append-only. When it passes `CHATBOT_HISTORY_TOKENS` the oldest block is dropped in
  one go (to half the budget), so the prefix changes rarely instead of every turn.
- Only conversations with the bot are remembered, not the rest of a group.
- Thinking is off, replies are capped (`DEEPSEEK_MAX_TOKENS`), long input and quotes are clipped,
  and a quote is skipped when it is the bot's last reply.
- Every reply logs `chatbot.reply` with `cacheHit`, `cacheMiss` and `hitRate`. Watch these to see
  whether caching is really working.

## Personality

The community build uses a friendly, conversational default. Tilly answers directly, keeps replies concise,
and uses light humour only when the conversation clearly welcomes it. It does not assume that group
members enjoy roasting, insults or confrontational banter. When a conversation becomes serious or someone
appears upset, Tilly responds calmly and respectfully.

Each installation can define its own personality by editing `DEFAULT_PERSONA` in
`lib/chatbot/persona.js`, or setting `CHATBOT_PERSONA_FILE` to a plain-text file. This keeps tone and
character choices with the operator instead of assuming every community shares one style. Changing the
persona invalidates the prompt cache once. Do not mention browsing in a custom persona: the service appends
the right search/no-search instruction automatically.

The per-person memory feature is for relevant facts and preferences shared in conversation. It is not a
score of how someone treats the bot and does not instruct Tilly to punish or insult a person.

## Web search
Only when someone explicitly asks: "Tilly, search who won the match", "tilly look it up" (as a reply to a
message, the replied-to text becomes the query), "tilly google it: ...", "tilly find out ...". A voice note
that says the same works too. Add words in other languages with `CHATBOT_SEARCH_WORDS="cherche,busca"`.

The search runs on **Groq Compound** (`groq/compound-mini` by default), restricted to its web search tool.
Groq returns a short written summary (about 120 words) plus the names of the sites it used. That summary is
added to that one DeepSeek request, marked as untrusted web text, and Tilly says it in her own voice. History
keeps just `[searched the web: "..."]`, so the cached prefix and token use stay small. If the search fails or
finds nothing, Tilly still answers and says so. She cannot open links and does not browse on her own.

**Rotating keys.** Put your keys in `GROQ_API_KEY` and/or `GROQ_API_KEYS` (comma, space or semicolon
separated). These are the same variables voice-note transcription uses. Each search starts on the next key. A
key that answers 429 is rested for its `Retry-After` time (30 seconds to 1 hour, default 1 minute) and the
search moves on to the next key in the same request; a rejected key (401/403) rests for an hour. If every key
is resting the search fails quietly and Tilly says so.

Things to know about Groq's limits (check your own Limits page in the Groq console, they change):
- Free-plan limits are per **organization**, not per key. Extra keys from the same Groq account share one
  limit, so rotation only adds capacity when the keys come from separate accounts. Check Groq's terms before
  doing that.
- Compound's free-plan limit has been reported as 30 requests a minute and 250 a day.
- On a paid plan, Groq's basic web search is billed at about $5 per 1,000 searches plus the model's tokens.

## Reply length
`DEEPSEEK_MAX_TOKENS=300` is a safety cap, not a target: the persona already keeps replies to one to three
sentences. Non-Latin scripts use more tokens per word, which is why it is not lower. Search turns use
`CHATBOT_SEARCH_MAX_TOKENS` (500) and photo/voice turns use `CHATBOT_MEDIA_MAX_TOKENS` (700).

## Limits and safety
- One request at a time per chat; chats do not block each other or commands.
- Per-sender cooldown (the existing command cooldown) and `CHATBOT_MAX_REQUESTS_PER_CHAT_HOUR`.
- History lives in memory only and expires after `CHATBOT_HISTORY_TTL_MINUTES` idle. A restart clears it.
- The API key is never logged or included in errors.

## Display-name privacy and optional profiles

In group prompts, known contacts appear by display name. Unknown numeric mentions and unnamed senders are anonymized using only the final three digits (for example, `Member ·123`); full phone numbers are not sent to the model for those labels.

No personal profile is built into the community source, and the private account owner is not automatically assigned one. A deployment may optionally define `CHATBOT_PROFILE_NUMBERS`, `CHATBOT_PROFILE_NAME`, `CHATBOT_PROFILE_RELATIONSHIP` and `CHATBOT_PROFILE_ALIASES` for a verified person. The profile is included only when the incoming identity matches one of the explicitly configured numbers. Leave these variables blank for the default community behaviour.

## Photos and voice notes
The bot can look at photos and transcribe voice notes, but only when it is addressed (reply, @mention,
its name, or a direct chat with `CHATBOT_DM_ALWAYS`). It checks the message itself first, then the
message being replied to, so "tilly transcribe" as a reply to someone else's voice note works.

- **Photos** go to DeepSeek (`deepseek-flash` reads images) as a base64 `image_url` part on that one
  request. History keeps only the text marker `[sent a photo]`, never the image, so the prompt cache
  and token use are unaffected. The bot only sees a photo in the turn it arrives; follow-ups rely on
  what it already said.
- **Voice notes** are transcribed by DeepSeek's own speech-to-text (`/v1/tools/asr`) with the same
  `DEEPSEEK_API_KEY`. It reads WhatsApp's Ogg/Opus voice notes directly, detects the language itself,
  and accepts up to 120 seconds / 8 MiB. If a `GROQ_API_KEY` is also set, Groq Whisper is the backup for
  longer notes, other audio formats, or a DeepSeek failure. A short plain request ("tilly transcribe",
  "what did he say") returns the transcript itself with no chat-model call. Anything longer
  ("transcribe and translate to French", "reply to this") sends the transcript to the model as
  `[voice note: "..."]`.
- Never used: view-once media, stickers, videos, GIFs. Media is held in memory for one request only.
- If media can't be used (too large, too long, unsupported, download or transcription failure) the bot
  says so in a short plain sentence instead of guessing.

| Variable | Default | Meaning |
| --- | --- | --- |
| `CHATBOT_SEARCH` | `true` | Allow web search when someone asks (needs a Groq key) |
| `GROQ_API_KEY` / `GROQ_API_KEYS` | | One key, or several to rotate through (shared with voice notes) |
| `CHATBOT_SEARCH_MODEL` | `groq/compound-mini` | `groq/compound` is stronger but slower and can search more than once |
| `CHATBOT_SEARCH_MAX_CHARS` | `1200` | Characters of findings passed to Tilly |
| `CHATBOT_SEARCH_MAX_TOKENS` | `500` | Reply cap for turns that carry findings |
| `CHATBOT_SEARCH_TIMEOUT_MS` | `20000` | One deadline covering every key tried |
| `CHATBOT_MAX_SEARCHES_PER_CHAT_HOUR` | `20` | Search cap per chat |
| `CHATBOT_SEARCH_WORDS` | | Extra trigger words, comma separated |
| `CHATBOT_SEARCH_URL` | | Override the Groq chat-completions endpoint |
| `CHATBOT_VISION` | `true` | Let the bot look at photos |
| `CHATBOT_VOICE` | `true` | Let the bot transcribe voice notes |
| `CHATBOT_STT_PROVIDER` | `auto` | `auto` (DeepSeek, then Groq as backup), `deepseek` or `groq` |
| `DEEPSEEK_VISION_MODEL` | same as `DEEPSEEK_MODEL` | Model for turns that carry a photo |
| `DEEPSEEK_IMAGE_DETAIL` | provider default | Optional `detail` hint passed through (e.g. `low` to save tokens) |
| `CHATBOT_MEDIA_MAX_TOKENS` | `700` | Reply cap for photo/voice turns |
| `CHATBOT_MAX_IMAGE_BYTES` | `6000000` | Largest photo accepted |
| `CHATBOT_MAX_VOICE_BYTES` / `CHATBOT_MAX_VOICE_SECONDS` | `12000000` / `300` | Largest voice note accepted (never above what the providers allow: 120 s with DeepSeek alone) |
| `CHATBOT_MAX_VOICE_CHARS` | `3000` | Transcript length sent to the model |
| `CHATBOT_STT_MODEL` | `whisper-large-v3-turbo` | Groq backup model |
| `CHATBOT_STT_LANGUAGE` | auto-detect | Force a language code for the Groq backup, e.g. `en` |

Privacy: photos and voice notes go to DeepSeek (and audio to Groq only if the backup is used), and only when someone addresses the bot about them.
Adding the media rules to the persona invalidates the prompt cache once.

## Voice replies ("Tilly, say it")
Say her name (commas and punctuation don't matter) with a short request such as `Tilly, say it`,
`tilly read that out loud` or `tilly send that as a voice note`. She sends a WhatsApp voice note of:
1. the message you replied to, or if you didn't reply to anything,
2. her own last reply in that chat.

There is no chat-model call: the text goes straight to DeepSeek text-to-speech (`/v1/tools/tts`, same
`DEEPSEEK_API_KEY`), the WAV is converted to Ogg/Opus with FFmpeg, and it is sent as a voice note.
Links and markdown are removed before reading. DeepSeek voices: `stella` (female, default) and `tide`
(male). Supported languages: English, Chinese, Cantonese, Japanese, Korean, Malay, Arabic, Indonesian,
Thai and Vietnamese; other languages may be mispronounced.

| Variable | Default | Meaning |
| --- | --- | --- |
| `CHATBOT_TTS` | `true` | Turn voice replies on or off |
| `CHATBOT_TTS_VOICE` | `stella` | `stella` or `tide` |
| `CHATBOT_TTS_MAX_CHARS` | `1500` | Longest text read out (longer text is clipped) |
