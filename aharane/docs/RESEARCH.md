# Research and application

Consulted 30 November 2026. These are design/engineering references, not claims that the application has passed an independent certification.

| Primary source | Lesson applied |
| --- | --- |
| [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/) | Visible focus, keyboard alternatives, semantic labels, understandable errors, sufficient contrast and generous targets. Automated AA checks cover Home/thread themes; manual device/screen-reader checks remain separate. |
| [web.dev Learn PWA](https://web.dev/learn/pwa/) | Treat offline assets, user data, installation and update lifecycle separately. Local shell precache is explicit; private API responses stay outside the service-worker HTTP cache. |
| [MDN Using Service Workers](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers) | Atomic install with `cache.addAll`, versioned caches, explicit update activation and network-failure fallback. Recovery must remain reachable independently of edited source. |
| [web.dev Service worker lifecycle](https://web.dev/articles/service-worker-lifecycle) | Avoid forcing a new worker into an active editing session. Offer an intentional reload after installation. |
| [Slack Send and read messages](https://slack.com/help/articles/201457107-Send-and-read-messages) | Prioritise conversation names, previews and unread state; use contextual actions and preserve a focused composer. |
| [Slack threads](https://slack.com/help/articles/115000769927-Use-threads-to-organize-discussions) | Keep message attribution and reply context attached to individual messages rather than overwriting conversation identity. No Slack artwork or branding is copied. |
| [Material motion](https://m3.material.io/styles/motion) | Motion should explain state and preserve spatial context. Aharane uses short, consistent transitions and an explicit reduced-motion override. |

The existing product already had a sophisticated graph editor and sandbox. Replacing it with a generic form would remove capability. The redesign therefore improves hierarchy, readable controls, command discovery, prefix visibility and accessible interactions while preserving node/edge contracts and the real executor.

Analytics use labelled series and a readable exact-data table, with explicit UTC bounds and provenance notes. This avoids relying on colour or attractive but unsupported historical curves. The chart is native SVG, with no external chart runtime.

## December Personal changes

The pinned npm installation supplied the transport source, type definitions, README and licence. No repository access was required. Message retrieval supports a decrypted stream. Its getHttpStream implementation omits an AbortSignal on the initial fetch, limiting cancellation before response headers arrive.
WCAG 2.2 informed focus and contrast checks (https://www.w3.org/TR/WCAG22/). Service worker lifecycle guidance informed testing explicit update acceptance (https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers and https://web.dev/learn/pwa/). Node performance hooks provide event loop measurements (https://nodejs.org/api/perf_hooks.html). Stream backpressure and WebSocket receive-side limits informed bounded transfer and socket resynchronisation (https://nodejs.org/api/stream.html and https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API).
