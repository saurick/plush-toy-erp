#!/usr/bin/env bash
set -euo pipefail

# Shell jobs have separate checkouts but share the Runner account and disk.
# Keep the lock files in place so concurrent waiters always use the same inodes.
umask 077
lock_dir="${HOME:?}/.local/state/plush-toy-erp/pnpm-install"
mkdir -p -- "$lock_dir"
SECONDS=0
while ((SECONDS < 300)); do
  for slot in 1 2; do
    exec 9>>"$lock_dir/$slot.lock"
    if flock -w 0.2 -E 75 9; then
      echo "[ci-pnpm] slot=$slot waitSeconds=$SECONDS"
      # exec keeps the lock until pnpm exits, including on job cancellation.
      exec pnpm --dir web install --frozen-lockfile --offline
    else
      status=$?
      if ((status != 75)); then
        echo "[ci-pnpm] lock failed status=$status" >&2
        exit "$status"
      fi
    fi
    exec 9>&-
  done
done
echo "[ci-pnpm] timed out waiting for an installation slot" >&2
exit 1
