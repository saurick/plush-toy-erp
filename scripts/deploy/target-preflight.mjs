import { readFileSync } from "node:fs";
import process from "node:process";
import { spawn, spawnSync } from "node:child_process";

import { getDeploymentTarget } from "./deployment-targets.mjs";
import { resolveTargetReadOnlyExecution, targetCapacityReport } from "./target-readonly-execution.mjs";
import { isMainModule } from "../lib/cli.mjs";

export const TARGET_PREFLIGHT_CONTRACT = "plush.target-preflight/v1";
export const REMOTE_TARGET_PREFLIGHT_CONTRACT =
  "plush.remote-target-preflight/v1";
export const ACTIVE_DATASET_VERSION_NOT_APPLICABLE = "not_applicable";
// Includes filesystem inventory under backup I/O; database statements retain
// their own shorter deadline and every check must still complete.
export const TARGET_PREFLIGHT_TIMEOUT_MS = 60_000;

const SHA_PATTERN = /^[0-9a-f]{40}$/u;
const SHA256_PATTERN = /^[0-9a-f]{64}$/u;
const SAFE_TEXT_PATTERN = /^[A-Za-z0-9._-]+$/u;
const BLOCKER_PATTERN = /^[a-z][a-z0-9_]{2,63}$/u;
const REPORT_KEYS = Object.freeze([
  "SCHEMA_VERSION",
  "STATUS",
  "TARGET",
  "HOSTNAME",
  "USER",
  "SYSTEM_AVAILABLE_BYTES",
  "DOCKER_AVAILABLE_BYTES",
  "ROOT_AVAILABLE_BYTES",
  "MINIMUM_AVAILABLE_BYTES",
  "CAPACITY_STATUS",
  "ENV_STATUS",
  "RESOURCE_IDENTITY_STATUS",
  "COMPOSE_STATUS",
  "DATABASE_STATUS",
  "DATABASE_NAME",
  "MIGRATION_VERSION",
  "ACTIVE_CONFIG_STATE",
  "ACTIVE_CONFIG_REVISION",
  "ACTIVE_CONFIG_PRODUCT_VERSION",
  "ACTIVE_DATASET_VERSION",
  "DEBUG_ENV",
  "DEBUG_SEED_ENABLED",
  "DEBUG_SEED_ALLOWED",
  "DEBUG_CLEANUP_ENABLED",
  "DEBUG_CLEANUP_ALLOWED",
  "DEBUG_BUSINESS_CLEAR_ENABLED",
  "DEBUG_BUSINESS_CLEAR_ALLOWED",
  "SERVER_SHA",
  "WEB_SHA",
  "SERVER_HEALTH",
  "SERVER_READY",
  "WEB_HEALTH",
  "PUBLIC_ENTRY_STATUS",
  "PUBLIC_CONTAINER",
  "PUBLIC_SHA",
  "PUBLIC_HEALTH",
  "PUBLIC_PROVIDER",
  "MIGRATION_LOCK_STATUS",
  "BACKUP_TOOLING_STATUS",
  "ARCHIVE_TOOLING_STATUS",
  "LATEST_BACKUP_SHA256",
  "LATEST_BACKUP_SIZE_BYTES",
  "RELEASE_DIRECTORY_COUNT",
  "IDENTIFIED_RELEASE_COUNT",
  "PROTECTED_RELEASE_COUNT",
  "RETENTION_CANDIDATE_COUNT",
  "RETENTION_CANDIDATE_BYTES",
  "RETENTION_CANDIDATE_SHAS",
  "MANUAL_REVIEW_RELEASE_COUNT",
  "FORMAL_CACHE_COUNT",
  "OPERATION_DIRECTORY_COUNT",
  "RETAINED_OPERATION_COUNT",
  "STOPPED_PUBLIC_CONTAINER_COUNT",
  "RETENTION_MODE",
  "RETENTION_PROTECTION_STATUS",
  "ROLLBACK_RELEASE_SHAS",
  "CACHE_CANDIDATE_COUNT",
  "CACHE_CANDIDATE_BYTES",
  "STOPPED_PUBLIC_CONTAINER_CANDIDATE_COUNT",
  "BLOCKERS",
]);

// This script is streamed over an already-pinned SSH connection. It contains
// the complete target contract and accepts no remote path, project, database,
// endpoint or command input.
const REMOTE_TARGET_PREFLIGHT_SCRIPT_TEMPLATE = String.raw`#!/usr/bin/env bash
set -euo pipefail
umask 077

preflight_stage() { printf 'PLUSH_PREFLIGHT_STAGE=%s\n' "$1" >&2; }
preflight_stage identity

target_key=__TARGET_KEY__
expected_hostname=__EXPECTED_HOSTNAME__
expected_user=__EXPECTED_USER__
root=__ROOT__
current=__CURRENT__
releases=__RELEASES__
cache_roots=(__ROOT__/release-cache __ROOT__/release-cache-v2)
operations_root=__OPERATION_ROOT__
incoming_root=__ROOT__/incoming
runtime_env=__RUNTIME_ENV__
compose_dir=__CURRENT__/server/deploy/compose/prod
compose_base="$compose_dir/compose.yml"
compose_override="$compose_dir/__COMPOSE_OVERRIDE__"
project=__PROJECT__
database=__DATABASE__
trial_target=__TRIAL_TARGET__
migration_lock=__MIGRATION_LOCK__
postgres_bind=__POSTGRES_BIND__
postgres_port=__POSTGRES_PORT__
postgres_data_directory=__POSTGRES_DATA_DIRECTORY__
app_bind=__APP_BIND__
app_port=__APP_PORT__
web_bind=__WEB_BIND__
web_port=__WEB_PORT__
jaeger_bind=__JAEGER_BIND__
jaeger_6831_port=__JAEGER_6831_PORT__
jaeger_6832_port=__JAEGER_6832_PORT__
jaeger_ui_port=__JAEGER_UI_PORT__
jaeger_14268_port=__JAEGER_14268_PORT__
jaeger_14250_port=__JAEGER_14250_PORT__
jaeger_9411_port=__JAEGER_9411_PORT__
jaeger_otlp_grpc_port=__JAEGER_OTLP_GRPC_PORT__
jaeger_otlp_http_port=__JAEGER_OTLP_HTTP_PORT__
minimum_available_bytes=__MINIMUM_AVAILABLE_BYTES__
system_minimum_available_bytes=__SYSTEM_MINIMUM_AVAILABLE_BYTES__
public_endpoint=__PUBLIC_ENDPOINT__
public_network=__PUBLIC_NETWORK__
public_container_prefix=__PUBLIC_CONTAINER_PREFIX__
public_host_port=__PUBLIC_HOST_PORT__
server_endpoint=__SERVER_ENDPOINT__
web_endpoint=__WEB_ENDPOINT__
server_container="\${project}-server"
web_container="\${project}-web-desktop"
trial_atlas_bin=__ROOT__/tools/atlas/v1.3.0/atlas
trial_atlas_required_version=v1.3.0

status=passed
blockers=()
env_status=passed
resource_identity_status=passed
compose_status=passed
database_status=passed
migration_version=unknown
active_config_state=unknown
active_config_revision=unknown
active_config_product_version=unknown
active_dataset_version=unknown
debug_env=unknown
debug_seed_enabled=unknown
debug_seed_allowed=unknown
debug_cleanup_enabled=unknown
debug_cleanup_allowed=unknown
debug_business_clear_enabled=unknown
debug_business_clear_allowed=unknown
server_sha=unknown
web_sha=unknown
server_health=failed
server_ready=failed
web_health=failed
public_entry_status=blocked
public_container=unknown
public_sha=unknown
public_health=failed
public_provider=failed
migration_lock_status=free
backup_tooling_status=passed
archive_tooling_status=passed
latest_backup_sha256=none
latest_backup_size_bytes=0
release_directory_count=0
identified_release_count=0
protected_release_count=0
retention_candidate_count=0
retention_candidate_bytes=0
retention_candidate_shas=none
manual_review_release_count=0
formal_cache_count=0
operation_directory_count=0
retained_operation_count=0
stopped_public_container_count=0
retention_mode=preview_only
# Read-only preflight never creates or reuses a rollback point. Every promotion
# still requires a fresh pre-migration backup bound to that operation.

block() {
  status=blocked
  blockers+=("$1")
}

plain_directory() {
  [[ -d "$1" && ! -L "$1" ]]
}

plain_file() {
  [[ -f "$1" && ! -L "$1" ]]
}

env_value() {
  local wanted="$1"
  awk -v wanted="$wanted" '
    {
      line=$0
      sub(/\r$/, "", line)
      sub(/^[[:space:]]+/, "", line)
      sub(/[[:space:]]+$/, "", line)
      if (line == "" || line ~ /^#/) next
      sub(/^export[[:space:]]+/, "", line)
      separator=index(line, "=")
      if (separator <= 1) next
      key=substr(line, 1, separator - 1)
      sub(/^[[:space:]]+/, "", key)
      sub(/[[:space:]]+$/, "", key)
      if (key != wanted) next
      value=substr(line, separator + 1)
      sub(/^[[:space:]]+/, "", value)
      sub(/[[:space:]]+$/, "", value)
      print value
    }
  ' "$runtime_env"
}

actual_hostname="$(hostname)"
actual_user="$(id -un)"
[[ "$actual_hostname" == "$expected_hostname" ]] || block target_hostname_mismatch
[[ "$actual_user" == "$expected_user" ]] || block target_user_mismatch
if [[ ! -x /usr/bin/rsync ]] ||
  ! LC_ALL=C /usr/bin/rsync --version 2>/dev/null |
    sed -n '1p' | grep -Eq '^rsync[[:space:]]+version[[:space:]]+3\.'; then
  block target_rsync_unavailable
fi
if ! command -v zstd >/dev/null 2>&1 ||
  ! tar --help 2>/dev/null | grep -F -- '--zstd' >/dev/null; then
  archive_tooling_status=blocked
  block target_archive_tooling_unavailable
fi

for required_dir in "$root" "$current" "$releases" "$root/runtime" "$root/backups" "$root/run"; do
  plain_directory "$required_dir" || block target_directory_invalid
done
for required_file in "$runtime_env" "$compose_base" "$compose_override"; do
  plain_file "$required_file" || block target_file_invalid
done
if ! plain_file "$trial_atlas_bin" ||
  [[ ! -x "$trial_atlas_bin" ]] ||
  [[ "$(stat -c '%u' "$trial_atlas_bin" 2>/dev/null || true)" != "$(id -u)" ]]; then
  block target_atlas_tooling_invalid
elif ! "$trial_atlas_bin" version 2>&1 |
  grep -E "(^|[[:space:]])$trial_atlas_required_version([[:space:]]|$)" >/dev/null; then
  block target_atlas_tooling_invalid
fi

__RELEASE_RUNTIME_IDENTITY_SCRIPT__
read_release_capacity "$root" "$system_minimum_available_bytes" "$minimum_available_bytes"
capacity_status=passed
for reason in "\${capacity_blockers[@]}"; do
  capacity_status=blocked
  block "target_$reason"
done

if plain_file "$runtime_env"; then
  env_uid="$(stat -c '%u' "$runtime_env")"
  env_mode="$(stat -c '%a' "$runtime_env")"
  if [[ "$env_uid" != "$(id -u)" || "$env_mode" != 600 ]]; then
    env_status=blocked
    block target_runtime_env_invalid
  fi
  [[ "$(env_value PROJECT_SLUG)" == "$project" ]] || {
    env_status=blocked
    block target_project_mismatch
  }
  [[ "$(env_value ERP_CUSTOMER_KEY)" == yoyoosun ]] || {
    env_status=blocked
    block target_customer_mismatch
  }
  runtime_trial_target="$(env_value ERP_CUSTOMER_TRIAL_TARGET)"
  runtime_trial_enabled="$(env_value ERP_ALLOW_CUSTOMER_TRIAL_CONFIG)"
  if [[ "$trial_target" == none ]]; then
    [[ -z "$runtime_trial_target" && "$runtime_trial_enabled" == 0 ]] || {
      env_status=blocked
      block target_trial_identity_mismatch
    }
  elif [[ "$runtime_trial_target" != "$trial_target" || "$runtime_trial_enabled" != 1 ]]; then
    env_status=blocked
    block target_trial_identity_mismatch
  fi
  [[ "$(env_value POSTGRES_DB)" == "$database" ]] || {
    env_status=blocked
    database_status=blocked
    block target_database_mismatch
  }
  resource_identity_mismatch=0
  [[ "$(env_value POSTGRES_BIND_ADDR)" == "$postgres_bind" ]] || resource_identity_mismatch=1
  [[ "$(env_value POSTGRES_PORT)" == "$postgres_port" ]] || resource_identity_mismatch=1
  [[ "$(env_value POSTGRES_DATA_DIR)" == "$postgres_data_directory" ]] || resource_identity_mismatch=1
  [[ "$(env_value APP_HTTP_BIND_ADDR)" == "$app_bind" ]] || resource_identity_mismatch=1
  [[ "$(env_value APP_HTTP_PORT)" == "$app_port" ]] || resource_identity_mismatch=1
  [[ "$(env_value WEB_DESKTOP_BIND_ADDR)" == "$web_bind" ]] || resource_identity_mismatch=1
  [[ "$(env_value WEB_DESKTOP_PORT)" == "$web_port" ]] || resource_identity_mismatch=1
  [[ "$(env_value JAEGER_BIND_ADDR)" == "$jaeger_bind" ]] || resource_identity_mismatch=1
  [[ "$(env_value JAEGER_6831_PORT)" == "$jaeger_6831_port" ]] || resource_identity_mismatch=1
  [[ "$(env_value JAEGER_6832_PORT)" == "$jaeger_6832_port" ]] || resource_identity_mismatch=1
  [[ "$(env_value JAEGER_UI_PORT)" == "$jaeger_ui_port" ]] || resource_identity_mismatch=1
  [[ "$(env_value JAEGER_14268_PORT)" == "$jaeger_14268_port" ]] || resource_identity_mismatch=1
  [[ "$(env_value JAEGER_14250_PORT)" == "$jaeger_14250_port" ]] || resource_identity_mismatch=1
  [[ "$(env_value JAEGER_9411_PORT)" == "$jaeger_9411_port" ]] || resource_identity_mismatch=1
  [[ "$(env_value JAEGER_OTLP_GRPC_PORT)" == "$jaeger_otlp_grpc_port" ]] || resource_identity_mismatch=1
  [[ "$(env_value JAEGER_OTLP_HTTP_PORT)" == "$jaeger_otlp_http_port" ]] || resource_identity_mismatch=1
  if (( resource_identity_mismatch != 0 )); then
    env_status=blocked
    resource_identity_status=blocked
    block target_runtime_resource_mismatch
  fi
  if ! plain_directory "$postgres_data_directory"; then
    resource_identity_status=blocked
    block target_postgres_data_directory_invalid
  fi
  debug_env="$(env_value ERP_DEBUG_ENV)"
  debug_seed_enabled="$(env_value ERP_DEBUG_SEED_ENABLED)"
  debug_cleanup_enabled="$(env_value ERP_DEBUG_CLEANUP_ENABLED)"
  debug_business_clear_enabled="$(env_value ERP_DEBUG_BUSINESS_CLEAR_ENABLED)"
  if [[ "$debug_env" == prod &&
    "$debug_seed_enabled" == false &&
    "$debug_cleanup_enabled" == false &&
    "$debug_business_clear_enabled" == false ]]; then
    debug_seed_allowed=false
    debug_cleanup_allowed=false
    debug_business_clear_allowed=false
  else
    env_status=blocked
    block target_debug_capabilities_unsafe
  fi
else
  env_status=blocked
  resource_identity_status=blocked
fi

preflight_stage configuration
clean_env=(
  env -i
  "HOME=$HOME"
  "USER=$actual_user"
  "LOGNAME=$actual_user"
  "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
)
compose=(
  docker compose
  -p "$project"
  --env-file "$runtime_env"
  -f "$compose_base"
  -f "$compose_override"
)

if [[ "$env_status" == passed ]] &&
  "\${clean_env[@]}" "\${compose[@]}" config --quiet >/dev/null 2>&1; then
  :
else
  compose_status=blocked
  block target_compose_config_invalid
fi

inspect_container() {
  local name="$1"
  local expected_service="$2"
  local identity
  identity="$(docker inspect "$name" --format '{{.State.Running}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}' 2>/dev/null || true)"
  [[ "$identity" == "true|$project|$expected_service" ]]
}

read_git_sha() {
  local name="$1"
  docker inspect "$name" --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null |
    sed -n 's/^GIT_SHA=//p' |
    head -n1
}

preflight_stage runtime
if inspect_container "$server_container" app-server; then
  server_sha="$(read_git_sha "$server_container")"
else
  compose_status=blocked
  block target_server_container_invalid
fi
if inspect_container "$web_container" web-desktop; then
  web_sha="$(read_git_sha "$web_container")"
else
  compose_status=blocked
  block target_web_container_invalid
fi
if [[ ! "$server_sha" =~ ^[0-9a-f]{40}$ || ! "$web_sha" =~ ^[0-9a-f]{40}$ || "$server_sha" != "$web_sha" ]]; then
  compose_status=blocked
  block target_runtime_sha_mismatch
fi

preflight_stage health
curl --fail --silent --show-error --max-time 5 "$server_endpoint/healthz" >/dev/null 2>&1 &&
  server_health=passed ||
  block target_server_health_failed
curl --fail --silent --show-error --max-time 5 "$server_endpoint/readyz" >/dev/null 2>&1 &&
  server_ready=passed ||
  block target_server_ready_failed
curl --fail --silent --show-error --max-time 5 "$web_endpoint/healthz" >/dev/null 2>&1 &&
  web_health=passed ||
  block target_web_health_failed

preflight_stage public_entry
public_containers="$(
  docker ps --format '{{.Names}}' 2>/dev/null |
    grep -E "^\${public_container_prefix}[0-9a-f]{8}$" || true
)"
public_container_count="$(printf '%s\n' "$public_containers" | sed '/^$/d' | wc -l | tr -d ' ')"
if [[ "$public_container_count" == 1 ]]; then
  public_container="$public_containers"
  public_sha="$(read_git_sha "$public_container")"
  if ! docker inspect "$public_container" \
    --format '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' 2>/dev/null |
    grep -Fxq "$public_network"; then
    block target_public_entry_network_mismatch
  fi
  if ! docker port "$public_container" 5175/tcp 2>/dev/null |
    grep -Fxq "0.0.0.0:$public_host_port"; then
    block target_public_entry_port_mismatch
  fi
  curl --fail --silent --show-error --max-time 5 \
    "http://127.0.0.1:$public_host_port/healthz" >/dev/null 2>&1 &&
    public_health=passed ||
    block target_public_entry_health_failed
  if curl -fsS --max-time 8 \
    -H 'Content-Type: application/json' \
    -d '{"jsonrpc":"2.0","id":"public-preflight","method":"capabilities","params":{}}' \
    "$public_endpoint/rpc/auth" | jq -se '
      length == 1 and (.[0] | .result.code == 0 and
        (.result.data.sms_login | .enabled == true and .mode == "provider" and .mock_delivery == false))
    ' >/dev/null; then
    public_provider=passed
  else
    block target_public_entry_provider_failed
  fi
  if [[ ! "$public_sha" =~ ^[0-9a-f]{40}$ ]]; then
    block target_public_entry_sha_invalid
  elif [[ "$public_sha" != "$server_sha" || "$public_sha" != "$web_sha" ]]; then
    block target_public_entry_sha_mismatch
  elif [[ "$public_health" == passed && "$public_provider" == passed ]]; then
    public_entry_status=pending
  fi
else
  block target_public_entry_container_invalid
fi

__TARGET_RELEASE_RETENTION_SCRIPT__
preflight_stage retention
preview_target_release_retention

preflight_stage database
if [[ -e "$migration_lock" ]]; then
  if command -v lslocks >/dev/null 2>&1 &&
    lslocks --noheadings --output PATH 2>/dev/null | grep -Fxq "$migration_lock"; then
    migration_lock_status=held
    block target_migration_lock_held
  fi
fi

postgres_cid="$(docker ps -q --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=postgres")"
if [[ -z "$postgres_cid" || "$(printf '%s\n' "$postgres_cid" | sed '/^$/d' | wc -l | tr -d ' ')" != 1 ]]; then
  database_status=blocked
  backup_tooling_status=blocked
  block target_postgres_container_invalid
elif ! docker exec "$postgres_cid" sh -c 'command -v pg_dump >/dev/null 2>&1'; then
  backup_tooling_status=blocked
  block target_backup_tooling_missing
else
  # One read-only statement observes migration and configuration together and
  # avoids starting five Docker/psql processes while backups share the disk.
  database_snapshot_ok=false
  database_snapshot_pattern='^[^|]*[|][^|]*[|][^|]*[|][^|]*[|][^|]*$'
  if database_snapshot="$(docker exec \
    -e PGCONNECT_TIMEOUT=5 \
    -e 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=10000' \
    "$postgres_cid" sh -c '
      psql -X --no-psqlrc -A -t -q -F "|" -v ON_ERROR_STOP=1 \
        -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"
    ' sh "SELECT
      COALESCE((SELECT version FROM atlas_schema_revisions.atlas_schema_revisions WHERE type = 2 ORDER BY executed_at DESC LIMIT 1), ''),
      COUNT(*), COALESCE(MAX(revision), ''), COALESCE(MAX(product_version), ''),
      COALESCE(MAX(jsonb_extract_path_text(compiled_snapshot, 'datasetVersion')), '')
      FROM customer_config_revisions WHERE customer_key = 'yoyoosun' AND status = 'active'" 2>/dev/null)" &&
    [[ "$database_snapshot" != *$'\n'* && "$database_snapshot" != *$'\r'* && "$database_snapshot" =~ $database_snapshot_pattern ]]; then
    IFS='|' read -r migration_version active_config_count active_config_revision active_config_product_version active_dataset_version <<<"$database_snapshot"
    database_snapshot_ok=true
  fi
  if [[ "$database_snapshot_ok" == true && "$migration_version" =~ ^20[0-9]{12}$ ]]; then
    :
  else
    migration_version=unknown
    database_status=blocked
    block target_migration_readback_failed
  fi
  if [[ "$database_snapshot_ok" == true && "$active_config_count" =~ ^[0-9]+$ ]]; then
    if [[ "$active_config_count" == 0 ]]; then
      active_config_state=absent
    elif [[ "$active_config_count" == 1 && "$active_config_revision" =~ ^[A-Za-z0-9._-]+$ && "$active_config_product_version" =~ ^[A-Za-z0-9._-]+$ ]]; then
      active_config_state=invalid
      if [[ "$trial_target" == none && -z "$active_dataset_version" ]]; then
        active_dataset_version=__ACTIVE_DATASET_VERSION_NOT_APPLICABLE__
        active_config_state=active
      elif [[ "$trial_target" != none && "$active_dataset_version" =~ ^[A-Za-z0-9._-]+$ ]]; then
        active_config_state=active
      fi
    else
      active_config_state=invalid
    fi
  else
    active_config_state=invalid
  fi
  if [[ "$active_config_state" != active ]]; then
    active_config_revision=unknown
    active_config_product_version=unknown
    active_dataset_version=unknown
    database_status=blocked
    block target_customer_config_readback_failed
  fi
fi

preflight_stage backup
if plain_directory "$root/backups"; then
  latest_backup="$(find "$root/backups" -maxdepth 1 -type f -name '*.dump' -size +0c -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -n1 | cut -d' ' -f2-)"
  if [[ -n "$latest_backup" && -f "$latest_backup" && ! -L "$latest_backup" ]]; then
    latest_backup_sha256="$(sha256sum "$latest_backup" | awk '{print $1}')"
    latest_backup_size_bytes="$(stat -c '%s' "$latest_backup")"
  fi
fi

if [[ "$public_entry_status" == pending ]]; then
  if verify_release_runtime_identity "$public_endpoint" "$database" "$server_sha" "$migration_version"; then
    public_entry_status=passed
  else
    public_entry_status=blocked
    block target_public_entry_runtime_mismatch
  fi
fi

preflight_stage report
# 只在升级执行前查互斥。例行轮换自身持有同一把锁，也会调用普通只读预检。
if [[ __CHECK_PROMOTION_LOCK__ == yes ]]; then
  promotion_lock="$root/run/promotion.lock"
  if [[ -e "$promotion_lock" || -L "$promotion_lock" ]]; then
    if ! plain_file "$promotion_lock"; then
      block target_promotion_lock_unavailable
    elif (flock -s -n -E 75 9) 9<"$promotion_lock"; then
      :
    elif [[ "$?" == 75 ]]; then
      block target_promotion_lock_held
    else
      block target_promotion_lock_unavailable
    fi
  fi
fi
blockers_csv=none
if (( \${#blockers[@]} > 0 )); then
  blockers_csv="$(printf '%s\n' "\${blockers[@]}" | sort -u | paste -sd, -)"
fi

printf '%s\n' \
  "SCHEMA_VERSION=plush.remote-target-preflight/v1" \
  "STATUS=$status" \
  "TARGET=$target_key" \
  "HOSTNAME=$actual_hostname" \
  "USER=$actual_user" \
  "SYSTEM_AVAILABLE_BYTES=$system_available_bytes" \
  "DOCKER_AVAILABLE_BYTES=$docker_available_bytes" \
  "ROOT_AVAILABLE_BYTES=$root_available_bytes" \
  "MINIMUM_AVAILABLE_BYTES=$minimum_available_bytes" \
  "CAPACITY_STATUS=$capacity_status" \
  "ENV_STATUS=$env_status" \
  "RESOURCE_IDENTITY_STATUS=$resource_identity_status" \
  "COMPOSE_STATUS=$compose_status" \
  "DATABASE_STATUS=$database_status" \
  "DATABASE_NAME=$database" \
  "MIGRATION_VERSION=$migration_version" \
  "ACTIVE_CONFIG_STATE=$active_config_state" \
  "ACTIVE_CONFIG_REVISION=$active_config_revision" \
  "ACTIVE_CONFIG_PRODUCT_VERSION=$active_config_product_version" \
  "ACTIVE_DATASET_VERSION=$active_dataset_version" \
  "DEBUG_ENV=$debug_env" \
  "DEBUG_SEED_ENABLED=$debug_seed_enabled" \
  "DEBUG_SEED_ALLOWED=$debug_seed_allowed" \
  "DEBUG_CLEANUP_ENABLED=$debug_cleanup_enabled" \
  "DEBUG_CLEANUP_ALLOWED=$debug_cleanup_allowed" \
  "DEBUG_BUSINESS_CLEAR_ENABLED=$debug_business_clear_enabled" \
  "DEBUG_BUSINESS_CLEAR_ALLOWED=$debug_business_clear_allowed" \
  "SERVER_SHA=$server_sha" \
  "WEB_SHA=$web_sha" \
  "SERVER_HEALTH=$server_health" \
  "SERVER_READY=$server_ready" \
  "WEB_HEALTH=$web_health" \
  "PUBLIC_ENTRY_STATUS=$public_entry_status" \
  "PUBLIC_CONTAINER=$public_container" \
  "PUBLIC_SHA=$public_sha" \
  "PUBLIC_HEALTH=$public_health" \
  "PUBLIC_PROVIDER=$public_provider" \
  "MIGRATION_LOCK_STATUS=$migration_lock_status" \
  "BACKUP_TOOLING_STATUS=$backup_tooling_status" \
  "ARCHIVE_TOOLING_STATUS=$archive_tooling_status" \
  "LATEST_BACKUP_SHA256=$latest_backup_sha256" \
  "LATEST_BACKUP_SIZE_BYTES=$latest_backup_size_bytes" \
  "RELEASE_DIRECTORY_COUNT=$release_directory_count" \
  "IDENTIFIED_RELEASE_COUNT=$identified_release_count" \
  "PROTECTED_RELEASE_COUNT=$protected_release_count" \
  "RETENTION_CANDIDATE_COUNT=$retention_candidate_count" \
  "RETENTION_CANDIDATE_BYTES=$retention_candidate_bytes" \
  "RETENTION_CANDIDATE_SHAS=$retention_candidate_shas" \
  "MANUAL_REVIEW_RELEASE_COUNT=$manual_review_release_count" \
  "FORMAL_CACHE_COUNT=$formal_cache_count" \
  "OPERATION_DIRECTORY_COUNT=$operation_directory_count" \
  "RETAINED_OPERATION_COUNT=$retained_operation_count" \
  "STOPPED_PUBLIC_CONTAINER_COUNT=$stopped_public_container_count" \
  "RETENTION_MODE=$retention_mode" \
  "RETENTION_PROTECTION_STATUS=$retention_protection_status" \
  "ROLLBACK_RELEASE_SHAS=$rollback_release_shas" \
  "CACHE_CANDIDATE_COUNT=$cache_candidate_count" \
  "CACHE_CANDIDATE_BYTES=$cache_candidate_bytes" \
  "STOPPED_PUBLIC_CONTAINER_CANDIDATE_COUNT=$stopped_public_container_candidate_count" \
  "BLOCKERS=$blockers_csv"
`.replaceAll("\\${", "${");

function assertTemplateValue(value, field) {
  const text = String(value || "");
  if (!text || /[\s'"`$\\]/u.test(text)) {
    throw new Error(`${field} is unsafe for the fixed remote template`);
  }
  return text;
}

export function buildRemoteTargetPreflightScript(target, { checkPromotionLock = false } = {}) {
  const replacements = {
    __TARGET_KEY__: target.key,
    __EXPECTED_HOSTNAME__: target.ssh.expectedHostname,
    __EXPECTED_USER__: target.ssh.user,
    __ROOT__: target.filesystem.root,
    __CURRENT__: target.filesystem.current,
    __RELEASES__: target.filesystem.releases,
    __OPERATION_ROOT__: target.filesystem.operationRoot,
    __RUNTIME_ENV__: target.filesystem.runtimeEnv,
    __COMPOSE_OVERRIDE__: target.compose.overrideFile,
    __PROJECT__: target.compose.projectName,
    __DATABASE__: target.database.name,
    __TRIAL_TARGET__: target.trialTarget,
    __ACTIVE_DATASET_VERSION_NOT_APPLICABLE__:
      ACTIVE_DATASET_VERSION_NOT_APPLICABLE,
    __MIGRATION_LOCK__: target.database.migrationLock,
    __CHECK_PROMOTION_LOCK__: checkPromotionLock ? "yes" : "no",
    __POSTGRES_BIND__: target.runtime.postgres.bindAddress,
    __POSTGRES_PORT__: target.runtime.postgres.hostPort,
    __POSTGRES_DATA_DIRECTORY__: target.runtime.postgres.dataDirectory,
    __APP_BIND__: target.runtime.app.bindAddress,
    __APP_PORT__: target.runtime.app.hostPort,
    __WEB_BIND__: target.runtime.web.bindAddress,
    __WEB_PORT__: target.runtime.web.hostPort,
    __JAEGER_BIND__: target.runtime.jaeger.bindAddress,
    __JAEGER_6831_PORT__: target.runtime.jaeger.ports.agentThriftCompact,
    __JAEGER_6832_PORT__: target.runtime.jaeger.ports.agentThriftBinary,
    __JAEGER_UI_PORT__: target.runtime.jaeger.ports.ui,
    __JAEGER_14268_PORT__: target.runtime.jaeger.ports.collectorHttp,
    __JAEGER_14250_PORT__: target.runtime.jaeger.ports.collectorGrpc,
    __JAEGER_9411_PORT__: target.runtime.jaeger.ports.zipkin,
    __JAEGER_OTLP_GRPC_PORT__: target.runtime.jaeger.ports.otlpGrpc,
    __JAEGER_OTLP_HTTP_PORT__: target.runtime.jaeger.ports.otlpHttp,
    __MINIMUM_AVAILABLE_BYTES__: target.capacity.minimumAvailableBytes,
    __SYSTEM_MINIMUM_AVAILABLE_BYTES__: target.capacity.systemMinimumAvailableBytes,
    __PUBLIC_ENDPOINT__: target.publicEntry.endpoint,
    __PUBLIC_NETWORK__: target.publicEntry.network,
    __PUBLIC_CONTAINER_PREFIX__: target.publicEntry.containerPrefix,
    __PUBLIC_HOST_PORT__: target.publicEntry.hostPort,
    __SERVER_ENDPOINT__: target.endpoints.server,
    __WEB_ENDPOINT__: target.endpoints.web,
  };
  let script = REMOTE_TARGET_PREFLIGHT_SCRIPT_TEMPLATE.replace(
    "__TARGET_RELEASE_RETENTION_SCRIPT__",
    () =>
      readFileSync(
        new URL("./target-release-retention.sh", import.meta.url),
        "utf8",
      ),
  );
  script = script.replace("__RELEASE_RUNTIME_IDENTITY_SCRIPT__", () =>
    readFileSync(new URL("./release-runtime-identity.sh", import.meta.url), "utf8"));
  for (const [placeholder, value] of Object.entries(replacements)) {
    script = script.replaceAll(
      placeholder,
      assertTemplateValue(value, placeholder),
    );
  }
  if (/__[A-Z0-9_]+__/u.test(script)) {
    throw new Error("remote target preflight template is incomplete");
  }
  return script;
}

export const REMOTE_TARGET_PREFLIGHT_SCRIPT = buildRemoteTargetPreflightScript(
  getDeploymentTarget("demo-133"),
);

function assertEnum(value, values, field) {
  if (!values.includes(value)) throw new Error(`${field} is invalid`);
  return value;
}

function parseSafeInteger(value, field) {
  if (!/^[0-9]+$/u.test(String(value || ""))) {
    throw new Error(`${field} is invalid`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`${field} is invalid`);
  }
  return parsed;
}

export function parseRemoteTargetPreflight(
  raw,
  target = getDeploymentTarget("demo-133"),
) {
  if (
    typeof raw !== "string" ||
    raw.length === 0 ||
    raw.length > 64 * 1024 ||
    raw.includes("\0")
  ) {
    throw new Error("remote target preflight output is invalid");
  }
  const values = {};
  for (const line of raw.trim().split(/\r?\n/u)) {
    const separator = line.indexOf("=");
    if (separator <= 0) {
      throw new Error("remote target preflight line is invalid");
    }
    const key = line.slice(0, separator);
    const value = line.slice(separator + 1);
    if (!REPORT_KEYS.includes(key) || Object.hasOwn(values, key)) {
      throw new Error("remote target preflight key is invalid or duplicated");
    }
    values[key] = value;
  }
  if (Object.keys(values).length !== REPORT_KEYS.length) {
    throw new Error("remote target preflight output is incomplete");
  }
  if (
    values.SCHEMA_VERSION !== REMOTE_TARGET_PREFLIGHT_CONTRACT ||
    values.TARGET !== target.key ||
    values.HOSTNAME !== target.ssh.expectedHostname ||
    values.USER !== target.ssh.user ||
    values.DATABASE_NAME !== target.database.name
  ) {
    throw new Error("remote target identity does not match the fixed contract");
  }
  const status = assertEnum(values.STATUS, ["passed", "blocked"], "status");
  const checkStatus = (field) =>
    assertEnum(values[field], ["passed", "blocked"], field);
  const healthStatus = (field) =>
    assertEnum(values[field], ["passed", "failed"], field);
  const sha = (value, field) => {
    if (value !== "unknown" && !SHA_PATTERN.test(value)) {
      throw new Error(`${field} is invalid`);
    }
    return value;
  };
  const safeIdentity = (value, field) => {
    if (value !== "unknown" && !SAFE_TEXT_PATTERN.test(value)) {
      throw new Error(`${field} is invalid`);
    }
    return value;
  };
  const strictFalse = (value, field) => {
    if (value !== "false") throw new Error(`${field} must be false`);
    return false;
  };
  const envStatus = checkStatus("ENV_STATUS");
  const debugValues = [
    values.DEBUG_ENV,
    values.DEBUG_SEED_ENABLED,
    values.DEBUG_SEED_ALLOWED,
    values.DEBUG_CLEANUP_ENABLED,
    values.DEBUG_CLEANUP_ALLOWED,
    values.DEBUG_BUSINESS_CLEAR_ENABLED,
    values.DEBUG_BUSINESS_CLEAR_ALLOWED,
  ];
  const debugUnobserved = debugValues.every((value) => value === "unknown");
  if (debugUnobserved && envStatus !== "blocked") {
    throw new Error("unobserved debug capabilities require blocked env");
  }
  const debug = debugUnobserved
    ? {
        environment: "unknown",
        seedEnabled: "unknown",
        seedAllowed: "unknown",
        cleanupEnabled: "unknown",
        cleanupAllowed: "unknown",
        businessDataClearEnabled: "unknown",
        businessDataClearAllowed: "unknown",
      }
    : {
        environment: assertEnum(values.DEBUG_ENV, ["prod"], "debug env"),
        seedEnabled: strictFalse(
          values.DEBUG_SEED_ENABLED,
          "debug seed enabled",
        ),
        seedAllowed: strictFalse(
          values.DEBUG_SEED_ALLOWED,
          "debug seed allowed",
        ),
        cleanupEnabled: strictFalse(
          values.DEBUG_CLEANUP_ENABLED,
          "debug cleanup enabled",
        ),
        cleanupAllowed: strictFalse(
          values.DEBUG_CLEANUP_ALLOWED,
          "debug cleanup allowed",
        ),
        businessDataClearEnabled: strictFalse(
          values.DEBUG_BUSINESS_CLEAR_ENABLED,
          "debug business clear enabled",
        ),
        businessDataClearAllowed: strictFalse(
          values.DEBUG_BUSINESS_CLEAR_ALLOWED,
          "debug business clear allowed",
        ),
      };
  const migrationVersion = values.MIGRATION_VERSION;
  if (
    migrationVersion !== "unknown" &&
    !/^20[0-9]{12}$/u.test(migrationVersion)
  ) {
    throw new Error("migration version is invalid");
  }
  const customerConfigState = assertEnum(
    values.ACTIVE_CONFIG_STATE,
    ["active", "absent", "invalid", "unknown"],
    "active customer config state",
  );
  const blockers =
    values.BLOCKERS === "none"
      ? []
      : values.BLOCKERS.split(",").map((value) => {
          if (!BLOCKER_PATTERN.test(value)) {
            throw new Error("remote target blocker code is invalid");
          }
          return value;
        });
  if (
    (status === "passed" && blockers.length !== 0) ||
    (status === "blocked" && blockers.length === 0) ||
    new Set(blockers).size !== blockers.length
  ) {
    throw new Error("remote target blocker/status contract is inconsistent");
  }
  const latestBackupSha256 = values.LATEST_BACKUP_SHA256;
  if (
    latestBackupSha256 !== "none" &&
    !SHA256_PATTERN.test(latestBackupSha256)
  ) {
    throw new Error("latest backup SHA-256 is invalid");
  }
  const retentionCandidateCount = parseSafeInteger(
    values.RETENTION_CANDIDATE_COUNT,
    "retention candidate count",
  );
  const retentionCandidateShas =
    values.RETENTION_CANDIDATE_SHAS === "none"
      ? []
      : values.RETENTION_CANDIDATE_SHAS.split(",");
  if (
    retentionCandidateShas.some((value) => !SHA_PATTERN.test(value)) ||
    new Set(retentionCandidateShas).size !== retentionCandidateShas.length ||
    retentionCandidateShas.length !== retentionCandidateCount
  ) {
    throw new Error("retention candidate identity is invalid");
  }
  const rollbackReleaseShas =
    values.ROLLBACK_RELEASE_SHAS === "none"
      ? []
      : values.ROLLBACK_RELEASE_SHAS.split(",");
  if (
    rollbackReleaseShas.length > 2 ||
    rollbackReleaseShas.some(
      (value) =>
        !SHA_PATTERN.test(value) || retentionCandidateShas.includes(value),
    ) ||
    new Set(rollbackReleaseShas).size !== rollbackReleaseShas.length
  ) {
    throw new Error("retention rollback identity is invalid");
  }
  const report = {
    schemaVersion: REMOTE_TARGET_PREFLIGHT_CONTRACT,
    status,
    target: values.TARGET,
    host: {
      hostname: values.HOSTNAME,
      user: values.USER,
    },
    capacity: targetCapacityReport(values, target, blockers, "target_"),
    runtime: {
      env: envStatus,
      resourceIdentity: checkStatus("RESOURCE_IDENTITY_STATUS"),
      compose: checkStatus("COMPOSE_STATUS"),
      database: checkStatus("DATABASE_STATUS"),
      databaseName: values.DATABASE_NAME,
      migrationVersion,
      customerConfigState,
      activeCustomerConfig: {
        revision: safeIdentity(
          values.ACTIVE_CONFIG_REVISION,
          "active customer config revision",
        ),
        productVersion: safeIdentity(
          values.ACTIVE_CONFIG_PRODUCT_VERSION,
          "active customer config product version",
        ),
        datasetVersion: safeIdentity(
          values.ACTIVE_DATASET_VERSION,
          "active dataset version",
        ),
      },
      debug,
      serverSha: sha(values.SERVER_SHA, "server SHA"),
      webSha: sha(values.WEB_SHA, "web SHA"),
      serverHealth: healthStatus("SERVER_HEALTH"),
      serverReady: healthStatus("SERVER_READY"),
      webHealth: healthStatus("WEB_HEALTH"),
    },
    publicEntry: {
      status: checkStatus("PUBLIC_ENTRY_STATUS"),
      container:
        values.PUBLIC_CONTAINER === "unknown"
          ? "unknown"
          : values.PUBLIC_CONTAINER,
      gitSha: sha(values.PUBLIC_SHA, "public entry SHA"),
      health: healthStatus("PUBLIC_HEALTH"),
      provider: healthStatus("PUBLIC_PROVIDER"),
      endpoint: target.publicEntry.endpoint,
    },
    locks: {
      migration: assertEnum(
        values.MIGRATION_LOCK_STATUS,
        ["free", "held"],
        "migration lock",
      ),
    },
    backup: {
      tooling: checkStatus("BACKUP_TOOLING_STATUS"),
      latestSha256: latestBackupSha256,
      latestSizeBytes: parseSafeInteger(
        values.LATEST_BACKUP_SIZE_BYTES,
        "latest backup size",
      ),
      freshBackupRequiredForPromotion: true,
    },
    archiveTooling: {
      status: checkStatus("ARCHIVE_TOOLING_STATUS"),
      zstdRequired: true,
    },
    retention: {
      protectionStatus: assertEnum(
        values.RETENTION_PROTECTION_STATUS,
        ["complete", "manual_review"],
        "retention protection status",
      ),
      rollbackReleaseShas,
      mode: assertEnum(
        values.RETENTION_MODE,
        ["preview_only"],
        "retention mode",
      ),
      releaseDirectoryCount: parseSafeInteger(
        values.RELEASE_DIRECTORY_COUNT,
        "release directory count",
      ),
      identifiedReleaseCount: parseSafeInteger(
        values.IDENTIFIED_RELEASE_COUNT,
        "identified release count",
      ),
      protectedReleaseCount: parseSafeInteger(
        values.PROTECTED_RELEASE_COUNT,
        "protected release count",
      ),
      candidateCount: retentionCandidateCount,
      candidateBytes: parseSafeInteger(
        values.RETENTION_CANDIDATE_BYTES,
        "retention candidate bytes",
      ),
      candidateShas: retentionCandidateShas,
      manualReviewReleaseCount: parseSafeInteger(
        values.MANUAL_REVIEW_RELEASE_COUNT,
        "manual review release count",
      ),
      formalCacheCount: parseSafeInteger(
        values.FORMAL_CACHE_COUNT,
        "formal cache count",
      ),
      cacheCandidateCount: parseSafeInteger(
        values.CACHE_CANDIDATE_COUNT,
        "cache candidate count",
      ),
      cacheCandidateBytes: parseSafeInteger(
        values.CACHE_CANDIDATE_BYTES,
        "cache candidate bytes",
      ),
      stoppedPublicContainerCandidateCount: parseSafeInteger(
        values.STOPPED_PUBLIC_CONTAINER_CANDIDATE_COUNT,
        "stopped container candidate count",
      ),
      operationDirectoryCount: parseSafeInteger(
        values.OPERATION_DIRECTORY_COUNT,
        "operation directory count",
      ),
      retainedOperationCount: parseSafeInteger(
        values.RETAINED_OPERATION_COUNT,
        "retained operation count",
      ),
      stoppedPublicContainerCount: parseSafeInteger(
        values.STOPPED_PUBLIC_CONTAINER_COUNT,
        "stopped public container count",
      ),
      deletionPerformed: false,
      candidateStillRequiresManualReadback: true,
    },
    blockers,
    redaction: {
      containsSecrets: false,
      containsCredentials: false,
      containsAbsolutePaths: false,
      containsRawEnvironmentValues: false,
    },
  };
  const activeCustomerConfig = report.runtime.activeCustomerConfig;
  const activeCustomerConfigMatchesTarget =
    report.runtime.customerConfigState === "active"
      ? activeCustomerConfig.revision !== "unknown" &&
        activeCustomerConfig.productVersion !== "unknown" &&
        (target.trialTarget === "none"
          ? activeCustomerConfig.datasetVersion ===
            ACTIVE_DATASET_VERSION_NOT_APPLICABLE
          : activeCustomerConfig.datasetVersion !== "unknown" &&
            activeCustomerConfig.datasetVersion !==
              ACTIVE_DATASET_VERSION_NOT_APPLICABLE)
      : Object.values(activeCustomerConfig).every(
          (value) => value === "unknown",
        );
  if (
    !activeCustomerConfigMatchesTarget ||
    (["absent", "invalid"].includes(report.runtime.customerConfigState) &&
      (report.runtime.database !== "blocked" ||
        !report.blockers.includes("target_customer_config_readback_failed"))) ||
    (report.runtime.customerConfigState === "unknown" &&
      report.runtime.database === "passed") ||
    report.retention.identifiedReleaseCount >
      report.retention.releaseDirectoryCount ||
    report.retention.protectedReleaseCount >
      report.retention.identifiedReleaseCount ||
    report.retention.candidateCount + report.retention.protectedReleaseCount !==
      report.retention.identifiedReleaseCount ||
    report.retention.identifiedReleaseCount +
      report.retention.manualReviewReleaseCount !==
      report.retention.releaseDirectoryCount ||
    report.retention.cacheCandidateCount > report.retention.formalCacheCount ||
    report.retention.stoppedPublicContainerCandidateCount >
      report.retention.stoppedPublicContainerCount ||
    (report.retention.protectionStatus === "manual_review" &&
      (report.retention.candidateCount !== 0 ||
        report.retention.candidateBytes !== 0 ||
        report.retention.cacheCandidateCount !== 0 ||
        report.retention.cacheCandidateBytes !== 0 ||
        report.retention.stoppedPublicContainerCandidateCount !== 0)) ||
    (report.publicEntry.container !== "unknown" &&
      !new RegExp(
        `^${target.publicEntry.containerPrefix.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}[0-9a-f]{8}$`,
        "u",
      ).test(report.publicEntry.container)) ||
    (report.status === "passed" &&
      (!SHA_PATTERN.test(report.runtime.serverSha) ||
        report.runtime.serverSha !== report.runtime.webSha ||
        report.runtime.migrationVersion === "unknown" ||
        report.runtime.customerConfigState !== "active" ||
        report.publicEntry.status !== "passed" ||
        report.publicEntry.gitSha !== report.runtime.serverSha))
  ) {
    throw new Error("remote target report contradicts the fixed contract");
  }
  return report;
}

function publicTargetPreflight(target, remote, now) {
  return {
    schemaVersion: TARGET_PREFLIGHT_CONTRACT,
    generatedAt: now,
    status: remote.status,
    target: target.key,
    purpose: target.purpose,
    customer: target.customer,
    trialTarget: target.trialTarget,
    remote,
    blockers: remote.blockers,
    nextAction:
      remote.status === "passed"
        ? "prepare a fresh backup, immutable promotion and public entry cutover"
        : "resolve blockers and rerun this read-only preflight",
    notProven: [
      "fresh pre-migration backup for a new release",
      "new release migration plan/apply/readback",
      "new release promotion and smoke",
      "new release public entry cutover and asset readback",
      "rollback rehearsal",
      "customer UAT and sign-off",
    ],
    redaction: {
      containsSecrets: false,
      containsCredentials: false,
      containsSshTarget: false,
      containsAbsolutePaths: false,
    },
  };
}

export function runTargetPreflight(
  targetKey,
  {
    runCommand = spawnSync,
    checkPromotionLock = false,
    timeoutMs = TARGET_PREFLIGHT_TIMEOUT_MS,
    now = new Date().toISOString(),
    localIdentity,
  } = {},
) {
  const execution = resolveTargetReadOnlyExecution(targetKey, {
    localIdentity,
  });
  const { target } = execution;
  const result = runCommand(execution.command, execution.args, {
    input: buildRemoteTargetPreflightScript(target, { checkPromotionLock }),
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 1024 * 1024,
    env: process.env,
  });
  if (result.error) {
    throw new Error(
      `target preflight ${execution.transport} could not start: ${result.error.message}`,
    );
  }
  if (result.status !== 0) {
    throw new Error(
      `target preflight ${execution.transport} failed with exit ${String(result.status)}`,
    );
  }
  const remote = parseRemoteTargetPreflight(
    String(result.stdout || ""),
    target,
  );
  return publicTargetPreflight(target, remote, now);
}

const PREFLIGHT_STAGES = new Set([
  "identity", "configuration", "runtime", "health", "public_entry",
  "retention", "database", "backup", "report",
]);

export async function runTargetPreflightAsync(
  targetKey,
  {
    spawnCommand = spawn,
    timeoutMs = TARGET_PREFLIGHT_TIMEOUT_MS,
    now = new Date().toISOString(),
    localIdentity,
  } = {},
) {
  const execution = resolveTargetReadOnlyExecution(targetKey, { localIdentity });
  const { target } = execution;
  const started = Date.now();
  let stage = "identity";
  const failure = (code, message, exitCode = null) => {
    const error = new Error(message);
    error.preflightDiagnostic = {
      code, stage, elapsedMs: Date.now() - started, exitCode,
      transport: execution.transport === "SSH" ? "ssh" : "local",
    };
    return error;
  };
  let child;
  try {
    child = spawnCommand(execution.command, execution.args, {
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });
  } catch {
    throw failure("target_preflight_start_failed", "target preflight could not start");
  }
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderrLine = "";
    let outputBytes = 0;
    let settled = false;
    let timer;
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      callback();
    };
    const stop = () => {
      if (settled) return;
      // A timed-out local shell must not leave docker/psql/retention children
      // running behind the next refresh. This group belongs only to this probe.
      if (process.platform !== "win32" && Number.isSafeInteger(child.pid)) {
        try { process.kill(-child.pid, "SIGTERM"); return; } catch {}
      }
      child.kill("SIGTERM");
    };
    const count = (chunk) => {
      if (settled) return false;
      outputBytes += chunk.length;
      if (outputBytes <= 1024 * 1024) return true;
      stop();
      finish(() => reject(failure("target_preflight_output_limit", "target preflight output is too large")));
      return false;
    };
    child.stdout.on("data", (chunk) => {
      if (count(chunk)) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      if (!count(chunk)) return;
      const lines = (stderrLine + chunk.toString("utf8")).split("\n");
      stderrLine = lines.pop().slice(-128);
      for (const line of lines) {
        const value = line.match(/^PLUSH_PREFLIGHT_STAGE=([a-z_]+)$/u)?.[1];
        if (PREFLIGHT_STAGES.has(value)) stage = value;
      }
    });
    child.on("error", () => {
      stop();
      finish(() => reject(failure("target_preflight_start_failed", "target preflight could not start")));
    });
    child.on("close", (code) => {
      finish(() => {
        if (code !== 0) {
          reject(failure("target_preflight_process_failed", `target preflight ${execution.transport} failed with exit ${String(code)}`,
            Number.isInteger(code) ? code : null));
          return;
        }
        try {
          resolve(publicTargetPreflight(target, parseRemoteTargetPreflight(stdout, target), now));
        } catch {
          reject(failure("target_preflight_invalid_report", "target preflight report is invalid"));
        }
      });
    });
    child.stdin.on("error", () => {
      stop();
      finish(() => reject(failure("target_preflight_input_failed", "target preflight input failed")));
    });
    timer = setTimeout(() => {
      stop();
      finish(() => reject(failure("target_preflight_timeout", `target preflight ${execution.transport} timed out`)));
    }, timeoutMs);
    child.stdin.end(buildRemoteTargetPreflightScript(target));
  });
}

function parseArgs(argv) {
  const options = { target: "", json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--json") {
      options.json = true;
      continue;
    }
    if (token === "--help" || token === "-h") {
      options.help = true;
      continue;
    }
    if (token === "--target") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("--target requires a value");
      }
      options.target = value;
      index += 1;
      continue;
    }
    throw new Error(`unsupported argument: ${token}`);
  }
  if (!options.help && !options.target) throw new Error("--target is required");
  return options;
}

if (isMainModule(import.meta.url)) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log(`Usage:
  node scripts/deploy/target-preflight.mjs --target <demo-133|customer-test-133|production-133> [--json]

Runs read-only checks through the fixed target registry. The CLI accepts no SSH
host, path, project, database, endpoint or command parameter.`);
      process.exit(0);
    }
    const report = runTargetPreflight(options.target);
    console.log(
      options.json
        ? JSON.stringify(report, null, 2)
        : `target preflight ${report.status}: ${report.target} blockers=${report.blockers.join(",") || "none"}` +
          (report.remote.capacity.system.status === "warning" ? " warning=system_disk_below_15_GiB" : ""),
    );
    process.exit(report.status === "passed" ? 0 : 2);
  } catch (error) {
    console.error(`[target-preflight] ${error.message}`);
    process.exit(1);
  }
}
