# Aharane Node SDK (v1.0.0)

A custom node is JavaScript that runs **only inside the Aharane sandbox** (QuickJS/WebAssembly, in a worker thread, with a time limit, a memory limit and no network unless the manifest approves hosts). It talks to WhatsApp through the **Aharane provider**: a permission-checked capability layer. Node code never receives Baileys objects, sockets, credentials, file paths or `process`.

```js
export async function execute(input, context) {
  const quoted = await context.message.quoted()
  if (!quoted.found) return { result: 'Not a reply' }
  return { result: 'Quoted: ' + quoted.message.text }
}
```

`run(input, context)` is accepted as an alternative entry point (older nodes). Return an object whose keys are your output port IDs.

## Manifest

| Field | Notes |
| --- | --- |
| `id`, `name`, `version`, `description`, `category` | A new category name creates that category in the Command Builder. `version` is a whole number. |
| `entryPoint` | `execute` or `run`. |
| `kind` | `code` (default) or `recipe` (no-code, compiled to sandbox JS). |
| `inputs`, `outputs` | `{ id, type }`. Types: `string number boolean list json any message mediaRef savedRef`. `any` connects to any data type (never to execution flow). |
| `permissions` | Capability permissions the node may use (below). Nothing is granted implicitly. |
| `allowedHosts` | HTTPS hosts for `network.fetch`. |
| `configSchema` | `[{ id, label, type: string/number/boolean/select, default, options }]`. Values arrive in `context.config`. A config ID may not equal an input port ID. |
| `timeoutMs`, `maxResults` | Run limits. |
| `minProvider`, `requires` | Compatibility: `{ provider: 1, baileys: ">=0.5.0 <0.6.0", aharane: ">=1.0.0" }`. |

Every node gets an automatic **On error** path in the Command Builder (`failed` execution output plus an `error` text output).

## Context

| API | What it does |
| --- | --- |
| `context.event` | Sanitised trigger event: `kind` (`message`, `reply`, `reaction`, `media`), `chat`, `isGroup`, `sender`, `message` (reference), `quoted` (reference or null), `emoji`. |
| `context.config` | Your config field values. |
| `context.log(...)` | Up to 50 lines, shown in the test panel. |
| `context.has(permission)` | Whether the manifest requested a permission. |
| `context.sdkVersion`, `context.providerVersion` | Versions. |

### `message.read`
`context.message.current()`, `.describe(msg?)`, `.quoted(msg?)` → `{ found, message }`. The quoted message is always a **separate reference** from the new message.

### `message.send` / `message.react` / `message.edit`
`.send(text, {quote})`, `.reply(text)`, `.react(emoji, msg?)`, `.edit(msg, text)`, `.remove(msg)`. Edit/delete only work on messages this account sent. All sends go to the chat that triggered the run and share the workflow's send budget.

### `media.read` / `message.send`
`context.media.download(msg)` → media reference (View Once is refused; 16 MiB cap). `context.media.send(mediaOrSaved, {caption, kind, voiceNote})`.

### `content.read` / `content.write`
`context.content.save({ collection, key, value | media | message, tags })`, `.get({id | collection,key})`, `.list({collection, tag, limit})`, `.remove(query)`. Storage is **per WhatsApp account** (private and public never see each other's items). Limits: 64 KiB per value, 16 MiB per media item, 2,000 items and 512 MiB media per account.

### `group.read` / `group.manage`
`context.group.info()`, `.update({ subject, description })` (account owner only).

### `contact.read`, `workflow.call`
`context.contacts.get(jid)`, `context.workflow.call(workflowId, input)` (same account, depth ≤ 3, no self-recursion).

### `network.fetch`
Unchanged from earlier Engines: `context.network.fetch(url, options)` to the manifest's approved HTTPS hosts only.

## References, not objects
Messages, media and saved items are plain JSON references like `{ kind: "message", ref: "msg_ab12cd34", type: "image", text: "…" }`. The raw message stays on the server. References are valid only for the run that created them; forged references are rejected.

## Limits
200 capability calls per run, run timeout from the manifest, 50 log lines, sandbox memory cap. Exceeding them stops the node with `resource_exhausted` or `timeout`; the workflow's On error path (if wired) continues.

## Errors
A denied capability throws inside your code (catch it if you like) and is reported as `policy_denied`. Other capability failures throw a `CapabilityError` with a readable message.

## No-code recipes
`kind: "recipe"` nodes list steps instead of code:
```json
{ "steps": [
    { "id": "q", "capability": "message.getQuoted", "args": {} },
    { "id": "s", "capability": "content.save", "args": { "collection": "kept", "message": "{{q.message}}" },
      "when": { "left": "{{q.found}}", "op": "eq", "right": "true" } } ],
  "outputs": { "saved": "{{s.result}}" } }
```
Required permissions are checked at compile time. Recipes run through the same sandbox and broker as code.

## Testing
Use **Test with sample event** in Node Studio (simulated: nothing is sent or saved) or `POST /api/engines/:id/sample-run`. Automated tests: `test/node-platform.test.js`.
