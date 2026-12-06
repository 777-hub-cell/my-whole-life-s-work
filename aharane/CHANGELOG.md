# Changelog

## GitHub source updates and System Management — 2026-12-06
- Add private GitHub repository configuration with a server-only fine-grained read-only token stored outside the normal ENV editor.
- Add commit-pinned GitHub archive retrieval with redirect-host validation, token isolation, source-root stripping and the existing ZIP update validator.
- Add More → System management with application/resource status, full-service restart, release inventory, deployment history and health-checked rollback.
- Preserve the five main Studio tabs, Node Studio's own Developer area, ZIP update and manual Files Manager workflows.
- Add root-level `aharane-update.json` matching the existing package version.
- Add focused tests for history persistence, archive path handling and GitHub token/download safety.
- Keep the public demo verification key in the standalone source project but explicitly exclude it from live server releases.

## Chat-storage and memory diagnostics — 2026-12-06
- Add opt-in `AHARANE_CHAT_STORAGE=false` mode to stop persisting chat message history while keeping commands and account operations available.
- Report the storage mode in the authenticated Studio snapshot and hide chat-only screens when history storage is disabled.
- Add `scripts/memory-report.sh` for local inspection of process memory and retained chat archive sizes.
- Existing server data is not cleared; chat storage remains enabled by default unless explicitly disabled in the Aharane service environment.

## Production promotion — 2026-12-05
The validated Aharane automation-platform ZIP has been promoted to `mscc-azure`. The production workflow deploys Aharane as a separate Azure service; the existing Android project and NIGHT/MSCC are preserved.

## Automation platform release
Built on and ported to the newer `Tilly_aharane_full_source_groq_search_tidy` base. Platform routes live in `src/routes/node-platform.js`; engine/visual-command routes in `src/routes/automation.js` and workflow wiring in `src/index.js` / `src/inbound-messages.js` were extended.
### Added
- Triggers: Reply (quoted message as distinct context), Reaction, Media, Called by workflow.
- Capability nodes (quoted message, react-to, media download/send, saved content, call workflow/return), data/logic/processing nodes, typed ports (`message`, `mediaRef`, `savedRef`, `any`), per-node On error path.
- Aharane provider/capability broker and Node SDK v1.0.0 (`execute(input, context)`), recipe (no-code) nodes, per-account saved-content store.
- Node Studio UI (browse, create, recipe/JS editor with highlighting, manifest/ports/config/permissions, sample tests, publish, version history, rollback, enable/disable, packs, updates, provider health, SDK reference).
- Server-managed node packs: integrity hashes, version archive, rollback, pinning, enable/disable, validation report, legacy-folder compatibility.
- Trusted node updates: HTTPS index, ed25519 signature, sha256 per pack, update report, breaking-change confirmation, optional automatic compatible updates (6-hourly).
- Compatibility checks per component (node, provider, Baileys, backend).
- Docs (`docs/NODE-PLATFORM.md`, `docs/NODE-SDK.md`), examples (`examples/`), tests.

### Changed
- Engine contract accepts new permissions, entry point `execute`, optional manifest fields; config field IDs may not equal input port IDs.
- Sandbox capability calls are non-suspending host promises (fixes a WebAssembly crash on a second awaited call).
- Client: `any` socket compatibility, config fields for the new nodes and for custom-node config schemas, service-worker cache v25.
- `npm run check` also syntax-checks the new files.
- One legacy test (`production-studio`) now asserts the pack-store wiring by pattern instead of an exact call string.

### Not changed
Android app, Night (MSCC), deployment, GitHub. No new dependencies.

## Web and backend refresh — 2026-12-06
- Faster Control Centre startup: render after required runtime, Studio, owner and environment data; load secondary metrics, activity, update status, packages and file tree afterward.
- Separate live incoming-message ingestion from slower history, contact, receipt and delete processing so commands are less likely to queue behind bulk events.
- Existing linked accounts skip old-history resynchronisation by default; set `AHARANE_SYNC_HISTORY=true` to opt back in. New links still sync the initial identity mappings.
- Use a smaller default automation worker budget on hosts with up to 1.25 GiB of memory.
- Bump the service-worker shell cache to v26 and use the configured per-account command prefix in insights.
- Add prefix-check and timing-report helper scripts.
