import { expect } from 'playwright/test'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { chooseSelectOption } from './selectControlActions.mjs'
import { CUSTOMER_TRIAL_133_CONFIG_REVISION, CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION, LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION } from '../../../scripts/qa/manual-acceptance-target-policy.mjs'
import { MANUAL_ACCEPTANCE_CORE_CONTRACT } from '../../../scripts/qa/manual-acceptance-core-contract.mjs'
import { buildManualAcceptanceBusinessChainReviewPlan } from '../../../scripts/qa/manual-acceptance-business-chain-contract.mjs'
import { MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS } from '../../../scripts/qa/manual-acceptance-dataset.mjs'
import {
  projectDataPreparationAcceptancePlan,
  validateDevDataPreparationSummary,
  validateDevDataPreparationOperation,
} from '../../src/dev-workbench/config/devDataPreparation.mjs'
import { DATA_PREPARATION_PROFILE_SEMANTIC_DIGESTS, DEV_DATA_PREPARATION_PROFILES } from '../../dev-server/devDataPreparationPlugin.mjs'

const OPERATION_IDS = {
  'local-development': '11111111-1111-4111-8111-111111111111',
  'customer-trial-133': '22222222-2222-4222-8222-222222222222',
  'isolated-local': '33333333-3333-4333-8333-333333333333',
}
const REPOSITORY = { commit: 'd'.repeat(40), dirty: false, fingerprint: 'c'.repeat(64) }
const PLAN_HASH = 'a'.repeat(64)
const TARGET_FINGERPRINT = 'b'.repeat(64)
const RUN_ID = 'd260729020000_01020304'
const CREATED_AT = '2026-07-29T02:00:00.000Z'
const UPDATED_AT = '2026-07-29T02:01:00.000Z'
const ACCEPTANCE_PLAN = buildManualAcceptanceBusinessChainReviewPlan({
  catalogTargetCount: 50,
  datasetStageKeys: MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS,
})

function operationFixture({ profileKey, targetKey, repository }, status = 'ready') {
  const id = OPERATION_IDS[targetKey]
  const terminal = ['passed', 'failed'].includes(status)
  const targetFingerprint = TARGET_FINGERPRINT
  const databaseName = targetKey === 'customer-trial-133' ? 'plush_erp_demo_v1' : 'plush_erp'
  const migrationVersion = MANUAL_ACCEPTANCE_CORE_CONTRACT.customerTrial133.minimumMigration
  return validateDevDataPreparationOperation({
    id,
profileKey,
status,
terminal,
planHash: PLAN_HASH,
runId: RUN_ID,
repository,
    contract: {
      kind: 'plush.dev-data-preparation-operation-contract',
      classification: 'current',
      dataVersion: MANUAL_ACCEPTANCE_CORE_CONTRACT.dataVersion,
      datasetRunId: MANUAL_ACCEPTANCE_CORE_CONTRACT.runId,
      semanticDigest: DATA_PREPARATION_PROFILE_SEMANTIC_DIGESTS[profileKey],
    },
    targetSummary: {
      targetKey,
targetFingerprint,
safeTarget: `登记目标：${targetKey}`,
      preflightFingerprint: 'f'.repeat(64),
      disposable: targetKey === 'isolated-local',
      automaticCleanup: targetKey === 'isolated-local',
    },
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    generation: status === 'passed' && profileKey === 'scenario-demo' ? {
      schemaVersion: 'plush.scenario-generation/v1',
      id,
      batchId: `20260729T020000000Z_${'6'.repeat(12)}`,
      startedAt: CREATED_AT,
      completedAt: UPDATED_AT,
      status: 'passed',
      targetKey,
      sourceFingerprint: '6'.repeat(64),
      parametersFingerprint: '7'.repeat(64),
      archiveSha256: '8'.repeat(64),
      fileCount: 100,
      repositoryFingerprint: repository.fingerprint,
      planDigest: 'f'.repeat(64),
    } : null,
    timing: {
      startedAt: status === 'ready' ? null : CREATED_AT,
      completedAt: terminal ? UPDATED_AT : null,
      durationMs: terminal ? 60000 : null,
    },
    events: [{ at: UPDATED_AT, status, message: '执行状态已记录' }],
    issues: [],
    readback: status === 'passed' ? {
      schemaVersion: 'plush.dev-data-preparation-readback/v1',
      profileKey,
targetKey,
targetEnvironment: targetKey,
targetFingerprint,
      databaseName,
migrationVersion,
release: repository.commit,
      customerConfigRevision: LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION,
      datasetKey: 'yoyoosun-manual-acceptance',
      dataVersion: MANUAL_ACCEPTANCE_CORE_CONTRACT.dataVersion,
      runId: MANUAL_ACCEPTANCE_CORE_CONTRACT.runId,
      semanticDigest: DATA_PREPARATION_PROFILE_SEMANTIC_DIGESTS[profileKey],
      stageCount: 9,
sourceDocumentCount: 1002,
processRuntimeCount: 160,
      factCount: 500,
catalogReadyCount: 40,
catalogTargetCount: 50,
browserChecksPending: 10,
      manualAcceptanceCompleted: false,
cleanupSupported: false,
replayMode: 'exact-create-or-readback',
    } : null,
    confirmationRequired: status === 'ready' ? `DATA_PREPARATION:${profileKey}:${targetKey}:${RUN_ID}:${PLAN_HASH}:${id}` : '',
  })
}

function createSummary() {
  return {
    kind: 'plush.dev-data-preparation-summary',
    status: 'success',
    generatedAt: CREATED_AT,
    repository: { ...REPOSITORY },
    acceptancePlan: projectDataPreparationAcceptancePlan(ACCEPTANCE_PLAN),
    fullAcceptance: { currentStatus: 'missing', receipts: [], unreadableCount: 0 },
    datasetContract: {
      kind: 'plush.dev-data-environment-contract',
      datasetKey: 'yoyoosun-manual-acceptance',
      dataVersion: MANUAL_ACCEPTANCE_CORE_CONTRACT.dataVersion,
      runId: MANUAL_ACCEPTANCE_CORE_CONTRACT.runId,
      semanticDigest: DATA_PREPARATION_PROFILE_SEMANTIC_DIGESTS['full-acceptance'],
      profileSemanticDigests: { ...DATA_PREPARATION_PROFILE_SEMANTIC_DIGESTS },
      simulatedOnly: true,
      realCustomerImport: false,
      unitCount: MANUAL_ACCEPTANCE_CORE_CONTRACT.units.length,
      warehouseCount: 4,
      customerTrial133: {
        target: 'customer-trial-133',
        deploymentTarget: 'demo-133',
        databaseName: 'plush_erp_demo_v1',
        databaseLifecycle: 'long-lived-registered-target',
        minimumMigration:
          MANUAL_ACCEPTANCE_CORE_CONTRACT.customerTrial133.minimumMigration,
        configRevision:
          CUSTOMER_TRIAL_133_CONFIG_REVISION,
        configProductVersion:
          CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
      },
    },
    target: {
      scenarioDemo: {
        status: 'available',
        safeTarget: '共享开发库业务场景（固定身份）',
        databaseName: 'plush_erp',
        migrationVersion:
          MANUAL_ACCEPTANCE_CORE_CONTRACT.customerTrial133.minimumMigration,
        customerConfigRevision:
          LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION,
        customerConfigProductVersion: 'local-customer-package-test-apply',
        targetFingerprint: '9'.repeat(64),
      },
      scenarioDemo133: {
        status: 'not_proven',
        safeTarget: 'customer-trial-133:plush_erp_demo_v1',
        databaseName: 'plush_erp_demo_v1',
        migrationVersion:
          MANUAL_ACCEPTANCE_CORE_CONTRACT.customerTrial133.minimumMigration,
        customerConfigRevision:
          CUSTOMER_TRIAL_133_CONFIG_REVISION,
        customerConfigProductVersion:
          CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
        targetFingerprint: '7'.repeat(64),
      },
      fullAcceptance: {
        status: 'available',
        safeTarget: '专用隔离验收库',
        databaseName: 'isolated-per-run',
        migrationVersion: 'not-proven',
        customerConfigRevision: 'not-proven',
        customerConfigProductVersion: 'not-proven',
        targetFingerprint: 'e'.repeat(64),
      },
    },
    profiles: DEV_DATA_PREPARATION_PROFILES,
    currentOperations: [],
    historicalOperations: [],
    unresolvedOperations: [],
    issues: [],
    boundaries: {
      developmentOnly: true,
      browserTargetInputAllowed: false,
      browserShellAccess: false,
      arbitraryPathInputAllowed: false,
      fullAcceptanceAutomaticCleanup: true,
      customerUAT: false,
    },
  }
}

export function createDataPreparationBrowserFixture({ fullAcceptanceHistory = false } = {}) {
  const summary = createSummary()
  summary.repository.dirty = true
  summary.fullAcceptance.currentStatus = 'workspace_dirty'
  summary.target.fullAcceptance.status = 'blocked'
  summary.target.scenarioDemo.status = 'blocked'
  summary.issues = [
    {
      code: 'full_acceptance_requires_clean_repository',
      severity: 'warning',
      message: '完整回归需要干净提交',
    },
    {
      code: 'full_acceptance_target_unavailable',
      severity: 'blocked',
      message: '完整验收数据库环境未配置',
    },
    {
      code: 'scenario_demo_target_unavailable',
      severity: 'blocked',
      message: '本地业务场景的运行预检未通过',
    },
  ]
  if (fullAcceptanceHistory) {
    const profileKey = 'full-acceptance'
    const targetKey = 'isolated-local'
    const { id, contract } = operationFixture({ profileKey, targetKey, repository: REPOSITORY })
    summary.unresolvedOperations = [{
      id,
      profileKey,
      targetKey,
      status: 'not_proven',
      updatedAt: UPDATED_AT,
      terminal: true,
      contract: { ...contract, classification: 'unresolved' },
    }]
    summary.fullAcceptance.receipts = [{
      runId: 'historical_acceptance', commit: 'a'.repeat(40), operationId: null,
      scope: 'full', status: 'passed', sourceVerified: true,
      startedAt: CREATED_AT, completedAt: UPDATED_AT, environment: 'isolated-development-postgres',
      dataset: { completedStages: 9, dataVersion: '2026.08.15-v6' },
      browser: { pages: 51, formalAccounts: 10, mobileAccounts: 9 },
      writes: { flows: 3 }, taskInformation: null, cleanup: 'complete', residualDatabaseCount: 0,
    }]
  }
  validateDevDataPreparationSummary(summary)
  return {
    summary,
    actions: [],
    reads: [],
    failReads: false,
  }
}

export async function installDataPreparationBrowserRoutes(page, fixture) {
  await page.route('**/__dev/api/data-preparation/**', async (route) => {
    const url = new URL(route.request().url())
    const json = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      })
    if (url.pathname.endsWith('/summary')) {
      fixture.reads.push(url.search)
      return fixture.failReads
        ? json({ message: '预检暂不可用' }, 503)
        : json(fixture.summary)
    }
    if (url.pathname.endsWith('/session')) {
      return json({
        kind: 'plush.dev-data-preparation-session',
        csrfToken: 'data-preparation-browser-csrf-token-fixture',
        apiPrefix: '/__dev/api/data-preparation',
      })
    }
    if (url.pathname.endsWith('/actions')) {
      const action = route.request().postDataJSON()
      fixture.actions.push(action)
      if (action.action === 'execute' && !fixture.allowExecute) throw new Error('该用例不允许执行')
      const previous = fixture.summary.currentOperations.find(({ id }) => id === action.payload.operationId)
      const input = action.action === 'prepare' ? action.payload : {
        profileKey: previous.profileKey,
        targetKey: previous.targetSummary.targetKey,
      }
      if (action.action === 'execute' && input.targetKey === fixture.failExecutionTarget) {
        const operation = operationFixture({ ...input, repository: fixture.summary.repository }, 'failed')
        fixture.summary.currentOperations = [operation, ...fixture.summary.currentOperations.filter(({ id }) => id !== operation.id)]
        return json({ message: '执行结果暂不可用' }, 503)
      }
      const operation = operationFixture({ ...input, repository: fixture.summary.repository }, action.action === 'prepare' ? 'ready' : 'running')
      fixture.summary.currentOperations = [operation, ...fixture.summary.currentOperations.filter(({ id }) => id !== operation.id)]
      return json({ kind: 'plush.dev-data-preparation-action-result', action: action.action, operation })
    }
    if (url.pathname.includes('/operations/')) {
      const previous = fixture.summary.currentOperations.find(({ id }) => id === url.pathname.split('/').at(-1))
      const operation = previous.status === 'running' ? operationFixture({
        profileKey: previous.profileKey, targetKey: previous.targetSummary.targetKey, repository: previous.repository,
      }, 'passed') : previous
      fixture.summary.currentOperations = [operation, ...fixture.summary.currentOperations.filter(({ id }) => id !== operation.id)]
      return json({ kind: 'plush.dev-data-preparation-operation-result', operation })
    }
    throw new Error(`未登记的数据准备夹具路径：${url.pathname}`)
  })
}

async function choosePreparationTarget(page, label) {
  await chooseSelectOption(page.getByRole('combobox', { name: '数据目标', exact: true }), { label })
}

function textLineCount(locator) {
  return locator.evaluate((element) => {
    const lines = new Set()
    const textNodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let text = textNodes.nextNode(); text; text = textNodes.nextNode()) {
      if (!text.textContent.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(text)
      for (const box of range.getClientRects()) {
        if (box.width > 0) lines.add(Math.round(box.top))
      }
    }
    return lines.size
  })
}

export function createDevDataPreparationScenarios({ assert, assertNoHorizontalOverflow, expectHeading, outputDir, path }) {
  let workflow
  let history
  return [
    {
      name: 'dev-data-preparation-workflow-desktop',
      path: '/__dev/data-preparation?dataProfile=full-acceptance&view=confirm&customer=yoyoosun',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        workflow = createDataPreparationBrowserFixture({ fullAcceptanceHistory: true })
        workflow.summary.target.scenarioDemo.status = 'available'
        workflow.allowExecute = true
        await installDataPreparationBrowserRoutes(page, workflow)
      },
      verify: async (page) => {
        await expectHeading(page, '准备手测数据')
        const tabs = page.getByRole('tablist', { name: '测试数据视图', exact: true })
        const preparation = tabs.getByRole('tab', { name: '准备数据', exact: true })
        const openCoverage = page.getByRole('button', { name: '查看覆盖范围', exact: true })
        const recordsTab = tabs.getByRole('tab', { name: '执行记录', exact: true })
        const prepare = page.getByRole('button', { name: '补齐手测数据', exact: true })
        const dialog = page.getByRole('dialog')
        const coverage = page.getByRole('region', { name: '手测数据覆盖范围', exact: true })
        const directory = coverage.getByRole('navigation', { name: '业务链范围目录' })
        const detail = coverage.getByRole('region', { name: '业务链详情' })
        const [firstChain, nextChain] = workflow.summary.acceptancePlan.chains
        const tabList = await tabs.elementHandle()
        try {
          await expect(preparation).toHaveAttribute('aria-selected', 'true')
          await expect(page.locator('.erp-dev-data-target .ant-select-selection-item')).toHaveText('本地开发')
          await expect(page.getByText('运行条件已满足', { exact: true })).toBeVisible()
          await expect(coverage).toBeHidden()
          await preparation.press('ArrowRight')
          await expect(recordsTab).toBeFocused()
          await expect(recordsTab).toHaveAttribute('aria-selected', 'true')
          await preparation.click()
          await openCoverage.click()
          await expect(coverage).toBeVisible()
          await expect(preparation).toHaveAttribute('aria-selected', 'true')
          assert(await tabs.evaluate((node, previous) => node === previous, tabList), '切换主视图保留共享页签节点')
        } finally {
          await tabList.dispose()
        }

        await detail.getByRole('heading', { name: firstChain.label, exact: true }).waitFor()
        await expect(directory.getByRole('button')).toHaveCount(workflow.summary.acceptancePlan.chainCount)
        const stages = coverage.getByText(/^准备阶段清单/u)
        await expect(stages.locator('..')).not.toHaveAttribute('open')
        await stages.click()
        await expect(stages.locator('..').getByRole('listitem')).toHaveCount(workflow.summary.acceptancePlan.dataStageCount)
        const pathEntry = detail.getByText('查看办理路径与步骤', { exact: true })
        const step = detail.getByRole('region', { name: '步骤核对', exact: true })
        const branches = detail.getByRole('region', { name: '业务步骤分支图画布' })
        await expect(step).toBeHidden()
        await pathEntry.click()
        const rejectedIndex = firstChain.steps.findIndex(({ scenarioKinds }) => !scenarioKinds.includes('happy_path') && scenarioKinds.includes('interruption_recovery'))
        const rejected = firstChain.steps[rejectedIndex]
        const choices = detail.getByRole('group', { name: '选择办理步骤', exact: true })
        await choices.getByRole('button', { name: `${rejectedIndex + 1}. ${rejected.label}`, exact: true }).click()
        await expect(step).toContainText(`${rejected.fromLabel} → ${rejected.toLabel}`)
        await expect(step.getByText(rejected.responsibleRole, { exact: true })).toBeVisible()
        await expect(branches).toBeHidden()
        await detail.getByText('查看分支图', { exact: true }).click()
        await expect(branches.locator('g.edgeLabel')).toHaveCount(firstChain.stepCount)
        await detail.getByText('查看分支图', { exact: true }).click()
        await recordsTab.click()
        await expect(page.getByText('暂无执行记录', { exact: true })).toBeVisible()
        await expect(coverage).toBeHidden()
        await preparation.click()
        await openCoverage.click()
        await expect(step).toContainText(`${rejected.fromLabel} → ${rejected.toLabel}`)
        const readsBeforeChainChange = workflow.reads.length
        await directory.getByRole('button', { name: nextChain.label, exact: true }).click()
        await detail.getByRole('heading', { name: nextChain.label, exact: true }).waitFor()
        await expect(page).toHaveURL((url) => url.searchParams.get('planChain') === nextChain.key)
        await expect(step).toContainText(`${nextChain.steps[0].fromLabel} → ${nextChain.steps[0].toLabel}`)
        const [nextFirst, nextSecond] = nextChain.steps
        if (nextSecond) await choices.getByRole('button', { name: `2. ${nextSecond.label}`, exact: true }).click()
        await expect(step).toContainText((nextSecond || nextFirst).responsibleRole)
        await detail.getByText('验证登记与关键分支', { exact: true }).click()
        await assertNoHorizontalOverflow(page, '覆盖范围 1440px')
        await page.screenshot({ path: path.join(outputDir, 'data-preparation-v2-coverage-1440.png') })
        assert.equal(workflow.reads.length, readsBeforeChainChange, '查看链路和主视图不重复预检')
        assert.deepEqual(workflow.actions, [], '查看覆盖和记录不得发起准备')

        await preparation.click()
        await prepare.click()
        await dialog.getByText('补齐手测数据 · 本地开发', { exact: true }).waitFor()
        assert.equal(await dialog.getByRole('textbox').count(), 0)
        await dialog.getByRole('button', { name: '取消', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        await expect(prepare).toBeFocused()
        await expect(page.getByRole('region', { name: '最近一次执行' })).toContainText('当前合同暂无已执行回执')
        await recordsTab.click()
        await expect(page.getByText('暂无执行记录', { exact: true })).toBeVisible()
        await preparation.click()
        assert.deepEqual(workflow.actions.map(({ action, payload }) => [action, payload.targetKey]), [['prepare', 'local-development']])

        await choosePreparationTarget(page, '服务器 Demo')
        await page.waitForURL((url) => url.searchParams.get('dataTarget') === 'customer-trial-133')
        await expect(page.getByText('准备时核对目标', { exact: true })).toBeVisible()
        await prepare.click()
        await dialog.getByText('补齐手测数据 · 服务器 Demo', { exact: true }).waitFor()
        assert.deepEqual(workflow.actions.map(({ action, payload }) => [action, payload.targetKey]), [
          ['prepare', 'local-development'], ['prepare', 'customer-trial-133'],
        ])
        await dialog.getByRole('button', { name: '取消', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        await choosePreparationTarget(page, '本地开发')
        await page.waitForURL((url) => url.searchParams.get('dataTarget') === 'local-development')
        await prepare.click()
        await dialog.getByText('补齐手测数据 · 本地开发', { exact: true }).waitFor()
        await dialog.getByRole('button', { name: '确认补齐', exact: true }).click()
        await page.getByText('正在补齐手测数据', { exact: true }).waitFor()
        const latest = page.getByRole('region', { name: '最近一次执行', exact: true })
        await expect(latest).toContainText('手测数据已补齐并核对')
        assert.equal(workflow.actions.length, 3, '同目标准备结果应复用，确认仅执行一次')
        assert.equal(workflow.actions[2].payload.operationId, OPERATION_IDS['local-development'])
        await page.screenshot({ path: path.join(outputDir, 'data-preparation-v2-ready-1440.png') })

        const reads = workflow.reads.length
        await recordsTab.click()
        const records = page.getByRole('tabpanel', { name: '执行记录', exact: true })
        await expect(records.getByRole('region', { name: '执行记录详情', exact: true })).toBeHidden()
        const recordRow = records.getByRole('row').filter({ hasText: '已完成' })
        await expect(recordRow).toContainText('本地开发')
        await expect(recordRow.locator('time')).toHaveAttribute('datetime', CREATED_AT)
        const openRecord = recordRow.getByRole('button', { name: '查看详情', exact: true })
        await openRecord.click()
        await expect(page).toHaveURL((url) => url.searchParams.get('dataReceipt') === OPERATION_IDS['local-development'])
        const completed = records.getByRole('region', { name: '执行记录详情', exact: true })
        await expect(completed).toContainText('手测数据已补齐并核对')
        const steps = completed.getByText('执行步骤', { exact: true })
        const events = completed.getByRole('list', { name: '执行状态事件', exact: true })
        await expect(steps.locator('..')).not.toHaveAttribute('open')
        await expect(events).toBeHidden()
        await steps.click()
        await expect(events.getByRole('button', { name: /已完成/u })).toBeVisible()
        const diagnostics = completed.getByText('排查信息', { exact: true })
        const diagnosticRows = diagnostics.locator('..').locator('.ant-descriptions-row')
        await expect(diagnostics.locator('..')).not.toHaveAttribute('open')
        await diagnostics.click()
        await completed.getByText('本地工作区，包含未提交修改', { exact: true }).waitFor()
        await completed.getByText('已保存', { exact: true }).waitFor()
        const fingerprint = completed.getByText('6'.repeat(64), { exact: true })
        await expect(fingerprint).toBeVisible()
        const diagnosticColumns = await diagnosticRows.evaluateAll((rows) => rows.map((row) => row.cells.length))
        assert(diagnosticColumns.length > 1 && diagnosticColumns.every((count) => count === 1), '日常回执的排查信息每项独立一行')
        assert.equal(await textLineCount(fingerprint), 1, '桌面应单行显示完整内容指纹')
        await page.screenshot({ path: path.join(outputDir, 'data-preparation-v2-receipt-1440.png') })
        await completed.getByRole('button', { name: '返回执行记录', exact: true }).click()
        await expect(openRecord).toBeFocused()
        await preparation.click()
        await latest.getByRole('button', { name: '查看本次记录', exact: true }).click()
        await expect(completed).toBeVisible()
        await preparation.click()
        await openCoverage.click()
        await detail.getByRole('heading', { name: nextChain.label, exact: true }).waitFor()
        await recordsTab.click()
        await expect(completed).toBeVisible()
        await completed.getByRole('button', { name: '返回准备数据', exact: true }).click()
        await expect(page.locator('.erp-dev-data-target .ant-select-selection-item')).toHaveText('本地开发')
        assert.equal(workflow.reads.length, reads, '切换执行详情不重复预检')
        await assertNoHorizontalOverflow(page, '日常测试数据准备')

        const actions = workflow.actions.length
        await page.goto(new URL('/__dev/testing?view=full-acceptance', page.url()).href)
        await expectHeading(page, '执行与证据')
        const receipts = page.getByRole('region', { name: '执行记录', exact: true })
        await expect(receipts.getByRole('status')).toContainText('当前工作区暂无完整回归回执')
        const localReceipt = receipts.getByRole('region', { name: '本机执行回执', exact: true })
        await expect(localReceipt.getByText('historical_acceptance', { exact: true })).toBeVisible()
        await expect(localReceipt.getByText('a'.repeat(40), { exact: true })).toBeVisible()
        await expect(localReceipt.getByText('通过', { exact: true })).toBeVisible()
        await expect(localReceipt.getByText(/51 项页面检查/u)).toBeVisible()
        await expect(localReceipt.getByText('3 条流程', { exact: true })).toBeVisible()
        await expect(localReceipt.getByText('本机执行，使用登记开发 PostgreSQL 的隔离临时库', { exact: true })).toBeVisible()
        await expect(localReceipt.getByText(/已清理.*0 个/u)).toBeVisible()
        const history = receipts.getByRole('region', { name: '历史记录', exact: true })
        await history.getByText('结果未证明', { exact: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: /准备完整回归|开始回归/u }).count(), 0)
        const regressionViews = page.getByRole('tablist', { name: '完整回归内容', exact: true })
        const regressionScope = regressionViews.getByRole('tab', { name: '验证范围', exact: true })
        await regressionScope.click()
        const regressionPlan = page.getByRole('region', { name: '验证范围', exact: true })
        await regressionPlan.getByRole('navigation', { name: '业务链范围目录', exact: true }).getByRole('button', { name: nextChain.label, exact: true }).click()
        await regressionPlan.getByRole('heading', { name: nextChain.label, exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('planChain'), nextChain.key)
        await regressionViews.getByRole('tab', { name: '执行记录', exact: true }).click()
        await expect(localReceipt.getByText(/51 项页面检查/u)).toBeVisible()
        await regressionScope.click()
        await regressionPlan.getByRole('heading', { name: nextChain.label, exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, '只读完整回归记录')
        assert.equal(workflow.actions.length, actions, '查看隔离回归历史不发起准备或执行')
      },
    },
    {
      name: 'dev-data-preparation-4k',
      path: '/__dev/data-preparation',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        history = createDataPreparationBrowserFixture()
        history.summary.currentOperations = [{
          ...operationFixture({ profileKey: 'scenario-demo', targetKey: 'local-development', repository: REPOSITORY }, 'passed'),
          generation: null,
          issues: [{
            code: 'generation_snapshot_unverified',
            severity: 'blocked',
            message: '代码与参数快照未能核验，请检查原始存档；该快照不能作为复现依据。',
          }],
        }]
        const { contract } = operationFixture({ profileKey: 'scenario-demo', targetKey: 'local-development', repository: REPOSITORY })
        history.summary.unresolvedOperations = [{
          id: '44444444-4444-4444-8444-444444444444',
          profileKey: 'core-demo',
          targetKey: null,
          status: 'not_proven',
          updatedAt: UPDATED_AT,
          terminal: true,
          contract: { ...contract, classification: 'unresolved' },
        }]
        await installDataPreparationBrowserRoutes(page, history)
      },
      verify: async (page) => {
        await expectHeading(page, '准备手测数据')
        const action = page.getByRole('button', { name: '补齐手测数据', exact: true })
        await page.getByText('所选环境暂不能执行', { exact: true }).waitFor()
        await expect(action).toBeDisabled()
        const targets = page.locator('.erp-dev-data-target .ant-select')
        const facts = page.getByLabel('手测数据准备条件与影响')
        const measureCard = (card) => card.evaluate((node) => {
          const panel = node.closest('[role="tabpanel"]')
          const cardBox = node.getBoundingClientRect()
          const panelBox = panel.getBoundingClientRect()
          const style = getComputedStyle(node)
          const scroller = node.querySelector('.ant-table-content')
          return {
            width: cardBox.width,
            available: panelBox.width,
            leftInset: cardBox.left - panelBox.left,
            contentWidth: node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
            scrollViewport: scroller?.clientWidth,
            scrollWidth: scroller?.scrollWidth,
            overflowX: scroller && getComputedStyle(scroller).overflowX,
            tableWidth: scroller?.querySelector('table')?.getBoundingClientRect().width,
          }
        })
        const assertReadingWidth = async (card, label) => {
          const { width, available } = await measureCard(card)
          assert(Math.abs(width - Math.min(available, 1040)) <= 1, `${label}保留 V2 阅读宽度，实测 ${width} / ${available}px`)
        }
        const preparationCard = page.getByRole('region', { name: '准备手测数据', exact: true })
        for (const viewport of [{ width: 3840, height: 2160 }, { width: 1440, height: 900 }, { width: 1280, height: 620 }, { width: 1024, height: 700 }, { width: 1920, height: 1080 }]) {
          await page.setViewportSize(viewport)
          await assertReadingWidth(preparationCard, '准备数据')
          const [box, targetBox] = await Promise.all([action.boundingBox(), targets.boundingBox()])
          assert(box && box.y >= 0 && box.y + box.height <= viewport.height, '主动作在首屏')
          assert(targetBox && Math.abs(targetBox.y + targetBox.height / 2 - box.y - box.height / 2) <= 1, '环境与主动作同一行')
          const gap = box.x - targetBox.x - targetBox.width
          assert(gap >= 0 && gap <= 24, '主动作紧邻环境选择')
          const rows = await facts.locator(':scope > div').evaluateAll((items) => items.map((item) => {
            const label = item.querySelector('dt').getBoundingClientRect()
            const value = item.querySelector('dd').getBoundingClientRect()
            return { rowTop: item.getBoundingClientRect().top, labelLeft: label.left, valueLeft: value.left, labelRight: label.right }
          }))
          assert.equal(rows.length, 3)
          assert(rows.every((row, index) => row.valueLeft > row.labelRight &&
            Math.abs(row.valueLeft - rows[0].valueLeft) < 1 &&
            Math.abs(row.labelLeft - rows[0].labelLeft) < 1 &&
            (index === 0 || row.rowTop > rows[index - 1].rowTop)), '准备条件分三行并对齐字段和值')
          await assertNoHorizontalOverflow(page, `data preparation ${viewport.width}`)
        }
        await page.screenshot({ path: path.join(outputDir, 'data-preparation-v2-blocked-4k.png') })

        const originalHistory = JSON.stringify(history.summary.unresolvedOperations)
        const preparation = page.getByRole('tab', { name: '准备数据', exact: true })
        const openCoverage = page.getByRole('button', { name: '查看覆盖范围', exact: true })
        const recordsTab = page.getByRole('tab', { name: '执行记录', exact: true })
        const coverage = page.getByRole('region', { name: '手测数据覆盖范围', exact: true })
        const records = page.getByRole('tabpanel', { name: '执行记录', exact: true })
        const recordList = records.getByRole('region', { name: '执行记录', exact: true })
        const older = recordList.getByRole('row').filter({ hasText: '本地长期基础数据' })
        for (const viewport of [{ width: 1920, height: 1080 }, { width: 3840, height: 2160 }, { width: 1440, height: 900 }, { width: 1024, height: 700 }, { width: 720, height: 720 }]) {
          await page.setViewportSize(viewport)
          await preparation.click()
          await openCoverage.click()
          const coverageWidth = (await measureCard(coverage)).width
          await recordsTab.click()
          await recordList.getByRole('table').waitFor()
          const layout = await measureCard(recordList)
          assert(Math.abs(layout.width - layout.available) <= 1 && Math.abs(layout.width - coverageWidth) <= 1 &&
            Math.abs(layout.leftInset) <= 1, `${viewport.width}px 执行记录列表应铺满正文列并与覆盖对齐 ${JSON.stringify(layout)}`)
          assert(Math.abs(layout.scrollViewport - layout.contentWidth) <= 1,
            `${viewport.width}px 表格滚动区应铺满卡片内容 ${JSON.stringify(layout)}`)
          if (viewport.width === 720) {
            assert(layout.scrollWidth > layout.scrollViewport && ['auto', 'scroll'].includes(layout.overflowX),
              `窄窗口应保留表格内部滚动 ${JSON.stringify(layout)}`)
          } else {
            assert(Math.abs(layout.tableWidth - layout.scrollViewport) <= 1,
              `${viewport.width}px 表格应铺满滚动区 ${JSON.stringify(layout)}`)
          }
          await assertNoHorizontalOverflow(page, `execution records ${viewport.width}px`)
          if (viewport.width >= 1440) {
            const columnWidths = await recordList.getByRole('columnheader').evaluateAll((headers) =>
              headers.map((header) => Math.round(header.getBoundingClientRect().width)))
            const cells = older.getByRole('cell')
            const lineCounts = await Promise.all([textLineCount(cells.nth(0)), textLineCount(cells.nth(2))])
            assert(columnWidths[4] < layout.tableWidth / 3 && lineCounts.every((count) => count === 1),
              `${viewport.width}px 执行记录须为时间和操作留足单行空间，下一步不独占余宽。列宽 ${columnWidths.join('/')}px，时间与操作行数 ${lineCounts.join('/')}`)
            const [reload, table] = await Promise.all([
              recordList.getByRole('button', { name: '重新检查', exact: true }).boundingBox(),
              recordList.getByRole('table').boundingBox(),
            ])
            assert(reload && table && Math.abs(reload.x + reload.width - table.x - table.width) <= 1,
              `${viewport.width}px 记录读取按钮应与表格右边对齐`)
          }
          if (viewport.width === 1920 || viewport.width === 1440) {
            await waitForFiniteAnimations(page, { selector: '.erp-dev-data-page .erp-sliding-tab-list' })
            await page.screenshot({ path: path.join(outputDir, `data-preparation-v2-record-list-${viewport.width}.png`) })
          }
        }
        await page.setViewportSize({ width: 1440, height: 900 })
        await expect(records.getByRole('region', { name: '执行记录详情', exact: true })).toBeHidden()
        const currentRow = records.locator(`[data-row-key="${OPERATION_IDS['local-development']}"]`)
        await currentRow.getByRole('button', { name: '查看详情', exact: true }).press('Enter')
        const current = records.getByRole('region', { name: '执行记录详情', exact: true })
        await assertReadingWidth(current, '回执详情')
        await expect(current.getByText('执行步骤', { exact: true }).locator('..')).not.toHaveAttribute('open')
        await current.getByText('执行步骤', { exact: true }).click()
        await current.getByRole('list', { name: '执行状态事件', exact: true }).getByRole('button', { name: /已完成/u }).waitFor()
        await current.getByText('代码与参数快照未能核验，请检查原始存档；该快照不能作为复现依据。', { exact: true }).waitFor()
        await current.getByText('排查信息', { exact: true }).click()
        await expect(current.getByText('校验未通过', { exact: true })).toBeVisible()
        await expect(current.getByText('已保存', { exact: true })).toHaveCount(0)
        await current.getByRole('button', { name: '返回执行记录', exact: true }).click()

        const filter = records.getByRole('group', { name: '记录数据目标', exact: true })
        await filter.getByRole('button', { name: '目标未确认', exact: true }).click()
        await expect(older).toContainText('结果未证明')
        await expect(older).toContainText('本地长期基础数据')
        await expect(older).toContainText('按原目标和记录核对')
        const olderCells = older.getByRole('cell')
        assert.equal(await textLineCount(olderCells.nth(0)), 1, '按目标筛选后仍能单行读取历史更新时间')
        assert.equal(await textLineCount(olderCells.nth(2)), 1, '按目标筛选后仍能单行读取旧操作名称')
        await older.getByRole('button', { name: '查看详情', exact: true }).click()
        await expect(current.getByRole('button', { name: '重新检查此目标', exact: true })).toHaveCount(0)
        await current.getByText('排查信息', { exact: true }).click()
        await expect(current.getByText('44444444-4444-4444-8444-444444444444', { exact: true })).toBeVisible()
        await current.getByRole('button', { name: '返回执行记录', exact: true }).click()
        await expect(filter.getByRole('button', { name: '目标未确认', pressed: true })).toBeVisible()
        assert.equal(JSON.stringify(history.summary.unresolvedOperations), originalHistory, '查看记录不得改写历史')

        await page.getByRole('tab', { name: '准备数据', exact: true }).click()
        await choosePreparationTarget(page, '服务器 Demo')
        await page.waitForURL((url) => url.searchParams.get('dataTarget') === 'customer-trial-133')
        await expect(action).toBeEnabled()
        await expect(page.getByRole('region', { name: '最近一次执行', exact: true })).toContainText('当前合同暂无已执行回执')
        assert.deepEqual(history.actions, [], '切换环境和查看记录不发送写操作')
      },
    },
    {
      name: 'dev-data-preparation-recheck',
      path: '/__dev/data-preparation?dataTarget=customer-trial-133',
      viewport: { width: 1280, height: 720 },
      expectedConsoleErrorPatterns: [/Failed to load resource: the server responded with a status of 503/u],
      beforeNavigate: async (page) => {
        workflow = createDataPreparationBrowserFixture()
        workflow.summary.target.scenarioDemo.status = 'available'
        workflow.allowExecute = true
        workflow.failExecutionTarget = 'customer-trial-133'
        await installDataPreparationBrowserRoutes(page, workflow)
      },
      verify: async (page) => {
        const prepare = page.getByRole('button', { name: '补齐手测数据', exact: true })
        await prepare.click()
        await page.getByRole('dialog', { name: '补齐手测数据 · 服务器 Demo', exact: true }).getByRole('button', { name: '确认补齐', exact: true }).click()
        await expect(page.getByRole('alert').filter({ hasText: '本次操作未完成' })).toContainText('请先重新检查并核对执行记录')
        await expect(prepare).toBeDisabled()
        await choosePreparationTarget(page, '本地开发')
        await expect(prepare).toBeEnabled()
        await choosePreparationTarget(page, '服务器 Demo')
        const latest = page.getByRole('region', { name: '最近一次执行', exact: true })
        await expect(latest).toContainText('执行失败')
        await expect(prepare).toBeDisabled()
        await latest.getByRole('button', { name: '查看本次记录', exact: true }).click()
        const receipt = page.getByRole('region', { name: '执行记录详情', exact: true })
        await expect(receipt).toContainText('服务器 Demo')
        await expect(receipt.getByText('重新检查并核对原记录。', { exact: true })).toBeVisible()
        const steps = receipt.getByText('执行步骤', { exact: true })
        const events = receipt.getByRole('list', { name: '执行状态事件', exact: true })
        await expect(steps.locator('..')).not.toHaveAttribute('open')
        await expect(events).toBeHidden()
        await steps.click()
        await expect(events.getByRole('button', { name: /执行失败/u })).toBeVisible()
        await receipt.getByRole('button', { name: '返回准备数据', exact: true }).click()
        await choosePreparationTarget(page, '本地开发')
        await expect(prepare).toBeEnabled()
        await page.getByRole('tab', { name: '执行记录', exact: true }).click()
        await expect(receipt).toBeVisible()
        const checks = workflow.reads.length
        workflow.failReads = true
        await receipt.getByRole('button', { name: '重新检查此目标', exact: true }).click()
        await expect(page).toHaveURL((url) => url.searchParams.get('dataTarget') === 'customer-trial-133')
        await expect(page.getByRole('alert').filter({ hasText: '无法检查数据环境' })).toBeVisible()
        await expect(prepare).toBeDisabled()
        await expect(latest).toContainText('上次检查')
        assert.deepEqual(workflow.reads.slice(checks), ['?refresh=authoritative'], '回执只重查自身目标并发起权威读回')
        workflow.failReads = false
        await page.getByRole('button', { name: '重新检查', exact: true }).click()
        await expect(prepare).toBeEnabled()
        assert.deepEqual(workflow.actions.map(({ action }) => action), ['prepare', 'execute'])
        await assertNoHorizontalOverflow(page, '失败后的目标重查')
      },
    },
  ]
}
