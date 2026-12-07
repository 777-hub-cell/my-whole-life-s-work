# Security and privacy

Tilly runs with access to a WhatsApp account and installation data. Treat the server and its persistent data directory as sensitive.

## Deployment

- Keep the Node listener bound to loopback (`127.0.0.1`) and expose remote access only through a correctly configured HTTPS reverse proxy.
- Use a unique, high-entropy admin token for initial setup and create a strong Studio password.
- Restrict filesystem permissions on the service environment file, data directory, WhatsApp auth folders, logs and backups.
- Keep Node.js and system packages updated. Review dependency changes and run `npm audit` as part of release maintenance.
- Do not run the development server as a public production service.

## Account and command authorization

- Private and Public account sessions are independently scoped.
- Private self-chat commands require verified owner identity.
- Public command permissions and group-admin-only actions are checked by the backend; a browser control is not an authorization boundary.
- Group moderation checks the sender's current admin status and the bot's current admin status. If required live metadata is unavailable, the moderation operation fails closed.
- The node runtime receives only brokered capabilities and per-run references, not WhatsApp sockets, auth state, filesystem paths or the host process.

## Data handling

- Store linked WhatsApp sessions, chat history, media, saved content, group settings and update tokens outside the source tree, in a private persistent data directory.
- Never commit real `.env` files, admin tokens, API keys, QR codes, session files, contacts, message exports, media or runtime databases.
- Provider keys stay on the server. Do not place them in browser scripts, HTML, screenshots or logs.
- Use synthetic phone numbers and fake transport fixtures in tests. Anonymise unknown numeric identities in chatbot context and redact identifiers in diagnostics.

## Browser and media boundaries

The application sets security response headers and a same-origin Content Security Policy. Media responses use a sandboxed policy. API and private media responses must not be added to shared service-worker caches.

FFmpeg is invoked without a shell, with fixed arguments and bounded input/output. Review future media-processing changes for path traversal, unbounded resource use and unsafe argument construction.

## Source editing and updates

The Files Manager and update installer use allowlisted paths, symlink checks, archive validation, size limits and release staging. Do not bypass these checks for convenience. Review changes to archive extraction, source editing, GitHub token handling or release activation as security-sensitive.

The updater's GitHub token needs only the permissions required to read the configured source repository. It must not be logged, returned to the browser or reused for unrelated repositories.

## Verification limits

Automated tests use synthetic identities, temporary data and fake WhatsApp transports. They do not prove that a live WhatsApp account, every device, external proxy or production deployment is secure. Test live behaviour only with accounts and data the operator is authorised to use.

A historical production-dependency audit was run on 30 November 2026; its result is not a current guarantee. Re-run dependency and security reviews before every public release.
