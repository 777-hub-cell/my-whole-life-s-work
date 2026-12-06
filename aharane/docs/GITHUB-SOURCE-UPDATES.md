# GitHub source updates and System Management

Aharane can update itself from a private GitHub repository without asking the phone to download a ZIP. GitHub is used as a source repository; the normal update does not use GitHub Actions.

## One-time bootstrap

The GitHub updater and System Management routes are part of this source release. An installation that does not yet contain these routes must first receive the matching bootstrap update package through the existing Studio ZIP update flow. Use the `aharane-bootstrap-update.zip` generated with this source distribution. It must be uploaded from Files → Update packages and deployed using the existing validation and health-check process. Do not upload the standalone source-repository ZIP as an update package.

After the bootstrap release is healthy, open More → System management.

## GitHub repository and token

Create a fine-grained personal access token for the standalone Aharane repository only. Grant **Contents: Read-only**. No repository write permission, Actions permission, administration permission, or access to unrelated repositories is needed.

In More → System management → Connection settings, enter:

- Owner or organization
- Private repository name
- Branch (normally `main`)
- Fine-grained read-only token

Save the settings, then use Test connection. The token is written to `${AHARANE_DATA_DIR}/github-source.json` (normally `/var/lib/aharane/github-source.json`) with restrictive file permissions. The token is not stored in the ordinary ENV editor, returned by the API, rendered back into the page, or intentionally written to logs. The page only receives `tokenConfigured: true/false`. Replace the token by entering a new value; leave the token field blank to keep the saved token. Use Remove token to revoke Aharane's stored copy. Revoking the token itself is done in GitHub.

The public demo verification key at `examples/update-index/DEMO-PUBLIC-KEY.pem` stays in the standalone source repository so the example signature tests can run; it is explicitly excluded from deployed server releases.

The server needs outbound HTTPS access to `api.github.com` and `codeload.github.com`. The updater requests the latest commit for the configured branch, validates the full commit SHA, requests an archive for that exact SHA, checks the archive redirect host, and does not forward the token to the archive host.

## Normal update

1. Edit Aharane source on the development device and commit/push it to the configured private repository branch.
2. Open Aharane Studio → More → System management.
3. Confirm the repository and branch status, then tap Update Aharane.
4. Aharane reads the latest branch commit, downloads the exact SHA, strips GitHub's generated top-level folder, excludes repository-only Android and workflow content, and sends the resulting files through Aharane's normal update-package validator.
5. A candidate release is prepared, production dependencies are installed with lifecycle scripts disabled, the active release pointer is switched, and systemd restarts the service. The existing local health-check hook confirms the service or restores the previous release.

If the installed SHA already equals the selected branch head, the page reports that Aharane is already current. If there is a pending Files Manager draft, apply or discard that draft first. This prevents a GitHub deployment from overwriting a separate source-edit workspace.

The updater records the repository, branch, commit SHA, commit message, version, release, changed-file summary, timestamps and final result in local deployment history. The token is not included in that history.

## Restart, release history and rollback

Restart Aharane is separate from Update Aharane. It restarts only the Aharane systemd service and does not fetch code or change the current release. The control is owner-authenticated and records the restart in deployment history.

Available releases lists release directories known to Aharane. Rollback selects an existing release inside Aharane's release directory, changes the active release pointer and relies on the same supervised restart and health-check hook. A failed health check restores the previous release. Rollback is disabled while another deployment is in progress or a Files Manager draft is pending.

The System Management page also reports process memory, server disk usage, runtime metrics and Private/Public account connection state. This is operational information, not a promise that WhatsApp itself is reachable at every moment.

## Retained deployment paths

- ZIP upload and ZIP package deployment remain available as a fallback.
- Manual Files Manager editing remains staged and separate. Individual staged edits use Apply changes & restart; package/dependency changes belong in a complete update package.
- The GitHub updater is not a GitHub Actions workflow and does not push, merge, tag, or edit source in GitHub.
- The repository must contain the root `aharane-update.json` marker and matching root `package.json` version. Keep `@itsliaaa/baileys` pinned to `0.5.6` and require Node.js 24 or newer.
- Do not put WhatsApp sessions, server data, passwords, tokens, `.env` secrets or dependency caches into the repository.

## Operational caution

This integration is source-complete, but any live installation must complete a Node.js 24 dependency install and project test run before it is promoted. The generated bootstrap package is a code update; it does not create the private repository or configure a GitHub token on its own.
