# Tilly Community

Tilly is a self-hosted WhatsApp automation bot and community operations platform. It combines a WhatsApp-connected backend with a mobile-first web Control Centre, a visual command builder and a server-managed node platform.

This is the community-edition workstream. It is being prepared for broader use and contribution; it is not a hosted multi-tenant service. Each operator runs and configures their own instance and connects their own WhatsApp account(s).

> **Development status:** community conversion is in progress. The codebase retains legacy `Aharane` names in environment variables, routes and some internal modules for compatibility. Those names are not a requirement to brand a new installation as Aharane.

## Included

- WhatsApp bot runtime with independent account sessions, messages, media, pairing and command dispatch.
- Community commands and group management.
- Visual command builder and Node Studio for reusable, sandboxed nodes.
- Server-managed node packs with version history and rollback.
- Optional AI chatbot, image/voice features, explicit search, per-person memory and group summaries.
- Mobile-first web Control Centre and PWA assets.

This source distribution is for the web and backend. It does not include Android APK/AAB binaries.

## Group moderation

| Command | Purpose |
| --- | --- |
| `!antilink on|off` | Remove messages containing recognised links |
| `!antispam on|off` | Remove rapid bursts or repeated messages |
| `!antitag on|off` | Remove messages that mention group members |
| `!antigroupmention on|off` | Remove group-wide mentions |

All moderation switches are **off by default** and stored per group. Only group admins or the configured Public Owner can change them. Tilly must itself be a group admin before it can delete a message. See [Group moderation](docs/GROUP-MODERATION.md).

## Requirements and local setup

Requirements: Node.js 24 or newer, FFmpeg for voice-note conversion and selected media operations, a WhatsApp account the operator is authorised to connect, and an HTTPS reverse proxy for remote access.

```sh
npm ci
npm run check
npm run test:e2e
npm start
```

Configure the service environment using [`.env.example`](.env.example) as a reference. At minimum set `AHARANE_HOST=127.0.0.1`, `AHARANE_PORT=8790`, a persistent private `AHARANE_DATA_DIR`, and a random `AHARANE_ADMIN_TOKEN` with at least 32 characters. The application reads environment variables supplied by the service manager or hosting panel; it does **not** automatically load a `.env` file.

The listener is bound to `127.0.0.1`. Configure same-origin HTTPS proxying for the Control Centre, API and WebSocket. Existing installations use the legacy `/aharane/` route prefix; keep it consistent between proxy and application.

## Account model

- **Private:** installation-owner control and private self-chat commands.
- **Public:** the community-facing bot account for direct chats and groups, subject to configured command and group permissions.

An operator may use one WhatsApp number for both roles or separate numbers. Set owner identities in service configuration; never commit real numbers or WhatsApp session data.

## AI configuration

AI features are optional. Configure provider keys in the server environment, never in browser code or committed files. The community build has no built-in personal identity profile. A deployment can optionally configure `CHATBOT_PROFILE_*` values for a verified number; leave them blank to disable that feature.

See [Chatbot](docs/CHATBOT.md) and [AI controls](docs/AI-CONTROLS.md).

## Documentation

- [Community edition model](docs/COMMUNITY-EDITION.md)
- [Node platform](docs/NODE-PLATFORM.md)
- [Node SDK](docs/NODE-SDK.md)
- [Server-managed node packs](docs/server-managed-node-packs.md)
- [Security and privacy](docs/SECURITY.md)
- [Vendored assets and licences](docs/VENDORED-ASSETS.md)
- [Group moderation](docs/GROUP-MODERATION.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Never include WhatsApp credentials, personal chat exports, session folders, real phone numbers, provider keys or runtime databases.

## Licence status

A project licence has not yet been selected or added. Until one is included, do not assume this working source snapshot grants permission to redistribute or reuse it. The public repository should not be opened until the project owner has chosen and added a licence.
