#!/usr/bin/env bash

# Only accept the full ID returned by this run's docker create. A name may
# already belong to another run, especially after a failed create.
remove_disposable_container() {
  local id="$1" mounts remaining volume
  [[ "$id" =~ ^[0-9a-f]{64}$ ]] || {
    echo "Invalid disposable container ID, cleanup skipped" >&2
    return 1
  }
  mounts="$(docker container inspect --format '{{range .Mounts}}{{if eq .Type "volume"}}{{println .Name}}{{end}}{{end}}' "$id")" || return 1
  # Docker removes only anonymous volumes. Bind mounts stay with their owner.
  docker rm --force --volumes "$id" >/dev/null || return 1
  remaining="$(docker ps -aq --no-trunc --filter "id=$id")" || return 1
  if [[ -n "$remaining" ]]; then
    echo "Disposable container still present: $id" >&2
    return 1
  fi
  [[ -n "$mounts" ]] || return 0
  remaining="$(docker volume ls --quiet)" || return 1
  while IFS= read -r volume; do
    if [[ -n "$volume" ]] && grep -Fxq -- "$volume" <<<"$remaining"; then
      echo "Disposable container volume still present: $volume" >&2
      return 1
    fi
  done <<<"$mounts"
}
