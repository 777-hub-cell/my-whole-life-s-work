# Aharane ZIP drop zone

This is a safe staging lane for new Aharane source archives. It does **not** deploy to the server.

## Upload a ZIP

1. Open this folder on the **aharane-zip-staging** branch.
2. Choose **Add file → Upload files**.
3. Upload one `.zip` file directly into this folder (not inside another folder).
4. Commit the upload to **aharane-zip-staging**.

The **Aharane ZIP Import** GitHub Actions workflow will run automatically.

## Where the code appears

- Original archive: stays in `incoming/aharane/` unchanged.
- Extracted project: appears in `aharane-import/`.
- The ZIP's internal folder structure is preserved; a wrapper folder inside the ZIP is not flattened.
- Upload one ZIP per commit. Each successful import replaces the previous contents of `aharane-import/`, while the archive and earlier Git history remain available.

The importer rejects unsafe paths, symbolic links, encrypted entries, Git metadata, more than 25,000 entries, or an expanded archive larger than 500 MiB.

## Important: this repository is public

Anything committed here—including the original ZIP—is publicly visible. Do not upload an archive containing `.env` files, API keys, passwords, WhatsApp session data, private keys, signing keys/keystores, certificates, or personal data. Remove those before uploading. The importer does not remove secrets from the source ZIP.

## Server deployment

This staging branch is separate from `mscc-azure`. Importing a ZIP does not change the deployable `aharane/` folder and does not contact the server. Once the source is reviewed, we can move the approved code into the existing deployment branch and use its validation/manual-deployment process.
