# Aharane Control Centre

A buildless, mobile-first web workspace for two independent WhatsApp accounts, messaging, files, configuration and visual automation. This source package includes the browser app, pairing page, Node backend, local assets, tests and documentation. Android source is outside this release and was not modified. The separate native-client contract check was run in the full checkout; the archive contains the self-contained web test suite.

## Automation platform (new)

Reply, reaction and media triggers, quoted-message retrieval, saved content, an Aharane Node SDK, a no-code/JavaScript **Node Studio**, server-managed node packs with versions, rollback and trusted updates. Start with [docs/NODE-PLATFORM.md](docs/NODE-PLATFORM.md) and [docs/NODE-SDK.md](docs/NODE-SDK.md); examples are in `examples/`. See [CHANGELOG.md](CHANGELOG.md) and [docs/TEST-REPORT-NODE-PLATFORM.md](docs/TEST-REPORT-NODE-PLATFORM.md).

## What changed

- A sapphire visual system, local typography, responsive desktop navigation, accessible sheets, keyboard message actions and reduced-motion support.
- Persisted group subjects separate from participant names, including a safe migration of older browser caches.
- WebSocket-driven chat refresh, stable message ordering, deduplication, keyed rendering, older-message pagination and reconnect resynchronisation.
- Attachment downloads run outside the incoming-message write queue. Retryable failures retain retrieval metadata. Stickers default to WebP and load automatically when available; cached media is encrypted on the device.
- Browser voice recordings are converted to genuine Ogg/Opus on the server using FFmpeg.
- Persistent encrypted outbox with stable idempotency keys, inline pending/failure feedback and explicit retry. Uncertain delivery never silently becomes another send.
- Real UTC daily analytics with account, period and activity filters. Unknown historical authorship remains unclassified.
- Independent Private/Public QR and pairing-code UI, real command directory and prefix previews, self-hosted libraries/fonts, and explicit PWA update activation.

See [FEATURE-AUDIT](docs/FEATURE-AUDIT.md), [DECISIONS](docs/DECISIONS.md), [API changes](docs/API-CHANGES.md), [performance](docs/PERFORMANCE.md), [verification](docs/VERIFICATION.md) and [security](docs/SECURITY.md).

## Structure

| Path | Purpose |
| --- | --- |
| `control-centre/` | Editable HTML/CSS/JavaScript, local fonts/libraries, manifest, service worker and recovery page |
| `public/` | Independent pairing page and its script/styles |
| `src/` | HTTP/WebSocket APIs, WhatsApp runtime, stores, command execution and sandboxed Engines |
| `commands/`, `private-commands/` | Separate built-in command registries |
| `lib/`, `plugins/` | Existing shared extension locations |
| `test/` | Node regression suites |
| `e2e/` | Browser integration, mobile/desktop and accessibility checks |
| `dev/` | Isolated development server, benchmarks and archive verification |
| `infra/` | Existing hosting and service configuration references |
| `docs/` | Audit, decisions, contracts, evidence and historical project notes |

The browser has no build step and no npm runtime dependency. Browser assets are served directly from source. Node dependencies are installed only on the backend/development machine.

## Requirements and setup

Use Node.js 24 or newer. Install FFmpeg with the Opus encoder for outgoing browser voice notes (for example, `sudo apt install ffmpeg` on Debian/Ubuntu). Incoming media playback and ordinary messages do not require the encoder.

For the complete local test environment:

```sh
npm ci
npm run check
npm run test:e2e
npm run dev
```

The isolated development server opens at `http://127.0.0.1:8791/aharane/studio/`; pairing is `/aharane/`. It creates temporary synthetic accounts/messages and an isolated release directory. It intentionally authenticates requests using a temporary test session. Never deploy `dev/serve.mjs` as a public server. It removes its temporary state on normal shutdown.

Browser tests use Playwright and a packaged Chromium executable. Set `CHROMIUM_PATH` to an installed compatible Chrome/Chromium executable if preferred. A physical phone keyboard, iOS installation and live WhatsApp credentials require separate acceptance checks; see verification notes.

For an existing production installation:

```sh
npm ci --omit=dev
# Load the service environment using the existing service manager.
npm start
```

Use `.env.example` as a sanitised configuration reference. The application reads environment variables supplied by the service; it does not automatically load an `.env` file.

| Variable | Meaning |
| --- | --- |
| `AHARANE_HOST` | Must remain `127.0.0.1` |
| `AHARANE_PORT` | Defaults to `8790` |
| `AHARANE_DATA_DIR` | Persistent private state; default `/var/lib/aharane` |
| `AHARANE_ADMIN_TOKEN` | Required random installation credential; revoked as a bearer alternative after password setup |
| `AHARANE_APP_BASE` | Optional release root; default `/opt/aharane`. Used by isolated tests and alternative installations |
| `AHARANE_WHATSAPP_CONNECT_TIMEOUT_MS` | Existing bounded WhatsApp connection timeout |
| `AHARANE_VIEW_ONCE_RESEND_ENABLED` | Enables consented View Once recovery; defaults to `true`, set `false` to disable |
| `AHARANE_FFMPEG_PATH` | Optional FFmpeg executable; defaults to `ffmpeg` on PATH |
| `AHARANE_PRIVATE_OWNER_NUMBER`, `AHARANE_PUBLIC_OWNER_NUMBER` | Legacy bootstrap identity values; use account configuration for ongoing management |
| `LOG_LEVEL` | Logging verbosity; default `info` |

Optional AI settings are documented in `.env.example`. AI remains opt-in through configuration and a server-side provider key. The browser never receives that provider key to make external requests.

Generate the initial Studio password setup code with `node scripts/create-admin-setup-code.mjs` in the service's environment. Open Studio, enter that one-time code and create the password. Configure the owner/account numbers, then link each account independently. Private commands use `.` and require verified owner self-chat. Public commands use `!` and the existing account/group permission evaluator. Only `help` and `ping` are built into this source branch; other commands are real saved visual workflows, not a fabricated catalogue.

## Hosting and updates

Keep `/aharane/studio/`, `/aharane/api/*` and `/aharane/ws` on the same HTTPS origin. Nginx strips `/aharane` before forwarding to loopback port 8790. Preserve Host and WebSocket upgrade headers. See [infra/DIRECT-HTTPS.md](infra/DIRECT-HTTPS.md). Production source editing expects `<AHARANE_APP_BASE>/current` to resolve inside `<AHARANE_APP_BASE>/releases/`.

The service worker precaches local assets, leaves private API traffic out of shared HTTP caches, and waits for explicit activation of a new shell. Conversations and supported media use an encrypted IndexedDB cache. Device source edits override editable source paths only. Recovery at `/aharane/studio/recover.html` is not itself overridable.

Server file editing stages a separate release, verifies hashes and preserves the running release. Existing ZIP validation and manual editing remain available as fallback paths. The **More → System management** page adds a private-GitHub source connection, exact-commit updates, whole-service restart, release inventory, deployment history and health-checked rollback. The updater keeps its fine-grained read-only GitHub token in the server data directory, separate from the standard ENV editor. It downloads the selected branch head by full commit SHA and passes the contents through the existing ZIP safety validator and release activation flow. See [GitHub source updates](docs/GITHUB-SOURCE-UPDATES.md) for token setup and the one-time bootstrap procedure.

A source distribution and a separate bootstrap update package are provided with this integration. The source distribution is for creating the standalone private Aharane repository; the bootstrap package is for an already-installed Aharane instance that needs these new management routes. Neither package changes GitHub or Azure merely by being downloaded.

## Limits and operational notes

- WhatsApp controls require the selected account to be connected. The other account remains independent.
- Group subjects are fetched in the background and refreshed from metadata events. Until known, the UI says “WhatsApp group”; it never guesses from a sender.
- Historical messages are limited to records WhatsApp actually supplies and the backend retains. Owner/bot provenance and command outcomes cannot be reconstructed for older unknown records.
- Media retrieval depends on WhatsApp retention and reupload availability. A failed attachment has a retry path; it is never presented as downloaded.
- View Once recovery requests eligible placeholders from the paired device. Recovered media keeps its View Once identity, has no ordinary media URL, and is accessible only through the authenticated single-use viewer. Recovered messages are stored but never run as new bot commands. Recovery is not guaranteed; clearly disclose the behaviour and ensure participants consent before enabling it.
- The configured media profile determines the server attachment limit. The encrypted device media cache stores individual attachments up to 8 MB, with a 64 MB account budget. Outbox records are bounded separately and are not evicted as media cache entries.
- Chat metadata cache uses the existing 150-conversation/20 MB bound. Storage denial is reported honestly; sends require saving the outbox entry before transmission.
- Reporting currently aggregates the server's JSONL store. Very large installations should migrate that store to an indexed database; no full histories are downloaded to draw the chart.
- No credentials, paired sessions, private chat history, node_modules or Android binaries are included.
- Optional retention (server copy only; nothing is deleted from WhatsApp): set any of `AHARANE_MEDIA_RETAIN_DAYS`, `AHARANE_HISTORY_RETAIN_DAYS`, `AHARANE_MEDIA_STORE_MAX_GB`. It runs 5 minutes after start and then every 6 hours. Old media files are deleted and the message text stays. Old messages are deleted, but a small per-message stub (time, direction, command result) is kept so reports and dashboard counts stay complete (`AHARANE_KEEP_REPORT_STATS=false` turns that off). Starred messages, unopened view-once media and keep-forever chats are skipped. List keep-forever chats in `AHARANE_RETAIN_FOREVER` (comma-separated numbers or JIDs, for example your own number for the self-chat) or use `POST /api/chats/:account/:jid/keep` with `{"keep":true}`. Each run also removes unreferenced media and stray temp files older than an hour, expires retention tombstones after `AHARANE_TOMBSTONE_RETAIN_DAYS` (default 60, never less than twice the history window), and takes a compressed backup of the chat file before deleting messages (at most about one a day, newest `AHARANE_PRUNE_BACKUPS` kept, default 3, 0 disables). Backups hold the pruned messages until they rotate out. `AHARANE_PRUNE_DRY_RUN=true` only logs. Results show under Storage in Studio.
- Sticker commands (`commands/sticker/`): `!sticker` (alias `!s`, image or video to sticker, optional pack name; a video with audio becomes a sound sticker), `!take [pack name]`, `!toimg`, `!togif`, `!tovideo`, and `!ps` (native sticker packs from a Pinterest search, or from a replied `.txt`/`.csv`/`.json` URL list or ZIP of images; spreadsheets are not accepted). They need FFmpeg/ffprobe on the host plus the `node-webpmux` and `adm-zip` packages (run `npm install` to update the lockfile). Shared helpers live in `lib/sticker/`. Sound stickers use an encoder patch in `lib/sticker/sound-sticker-protocol.js` because the WhatsApp library has no native sound-sticker API in the version we pin; test it after any library upgrade.
- Public commands work in direct chats and in groups (the sender must have a valid WhatsApp identity). A command marked `adminOnly: true` runs only for WhatsApp group admins (checked against the group's live member list on every use) or the configured Public Owner; in a direct chat it answers that it is for groups. Group commands live in `commands/group/`: `!kick`, `!promote`, `!demote`, `!mute` (`!close`), `!unmute` (`!open`), `!grouplink`, `!hidetag` (`!tagall`), `!delete` (reply), `!setrules`, `!rules` and `!warn`. Moderation commands need the bot to be a group admin. Rules and warning counts are saved in `groups.json` in the data directory.
- Command files in `commands/` and `private-commands/` are reloaded automatically while the bot runs (checked every 5 seconds, applied once the files stop changing; `AHARANE_COMMAND_AUTORELOAD=false` disables this). Helper modules whose names start with `_` are not commands and still need a restart.
- A bad command never stops the bot. At startup and on reload each file is loaded on its own: a file with a syntax error, a missing `run()`, a bad name or alias, a duplicate name, or an import that hangs for over 10 seconds is skipped and logged as `commands.load-failed`, and the other commands load normally. On a reload, a file that breaks keeps its last working version. `/api/commands/catalog` lists the current `loadErrors`.
- A command that fails while running is contained: errors, rejected promises and commands that never finish (35 s limit) are logged with the reason and duration, and the sender gets a short notice unless the command already replied. In the private self-chat the notice includes the error text; public senders get a generic message. Stray unhandled errors are logged instead of crashing the process; more than 10 in a minute exits so the service manager can restart a clean process.
