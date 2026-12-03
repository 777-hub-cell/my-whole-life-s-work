# Personal Edition transport verification

## Scope and dependency

Runtime baseline was the supplied builder-v6 archive. The manifest, lock and locally installed module all identify `@itsliaaa/baileys@0.5.6`. No repository or live account was used. Local package evidence:

- `lib/Utils/use-multi-file-auth-state.js` implements per-file mutexes, temporary file writes and rename. It invokes datasync for credentials. Its private key store is separate from Aharane’s message mirror.
- `lib/Socket/socket.js` emits an initial connecting update, a pair-device QR event, credential updates and an open event. The code request writes pairing credentials and sends a protocol request. A fixed delay after the QR is unnecessary in the local lifecycle.
- `lib/Types/index.js` defines restartRequired 515, loggedOut 401, forbidden 403, multideviceMismatch 411 and connectionReplaced 440. The transport handles rate limits separately.
- `lib/Utils/event-buffer.js` provides owned-listener removal through off(). Buffered group participant receipts use message-receipt.update. The library can emit messages.reaction. These events do not establish that every participant has read a group message.
- The supplied package README recommends a custom persistent data store. No unbounded library history store was introduced.

## Implementation and contracts

`src/account-runtime.js` retains independent auth directories and operation serialization per account. It detaches its own listeners before retiring a socket. Credential, open and close callbacks also verify socket identity. An old callback already captured by an emitter cannot reopen a stopped account or write its current credentials. A 515 consumes the automatic retry budget. The first required restart can proceed immediately. Further restarts back off until an actual open. A registered session pauses on rate limiting or socket replacement and keeps its credentials. Explicit reconnect remains available. 401/403/411 require review or re-pair.

Credential writes use the installed auth adapter. A single pending write and dirty flag coalesce updates per auth object. Start waits for outstanding writes before loading the same directory. Stop and shutdown wait for active writes and surface final storage errors. Active storage has a restricted parent directory. Candidate creation and active pointers check the canonical candidate root. Cancellation/expiry detaches listeners, invalidates late code responses and releases pending code requests. Error diagnostics use numeric statuses and allowlisted transport error codes. Any earlier linked directory remains available during a replacement.

Account snapshots add `credentialPersistence`, `pairingExpiresAt`, `lifecycle` and `ingestion`. Timings include process uptime at manager creation, per-attempt start/auth read/socket creation, initial connecting/open, first ingested event after open, candidate start/QR/code availability, retry scheduling, retry start and recovery duration. Durations with an Ms suffix use milliseconds; timestamps with At suffix are UTC epoch milliseconds. Missing events have absent/null timestamps. The candidate expiry is an application deadline. WhatsApp can rotate or invalidate the challenge earlier.

Each account has its own bounded FIFO for message, history, update, delete, contact and group metadata batches. Live notify events enter the live handler. Append and resend events go to the history persistence handler and never invoke ordinary commands. The queue records depth, high water, accepted work outcomes, rejected events/items and maximum queue wait and handler duration. A full queue reports a gap in per-account diagnostics and logs metadata-only overflow events. A rejected batch is not guaranteed to be recoverable from WhatsApp. No disk-spooled retry or exactly-once remote delivery claim is made. FIFO ordering applies to admitted events. No priority/preemption is asserted for an individual large history batch. The bounded queue limits batches, not the underlying library’s own history batch sizes.

## Checks

`node --test test/account-runtime.test.js` on original source: 26 passed. Final focused command:

```sh
node --test test/account-runtime.test.js test/transport-lifecycle.test.js test/whatsapp-contract.test.js test/whatsapp-connection-settings.test.js
```

40 passed, 0 failed, 0 skipped. New tests cover stale captured callbacks, owned listener cleanup, two concurrent account starts, repeated 515, 429/440, durable synthetic credential restore with the real installed auth adapter, failed flush/recovery, ordered append/resend/notify, observable saturation and isolation, and stale QR/code expiry. The disk error uses an injected failing writer. No filesystem was filled.

## Local lifecycle benchmark

Linux 6.18.64 x86_64, Node v24.22.3. The environment did not mount /sys/fs/cgroup. No memory/CPU limit or live WhatsApp timing was inferred. A fresh temporary directory and an in-process socket with synthetic open/QR events were used for each run. Local storage persisted synthetic registration between warm restarts; the network-interruption workload uses an injected 408 and deterministic 5 ms retry. Independent public connectivity and terminal logged-out state are asserted. Source commands:

```sh
node dev/transport-benchmark.mjs /path/to/extracted-baseline/src/account-runtime.js
node dev/transport-benchmark.mjs
```

| Fixture / count | Baseline median / maximum (ms) | Personal median / maximum (ms) |
|---|---:|---:|
| Cold open of both accounts, one sample | 5.736 / 5.736 | 5.340 / 5.340 |
| Warm private restart, 12 samples | 152.822 / 167.622 | 2.002 / 4.722 |
| Injected private network interruption to reopen, 12 samples | 7.181 / 8.212 | 6.843 / 7.708 |
| Candidate creation through synthetic pairing code, four samples | 1506.373 / 1509.230 | 2.425 / 6.703 |

The two large differences remove fixed waits of 150 ms and 1500 ms. Remote latency, mobile-device interaction, scan duration, real reconnect performance, live message exchange and group-receipt semantics have status **NOT RUN**. Complete them only with two separately authorised disposable test accounts. The synthetic benchmark does not include host process startup, real network negotiation, production load or real phone confirmation.
