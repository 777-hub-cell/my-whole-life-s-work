# WhatsApp automation platform: architecture, install and update

## What was added
The existing Command Builder, Engine store and node-pack store were **extended, not replaced**. Every earlier workflow, command, Engine and pack keeps working (the original test suite still passes unchanged apart from one source-text assertion that pinned an exact function call).

| Area | Result |
| --- | --- |
| Triggers | **Reply** (with the quoted message as separate context), **Reaction**, **Media**, **Called by workflow**. `Message received` still fires for every message. |
| Capability nodes | Get quoted message, describe, react to a chosen message, download media, send media/saved item, save/get/list/delete saved content, call workflow, return. Nothing is hard-coded to a use case: “save the quoted image” is just reply → get quoted → save. |
| Data/logic | JSON path, template, math, text transform, list item/filter, compare, message type, sender, time window. Typed ports incl. `message`, `mediaRef`, `savedRef`, `any`. |
| Errors | Every node can route failures to an On error path. |
| Node authoring | **Node Studio** (Engine library → Node Studio): no-code recipes, JavaScript editor with highlighting, manifest/ports/config/permission editors, sample-event testing with output/log/denial inspection, publish, version history, roll back, enable/disable, import/export. |
| SDK | `execute(input, context)` with brokered capabilities, see [NODE-SDK.md](NODE-SDK.md). |
| Packs | Server-managed packs with integrity hashes, version archive, rollback, pinning, enable/disable, reload and a per-pack validation report. Invalid packs never crash the server. |
| Updates | Node, provider, Baileys and backend updates are separate concerns (below). |

## Layers

```
 Command Builder / Node Studio (browser)
        │  administrator-authenticated HTTP API
 Visual workflow executor ── trigger matching (builder-extensions.js)
        │
 Engine runner ── QuickJS sandbox (worker thread) ── Aharane SDK shim
        │                                   │ capability calls (JSON only)
        └───────────────────────────────────▼
                     Capability broker (whatsapp-capabilities.js)
                     grants · per-run handle tables · limits · dry run
                                  │
              WhatsApp provider (Baileys, wrapped; never exposed)
```
Raw messages and media stay in a per-run handle table on the host. Nodes see `msg_…`/`med_…` references. If Baileys changes, only the provider layer (`whatsapp-capabilities.js` and its transport adapters) needs updating; custom nodes keep running against the SDK contract (`providerVersion`, `sdkVersion`).

## Security model
* Publishing, importing, updating and removing nodes or packs requires the existing administrator authentication; none of it is reachable by WhatsApp senders.
* Node code runs only in the sandbox. Packs are JSON (manifest + source text); no server code is ever loaded from a pack or an update.
* Capabilities need explicit manifest permissions and are checked on every call, in the sandbox and again on the host.
* Everything is scoped to the triggering chat and WhatsApp account; saved content is isolated per account; group changes are owner-only; edit/delete only touch this account's own messages; View Once media is never downloaded.
* Limits: capability calls, run time, media size, saved-content size, send budget, sub-workflow depth.
* Pack integrity: canonical sha256 stored in each pack; set `AHARANE_NODE_PACK_REQUIRE_INTEGRITY=1` to refuse packs without one. Pack engine IDs must start with `<packId>-` so packs cannot overwrite each other or local nodes.
* Credentials, auth state, sockets and environment variables are never in the SDK context.

## Storage
`$AHARANE_DATA_DIR/whatsapp-node-packs/<packId>.json` (active packs), `_registry.json` (versions, history, pins, enabled flags), `_versions/<packId>/<n>.json` (archive). The older `node-packs/` folder is still read. `$AHARANE_DATA_DIR/saved-content/<account>/` holds saved items. More in [server-managed-node-packs.md](server-managed-node-packs.md).

## Versions and compatibility
* **Node version**: whole number in each manifest; edits create revisions. Roll back to any revision (history is never rewritten; the version number rises).
* **Pack version**: whole number; installing the same version with different content, or an older version, is refused (use rollback).
* **Compatibility**: a pack/node can declare `requires` (`provider`, `baileys`, `aharane`). Incompatible packs are listed with the component that must be updated first and are not loaded.
* **Workflow migration**: workflows pin the node revision they were built with; Impact/Repin report what an update would change. Breaking changes (removed/retyped ports) need explicit confirmation.

## Updates (four independent tracks)
1. **Custom nodes / packs**: Node Studio → Updates. Set an HTTPS index URL; check, preview an update report, install. Optional automatic installation of compatible, non-breaking updates every 6 hours (setting “Automatic updates”).
2. **Provider** (the capability layer): shipped with the backend; `providerVersion` is shown in Node Studio → Provider, with a health check.
3. **Baileys**: pinned in `package.json` (`@itsliaaa/baileys`); upgraded through your normal dependency process. Packs declaring a `baileys` range are held back automatically when it no longer matches.
4. **Backend**: the installation's regular validated source-update process. It is independent of node updates.

Trust rules for node updates: HTTPS only; the pack download must be on the index host; every pack is verified against the index sha256; if `AHARANE_NODE_INDEX_PUBLIC_KEY` (ed25519, PEM) is set the index must carry a valid signature; automatic installation additionally **requires** a verified signature, skips pinned and incompatible packs, and never installs breaking changes. Updates are JSON data that run only in the sandbox: no arbitrary code is downloaded or executed outside it.

The index format and a signed demo are in `examples/update-index/` (the demo key is throwaway).

## Install / upgrade
1. Unzip over your existing project directory (paths are preserved). `npm install` is not needed unless your `node_modules` is absent (no new dependencies were added).
2. Restart the service. No data migration is required; folders are created on first start.
3. Open the control centre → Files → Engine library → **Node Studio**.
4. Try the examples: Node Studio → Packs → import `examples/node-packs/starter-pack.json`; import any `examples/workflows/*.json` through the Command Builder (they arrive disabled).
5. Optional environment: `AHARANE_NODE_PACK_REQUIRE_INTEGRITY=1`, `AHARANE_NODE_INDEX_PUBLIC_KEY=<PEM>`.

Roll back by restoring the previous project files; data created by the platform (saved content, pack registry) is ignored by older versions.

## Extending
* New capability: add a catalog entry and implementation in `src/whatsapp-capabilities.js`, a permission in `engine-contract.js`, optionally a visual node in `builder-extensions.js`.
* New node category: name it in a manifest’s `category`.
* Regenerate the examples with `node examples/build-examples.mjs`.

## Limitations (honest list)
* Capability behaviour that needs a live WhatsApp account (real media download, real sends, group updates) is covered by tests against fake transports and simulated sample runs, not against live WhatsApp.
* Pack/update index is configured by the administrator; there is no built-in public registry.
* Node Studio’s editor is a lightweight highlighted textarea (no autocomplete).
