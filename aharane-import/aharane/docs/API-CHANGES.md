# API and event changes

External nginx paths remain `/aharane/api/*` and `/aharane/ws`. Internal Node paths remain `/api/*` and `/ws`. Existing authentication and Private/Public authorization requirements remain in force.

## Additions

`GET /api/analytics/messages?period=last30|month&month=YYYY-MM&account=all|private|public`

Returns `timeZone: "UTC"`, half-open `start`/`end`, available recording bounds/months, daily counts and totals. Fields: `owner`, `bot`, `personal`, `commands`, `succeeded`, `failed`, `unknownOutbound`, `received`. Only recognised commands that enter dispatch are invocations. Pending outcomes add to invocations but not success/failure. System notifications and duplicate message identities are excluded. Invalid account/period/month returns 400. No source messages or credentials are returned.

`GET /api/commands/catalog?account=private|public`

Returns the real canonical built-in registry: account, prefix, name, description, aliases, declared usage and owner-only flag. Does not execute commands or bypass WhatsApp/self-chat authorization. Saved visual definitions remain under the existing visual-command endpoints.

`chat.changed` WebSocket event

`data` identifies `accountId`, optional `jid`/`messageId`, and invalidation/metadata flags. New append events also carry received, processing-start, persistence-start/end and publication timestamps. Mutations can invalidate an account. Consumers debounce refreshes, merge overlapping pages and fetch after every reconnect. Delivery is intentionally at least once; the event stream is not a durable replay log. Slow clients with over 1 MB buffered output are asked to reconnect/resynchronise. Existing events remain available.

## Compatible response extensions and fixes

- Chat list rows add `subjectKnown` and `lastParticipant`. Group `name` is now the actual persisted subject or `WhatsApp group`. Direct-chat names ignore outgoing push names. Search includes stored subjects.
- Conversation history accepts `beforeId` with `before` and adds `hasOlder`, a composite `nextBefore` cursor and local deletion tombstones. Existing `messages` stays unchanged. Existing sync APIs remain compatible.
- Media retry failures use 502 with actionable feedback and preserve encrypted WhatsApp source metadata. Empty/oversized downloads return 413. Successful cached fetches keep their existing response. Retrieving bytes no longer blocks incoming appends.
- Sticker MIME defaults to `image/webp` when missing; MIME parameters are retained for playback and normalised for extension selection. Animated WebP bytes are not flattened.
- Outgoing voice notes are converted to Ogg/Opus before dispatch. Missing encoder returns 503, malformed recordings 422, invalid input 400. The transport is not called on preprocessing failure. Existing media idempotency hashes still describe the original submitted payload.
- URI-encoded attachment filenames are decoded and sanitised. Malformed encoding returns 400.
- The source allowlist includes local WOFF2/PNG assets for downloads/exports. Binary assets cannot be edited as text. Documentation/development/browser-test source is included in discovery.
- Existing metrics shape is retained. The new reporting endpoint adds precision without silently changing legacy counters.

## Security and deployment

Same-origin CSP and nosniff/referrer headers apply to served pages. Media responses use a sandboxed policy. WebSocket authentication is revalidated every 30 seconds, including expiry/password rotation. `AHARANE_APP_BASE` optionally changes the release root; default `/opt/aharane` is unchanged. `AHARANE_FFMPEG_PATH` optionally locates FFmpeg. No nginx, Android or external API contract change is required.

## Personal runtime additions

Authenticated GET /api/diagnostics/runtime returns process memory and CPU, event-loop delay and utilization, route template counters, slow WebSocket client disconnects and queue snapshots. Counts are per process lifetime. QR/code responses expose pairingExpiresAt where available. Media requests can identify the conversation with a jid query parameter.
