# Exporting the Aharane Web + Backend source

The repository's **Export Aharane Web + Backend Source** workflow creates a ZIP artifact named `aharane-web-backend-source` after changes are pushed to `mscc-azure`. The workflow can also be run manually from GitHub Actions.

The archive contains the Aharane web frontend, server/backend, WhatsApp command source, static assets, documentation, examples, scripts, and tests in one `aharane/` directory.

It intentionally excludes the Android project, APK/AAB binaries, actual environment files, credentials, private keys, runtime databases, and dependency/build caches. The template `.env.example` is included.

The generated Actions artifact is retained for 30 days.
