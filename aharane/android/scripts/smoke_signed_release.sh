#!/usr/bin/env bash
set -euo pipefail
mkdir -p signed-release-evidence
adb install aharane/android/app/build/outputs/apk/release/app-release.apk
adb logcat -c
adb shell am start -W -n com.aharane.studio/.MainActivity > signed-release-evidence/launch.txt
sleep 3
adb shell dumpsys activity activities > signed-release-evidence/activities.txt
grep -E 'mResumedActivity.*com.aharane.studio' signed-release-evidence/activities.txt
adb logcat -d -b crash > signed-release-evidence/crash-log.txt
if grep -q 'FATAL EXCEPTION' signed-release-evidence/crash-log.txt; then exit 1; fi
adb exec-out screencap -p > signed-release-evidence/signed-release-launch.png
