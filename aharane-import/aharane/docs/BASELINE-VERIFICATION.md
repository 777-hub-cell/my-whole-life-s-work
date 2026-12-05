# Supplied Personal source baseline

Input ZIP SHA-256 40a39f4d887954ea46c93b2665f418223669109c9f36dde76f25941d54240bb0. CRC verification passed on 174 entries. Debian 13 x86-64, Node 24.22.3, npm 11.19.1. npm ci installed 135 packages. The lockfile pins @itsliaaa/baileys 0.5.6. No package versions were changed.

npm run check and npm test each ran 391 tests, 389 passed. The two failures were the builder vertical-node check and the device source editor override check. npm run dev started the loopback synthetic service. npm run test:e2e with packaged Chromium passed 26 and failed 4 (accessibility and PWA update on each viewport). An earlier system Chromium attempt failed to launch the browser. A preceding run encountered a leftover fixture listener.

node dev/benchmark.mjs persisted 120/120 records. During ten controlled 200 ms retrievals, median text append was 0.250 ms and maximum 0.934 ms. A burst of 100 completed in 17.414 ms. node dev/delivery-benchmark.mjs measured one injected-to-visible sample of 91.016 ms. These are local fixture measurements.
