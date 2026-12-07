# Tilly Community source

This is the self-hosted web and backend source tree for Tilly Community.

The repository includes the browser Control Centre, pairing screen, Node.js backend, WhatsApp command source, visual automation and node runtime, static assets, examples, documentation and tests. It does not include Android APK/AAB binaries, real environment files, credentials, private keys, linked WhatsApp sessions, runtime data, node_modules or build caches.

## Requirements

- Node.js 24 or newer.
- FFmpeg for voice-note conversion and selected media features.
- A WhatsApp account and hosting environment managed by the operator.

## Start locally

1. Supply required environment values from `.env.example` through the process environment or service manager.
2. Run `npm ci`.
3. Run `npm run check` and `npm run test:e2e`.
4. Run `npm start`.

The runtime retains legacy `AHARANE_*` environment variable names and an `/aharane/` route prefix for compatibility. These identifiers will only be migrated through a separately tested compatibility change.
