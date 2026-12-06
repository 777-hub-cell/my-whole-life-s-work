#!/usr/bin/env bash
# Usage: ./scripts/memory-report.sh [data-dir]   (default: /var/lib/aharane, or $AHARANE_DATA_DIR)
DIR="${1:-${AHARANE_DATA_DIR:-/var/lib/aharane}}"
echo "== Server memory =="; free -m
echo; echo "== Biggest processes by memory (RSS in MB) =="
ps -eo rss,pid,comm,args --sort=-rss | head -8 | awk '{printf "%7.0f MB  pid %-7s %s\n",$1/1024,$2,substr($0,index($0,$3),90)}'
echo; echo "== Chat archives (these get loaded into RAM when read) =="
find "$DIR" -name '*.jsonl' -size +100k -printf '%10s bytes  %p\n' 2>/dev/null | sort -rn | head -10
echo; echo "== Largest folders in $DIR =="; du -sm "$DIR"/* 2>/dev/null | sort -rn | head -8
echo
echo "Rule of thumb: parsed in memory, a chat archive takes about 4 to 5 times its file size."
echo "If private.jsonl or public.jsonl is above ~25 MB, set AHARANE_HISTORY_RETAIN_DAYS (for example 30) and restart."
