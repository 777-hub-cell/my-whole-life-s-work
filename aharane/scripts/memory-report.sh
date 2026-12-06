#!/usr/bin/env bash
set -euo pipefail

# Usage: scripts/memory-report.sh [data-dir]
# Defaults to AHARANE_DATA_DIR, then /var/lib/aharane.
DIR="${1:-${AHARANE_DATA_DIR:-/var/lib/aharane}}"

echo "== Server memory =="
free -m

echo
echo "== Biggest processes by resident memory (RSS) =="
ps -eo rss=,pid=,comm= --sort=-rss | head -7 | awk '{printf "%7.0f MB  pid %-7s %s\\n", $1/1024, $2, $3}'

echo
echo "== Chat archives larger than 100 KiB =="
if [[ -d "$DIR" ]]; then
  find "$DIR" -name '*.jsonl' -size +100k -printf '%10s bytes  %p\\n' 2>/dev/null | sort -rn | head -10
  echo
  echo "== Largest data folders in $DIR =="
  du -sm "$DIR"/* 2>/dev/null | sort -rn | head -8 || true
else
  echo "Data directory not found: $DIR"
fi

echo
echo "Parsed JSON history can occupy several times its on-disk size while in use."
