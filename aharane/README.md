# Aharane Control Centre

A buildless, mobile-first web workspace for two independent WhatsApp accounts, messaging, files, configuration and visual automation. This source package includes the browser app, pairing page, Node backend, local assets, tests and documentation. Android source is outside this release and was not modified. The separate native-client contract check was run in the full checkout; the archive contains the self-contained web test suite.

## What changed

- A coherent emerald visual system, local typography, responsive desktop navigation, accessible sheets, keyboard message actions and reduced-motion support.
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
| `AHARANE_VIEW_ONCE_RESEND_ENABLED` | Enables the consented View Once placeholder-resend path; defaults to `true`, set `false` to disable |
| `AHARANE_FFMPEG_PATH` | Optional FFmpeg executable; defaults to `ffmpeg` on PATH |
| `AHARANE_PRIVATE_OWNER_NUMBER`, `AHARANE_PUBLIC_OWNER_NUMBER` | Legacy bootstrap identity values; use account configuration for ongoing management |
| `LOG_LEVEL` | Logging verbosity; default `info` |

Optional AI settings are documented in `.env.example`. AI remains opt-in through configuration and a server-side provider key. The browser never receives that provider key to make external requests.

Generate the initial Studio password setup code with `node scripts/create-admin-setup-code.mjs` in the service's environment. Open Studio, enter that one-time code and create the password. Configure the owner/account numbers, then link each account independently. Private commands use `.` and require verified owner self-chat. Public commands use `!` and the existing account/group permission evaluator. Only `help` and `ping` are built into this source branch; other commands are real saved visual workflows, not a fabricated catalogue.

## Hosting and updates

Keep `/aharane/studio/`, `/aharane/api/*` and `/aharane/ws` on the same HTTPS origin. Nginx strips `/aharane` before forwarding to loopback port 8790. Preserve Host and WebSocket upgrade headers. See [infra/DIRECT-HTTPS.md](infra/DIRECT-HTTPS.md). Production source editing expects `<AHARANE_APP_BASE>/current` to resolve inside `<AHARANE_APP_BASE>/releases/`.

The service worker precaches local assets, leaves private API traffic out of shared HTTP caches, and waits for explicit activation of a new shell. Conversations and supported media use an encrypted IndexedDB cache. Device source edits override editable source paths only. Recovery at `/aharane/studio/recover.html` is not itself overridable.

Server file editing stages a separate release, verifies hashes and preserves the running release. Existing ZIP validation, update deployment, rollback and source-export flows are retained. This ZIP is a complete source distribution, not a command to deploy or change the live service. No deployment was performed.

## Limits and operational notes

- WhatsApp controls require the selected account to be connected. The other account remains independent.
- Group subjects are fetched in the background and refreshed from metadata events. Until known, the UI says “WhatsApp group”; it never guesses from a sender.
- Historical messages are limited to records WhatsApp actually supplies and the backend retains. Owner/bot provenance and command outcomes cannot be reconstructed for older unknown records.
- Media retrieval depends on WhatsApp retention and reupload availability. A failed attachment has a retry path; it is never presented as downloaded.
- `AHARANE_VIEW_ONCE_RESEND_ENABLED=true` asks the paired device to resend eligible View Once placeholders. A recovered item keeps its View Once identity, has no ordinary media URL, and remains accessible only through the authenticated single-use viewer. Recovered messages are stored but never executed as new bot commands. Set the variable to `false` to disable this path. WhatsApp may still decline or fail to return unavailable or expired content; recovery is not guaranteed. Operators must clearly disclose this behaviour and ensure participants consent before enabling it.
- Backend attachments and outgoing files have a 24 MB limit. The encrypted device media cache stores individual attachments up to 8 MB, with a 64 MB account budget. Outbox records are bounded separately and are not evicted as media cache entries.
- Chat metadata cache uses the existing 150-conversation/20 MB bound. Storage denial is reported honestly; sends require saving the outbox entry before transmission.
- Reporting currently aggregates the server's JSONL store. Very large installations should migrate that store to an indexed database; no full histories are downloaded to draw the chart.
- No credentials, paired sessions, private chat history, node_modules or Android binaries are included.
