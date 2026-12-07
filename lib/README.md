# Shared library

Put shared helpers and infrastructure here. Both public and private commands use
the same library; identity checks and authorization decisions must remain
explicitly scoped to the private or public context.

| Folder | Holds |
| --- | --- |
| `chatbot/` | AI chat service, memory, persona, triggers, history, summaries |
| `command/` | Command-line parsing shared by the registry and authorization |
| `env/` | Environment overrides and environment discovery |
| `group/` | Group context, store, log, and command target parsing |
| `media/` | Voice-note conversion and media transfer |
| `runtime/` | Runtime metrics and resource profiling |
| `sticker/` | Sticker conversion, metadata, packs, and sources |
| `util/` | Small generic helpers (e.g. saved-JSON writer) |
| `whatsapp/` | JIDs, message helpers, transport contract, discovery, connection settings |

`src/` keeps the application itself: the server entry point, stores, runtimes,
and engines. There is no `utils/` or `helpers/` folder; new shared code goes
under the matching `lib/` folder.
