#!/usr/bin/env bash
set -euo pipefail

# 完整主线已有独立浏览器分片。文档和 MR 仅在图源命中时复验同一几何场景。
[[ "$CI_JOB_ID" =~ ^[0-9]+$ ]]
case "$CI_JOB_NAME" in
quality_docs)
  export PLAYWRIGHT_RUNTIME_ARCHIVE_DIR="$CI_PROJECT_DIR/output/cache/gitlab/playwright-runtime"
  export PLAYWRIGHT_BROWSERS_PATH="$CI_PROJECT_DIR/output/runtime/gitlab/playwright-$CI_JOB_ID"
  node scripts/qa/ci-playwright-runtime.mjs materialize
  installed=false
  # shellcheck disable=SC2329
  cleanup() {
    local result=$?
    trap - EXIT
    if [[ "$installed" == true ]]; then
      sudo -n /usr/local/sbin/plush-chromium-sandbox remove "$CI_JOB_ID" || result=1
    fi
    node scripts/qa/ci-playwright-runtime.mjs cleanup || result=1
    exit "$result"
  }
  trap cleanup EXIT
  chrome_path="$(node -p "require('./web/node_modules/playwright').chromium.executablePath()")"
  sudo -n /usr/local/sbin/plush-chromium-sandbox install "$CI_JOB_ID" "$(dirname "$chrome_path")/chrome_sandbox"
  installed=true
  export CHROME_DEVEL_SANDBOX="/usr/local/sbin/chrome-devel-sandbox-$CI_JOB_ID"
  ;;
quality_affected)
  # MR 的 Chromium 由外层 Job 安装和清理。
  test -x "$CHROME_DEVEL_SANDBOX"
  ;;
*) exit 2 ;;
esac

port="$(node scripts/dev-ports.mjs --find-free-aux-port)"
STYLE_L1_BASE_URL='' STYLE_L1_START_AT='' STYLE_L1_BROWSER=chromium HEADED=0 \
  STYLE_L1_SCENARIO_MAX_ATTEMPTS=1 STYLE_L1_SCENARIOS=dev-diagram-geometry \
  STYLE_L1_PORT="$port" STYLE_L1_OUTPUT_DIR="$CI_PROJECT_DIR/output/ci/diagram" \
  pnpm --dir web style:l1
test -s output/ci/diagram/diagram-geometry.json
