# Integrated Aharane development candidate

This candidate combines the current development chat changes with the unified declarative Library, native/web persistent caches, authenticated update centre, public command inventory and observable encrypted chat storage.

## Boundaries

No production branch changes, service restarts, database migrations, public release publication or live WhatsApp testing were performed. The approved runtime/APK feed is intentionally empty. Runtime activation requires a trusted host adapter; mock adapters test staging, verification, preflight, activation, health checks and rollback.

## Reproducible verification

GitHub Actions is the sole build and test environment. Server dependencies use the committed npm lockfile and npm ci. The dependency validator enforces the reviewed @itsliaaa/baileys fork/version and integrity metadata.

The Android workflow validates API 36 and API 26, assembles artifacts, checks package/version/debuggable status/ZIP integrity/signatures, records SHA-256, installs the exact debug deliverable in the emulator and captures native screens. A configured production signing setup is detected without exposing secret values; otherwise the deliverable is explicitly debug-signed. Unsigned release candidates cannot be installed without signing.

Test screenshots are copied to shared emulator Download storage before target uninstall, then collected with reports. Explicit preview fixtures remain isolated from production authentication and live services.

## Catalogue and updates

Library schema 1 uses a checksum over exact payload bytes, stable IDs, declarative Engine/Node manifests, fixed server handlers, account-scoped availability and durable client caches. A failed refresh preserves valid local metadata. Ordinary compatible catalogue changes do not restart the server.

Updates distinguish catalogue sync, protected runtime operations and consent-based APK installation. APK validation rejects mismatched package IDs, version downgrades, invalid hashes, unexpected signing identities, mixed debug/release signatures and untrusted redirects. No permanent production release feed is published by this assignment.

## Chat storage

SQLCipher/Keystore protection is retained. Room observations render encrypted saved messages and outgoing queues independently of the server. In-memory and UI state use account/conversation keys, older-page writes reject cross-conversation messages, and synchronized updates preserve protected media cache references. Text can queue offline only when the authenticated encrypted outbox is available.
