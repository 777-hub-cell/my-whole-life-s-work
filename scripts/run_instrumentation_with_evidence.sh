#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."
test_status=0
sh ./ci-gradle-retry.sh connectedDebugAndroidTest -Pandroid.injected.androidTest.leaveApksInstalledAfterRun=true -PaharaneVersionCode="${GITHUB_RUN_NUMBER:-1}" || test_status=$?
mkdir -p poll-diagnostics
adb pull /sdcard/Android/data/com.aharane.studio/files/poll-diagnostics/. poll-diagnostics/ || true
adb pull /sdcard/Download/aharane-test-evidence/. poll-diagnostics/ || true
adb logcat -d -s PollDiagnostics:E AharanePoll:E > poll-diagnostics/device-log.txt
exit "$test_status"
