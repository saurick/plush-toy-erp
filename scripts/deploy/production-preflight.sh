#!/usr/bin/env bash
set -euo pipefail
umask 077

print_help() {
  cat <<'USAGE'
用法:
  bash scripts/deploy/production-preflight.sh --profile base-release --deployment-target demo-133 --env-file <path>
  bash scripts/deploy/production-preflight.sh --profile base-release --env-file server/deploy/compose/prod/.env --runtime
  bash scripts/deploy/production-preflight.sh --profile customer-trial-acceptance --env-file server/deploy/compose/prod/.env --out deployments/yoyoosun/evidence/releases/<YYYY-MM-DD>/production-preflight-report.json
  bash scripts/deploy/production-preflight.sh --example

作用:
  生产发布前门禁。默认检查生产 .env、Compose、migration 脚本和低配部署边界；
  --runtime 会额外检查当前 Compose 服务和 /healthz /readyz。

参数:
  --env-file <path>      生产运行时 env 文件；该模式阻断 placeholder
  --expected-customer <key> 依据受控快照核对客户身份
  --compose-dir <path>   Compose 目录，默认 server/deploy/compose/prod
  --deployment-target <demo-133|customer-test-133|production-133>
                         登记的非生产部署目标；admin 不是部署环境
  --profile <base-release|customer-trial-acceptance>
                         默认 base-release；验收档才检查 SMS、PDF 与 Chromium 运行能力
  --compose-override <path>
                         登记目标必须使用的受控 Compose project override
  --runtime              额外检查容器运行状态和健康检查
  --expected-release <40sha>
                         runtime 期望的不可变 Git release；登记目标必须显式传入
  --example [样例文件]   只检查 .env.example 结构，允许 placeholder，不能当生产放行
  --skip-compose-config  仅 example / 非 runtime 诊断可跳过 Compose config；登记目标与 --runtime 禁止跳过
  --out <path>           成功后原子写入脱敏 JSON 回执；父目录必须已存在
USAGE
}

fail() {
  echo "[production-preflight] ERROR: $*" >&2
  exit 1
}

warn() {
  echo "[production-preflight] WARN: $*" >&2
}

ok() {
  echo "[production-preflight] ok: $*"
}

sha256_input() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum | awk '{print $1}'
    return
  fi
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 | awk '{print $1}'
    return
  fi
  fail "缺少 sha256sum / shasum，无法执行 SHA-256 完整性校验"
}

sha256_file() {
  sha256_input <"$1"
}

utf8_codepoint_count() {
  local value="$1"
  local utf32_bytes
  command -v iconv >/dev/null 2>&1 || fail "缺少 iconv，无法按 UTF-8 字符校验管理员密码"
  if ! utf32_bytes="$(printf "%s" "$value" | iconv -f UTF-8 -t UTF-32LE 2>/dev/null | wc -c | tr -d '[:space:]')"; then
    fail "APP_ADMIN_PASSWORD 必须是有效 UTF-8"
  fi
  [[ "$utf32_bytes" =~ ^[0-9]+$ && $((utf32_bytes % 4)) -eq 0 ]] || fail "APP_ADMIN_PASSWORD UTF-8 字符计数失败"
  printf "%s" "$((utf32_bytes / 4))"
}

byte_count() {
  LC_ALL=C printf "%s" "$1" | wc -c | tr -d '[:space:]'
}

trim() {
  local value="$1"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  value="${value%\"}"
  value="${value#\"}"
  value="${value%\'}"
  value="${value#\'}"
  printf "%s" "$value"
}

validate_absolute_path_without_aliases() {
  local label="$1"
  local path="$2"
  local remaining=""
  local component=""
  local current=""

  [[ "$path" == /* ]] || fail "$label 必须是绝对路径"
  [[ "$path" != "/" && "$path" != */ ]] || fail "$label 必须指向专用路径"
  case "$path" in
  *//* | */./* | */../* | */. | */..)
    fail "$label 不得包含重复分隔符或 . / .. 路径段"
    ;;
  esac

  # macOS 本机只能静态审查 133 的 /root/deploy 合同；本机没有目标机的该目录，
  # 不能据此判断目标机存储。在 133/Linux 执行时仍会逐段检查所有已存在的父路径。
  if [[ "$(uname -s)" == "Darwin" && "$path" == /root/deploy/plush-toy-erp-*/* && ! -e /root/deploy ]]; then
    return
  fi

  remaining="${path#/}"
  while [[ -n "$remaining" ]]; do
    if [[ "$remaining" == */* ]]; then
      component="${remaining%%/*}"
      remaining="${remaining#*/}"
    else
      component="$remaining"
      remaining=""
    fi
    current="$current/$component"
    [[ ! -L "$current" ]] || fail "$label 不得经过符号链接: $current"
    [[ -e "$current" ]] || break
  done
}

path_owner_uid() {
  local path="$1"
  local owner_uid=""
  owner_uid="$(stat -c '%u' "$path" 2>/dev/null || true)"
  if [[ -z "$owner_uid" ]]; then
    owner_uid="$(stat -f '%u' "$path" 2>/dev/null || true)"
  fi
  [[ -n "$owner_uid" ]] || fail "无法读取文件所有者"
  printf '%s' "$owner_uid"
}

path_mode() {
  local path="$1"
  local mode_value=""
  mode_value="$(stat -c '%a' "$path" 2>/dev/null || true)"
  if [[ -z "$mode_value" ]]; then
    mode_value="$(stat -f '%Lp' "$path" 2>/dev/null || true)"
  fi
  [[ -n "$mode_value" ]] || fail "无法读取文件权限"
  printf '%s' "$mode_value"
}

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
root_dir="$(git -C "$script_dir" rev-parse --show-toplevel 2>/dev/null || true)"
if [[ -z "$root_dir" ]]; then
  root_dir="$(cd "$script_dir/../.." && pwd -P)"
fi
compose_dir="server/deploy/compose/prod"
compose_override=""
env_file=""
expected_customer=""
mode="runtime-env"
runtime_check=0
skip_compose_config=0
out_file=""
expected_release=""
deployment_target=""
profile="base-release"
registered_target_mode=0
target_project=""
target_database=""
target_data_dir=""
target_lock_file=""
target_override_name=""
target_trial_enabled=""
target_trial_target=""
env_source_file=""
env_source_owner_uid=""
env_source_mode=""
env_source_sha256=""
env_snapshot=""
runtime_contract_file="$root_dir/deployments/yoyoosun/env/runtime.contract.json"
expected_auth_sms_mode=""
env_required_keys_checked=0
production_boundaries_checked=0
compose_and_migration_checked=0
compose_runtime_services_checked=0
runtime_health_ready_checked=0
sms_provider_runtime_checked=0
pdf_runtime_checked=0
chromium_runtime_checked=0

while [[ $# -gt 0 ]]; do
  case "$1" in
  --env-file)
    [[ "$mode" != example && -z "$env_file" ]] || fail "--env-file 与 --example 不能同时使用或重复指定"
    [[ -n "${2:-}" && "$2" != -* ]] || fail "--env-file 必须提供文件路径"
    env_file="${2:-}"
    shift 2
    ;;
  --expected-customer)
    [[ -z "$expected_customer" && "${2:-}" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || fail "预期客户标识无效或重复"
    expected_customer="$2"
    shift 2
    ;;
  --compose-dir)
    compose_dir="${2:-}"
    shift 2
    ;;
  --compose-override)
    compose_override="${2:-}"
    shift 2
    ;;
  --deployment-target)
    deployment_target="${2:-}"
    shift 2
    ;;
  --profile)
    profile="${2:-}"
    shift 2
    ;;
  --runtime)
    runtime_check=1
    shift
    ;;
  --expected-release)
    expected_release="${2:-}"
    shift 2
    ;;
  --example)
    [[ "$mode" != example && -z "$env_file" ]] || fail "--example 与 --env-file 不能同时使用或重复指定"
    mode="example"
    shift
    if [[ -n "${1:-}" && "$1" != -* ]]; then
      [[ "$1" == */.env.example || "$1" == .env.example ]] || fail "样例路径必须指向 .env.example"
      env_file="$1"
      shift
    fi
    ;;
  --skip-compose-config)
    skip_compose_config=1
    shift
    ;;
  --out)
    out_file="${2:-}"
    shift 2
    ;;
  -h | --help)
    print_help
    exit 0
    ;;
  *)
    fail "不支持的参数: $1"
    ;;
  esac
done

cd "$root_dir"
command -v jq >/dev/null 2>&1 || fail "发布预检需要 jq"

case "$profile" in
base-release | customer-trial-acceptance) ;;
*) fail "--profile 必须是 base-release 或 customer-trial-acceptance" ;;
esac

if [[ -n "$out_file" ]]; then
  out_dir="$(dirname "$out_file")"
  [[ -d "$out_dir" ]] || fail "输出目录不存在: $out_dir"
  [[ ! -L "$out_file" ]] || fail "--out 不得是符号链接"
fi

if [[ "$mode" == example && -z "$env_file" ]]; then
  env_file="$compose_dir/.env.example"
fi
compose_file="$compose_dir/compose.yml"
migrate_script="$compose_dir/migrate_online.sh"
chromium_seccomp_profile="$compose_dir/chromium-seccomp.json"
database_roles_script="$compose_dir/database_roles.sh"

case "$deployment_target" in
"") ;;
demo-133)
  registered_target_mode=1
  target_project=plush-toy-erp-demo-v1
  target_database=plush_erp_demo_v1
  target_data_dir=/root/deploy/plush-toy-erp-demo-v1/data/postgres
  target_lock_file=/root/deploy/plush-toy-erp-demo-v1/run/atlas-migrate.lock
  target_override_name=compose.demo-133.yml
  target_trial_enabled=1
  target_trial_target=customer-trial-133
  target_ports=(
    POSTGRES_PORT=55436 APP_HTTP_PORT=8325 WEB_DESKTOP_PORT=5195
    JAEGER_6831_PORT=61002 JAEGER_6832_PORT=61003
    JAEGER_UI_PORT=61005 JAEGER_14268_PORT=61006
    JAEGER_14250_PORT=61007 JAEGER_9411_PORT=61008
    JAEGER_OTLP_GRPC_PORT=61009 JAEGER_OTLP_HTTP_PORT=61010
  )
  ;;
customer-test-133)
  registered_target_mode=1
  target_project=plush-toy-erp-test-v1
  target_database=plush_erp_customer_test_v1
  target_data_dir=/root/deploy/plush-toy-erp-test-v1/data/postgres
  target_lock_file=/root/deploy/plush-toy-erp-test-v1/run/atlas-migrate.lock
  target_override_name=compose.customer-test-133.yml
  target_trial_enabled=0
  target_trial_target=""
  target_ports=(
    POSTGRES_PORT=55437 APP_HTTP_PORT=8335 WEB_DESKTOP_PORT=5205
    JAEGER_6831_PORT=62002 JAEGER_6832_PORT=62003
    JAEGER_UI_PORT=62005 JAEGER_14268_PORT=62006
    JAEGER_14250_PORT=62007 JAEGER_9411_PORT=62008
    JAEGER_OTLP_GRPC_PORT=62009 JAEGER_OTLP_HTTP_PORT=62010
  )
  ;;
production-133)
  registered_target_mode=1
  target_project=plush-toy-erp-production
  target_database=plush_erp_production
  target_data_dir=/root/deploy/plush-toy-erp-production/data/postgres
  target_lock_file=/root/deploy/plush-toy-erp-production/run/atlas-migrate.lock
  target_override_name=compose.production-133.yml
  target_trial_enabled=0
  target_trial_target=""
  target_ports=(
    POSTGRES_PORT=55438 APP_HTTP_PORT=8345 WEB_DESKTOP_PORT=5215
    JAEGER_6831_PORT=63002 JAEGER_6832_PORT=63003
    JAEGER_UI_PORT=63005 JAEGER_14268_PORT=63006
    JAEGER_14250_PORT=63007 JAEGER_9411_PORT=63008
    JAEGER_OTLP_GRPC_PORT=63009 JAEGER_OTLP_HTTP_PORT=63010
  )
  ;;
*) fail "不支持的部署目标；只允许 demo-133、customer-test-133 或 production-133" ;;
esac
if [[ "$deployment_target" == production-133 && "$profile" != base-release ]]; then
  fail "生产环境不使用固定测试凭据验收 profile"
fi
target_compose_override="$compose_dir/$target_override_name"

[[ -n "$env_file" ]] || fail "必须传入 --env-file，或使用 --example 只检查样例结构"
if [[ "$env_file" == /* ]]; then
  env_source_file="$env_file"
else
  env_source_file="$root_dir/$env_file"
fi
validate_absolute_path_without_aliases "env 文件" "$env_source_file"
[[ -f "$env_source_file" && ! -L "$env_source_file" ]] || fail "env 文件不存在、不是普通文件或是符号链接"
env_source_owner_uid="$(path_owner_uid "$env_source_file")"
env_source_mode="$(path_mode "$env_source_file")"
[[ "$env_source_owner_uid" == "$(id -u)" ]] || fail "env 文件必须归当前执行用户所有"
if [[ "$mode" != "example" ]]; then
  [[ "$env_source_mode" == "600" ]] || fail "生产 env 文件权限必须为 0600"
fi
env_source_sha256="$(sha256_file "$env_source_file")"
env_snapshot="$(mktemp)"
trap 'rm -f "$env_snapshot"' EXIT
chmod 600 "$env_snapshot"
cp "$env_source_file" "$env_snapshot"
env_snapshot_sha256="$(sha256_file "$env_snapshot")"
env_source_sha256_after_copy="$(sha256_file "$env_source_file")"
[[ "$env_snapshot_sha256" == "$env_source_sha256" && "$env_source_sha256_after_copy" == "$env_source_sha256" ]] || fail "env 文件在快照期间发生变化"
[[ "$(path_owner_uid "$env_source_file")" == "$env_source_owner_uid" && "$(path_mode "$env_source_file")" == "$env_source_mode" ]] || fail "env 文件属性在快照期间发生变化"
env_file="$env_snapshot"

assert_env_source_unchanged() {
  validate_absolute_path_without_aliases "env 文件" "$env_source_file"
  [[ -f "$env_source_file" && ! -L "$env_source_file" ]] || fail "env 文件在检查期间被替换"
  [[ "$(path_owner_uid "$env_source_file")" == "$env_source_owner_uid" ]] || fail "env 文件所有者在检查期间发生变化"
  [[ "$(path_mode "$env_source_file")" == "$env_source_mode" ]] || fail "env 文件权限在检查期间发生变化"
  [[ "$(sha256_file "$env_source_file")" == "$env_source_sha256" ]] || fail "env 文件内容在检查期间发生变化"
}

[[ -f "$compose_file" ]] || fail "compose 文件不存在: $compose_file"
[[ -f "$migrate_script" ]] || fail "migration 脚本不存在: $migrate_script"

# Parse the private snapshot once. Values stay in memory, never in command
# arguments, executable assignments or an additional normalized credential file.
env_keys=()
env_values=()
has_value() {
  local name
  for name in "${env_keys[@]}"; do
    [[ "$name" != "$1" ]] || return 0
  done
  return 1
}

value_of() {
  local i
  for i in "${!env_keys[@]}"; do
    if [[ "${env_keys[i]}" == "$1" ]]; then
      printf '%s' "${env_values[i]}"
      return
    fi
  done
  return 0
}

assignment='^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$'
while IFS= read -r line || [[ -n "$line" ]]; do
  [[ "$line" =~ ^[[:space:]]*(\#|$) ]] && continue
  [[ "$line" =~ $assignment ]] || fail "env 文件包含无效变量名或缺少等号"
  key="${BASH_REMATCH[2]}"
  raw_value="${BASH_REMATCH[3]}"
  if [[ "${#env_keys[@]}" -gt 0 ]] && has_value "$key"; then
    fail "env 文件包含重复变量: $key"
  fi
  env_keys+=("$key")
  env_values+=("$(trim "$raw_value")")
done <"$env_file"
[[ "${#env_keys[@]}" -gt 0 ]] || fail "env 文件不含变量"

erp_customer_key="$(value_of ERP_CUSTOMER_KEY)"
if [[ -n "$expected_customer" && "$erp_customer_key" != "$expected_customer" ]]; then
  fail "ERP_CUSTOMER_KEY 与预期客户不一致"
fi
attachment_storage_mode="$(value_of ATTACHMENT_STORAGE_MODE)"
if [[ "$registered_target_mode" == 1 || "$mode" == example ]]; then
  # Promotion reads this field literally from the target file.
  grep -Eq '^ATTACHMENT_STORAGE_MODE=(managed|external)$' "$env_file" ||
    fail "登记目标和样例须显式填写 ATTACHMENT_STORAGE_MODE=managed 或 external"
fi
attachment_storage_mode=${attachment_storage_mode:-managed}
case "$attachment_storage_mode" in
managed | external) ;;
*) fail "附件存储模式必须为 managed 或 external" ;;
esac

# A missing or truncated contract must fail before any Compose or runtime action.
contract_file="$script_dir/production-env-contract.json"
[[ -f "$contract_file" && ! -L "$contract_file" ]] || fail "缺少部署环境变量合同"
contract_keys="$(jq -ser --arg storage "$attachment_storage_mode" '
  select(length == 1) | .[0] |
  select([.required, .managed, .provider] | all(type == "array" and length > 0)) |
  (.required + .managed + .provider) as $all |
  select(($all | all(type == "string" and test("^[A-Z][A-Z0-9_]*$"))) and
         ($all | unique | length) == ($all | length)) |
  (.required + (if $storage == "managed" then .managed else [] end))[],
  (.provider[] | "provider:" + .)
' "$contract_file")" || fail "部署环境变量合同无效"
provider_required_keys=()
while IFS= read -r key; do
  if [[ "$key" == provider:* ]]; then
    provider_required_keys+=("${key#provider:}")
  else
    has_value "$key" || fail "缺少必需变量: $key"
  fi
done <<<"$contract_keys"
attachment_profiles="$(value_of COMPOSE_PROFILES)"
if [[ "$attachment_storage_mode" == managed ]]; then
  [[ "$attachment_profiles" == attachment-local ]] || fail "本机附件服务只能启用 attachment-local profile"
else
  [[ -z "$attachment_profiles" ]] || fail "外部存储不能同时启动本机附件服务或其他 profile"
fi
app_auth_sms_mode="$(value_of APP_AUTH_SMS_MODE | tr '[:upper:]' '[:lower:]')"
[[ "$app_auth_sms_mode" == disabled || "$app_auth_sms_mode" == provider ]] || fail "APP_AUTH_SMS_MODE 必须为 disabled 或 provider"
if [[ "$app_auth_sms_mode" == provider ]]; then
  for key in "${provider_required_keys[@]}"; do
    has_value "$key" || fail "APP_AUTH_SMS_MODE=provider 时缺少必需变量: $key"
  done
fi
env_required_keys_checked=1

if [[ "$mode" != "example" ]]; then
  compose_docker_control_keys=(
    COMPOSE_PROJECT_NAME
    COMPOSE_FILE
    COMPOSE_PROFILES
    COMPOSE_ENV_FILES
    COMPOSE_PATH_SEPARATOR
    DOCKER_HOST
    DOCKER_CONTEXT
    DOCKER_TLS_VERIFY
    DOCKER_CERT_PATH
  )
  for key in "${compose_docker_control_keys[@]}"; do
    if [[ "$key" != COMPOSE_PROFILES ]]; then
      has_value "$key" && fail "运行 env 文件禁止定义 Compose / Docker 控制变量: $key"
    fi
    [[ -z "${!key+x}" ]] || fail "宿主环境变量会改写受控 Compose 运行身份，请 unset 后重试: $key"
  done

  ambient_env_conflict=""
  for key in "${env_keys[@]}"; do
    if [[ -n "${!key+x}" ]]; then
      ambient_env_conflict="$key"
      break
    fi
  done
  [[ -z "$ambient_env_conflict" ]] || fail "宿主环境变量会覆盖受控 env-file，请 unset 后重试: $ambient_env_conflict"
  ok "宿主环境无 env-file / Compose / Docker 同名覆盖"
fi

if [[ "$mode" == "example" ]]; then
  ok "example 模式仅检查结构，不作为生产放行"
else
  placeholder_pattern='(change-this|placeholder|replace-with|<release-tag>|example\.invalid)'
  if [[ -n "$expected_customer" ]] && grep -Eiq "$placeholder_pattern" "$env_file"; then
    fail "客户运行配置仍包含 placeholder"
  fi
  for key in POSTGRES_DSN POSTGRES_PASSWORD POSTGRES_APP_PASSWORD POSTGRES_MIGRATOR_PASSWORD POSTGRES_BACKUP_PASSWORD APP_JWT_SECRET APP_IMAGE WEB_IMAGE POSTGRES_IMAGE JAEGER_IMAGE POSTGRES_DATA_DIR WEB_API_ORIGIN ATTACHMENT_S3_ACCESS_KEY_ID ATTACHMENT_S3_SECRET_ACCESS_KEY ATTACHMENT_STORE_IMAGE ATTACHMENT_ADMIN_PASSWORD ATTACHMENT_VIEWER_PASSWORD; do
    value="$(value_of "$key")"
    if grep -Eiq "$placeholder_pattern" <<<"$value"; then
      fail "$key 仍包含 placeholder"
    fi
  done

  [[ "$(value_of ATTACHMENT_S3_BUCKET)" =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]] || fail "附件 bucket 名称不合法"
  [[ $(value_of ATTACHMENT_S3_ACCESS_KEY_ID | wc -c) -ge 16 && $(value_of ATTACHMENT_S3_SECRET_ACCESS_KEY | wc -c) -ge 32 ]] || fail "附件存储必须使用独立随机凭据"
  if [[ "$attachment_storage_mode" == managed ]]; then
    attachment_data_dir="$(value_of ATTACHMENT_DATA_DIR)"
    attachment_raid_mount="$(value_of ATTACHMENT_RAID_MOUNT)"
    attachment_store_image="$(value_of ATTACHMENT_STORE_IMAGE)"
    validate_absolute_path_without_aliases "ATTACHMENT_DATA_DIR" "$attachment_data_dir"
    validate_absolute_path_without_aliases "ATTACHMENT_RAID_MOUNT" "$attachment_raid_mount"
    [[ "$attachment_data_dir" == "$attachment_raid_mount/"* ]] || fail "附件目录必须位于 RAID5 挂载点下"
    [[ "$(value_of ATTACHMENT_S3_ENDPOINT)" == "http://attachment-store:8333" ]] || fail "私有化部署附件必须连接专用内部 S3 服务"
    [[ "$(value_of ATTACHMENT_S3_BUCKET)" =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]] || fail "附件 bucket 名称不合法"
    [[ "$attachment_store_image" =~ ^chrislusf/seaweedfs:[0-9]+\.[0-9]+@sha256:[0-9a-f]{64}$ ]] || fail "附件存储镜像必须固定版本与 digest"
    [[ ${#attachment_store_image} -gt 64 && $(value_of ATTACHMENT_S3_ACCESS_KEY_ID | wc -c) -ge 16 && $(value_of ATTACHMENT_S3_SECRET_ACCESS_KEY | wc -c) -ge 32 ]] || fail "附件存储必须使用独立随机凭据"
    attachment_admin_password="$(value_of ATTACHMENT_ADMIN_PASSWORD)"
    attachment_viewer_password="$(value_of ATTACHMENT_VIEWER_PASSWORD)"
    [[ ${#attachment_admin_password} -ge 32 && ${#attachment_viewer_password} -ge 32 ]] || fail "附件管理与只读密码必须至少 32 位"
    [[ "$attachment_admin_password" != "$attachment_viewer_password" ]] || fail "附件管理与只读密码必须独立"
    for key in ATTACHMENT_S3_SECRET_ACCESS_KEY POSTGRES_PASSWORD POSTGRES_APP_PASSWORD POSTGRES_MIGRATOR_PASSWORD POSTGRES_BACKUP_PASSWORD APP_JWT_SECRET; do
      value="$(value_of "$key")"
      [[ "$attachment_admin_password" != "$value" && "$attachment_viewer_password" != "$value" ]] || fail "附件界面密码不得复用其他服务凭据"
    done
  else
    jq -en --arg endpoint "$(value_of ATTACHMENT_S3_ENDPOINT)" '
      def ipv4:
        split(".") as $parts |
        ($parts | length) == 4 and
        all($parts[]; test("^(0|[1-9][0-9]{0,2})$") and (tonumber <= 255));
      def ipv6:
        split("::") as $halves |
        [$halves[] | select(. != "") | split(":")[]] as $groups |
        (($groups | length) + (if ($groups[-1] // "" | contains(".")) then 1 else 0 end)) as $count |
        ($halves | length) <= 2 and
        all($groups[]; test("^[a-fA-F0-9]{1,4}$") or ipv4) and
        all($groups[0:-1][]; contains(".") | not) and
        (if ($halves | length) == 1 then $count == 8 else $count < 8 end);
      $endpoint | capture("^(?<scheme>https?)://(?<host>\\[[a-fA-F0-9:.]+\\]|[a-zA-Z0-9_.-]+)(:(?<port>[0-9]{1,5}))?/?$"; "i") |
      .host as $authority | ($authority | ltrimstr("[") | rtrimstr("]")) as $host |
      ((.port == null) or ((.port | tonumber) > 0 and (.port | tonumber) <= 65535)) and
      (if ($authority | startswith("[")) then ($host | ipv6) else true end) and
      ((.scheme | ascii_downcase) == "https" or
        (if ($host | contains(":")) then
          ($host | split(":") | map(select(. != ""))) as $groups |
          ($host | endswith(":") | not) and
          ($groups[-1] | test("^0{0,3}1$")) and all($groups[0:-1][]; test("^0{1,4}$"))
        else
          if ($host | ipv4) then
            ($host | split(".") | map(tonumber)) as $octets |
            $octets[0] == 10 or $octets[0] == 127 or
            ($octets[0] == 172 and $octets[1] >= 16 and $octets[1] <= 31) or
            ($octets[0] == 192 and $octets[1] == 168)
          else false end
        end))
    ' >/dev/null 2>&1 || fail "外部 S3 必须使用 HTTPS 或局域网 HTTP origin"
  fi
  app_jwt_secret="$(value_of APP_JWT_SECRET)"
  app_image="$(value_of APP_IMAGE)"
  web_image="$(value_of WEB_IMAGE)"
  postgres_image="$(value_of POSTGRES_IMAGE)"
  jaeger_image="$(value_of JAEGER_IMAGE)"
  erp_debug_env="$(value_of ERP_DEBUG_ENV)"
  erp_debug_seed_enabled="$(value_of ERP_DEBUG_SEED_ENABLED)"
  erp_debug_cleanup_enabled="$(value_of ERP_DEBUG_CLEANUP_ENABLED)"
  erp_debug_business_clear_enabled="$(value_of ERP_DEBUG_BUSINESS_CLEAR_ENABLED)"
  erp_allow_customer_trial_config="$(value_of ERP_ALLOW_CUSTOMER_TRIAL_CONFIG)"
  erp_customer_trial_target="$(value_of ERP_CUSTOMER_TRIAL_TARGET)"
  erp_pdf_warmup="$(value_of ERP_PDF_WARMUP | tr '[:upper:]' '[:lower:]')"
  jaeger_bind_addr="$(value_of JAEGER_BIND_ADDR)"
  postgres_bind_addr="$(value_of POSTGRES_BIND_ADDR)"
  app_http_bind_addr="$(value_of APP_HTTP_BIND_ADDR)"
  web_desktop_bind_addr="$(value_of WEB_DESKTOP_BIND_ADDR)"
  web_proxy_prefixes="$(value_of WEB_PROXY_PREFIXES)"
  postgres_dsn="$(value_of POSTGRES_DSN)"
  postgres_password="$(value_of POSTGRES_PASSWORD)"
  postgres_app_password="$(value_of POSTGRES_APP_PASSWORD)"
  postgres_migrator_password="$(value_of POSTGRES_MIGRATOR_PASSWORD)"
  postgres_backup_password="$(value_of POSTGRES_BACKUP_PASSWORD)"
  postgres_user="$(value_of POSTGRES_USER)"
  app_admin_password="$(value_of APP_ADMIN_PASSWORD)"
  bootstrap_admin_once="$(value_of BOOTSTRAP_ADMIN_ONCE)"
  trace_ratio="$(value_of TRACE_RATIO)"
  migration_lock_file="$(value_of MIGRATION_LOCK_FILE)"
  postgres_data_dir="$(value_of POSTGRES_DATA_DIR)"
  postgres_database="$(value_of POSTGRES_DB)"
  project_slug="$(value_of PROJECT_SLUG)"

  for role_password in "$postgres_app_password" "$postgres_migrator_password" "$postgres_backup_password"; do
    [[ "$role_password" =~ ^[A-Za-z0-9._~-]{20,128}$ ]] || fail "数据库角色密码必须是 20-128 位 URL-safe 值"
  done
  [[ "$postgres_app_password" != "$postgres_migrator_password" &&
    "$postgres_app_password" != "$postgres_backup_password" &&
    "$postgres_migrator_password" != "$postgres_backup_password" &&
    "$postgres_password" != "$postgres_app_password" &&
    "$postgres_password" != "$postgres_migrator_password" &&
    "$postgres_password" != "$postgres_backup_password" ]] ||
    fail "数据库管理员、应用、迁移和备份密码必须彼此不同"
  [[ "$postgres_user" != "erp_app" && "$postgres_user" != "erp_migrator" && "$postgres_user" != "erp_backup" ]] ||
    fail "POSTGRES_USER 只能用于容器初始化管理员，不能复用业务角色"
  expected_postgres_dsn="postgres://erp_app:${postgres_app_password}@postgres:5432/${postgres_database}?sslmode=disable"
  [[ "$postgres_dsn" == "$expected_postgres_dsn" ]] ||
    fail "POSTGRES_DSN 必须精确使用 erp_app、POSTGRES_APP_PASSWORD、postgres:5432 和 POSTGRES_DB"

  [[ "$erp_customer_key" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || fail "ERP_CUSTOMER_KEY 必须是稳定小写 customer key"
  [[ "$erp_customer_key" != "current" ]] || fail "ERP_CUSTOMER_KEY 不能使用旧 current 别名"
  if [[ "$profile" == "customer-trial-acceptance" && "$erp_customer_key" == "yoyoosun" ]]; then
    [[ -f "$runtime_contract_file" && ! -L "$runtime_contract_file" ]] || fail "缺少 yoyoosun 运行合同: $runtime_contract_file"
    expected_auth_sms_mode="$(jq -ser '
      if length == 1 then .[0] else error("invalid runtime contract JSON") end |
      .auth.sms as $sms |
      select(.schemaVersion == "yoyoosun-runtime-contract/v1" and .customerCode == "yoyoosun" and
        $sms.requiredMode == "provider" and
        $sms.requiredSecretEnvKeys == ["APP_AUTH_SMS_ALIYUN_ACCESS_KEY_ID", "APP_AUTH_SMS_ALIYUN_ACCESS_KEY_SECRET", "APP_AUTH_SMS_ALIYUN_SIGN_NAME", "APP_AUTH_SMS_ALIYUN_TEMPLATE_CODE"] and
        $sms.expectedCapabilities == {enabled: true, mode: "provider", mockDelivery: false} and
        .redaction == {containsSecrets: false, responseBodyStored: false}) |
      $sms.requiredMode
    ' "$runtime_contract_file")" || fail "yoyoosun 运行合同结构不合法"
    [[ "$app_auth_sms_mode" == "$expected_auth_sms_mode" ]] || fail "yoyoosun SMS 模式必须匹配运行合同: expected=$expected_auth_sms_mode actual=${app_auth_sms_mode:-missing}"
    ok "yoyoosun SMS 运行合同已绑定: mode=$expected_auth_sms_mode contract_sha256=$(sha256_file "$runtime_contract_file")"
  fi
  validate_absolute_path_without_aliases "POSTGRES_DATA_DIR" "$postgres_data_dir"
  case "$migration_lock_file" in
  /tmp/* | /var/tmp/* | /dev/shm/*)
    fail "MIGRATION_LOCK_FILE 不得位于共享临时目录"
    ;;
  esac
  validate_absolute_path_without_aliases "MIGRATION_LOCK_FILE" "$migration_lock_file"
  migration_lock_dir="$(dirname "$migration_lock_file")"
  [[ "$migration_lock_dir" != "/" && "$migration_lock_dir" != "/run/lock" ]] || fail "MIGRATION_LOCK_FILE 必须放在专用私有目录"
  [[ "${#app_jwt_secret}" -ge 32 ]] || fail "APP_JWT_SECRET 至少需要 32 字符"
  [[ "$app_image" != *":dev" && "$app_image" != *":latest" ]] || fail "APP_IMAGE 不能使用 :dev 或 :latest"
  [[ "$web_image" != *":dev" && "$web_image" != *":latest" ]] || fail "WEB_IMAGE 不能使用 :dev 或 :latest"
  [[ "$postgres_image" != *":dev" && "$postgres_image" != *":latest" ]] || fail "POSTGRES_IMAGE 不能使用 :dev 或 :latest"
  [[ "$jaeger_image" != *":dev" && "$jaeger_image" != *":latest" ]] || fail "JAEGER_IMAGE 不能使用 :dev 或 :latest"
  [[ "$web_proxy_prefixes" == "/rpc,/templates,/readyz/runtime-identity" ]] ||
    fail "WEB_PROXY_PREFIXES 必须保留 RPC、模板和运行身份探针的精确代理合同"
  if [[ "$app_auth_sms_mode" == "provider" ]]; then
    for key in "${provider_required_keys[@]}"; do
      value="$(value_of "$key")"
      [[ -n "$value" ]] || fail "APP_AUTH_SMS_MODE=provider 时 $key 不能为空"
      if grep -Eiq "$placeholder_pattern" <<<"$value"; then
        fail "$key 仍包含 placeholder"
      fi
    done
  fi
  [[ "$erp_debug_env" == "prod" ]] || fail "ERP_DEBUG_ENV 必须为 prod"
  [[ "$erp_debug_seed_enabled" == "false" ]] || fail "ERP_DEBUG_SEED_ENABLED 必须为 false"
  [[ "$erp_debug_cleanup_enabled" == "false" ]] || fail "ERP_DEBUG_CLEANUP_ENABLED 必须为 false"
  [[ "$erp_debug_business_clear_enabled" == "false" ]] || fail "ERP_DEBUG_BUSINESS_CLEAR_ENABLED 必须为 false"
  [[ "$erp_allow_customer_trial_config" == "0" || "$erp_allow_customer_trial_config" == "1" ]] || fail "ERP_ALLOW_CUSTOMER_TRIAL_CONFIG 必须为 0 或 1"
  if [[ "$registered_target_mode" -eq 1 ]]; then
    [[ "$erp_customer_key" == "yoyoosun" ]] || fail "登记目标只允许 ERP_CUSTOMER_KEY=yoyoosun"
    [[ "$project_slug" == "$target_project" ]] || fail "$deployment_target 的 PROJECT_SLUG 不符合登记合同"
    [[ "$postgres_database" == "$target_database" ]] || fail "$deployment_target 的 POSTGRES_DB 不符合登记合同"
    [[ "$postgres_data_dir" == "$target_data_dir" ]] || fail "$deployment_target 的 POSTGRES_DATA_DIR 不符合登记合同"
    [[ "$migration_lock_file" == "$target_lock_file" ]] || fail "$deployment_target 的 MIGRATION_LOCK_FILE 不符合登记合同"
    [[ "$erp_allow_customer_trial_config" == "$target_trial_enabled" ]] || fail "$deployment_target 的试用配置开关不符合登记合同"
    [[ "$erp_customer_trial_target" == "$target_trial_target" ]] || fail "$deployment_target 的数据环境身份不符合登记合同"
    [[ "$web_desktop_bind_addr" == "127.0.0.1" ]] || fail "$deployment_target 前端宿主机端口必须绑定 127.0.0.1"
    for target_port in "${target_ports[@]}"; do
      target_port_key="${target_port%%=*}"
      target_port_expected="${target_port#*=}"
      target_port_actual="$(value_of "$target_port_key")"
      [[ "$target_port_actual" == "$target_port_expected" ]] || fail "$deployment_target 的 ${target_port_key} 不符合登记合同"
    done

    [[ -n "$compose_override" ]] || fail "$deployment_target 必须显式传入受控 Compose override"
    [[ -f "$compose_override" && ! -L "$compose_override" ]] || fail "$deployment_target Compose override 不存在、不是普通文件或是符号链接"
    compose_override_real="$(cd "$(dirname "$compose_override")" && printf '%s/%s' "$(pwd -P)" "$(basename "$compose_override")")"
    target_compose_override_real="$(cd "$(dirname "$target_compose_override")" && printf '%s/%s' "$(pwd -P)" "$(basename "$target_compose_override")")"
    [[ "$compose_override_real" == "$target_compose_override_real" ]] || fail "$deployment_target 只能使用登记的 Compose override"
    sh "$compose_dir/validate_target_compose_override.sh" "$deployment_target" "$target_project" "$compose_override" ||
      fail "$deployment_target Compose override 只能声明登记 project；production-133 仅额外允许两个私有 /28 网络"
  else
    [[ -z "$deployment_target" ]] || fail "部署目标不符合登记合同"
    [[ -z "$compose_override" ]] || fail "未选择登记目标时禁止传入 Compose override"
    if [[ "$erp_allow_customer_trial_config" == "1" ]]; then
      fail "试用配置只能由登记的 demo-133 目标启用"
    fi
    [[ -z "$erp_customer_trial_target" ]] || fail "试用配置关闭时 ERP_CUSTOMER_TRIAL_TARGET 必须为空"
  fi
  [[ "$erp_pdf_warmup" == "async" || "$erp_pdf_warmup" == "off" ]] || fail "ERP_PDF_WARMUP 只允许 async 或 off"
  if [[ "$profile" == "customer-trial-acceptance" ]]; then
    [[ "$erp_pdf_warmup" == "async" ]] || fail "ERP_PDF_WARMUP 客户试用验收必须显式为 async；off 只允许故障隔离"
  fi
  [[ "$postgres_bind_addr" == "127.0.0.1" ]] || fail "POSTGRES_BIND_ADDR 必须为 127.0.0.1，避免 PostgreSQL 暴露到公网或办公网"
  [[ "$app_http_bind_addr" == "127.0.0.1" ]] || fail "APP_HTTP_BIND_ADDR 必须为 127.0.0.1，外部流量应先进入前端 / 网关"
  [[ "$web_desktop_bind_addr" == "0.0.0.0" || "$web_desktop_bind_addr" == "127.0.0.1" ]] || fail "WEB_DESKTOP_BIND_ADDR 只允许 0.0.0.0 或 127.0.0.1"
  [[ "$jaeger_bind_addr" == "127.0.0.1" ]] || fail "JAEGER_BIND_ADDR 必须为 127.0.0.1，避免 Jaeger 暴露到公网或办公网"
  [[ "$postgres_dsn" == postgres://* || "$postgres_dsn" == postgresql://* ]] || fail "POSTGRES_DSN 必须是 postgres/postgresql URL"
  [[ "$bootstrap_admin_once" == "true" || "$bootstrap_admin_once" == "false" ]] || fail "BOOTSTRAP_ADMIN_ONCE 必须为 true 或 false"

  if [[ -n "$app_admin_password" ]]; then
    [[ "$app_admin_password" != "adminadmin" ]] || fail "APP_ADMIN_PASSWORD 不得使用已知的本地开发默认密码"
    if grep -Eiq "$placeholder_pattern" <<<"$app_admin_password"; then
      fail "APP_ADMIN_PASSWORD 仍包含 placeholder"
    fi
    app_admin_password_chars="$(utf8_codepoint_count "$app_admin_password")"
    app_admin_password_bytes="$(byte_count "$app_admin_password")"
    [[ "$app_admin_password_chars" -ge 8 && "$app_admin_password_chars" -le 20 ]] || fail "APP_ADMIN_PASSWORD 必须为 8 到 20 字符"
    [[ "$app_admin_password_bytes" -le 72 ]] || fail "APP_ADMIN_PASSWORD UTF-8 编码后不得超过 72 字节"
    [[ "$bootstrap_admin_once" == "true" ]] || fail "APP_ADMIN_PASSWORD 只能在 BOOTSTRAP_ADMIN_ONCE=true 的首次初始化窗口临时注入"
  fi
  if [[ "$bootstrap_admin_once" == "true" && -z "$app_admin_password" ]]; then
    fail "BOOTSTRAP_ADMIN_ONCE=true 时必须临时注入 APP_ADMIN_PASSWORD"
  fi

  if ! awk -v ratio="$trace_ratio" 'BEGIN { exit !(ratio ~ /^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$/ && ratio + 0 >= 0 && ratio + 0 <= 1) }'; then
    fail "TRACE_RATIO 必须在 0 到 1 之间"
  fi
  ok "生产 secret、镜像 tag、debug、后端端口和 PostgreSQL / Jaeger 暴露边界通过"
  if [[ "$profile" == "customer-trial-acceptance" ]]; then
    ok "PDF warmup=async 客户试用验收边界通过"
  fi
  production_boundaries_checked=1
fi

grep -Eq '^name:[[:space:]]+plush-toy-erp-prod[[:space:]]*$' "$compose_file" || fail "生产 Compose 必须保留 canonical project name=plush-toy-erp-prod"
if grep -Eq '^[[:space:]]+build:' "$compose_file"; then
  fail "生产 Compose 不允许包含 build:，低配服务器只 docker load / restart"
fi
if grep -Eq 'image:.*:latest' "$compose_file"; then
  fail "生产 Compose 不允许直接使用 :latest 镜像"
fi
grep -q 'JAEGER_BIND_ADDR:-127.0.0.1' "$compose_file" || fail "Compose Jaeger 端口必须默认绑定 127.0.0.1"
grep -q 'POSTGRES_BIND_ADDR:-127.0.0.1' "$compose_file" || fail "Compose PostgreSQL 端口必须默认绑定 127.0.0.1"
grep -q 'APP_HTTP_BIND_ADDR:-127.0.0.1' "$compose_file" || fail "Compose app HTTP 端口必须默认绑定 127.0.0.1"
grep -q 'WEB_DESKTOP_BIND_ADDR:-0.0.0.0' "$compose_file" || fail "Compose web desktop 端口必须显式消费 WEB_DESKTOP_BIND_ADDR，并默认绑定 0.0.0.0"
grep -q 'database_roles.sh:/docker-entrypoint-initdb.d/20-database-roles.sh:ro' "$compose_file" || fail "Compose 必须为 fresh database 挂载角色初始化脚本"
grep -q 'database_roles.sh:/usr/local/bin/plush-database-roles:ro' "$compose_file" || fail "Compose 必须挂载可重复执行的数据库权限对账脚本"
[[ -f "$database_roles_script" && ! -L "$database_roles_script" ]] || fail "数据库角色初始化脚本必须是普通文件"
if [[ "$mode" != "example" ]]; then
  [[ "$(path_mode "$database_roles_script")" == "755" ]] || fail "数据库角色初始化脚本权限必须为 0755"
fi
grep -q 'POSTGRES_DSN: "postgres://erp_app:' "$compose_file" || fail "Compose app-server 必须固定使用 erp_app"
for role_password_key in POSTGRES_APP_PASSWORD POSTGRES_MIGRATOR_PASSWORD POSTGRES_BACKUP_PASSWORD; do
  grep -q "${role_password_key}:" "$compose_file" || fail "Compose PostgreSQL 缺少 $role_password_key"
done
if grep -Eq '^[[:space:]]+APP_ADMIN_PASSWORD[[:space:]]*:' "$compose_file"; then
  fail "Compose steady app-server 不得映射 APP_ADMIN_PASSWORD"
fi
grep -Fq 'seccomp=./chromium-seccomp.json' "$compose_file" || fail "Compose app-server 必须使用固定 Chromium seccomp profile"
if grep -Eq 'seccomp[=:][[:space:]]*unconfined|apparmor[=:][[:space:]]*unconfined|privileged:[[:space:]]*true|SYS_ADMIN' "$compose_file"; then
  fail "Compose app-server 不得关闭 seccomp / AppArmor、启用 privileged 或授予 SYS_ADMIN"
fi
[[ -f "$chromium_seccomp_profile" ]] || fail "缺少 Chromium seccomp profile: $chromium_seccomp_profile"
# Formatting, comments and rule order do not change the reviewed permissions.
canonical_seccomp="$(jq -ce '
  def normalize:
    if type == "object" then
      to_entries | map(select(.key != "comment") | .value |= normalize) | sort_by(.key) | from_entries
    elif type == "array" then map(normalize) | sort_by(tojson)
    else . end;
  normalize
' "$chromium_seccomp_profile")" || fail "Chromium seccomp profile 缺少默认拒绝或已改变受审查的安全规则"
[[ "$(printf '%s' "$canonical_seccomp" | sha256_input)" == "90cdabf9e0e329b3a80f8fa2bd9f64439f58623745aed0c4bdac31617147c6cc" ]] || fail "Chromium seccomp profile 缺少默认拒绝或已改变受审查的安全规则"
unset canonical_seccomp
grep -q '/usr/local/bin/atlas' "$migrate_script" || fail "migration 脚本必须使用宿主机 /usr/local/bin/atlas"
grep -q 'flock' "$migrate_script" || fail "migration 脚本必须使用 flock 串行化"
grep -q '^umask 077$' "$migrate_script" || fail "migration 脚本必须使用 umask 077 创建私有锁"
grep -Fq '/run/lock/plush-toy-erp/atlas-migrate.lock' "$migrate_script" || fail "migration 脚本默认锁必须位于专用 /run/lock 子目录"
grep -Fq "[ -L \"\$MIGRATION_LOCK_FILE\" ]" "$migrate_script" || fail "migration 脚本必须拒绝符号链接锁文件"
grep -Fq "exec 9>>\"\$MIGRATION_LOCK_FILE\"" "$migrate_script" || fail "migration 脚本锁文件不得被截断"
[[ -x "$migrate_script" ]] || fail "migration 脚本不可执行: $migrate_script"
ok "Compose、低配部署边界和 migration 脚本通过"
compose_and_migration_checked=1

if [[ "$runtime_check" -eq 1 ]]; then
  [[ "$mode" != "example" ]] || fail "--example 不得与 --runtime 同时使用"
  if [[ -z "$expected_release" ]]; then
    if [[ "$registered_target_mode" -eq 1 ]]; then
      fail "$deployment_target --runtime 必须显式传入 --expected-release <40sha>"
    fi
    expected_release="$(git rev-parse HEAD 2>/dev/null || true)"
  fi
  [[ "$expected_release" =~ ^[0-9a-f]{40}$ ]] || fail "--expected-release 必须是 40 位小写 Git SHA"
fi

compose_args=(--env-file "$env_file" -f "$compose_file")
if [[ "$registered_target_mode" -eq 1 ]]; then
  compose_args=(-p "$target_project" "${compose_args[@]}")
fi
if [[ -n "$compose_override" ]]; then
  compose_args+=(-f "$compose_override")
fi

if [[ "$registered_target_mode" -eq 1 && "$skip_compose_config" -eq 1 ]]; then
  fail "$deployment_target 禁止 --skip-compose-config，必须解析真实 Compose project"
fi
if [[ "$runtime_check" -eq 1 && "$skip_compose_config" -eq 1 ]]; then
  fail "--runtime 禁止 --skip-compose-config"
fi

if [[ "$skip_compose_config" -eq 0 ]]; then
  compose_config_cmd=()
  if docker compose version >/dev/null 2>&1; then
    compose_config_cmd=(docker compose "${compose_args[@]}")
  elif command -v docker-compose >/dev/null 2>&1; then
    compose_config_cmd=(docker-compose "${compose_args[@]}")
  elif [[ "$mode" == "example" ]]; then
    warn "未找到 docker compose，example 模式跳过 compose config"
  else
    fail "未找到 docker compose / docker-compose"
  fi

  if [[ ${#compose_config_cmd[@]} -gt 0 ]]; then
    if [[ "$registered_target_mode" -eq 1 ]]; then
      resolved_compose_config=""
      if ! resolved_compose_config="$("${compose_config_cmd[@]}" config 2>/dev/null)"; then
        fail "$deployment_target docker compose config 失败"
      fi
      resolved_compose_name="$(printf '%s\n' "$resolved_compose_config" | awk '
        /^name:[[:space:]]*/ {
          sub(/^name:[[:space:]]*/, "")
          gsub(/^["'\'' ]+|["'\'' ]+$/, "")
          print
          exit
        }
      ')"
      unset resolved_compose_config
      [[ "$resolved_compose_name" == "$target_project" ]] || fail "$deployment_target 解析后的 Compose project 不符合登记合同"
      ok "docker compose config 解析的 project=$target_project"
    else
      "${compose_config_cmd[@]}" config -q >/dev/null
      ok "docker compose config -q 通过"
    fi
  fi
fi

if [[ "$runtime_check" -eq 1 ]]; then
  command -v docker >/dev/null 2>&1 || fail "--runtime 需要 docker"
  if docker compose version >/dev/null 2>&1; then
    compose_cmd=(docker compose "${compose_args[@]}")
  elif command -v docker-compose >/dev/null 2>&1; then
    compose_cmd=(docker-compose "${compose_args[@]}")
  else
    fail "--runtime 需要 docker compose / docker-compose"
  fi

  runtime_services=(postgres jaeger app-server web-desktop)
  if [[ "$attachment_storage_mode" == managed ]]; then
    bash "$compose_dir/attachment_raid_preflight.sh" "$attachment_raid_mount" "$attachment_data_dir"
    runtime_services+=(attachment-store)
  else
    [[ -z "$("${compose_cmd[@]}" ps -q attachment-store 2>/dev/null || true)" ]] || fail "外部存储模式存在未退出的本机附件服务"
  fi
  declare -A runtime_cids=()
  for service in "${runtime_services[@]}"; do
    runtime_service_cids="$("${compose_cmd[@]}" ps -q "$service" 2>/dev/null || true)"
    runtime_service_cid_count="$(printf '%s\n' "$runtime_service_cids" | awk 'NF { count++ } END { print count + 0 }')"
    [[ "$runtime_service_cid_count" == "1" ]] || fail "运行态 Compose 服务必须精确存在一个容器: $service"
    cid="$(printf '%s\n' "$runtime_service_cids" | awk 'NF { print; exit }')"
    case "$service" in
    attachment-store)
      runtime_service_key=attachment_store
      runtime_expected_image_ref="$attachment_store_image"
      ;;
    postgres)
      runtime_service_key=postgres
      runtime_expected_image_ref="$postgres_image"
      ;;
    jaeger)
      runtime_service_key=jaeger
      runtime_expected_image_ref="$jaeger_image"
      ;;
    app-server)
      runtime_service_key=app_server
      runtime_expected_image_ref="$app_image"
      ;;
    web-desktop)
      runtime_service_key=web_desktop
      runtime_expected_image_ref="$web_image"
      ;;
    esac
    runtime_cids["$runtime_service_key"]="$cid"
    runtime_container_image_ref="$(docker inspect --format '{{.Config.Image}}' "$cid" 2>/dev/null || true)"
    runtime_container_image_ref="$(trim "$runtime_container_image_ref")"
    [[ "$runtime_container_image_ref" == "$runtime_expected_image_ref" ]] || fail "运行态服务 $service 的镜像引用与受控 env 不一致"

    runtime_expected_image_id="$(docker image inspect --format '{{.Id}}' "$runtime_expected_image_ref" 2>/dev/null || true)"
    runtime_expected_image_id="$(trim "$runtime_expected_image_id")"
    [[ "$runtime_expected_image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "无法读取运行态服务 $service 的受控镜像 content id"
    runtime_container_image_id="$(docker inspect --format '{{.Image}}' "$cid" 2>/dev/null || true)"
    runtime_container_image_id="$(trim "$runtime_container_image_id")"
    [[ "$runtime_container_image_id" == "$runtime_expected_image_id" ]] || fail "运行态服务 $service 容器 content id 与受控镜像不一致"

    if [[ "$service" == "app-server" || "$service" == "web-desktop" ]]; then
      runtime_release_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$cid" 2>/dev/null || true)"
      runtime_release_count="$(printf '%s\n' "$runtime_release_env" | awk -F= '$1 == "GIT_SHA" { count++ } END { print count + 0 }')"
      runtime_release="$(printf '%s\n' "$runtime_release_env" | awk -F= '$1 == "GIT_SHA" { value = $0; sub(/^[^=]*=/, "", value) } END { print value }')"
      [[ "$runtime_release_count" == "1" && "$runtime_release" =~ ^[0-9a-f]{40}$ && "$runtime_release" == "$expected_release" ]] || fail "运行态服务 $service 的 GIT_SHA 与期望 release 不一致"
    fi
  done
  app_cid="${runtime_cids[app_server]}"
  postgres_cid="${runtime_cids[postgres]}"
  ok "Compose 运行服务存在"
  compose_runtime_services_checked=1
  if [[ "$attachment_storage_mode" == managed ]]; then
    attachment_cid="${runtime_cids[attachment_store]}"
    [[ "$(docker inspect --format '{{.State.Health.Status}}' "$attachment_cid")" == healthy ]] || fail "附件存储未就绪"
    [[ -z "$(docker port "$attachment_cid")" ]] || fail "附件存储不允许发布宿主机端口"
    runtime_attachment_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$attachment_cid")"
    for key in WEED_ADMIN_USER WEED_ADMIN_PASSWORD WEED_ADMIN_READONLY_USER WEED_ADMIN_READONLY_PASSWORD; do
      case "$key" in
      WEED_ADMIN_USER) expected_value=storage-admin ;;
      WEED_ADMIN_PASSWORD) expected_value="$attachment_admin_password" ;;
      WEED_ADMIN_READONLY_USER) expected_value=viewer ;;
      WEED_ADMIN_READONLY_PASSWORD) expected_value="$attachment_viewer_password" ;;
      esac
      actual_value="$(printf '%s\n' "$runtime_attachment_env" | awk -F= -v key="$key" '$1 == key { sub(/^[^=]*=/, ""); print }')"
      [[ "$actual_value" == "$expected_value" ]] || fail "附件管理界面运行凭据与受控配置不符: $key"
    done
    attachment_console_status="$(docker exec "$attachment_cid" curl --silent --max-time 3 --output /dev/null --write-out '%{http_code}' http://127.0.0.1:23646/)"
    [[ "$attachment_console_status" == 307 ]] || fail "附件管理界面未就绪或登录保护不符"
    attachment_mount="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}' "$attachment_cid")"
    [[ "$attachment_mount" == "$attachment_data_dir" ]] || fail "附件容器实际挂载目录不符"
  fi
  runtime_attachment_client_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$app_cid")"
  for key in ATTACHMENT_S3_ENDPOINT ATTACHMENT_S3_BUCKET ATTACHMENT_S3_ACCESS_KEY_ID ATTACHMENT_S3_SECRET_ACCESS_KEY; do
    actual_value="$(printf '%s\n' "$runtime_attachment_client_env" | awk -F= -v key="$key" '$1 == key { sub(/^[^=]*=/, ""); print }')"
    [[ "$actual_value" == "$(value_of "$key")" ]] || fail "附件客户端运行配置不符: $key"
  done
  "${compose_cmd[@]}" exec -T app-server /app/attachment-storage -mode check -database "$postgres_database" >/dev/null || fail "附件存储凭据或 bucket 不可用"
  ok "Compose 服务容器唯一，镜像引用 / content id 与 release=$expected_release 一致"

  runtime_cid_for_service() {
    case "$1" in
    postgres) printf '%s' "${runtime_cids[postgres]}" ;;
    jaeger) printf '%s' "${runtime_cids[jaeger]}" ;;
    app-server) printf '%s' "${runtime_cids[app_server]}" ;;
    web-desktop) printf '%s' "${runtime_cids[web_desktop]}" ;;
    *) fail "未知运行态 Compose 服务: $1" ;;
    esac
  }

  if [[ "$registered_target_mode" -eq 1 ]]; then
    for runtime_service_contract in \
      postgres="$target_project-postgres" \
      jaeger="$target_project-jaeger" \
      app-server="$target_project-server" \
      web-desktop="$target_project-web-desktop"; do
      service="${runtime_service_contract%%=*}"
      expected_container_name="${runtime_service_contract#*=}"
      cid="$(runtime_cid_for_service "$service")"
      runtime_container_name="$(docker inspect --format '{{.Name}}' "$cid" 2>/dev/null || true)"
      runtime_container_name="$(trim "${runtime_container_name#/}")"
      [[ "$runtime_container_name" == "$expected_container_name" ]] || fail "$deployment_target 运行态服务 $service 容器名不符合登记身份"
      runtime_compose_project="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$cid" 2>/dev/null || true)"
      runtime_compose_project="$(trim "$runtime_compose_project")"
      [[ "$runtime_compose_project" == "$target_project" ]] || fail "$deployment_target 运行态服务 $service 不属于登记 Compose project"
    done

    for runtime_port_contract in \
      postgres:5432/tcp:POSTGRES_PORT \
      app-server:8300/tcp:APP_HTTP_PORT \
      web-desktop:5175/tcp:WEB_DESKTOP_PORT \
      jaeger:6831/udp:JAEGER_6831_PORT \
      jaeger:6832/udp:JAEGER_6832_PORT \
      jaeger:16686/tcp:JAEGER_UI_PORT \
      jaeger:14268/tcp:JAEGER_14268_PORT \
      jaeger:14250/tcp:JAEGER_14250_PORT \
      jaeger:9411/tcp:JAEGER_9411_PORT \
      jaeger:4317/tcp:JAEGER_OTLP_GRPC_PORT \
      jaeger:4318/tcp:JAEGER_OTLP_HTTP_PORT; do
      runtime_port_service="${runtime_port_contract%%:*}"
      runtime_port_tail="${runtime_port_contract#*:}"
      runtime_container_port="${runtime_port_tail%:*}"
      runtime_port_env_key="${runtime_port_tail##*:}"
      runtime_expected_host_port="$(value_of "$runtime_port_env_key")"
      runtime_port_cid="$(runtime_cid_for_service "$runtime_port_service")"
      runtime_host_binding="$(docker port "$runtime_port_cid" "$runtime_container_port" 2>/dev/null || true)"
      runtime_host_binding="$(trim "$runtime_host_binding")"
      [[ "$runtime_host_binding" == "127.0.0.1:$runtime_expected_host_port" ]] || fail "$deployment_target 运行态服务 $runtime_port_service 端口 $runtime_container_port 未精确绑定登记宿主端口"
    done

    runtime_postgres_mount="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Source}}{{println}}{{end}}{{end}}' "$postgres_cid" 2>/dev/null || true)"
    runtime_postgres_mount="$(trim "$runtime_postgres_mount")"
    [[ "$runtime_postgres_mount" == "$target_data_dir" ]] || fail "$deployment_target 运行态 PostgreSQL 挂载源不符合登记数据目录"

    runtime_trial_app_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$app_cid" 2>/dev/null || true)"
    for runtime_app_contract in \
      ERP_CUSTOMER_KEY=yoyoosun \
      ERP_DEBUG_ENV=prod \
      ERP_ALLOW_CUSTOMER_TRIAL_CONFIG="$target_trial_enabled" \
      ERP_CUSTOMER_TRIAL_TARGET="$target_trial_target"; do
      runtime_app_key="${runtime_app_contract%%=*}"
      runtime_app_expected="${runtime_app_contract#*=}"
      runtime_app_count="$(printf '%s\n' "$runtime_trial_app_env" | awk -F= -v key="$runtime_app_key" '$1 == key { count++ } END { print count + 0 }')"
      runtime_app_actual="$(printf '%s\n' "$runtime_trial_app_env" | awk -F= -v key="$runtime_app_key" '$1 == key { value = $0; sub(/^[^=]*=/, "", value) } END { print value }')"
      [[ "$runtime_app_count" == "1" && "$runtime_app_actual" == "$runtime_app_expected" ]] || fail "$deployment_target 运行态 app-server 数据环境身份变量不符合合同: $runtime_app_key"
    done
    runtime_app_dsn_count="$(printf '%s\n' "$runtime_trial_app_env" | awk -F= '$1 == "POSTGRES_DSN" { count++ } END { print count + 0 }')"
    runtime_app_dsn="$(printf '%s\n' "$runtime_trial_app_env" | awk -F= '$1 == "POSTGRES_DSN" { value = $0; sub(/^[^=]*=/, "", value) } END { print value }')"
    [[ "$runtime_app_dsn_count" == "1" ]] || fail "$deployment_target 运行态 app-server 必须只有一个 POSTGRES_DSN"
    [[ "$runtime_app_dsn" == "$expected_postgres_dsn" ]] || fail "$deployment_target 运行态 app-server POSTGRES_DSN 不符合登记数据库合同"
    unset runtime_trial_app_env runtime_app_dsn
    ok "$deployment_target 运行态容器名、project、端口、PostgreSQL 挂载和数据环境身份一致"
  fi

  runtime_app_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$app_cid" 2>/dev/null || true)"
  runtime_auth_sms_mode_count="$(printf '%s\n' "$runtime_app_env" | awk -F= '$1 == "APP_AUTH_SMS_MODE" { count++ } END { print count + 0 }')"
  runtime_auth_sms_mode="$(printf '%s\n' "$runtime_app_env" | awk -F= '$1 == "APP_AUTH_SMS_MODE" { value = $0; sub(/^[^=]*=/, "", value) } END { print value }')"
  runtime_auth_sms_mode="$(trim "$runtime_auth_sms_mode" | tr '[:upper:]' '[:lower:]')"
  [[ "$runtime_auth_sms_mode_count" == "1" && "$runtime_auth_sms_mode" == "$app_auth_sms_mode" ]] || fail "app-server 运行态 APP_AUTH_SMS_MODE 与受控 env 不一致"
  if [[ -n "$expected_auth_sms_mode" ]]; then
    [[ "$runtime_auth_sms_mode" == "$expected_auth_sms_mode" ]] || fail "app-server 运行态 APP_AUTH_SMS_MODE 与 yoyoosun 运行合同不一致"
    ok "运行态 SMS 模式匹配合同: mode=$expected_auth_sms_mode"
  fi
  runtime_bootstrap_admin_once="$(printf '%s\n' "$runtime_app_env" | awk -F= '$1 == "BOOTSTRAP_ADMIN_ONCE" { value = $0; sub(/^[^=]*=/, "", value) } END { print value }')"
  runtime_bootstrap_admin_once="$(trim "$runtime_bootstrap_admin_once" | tr '[:upper:]' '[:lower:]')"
  [[ "$runtime_bootstrap_admin_once" == "false" ]] || fail "app-server 稳态运行时 BOOTSTRAP_ADMIN_ONCE 必须为 false"
  if printf '%s\n' "$runtime_app_env" | awk -F= '$1 == "APP_ADMIN_PASSWORD" { found = 1 } END { exit !found }'; then
    fail "app-server 稳态运行时不得保留 APP_ADMIN_PASSWORD"
  fi
  ok "运行态 admin bootstrap secret 已清理且 once=false"

  runtime_app_user="$(docker inspect --format '{{.Config.User}}' "$app_cid" 2>/dev/null || true)"
  runtime_app_user="$(trim "$runtime_app_user")"
  [[ -n "$runtime_app_user" ]] || fail "app-server 运行态未声明非 root 用户"
  if [[ "$runtime_app_user" == "0" || "$runtime_app_user" == 0:* || "$runtime_app_user" == "root" || "$runtime_app_user" == root:* ]]; then
    fail "app-server 运行态禁止使用 root: runtime_user=$runtime_app_user"
  fi
  runtime_app_uid="$(docker exec "$app_cid" id -u 2>/dev/null || true)"
  runtime_app_uid="$(trim "$runtime_app_uid")"
  [[ "$runtime_app_uid" =~ ^[1-9][0-9]*$ ]] || fail "app-server 运行态 uid 必须是非 root 数字：runtime_uid=${runtime_app_uid:-missing}"
  ok "运行态 app-server 使用非 root 用户: $runtime_app_user (uid=$runtime_app_uid)"

  runtime_security_opt="$(docker inspect --format '{{json .HostConfig.SecurityOpt}}' "$app_cid" 2>/dev/null || true)"
  [[ "$runtime_security_opt" == *seccomp* ]] || fail "app-server 运行态未加载 Chromium seccomp profile"
  [[ "$runtime_security_opt" != *unconfined* ]] || fail "app-server 运行态禁止关闭 seccomp / AppArmor"
  ok "运行态 app-server 已加载受控 Chromium seccomp profile"

  if [[ "$profile" == "customer-trial-acceptance" ]]; then
    runtime_pdf_warmup="$(printf '%s\n' "$runtime_app_env" | awk -F= '$1 == "ERP_PDF_WARMUP" { value = $0; sub(/^[^=]*=/, "", value) } END { print value }')"
    runtime_pdf_warmup="$(trim "$runtime_pdf_warmup" | tr '[:upper:]' '[:lower:]')"
    [[ "$runtime_pdf_warmup" == "async" ]] || fail "app-server 运行态 ERP_PDF_WARMUP 必须为 async：runtime=${runtime_pdf_warmup:-missing}"
    ok "运行态 ERP_PDF_WARMUP=async"
    pdf_runtime_checked=1

    chromium_dockerfile="$root_dir/server/Dockerfile"
    [[ -f "$chromium_dockerfile" ]] || fail "缺少 Chromium 版本真源: $chromium_dockerfile"
    expected_chromium_version="$(sed -nE 's/^ARG CHROMIUM_VERSION=([^[:space:]]+)$/\1/p' "$chromium_dockerfile" | head -n1)"
    [[ -n "$expected_chromium_version" ]] || fail "server/Dockerfile 缺少 CHROMIUM_VERSION exact pin"
    runtime_chromium_version="$(docker exec "$app_cid" dpkg-query -W '-f=${Version}' chromium 2>/dev/null || true)"
    runtime_chromium_version="$(trim "$runtime_chromium_version")"
    runtime_chromium_common_version="$(docker exec "$app_cid" dpkg-query -W '-f=${Version}' chromium-common 2>/dev/null || true)"
    runtime_chromium_common_version="$(trim "$runtime_chromium_common_version")"
    [[ -n "$runtime_chromium_version" ]] || fail "app-server 无法读取 Chromium dpkg 版本"
    [[ -n "$runtime_chromium_common_version" ]] || fail "app-server 无法读取 chromium-common dpkg 版本"
    [[ "$runtime_chromium_version" == "$expected_chromium_version" ]] || fail "app-server Chromium 版本不匹配：runtime=$runtime_chromium_version expected=$expected_chromium_version"
    [[ "$runtime_chromium_common_version" == "$expected_chromium_version" ]] || fail "app-server chromium-common 版本不匹配：runtime=$runtime_chromium_common_version expected=$expected_chromium_version"
    ok "运行态 Chromium / chromium-common 版本与 Docker exact pin 一致: $runtime_chromium_version"
    chromium_runtime_checked=1
  fi

  if command -v curl >/dev/null 2>&1; then
    app_port="$(value_of APP_HTTP_PORT)"
    app_port="${app_port:-8300}"
    curl -fsS "http://127.0.0.1:${app_port}/healthz" >/dev/null || fail "healthz 失败"
    curl -fsS "http://127.0.0.1:${app_port}/readyz" >/dev/null || fail "readyz 失败"
    ok "healthz / readyz 通过"
    runtime_health_ready_checked=1
    if [[ -n "$expected_auth_sms_mode" ]]; then
      auth_capabilities_response="$(curl -fsS \
        -H 'Content-Type: application/json' \
        -d '{"jsonrpc":"2.0","id":"production-preflight","method":"capabilities","params":{}}' \
        "http://127.0.0.1:${app_port}/rpc/auth" || true)"
      if ! printf '%s' "$auth_capabilities_response" | jq -se '
        length == 1 and (.[0] | .result.code == 0 and .result.data.sms_login == {
          enabled: true, mode: "provider", mock_delivery: false, disabled_reason: ""
        })
      ' >/dev/null; then
        fail "auth.capabilities 未匹配 yoyoosun provider 运行合同"
      fi
      unset auth_capabilities_response
      ok "auth.capabilities 已读回 provider/enabled/not-mock"
      sms_provider_runtime_checked=1
    fi
  else
    warn "未找到 curl，跳过 healthz / readyz"
  fi
fi

assert_env_source_unchanged
if [[ -n "$out_file" ]]; then
  receipt_checks=()
  [[ "$env_required_keys_checked" -eq 1 ]] && receipt_checks+=(env-required-keys)
  [[ "$production_boundaries_checked" -eq 1 ]] && receipt_checks+=(production-boundaries)
  [[ "$compose_and_migration_checked" -eq 1 ]] && receipt_checks+=(compose-and-migration)
  [[ "$compose_runtime_services_checked" -eq 1 ]] && receipt_checks+=(compose-runtime-services)
  [[ "$runtime_health_ready_checked" -eq 1 ]] && receipt_checks+=(runtime-health-ready)
  [[ "$sms_provider_runtime_checked" -eq 1 ]] && receipt_checks+=(sms-provider-runtime)
  [[ "$pdf_runtime_checked" -eq 1 ]] && receipt_checks+=(pdf-runtime)
  [[ "$chromium_runtime_checked" -eq 1 ]] && receipt_checks+=(chromium-runtime)
  (
    [[ ! -L "$out_file" && ! -d "$out_file" ]] || fail "--out 必须是普通文件路径且不能是符号链接"
    receipt_temporary="$(mktemp "$(dirname "$out_file")/.production-preflight.XXXXXX")" || fail "无法准备回执临时文件"
    trap 'rm -f -- "$receipt_temporary"' EXIT
    jq -en --slurpfile contract "$script_dir/release-evidence-contract.json" \
      --arg target "${deployment_target:-unregistered}" --arg mode "$mode" \
      --arg profile "$profile" --arg commit "$expected_release" \
      --arg generated "$(date -u '+%Y-%m-%dT%H:%M:%S.000Z')" \
      --args '
        (if ($contract | length) == 1 then $contract[0] else error("invalid receipt contract JSON") end) as $contract |
        (reduce $ARGS.positional[] as $check ([]; if index($check) == null then . + [$check] else . end)) as $checks |
        if (($contract.profiles | [.[]] | index($profile)) == null or
            ($checks | length) == 0 or
            any($checks[]; . as $check | ($contract.preflightChecks | [.[]] | index($check)) == null))
        then error("invalid preflight receipt contract") else
          {evidenceContract: $contract.evidenceContract, kind: "production-preflight",
           generatedAt: $generated, deploymentTarget: $target, mode: $mode, profile: $profile,
           productCommit: (if $commit == "" then null else $commit end),
           checks: [$checks[] | {id: ., status: "passed"}],
           summary: {total: ($checks | length), passed: ($checks | length), failed: 0},
           redaction: {containsSecrets: false, containsRawCustomerRows: false, containsFullDsn: false}}
        end
      ' "${receipt_checks[@]}" >"$receipt_temporary" || fail "生成脱敏回执失败"
    mv -f -- "$receipt_temporary" "$out_file" || fail "原子写入脱敏回执失败"
  )
  ok "脱敏 JSON 回执已写入: $out_file"
fi
echo "[production-preflight] all checks passed"
