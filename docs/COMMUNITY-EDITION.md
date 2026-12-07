# Tilly Community edition

## Purpose

Tilly Community is a self-hosted distribution for people and groups who want to operate their own WhatsApp bot and automation workspace. It is not a shared hosted bot service and does not include central community accounts or multi-tenant hosting.

Each operator runs an independent installation, controls its WhatsApp account sessions, supplies its own provider keys and decides which commands and workflows are enabled.

## Shared core and operator-owned configuration

The runtime, command engine, node broker, sandbox and web Control Centre are shared project code. Each installation supplies its own WhatsApp identities and linked sessions, owner/admin numbers and access policy, persistent data directory and service credentials, AI provider keys, group rules, workflows and server-managed node packs.

The source tree contains no built-in personal profile. Optional profile information is added only when an installation explicitly configures a verified number and a profile name.

## Privacy defaults

- Unknown numeric mentions and unnamed senders are anonymised in chatbot context.
- Group moderation controls are off until a group administrator enables them.
- Moderation requires live member/admin information; Tilly does not delete a message unless it can confirm that the bot has group-admin permission.
- AI provider keys stay on the server and are not sent to the browser.
- Runtime credentials, histories, media, saved content and local settings belong in the installation's data directory, never in the source repository.

## Extending Tilly

Use ordinary command files for simple command behaviour. Use the visual Command Builder when a workflow can be expressed as connected triggers, conditions and actions. Use Node Studio for reusable capabilities or no-code recipes. Server-managed packs allow operators to distribute and version nodes without editing the built-in library.

New nodes must use the documented SDK and capability broker. Do not import proprietary, unreleased or unrelated implementation files into the community distribution. Recreate required behaviour against Tilly's own contracts and tests.

## Compatibility

Some environment variables, routes, data names and internal modules still use the historical `AHARANE` identifier. They are retained for compatibility with existing installations. A global brand or route migration must be designed as a separate compatibility change, not performed as a text-only rename.

## Release gate

Before a public release:

1. Choose and add a project licence.
2. Review the complete source tree, dependencies, vendored notices and workflow permissions.
3. Ensure no private history, personal data, credentials or deployment-specific files are included.
4. Run unit, browser and live-device acceptance checks with synthetic fixtures and operator-owned test accounts.
5. Publish from a clean root commit rather than carrying private development-repository ancestry.
