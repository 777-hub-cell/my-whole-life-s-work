# Unified update centre

Native Android and web Studio use the same authenticated API:

| Operation | Route | Body |
| --- | --- | --- |
| Read persisted status | GET /api/updates/status | none |
| Recheck server-approved metadata | POST /api/updates/check | {} |
| Apply the approved runtime | POST /api/updates/runtime | releaseId, confirmation, requestId |

The runtime confirmation is exactly `apply-approved-runtime-update`; requestId is a UUID generated once per confirmed attempt. Reusing it returns the same durable operation. A different concurrent update is rejected. Neither endpoint accepts a client-supplied URL, Git ref, workflow, package, command, account, actor or version.

All routes use Studio's existing `requireAdmin` middleware, including its same-origin check for cookie-authenticated mutations. Studio administrator authentication is separate from WhatsApp Public Owner and Private Owner identities. A WhatsApp role alone cannot invoke this API. The client cannot supply permission flags.

## Three independent update kinds

Library status reports the unified catalogue version. Refreshing its definitions never calls the runtime deployment adapter. Android and web continue to use their persistent last valid catalogue during refresh.

Runtime status reports the current package version, approved compatible target, availability and whether a trusted deployment adapter is configured. A reviewed release may be visible while application is unavailable. That is not a successful deployment.

Android metadata identifies package, version name/code, SHA-256, certificate SHA-256, signing kind, byte size and a durable APK URL. It does not install anything. The native client must independently reject wrong package/version/hash/signing identity, debug-versus-release mismatch and redirects, then use Android's consent-based installer. A candidate download is never proof of successful installation.

## Reviewed release feed

The source-controlled `releases/approved-updates.json` is intentionally empty. This assignment does not publish an APK, configure a live deployment adapter or approve a production update. Missing or invalid metadata yields an actionable unavailable status.

Publishing requires a reviewed change to that server-owned file. Its schema is enforced by `validateApprovedUpdates`. Runtime releases require a stable ID, semantic version, immutable source commit, explicit compatible runtime range/minimum app version, SHA-256, exact pinned dependency set, Node.js 24, and successful CI evidence tied to the same source SHA. Required CI gates are backend, Android, dependency-lock, security and artifact. The configured Baileys fork remains `@itsliaaa/baileys`; substitution is rejected.

Runtime and APK artifacts must use HTTPS GitHub release-download paths within this repository. URL credentials, queries, fragments, encoded paths, arbitrary hosts and arbitrary client sources are rejected. CI artifacts are for development delivery and are not this permanent feed. Referenced release files must be immutable under the repository's reviewed release policy.

The feed is trusted because it is reviewed server source; no remote client can publish it through these APIs. Metadata is not a substitute for verifying the actual staged archive, exact dependency lockfile and release attestation. That verification is mandatory in the trusted adapter's verify step.

## Runtime adapter and recovery

`createUpdateCoordinator` takes a server-injected adapter with stage, verify, preflight, activate, health and rollback methods. There is no executable download evaluation or client-configured adapter. No live adapter is configured in the app by this change.

The coordinator persists queued → staging → validating → preflight → applying → restarting → completed. verify and preflight must explicitly return true before activation; health must explicitly return true before success. An activation attempt, including partial failure, invokes rollback on failure. Rollback must explicitly confirm recovery. Failures before activation leave the active runtime untouched.

An adapter must stage outside the active release and persistent data/session trees, validate integrity/attestation and the dependency lockfile, perform disk/configuration/compatibility checks, and use a recoverable release switch. Its health check must verify the expected running version. It must never delete session/auth, encrypted chat, Library or configuration data. Optional Actions dispatch belongs inside this server adapter, using server-held narrow credentials and an exact approved workflow/ref; clients never dispatch Actions directly.

The coordinator writes mode-0600 state atomically under the persistent update-centre directory. Operation IDs, release/source SHA, previous/target versions, actor, timestamps and last 100 audit outcomes survive restarts. A nonterminal operation found after restart is marked failed with administrator recovery required; it is not invented as success. Failed rollback also remains blocked across restart. Operators must reconcile the actual running release and recover through the trusted deployment mechanism before unblocking. This implementation intentionally avoids guessing or restarting a service on process startup.

Internal adapter exception details are not returned to clients. Status uses stable failure codes rather than logging secrets, server paths or message content.

## Validation

The Node test suite covers schema and source rejection, ordinary/WhatsApp-role denial, strict request fields, real HTTP route authentication, check behavior, cache-version preservation, staged success, artifact/preflight failures, partial-activation and health rollback, rollback failure, idempotency/concurrency, durable status and interrupted-operation recovery. Tests use temporary data and injected adapters only; they never dispatch deployment workflows or restart production.
