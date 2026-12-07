# Local runtime assets

| Asset | Version | Source and licence |
| --- | --- | --- |
| JSZip | 3.10.1 | https://github.com/Stuk/jszip — MIT or GPLv3; local `vendor/JSZip-LICENSE.md` includes the distributed notices |
| QRCode generator | 1.4.4 | https://github.com/kazuhikoarase/qrcode-generator — MIT notice retained in `vendor/qrcode.min.js`; upstream README retained |
| Bricolage Grotesque | @fontsource package 5.2.8 | Latin WOFF2 weights 500/700, SIL Open Font License in `fonts/Bricolage-LICENSE.txt` |
| Instrument Sans | @fontsource package 5.2.8 | Latin WOFF2 weights 400/600, SIL Open Font License in `fonts/Instrument-LICENSE.txt` |

All paths are relative to `control-centre/`. QRCode's distributed source is retained under the existing local `qrcode.min.js` URL; it is not fetched from a CDN. Fonts use `font-display: swap` and local fallback stacks. The Latin subsets cover the application UI; operating-system fallback fonts cover other scripts in messages. No third-party artwork, analytics, trackers or remote chart runtime is used.

Playwright, axe-core, packaged Chromium and Fontsource npm packages are development dependencies only. They are not loaded by the production browser. Vendored runtime bytes remain available when production dependencies are installed with `--omit=dev`.
