# MSCC Control Centre — quick website upload guide

## Download the ready-to-upload website ZIP

1. Open the **Actions** tab in this repository.
2. Open the latest successful **MSCC Control Centre website package** run on `mscc-azure`.
3. Under **Artifacts**, download `mscc-control-centre-website`.
4. The downloaded ZIP contains the website files directly at its root. Upload that ZIP to the Node.js deployment on Bot-Hosting.net and extract it into the project root.

The archive includes both the existing Control Centre at `/` and the new compact preview at `/preview/`. It is the website only; it does not include the Azure bot, WhatsApp sessions, credentials, databases or backups.

## Start the website

1. Confirm `server.mjs` and `package.json` are at the deployment root.
2. Set the startup command to `node server.mjs`.
3. Activate the HTTPS subdomain in **Domains**.
4. Start the app and open the subdomain.

With no protected API tunnel configured, the website deliberately stays in demo/mock mode and cannot change the real bot. To connect the existing MSCC server, follow `hosting/README.md`. Never place API secrets in the ZIP, browser JavaScript or chat.
