# Aharane release — 4 December 2026

This release adds administrator-managed Command Builder node packs and clearer recovery handling for encrypted chat Outbox data.

## Server-managed Command Builder nodes

- Add JSON Engine packs under `$AHARANE_DATA_DIR/node-packs/`.
- Load pack Engines at startup and expose admin-only status and reload endpoints.
- Add **Reload server nodes** to the Engine Library so an administrator can refresh the Builder node library after editing a pack.
- Execute Engine source only through the existing restricted QuickJS runtime. Pack source does not gain filesystem, shell, WhatsApp socket, session credential, or unrestricted host access.

## Encrypted Outbox recovery

- Detect missing encryption keys, decryption failures, malformed saved data, and browser storage failures separately.
- Never silently replace a missing key when reading an existing encrypted record.
- Preserve unreadable ciphertext and explain the issue in the Outbox view.
- Keep online message sending independent of local retry-copy storage.

## Rollout boundaries

This release targets the Aharane Web/backend service on `mscc-azure`. It does not change Android APKs, Night (MSCC), WhatsApp pairing, or the existing chat UI. Deployment is performed by the protected `mscc-production` GitHub Actions environment.
