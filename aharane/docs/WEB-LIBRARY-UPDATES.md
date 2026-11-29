# Web Library and Updates

The five workspaces remain Home / Files / Chats / ENV / More. Open the visual Builder from Home → Setup, the shared Library from Files → Engines, and update controls from More → Updates.

## Library metadata and offline use

The authenticated `GET /aharane/api/library?account=private|public` endpoint returns the same versioned Engine/Node catalogue consumed by Android. The browser validates the SHA-256 of the exact UTF-8 payload and the supported schema, asset IDs, versions, Engine operation references, port types, configuration controls and account scopes. Published metadata never supplies executable source.

Only the validated metadata envelope is stored in the browser catalogue cache. Keys include the server origin and exact Public/Private account. A single storage replacement happens after validation; a failed fetch, malformed publication or incompatible schema retains the last valid snapshot. The Builder opens the cached definitions before server workflow responses complete. Newer responses do not discard a draft already edited by the user. Saved unknown workflow Nodes and their raw configuration remain intact. New catalogue-backed Nodes record their Library asset/version/schema under configuration metadata.

The Library shows reviewed server Engines and the Nodes supplied by each operation. Existing custom Engine authoring remains a separate server-sandbox feature and its source is never cached or evaluated by the metadata repository. Published generic fields support text, multiline, number, boolean, select, JSON/list, media references and secure-secret references. Secret reference fields contain IDs, never secret values.

A foreground check and a five-minute visible-page backoff refresh compatible metadata. Opening the Library/Builder and an explicit update check also refresh it. Live capability availability disables unsupported new actions and explains the reason; cached definitions remain usable for editing offline. Server authorization and execution checks remain authoritative.

## Updates

Updates displays separate Library, runtime and Android release information. The main Check for updates action calls authenticated `POST /aharane/api/updates/check` with an empty object. Reopening the screen recovers durable operation status with `GET /aharane/api/updates/status`; previously checked non-secret metadata can render immediately while offline. Errors remain visible and do not erase the cached Library.

A runtime action is available only when the server reports an approved release and permission to apply it. It asks the user to confirm the exact target version and the possible server restart/WhatsApp reconnect, then sends only the approved release ID, the fixed confirmation string and a UUID idempotency key. It cannot supply a workflow, Git ref, package source, command or URL. Pending operation status is polled while the Updates screen remains open. No runtime update is applied by tests.

The browser shows approved Android release metadata. In-place APK validation and Android's consent-based installer belong to the native Updates screen, which can inspect the installed package and signing certificate.

## Validation

`test/library-cache-web.test.js` covers integrity/schema rejection, cache-before-delayed-network, restart/offline retention, account/server isolation, duplicate refreshes and safe future-asset retention. `test/web-updates.test.js` executes the actual browser workspace code with a mocked transport to verify real status/check calls, cached status with failures, five-tab navigation, explicit runtime consent and restricted request fields. Run through GitHub Actions `npm run check`; browser screenshots remain a separate visual gate.
