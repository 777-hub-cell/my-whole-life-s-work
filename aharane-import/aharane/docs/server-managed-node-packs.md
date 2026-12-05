# Server-managed Command Builder node packs

Aharane can load custom node definitions from JSON files on the server. Each pack contributes one or more reusable JavaScript Engines to the Command Builder library.

## Where packs live

The server creates this directory inside its configured data directory:

`$AHARANE_DATA_DIR/node-packs/`

When `AHARANE_DATA_DIR` is not set, the data directory defaults to `/var/lib/aharane`, so the default pack directory is `/var/lib/aharane/node-packs/`.

Create one JSON file per pack. The filename must be the pack ID followed by `.json`, for example `tools.json` for pack ID `tools`. Edit or copy these files using your normal server administration method; Aharane does not provide a public code-upload endpoint.

## Pack format

A pack has an ID, display name, positive version, optional description, and an `engines` array. Every Engine includes a manifest and its source code:

```json
{
  "id": "tools",
  "name": "Tools",
  "version": 1,
  "description": "Example server-managed logic nodes.",
  "engines": [
    {
      "manifest": {
        "id": "tools-uppercase",
        "name": "Uppercase text",
        "version": 1,
        "entryPoint": "run",
        "inputs": [
          { "id": "value", "type": "string" }
        ],
        "outputs": [
          { "id": "result", "type": "string" }
        ],
        "permissions": [],
        "allowedHosts": []
      },
      "code": "export function run(inputs) { return { result: String(inputs.value || '').toUpperCase() } }"
    }
  ]
}
```

The Engine ID must start with the pack ID and a hyphen. In this example, the pack ID is `tools` and the Engine ID is `tools-uppercase`. Supported port types and permissions follow the existing Engine contract. At present, the only optional permission is `network.fetch`, which requires a list of exact HTTPS hostnames in `allowedHosts`.

## Install and update

1. Create the pack JSON file in `$AHARANE_DATA_DIR/node-packs/`.
2. Open the Aharane Engine Library from Files or the Command Builder.
3. Select **Reload server nodes**.

Aharane validates the pack and stores each Engine in the regular revisioned Engine library. The new Engine nodes then appear in the Command Builder's **Engine** category. Connect them to the existing built-in actions (for example, a reply or send node) to use their outputs in WhatsApp workflows.

The server pack is the source of truth for Engines that it owns. A change made to the same Engine through the regular Engine editor may be overwritten the next time its pack is reloaded; update the JSON pack file for those nodes instead.

For updates, edit the pack file and reload. Increase the individual Engine's `manifest.version` when changing its input/output interface; the Engine store enforces compatibility and revision rules. The pack's own `version` is a human-readable pack revision.

## Execution and safety boundaries

Pack files are data; the loader does not import or evaluate JavaScript in the Aharane server process. Each Engine's source is executed by Aharane's existing restricted QuickJS runtime, with per-run time and memory limits. The runtime does not provide filesystem, shell, process, WhatsApp socket, session credentials, or arbitrary server-module access. Network access is available only when explicitly declared and restricted to exact approved HTTPS hosts.

A dry-run of a workflow reports Engine nodes as simulated and does not execute them. Use the Engine Library's saved-revision test action to check a node with sample inputs before using it in an enabled workflow.

The loader deliberately does not delete an Engine when its pack file is removed or renamed. Existing workflows may reference that node, so removal must be handled deliberately after checking and updating those workflows. Invalid packs are reported in the Engine Library; they do not stop Aharane from starting or WhatsApp from pairing.


## Update: extension packs (platform release)
Packs now live in `whatsapp-node-packs/` (the legacy `node-packs/` folder is still read), carry a sha256 `integrity`, are versioned (`_versions/`), and can be rolled back, pinned, disabled, removed and updated from a trusted index. Engine IDs must be `<packId>-…`. See [NODE-PLATFORM.md](NODE-PLATFORM.md) and [NODE-SDK.md](NODE-SDK.md).
