# Aharane Control Centre

Buildless HTML, CSS and JavaScript. Serve from the existing same-origin `/aharane/studio/` nginx mount; API and WebSocket remain `/aharane/api/*` and `/aharane/ws`.

`styles.css` retains the existing tokens and full workspace styles. `design.css` provides the refined theme, layout and local font declarations. `product-core.js` supplies identity, message merging/keyed DOM updates and reconnect coordination; `product-ui.js` handles charts, modal keyboard behavior and PWA update feedback. The production bridge connects the existing UI to actual backend endpoints and encrypted local caches. `web-workspace.js` retains the real command graph and Engine library.

Libraries and WOFF2 fonts are under `vendor/` and `fonts/`; no runtime CDN requests are needed. Keep added editable paths in `APP_SOURCE_PATHS` and the worker's override map, and all shell assets in `APP_SHELL`. Worker/recovery files are intentionally not editable through local overrides. WOFF2 and PNG files are downloadable source assets, not text-editor documents.

New workers wait for user activation. Device source edits stay on that device. `/aharane/studio/recover.html` clears those edits without removing chat or project data. See the root README and `docs/` for setup, tests, limits and evidence.
