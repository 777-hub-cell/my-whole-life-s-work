# src/

The server application. Shared, reusable code lives in `../lib/`.

| File | Role |
| --- | --- |
| `index.js` | Wires everything together: loads config and stores, builds the shared `ctx`, creates the account runtime and Express app, registers the modules below, starts the server and handles shutdown. |
| `config.js` | Constants derived from the environment (paths, ports, tokens, update/source limits) and the logger. Import from here instead of re-reading `process.env`. |
| `admin-auth.js` | Admin sign-in: token, password and session-cookie checks and the `requireAdmin` guard. |
| `update-service.js` | Source workspace, manual edits and the ZIP update/deploy workflow, plus the source-mutation lock. |
| `inbound-messages.js` | Incoming WhatsApp traffic: persistence, group metadata, polls, chatbot replies and live automation. |
| `routes/` | One file per API area (`auth`, `accounts`, `automation`, `chats`, `chat-details`, `chat-messages`, `files`, `settings`, `updates`, `insights`, `health`). Each exports `registerXRoutes(app, ctx)`. |
| everything else | Stores, runtimes and engines (`chat-store.js`, `account-runtime.js`, `engine-*.js`, `scheduler-*.js`, and so on). |

## The shared `ctx`

`index.js` builds one `ctx` object whose getters expose the live runtime (stores, settings, the account runtime,
command registries). A module reads what it needs from `ctx` when it is created. Values that are reassigned while
the server runs (`ownerConfig`, `studioSettings`, `accountRuntime`, `publicCommandRegistry`, `privateCommandRegistry`,
`updateInProgress`, `retentionStatus`, ...) are always read as `ctx.name`, so a module never holds a stale copy.

## Adding an endpoint

1. Put it in the `routes/` file for its area, or add a new file that exports `registerXRoutes(app, ctx)`.
2. If it needs something new from `index.js`, add a getter for it on `ctx`.
3. Register a new file in `index.js` with the other `register...Routes(app, ctx)` calls, in the order routes must match.
4. Add the file to the `check` script in `package.json`.

Tests that grep the runtime source read it through `dev/runtime-source.mjs`, which joins `index.js` with these modules.
