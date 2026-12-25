#!/usr/bin/env bash
set -euo pipefail

CALLER_DIR="$(pwd -P)"
ROOT_DIR="$(git rev-parse --show-toplevel)"
if [[ -n "${GIT_INDEX_FILE:-}" && "$GIT_INDEX_FILE" != /* ]]; then
  export GIT_INDEX_FILE="$CALLER_DIR/$GIT_INDEX_FILE"
fi
cd "$ROOT_DIR"

STAGED_FILES=()
while IFS= read -r -d '' file; do
  STAGED_FILES+=("$file")
done < <(git --no-optional-locks -c diff.autoRefreshIndex=false diff --cached --no-renames --name-only --diff-filter=ACDMT -z --)

if [[ "${#STAGED_FILES[@]}" -eq 0 ]]; then
  exit 0
fi

echo "[pre-commit] 检查暂存 diff"
git --no-optional-locks -c diff.autoRefreshIndex=false diff --cached --check

INDEX_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/plush-pre-commit-index.XXXXXX")"
INDEX_ROOT="$(cd "$INDEX_ROOT" && pwd -P)"
GIT_DIR_PATH="$(git rev-parse --absolute-git-dir)"
cleanup() {
  rm -rf "$INDEX_ROOT"
}
trap cleanup EXIT

# 所有后续检查都读取同一份 index 快照。这样其他 checker/config 的
# 未暂存 WIP 既不能放宽本次提交，也不会让 partial staging 被误检为 worktree 内容。
git checkout-index --all --prefix="$INDEX_ROOT/"
export GIT_DIR="$GIT_DIR_PATH"
export GIT_WORK_TREE="$INDEX_ROOT"
cd "$INDEX_ROOT"

echo "[pre-commit] 检查 required 文件的暂存状态与 executable bit"
node "$INDEX_ROOT/scripts/qa/gate-profiles.mjs" \
  --profile fast --source index-transition --baseline HEAD

echo "[pre-commit] 检查暂存 Ent schema 与 Atlas migration 同步"
SKIP_DB_GUARD=0 \
  bash "$INDEX_ROOT/scripts/qa/db-guard.sh" --index-transition

echo "[pre-commit] 检查错误码生成同步"
bash "$INDEX_ROOT/scripts/qa/error-code-sync.sh"

echo "[pre-commit] 检查暂存错误码"
ERROR_CODE_GUARD_STAGED_ONLY=1 bash "$INDEX_ROOT/scripts/qa/error-codes.sh"

RPC_CONTRACTS_REQUIRED="$(
  node --input-type=module - "${STAGED_FILES[@]}" <<'NODE'
import { requiresRPCContractCheck } from './scripts/lib/rpc-contract-review.mjs'
process.stdout.write(requiresRPCContractCheck(process.argv.slice(2)) ? 'yes' : 'no')
NODE
)"
if [[ "$RPC_CONTRACTS_REQUIRED" == "yes" ]]; then
  echo "[pre-commit] 检查暂存接口目录、字段合同、样例与生成物同步"
  node "$INDEX_ROOT/scripts/gen-public-contracts.mjs" --check
  echo "[pre-commit] 检查暂存接口消费者引用"
  NODE_PATH="$ROOT_DIR/web/node_modules${NODE_PATH:+:$NODE_PATH}" node "$INDEX_ROOT/scripts/qa/public-contract-consumers.mjs"
fi

echo "[pre-commit] 扫描暂存内容中的密钥"
SECRETS_STRICT=1 SECRETS_STAGED_ONLY=1 bash "$INDEX_ROOT/scripts/qa/secrets.sh"

SHELL_TARGETS=()
YAML_TARGETS=()
GO_TARGETS=()
WEB_TARGETS=()
RUN_GO_ALL=0
RUN_DEV_PAGE_GOVERNANCE=0

add_go_target() {
  local target="$1"
  local existing
  for existing in "${GO_TARGETS[@]:-}"; do
    [[ "$existing" == "$target" ]] && return
  done
  GO_TARGETS+=("$target")
}

for file in "${STAGED_FILES[@]}"; do
  case "$file" in
  web/src/*.js | web/src/*.jsx | web/src/*.mjs)
    [[ -f "$file" ]] && WEB_TARGETS+=("${file#web/}")
    ;;
  esac

  case "$file" in
  web/src/dev-workbench/DevWorkbenchRoutes.jsx | \
    web/src/dev-workbench/pages/* | \
    web/src/dev-workbench/styles/* | \
    web/src/dev-workbench/components/DevPageNav.jsx | \
    web/src/dev-workbench/config/devHub.mjs | \
    web/src/dev-workbench/config/devRoutes.mjs | \
    web/scripts/style-l1/scenarios.mjs | \
    web/scripts/style-l1/dev*Scenarios.mjs)
    RUN_DEV_PAGE_GOVERNANCE=1
    ;;
  esac

  case "$file" in
  scripts/*.sh | .githooks/pre-commit | .githooks/pre-push | .githooks/commit-msg)
    [[ -f "$file" ]] && SHELL_TARGETS+=("$file")
    ;;
  esac

  case "$file" in
  *.yml | *.yaml)
    case "$file" in
    web/pnpm-lock.yaml | web/node_modules/* | web/build/* | server/bin/* | .playwright-cli/*) ;;
    *) YAML_TARGETS+=("$file") ;;
    esac
    ;;
  esac

  case "$file" in
  server/go.mod | server/go.sum | .golangci.yml | .golangci.yaml | .golangci.toml | .golangci.json)
    RUN_GO_ALL=1
    ;;
  server/*.go)
    relative="${file#server/}"
    directory="$(dirname "$relative")"
    if [[ "$directory" == "." ]]; then
      add_go_target "./"
    elif [[ -d "server/$directory" ]]; then
      add_go_target "./$directory"
    fi
    ;;
  esac
done

if [[ "$RUN_DEV_PAGE_GOVERNANCE" -eq 1 ]]; then
  echo "[pre-commit] 检查 DEV 菜单与页面治理合同"
  node "$INDEX_ROOT/scripts/qa/lib/node-test-process.mjs" --timeout-ms 120000 -- --test "$INDEX_ROOT/scripts/qa/dev-page-governance.test.mjs"
fi

DIAGRAM_TEST="$(node scripts/qa/lib/diagram-gate.mjs "${STAGED_FILES[@]}")"
MOBILE_LONG_LIST_SCENARIOS="$(node scripts/qa/mobile-long-list-scenarios.mjs "${STAGED_FILES[@]}")"
if [[ "${#WEB_TARGETS[@]}" -gt 0 || -n "$MOBILE_LONG_LIST_SCENARIOS" || -n "$DIAGRAM_TEST" ]]; then
  if [[ -e "$INDEX_ROOT/web/node_modules" || -L "$INDEX_ROOT/web/node_modules" ]]; then
    echo "[pre-commit] 前端依赖必须来自工作区安装，不能进入暂存快照" >&2
    exit 1
  fi
  ln -s "$ROOT_DIR/web/node_modules" "$INDEX_ROOT/web/node_modules"
fi

if [[ "${#WEB_TARGETS[@]}" -gt 0 ]]; then
  echo "[pre-commit] 检查暂存前端代码与测试（零 warning）"
  if [[ ! -f "$INDEX_ROOT/web/node_modules/eslint/bin/eslint.js" ]]; then
    echo "[pre-commit] 缺少前端依赖，请先执行 pnpm --dir web install --frozen-lockfile" >&2
    exit 1
  fi
  (
    cd "$INDEX_ROOT/web"
    node node_modules/eslint/bin/eslint.js --max-warnings=0 "${WEB_TARGETS[@]}"
  )
fi

if [[ -n "$DIAGRAM_TEST" ]]; then
  echo "[pre-commit] 检查暂存图源、连线和标签"
  node scripts/qa/run-test-gate.mjs --kind node --label diagram-index -- node --test --test-reporter=tap "$DIAGRAM_TEST"
fi

if [[ "${#SHELL_TARGETS[@]}" -gt 0 ]]; then
  echo "[pre-commit] 检查暂存 shell 文件格式"
  SHFMT_STRICT=1 SHFMT_CHECK=1 bash "$INDEX_ROOT/scripts/qa/shfmt.sh" "${SHELL_TARGETS[@]}"

  echo "[pre-commit] 运行 shellcheck"
  SHELLCHECK_STRICT=1 bash "$INDEX_ROOT/scripts/qa/shellcheck.sh" "${SHELL_TARGETS[@]}"
fi

if [[ "$RUN_GO_ALL" -eq 1 || "${#GO_TARGETS[@]}" -gt 0 ]]; then
  if [[ "$RUN_GO_ALL" -eq 1 ]]; then
    GO_TARGETS=(./...)
  fi
  echo "[pre-commit] 检测到 Go 改动，运行 go vet"
  bash "$INDEX_ROOT/scripts/qa/go-vet.sh" "${GO_TARGETS[@]}"

  echo "[pre-commit] 检测到 Go 改动，运行 golangci-lint"
  GOLANGCI_STRICT=1 GOLANGCI_ONLY_NEW=1 \
    bash "$INDEX_ROOT/scripts/qa/golangci-lint.sh" "${GO_TARGETS[@]}"
fi

if [[ "${#YAML_TARGETS[@]}" -gt 0 ]]; then
  echo "[pre-commit] 检查暂存 YAML"
  YAMLLINT_STRICT=1 bash "$INDEX_ROOT/scripts/qa/yamllint.sh" "${YAML_TARGETS[@]}"
fi

if [[ -n "$MOBILE_LONG_LIST_SCENARIOS" ]]; then
  echo "[pre-commit] 浏览器检查暂存手机长列表 $MOBILE_LONG_LIST_SCENARIOS"
  if [[ ! -f "$INDEX_ROOT/web/node_modules/playwright/cli.js" ]]; then
    echo "[pre-commit] 缺少前端依赖，请先执行 pnpm --dir web install --frozen-lockfile" >&2
    exit 1
  fi
  (
    port="$(node scripts/dev-ports.mjs --find-free-aux-port)"
    cd "$INDEX_ROOT/web"
    # Always exercise the indexed app with browser fixtures and a private Vite port.
    STYLE_L1_BASE_URL='' STYLE_L1_START_AT='' HEADED=0 STYLE_L1_BROWSER=chromium \
      STYLE_L1_SCENARIO_MAX_ATTEMPTS=1 STYLE_L1_CONTINUE_ON_FAILURE=0 \
      STYLE_L1_PORT="$port" STYLE_L1_SCENARIOS="$MOBILE_LONG_LIST_SCENARIOS" \
      STYLE_L1_OUTPUT_DIR="$INDEX_ROOT/output/playwright/mobile-long-lists" \
      API_ORIGIN=http://127.0.0.1:1 ERP_DEV_RUNTIME_CHECKS=0 ERP_DEV_RECOVERY_MODE='' \
      node scripts/styleL1.mjs
  )
fi

echo "[pre-commit] 完成（check-only，未修改或重新暂存文件）"
