#!/usr/bin/env bash

# shellcheck source=scripts/lib/disposable-container.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/../lib/disposable-container.sh"

# Only for small QA fixtures. Mount the PostgreSQL 18 image's entire VOLUME
# so Docker cannot allocate an anonymous data volume, even if startup fails.
create_qa_postgres() {
  local name="$1"
  shift
  docker create --name "$name" --tmpfs /var/lib/postgresql:rw,noexec,nosuid,nodev,size=1073741824 \
    -p 127.0.0.1::5432 "$@" postgres:18.6
}

cleanup_qa_postgres() {
  local status="$1" id="$2"
  trap - EXIT
  if [[ -n "$id" ]]; then
    remove_disposable_container "$id" || status=1
  fi
  exit "$status"
}
