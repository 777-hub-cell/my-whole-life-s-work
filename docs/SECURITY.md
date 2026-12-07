# Security and privacy review

Reviewed 30 November 2026. The production dependency audit (`npm audit --omit=dev --json`) returned **0 known advisories** across 95 production dependency records at review time. This is an advisory database result, not proof of absence of vulnerabilities. Existing pinned WhatsApp transport (`@itsliaaa/baileys` 0.5.6), QuickJS and ZIP-library contract tests remain intact; no unsupported claim about upstream security fixes is made.

- Loopback binding and existing HTTPS reverse-proxy architecture remain unchanged.
- Protected HTTP routes and cookie/bearer WebSocket authentication remain. Tests exercise unauthenticated denial, wrong password, real login, cookie flags and forged-origin mutation denial. WebSocket sessions are revalidated periodically.
- Account/JID identities scope metadata, messages, media and local caches. Private account APIs still require the configured private identity proof; public data is not substituted for it.
- New event/diagnostic data contains timestamps, stages, counts and identifiers, not message contents, credentials, raw WhatsApp envelopes or media/decryption keys. Attachment failure logs no longer echo remote exception text.
- Browser assets load from the application origin. CSP has no external script/font hosts, object embedding or framing. Legacy inline handlers still require `unsafe-inline`; moving every inherited handler to a strict nonce-only policy is not claimed.
- Media responses have an isolated sandbox CSP to prevent active uploaded content from acquiring the application's origin privileges. Authentication and nosniff still apply.
- FFmpeg runs without a shell, with fixed arguments, bounded input/output and a timeout. Untrusted recording errors are surfaced without dumping bytes or codec stderr into logs.
- Local chat/outbox/media contents use AES-GCM with per-scope nonextractable CryptoKeys. Keys live on the same device/origin: this protects stored records from casual inspection, not a compromised origin or an unlocked user's own source editor. Small account identity/status context remains available for offline reopening. Signing out removes the offline context and closes the live connection.
- View-once captions/media metadata are excluded from persistent cache records. Ordinary device media caching is size-bounded. API responses are not written into service-worker HTTP caches.
- Source editing retains path, symlink, hash, read-back and release-boundary checks. Fonts/icons may be exported but cannot be overwritten by a text edit. Deployment/provisioning operations were not performed.
- Archive generation uses explicit source roots, excludes Android/node_modules/auth/data/log/cache locations and credential-like file types, checks symlinks and secret patterns, reads every ZIP entry for integrity, and computes SHA-256. Its exact results accompany the final archive.

The test harness deliberately uses synthetic identities, an ephemeral signed session, temporary auth fixtures and a local event bridge. It binds only to loopback and must not be published. No such fixture is read by the production entry point.

## Personal verification boundary

Source packaging omits the remote deployment script. The runtime transport logger is silenced at socket creation and on media retrieval. The development transport is loaded only in the isolated fixture child. Tests exercised synthetic data. Real WhatsApp credentials, external deployment, and physical-device acceptance were outside this run.
