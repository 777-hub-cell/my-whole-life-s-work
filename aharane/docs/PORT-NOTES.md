# Web overhaul port notes (2026-11-30)

The overhaul (`Aharane-Web-Overhaul-2026-11-30.zip`) was applied on top of `fix/aharane-chat-list-overflow-20261130` (a8ee8b4).

## Kept from the branch (the overhaul predates them)
- `commands/wiki.js`, `src/command-cooldown.js`, `src/policy.js`, `install-azure.sh`, `scripts/*` (including `capture_web_reference.mjs` and `diagnose-whatsapp-transport.mjs`).
- Command cooldown guard in `src/index.js` (declared before the guard so `command` and `commandIdentity` exist), plus their tests.
- The Vercel proxy `control-centre/api/aharane/[...path].js`, with two routes added for the new APIs (`analytics/messages`, `commands/catalog`).
- Pairing behaviour in `production-bridge.js`: truthful cancel (`cancelPairingP(options)`), method switch only after a successful cancel, Back returns to Home immediately, and pairing opens from Home only. These now drive the overhaul's pairing page.

## Taken from the overhaul
New UI (`product-core.js`, `product-ui.js`, `design.css`, fonts, vendored libraries, `public/pairing.*`), new backend modules (`voice-note.js`, `message-analytics.js`, `whatsapp-connection-settings.js`) and changes to `account-runtime.js`, `chat-store.js`, `index.js`, plus `dev/`, `e2e/`, docs and tests.

## Decisions
- Chats empty states no longer offer Link/Re-pair buttons. They say "Open Home to link" and go to Home, to keep the branch's "pairing opens only from Home" contract. The overhaul's test for this was updated.
- `package.json`: branch scripts plus the overhaul's new `--check` entries, scripts and dev dependencies. `.env.example` is the overhaul's (adds `AHARANE_APP_BASE`, `AHARANE_FFMPEG_PATH`, `AHARANE_WHATSAPP_CONNECT_TIMEOUT_MS`).
- 17 branch tests were removed because they asserted source strings of the old UI that the overhaul replaced (builder card markup, old chat cache, old outbox). Their features are covered by the overhaul's own tests where it re-implements them.

## Known gaps to review
- `control-centre/chat-local-store.js` and `library-local-store.js` are no longer loaded by the UI. The branch's offline **Engine / Node Library cache** is therefore not active. The overhaul has its own encrypted chat cache and outbox, but no Library cache.
- The overhaul removed the `whatsapp.command.ignored` log for unauthorised visual senders and unknown public commands in `src/index.js`. Confirm that is intended.
- FFmpeg with libopus is needed on the server for outgoing voice notes.

## Verification
- `npm run check`: 401 / 401 unit tests pass (Node 22).
- `npx playwright test`: 30 / 30 pass (phone and desktop).
