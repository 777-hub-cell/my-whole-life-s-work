# Personal Edition measurements, 2 December 2026

Debian 13 x86-64, Node 24.22.3, npm 11.19.1. Synthetic loopback fixtures. Host CPU and memory quotas were unverified. Fresh temporary store for each storage run.

| Workload | Supplied ZIP | Updated source |
|---|---:|---:|
| Text append during a 200 ms attachment fetch, median of 10 | 0.250 ms | 0.541 ms |
| Same workload, maximum | 0.934 ms | 1.345 ms |
| 100-record burst, elapsed | 17.414 ms | 47.441 ms |
| Injected message to visible open conversation, one sample | 91.016 ms | 138.947 ms |
| Warm Private account restart, median of 12 | 152.822 ms | 2.002 ms |
| Synthetic pairing code generation, median of 4 | 1506.373 ms | 2.425 ms |

The updated store retained all 120 records. Writes were slower in this fixture. A second run concurrent with other verification measured 1.755 ms median, 20.390 ms maximum and 230.722 ms for the burst. The browser comparison has one sample per build. Neither result establishes a network latency or sustained throughput guarantee. See TRANSPORT-RESULTS.md for retry timing and evidence/command-{baseline,after}.json for registry, authorization and execution measurements.

---

## Earlier package records

# Incoming-message performance

Measured locally on 30 November 2026 against development baseline `d97f52ba2da410e215bf4eccd9154d88065b70c2`. Synthetic fixtures contain no personal messages. Raw non-content diagnostic results are in `performance-results.json`.

| Measurement | Before | After |
| --- | ---: | ---: |
| Text append while a controlled 200 ms media retrieval is in flight — median, 10 samples | 202.034 ms | 0.288 ms |
| Same scenario — slowest sample / nearest-rank p95 | 215.363 ms | 4.521 ms |
| Concurrent burst of 100 text records | 12.553 ms | 34.781 ms |
| Injected event to visible message in an open phone-sized browser conversation — one sample | 13966.519 ms | 243.893 ms |

The burst measure is workload evidence, not a throughput guarantee; filesystem and CPU contention differ between runs. Both store runs persisted all 120 expected records without losses. The browser sample is not a p95 claim.

## Bottlenecks and changes

The old attachment downloader held the account's serial write queue during the entire network operation. Ordinary incoming text therefore waited for that operation. Retrieval now runs outside the write queue and shares duplicate requests; only the final re-read/commit is serialised.

The old browser did not consume incoming WebSocket events and waited for a 15-second poll. For the browser before/after comparison the same isolated backend/event fixture was used with either original or redesigned web sources. Injection happened one second after the conversation opened; the old UI observed it near the next poll. The new UI coalesces invalidations for 40 ms, fetches authoritative data and merges by message ID. It also resynchronises after reconnect, restores older pages and retains stable message nodes. Cache encryption/writeback follows visible rendering rather than blocking it.

Incoming batches persist before potentially slow commands; group metadata requests run independently. The media retry fix prevents a transient download failure from becoming an unrecoverable missing-source record. Auto-loading is attempted only for a connected account; failed attachments retain a deliberate retry path.

## Instrumentation

Backend append events contain receive, processing-start, persistence-start/end and publication timestamps and queue/write duration. Frontend `window.AharaneStudio.diagnostics()` returns up to 100 non-content samples for event receipt, authoritative fetch-to-render, rendering and encrypted-cache writes. It does not expose message text, credentials or media keys. Wall-clock cross-machine timestamp differences require synchronized clocks; local stage durations use `performance.now()`.

## Reproduction

`node dev/benchmark.mjs` runs the current store scenario. To compare the prior store in a checkout, write `git show d97f52ba2da410e215bf4eccd9154d88065b70c2:aharane/src/chat-store.js` to a temporary `.mjs` file and pass that absolute path to the benchmark. The module uses only Node built-ins.

Run `npm run dev`, then `node dev/delivery-benchmark.mjs` in the same local environment to measure browser delivery. `BASELINE_UI_DIR` can point the development harness at a temporary directory of original Control Centre files for the prior-browser sample. Browser tests additionally exercise multiple incoming messages, duplicate IDs, reconnection primitives, history overlap and offline reopening.

## Limits

These timings start at controlled local injection, not WhatsApp's servers. No paired credentials were available, so WhatsApp network receipt, live media decryption and remote reupload latency were not measured. JSONL reporting/history still scan stored rows server-side; an indexed persistent store is the appropriate future migration for very large accounts. This release does not claim large-scale throughput, mobile-hardware benchmarks or live-service latency guarantees.
