#!/usr/bin/env bash
set -euo pipefail

print_help() {
  cat <<'USAGE'
用法:
  bash scripts/qa/yamllint.sh [YAML 文件...]

作用:
  检查 YAML 语法与风格。
  - 传入参数：仅检查指定 YAML 文件
  - 不传参数：默认只检查变更 YAML（基线模式）
  - 设置 YAMLLINT_ALL=1：检查受 Git 跟踪的 YAML 和未忽略的新 YAML

环境变量:
  SKIP_YAMLLINT=1   跳过检查
  YAMLLINT_STRICT=1 未安装 yamllint 时阻断
  YAMLLINT_ALL=1    排除忽略项和依赖锁文件
  QA_BASE_RANGE=... 指定 diff 范围（例：origin/main...HEAD）
USAGE
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  print_help
  exit 0
fi

ROOT_DIR="$(git rev-parse --show-toplevel)"
cd "$ROOT_DIR"

if [[ "${SKIP_YAMLLINT:-0}" == "1" ]]; then
  echo "[qa:yamllint] SKIP_YAMLLINT=1，跳过"
  exit 0
fi

strict="${YAMLLINT_STRICT:-0}"
if ! command -v yamllint >/dev/null 2>&1; then
  echo "[qa:yamllint] 未安装 yamllint"
  if [[ "$strict" == "1" ]]; then
    echo "[qa:yamllint] YAMLLINT_STRICT=1，阻断"
    exit 1
  fi
  echo "[qa:yamllint] 跳过"
  exit 0
fi

is_yaml_ignored() {
  local file="$1"
  case "$file" in
  .git/* | web/node_modules/* | web/build/* | server/bin/* | web/pnpm-lock.yaml | .playwright-cli/*)
    return 0
    ;;
  *)
    return 1
    ;;
  esac
}

yaml_paths=('*.yml' '*.yaml')
list_candidates() {
  if [[ $# -gt 0 ]]; then
    printf '%s\0' "$@"
  elif [[ "${YAMLLINT_ALL:-0}" == "1" ]]; then
    git --no-optional-locks ls-files -z --cached --others --exclude-standard -- "${yaml_paths[@]}"
  else
    local range="${QA_BASE_RANGE:-}" upstream
    if [[ -z "$range" ]] && upstream="$(git rev-parse --abbrev-ref --symbolic-full-name "@{upstream}" 2>/dev/null)"; then
      range="${upstream}...HEAD"
    fi
    if [[ -n "$range" ]]; then
      git --no-optional-locks -c diff.autoRefreshIndex=false diff --name-only -z "$range" -- "${yaml_paths[@]}"
    fi
    git --no-optional-locks -c diff.autoRefreshIndex=false diff --name-only -z -- "${yaml_paths[@]}"
    git --no-optional-locks -c diff.autoRefreshIndex=false diff --cached --name-only -z -- "${yaml_paths[@]}"
    git --no-optional-locks ls-files -z --others --exclude-standard -- "${yaml_paths[@]}"
  fi
}

# Keep Git failures visible and preserve paths containing spaces or non-ASCII characters.
candidates="$(mktemp)"
trap 'rm -f "$candidates"' EXIT
list_candidates "$@" | LC_ALL=C sort -zu >"$candidates"
targets=()
while IFS= read -r -d '' f; do
  f="${f#./}"
  [[ ! -L "$f" ]] || {
    echo "[qa:yamllint] 拒绝链接文件: $f" >&2
    exit 1
  }
  [[ -f "$f" ]] || continue
  if ! is_yaml_ignored "$f"; then
    targets+=("$f")
  fi
done <"$candidates"

if [[ "${#targets[@]}" -eq 0 ]]; then
  echo "[qa:yamllint] 未发现可检查 YAML，跳过"
  exit 0
fi

yamllint_args=(-s)
if [[ -f "$ROOT_DIR/.yamllint" ]]; then
  yamllint_args+=(-c "$ROOT_DIR/.yamllint")
fi

yamllint "${yamllint_args[@]}" -- "${targets[@]}"

echo "[qa:yamllint] 通过（${#targets[@]} 个文件）"
