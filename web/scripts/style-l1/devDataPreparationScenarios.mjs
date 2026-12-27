import { expect } from 'playwright/test'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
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
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() !== 'GET' || !url.pathname.endsWith('/summary')) {
      fixture.actions.push([request.method(), url.pathname])
      return route.fulfill({ status: 405 })
    }
    fixture.reads.push(url.search)
    return fixture.failReads
      ? route.fulfill({ status: 503, json: { message: '预检暂不可用' } })
      : route.fulfill({ json: url.search === '?scope=records'
        ? { ...fixture.summary, kind: 'plush.dev-data-preparation-records', target: null }
        : fixture.summary })
  })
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
      path: '/__dev/testing?view=data-coverage',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        workflow = createDataPreparationBrowserFixture({ fullAcceptanceHistory: true })
        await installDataPreparationBrowserRoutes(page, workflow)
      },
      verify: async (page) => {
        await expectHeading(page, '用例与覆盖')
        await page.getByRole('tab', { name: '验收要求', exact: true, selected: true }).waitFor()
        await page.getByRole('tab', { name: '样本覆盖', exact: true, selected: true }).waitFor()
        const coverage = page.getByRole('region', { name: '样本覆盖', exact: true })
        const directory = coverage.getByRole('navigation', { name: '业务链范围目录' })
        const detail = coverage.getByRole('region', { name: '业务链详情' })
        const [firstChain, nextChain] = workflow.summary.acceptancePlan.chains
        await detail.getByRole('heading', { name: firstChain.label, exact: true }).waitFor()
        await expect(directory.getByRole('button')).toHaveCount(workflow.summary.acceptancePlan.chainCount)
        const stages = coverage.getByText(/^准备阶段清单/u)
        await expect(coverage.locator('details')).toHaveCount(0)
        await expect(stages.locator('..').getByRole('listitem')).toHaveCount(workflow.summary.acceptancePlan.dataStageCount)
        const step = detail.getByRole('region', { name: '步骤核对', exact: true })
        const branches = detail.getByRole('region', { name: '业务步骤分支图画布' })
        await expect(step).toBeVisible()
        const rejectedIndex = firstChain.steps.findIndex(({ scenarioKinds }) => !scenarioKinds.includes('happy_path') && scenarioKinds.includes('interruption_recovery'))
        const rejected = firstChain.steps[rejectedIndex]
        const choices = detail.getByRole('group', { name: '选择办理步骤', exact: true })
        await choices.getByRole('button', { name: `${rejectedIndex + 1}. ${rejected.label}`, exact: true }).click()
        await expect(step).toContainText(`${rejected.fromLabel} → ${rejected.toLabel}`)
        await expect(step.getByText(rejected.responsibleRole, { exact: true })).toBeVisible()
        await expect(branches).toBeVisible()
        await expect(detail.locator('[data-diagram-notation="dependency"]')).toHaveText('依赖关系图')
        await expect(branches.locator('g.edgeLabel')).toHaveCount(firstChain.stepCount)
        const readsBeforeChainChange = workflow.reads.length
        await directory.getByRole('button', { name: nextChain.label, exact: true }).click()
        await detail.getByRole('heading', { name: nextChain.label, exact: true }).waitFor()
        await expect(page).toHaveURL((url) => url.searchParams.get('planChain') === nextChain.key)
        await expect(step).toContainText(`${nextChain.steps[0].fromLabel} → ${nextChain.steps[0].toLabel}`)
        const [nextFirst, nextSecond] = nextChain.steps
        if (nextSecond) await choices.getByRole('button', { name: `2. ${nextSecond.label}`, exact: true }).click()
        await expect(step).toContainText((nextSecond || nextFirst).responsibleRole)
        await detail.getByText('验证登记与关键分支', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, '覆盖范围 1440px')
        await page.screenshot({ path: path.join(outputDir, 'data-preparation-v2-coverage-1440.png') })
        assert.equal(workflow.reads.length, readsBeforeChainChange, '查看链路和主视图不重复预检')
        assert.deepEqual(workflow.actions, [], '查看覆盖和记录不得发起准备')
        await page.reload()
        await detail.getByRole('heading', { name: nextChain.label, exact: true }).waitFor()
        await expect(page.getByRole('button', { name: /补齐手测数据|确认补齐/u })).toHaveCount(0)
        const actions = workflow.actions.length
        await page.goto(new URL('/__dev/testing?view=full-acceptance', page.url()).href)
        await expectHeading(page, '执行与证据')
        await page.getByRole('tab', { name: '完整回归', exact: true, selected: true }).waitFor()
        const receipts = page.getByRole('region', { name: '回归结果', exact: true })
        await expect(receipts.getByRole('status')).toContainText('当前工作区暂无完整回归回执')
        const localReceipt = receipts.getByRole('region', { name: '本机执行回执', exact: true })
        await expect(localReceipt.getByText('historical_acceptance', { exact: true })).toBeVisible()
        await expect(localReceipt.getByRole('list', { name: '各阶段回执' }).getByRole('listitem')).toHaveCount(4)
        await expect(localReceipt.getByText('a'.repeat(12), { exact: true })).toHaveAttribute('title', 'a'.repeat(40))
        await expect(localReceipt.getByText('通过', { exact: true })).toBeVisible()
        await expect(localReceipt.getByText(/51 项页面检查/u)).toBeVisible()
        await localReceipt.getByRole('button', { name: /写入流程/u }).click()
        await expect(localReceipt.getByText(/隔离环境真实写入.*3 条流程/u)).toBeVisible()
        await expect(localReceipt.getByText('本机 · 隔离 PostgreSQL', { exact: true })).toBeVisible()
        await localReceipt.getByRole('button', { name: /清理/u }).click()
        await expect(localReceipt.getByText(/已清理.*0 个/u)).toBeVisible()
        const history = receipts.getByRole('region', { name: '历史记录', exact: true })
        await history.getByText('结果未证明', { exact: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: /准备完整回归|开始回归/u }).count(), 0)
        const regressionScope = page.getByRole('button', { name: '验证范围', exact: true })
        await regressionScope.click()
        const regressionPlan = page.getByRole('dialog', { name: '验证范围', exact: true })
        await regressionPlan.getByRole('navigation', { name: '业务链范围目录', exact: true }).getByRole('button', { name: nextChain.label, exact: true }).click()
        await regressionPlan.getByRole('heading', { name: nextChain.label, exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('planChain'), nextChain.key)
        await expect(localReceipt.getByText(/已清理.*0 个/u)).toBeVisible()
        await expect(receipts.getByRole('region', { name: '历史记录', exact: true })).toBeVisible()
        await regressionPlan.press('Escape')
        await expect(regressionScope).toBeFocused()
        await expect(localReceipt.getByText(/已清理.*0 个/u)).toBeVisible()
        await regressionScope.click()
        await regressionPlan.getByRole('heading', { name: nextChain.label, exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, '只读完整回归记录')
        assert.equal(workflow.actions.length, actions, '查看隔离回归历史不发起准备或执行')
      },
    },
    {
      name: 'dev-data-preparation-4k',
      path: '/__dev/testing?view=data-records',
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
        await expectHeading(page, '执行与证据')
        const records = page.getByRole('main')
        const recordList = records.getByRole('region', { name: '数据准备记录', exact: true })
        await records.getByRole('tab', { name: '数据准备记录', exact: true, selected: true }).waitFor()
        await expect(page.getByRole('tab', { name: '测试数据', exact: true })).toHaveCount(0)
        await expect(recordList.getByRole('button', { name: '查看记录详情' })).toHaveCount(0)
        await expect(recordList.locator('.app-pagination .ant-select-selection-item')).toHaveText('50 条/页')
        await expect(recordList.locator('.ant-pagination-next button')).toBeDisabled()
        const originalHistory = JSON.stringify(history.summary.unresolvedOperations)
        const measureCard = (card) => card.evaluate((node) => {
          const panel = node.parentElement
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
          const { width } = await measureCard(card)
          const available = await card.evaluate((node) => {
            const body = node.parentElement
            const style = getComputedStyle(body)
            return body.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
          })
          assert(Math.abs(width - Math.min(available, 1040)) <= 1, `${label}保留阅读宽度，实测 ${width} / ${available}px`)
        }
        const older = recordList.getByRole('row').filter({ hasText: '本地长期基础数据' })
        for (const viewport of [{ width: 1920, height: 1080 }, { width: 3840, height: 2160 }, { width: 1440, height: 900 }, { width: 1024, height: 700 }, { width: 720, height: 720 }, { width: 600, height: 720 }]) {
          await page.setViewportSize(viewport)
          await recordList.getByRole('table').waitFor()
          const layout = await measureCard(recordList)
          assert(Math.abs(layout.width - layout.available) <= 1 &&
            Math.abs(layout.leftInset) <= 1, `${viewport.width}px 执行记录列表应铺满正文列 ${JSON.stringify(layout)}`)
          assert(Math.abs(layout.scrollViewport - layout.contentWidth) <= 1,
            `${viewport.width}px 表格滚动区应铺满卡片内容 ${JSON.stringify(layout)}`)
          if (viewport.width === 600) {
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
            assert(columnWidths.length === 4 && columnWidths[2] < layout.tableWidth / 3 && lineCounts.every((count) => count === 1),
              `${viewport.width}px 执行记录须为时间和操作留足单行空间，从执行内容打开详情，不独占一列。列宽 ${columnWidths.join('/')}px，时间与操作行数 ${lineCounts.join('/')}`)
            const [reload, search] = await Promise.all([
              page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '重新读取', exact: true }).boundingBox(),
              page.getByRole('button', { name: '打开全局搜索' }).boundingBox(),
            ])
            assert(reload && search && Math.abs(reload.y - search.y) <= 1 && reload.x > search.x + search.width,
              `${viewport.width}px 记录读取按钮应在全局搜索右边并保持对齐`)
          }
          if (viewport.width === 1920 || viewport.width === 1440) {
            await waitForFiniteAnimations(page, { selector: '.erp-dev-testing-page .erp-sliding-tab-list' })
            await page.screenshot({ path: path.join(outputDir, `data-preparation-v2-record-list-${viewport.width}.png`) })
          }
        }
        await page.setViewportSize({ width: 1440, height: 900 })
        await expect(records.getByRole('region', { name: '执行记录详情', exact: true })).toBeHidden()
        const currentRow = records.locator(`[data-row-key="${OPERATION_IDS['local-development']}"]`)
        await currentRow.press('Enter')
        const receiptPanel = page.getByRole('dialog', { name: '数据准备回执', exact: true })
        const current = receiptPanel.getByRole('region', { name: '执行记录详情', exact: true })
        await expect(recordList).toBeVisible()
        await expect(currentRow).toBeVisible()
        await assertReadingWidth(current, '回执详情')
        await expect(current.locator('details')).toHaveCount(0)
        await current.getByText('执行步骤', { exact: true }).waitFor()
        await current.getByRole('list', { name: '执行状态事件', exact: true }).getByRole('button', { name: /已完成/u }).waitFor()
        await current.getByText('代码与参数快照未能核验，请检查原始存档；该快照不能作为复现依据。', { exact: true }).waitFor()
        await current.getByText('排查信息', { exact: true }).waitFor()
        await expect(current.getByText('校验未通过', { exact: true })).toBeVisible()
        await expect(current.getByText('已保存', { exact: true })).toHaveCount(0)
        await page.goBack()

        const filter = records.getByRole('group', { name: '记录数据目标', exact: true })
        await filter.getByRole('button', { name: '目标未确认', exact: true }).click()
        await expect(older).toContainText('结果未证明')
        await expect(older).toContainText('本地长期基础数据')
        await expect(older).toContainText('合同未确认')
        const olderCells = older.getByRole('cell')
        assert.equal(await textLineCount(olderCells.nth(0)), 1, '按目标筛选后仍能单行读取历史更新时间')
        assert.equal(await textLineCount(olderCells.nth(2)), 1, '按目标筛选后仍能单行读取旧操作名称')
        await older.click()
        await expect(current.getByRole('button', { name: '重新检查此目标', exact: true })).toHaveCount(0)
        await current.getByText('排查信息', { exact: true }).waitFor()
        await expect(current.getByText('44444444-4444-4444-8444-444444444444', { exact: true })).toBeVisible()
        await expect(older).toBeVisible()
        await receiptPanel.press('Escape')
        await expect(receiptPanel).toBeHidden()
        await expect(filter.getByRole('button', { name: '目标未确认', pressed: true })).toBeVisible()
        assert.equal(JSON.stringify(history.summary.unresolvedOperations), originalHistory, '查看记录不得改写历史')
        await expect(older).toBeFocused()
        await page.reload()
        await expect(filter.getByRole('button', { name: '目标未确认', pressed: true })).toBeVisible()
        await page.goto(new URL('/__dev/testing?view=archive&section=preparations', page.url()).href)
        const query = page.getByRole('textbox', { name: '查找记录', exact: true })
        await query.fill('44444444-4444-4444-8444-444444444444')
        await query.press('Enter')
        const entry = page.getByRole('link', { name: '查看数据准备回执', exact: true })
        await expect(entry).toHaveAttribute('href', /dataReceipt=44444444-4444-4444-8444-444444444444/u)
        await entry.click()
        const panel = page.getByRole('dialog', { name: '执行与证据', exact: true })
        await expect(panel.getByRole('region', { name: '执行记录详情' })).toContainText('44444444-4444-4444-8444-444444444444')
        await expect(page.getByRole('dialog')).toHaveCount(1)
        await expect(panel.getByRole('table')).toHaveCount(0)
        await panel.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(entry).toBeFocused()
        await expect(query).toHaveValue('44444444-4444-4444-8444-444444444444')
        assert.deepEqual(history.actions, [], '筛选与查阅不发送写请求')
      },
    },
    {
      name: 'dev-data-preparation-recheck',
      path: '/__dev/testing?view=data-records',
      viewport: { width: 1280, height: 720 },
      expectedConsoleErrorPatterns: [/Failed to load resource: the server responded with a status of 503/u],
      beforeNavigate: async (page) => {
        workflow = createDataPreparationBrowserFixture()
        workflow.failReads = true
        workflow.summary.currentOperations = [
          operationFixture({ profileKey: 'scenario-demo', targetKey: 'local-development', repository: REPOSITORY }, 'failed'),
        ]
        await installDataPreparationBrowserRoutes(page, workflow)
      },
      verify: async (page) => {
        await page.getByText('验证资料读取失败', { exact: true }).waitFor()
        workflow.failReads = false
        await page.getByRole('button', { name: '重新读取', exact: true }).click()
        const row = page.getByRole('row').filter({ hasText: '执行失败' })
        await row.click()
        const receipt = page.getByRole('region', { name: '执行记录详情', exact: true })
        await receipt.getByText('执行步骤', { exact: true }).waitFor()
        await receipt.getByRole('list', { name: '执行状态事件' }).getByRole('button', { name: /执行失败/u }).waitFor()
        await expect(receipt.getByRole('button', { name: /准备数据|重新检查此目标/u })).toHaveCount(0)
        assert.equal(workflow.reads.at(-1), '?scope=records')
        assert.deepEqual(workflow.actions, [])
      },
    },
  ]
}
