# Aharane speed patch

Drop these files over your project (same paths), then `npm install` once.

- src/chat-store.js: parsed-row cache (reads the archive once, then only new bytes); receipts applied in batches (one rewrite per burst); history import sends one UI update instead of one per message
- src/chat-index.js: `adopt()` so rewrites no longer force a full re-index
- lib/runtime/resource-profile.js: cache size per host profile (override: AHARANE_ROW_CACHE_MIB)
- src/index.js: optional gzip/brotli (bot still starts if `compression` is missing); delivery/read receipts and history sync no longer block the event queue; group-name lookups limited to 2 at a time
- src/automation-queue.js: 4 command workers per account by default (was 1 on a 1-CPU host), so one slow command no longer stalls other chats. Override: AHARANE_AUTOMATION_WORKERS
- .env.example: documents AHARANE_SAVE_HISTORY
- package.json, package-lock.json: adds `compression`
- test/chat-row-cache.test.js, dev/archive-benchmark.mjs: tests and benchmark

Measured on a synthetic 30,000-message, 24.7 MB archive (Node 22):

| | before | after |
|---|---:|---:|
| chat list | ~120 ms | ~14 ms |
| open a conversation | ~100 ms | ~14 ms |
| one command's storage work | ~710 ms | ~450 ms |

Rollback: AHARANE_ROW_CACHE_MIB=1 turns the cache off.

Receipt burst (40 ticks, same archive): event queue blocked 8.5 s before, ~0 ms after.
History sync (5,000 messages): live event queue held ~556 ms before, ~10 ms after (saving now runs in the background).

Optional: AHARANE_SAVE_HISTORY=false stops saving old history messages (live chats and commands unaffected). Default keeps saving.
