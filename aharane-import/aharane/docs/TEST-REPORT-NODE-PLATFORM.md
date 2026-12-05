# Test report: automation platform

All results below come from commands actually run in the build environment (Node 22, Linux, headless Chromium). The platform was built on the first source package and then **ported onto the newer base `Tilly_aharane_full_source_groq_search_tidy`** (chatbot/Groq search, group/sticker/memory commands, routes split into `src/routes/`, speed patch); the numbers in this table are for the ported result.

| Check | Command | Result |
| --- | --- | --- |
| Full backend/unit suite incl. new tests | `npm test` | 569 tests, 569 pass, 0 fail (the newer base alone: 521/521) |
| Project check script (syntax of all listed files + suite) | `npm run check` | exit 0, 569/569 |
| Baselines before changes | `npm test` on each unmodified ZIP | first package 416/416; newer package 521/521 |
| Browser e2e, newer base unmodified, desktop project | `playwright test --project=desktop` | the same 3 fail as below (denied outbox storage, keyboard menu/failed-send outbox, pairing controls) |
| Browser e2e, ported result, desktop project | same | the same 3 fail, the rest pass |
| Browser e2e, first-package build (before the port), phone+desktop together | `playwright test` | 27 pass, 7 fail: the same 3 per project plus one WCAG test that failed once in a combined run and passed when re-run alone and in the desktop-only run |

The 3 e2e failures exist identically in the unmodified project in this environment; they are not caused by this release, and I did not investigate or fix them.

## New automated tests
- `test/node-platform.test.js` (28): event classification, trigger filters, reply/quoted flows, content save/retrieve, data/condition nodes, On error path, sub-workflows (incl. self-call and cross-account refusal), broker permissions, View Once/size/other-chat refusals, owner-only group updates, dry run, rate limit, saved-content limits and isolation, the real QuickJS sandbox (SDK, denial reporting, no leaked globals, forged references, config, runaway loop, recipes), disabled nodes, legacy minimal context, config/port ID collision.
- `test/node-packs-updates.test.js` (11): ranges and compatibility, integrity/namespace validation, install/update/history/downgrade refusal/rollback/removal, incompatible packs, corrupt files on disk, enable/pin/settings, signatures, update preview/apply, breaking updates, tampered downloads, cross-host and unsigned indexes, pinned packs, auto-update rules, legacy folder.
- `test/node-studio-api.test.js` (6): boots the real backend process and exercises the administrator routes (auth required, catalog, provider, publish/sample-run/version/rollback/disable/delete, recipe compile, pack lifecycle).
- `test/node-examples.test.js` (2): shipped example pack, signed example index update, example workflows import/validate/run.
- `test/client-lifecycle.test.js`: +1 for client `any` socket rules.

## Bugs found by these tests and fixed
Second awaited SDK call crashed the sandbox (asyncified call inside a job); provider health route referenced an undefined variable (found by the API test); several test-harness mistakes.

## UI inspection
Node Studio and the Command Builder inspector were opened in headless Chromium at 1280×900 and 390×844: no console or page errors; create, publish, sample-run, packs, provider and SDK tabs rendered; new node config dialogs show their fields. Screenshots are not shipped.

## Not verified
- Live WhatsApp behaviour (real media download, sends, reactions, group updates): covered with fake transports only.
- Real network update index: tested with an injected fetcher and a throwaway signing key.
- Automatic update timer was written but not run on a live schedule.
- No accessibility audit of Node Studio beyond the existing suite.
