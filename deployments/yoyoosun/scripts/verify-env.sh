#!/usr/bin/env bash
set -euo pipefail

print_help() {
  cat <<'USAGE'
用法:
  bash deployments/yoyoosun/scripts/verify-env.sh --example
  bash deployments/yoyoosun/scripts/verify-env.sh --env-file /secure/path/yoyoosun/.env

作用:
  校验 yoyoosun env 样例或受控运行时 .env。

说明:
  --example 允许 placeholder。
  --env-file 会阻断 placeholder 和危险生产配置。
  登记目标同时传入 --deployment-target 和 --compose-override，由正式预检核对目标身份。
USAGE
}

mode=""
env_file=""
target=""
override=""

while [[ $# -gt 0 ]]; do
  case "$1" in
  --example)
    [[ -z "$mode" ]] || {
      echo "[verify-env] 校验模式不能混用或重复指定" >&2
      exit 1
    }
    mode="example"
    env_file="deployments/yoyoosun/env/.env.example"
    shift
    ;;
  --env-file)
    [[ -z "$mode" ]] || {
      echo "[verify-env] 校验模式不能混用或重复指定" >&2
      exit 1
    }
    [[ -n "${2:-}" && "$2" != -* ]] || {
      echo "[verify-env] --env-file 必须提供文件路径" >&2
      exit 1
    }
    mode="runtime"
    env_file="${2:-}"
    shift 2
    ;;
  --deployment-target)
    [[ -z "$target" && -n "${2:-}" ]] || exit 1
    target="$2"
    shift 2
    ;;
  --compose-override)
    [[ -z "$override" && -n "${2:-}" ]] || exit 1
    override="$2"
    shift 2
    ;;
  -h | --help)
    print_help
    exit 0
    ;;
  *)
    echo "[verify-env] 不支持的参数: $1"
    print_help
    exit 1
    ;;
  esac
done

if [[ -z "$mode" || -z "$env_file" ]] ||
  { [[ -n "$target" || -n "$override" ]] && [[ "$mode" != runtime || -z "$target" || -z "$override" ]]; }; then
  print_help
  exit 1
fi

root_dir="$(CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
cd "$root_dir"

# The shared preflight checks identity and placeholders on the same private snapshot.
args=(--expected-customer yoyoosun)
if [[ "$mode" == "example" ]]; then
  args+=(--example "$env_file")
else
  args+=(--env-file "$env_file")
  if [[ -n "$target" ]]; then
    args+=(--deployment-target "$target" --compose-override "$override")
  fi
fi
bash scripts/deploy/production-preflight.sh "${args[@]}"

echo "[verify-env] ok: $env_file ($mode)"
