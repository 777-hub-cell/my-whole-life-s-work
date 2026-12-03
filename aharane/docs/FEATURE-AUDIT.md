# Personal Edition acceptance ledger, 2 December 2026

| Requirement group | Status | Evidence or outstanding gate |
|---|---|---|
| Source integrity and baseline | VERIFIED | BASELINE-VERIFICATION.md |
| Account isolation, socket lifecycle, credentials and expiry under injected transport | VERIFIED | TRANSPORT-RESULTS.md and runtime tests |
| Chat deduplication, history, group subjects, outbox and analytics | IMPLEMENTED | Storage, authorization and browser regression suites. Remote protocol acceptance requires authorised accounts |
| Five-tab shell, sapphire themes, pairing, files, editor, command builder | IMPLEMENTED | 34 browser tests and VISUAL-QA.md cover selected workflows |
| Adaptive limits and bounded queues | IMPLEMENTED | Physical constrained, standard and performance stress matrix remains NOT RUN |
| End-to-end media playback matrix, physical keyboard and comprehensive accessibility audit | NOT RUN | Browser tests cover selected media, emulated viewports and automated accessibility checks |
| Full-resolution visual inspection of every state | IN PROGRESS | 112 synthetic captures, visual review at contact-sheet level |
| Live WhatsApp acceptance | NOT RUN | Requires separately authorised test accounts and environment |
| Community packaging | NOT STARTED | Deferred until Personal acceptance |

---

## Earlier package records

# Product and feature audit

Baseline: development commit `d97f52ba2da410e215bf4eccd9154d88065b70c2`, inspected under `aharane/`. Audit categories below describe the starting defect; result describes the implementation and evidence. “Transport tests” use controlled sockets, not a paired WhatsApp account. Current verification results are recorded separately in `VERIFICATION.md`.

| Feature / flow | Baseline classification and actual finding | Repair / retained behavior | Evidence and remaining limit |
| --- | --- | --- | --- |
| Home / five destinations | Visually incomplete; repeated header/Home status and no reporting chart | Cohesive theme, one Home connection summary, phone navigation and desktop rail | Browser navigation in both viewports; own-origin request assertion |
| Account status | Working correctly in backend; frontend mixed service/account labels | Private/Public states remain independent; cached states explicitly labelled | Runtime tests and browser overview; real account status needs pairing |
| Authentication/setup/password | Working core implementation; stale public pairing token-only UI | Pairing accepts Studio password/session and legacy setup token; expiry revalidation for WS | Real backend HTTP login/failure, cookie flags, unauthenticated 401 and CSRF 403 |
| QR and pairing code | Partially implemented pairing page: only legacy Public code endpoint, wrong external paths, no independent QR | Account-scoped code/QR/cancellation; saved numbers; errors and progress; switch clears previous code | Runtime candidate/retry tests; browser scoped calls/QR rendering and failure fixtures. No live device pairing performed |
| Group naming | Broken: latest `pushName` became `listChats.name` | Account-scoped persisted subjects, history/metadata hooks, async fetch, participant previews, neutral missing-subject label | Store restart/account/update regression plus pushed browser rename and participant tests |
| Old cached group names | Broken: earlier participant-based titles could survive offline | Require verified `subjectKnown` for cached group titles; older uncertain names become neutral | Cache identity regression and offline browser reopen |
| Direct contact names | Broken for some outgoing rows: “You” could rename the contact | Only incoming push names contribute to direct identity | Regression test |
| Chat list/search/filtering | Working backend functionality, visually incomplete | Clear names/avatars/previews/unread/pin/mute states; local and full-history search retained | Browser list/search and unit contracts; pin/mute/archive transport success covered by existing controlled tests |
| Incoming delivery | Broken/slow: browser 15-second polling; commands could block later messages in same batch | Persist batch before automation, publish invalidations, reconnect resync, debounce/coalesce, bounded diagnostics | Before/after timing; injected browser event tests; 100-message storage burst. Live network latency unmeasured |
| Ordering/deduplication | Backend composite cursors existed; web replaced full pages | Merge by message ID and timestamp/ID, deletion tombstones, stable keyed nodes | Ordering/reconnect regression, browser duplicate suppression and pagination |
| History/scrolling | Partially implemented web pagination; repeated full DOM replacement | Earlier-message control, composite cursor, preserved reading anchor, keyed rows | Browser historical search/pagination; simulated viewports, not physical keyboard testing |
| Composer/sending states | Partially implemented: failure retained draft but no durable web outbox | Persist intent before send, inline queued/not-sent states, idempotent explicit retry, per-account encrypted queue | Browser failed send/reload/outbox; existing send/idempotency tests. Successful WhatsApp delivery remains live verification |
| Replies | Backend supported quoting; web message mapping omitted quote context | Map quoted IDs/text back to previews and references | Browser keyboard Reply/composer preview; backend quote tests |
| Reactions | Working backend path; keyboard discovery incomplete | Menu keys/focus and long-press/context actions retained, real mutation/error handling | Existing store/transport tests; failure paths remain visible. Live delivery unverified |
| Starred / selection / delete / forward | Working account-scoped routes and controls | Preserved menus, starred view, bulk bar, error handling and tombstone refresh | Existing backend suites; browser tools remain reachable. Live WhatsApp chatModify effects unverified |
| Stickers | Broken: missing MIME fallback; irreversible transient failure; only manual loading | Default WebP, preserve bytes/animation, concurrent retrieval dedup, automatic loading on connected account, retryable errors | Unit wrapped sticker/retry/cache tests and actual served WebP browser decode; live encrypted reupload unverified |
| Images/video/audio/documents | Partially implemented: download held append queue; failed source discarded | Retrieval outside append queue, short atomic commit, actionable errors, encrypted device caching, native viewer/download preserved | Existing media normalization/storage tests and new lock/retry tests. No fabricated media URLs or permanent spinners |
| Voice recording | Broken interoperability: MediaRecorder WebM forwarded as a WhatsApp voice note | FFmpeg converts audio to real Ogg/Opus; validation and explicit missing-encoder/error responses | Real FFmpeg encoding and malformed/unavailable-encoder tests; physical microphone/live playback unverified |
| Gallery/export/view-once | Working existing routes; cache privacy essential | Retained real gallery/export; view-once content stays out of persistent cache; private media sandboxed | Existing gallery, export and view-once tests; actual WebP serving through authenticated API |
| Offline chats/media | Partially implemented: cache existed, offline startup could stop at login | Restore known account context after network failure; clear the previous inbox on account switch and restore only the selected encrypted cache; honest offline state and retry | Browser offline reload/reopen, source recovery; bounded media cache and neutral view-once markers |
| Files/editor/autosave | Working safety mechanisms; assets omitted from source export | Preserve hash/read-back/conflict safeguards; include local fonts/icons as downloadable binaries | Real temporary release file edit/readback/discard and exported ZIP/browser assets |
| ZIP updates/deploy/rollback | Working established backend; destructive live run inappropriate locally | Preserved validation, chunking, staging and rollback; no deployed service changed | Existing archive/path/traversal/limits tests and invalid API upload/browser export. No actual production restart/deploy |
| Source export | Working allowlisted export; lacked added binary assets | Includes runtime WOFF2/PNG alongside text modules | Browser downloads and ZIP integrity tests |
| Edit this app / recovery | Working core mechanism; new modules required discovery/precache sync | Editable source registry extended; immutable worker/recovery; local CSS override verified | Browser save/fetch override, activated PWA update, recovery removal; registry/precache regression |
| ENV/owners/accounts | Working dedicated APIs and separate navigation | Existing configuration persistence retained; refined controls and labels; prefixes remain fixed | Existing normalization/auth tests, browser navigation, real protected API failures |
| Command Builder | Substantial working graph; tiny controls, no built-in discovery/prefix preview | Restore the missing saved-definition selection handler; guard account-switch request races; retain nodes/edges/configuration/safe tests; larger controls, real registry directory and prefix previews | Existing executor/validation suites and saved workflow API/browser load-save-safe-test |
| Engines library | Working sandbox and revisions | Preserved contracts, inputs/outputs, saved tests, capabilities and failure reporting | Existing real QuickJS execution/security/cancellation/revision tests; browser entry retained |
| Activity/appearance/storage | Visually incomplete; raw status events repeated on Home | Honest recent-action empty state; existing full log/tools retained; readable theme-aware custom bubbles | Browser light/dark/reduced-motion, automated AA Home/thread checks, existing settings tests |
| Analytics | Missing required reporting; legacy hourly counters insufficient | Real aggregated API, UTC month/last30/account filters, personal/command distinction, unknown authorship disclosure, exact table | Aggregation boundary/dedup/outcome regressions and browser data/filter comparison |
| Security/privacy | Existing private-use authentication; runtime CDN dependency and media/WS gaps | Own-origin CSP/assets, media sandbox, session checks, non-content diagnostics and clean packaging | HTTP/CSRF tests, package audit, archive scan. No penetration-test or formal conformance claim |
| Android boundary | Out of scope | No Android source changes; excluded from web archive | Git path-diff check |

No unsupported MEGA preview controls are exposed by the live production Storage screen. Existing preview seed code in the original base renderer is cleared/replaced before authenticated production rendering; no production chart or command catalogue uses sample statistics.

## Acceptance boundary

Implementation and available automated/local browser checks are completed in this source package. Live WhatsApp QR/code success, encrypted live media delivery/reupload, hardware microphone/mobile keyboard behavior, real-device install and deployment remain external acceptance steps because this workspace has no paired credentials or production-host access. They are not labelled as passed or replaced with simulated production success.
