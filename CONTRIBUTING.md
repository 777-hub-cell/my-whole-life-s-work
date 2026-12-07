# Contributing to Tilly Community

Thanks for helping improve Tilly. Contributions should make the project more reliable, safer to operate and easier for community administrators to understand.

## Before opening a change

- Check existing code and documentation before adding a second implementation.
- Keep each change focused and explain the user-visible behaviour it changes.
- For WhatsApp features, separate capability detection, permissions and the actual operation. Do not assume every transport version supports every capability.
- For commands, add tests for ordinary users, group admins, configured owners and direct-chat behaviour where relevant.
- For nodes and workflows, preserve the sandbox, broker and per-run permission checks. Never expose sockets, credentials, filesystem paths or unrestricted server objects to node code.
- For account or storage changes, test account isolation, restart behaviour and failure paths.

## Run checks

```sh
npm ci
npm run check
npm run test:e2e
```

Voice-note tests require FFmpeg.

## Privacy and security

Never commit WhatsApp auth/session directories, QR/pairing data, real phone numbers, chat exports, contacts, API keys, admin tokens, private keys, certificates, production environment files, runtime databases, backups, logs or deployment artefacts.

Use synthetic test identities and fake transport fixtures. Redact personal identifiers from logs and test snapshots.

## Pull requests

Include a short problem statement, the chosen approach, test results and known limitations. Screenshots must use synthetic data and must not contain real owner details, chats, QR codes or credentials.

A project licence has not yet been selected for this working branch. Do not assume redistribution rights until a `LICENSE` file is added; preserve third-party licences and attribution.
