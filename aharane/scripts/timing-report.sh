#!/usr/bin/env bash
# Usage: ./scripts/timing-report.sh /path/to/bot.log
# Shows how long commands take from message arrival to reply, and where the time goes.
LOG="${1:?Give the path to the bot log file}"
command -v jq >/dev/null || { echo "Install jq first: sudo apt-get install -y jq"; exit 1; }
echo "== Slowest 15 command replies (ms since message arrived) =="
grep '"command.reply-timing"' "$LOG" | jq -r '[.sinceReceivedMs,.sinceHandlerStartMs,.sinceCommandStartMs,.command,.sessionId]|@tsv' 2>/dev/null | sort -rn | head -15 | column -t
echo
echo "== Waiting before command started (sinceReceivedMs at command.start), top 10 =="
grep '"command.start"' "$LOG" | jq -r '[.sinceReceivedMs,.command]|@tsv' 2>/dev/null | sort -rn | head -10 | column -t
echo
echo "Columns for replies: total-from-arrival, from-handler-start, from-command-start, command, account."
echo "Big first number but small last number = message waited in a queue. Big last number = the command itself is slow."
