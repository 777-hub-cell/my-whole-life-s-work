#!/usr/bin/env bash
# Usage: ./scripts/check-prefix.sh [data-dir]   (default: /var/lib/aharane, or $AHARANE_DATA_DIR)
DIR="${1:-${AHARANE_DATA_DIR:-/var/lib/aharane}}"
F="$DIR/studio-settings.json"
[ -f "$F" ] || { echo "No $F found. Pass your data folder as the first argument."; exit 1; }
echo "Saved command prefixes in $F:"
if command -v jq >/dev/null; then jq '{private: .private.prefix, public: .public.prefix}' "$F"; else grep -n '"prefix"' "$F"; fi
echo
echo "Environment overrides that could affect it:"
env | grep -E 'COMMAND_PREFIX' || echo "(none in this shell)"
echo
echo "Public should show \"!\" and private \".\". If public shows \".\", change it in Studio > Config > Public > Command prefix and save."
