#!/usr/bin/env bash

# For fixed release targets only. Bind the application reached through the actual
# route to the database, commit and Atlas version already known to the caller.
verify_release_runtime_identity() {
  local endpoint=$1 database=$2 release=$3 migration=$4 digest response
  [[ "$database" =~ ^plush_erp_[a-z0-9_]+$ && "$release" =~ ^[0-9a-f]{40}$ && "$migration" =~ ^20[0-9]{12}$ ]] || return 1
  digest="$(printf 'release-v1\n%s\n%s\n%s' "$database" "$release" "$migration" | sha256sum | awk '{print $1}')" || return 1
  [[ "$digest" =~ ^[0-9a-f]{64}$ ]] || return 1
  response="$(curl -fsS --connect-timeout 3 --max-time 10 -D - -o /dev/null -w '%{http_code}' \
    -H 'X-ERP-Runtime-Identity-Scope: release-v1' \
    -H "X-ERP-Expected-Runtime-Identity-SHA256: $digest" \
    "${endpoint%/}/readyz/runtime-identity")" || return 1
  awk '
    { sub(/\r$/, "") }
    /^HTTP\// { proofs = 0; invalid = 0 }
    tolower($1) == "x-erp-runtime-identity-proof:" {
      proofs++
      if (NF != 2 || tolower($2) != "matched-v1") invalid = 1
    }
    END { exit !($0 == "200" && proofs > 0 && !invalid) }
  ' <<<"$response"
}

read_release_migration() {
  local project=$1 database=$2 container result
  container="$(docker ps -q --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=postgres")" || return 1
  [[ "$container" =~ ^[0-9a-f]{12,64}$ ]] || return 1
  result="$(docker exec -e PGCONNECT_TIMEOUT=5 \
    -e 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=10000' \
    "$container" sh -ceu '
      test "$POSTGRES_DB" = "$1"
      psql -X --no-psqlrc -Atq -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
        -c "SELECT version FROM atlas_schema_revisions.atlas_schema_revisions WHERE type = 2 ORDER BY executed_at DESC LIMIT 1"
    ' sh "$database")" || return 1
  [[ "$result" =~ ^20[0-9]{12}$ ]] || return 1
  printf '%s\n' "$result"
}

# The deploy tree may not exist on a pristine host. Docker must report its own
# data root, never substitute the system disk for an unknown image store.
release_available_bytes() {
  local bytes
  bytes="$(df -B1 --output=avail -- "$1" 2>/dev/null | awk 'NR==2 {print $1}')" || return 1
  [[ "$bytes" =~ ^(0|[1-9][0-9]{0,15})$ ]] || return 1
  printf '%s\n' "$bytes"
}

read_release_capacity() {
  local root=$1 system_minimum=$2 data_minimum=$3 capacity_path docker_root docker_device nvme_device
  capacity_path="$root"
  while [[ ! -d "$capacity_path" ]]; do
    capacity_path="$(dirname "$capacity_path")"
  done
  capacity_blockers=()
  if ! system_available_bytes="$(release_available_bytes /)"; then
    system_available_bytes=unknown
    capacity_blockers+=(system_disk_capacity_unknown)
  elif ((system_available_bytes < system_minimum)); then
    capacity_blockers+=(system_disk_capacity_low)
  fi
  if ! root_available_bytes="$(release_available_bytes "$capacity_path")"; then
    root_available_bytes=unknown
    capacity_blockers+=(capacity_unknown)
  elif ((root_available_bytes < data_minimum)); then
    capacity_blockers+=(disk_capacity_low)
  fi
  if ! docker_root="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null)" ||
    [[ "$docker_root" != /* || "$docker_root" == *$'\n'* || ! -d "$docker_root" ]] ||
    ! mountpoint -q /srv/nvme-data ||
    ! docker_device="$(stat -c '%d' "$docker_root")" ||
    ! nvme_device="$(stat -c '%d' /srv/nvme-data)" ||
    [[ ! "$nvme_device" =~ ^[0-9]+$ || "$docker_device" != "$nvme_device" ]] ||
    ! docker_available_bytes="$(release_available_bytes "$docker_root")"; then
    docker_available_bytes=unknown
    capacity_blockers+=(docker_disk_capacity_unknown)
  elif ((docker_available_bytes < data_minimum)); then
    capacity_blockers+=(docker_disk_capacity_low)
  fi
}

# Standalone release scripts recheck under the operation lock before loading
# images or switching data. Their fixed limits must match the target registry.
verify_release_capacity() {
  read_release_capacity "$1" 10737418240 "$2"
  if ((${#capacity_blockers[@]})); then
    printf 'capacity check failed: %s\n' "${capacity_blockers[*]}" >&2
    return 1
  fi
}
