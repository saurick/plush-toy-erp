#!/usr/bin/env bash
set -euo pipefail
export GIT_OPTIONAL_LOCKS=0

print_help() {
  cat <<'USAGE'
用法:
  bash scripts/qa/fast.sh [--file <仓库相对路径> ...]
  本地明确限定为 ERP 页面、移动页面或服务端数据实现时，省略控制台内部自检。

作用:
  执行开发期高频检查。scripts/ 下的 Node 测试按显式 fast/database/
  browser/release/resource_sensitive 分组登记；本入口只运行 fast 组。

检查内容:
  repository: AGENTS 体积、DB migration、错误码和项目边界守卫
  scripts: fast 显式测试组 + 关键可执行脚本语法/运行时边界
  web: 关键配置与 smoke 合同测试 -> lint -> css
  server: go test ./internal/... ./pkg/...（存在即测）

边界:
  本入口不接受 SKIP_*；database/browser/release/resource_sensitive 组由
  full/strict 或显式 profile 运行，避免开发期重复执行重型门禁。
USAGE
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  print_help
  exit 0
fi

# 只接受明确的业务实现范围。未知路径、混合范围、CI 和完整门禁保留全集。
business_only=0
if (($# > 0)) && [[ -z "${CI:-}${GITLAB_CI:-}${QA_FAST_GATE_PROFILE:-}" && "${QA_FAST_SCOPE:-complete}" == complete ]]; then
  business_only=1
fi
while (($#)); do
  if [[ "$1" != --file || -z "${2:-}" || "$2" == /* || "$2" == -* || "/$2/" == */../* ]]; then
    print_help >&2
    exit 2
  fi
  case "$2" in
  server/internal/data/model/* | *generated* | *[Cc]ontract* | *[Mm]igration* | *[Ss]chema*) business_only=0 ;;
  web/src/erp/pages/*.jsx | web/src/erp/mobile/*.jsx | server/internal/data/*.go | server/pkg/*.go) ;;
  *) business_only=0 ;;
  esac
  shift 2
done

fast_scope="${QA_FAST_SCOPE:-complete}"
node_test_profile="${QA_NODE_TEST_PROFILE:-fast}"
case "$fast_scope:$node_test_profile" in
complete:fast | base:parallel_safe | base:ci_lanes) ;;
*)
  echo "[qa:fast] status=incomplete reason=invalid_composition scope=$fast_scope node_profile=$node_test_profile"
  exit 2
  ;;
esac

if [[ "$node_test_profile" == "ci_lanes" ]]; then
  if [[ "${GITLAB_CI:-}" != "true" ||
    "${CI_PROJECT_PATH:-}" != "saurick/plush-toy-erp" ||
    "${CI_DEFAULT_BRANCH:-}" != "main" ||
    "${CI_COMMIT_BRANCH:-}" != "main" ||
    "${CI_COMMIT_REF_PROTECTED:-}" != "true" ||
    "${CI_JOB_NAME:-}" != "quality_node" ||
    "${QA_CI_NODE_LANES:-}" != "verified" ||
    ! "${CI_COMMIT_SHA:-}" =~ ^[0-9a-f]{40}$ ]]; then
    echo "[qa:fast] status=incomplete reason=untrusted_ci_node_lanes"
    exit 2
  fi
fi

ROOT_DIR="$(git rev-parse --show-toplevel)"
cd "$ROOT_DIR"

# ROOT_DIR pins the shared PostgreSQL contract; ShellCheck scans it separately.
# shellcheck disable=SC1091
source "$ROOT_DIR/scripts/qa/critical-postgres-tests.sh"

if ! command -v node >/dev/null 2>&1; then
  echo "[qa:fast] 未找到 node，请先安装 Node.js"
  exit 1
fi

# ROOT_DIR pins the repository helper; ShellCheck cannot resolve this dynamic path.
# shellcheck disable=SC1091
source "$ROOT_DIR/scripts/lib/pnpm.sh"
require_project_node "$ROOT_DIR"
PNPM_BIN="$(resolve_project_pnpm "$ROOT_DIR")"

if ! command -v go >/dev/null 2>&1; then
  echo "[qa:fast] 未找到 go，请先安装 Go"
  exit 1
fi

# ROOT_DIR pins the timing helper; ShellCheck cannot resolve this dynamic path.
# shellcheck source=scripts/qa/lib/stage-timing.sh
# shellcheck disable=SC1091
source "$ROOT_DIR/scripts/qa/lib/stage-timing.sh"

fast_gate_profile="${QA_FAST_GATE_PROFILE:-}"
case "$fast_gate_profile" in
"" | full | strict) ;;
*)
  echo "[qa:fast] status=incomplete reason=invalid_parent_gate profile=$fast_gate_profile"
  exit 2
  ;;
esac

qa_fast_run() {
  local substep_id="$1"
  shift
  if [[ -n "$fast_gate_profile" ]]; then
    qa_run_substep "$fast_gate_profile" shared "$substep_id" "$@"
  else
    "$@"
  fi
}

qa_fast_repository_guards() {
  bash "$ROOT_DIR/scripts/qa/agents-size.sh"

  echo "[qa:fast] 运行 T0 diff whitespace 检查"
  git --no-optional-locks -c diff.autoRefreshIndex=false diff --check
  git --no-optional-locks -c diff.autoRefreshIndex=false diff --cached --check

  echo "[qa:fast] 检查阶段与模块版本命名"
  node "$ROOT_DIR/scripts/qa/phase-label-boundaries.mjs"

  bash "$ROOT_DIR/scripts/qa/db-guard.sh"

  bash "$ROOT_DIR/scripts/qa/error-code-sync.sh"
  node "$ROOT_DIR/scripts/gen-public-contracts.mjs" --check
  echo "[qa:fast] 核对已登记接口文档样例的实际执行结果"
  node "$ROOT_DIR/scripts/gen-public-contracts.mjs" --verify-examples

  echo "[qa:fast] 运行错误码魔法数字检查"
  bash "$ROOT_DIR/scripts/qa/error-codes.sh"
}

qa_fast_node_tests() {
  if [[ "$node_test_profile" == "ci_lanes" ]]; then
    echo "[qa:fast] 核对 scripts Node 内部分片回执"
    node "$ROOT_DIR/scripts/qa/ci-node-test-lane.mjs" \
      --aggregate \
      --dir output/ci/node-lanes
  else
    echo "[qa:fast] 运行 scripts Node 显式测试组 profile=$node_test_profile"
    if ((business_only)); then
      echo "[qa:fast] 本地业务范围，保留生产隔离和安全检查"
      node "$ROOT_DIR/scripts/qa/run-node-tests.mjs" --profile "$node_test_profile" --local-business
    else
      node "$ROOT_DIR/scripts/qa/run-node-tests.mjs" --profile "$node_test_profile"
    fi
  fi
}

qa_fast_script_boundaries() {
  echo "[qa:fast] 运行关键脚本语法检查"
  for script in \
    "$ROOT_DIR/scripts/qa/customer-config-effective-session-probe.mjs" \
    "$ROOT_DIR/scripts/qa/trial-account-rbac.mjs" \
    "$ROOT_DIR/web/scripts/trialDemoAccountBrowserSmoke.mjs"; do
    node --check "$script"
  done

  echo "[qa:fast] 运行行业模板候选边界检查"
  node "$ROOT_DIR/scripts/qa/industry-template-boundaries.mjs"

  echo "[qa:fast] 运行多客户私有化复制边界检查"
  node "$ROOT_DIR/scripts/qa/private-deployment-boundaries.mjs"

  echo "[qa:fast] 运行 yoyoosun 私有化部署资料包检查"
  node "$ROOT_DIR/scripts/deploy/deployment-package-lint.mjs" --customer yoyoosun
}

qa_fast_customer_config() {
  echo "[qa:fast] 运行客户配置边界检查"
  node "$ROOT_DIR/scripts/qa/customer-config-boundaries.mjs"

  echo "[qa:fast] 运行客户配置包结构检查"
  node "$ROOT_DIR/scripts/qa/customer-package-lint.mjs" --customer demo
  node "$ROOT_DIR/scripts/qa/customer-package-lint.mjs" --customer demo --mode compile
  node "$ROOT_DIR/scripts/qa/customer-package-lint.mjs" --customer yoyoosun
  node "$ROOT_DIR/scripts/qa/customer-package-lint.mjs" --customer yoyoosun --mode compile

  echo "[qa:fast] 运行客户配置静态索引合同测试"
  node "$ROOT_DIR/scripts/qa/run-test-gate.mjs" \
    --kind node --label customer-index -- \
    node --test --test-reporter=tap "$ROOT_DIR/config/customers/index.test.mjs"

  echo "[qa:fast] 运行全部登记客户配置的 preview manifest 检查"
  node "$ROOT_DIR/scripts/qa/customer-config-runtime-manifest.mjs" --all --mode preview
}

node "$ROOT_DIR/scripts/qa/gate-profiles.mjs" --profile fast
qa_fast_run repository_guards qa_fast_repository_guards
qa_fast_run node_tests qa_fast_node_tests
qa_fast_run script_boundaries qa_fast_script_boundaries
qa_fast_run customer_config qa_fast_customer_config

if [[ "$fast_scope" == "base" ]]; then
  echo "[qa:fast] scope=base status=component_complete Web 全量与 server 全量由 full 同轮覆盖"
  exit 0
fi

echo "[qa:fast] 运行 web 关键合同测试"
web_tests=(
  "$ROOT_DIR/web/src/common/components/sharedComponentBoundaries.test.mjs"
  "$ROOT_DIR/web/scripts/navigationControls.test.mjs"
  "$ROOT_DIR/web/src/common/components/modal/AppModal.test.mjs"
  "$ROOT_DIR/web/src/erp/utils/selectControlContract.test.mjs"
  "$ROOT_DIR/web/src/erp/utils/adminProfileSync.test.mjs"
  "$ROOT_DIR/web/src/erp/utils/adminProfileProjection.test.mjs"
  "$ROOT_DIR/web/src/erp/utils/adminProfileRuntime.test.mjs"
  "$ROOT_DIR/web/src/erp/utils/adminProfileAccess.test.mjs"
  "$ROOT_DIR/web/src/erp/utils/adminProfileNavigation.test.mjs"
  "$ROOT_DIR/web/src/erp/utils/adminProfileLayoutContract.test.mjs"
  "$ROOT_DIR/web/src/erp/config/entryConfig.test.mjs"
  "$ROOT_DIR/web/src/erp/config/menuPermissions.test.mjs"
  "$ROOT_DIR/web/src/erp/config/seedData.test.mjs"
  "$ROOT_DIR/web/src/erp/config/workflowStatus.test.mjs"
  "$ROOT_DIR/web/src/erp/config/printTemplates.test.mjs"
  "$ROOT_DIR/web/scripts/trialDemoAccountBrowserSmoke.test.mjs"
  "$ROOT_DIR/web/scripts/realLoginSmokeShared.test.mjs"
  "$ROOT_DIR/web/scripts/mobileAuthLoginRouteSmoke.test.mjs"
  "$ROOT_DIR/web/scripts/purchaseReceiptRealWriteBrowserE2E.test.mjs"
  "$ROOT_DIR/web/scripts/startWebDev.test.mjs"
  "$ROOT_DIR/web/dev-server/devServerSecurity.test.mjs"
)
if ((! business_only)); then
  web_tests+=(
    "$ROOT_DIR/web/src/dev-workbench/config/devWorkspaceTools.test.mjs"
    "$ROOT_DIR/web/src/dev-workbench/config/devCoverageOperation.test.mjs"
    "$ROOT_DIR/web/src/dev-workbench/config/devTestingOperation.test.mjs"
    "$ROOT_DIR/web/src/dev-workbench/config/devTesting.test.mjs"
    "$ROOT_DIR/web/src/dev-workbench/config/devDocs.test.mjs"
    "$ROOT_DIR/web/src/dev-workbench/config/devUIDesign.test.mjs"
    "$ROOT_DIR/web/src/dev-workbench/config/devCustomerConfig.test.mjs"
    "$ROOT_DIR/web/src/dev-workbench/config/devDataPreparation.test.mjs"
    "$ROOT_DIR/web/src/dev-workbench/config/devDatabaseMigration.test.mjs"
    "$ROOT_DIR/web/src/dev-workbench/config/devDelivery.test.mjs"
    "$ROOT_DIR/web/dev-server/devWorkbenchPlugins.test.mjs"
    "$ROOT_DIR/web/dev-server/devQaCoveragePlugin.test.mjs"
    "$ROOT_DIR/web/dev-server/devQaTestingPlugin.test.mjs"
    "$ROOT_DIR/web/dev-server/devDataPreparationPlugin.test.mjs"
    "$ROOT_DIR/web/dev-server/devDatabaseMigrationRuntime.test.mjs"
    "$ROOT_DIR/web/dev-server/devDatabaseMigrationPlugin.test.mjs"
    "$ROOT_DIR/web/dev-server/devDeliveryBridgePlugin.test.mjs"
    "$ROOT_DIR/web/src/dev-workbench/styles/dev-version-center.test.mjs"
  )
fi
node "$ROOT_DIR/scripts/qa/run-test-gate.mjs" \
  --kind node --label web-contracts -- \
  node --test --test-reporter=tap "${web_tests[@]}"

echo "[qa:fast] 运行 web 静态检查"
(
  cd "$ROOT_DIR/web"
  "$PNPM_BIN" lint
  "$PNPM_BIN" css
)

echo "[qa:fast] 运行 server 快速检查"
(
  cd "$ROOT_DIR/server"
  node "$ROOT_DIR/scripts/qa/run-test-gate.mjs" \
    --kind go --label server-quick \
    --exclude-skip-pattern "${CRITICAL_POSTGRES_TEST_PATTERN}|^TestTemplatePDFChromium(?:Security|Lifecycle)Integration$" -- \
    go test -count=1 -json \
    -skip "${CRITICAL_POSTGRES_TEST_PATTERN}|^TestTemplatePDFChromium(?:Security|Lifecycle)Integration$" \
    ./internal/... ./pkg/...
)

echo "[qa:fast] 完成"
