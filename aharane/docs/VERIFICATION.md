# Verification record

Date: 30 November 2026. Baseline: development commit `d97f52ba2da410e215bf4eccd9154d88065b70c2`. No production deployment, branch merge or Android source edit was performed.

## Executed checks

| Check | Result |
| --- | --- |
| Baseline Node suite before changes | 369 passed |
| Complete checkout `npm run check` after implementation | 384 passed, zero failures/skips; includes the separate unchanged-native-client contract check |
| Self-contained web source distribution | 383 Node tests; the optional full-checkout native-client test is outside this web archive |
| Playwright browser suite | 30 passed across 390 × 844 touch/mobile and 1440 × 1000 desktop Chromium viewports |
| axe-core WCAG A/AA/2.1/2.2 rule tags on Home and conversations in light/dark themes | No violations in the executed checks |
| Real FFmpeg voice-note conversion | Produced OggS/OpusHead bytes; malformed input, invalid MIME and unavailable encoder checks passed |
| Production dependency audit | 0 known advisories reported |
| Performance | Controlled before/after measurements and limits documented in `PERFORMANCE.md` |
| Android boundary | Git path diff under `aharane/android/` is empty |
| ZIP integrity/source/privacy checks | Performed by `dev/package.py`; exact size/SHA-256 recorded beside the final archive |

The native-client assertions were separated from the web API tests so the web archive can execute its entire suite without an unrelated Android checkout. The complete repository still executes both sets; no assertions were skipped to hide a failure. Native source remains unchanged.

## Browser scenarios actually exercised

- Five destinations, account-specific list loading, genuine report totals, UTC/month/account/activity filtering and no third-party runtime asset requests.
- Correct group/participant identity, metadata rename, incoming event rendering without refresh and duplicate event suppression.
- Earlier-message pagination and historical search, plus persistence-only history backfill that deduplicates old pages without rerunning commands.
- Actionable sticker-download failure and real authenticated WebP image decoding after materialisation.
- Keyboard message menu, reply preview, failed send, encrypted outbox persistence across reload, retry controls and removal.
- Offline shell startup, cached conversation reopening, selected-account cache restoration during offline switches, reconnect primitives and recovery.
- Independent pairing account selection, scoped pairing-code failure and QR rendering with controlled transport responses.
- Real source ZIP export, local font download, invalid update validation, actual server-file draft edit/read-back/discard.
- Actual device-source CSS override, worker waiting/update activation and recovery removing the override.
- Light/dark themes, reduced motion, modal keyboard containment and visible composer. Screenshots were inspected internally and are not included as deliverables.
- Direct backend unauthenticated denial, wrong/correct login, HttpOnly/Secure cookies, forged-origin rejection and logout cookie clearing.
- Two real saved visual definitions, saved-definition selection, actual backend safe-test execution and revision save. This uncovered and repaired an undefined selection handler and account-switch request race.

The existing Node suites also cover pairing candidates/retry/rollback, account authorization, message/media parsing, reactions, stars, quoted messages, view-once privacy, idempotency, polling, schedules, ZIP validation, source paths/settings and real QuickJS sandbox execution/security/revisions.

## Repaired failures found during verification

Tests exposed an offline-startup reliance on `navigator.onLine` (which can remain true despite failed requests), low-contrast default bubbles in dark mode, obstructive update feedback, a missing saved-workflow selection function and stale asynchronous account loads. These were fixed in product code. Test fixtures were also corrected to send the existing explicit confirmation field for destructive draft/workflow cleanup and to use accessible menuitem roles.

## External acceptance not executed

No paired WhatsApp credentials or production-host access were supplied. Therefore live QR/code pairing success, real incoming network timing, live encrypted media reupload/decryption, successful WhatsApp send/reaction/star effects and deployed nginx/service restart are **not verified** here. Controlled runtime/browser fixtures are labelled as such, not presented as live-service success.

Mobile viewport and reduced-motion automation do not replace a physical-device keyboard, microphone, screen reader or iOS/Android PWA installation check. Accessibility automation is not an independent WCAG certification. Historical provenance is not invented, and unavailable WhatsApp media may remain unavailable even after retry.
