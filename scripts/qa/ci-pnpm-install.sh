#!/usr/bin/env bash
set -euo pipefail

# Shell jobs have separate checkouts but share the Runner account and disk.
# Keep the lock files in place so concurrent waiters always use the same inodes.
umask 077
install_args=(--dir web install --frozen-lockfile --offline)
if [[ -n "${PLUSH_PNPM_STORE_MODE:-}" ]]; then
  [[ "$PLUSH_PNPM_STORE_MODE" == host && "${CI_PROJECT_PATH:-}" == saurick/plush-toy-erp &&
    "${CI_COMMIT_REF_PROTECTED:-}" == true && "${CI_COMMIT_BRANCH:-}" == main &&
    "${CI_PIPELINE_SOURCE:-}" =~ ^(push|web)$ ]] || exit 2
  lock_sha="$(sha256sum web/pnpm-lock.yaml | awk '{print $1}')"
  [[ "$lock_sha" =~ ^[0-9a-f]{64}$ ]] || exit 2
  parent="${HOME:?}/.local/state/plush-toy-erp/pnpm-10.34.10"
  store="$parent/$lock_sha"
  mkdir -p -- "$parent"
  [[ "$(realpath "$parent")" == "$parent" && "$(stat -c %u:%a "$parent")" == "$EUID:700" ]] || exit 2
  if [[ "${1:-}" == --seed ]]; then
    [[ "$CI_JOB_NAME" == prepare && "$PNPM_STORE_PATH" == "$CI_PROJECT_DIR/output/cache/gitlab/pnpm-store" ]] || exit 2
  fi
  if [[ "${1:-}" == --seed && ! -e "$store" && ! -L "$store" ]]; then
    # Publish complete stores atomically. Consumers never link their writable modules into this tree.
    temp="$(mktemp -d "$parent/.seed.XXXXXXXX")"
    trap 'rm -rf -- "$temp"' EXIT
    cp -R -- "$PNPM_STORE_PATH/v10" "$temp/"
    link="$(find "$temp" -type l -print -quit)"
    [[ -z "$link" ]] || exit 2
    printf '%s\n' "$lock_sha" >"$temp/.ready"
    mv -Tn -- "$temp" "$store"
  fi
  [[ "$(realpath "$store")" == "$store" && "$(stat -c %u:%a "$store")" == "$EUID:700" &&
    -d "$store/v10" && ! -L "$store/v10" && -f "$store/.ready" && ! -L "$store/.ready" &&
    "$(<"$store/.ready")" == "$lock_sha" ]] || exit 2
  install_args+=(--store-dir "$store" --verify-store-integrity --package-import-method=copy)
fi
if [[ "${1:-}" == --seed ]]; then
  exit 0
fi

lock_dir="${HOME:?}/.local/state/plush-toy-erp/pnpm-install"
mkdir -p -- "$lock_dir"
SECONDS=0
while ((SECONDS < 300)); do
  for slot in 1 2; do
    exec 9>>"$lock_dir/$slot.lock"
    if flock -w 0.2 -E 75 9; then
      echo "[ci-pnpm] slot=$slot waitSeconds=$SECONDS"
      # exec keeps the lock until pnpm exits, including on job cancellation.
      exec pnpm "${install_args[@]}"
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
