# GitHub source updates

Tilly can update an installation from a GitHub repository configured by its operator. GitHub is used as a read-only source; the updater does not push, merge, tag or edit the repository.

## Configure the source

In the authenticated Control Centre, open **More → System management** and provide the repository owner or organisation, repository name, branch to track and a fine-grained GitHub token with **Contents: Read-only** access to that repository.

Use a dedicated token limited to the source repository. The server stores it in its private data directory with restrictive permissions. It is not returned to the browser or included in deployment history. The updater does not need repository write permission, Actions permission or account administration permission.

## Update flow

1. Commit and push source changes to the configured branch.
2. Open System management and check the selected repository and branch.
3. Start an update and review the target commit.
4. The server downloads the archive for that exact commit SHA.
5. The updater validates archive paths, size, file types and the root update manifest before preparing a separate release.
6. The service activates the candidate release and performs its health-check/restart flow. If activation fails, the previous release is preserved for rollback.

Review changes supplied by the source repository before promoting them to a live installation.

## Archive contents and credential boundaries

Validated source archives keep the editable project folders `commands/`, `private-commands/`, `plugins/` and `lib/`. They exclude WhatsApp authentication state, including `whatsapp-auth/`, `whatsapp-auth-private/` and `whatsapp-auth-backups/`. Authentication folders and linked sessions remain in the installation's private data area and are never part of a source update.

## Operational boundaries

- This is not a GitHub Actions deployment workflow.
- The updater does not modify the connected GitHub repository.
- A pending Files Manager draft must be applied or discarded before a source update.
- ZIP update and staged Files Manager editing remain separate update paths.
- Keep secrets, WhatsApp sessions, runtime histories, media, logs and dependency caches out of source control.

The source manifest and package version must remain compatible with the runtime's update validator. Legacy `aharane-update.json` and `AHARANE_*` identifiers are retained until a compatibility-safe naming migration is implemented.
