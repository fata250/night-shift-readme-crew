#!/usr/bin/env bash
set -u
TARGET="${1:-./sample-service}"
mkdir -p runs
SHIFT_START="$(date -Is)"
COUNT=0
FAILURES=0
trap 'echo "$(date -Is) shift stopped" >> runs/shift.log; exit 0' TERM INT
echo "$(date -Is) shift started target=$TARGET" >> runs/shift.log
while true; do
  RUN_ID="pass-$(date +%Y%m%d-%H%M%S)"
  echo "$(date -Is) pass start $RUN_ID" >> runs/shift.log
  if node shift.mjs start "$RUN_ID" "$TARGET" >> runs/shift.log 2>&1; then
    echo "$(date -Is) pass end $RUN_ID ok" >> runs/shift.log
  else
    FAILURES=$((FAILURES+1))
    echo "$(date -Is) pass end $RUN_ID failed" >> runs/shift.log
  fi
  COUNT=$((COUNT+1))
  printf '# Shift summary\n\n- Shift start: %s\n- Last pass: %s (%s)\n- Pass count: %s\n- Failures: %s\n' "$SHIFT_START" "$RUN_ID" "$(date -Is)" "$COUNT" "$FAILURES" > runs/shift-summary.md
  sleep "${SHIFT_INTERVAL_SECONDS:-900}"
done
