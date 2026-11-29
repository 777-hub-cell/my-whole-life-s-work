#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."
test_status=0
sh ./ci-gradle-retry.sh connectedDebugAndroidTest -PaharaneVersionCode="${GITHUB_RUN_NUMBER:-1}" || test_status=$?
mkdir -p poll-diagnostics
adb pull /sdcard/Android/data/com.aharane.studio/files/poll-diagnostics/. poll-diagnostics/ || true
exit "$test_status"
