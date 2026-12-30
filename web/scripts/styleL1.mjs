import assert from 'node:assert/strict'
import net from 'node:net'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, webkit } from 'playwright'
import playwrightPackage from 'playwright/package.json' with { type: 'json' }
import { defaultStyleL1Directory, STYLE_L1_RESULTS_FILE } from './style-l1/browserReport.mjs'
import { assertVisibleDiagrams } from './style-l1/diagramGeometryScenario.mjs'
import { createBusinessActionAssertions } from './style-l1/businessActionAssertions.mjs'
import { createBusinessListAssertions } from './style-l1/businessListAssertions.mjs'
import { createDashboardAssertions } from './style-l1/dashboardAssertions.mjs'
import {
  assertPermissionSectionVisualSeparation,
  assertPermissionChecklistItemLayout,
} from './style-l1/permissionAssertions.mjs'
import {
  assertAntdModalCentered,
  assertAppAlertDialogLayout,
  assertAdminRoleModalLayout,
  assertVisibleModalInputFocusStyle,
} from './style-l1/modalAssertions.mjs'
import {
  assertAdminLoginLayout,
  assertAdminLoginSmsHintLayout,
  assertAdminLoginSmsCodeErrorHintSpacing,
} from './style-l1/loginAssertions.mjs'
import {
  assertERPThemeMode,
  assertDevPageUsesGlobalThemeOnly,
  clickERPThemeOption,
  assertThemeReadable,
  assertLoginSegmentedReadable,
  assertDarkThemeContrast,
  assertDarkThemeNeutralInteractions,
  assertDarkLoadingState,
  assertDarkAntdStateSurfaces,
} from './style-l1/themeAssertions.mjs'
import {
  waitForPath,
  expectHeading,
  expectButton,
  expectNoButton,
  expectText,
  assertTextAbsent,
  assertNoHorizontalOverflow,
} from './style-l1/pageAssertions.mjs'
import { assertTabSpacing } from './style-l1/controlAffordanceAssertions.mjs'
import {
  assertBusinessMainTableHasNoOperationColumn,
  checkRenderedBusinessTables,
  checkBusinessToolbarWrapping,
  checkPageTabHierarchy,
  assertBusinessMainTableInitialSelectionEmpty,
  assertBusinessMainTableSortableColumns,
  assertBusinessHeaderHasNoSectionTitle,
  assertBusinessHeaderCompact,
} from './style-l1/businessTableAssertions.mjs'
import {
  assertVisibleInputControlRadius,
  assertVisibleAffixInputIsolation,
  assertVisibleControlPlaceholdersFit,
  assertVisibleRoundedInputWrapperClipping,
  assertVisibleInputFocusRingNotClipped,
  assertVisibleInputTextVerticalRhythm,
  assertVisibleBusinessFormControlHeight,
  assertVisibleDateFilterGeometry,
  assertMobileEditableInputSize,
} from './style-l1/inputControlAssertions.mjs'

import {
  createMockAdminToken,
  installAdminDisabledRpcMocks,
  installAdminAuthExpiredRpcMocks,
  installAdminRpcMocks,
} from './style-l1/adminRpcMocks.mjs'
import {
  assertNoUnconfiguredFocusStyle,
  isAcceptedFocusBorder,
  isLightSurfaceColor,
} from './style-l1/colorAssertions.mjs'
import { createPrintAssertions } from './style-l1/printAssertions.mjs'
import { createBusinessFormModalAssertions } from './style-l1/businessFormModalAssertions.mjs'
import { createPurchaseReceiptAssertions } from './style-l1/purchaseReceiptAssertions.mjs'

import { createStyleL1Scenarios } from './style-l1/scenarios.mjs'
import { installDeliverySummaryRoute } from './style-l1/devVersionCenterScenarios.mjs'
import { registerTemporary } from '../../scripts/qa/lib/temporary-output.mjs'
import { rotateWebOutputs } from '../../scripts/qa/output-rotation.mjs'
import { loadDevPorts } from '../../scripts/dev-ports.mjs'
import { browserGroup } from '../../scripts/qa/lib/browser-evidence.mjs'
import { startBrowserSampling } from './style-l1/browserResources.mjs'
import { checkPreviewColdStart } from './style-l1/previewColdStart.mjs'

const webDir = path.resolve(import.meta.dirname, '..')
const repoRoot = path.resolve(webDir, '..')
const devPorts = loadDevPorts(repoRoot)
const browserName = resolveStyleL1BrowserName(process.env.STYLE_L1_BROWSER)
const browserType = browserName === 'webkit' ? webkit : chromium
const outputDir = resolveStyleL1OutputDirectory(
  repoRoot,
  webDir,
  process.env.STYLE_L1_OUTPUT_DIR,
  browserName
)
const devServerPort = Number(process.env.STYLE_L1_PORT || devPorts.style)
const externalBaseURL = String(process.env.STYLE_L1_BASE_URL || '').trim()
const baseURL = externalBaseURL || `http://127.0.0.1:${devServerPort}`
const headless = process.env.HEADED !== '1'
const scenarioFilter = new Set(
  String(process.env.STYLE_L1_SCENARIOS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
)
const scenarioStartAt = String(process.env.STYLE_L1_START_AT || '').trim()
const scenarioMaxAttempts = resolveStyleL1ScenarioMaxAttempts(
  process.env.STYLE_L1_SCENARIO_MAX_ATTEMPTS
)

export function resolveStyleL1BrowserName(value, env = process.env) {
  const name = String(value || 'chromium').trim()
  assert(
    ['chromium', 'webkit', 'chrome'].includes(name),
    '[style:l1] STYLE_L1_BROWSER 只能是 chromium、webkit 或 chrome'
  )
  assert(
    name !== 'chrome' || !(env.CI || env.GITLAB_CI),
    '[style:l1] 系统 Chrome 仅用于本地兼容性复验'
  )
  return name
}

// 原生全屏下 Chromium 按宿主窗口命中滚轮，单独模拟页面视口会让右侧画布无法滚动。
export function headlessWindowArgs(scenarios) {
  const sizes = scenarios.map(({ viewport }) => viewport).filter(Boolean)
  if (!sizes.length) return []
  const width = Math.max(...sizes.map((size) => size.width))
  const height = Math.max(...sizes.map((size) => size.height))
  return [`--window-size=${width},${height}`]
}

export function getStyleL1ContextOptions(scenario, env = process.env) {
  const phoneViewport = scenario.viewport?.width <= 600
  const options = {
    viewport: scenario.viewport,
    deviceScaleFactor: scenario.deviceScaleFactor ?? 1,
    isMobile: scenario.isMobile ?? phoneViewport,
    hasTouch: scenario.hasTouch ?? phoneViewport,
  }
  if (
    (scenario.path?.startsWith('/__dev') || scenario.visitsDevWorkbench === true) &&
    env.PLUSH_DEV_OPERATOR_USERNAME &&
    env.PLUSH_DEV_OPERATOR_PASSWORD
  ) {
    options.httpCredentials = {
      username: env.PLUSH_DEV_OPERATOR_USERNAME,
      password: env.PLUSH_DEV_OPERATOR_PASSWORD,
    }
  }
  return options
}

export function resolveStyleL1ScenarioMaxAttempts(value) {
  const normalized = String(value || '').trim()
  if (!normalized) return 2
  assert.match(
    normalized,
    /^[12]$/u,
    '[style:l1] STYLE_L1_SCENARIO_MAX_ATTEMPTS 只能是 1 或 2'
  )
  return Number(normalized)
}

export function resolveStyleL1OutputDirectory(
  projectRoot,
  projectWebDir,
  value,
  browser = 'chromium'
) {
  const normalized = String(value || '').trim()
  if (!normalized) {
    return defaultStyleL1Directory(projectWebDir, browser)
  }
  const resolved = path.resolve(normalized)
  const managedOutputRoot = path.resolve(projectRoot, 'output')
  const relative = path.relative(managedOutputRoot, resolved)
  assert(
    relative &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative),
    '[style:l1] STYLE_L1_OUTPUT_DIR 必须位于项目 managed output 根内'
  )
  return resolved
}

let devServerProcess = null
let devServerProcessGroupID = null
let devServerLogs = ''
let activeBrowser = null
let runtimeCleanupPromise = null

async function cleanupStyleL1Runtime() {
  runtimeCleanupPromise ||= (async () => {
    const browser = activeBrowser
    activeBrowser = null
    try {
      await browser?.close()
    } finally {
      await stopDevServer()
    }
  })()
  return runtimeCleanupPromise
}

export function installStyleL1TerminationHandlers({
  processRef = process,
  cleanup = cleanupStyleL1Runtime,
  exit = (code) => processRef.exit(code),
} = {}) {
  let interruptedSignal = ''
  let shutdownPromise = null
  const interrupt = (signal) => {
    if (interruptedSignal) return
    interruptedSignal = signal
    shutdownPromise ||= Promise.resolve()
      .then(() => cleanup())
      .then(
        () => exit(interruptedSignal === 'SIGINT' ? 130 : 143),
        () => exit(1)
      )
  }
  const onSigterm = () => interrupt('SIGTERM')
  const onSigint = () => interrupt('SIGINT')
  processRef.on('SIGTERM', onSigterm)
  processRef.on('SIGINT', onSigint)
  return Object.freeze({
    dispose() {
      processRef.removeListener('SIGTERM', onSigterm)
      processRef.removeListener('SIGINT', onSigint)
    },
    get shutdownPromise() {
      return shutdownPromise
    },
    get signal() {
      return interruptedSignal
    },
  })
}

const { assertBusinessFormModalKeyboardRecovery } =
  createBusinessFormModalAssertions({
    assert,
  })

const {
  assertPrintPreviewPopup,
  assertPrintCenterPreviewPopup,
  assertEditablePrintWorkspacePopupRefresh,
  assertPrintWorkspacePaginationStyle,
  assertProcessingContractPaperRowCount,
  assertProcessingContractSignatureLayout,
  assertContractTableHeadersStaySingleLine,
  assertWorkspaceContinuedPageMargin,
  assertMaterialContractMetaAlignment,
  assertContractTableEditableAlignment,
  assertMaterialContractLineCellsWrapLongValues,
  assertMaterialDetailLineCellsWrapLongValues,
  assertPrintTemplateLongBusinessValuesStayInsidePaper,
  assertContractTotalCellsWrapLargeNumbers,
  assertMaterialContractPrintMediaIgnoresResponsiveBreakpoints,
} = createPrintAssertions({
  baseURL,
  outputDir,
  expectText,
  isIgnorableDevServerError,
})

const {
  gotoScenarioPath,
  assertNoDashboardCenterLocalRefreshButton,
  assertDashboardMetricInteractionSemantics,
  assertDarkDashboardLinkButtonsUnboxed,
  assertMobileTaskRefreshFeedback,
  assertDashboardTaskBoardLayout,
  assertTaskActionDrawerLayout,
  assertMobileTaskMainNavigation,
  assertMobileTaskInitialSkeleton,
  assertMobileTaskBossDoneList,
  assertMobileTaskDarkDetailReadable,
} = createDashboardAssertions({ outputDir, baseURL })

const {
  assertOrderLifecycleActionsConsolidated,
  _assertBusinessSelectionActionBarBoxModel,
  assertBusinessListEmptySearchState,
  assertShellRefreshButton,
  assertNoDuplicatedAdminPageTitle,
  verifyBusinessModuleColumnOrderDialog,
  verifySourceImportPicker,
  assertBusinessToolbarDisabledButtons,
  assertBusinessPageRefreshEntrypoint,
  assertBusinessModuleToolbarControlStyle,
  assertPaginationSizeChangerFocusStyle,
  assertRowSelectionClearsAfterCancel,
} = createBusinessListAssertions({ outputDir })

const {
  verifyBusinessActionFormModal,
  assertProcessSuggestionOptions,
  assertOutsourcingProcessSelectOptions,
  assertOperationalFactModalViewport,
  verifyBusinessRowDoubleClickModal,
  closeBusinessFormModal,
} = createBusinessActionAssertions({ outputDir })

export function getScenarios() {
  return createStyleL1Scenarios({
    assert,
    assertAntdModalCentered,
    assertAdminLoginLayout,
    assertAdminLoginSmsCodeErrorHintSpacing,
    assertAdminLoginSmsHintLayout,
    assertAdminRoleModalLayout,
    assertAppAlertDialogLayout,
    assertBusinessHeaderHasNoSectionTitle,
    assertBusinessHeaderCompact,
    assertBusinessListEmptySearchState,
    assertBusinessMainTableHasNoOperationColumn,
    assertBusinessMainTableInitialSelectionEmpty,
    assertBusinessMainTableSortableColumns,
    assertBusinessModuleToolbarControlStyle,
    assertBusinessPageRefreshEntrypoint,
    assertBusinessToolbarDisabledButtons,
    assertContractTableEditableAlignment,
    assertContractTableHeadersStaySingleLine,
    assertContractTotalCellsWrapLargeNumbers,
    assertDarkAntdStateSurfaces,
    assertDarkDashboardLinkButtonsUnboxed,
    assertDarkLoadingState,
    assertDarkThemeContrast,
    assertDarkThemeNeutralInteractions,
    assertDashboardMetricInteractionSemantics,
    assertDashboardTaskBoardLayout,
    assertDevPageUsesGlobalThemeOnly,
    assertERPThemeMode,
    assertEditablePrintWorkspacePopupRefresh,
    assertLineItemsUnifiedHorizontalScroll,
    assertLoginSegmentedReadable,
    assertMaterialContractLineCellsWrapLongValues,
    assertMaterialDetailLineCellsWrapLongValues,
    assertPrintTemplateLongBusinessValuesStayInsidePaper,
    assertMaterialContractMetaAlignment,
    assertMaterialContractPrintMediaIgnoresResponsiveBreakpoints,
    assertMobileTaskBossDoneList,
    assertMobileTaskDarkDetailReadable,
    assertMobileTaskInitialSkeleton,
    assertMobileTaskMainNavigation,
    assertMobileTaskRefreshFeedback,
    assertNoDashboardCenterLocalRefreshButton,
    assertNoDuplicatedAdminPageTitle,
    assertNoHorizontalOverflow,
    assertOperationalFactModalViewport,
    assertOrderLifecycleActionsConsolidated,
    assertOutsourcingProcessSelectOptions,
    assertPaginationSizeChangerFocusStyle,
    assertPermissionChecklistItemLayout,
    assertPermissionSectionVisualSeparation,
    assertPrintCenterPreviewPopup,
    assertPrintPreviewPopup,
    assertPrintWorkspacePaginationStyle,
    assertProcessSuggestionOptions,
    assertProcessingContractPaperRowCount,
    assertProcessingContractSignatureLayout,
    assertBusinessFormModalKeyboardRecovery,
    assertPurchaseReceiptRowItemCount,
    assertRowSelectionClearsAfterCancel,
    assertShellRefreshButton,
    assertTaskActionDrawerLayout,
    assertTextAbsent,
    assertThemeReadable,
    assertVisibleModalInputFocusStyle,
    assertWorkspaceContinuedPageMargin,
    clickERPThemeOption,
    closeBusinessFormModal,
    expectButton,
    expectHeading,
    expectNoButton,
    expectText,
    gotoScenarioPath,
    isLightSurfaceColor,
    outputDir,
    path,
    selectPurchaseReceiptRow,
    verifyBusinessActionFormModal,
    verifyBusinessModuleColumnOrderDialog,
    verifyBusinessRowDoubleClickModal,
    verifySourceImportPicker,
    waitForPath,
    webDir,
  })
}

// 不输出断言原值、请求地址、用户目录或页面快照。只保留排障所需的步骤、分类和源码位置。
export function styleFailureSummary(error, group, name, step) {
  const text = String(error?.stack || error)
  const reason = [
    [/Execution context was destroyed|navigation interrupted|重新导航|预览打断|预览替换/u, '页面重载或导航中断'],
    [/Timeout|timed out|超时/iu, '等待超时'],
    [/ERR_NETWORK_CHANGED|ERR_CONNECTION|ECONNRESET|ENOTFOUND/u, '网络连接中断'],
    [/ENOSPC/u, '磁盘空间不足'],
    [/EACCES|EPERM/u, '权限不足'],
    [/AssertionError|ERR_ASSERTION/u, '断言未通过'],
    [/Target .*closed|browser .*closed/iu, '页面或浏览器已关闭'],
  ].find(([pattern]) => pattern.test(text))?.[1] || (step === 'report' ? '报告写入失败' : '执行异常')
  const site = text.match(/\bat [^\n]*?\/web\/scripts\/((?:style-l1\/)?[\w.-]+\.mjs:\d+:\d+)/u)?.[1]
  return `[style:l1:failure] group=${group} id=${name} reason=${reason} source=${site || 'unknown'} step=${step}`
}

// 主线 CI 将布局和图形各分一组，其他场景保留目录顺序和原有的串行关系。
export async function runStyleL1Groups(scenarios, { parallel, execute, save, onGroup, continueOnFailure = false }) {
  const groups = new Map()
  for (const [index, scenario] of scenarios.entries()) {
    const key = parallel ? browserGroup(scenario.name) : 'main'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push({ index, scenario })
  }
  const epoch = performance.now()
  const results = []
  let writing = Promise.resolve()
  let failure
  const stop = (error) => { failure ??= error instanceof Error ? error : new Error(String(error)) }
  await Promise.all([...groups].map(async ([group, entries]) => {
    const startMs = Math.round(performance.now() - epoch)
    let completed = 0
    for (const { index, scenario } of entries) {
      if (failure) break
      try {
        const evidence = await execute(scenario)
        results[index] = { ...evidence, status: 'passed' }
        completed++
        console.log(`[style:l1] passed ${scenario.name}`)
      } catch (error) {
        const detail = parallel ? styleFailureSummary(error, group, scenario.name, 'scenario') : String(error?.stack || error)
        results[index] = { status: 'failed', error: detail }
        if (parallel) console.error(detail)
        if (!parallel && continueOnFailure) console.error(results[index].error)
        else stop(error)
      }
      results[index].name = scenario.name
      results[index].recordedAt = new Date().toISOString()
      // 完成顺序不影响报告顺序。即使某组失败，也要等已开始的场景关闭上下文并写完报告。
      const snapshot = results.filter(Boolean)
      writing = writing.then(() => save(snapshot)).catch((error) => {
        console.error(styleFailureSummary(error, group, scenario.name, 'report'))
        stop(error)
      })
      await writing
    }
    if (parallel) {
      const endMs = Math.round(performance.now() - epoch)
      onGroup?.({ id: group, startMs, endMs, passed: completed, scenarios: entries.map(({ scenario }) => scenario.name) })
      console.log(`[style:l1:group] id=${group} passed=${completed} selected=${entries.length} durationMs=${endMs - startMs}`)
    }
  }))
  if (failure) throw failure
  return results
}

async function main() {
  await fs.mkdir(outputDir, { recursive: true })
  const scenarios = getScenarios()
  const scenarioNames = new Set(scenarios.map((scenario) => scenario.name))
  if (!scenarioFilter.size || scenarioFilter.has('dev-diagram-geometry')) {
    const { assertDiagramSources } = await import('./style-l1/diagramGeometrySources.mjs')
    assertDiagramSources(scenarioNames)
  }
  const missingScenarioNames = [...scenarioFilter].filter(
    (name) => !scenarioNames.has(name)
  )
  assert.deepEqual(
    missingScenarioNames,
    [],
    `[style:l1] STYLE_L1_SCENARIOS 包含不存在的场景: ${missingScenarioNames.join(
      ', '
    )}\n可用场景: ${scenarios.map((scenario) => scenario.name).join(', ')}`
  )
  assert(
    !(scenarioFilter.size > 0 && scenarioStartAt),
    '[style:l1] STYLE_L1_SCENARIOS 与 STYLE_L1_START_AT 不能同时使用'
  )
  const scenarioStartIndex = scenarioStartAt
    ? scenarios.findIndex((scenario) => scenario.name === scenarioStartAt)
    : -1
  assert(
    !scenarioStartAt || scenarioStartIndex >= 0,
    `[style:l1] STYLE_L1_START_AT 场景不存在: ${scenarioStartAt}`
  )
  const selectedScenarios =
    scenarioFilter.size > 0
      ? scenarios.filter((scenario) => scenarioFilter.has(scenario.name))
      : scenarioStartAt
        ? scenarios.slice(scenarioStartIndex)
        : scenarios
  assert(
    selectedScenarios.length > 0,
    `[style:l1] 未匹配到场景: ${
      scenarioStartAt || [...scenarioFilter].join(', ')
    }`
  )
  if (scenarioStartAt) {
    console.log(
      `[style:l1] start_at=${scenarioStartAt} selected=${selectedScenarios.length}/${scenarios.length}`
    )
  }

  const parallel = process.argv.includes('--ci-parallel')
  if (parallel) {
    assert(scenarioFilter.size && !externalBaseURL && headless && browserName === 'chromium' && scenarioMaxAttempts === 1,
      '[style:l1] CI 并行检查要求明确的场景清单、自有服务、无头 Chromium 和单次执行')
    assert.equal(selectedScenarios.length, scenarioFilter.size, '[style:l1] CI 场景登记不能重复')
  }

  const stopSampling = parallel ? await startBrowserSampling() : null
  let failed = false
  try {
    if (!externalBaseURL) {
      await assertPortAvailable(devServerPort)
      console.log(
        `[style:l1] target=self-host worktree=${webDir} port=${devServerPort}`
      )
      devServerProcess = startDevServer(parallel)
      devServerProcessGroupID = await verifyDevServerProcessGroup()
      await waitForServer(baseURL)
      await assertDevServerPortOwnership(devServerProcessGroupID)
    } else {
      console.log(`[style:l1] target=external base_url=${externalBaseURL}`)
    }

    activeBrowser = await browserType.launch({
      headless,
      channel: browserName === 'chrome' ? 'chrome' : undefined,
      args:
        browserType === chromium
          ? [
              ...(headless ? headlessWindowArgs(selectedScenarios) : []),
              '--no-proxy-server',
              '--proxy-bypass-list=<-loopback>',
              // Route-fulfilled fixture documents have no trustworthy IP address
              // space, so Chromium can block their same-runner Vite socket.
              '--disable-features=LocalNetworkAccessChecks',
            ]
          : [],
    })
    const browserVersion = activeBrowser.version()
    console.log(`[style:l1] browser=${browserName} version=${browserVersion}`)
    const groups = []
    const coldStart = parallel ? await checkPreviewColdStart(activeBrowser, baseURL, getStyleL1ContextOptions({
      viewport: { width: 1440, height: 900 }, visitsDevWorkbench: true,
    })) : null
    const metadata = {
      browser: browserName,
      browserVersion,
      playwrightVersion: playwrightPackage.version,
      selectedCount: selectedScenarios.length,
    }
    const results = await runStyleL1Groups(selectedScenarios, {
      parallel,
      onGroup: (group) => groups.push(group),
      continueOnFailure: process.env.STYLE_L1_CONTINUE_ON_FAILURE === '1',
      execute: (scenario) => runScenario(activeBrowser, scenario),
      save: (entries) => fs.writeFile(
        path.join(outputDir, STYLE_L1_RESULTS_FILE),
        JSON.stringify(entries.map((entry) => ({ ...metadata, ...entry })), null, 2)
      ),
    })
    const failed = results.filter((item) => item.status === 'failed')
    assert.equal(
      failed.length,
      0,
      `[style:l1] ${failed.length} / ${results.length} 个场景失败；详见 scenario-results.json`
    )
    if (parallel) {
      const resources = await stopSampling()
      await fs.writeFile(path.join(outputDir, 'browser-run.json'), JSON.stringify({ coldStart, groups, resources }))
      console.log(`[style:l1:resources] samples=${resources.samples} peakTreeRssMiB=${resources.peakTreeRssMiB} peakTreeCpuPercent=${resources.peakTreeCpuPercent}`)
    }
    console.log(`[style:l1] 通过，共验证 ${selectedScenarios.length} 个场景`)
  } catch (error) {
    failed = true
    if (parallel) await stopSampling().catch(() => console.error('[style:l1:failure] step=sampling'))
    throw error
  } finally {
    await cleanupStyleL1Runtime().catch((error) => {
      if (!failed) throw error
      console.error('[style:l1:failure] step=cleanup')
    })
  }
}

function startDevServer(parallel) {
  const child = spawn(
    'pnpm',
    [
      'exec',
      'vite',
      ...(parallel ? ['--force'] : []),
      '--config',
      'vite.config.mjs',
      '--host',
      '127.0.0.1',
      '--port',
      String(devServerPort),
      '--strictPort',
    ],
    {
      cwd: webDir,
      env: {
        ...process.env,
        BROWSER: 'none',
        ERP_VITE_PORT: String(devServerPort),
        ERP_VITE_HMR_CLIENT_PORT: String(devServerPort),
        VITE_RELEASE_VERSION: 'yoyoosun-20260810-20c96d38-amd64',
        VITE_GIT_SHA: '20c96d3819429361a35d2551b63b211f055de37e',
      },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  )

  child.stdout.on('data', (chunk) => {
    devServerLogs += chunk.toString()
  })
  child.stderr.on('data', (chunk) => {
    devServerLogs += chunk.toString()
  })

  child.on('exit', (code) => {
    if (code !== null && code !== 0) {
      devServerLogs += `\n[vite exited with code ${code}]`
    }
  })

  return child
}

async function stopDevServer() {
  if (!devServerProcess) {
    return
  }

  if (devServerProcessGroupID) {
    await terminateOwnedProcessGroup(devServerProcessGroupID)
  } else if (devServerProcess.exitCode === null) {
    // Group ownership is not yet verified only when startup failed before the
    // detached child could be inspected. In that narrow path, kill the direct
    // child only; never infer ownership from a port or an unverified PID.
    devServerProcess.kill('SIGTERM')
    await Promise.race([
      new Promise((resolve) => devServerProcess.once('exit', resolve)),
      delay(3000),
    ])
    if (devServerProcess.exitCode === null) {
      devServerProcess.kill('SIGKILL')
      await delay(500)
    }
  }

  devServerProcess.stdout?.destroy()
  devServerProcess.stderr?.destroy()
  devServerProcess.unref()
  devServerProcess = null
  devServerProcessGroupID = null
}

function signalOwnedProcessGroup(
  processGroupID,
  signal,
  { permissionDeniedIsGone = false } = {}
) {
  try {
    process.kill(-processGroupID, signal)
    return true
  } catch (error) {
    if (error?.code === 'ESRCH') return false
    // After a successful signal, macOS can report EPERM while the terminated
    // group is being reaped. At that point the verified group is no longer
    // ours to signal; treating it as gone also prevents hitting a reused PGID.
    if (permissionDeniedIsGone && error?.code === 'EPERM') return false
    throw error
  }
}

export function isOwnedProcessGroupAlive(processGroupID) {
  assert(
    Number.isInteger(processGroupID) && processGroupID > 0,
    `[style:l1] invalid owned process group: ${processGroupID}`
  )
  return signalOwnedProcessGroup(processGroupID, 0)
}

async function waitForOwnedProcessGroupExit(
  processGroupID,
  { timeoutMs, pollIntervalMs }
) {
  const deadline = Date.now() + timeoutMs
  while (
    signalOwnedProcessGroup(processGroupID, 0, {
      permissionDeniedIsGone: true,
    })
  ) {
    if (Date.now() >= deadline) return false
    await delay(Math.min(pollIntervalMs, Math.max(1, deadline - Date.now())))
  }
  return true
}

export async function terminateOwnedProcessGroup(
  processGroupID,
  { termGraceMs = 3000, killGraceMs = 1000, pollIntervalMs = 25 } = {}
) {
  if (!isOwnedProcessGroupAlive(processGroupID)) {
    return { signal: null }
  }

  signalOwnedProcessGroup(processGroupID, 'SIGTERM')
  if (
    await waitForOwnedProcessGroupExit(processGroupID, {
      timeoutMs: termGraceMs,
      pollIntervalMs,
    })
  ) {
    return { signal: 'SIGTERM' }
  }

  signalOwnedProcessGroup(processGroupID, 'SIGKILL')
  if (
    await waitForOwnedProcessGroupExit(processGroupID, {
      timeoutMs: killGraceMs,
      pollIntervalMs,
    })
  ) {
    return { signal: 'SIGKILL' }
  }

  throw new Error(
    `[style:l1] owned process group ${processGroupID} survived SIGKILL`
  )
}

function assertPortAvailable(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', (error) => {
      reject(
        new Error(
          `[style:l1] self-host port ${port} is unavailable before Vite start: ${error.message}`
        )
      )
    })
    server.listen(port, '127.0.0.1', () => {
      server.close((error) => {
        if (error) reject(error)
        else resolve()
      })
    })
  })
}

export function listDevServerPortPIDs(
  processGroupID,
  { port = devServerPort, timeoutMs = 5000, spawnProcess = spawn } = {}
) {
  assert(Number.isInteger(processGroupID) && processGroupID > 0)
  assert(Number.isInteger(port) && port > 0 && port <= 65535)
  return new Promise((resolve, reject) => {
    // The free-port probe and strict loopback bind establish an exclusive
    // listener. Inspect its verified group without scanning unrelated macOS
    // descriptors, which can block inside proc_pidfdinfo.
    const child = spawnProcess('lsof', [
      '-nP',
      '-a',
      `-g${processGroupID}`,
      `-iTCP:${port}`,
      '-sTCP:LISTEN',
      '-t',
    ])
    let output = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      child.stdout?.destroy()
      child.stderr?.destroy()
      child.unref()
      reject(new Error('[style:l1] owned listener lookup timed out'))
    }, timeoutMs)
    child.stdout.on('data', (chunk) => {
      output += chunk.toString()
    })
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (code !== 0 && code !== 1) {
        reject(new Error(`lsof exited with code ${code}`))
        return
      }
      resolve(
        output
          .split('\n')
          .map((item) => Number(item.trim()))
          .filter((pid) => Number.isInteger(pid) && pid > 0)
      )
    })
  })
}

function processGroupID(pid) {
  return new Promise((resolve, reject) => {
    const child = spawn('ps', ['-o', 'pgid=', '-p', String(pid)])
    let output = ''
    child.stdout.on('data', (chunk) => {
      output += chunk.toString()
    })
    child.once('error', reject)
    child.once('close', (code) => {
      const value = Number(output.trim())
      if (code !== 0 || !Number.isInteger(value) || value <= 0) {
        reject(new Error(`cannot resolve process group for pid ${pid}`))
        return
      }
      resolve(value)
    })
  })
}

async function verifyDevServerProcessGroup() {
  const expectedGroup = devServerProcess?.pid
  assert(
    Number.isInteger(expectedGroup) && expectedGroup > 0,
    '[style:l1] self-host child PID is unavailable'
  )
  const childGroup = await processGroupID(expectedGroup)
  assert.equal(
    childGroup,
    expectedGroup,
    `[style:l1] self-host child is not the leader of its detached process group: pid=${expectedGroup} pgid=${childGroup}`
  )
  return expectedGroup
}

async function assertDevServerPortOwnership(expectedGroup) {
  const listenerPIDs = await listDevServerPortPIDs(expectedGroup)
  assert(
    listenerPIDs.length > 0,
    `[style:l1] no listener found for self-host port ${devServerPort}`
  )
  const listenerGroups = await Promise.all(
    listenerPIDs.map((pid) => processGroupID(pid))
  )
  assert(
    listenerGroups.every((group) => group === expectedGroup),
    `[style:l1] self-host port ownership mismatch: expected pgid=${expectedGroup}, listeners=${listenerPIDs
      .map((pid, index) => `${pid}:${listenerGroups[index]}`)
      .join(',')}`
  )
  console.log(
    `[style:l1] self-host ownership verified pid=${expectedGroup} port=${devServerPort}`
  )
}

async function waitForServer(url) {
  const deadline = Date.now() + 30_000
  let lastError = 'server did not become ready'

  while (Date.now() < deadline) {
    if (devServerProcess?.exitCode !== null) {
      throw new Error(
        `[style:l1] 前端预览进程已退出，无法继续使用可能残留的旧服务\n最近 vite 输出：\n${tailLogs(devServerLogs)}`
      )
    }

    try {
      const response = await fetch(url, {
        redirect: 'manual',
      })
      if (response.ok || response.status === 302 || response.status === 304) {
        return
      }
      lastError = `unexpected status ${response.status}`
    } catch (error) {
      lastError = error.message
      if (await canConnectToLocalServer(url)) {
        return
      }
    }
    await delay(300)
  }

  throw new Error(
    `[style:l1] 无法启动前端预览：${lastError}\n最近 vite 输出：\n${tailLogs(devServerLogs)}`
  )
}

function canConnectToLocalServer(url) {
  return new Promise((resolve) => {
    let settled = false
    const { hostname, port, protocol } = new URL(url)
    if (protocol !== 'http:' && protocol !== 'https:') {
      resolve(false)
      return
    }

    const socket = net.createConnection({
      host: hostname,
      port: Number(port || (protocol === 'https:' ? 443 : 80)),
    })
    const timeout = setTimeout(() => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(false)
    }, 500)

    socket.once('connect', () => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      socket.end()
      resolve(true)
    })
    socket.once('error', () => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      resolve(false)
    })
  })
}

async function runScenario(browser, scenario) {
  let lastError = null
  const startedAt = Math.round(performance.now())

  for (let attempt = 1; attempt <= scenarioMaxAttempts; attempt += 1) {
    try {
      const gestureEvidence = await runScenarioOnce(browser, scenario)
      console.log(
        `[style:l1:scenario] id=${scenario.name} status=passed durationMs=${Math.max(
          0,
          Math.round(performance.now()) - startedAt
        )} attempts=${attempt}`
      )
      return gestureEvidence
    } catch (error) {
      lastError = error
      if (
        attempt === scenarioMaxAttempts ||
        !isRetryableScenarioFailure(error)
      ) {
        break
      }

      const reason = String(error?.message || error).split('\n')[0]
      const retryMessage = `[style:l1] retry ${scenario.name} ${attempt + 1}/${scenarioMaxAttempts}: ${reason}`
      const retryEvidence = `${retryMessage}\n${error?.stack || error}`
      console.warn(retryEvidence)
      devServerLogs += `\n${retryEvidence}\n`
      await delay(500 * attempt)
    }
  }

  throw new Error(
    `[style:l1] 场景失败: ${scenario.name}\n${lastError?.stack || lastError?.message || lastError}\n最近 vite 输出：\n${tailLogs(devServerLogs)}`
  )
}

async function runScenarioOnce(browser, scenario) {
  const context = await browser.newContext(getStyleL1ContextOptions(scenario))
  let result
  try {
    result = await verifyScenarioContext(context, scenario)
  } catch (error) {
    await context.close().catch((cause) => console.error(styleFailureSummary(cause, browserGroup(scenario.name), scenario.name, 'cleanup')))
    throw error
  }
  await context.close()
  return result
}

export async function installScenarioRpcMocks(page, scenario) {
  const mockOptions = {
    baseURL,
    adminProfileOverride: scenario.adminProfile,
    themeMode: scenario.themeMode,
    effectiveSessionOverride: scenario.effectiveSession,
    workflowTaskFixtures: scenario.workflowTaskFixtures,
    workflowProcessContextFixtures: scenario.workflowProcessContextFixtures,
    approvalSettingsMode: scenario.approvalSettingsMode,
    productionOrderReleased: scenario.productionOrderReleased,
    workflowSourceTaskProducerFixtures: scenario.workflowSourceTaskProducerFixtures,
    nowUnix: scenario.nowUnix,
  }
  const admin = ['admin', 'admin-expired', 'admin-disabled'].includes(scenario.auth)
  if (scenario.mockAdminRpc || (admin && scenario.auth !== 'admin-expired')) {
    await installAdminRpcMocks(page, mockOptions)
  }
  return admin
}

async function verifyScenarioContext(context, scenario) {
  // WebKit cannot grant clipboard-write; copy scenarios use their controlled probe.
  if (browserType === chromium) {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: baseURL,
    })
  }
  const page = await context.newPage()
  const errors = []

  const admin = await installScenarioRpcMocks(page, scenario)
  if (admin) {
    const token = createMockAdminToken()
    if (scenario.auth === 'admin-expired') await installAdminAuthExpiredRpcMocks(page)
    if (scenario.auth === 'admin-disabled') await installAdminDisabledRpcMocks(page)
    await page.addInitScript(
      ({ mockToken, profileOverride, entryTarget }) => {
        const fallbackProfile = {
          is_super_admin: true,
          roles: [
            { role_key: 'boss', name: '老板' },
            { role_key: 'sales', name: '业务' },
            { role_key: 'purchase', name: '采购' },
            { role_key: 'production', name: '生产' },
            { role_key: 'warehouse', name: '仓库' },
            { role_key: 'finance', name: '财务' },
            { role_key: 'pmc', name: 'PMC' },
            { role_key: 'quality', name: '品质' },
          ],
          permissions: [
            'workflow.task.read',
            'workflow.task.update',
            'workflow.task.complete',
            'workflow.task.approve',
            'workflow.task.reject',
          ],
          menus: [],
          erp_preferences: { column_orders: {} },
        }
        const profile =
          profileOverride && typeof profileOverride === 'object'
            ? { ...fallbackProfile, ...profileOverride }
            : fallbackProfile
        try {
          const storedPreferences = localStorage.getItem('admin_user_id') === String(profile.id || 1)
            ? localStorage.getItem('admin_erp_preferences') : null
          localStorage.setItem('admin_access_token', mockToken)
          localStorage.setItem('admin_user_id', String(profile.id || 1))
          localStorage.setItem(
            'admin_is_super_admin',
            profile.is_super_admin === true ? 'true' : 'false'
          )
          localStorage.setItem(
            'admin_roles',
            JSON.stringify(Array.isArray(profile.roles) ? profile.roles : [])
          )
          localStorage.setItem(
            'admin_permissions',
            JSON.stringify(
              Array.isArray(profile.permissions) ? profile.permissions : []
            )
          )
          localStorage.setItem(
            'admin_menus',
            JSON.stringify(Array.isArray(profile.menus) ? profile.menus : [])
          )
          if (!localStorage.getItem('erp:last_entry_target')) {
            localStorage.setItem('erp:last_entry_target', entryTarget)
          }
          localStorage.setItem(
            'admin_erp_preferences',
            storedPreferences || JSON.stringify(profile.erp_preferences || { column_orders: {} })
          )
        } catch (error) {
          if (error?.name !== 'SecurityError') throw error
        }
      },
      {
        mockToken: token,
        profileOverride: scenario.adminProfile || null,
        entryTarget: String(scenario.path || '').startsWith('/m/')
          ? 'mobileTasks'
          : 'desktop',
      }
    )
  }

  if (scenario.themeMode) {
    await page.addInitScript((themeMode) => {
      try {
        localStorage.setItem('plush_erp_theme_mode', themeMode)
        if (localStorage.getItem('admin_access_token')) {
          const preferences = JSON.parse(
            localStorage.getItem('admin_erp_preferences') || '{}'
          )
          preferences.appearance = {
            ...preferences.appearance,
            theme_mode: themeMode,
          }
          localStorage.setItem(
            'admin_erp_preferences',
            JSON.stringify(preferences)
          )
        }
      } catch (error) {
        if (error?.name !== 'SecurityError') throw error
      }
    }, scenario.themeMode)
  }

  const runtimeCustomerKey =
    typeof scenario.customerKey === 'string' && scenario.customerKey.trim()
      ? scenario.customerKey.trim()
      : typeof scenario.effectiveSession?.customer?.key === 'string'
        ? scenario.effectiveSession.customer.key.trim()
        : ''
  const runtimeCustomerConfig =
    scenario.customerConfig && typeof scenario.customerConfig === 'object'
      ? scenario.customerConfig
      : null
  if (runtimeCustomerKey || runtimeCustomerConfig) {
    await page.addInitScript(
      ({ customerKey, customerConfig }) => {
        window.__PLUSH_ERP_CUSTOMER_CONFIG__ = {
          ...(window.__PLUSH_ERP_CUSTOMER_CONFIG__ || {}),
          ...(customerConfig || {}),
          ...(customerKey ? { customerKey } : {}),
        }
      },
      {
        customerKey: runtimeCustomerKey,
        customerConfig: runtimeCustomerConfig,
      }
    )
  }

  page.on('console', (message) => {
    if (message.type() === 'error') {
      const text = message.text()
      if (!isIgnorableDevServerError(text)) {
        const location = message.location()
        let pagePath = ''
        try {
          pagePath = new URL(page.url()).pathname
        } catch {
          pagePath = page.url()
        }
        const source = [
          location.url,
          location.lineNumber,
          location.columnNumber,
        ]
          .filter((part) => part !== undefined && part !== '')
          .join(':')
        errors.push(
          `console error${pagePath ? ` [path=${pagePath}]` : ''}: ${text}${
            source ? ` @ ${source}` : ''
          }`
        )
      }
    }
  })
  page.on('pageerror', (error) => {
    errors.push(`page error: ${error.message}`)
  })

  try {
    if (String(scenario.path || '').startsWith('/__dev')) {
      // Style L1 verifies deterministic browser states. Live GitHub and 133
      // readback remain covered by their dedicated runtime acceptance lanes.
      await installDeliverySummaryRoute(page)
    }
    if (typeof scenario.beforeNavigate === 'function') {
      await scenario.beforeNavigate(page)
    }

    await gotoScenarioPath(page, scenario.path, {
      waitUntil: 'domcontentloaded',
    })
    await waitForScenarioDocumentReady(page, errors)
    await delay(300)

    if (scenario.expectPath) {
      await waitForPath(page, scenario.expectPath)
    }

    await assertTabSpacing(page.locator('.erp-sliding-tab-list, .erp-sliding-tabs'), scenario.name)
    await checkPageTabHierarchy(page, scenario.name)
    await checkRenderedBusinessTables(page, scenario.name)
    await scenario.verify(page)
    await checkBusinessToolbarWrapping(page, scenario.name)
    await assertTabSpacing(page.locator('.erp-sliding-tab-list, .erp-sliding-tabs'), scenario.name)
    await checkPageTabHierarchy(page, scenario.name)
    await checkRenderedBusinessTables(page, scenario.name)
    await assertVisibleDiagrams(page, scenario.name)
    if (page.viewportSize()?.width <= 600) {
      await assertMobileEditableInputSize(page, scenario.name)
    }
    await assertVisibleDateFilterGeometry(page, scenario.name)
    await assertVisibleAffixInputIsolation(page, scenario.name)
    await assertVisibleInputControlRadius(page, scenario.name)
    await assertVisibleRoundedInputWrapperClipping(page, scenario.name)
    await assertVisibleInputFocusRingNotClipped(page, scenario.name)
    await assertVisibleInputTextVerticalRhythm(page, scenario.name)
    await assertVisibleControlPlaceholdersFit(page, scenario.name)
    await assertVisibleBusinessFormControlHeight(page, scenario.name)
    await assertNoHorizontalOverflow(page, scenario.name)
    const consoleErrorContract =
      typeof scenario.expectedConsoleErrorPatterns === 'function'
        ? scenario.expectedConsoleErrorPatterns(page)
        : scenario.expectedConsoleErrorPatterns
    const expectedConsoleErrorPatterns = Array.isArray(consoleErrorContract)
      ? consoleErrorContract
      : []
    for (const pattern of expectedConsoleErrorPatterns) {
      assert(
        pattern instanceof RegExp &&
          errors.some((error) => pattern.test(error)),
        `${scenario.name} 未出现声明的预期浏览器错误: ${String(pattern)}`
      )
    }
    const unexpectedErrors = errors.filter(
      (error) =>
        !expectedConsoleErrorPatterns.some((pattern) => pattern.test(error))
    )
    assert.deepEqual(
      unexpectedErrors,
      [],
      `${scenario.name} 出现未声明的控制台或运行时错误`
    )

    const screenshotPath = path.resolve(outputDir, `${scenario.name}.png`)
    await page.screenshot({ path: screenshotPath, fullPage: true })
    return {
      gestureDriver: page.__styleL1TouchBackend || null,
    }
  } catch (error) {
    await page
      .screenshot({
        path: path.resolve(outputDir, `${scenario.name}-failure.png`),
        fullPage: true,
      })
      .catch(() => {})
    if (errors.length > 0) {
      error.message = `${error.message}\n浏览器错误：\n${errors.join('\n')}`
    }
    throw error
  } finally {
    await page
      .evaluate(() => {
        localStorage.removeItem('plush_erp_theme_mode')
      })
      .catch(() => {})
  }
}

async function waitForScenarioDocumentReady(page, errors = []) {
  const documentReadyTimeout = 45_000
  await page.waitForLoadState('domcontentloaded', {
    timeout: documentReadyTimeout,
  })
  try {
    await page.waitForFunction(
      () =>
        document.readyState !== 'loading' &&
        document.body &&
        document.body.innerText.trim().length > 0,
      null,
      { timeout: documentReadyTimeout }
    )
  } catch (error) {
    const snapshot = await page.evaluate(() => ({
      url: window.location.href,
      readyState: document.readyState,
      bodyText: document.body?.innerText?.slice(0, 500) || '',
      html: document.body?.innerHTML?.slice(0, 500) || '',
      resources: performance
        .getEntriesByType('resource')
        .map((item) => item.name)
        .filter((name) => name.includes('/src/') || name.includes('/rpc/'))
        .slice(0, 20),
    }))
    throw new Error(
      `${error.message}\n[style:l1] document snapshot=${JSON.stringify(snapshot)}\n[style:l1] collected errors=${JSON.stringify(errors)}`
    )
  }
}

export function isRetryableScenarioFailure(error) {
  const message = String(error?.message || '')
  return (
    message.includes('Timeout') ||
    message.includes('未找到可见文案') ||
    message.includes('Execution context was destroyed') ||
    message.includes('net::ERR_NETWORK_CHANGED') ||
    message.includes('net::ERR_ADDRESS_INVALID') ||
    message.includes('net::ERR_CONNECTION_REFUSED')
  )
}

const {
  selectPurchaseReceiptRow,
  assertPurchaseReceiptRowItemCount,
  assertLineItemsUnifiedHorizontalScroll,
} = createPurchaseReceiptAssertions({
  assert,
  path,
  outputDir,
  assertAntdModalCentered,
  assertNoUnconfiguredFocusStyle,
  assertBusinessFormModalKeyboardRecovery,
  assertThemeReadable,
  expectText,
  isAcceptedFocusBorder,
})

function isIgnorableDevServerError(text) {
  return (
    text.includes('Outdated Request') ||
    text.includes('[hmr] Failed to reload') ||
    text.includes('net::ERR_CONNECTION_REFUSED') ||
    text.includes('Failed to load resource: net::ERR_ADDRESS_INVALID') ||
    text.includes('[vite] failed to connect to websocket') ||
    text.includes(
      'Warning: trigger element and popup element should in same shadow root.'
    ) ||
    (text.includes("WebSocket connection to 'ws://127.0.0.1:") &&
      text.includes('net::ERR_ADDRESS_INVALID'))
  )
}

function tailLogs(text) {
  return text.trim().split('\n').slice(-20).join('\n')
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const termination = installStyleL1TerminationHandlers()
  let finishTemporary
  try {
    if (
      !process.env.CI &&
      !process.env.GITLAB_CI &&
      path.dirname(outputDir) === path.join(repoRoot, 'output/style-l1') &&
      path.basename(outputDir).startsWith('tmp-')
    ) {
      await fs.mkdir(outputDir, { recursive: true })
      finishTemporary = registerTemporary(repoRoot, outputDir)
      assert(finishTemporary, '[style:l1] 请使用独立、空白且名称有效的临时批次目录')
    }
    await main()
    const complete = finishTemporary
    finishTemporary = undefined
    complete?.(!termination.signal)
    if (!termination.signal) {
      rotateWebOutputs(repoRoot, { outputDir, port: externalBaseURL ? undefined : devServerPort })
    }
  } catch (error) {
    if (!process.argv.includes('--ci-parallel')) throw error
    // 原始异常可能带有请求参数、断言原值或服务日志，不能交给 Node 的默认错误输出。
    console.error(styleFailureSummary(error, 'runner', 'style-l1', 'run'))
    process.exitCode = 1
  } finally {
    termination.dispose()
    finishTemporary?.(false)
  }
}
