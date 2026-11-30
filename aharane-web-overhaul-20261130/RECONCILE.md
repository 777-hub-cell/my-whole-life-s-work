# Aharane web overhaul: reconcile notes

This folder is the overhaul exactly as delivered (`Aharane-Web-Overhaul-2026-11-30.zip`), uploaded unmodified and **not merged** into `aharane/`. Nothing outside this folder was changed.

## Verified on the zip by itself (Node 22, Chromium)
- `node --test`: 383 / 383 pass.
- `npx playwright test` (phone + desktop): 30 / 30 pass.
- No credentials found. Phone numbers in the code are placeholders.
- No horizontal overflow at 390 px or 1440 px.

## Why it cannot simply replace `aharane/`
It was built on an older snapshot than branch `fix/aharane-chat-list-overflow-20261130` (a8ee8b4). Copying it over would revert fixes that are already on that branch.

Missing from the overhaul (present on the branch):
- `commands/wiki.js`
- `src/command-cooldown.js`, `test/command-cooldown.test.js`, `test/command-dispatch.integration.test.js`
- `scripts/capture_web_reference.mjs`, `scripts/diagnose-whatsapp-transport.mjs`
- `test/control-centre-proxy.test.js`
- `control-centre/chat-local-store.js`, `control-centre/library-local-store.js`

Different in the overhaul (older or changed behaviour):
- `control-centre/api/aharane/[...path].js` no longer exports `isPublicRoute` / `resolveUpstreamPath`, which the branch's proxy test imports.
- `src/index.js`: the command dispatch block lacks the branch's cooldown guard (`allowCommand` before command handling).
- `control-centre/production-bridge.js`: lacks the branch's newer pairing cancel and return-to-Home logic.
- `test/command-registry.test.js` expects only `help` and `ping` (the branch also has `wiki`).

A trial merge (three-way, branch side kept on conflicts) left 21 of 411 tests failing. They were stale assertions about the old UI's source strings, plus the regressions above.

## What the overhaul adds
- New UI: `control-centre/product-core.js`, `product-ui.js`, `design.css`, self-hosted fonts and vendored libraries, new `public/pairing.*`.
- New backend: `src/voice-note.js` (needs FFmpeg with libopus), `src/message-analytics.js`, `src/whatsapp-connection-settings.js`, plus changes to `account-runtime.js`, `chat-store.js`, `index.js`.
- Dev tooling: `dev/`, `e2e/`, `playwright.config.mjs`.

## Suggested next step
Port the overhaul onto the current branch rather than the reverse: keep the branch's files above, and re-point or retire its old-UI string tests so they check the new UI.
