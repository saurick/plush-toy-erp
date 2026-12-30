import { expect } from 'playwright/test'
import { fileURLToPath } from 'node:url'
import { chooseWorkspaceTool } from './devWorkspaceNavigation.mjs'
import {
  buildQualityGateGapAnalysis,
  buildQualityGateGovernance,
} from '../../../scripts/qa/quality-gate-catalog.mjs'
import { createQualityGateStyleSummary } from './devQualityGateScenarios.mjs'
import { verifyMobileNavigationMotion as verifySlidingMotion } from './slidingMotionAssertions.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const changedFiles = [
  'web/src/dev-workbench/pages/DevQualityGatesPage.jsx',
  'server/internal/biz/workflow.go',
]

export function installDiagnosticPlan(page, state) {
  return page.route('**/__dev/api/qa/testing/plan', (route) => {
    if (route.request().method() !== 'GET') {
      state.writes += 1
      return route.fulfill({ status: 409, body: '{}' })
    }
    return route.fulfill({ json: {
      kind: 'plush.dev-qa-testing-plan',
      generatedAt: '2026-12-01T00:00:00.000Z',
      repository: createQualityGateStyleSummary('idle').repository,
      changedCount: 2,
      affectedScopes: ['T0', 'T5'],
      maxAffectedScope: 'T5',
      localGate: state.localGate,
      commands: state.localGate === 'full'
        ? [{ id: 'full', label: '完整验证', scope: 'LOCAL_FULL', cwd: '.', command: 'bash scripts/qa/full.sh' }]
        : [{ id: 'browser', label: '复核页面', scope: 'T5', cwd: 'web', command: 'pnpm style:l1' }],
      followUps: [],
      prePushGate: 'bash scripts/qa/prepare-push.sh',
    } })
  })
}

export function createDevQualityGateLayoutScenarios({
  assert,
  assertNoHorizontalOverflow,
  expectHeading,
}) {
  const states = new WeakMap()
  const scenarios = [
    {
      name: 'dev-quality-gates-layout-desktop-light',
      path: '/__dev/quality-gates?view=run',
      viewport: { width: 1280, height: 720 },
      expectedConsoleErrorPatterns: [
        /console error.*status of 503.*\/__dev\/api\/qa\/quality-gates\/governance\?filter=all:0:0$/u,
        /console error.*status of 503.*\/__dev\/api\/qa\/quality-gates\/gaps\?range=staged&risk=all:0:0$/u,
        /console error.*status of 503.*\/__dev\/api\/qa\/quality-gates:0:0$/u,
      ],
      beforeNavigate: async (page) => {
        const state = {
          mode: 'failed',
          localGate: 'focused',
          sessions: 0,
          empty: false,
          unknown: false,
          error: '',
          writes: 0,
        }
        states.set(page, state)
        await page.route('**/__dev/api/qa/business-chain-audit', (route) => route.fulfill({ json: { batches: [] } }))
        await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => route.fulfill({ json: { status: 'missing' } }))
        await installDiagnosticPlan(page, state)
        await page.route('**/__dev/api/qa/quality-gates**', async (route) => {
          const request = route.request()
          const url = new URL(request.url())
          if (url.pathname.endsWith('/session')) state.sessions += 1
          if (request.method() !== 'GET') {
            state.writes += 1
            return route.fulfill({ status: 409, body: '{}' })
          }
          const view = url.pathname.endsWith('/governance')
            ? 'governance'
            : url.pathname.endsWith('/gaps')
              ? 'gaps'
              : 'summary'
          if (view === 'governance') await state.governanceWait
          if (view === 'summary') await state.summaryWait
          if (state.error === view) {
            return route.fulfill({ status: 503, body: '{}' })
          }
          const summary = createQualityGateStyleSummary(state.mode)
          Object.assign(summary.browserEnvironment, state.browserEnvironment)
          if (state.historyCount) {
            summary.operations = Array.from({ length: state.historyCount }, (_, index) => ({
              ...summary.operations[index % summary.operations.length],
              id: `${String(index + 1).padStart(8, '0')}-1111-4111-8111-111111111111`,
            }))
          }
          const input = {
            changedFiles: state.empty
              ? []
              : state.unknown
                ? ['unmapped-layout-sample.txt']
                : changedFiles,
            operations: [],
            receipts: {},
            repository: summary.repository,
            root,
          }
          let payload = summary
          if (view === 'governance') {
            payload = buildQualityGateGovernance({
              ...input,
              filter: url.searchParams.get('filter') || 'relevant',
              q: url.searchParams.get('q') || '',
            })
            payload = {
              ...payload,
              rows: payload.rows.map((row, index) =>
                index
                  ? row
                  : {
                      ...row,
                      sources: [
                        ...row.sources,
                        `scripts/${'layout_check/'.repeat(20)}guard.mjs`,
                      ],
                    }
              ),
            }
            if (state.empty) payload = { ...payload, complexity: [] }
          } else if (view === 'gaps') {
            payload = buildQualityGateGapAnalysis({
              ...input,
              range: url.searchParams.get('range') || 'current',
              risk: url.searchParams.get('risk') || 'all',
            })
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(payload),
          })
        })
      },
      verify: async (page) => {
        const state = states.get(page)
        const refreshButton = page.locator('.erp-dev-page-header__tools').getByRole('button', { name: /刷新门禁状态$/u })
        const openGaps = async () => {
          await chooseWorkspaceTool(page, '改动核对')
          await page.getByRole('tab', { name: '风险与缺口', exact: true }).click()
          await page.getByRole('tab', { name: '风险与缺口', selected: true }).waitFor()
        }
        const refresh = async () => {
          const gaps = new URL(page.url()).searchParams.get('view') === 'gaps'
          await Promise.all([
            page.waitForResponse(gaps ? '**/__dev/api/qa/quality-gates/gaps**' : '**/__dev/api/qa/quality-gates'),
            refreshButton.click(),
          ])
          await refreshButton.and(page.locator('.ant-btn-loading')).waitFor({ state: 'hidden' })
        }
        const inFirstScreen = async (selector) => {
          const box = await page.locator(selector).boundingBox()
          assert(
            box &&
              box.y >= 0 &&
              box.y + box.height <= page.viewportSize().height,
            `${selector} should be fully visible in the first screen: ${JSON.stringify(box)}`
          )
        }
        const overview = page.getByRole('region', { name: '当前质量门禁上下文', exact: true })
        const plan = page.getByRole('region', { name: '本次选测', exact: true })
        const verifyReadOnly = async () => {
          await overview.waitFor()
          assert.equal(await page.getByText('手动干预', { exact: true }).count(), 0)
          assert.equal(await page.getByRole('button', { name: /运行本机|启动所选诊断|取消运行/u, includeHidden: true }).count(), 0)
          assert.equal(await overview.locator('select, [role="combobox"]').count(), 0)
          assert.equal(state.sessions, 0, '核对诊断无需申请操作会话')
          assert.equal(state.writes, 0, '查看进度和回执不能启动或取消诊断')
        }
        const openDetails = async () => {
          await page.getByRole('button', { name: '诊断详情', exact: true }).click()
          await page.getByRole('dialog', { name: '诊断详情' }).waitFor()
        }
        const seeDetails = async () => {
          await page.getByRole('group', { name: '按阶段查看诊断结果' }).getByRole('button').first().waitFor()
          await page.getByLabel('诊断阶段视图', { exact: true }).getByText('明细', { exact: true }).click()
          await page.locator('.erp-dev-quality-flow__table').waitFor()
        }
        const verifyRunRecovery = async () => {
          state.mode = 'running'
          await refresh()
          await page.locator('.erp-dev-quality-operation .ant-progress').waitFor()
          await openDetails()
          await seeDetails()
          await page.locator('.erp-dev-quality-operation .ant-progress').waitFor()
          await page.locator('.erp-dev-quality-operation').getByText('预计剩余', { exact: true }).waitFor()
          await verifyReadOnly()
          state.mode = 'failed'
          await page.locator('.erp-dev-quality-operation [role="alert"]').waitFor()
          await page.locator('.erp-dev-quality-operation [role="alert"]').waitFor()
          assert.equal(await page.locator('.erp-dev-quality-flow__step').count(), 13)
          await page.keyboard.press('Escape')
          await page.getByRole('dialog', { name: '诊断详情' }).waitFor({ state: 'hidden' })
          assert.equal(await page.locator('.erp-dev-quality-operation .ant-progress').count(), 0)
          assert.equal(await page.locator('.erp-dev-quality-operation').getByText('预计剩余', { exact: true }).count(), 0)
          state.mode = 'idle'
          state.localGate = 'full'
          state.error = 'summary'
          await refresh()
          await page.getByText('质量门禁状态读取失败', { exact: true }).waitFor()
          state.error = ''
          await refresh()
          await page.getByText('暂无诊断记录。', { exact: true }).waitFor()
          assert.equal(await page.getByRole('button', { name: '诊断详情' }).count(), 0)
          assert.equal(await page.getByText('质量门禁状态读取失败', { exact: true }).count(), 0)
          await verifyReadOnly()
          await chooseWorkspaceTool(page, '改动核对')
          await plan.getByText('如需执行完整诊断，须先在当前会话确认授权。', { exact: true }).waitFor()
          await plan.getByText('本地完整门禁', { exact: true }).waitFor()
          await page.goBack()
          await verifyReadOnly()
        }
        await expectHeading(page, '执行与证据')
        await page.getByRole('tab', { name: '诊断记录', exact: true }).waitFor()
        assert.equal(await page.getByRole('tab', { name: '诊断记录', exact: true }).getAttribute('aria-selected'), 'true')
        assert.match(await page.locator('[aria-label="执行与报告来源"]').innerText(), /本地开发机/u)
        await verifyReadOnly()
        await page.locator('.erp-dev-quality-operation [role="alert"]').waitFor()
        const sourceURL = page.url()
        await chooseWorkspaceTool(page, '改动核对')
        await plan.getByRole('group', { name: '本次选测分布' }).getByText('页面与浏览器', { exact: true }).waitFor()
        assert.equal(await plan.locator('details,[aria-expanded="false"]').count(), 0)
        const refreshOverview = page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '刷新本次验证', exact: true })
        await refreshOverview.and(page.locator('.ant-btn-loading')).waitFor({ state: 'hidden' })
        const sources = ['/quality-gates/gaps', '/business-chain-audit', '/coverage', '/quality-gates', '/testing/plan']
        state.localGate = 'full'
        await Promise.all([
          ...sources.map((path) => page.waitForRequest((request) =>
            request.method() === 'GET' && new URL(request.url()).pathname === `/__dev/api/qa${path}`)),
          refreshOverview.click(),
        ])
        const breakdown = plan.getByRole('group', { name: '本次选测分布' })
        await breakdown.getByText('本地完整门禁', { exact: true }).waitFor()
        assert.equal(await breakdown.getByText('页面与浏览器', { exact: true }).count(), 0)
        state.localGate = 'focused'
        const helpButton = plan.getByRole('button', { name: '诊断说明', exact: true })
        await helpButton.click()
        const helpDrawer = page.getByRole('dialog', { name: '诊断说明', exact: true })
        await helpDrawer.getByText(/需要执行完整诊断时，须先在当前会话确认授权。/u).waitFor()
        await helpDrawer.getByText('静态工作原理，不代表当前运行状态', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, 'diagnostic scope and database guide')
        await helpDrawer.locator('.app-panel-close').click()
        await helpDrawer.waitFor({ state: 'hidden' })
        await page.waitForFunction((button) => document.activeElement === button, await helpButton.elementHandle())
        await page.goBack()
        await page.locator('.erp-dev-quality-operation [role="alert"]').waitFor()
        for (const width of [1920, 1280, 1024, 800]) {
          await page.setViewportSize({ width, height: 720 })
          await inFirstScreen('.erp-dev-quality-context')
          await inFirstScreen('.erp-dev-quality-operation')
          await assertNoHorizontalOverflow(page, `本机诊断 ${width}`)
        }
        await page.setViewportSize({ width: 1280, height: 720 })
        await page.getByRole('button', { name: '工作区判断依据', exact: true }).click()
        await page.locator('.erp-dev-quality-context-help .erp-workbench-notice__details').waitFor()
        await page.getByText('尚未证明：干净 exact SHA、目标环境发布、客户 UAT', { exact: true }).waitFor()
        await page.getByRole('button', { name: '工作区判断依据', exact: true }).click()
        assert.equal(await page.locator('.erp-dev-quality-context .erp-dev-quality-status-banner').count(), 0, '普通工作区状态不占用警告框')
        assert.equal(await page.locator('.erp-dev-quality-operation .ant-progress').count(), 0, '已结束的诊断不显示运行中进度')
        await page.getByText('已完成清理读回', { exact: true }).first().waitFor()
        await openDetails()
        const rail = page.getByRole('group', { name: '按阶段查看诊断结果' }).getByRole('button')
        await rail.first().waitFor()
        assert.equal(await rail.count(), 13)
        assert.equal(await page.locator('.erp-dev-quality-flow__table').isVisible(), false)
        await rail.first().click()
        const phase = page.getByRole('dialog').filter({ has: page.locator('.erp-dev-quality-flow__details') })
        await phase.waitFor()
        await phase.locator('.app-panel-close').click()
        await phase.waitFor({ state: 'hidden' })
        await seeDetails()
        const stages = page.locator('.erp-dev-quality-flow__step')
        assert.equal(await stages.count(), 13)
        assert.equal(await stages.last().isVisible(), true, '阶段直接展示，不依赖整体展开')
        assert.equal(await stages.getByRole('button').count(), 0)
        await stages.first().press('Enter')
        const stageDrawer = page.getByRole('dialog').filter({ has: page.locator('.erp-dev-quality-flow__details') })
        await stageDrawer.getByText(/来源：正式.*runner/u).waitFor()
        await assertNoHorizontalOverflow(page, 'stage receipt drawer')
        await stageDrawer.locator('.app-panel-close').click()
        await stageDrawer.waitFor({ state: 'hidden' })
        const technicalDrawer = page.getByRole('dialog', { name: '诊断详情' })
        await technicalDrawer.getByText('工作区指纹', { exact: true }).waitFor()
        await technicalDrawer.locator('.app-panel-close').click()
        await technicalDrawer.waitFor({ state: 'hidden' })
        await verifyReadOnly()

        state.mode = 'history'
        state.historyCount = 12
        await refresh()
        await page.getByText(/当前工作区没有匹配的诊断记录/u).waitFor()
        const history = page.locator('.erp-dev-quality-history')
        await history.locator('table').waitFor()
        assert.equal(await history.locator('summary').count(), 0)
        const historyRows = history.locator('.ant-table-row')
        const openReceipt = history.getByRole('button', { name: '查看诊断回执', exact: true })
        assert.equal(await openReceipt.count(), 0)
        assert.equal(await historyRows.getByRole('radio').count(), 0)
        assert.equal(await history.locator('.erp-business-operation-panel').count(), 0)
        const table = history.locator('.ant-table-content')
        assert(await table.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), '最近诊断的时间、结果和耗时应同时可见')
        assert.equal(await historyRows.count(), 5, '默认只显示最近 5 条，分页保留所有记录')
        assert.equal(await historyRows.locator('.erp-dev-quality-duration i').count(), 5, '历史耗时可同列对照')
        assert.equal(await historyRows.getByRole('button').count(), 0)
        await historyRows.first().getByText('严格诊断', { exact: true }).click()
        const historyDrawer = page.getByRole('dialog', { name: '历史诊断回执', exact: true })
        await historyDrawer.getByText('工作区指纹', { exact: true }).waitFor()
        await historyDrawer.locator('.app-panel-close').click()
        await historyDrawer.waitFor({ state: 'hidden' })
        await verifyReadOnly()
        await historyRows.first().press('Enter')
        await historyDrawer.getByText('工作区指纹', { exact: true }).waitFor()
        await page.keyboard.press('Escape')
        await historyDrawer.waitFor({ state: 'hidden' })
        await expect(historyRows.first()).toBeFocused()
        await expect(history.locator('tr[aria-selected="true"]')).toHaveCount(0)
        const firstPageTime = await historyRows.first().locator('time').first().getAttribute('datetime')
        await page.locator('.erp-dev-quality-history .ant-pagination-item-2').click()
        assert.equal(await historyRows.count(), 5)
        await expect(history.locator('tr[aria-selected="true"]')).toHaveCount(0)
        await expect(historyDrawer).toBeHidden()
        assert.notEqual(await historyRows.first().locator('time').first().getAttribute('datetime'), firstPageTime)
        await page.locator('.erp-dev-quality-history .ant-pagination-item-3').click()
        assert.equal(await historyRows.count(), 2)
        await assertNoHorizontalOverflow(page, '历史记录分页')
        state.historyCount = 0
        state.mode = 'failed'
        await refresh()
        await page.locator('.erp-dev-quality-operation [role="alert"]').waitFor()

        if (state.localOnly) {
          await verifyRunRecovery()
          const saved = new URL(sourceURL)
          saved.searchParams.set('profile', 'full')
          await page.goto(saved.href)
          await page.reload()
          await page.getByText('暂无诊断记录。', { exact: true }).waitFor()
          await verifyReadOnly()
          await assertNoHorizontalOverflow(page, 'diagnostic range restored')
          await openGaps()
          await page.locator('.erp-dev-quality-coverage').waitFor()
          await page.goBack()
          await page.getByRole('tab', { name: '本次验证', exact: true, selected: true }).waitFor()
          await page.goBack()
          await verifyReadOnly()
          assert.equal(page.url(), saved.href)
          assert.equal(new URL(page.url()).searchParams.get('profile'), 'full')
          await page.goto(sourceURL)
          await verifyReadOnly()
          state.mode = 'failed'
          await refresh()
          await page.locator('.erp-dev-quality-operation [role="alert"]').waitFor()
          await verifyReadOnly()
          await page.setViewportSize({ width: 1920, height: 1080 })
          return
        }

        await chooseWorkspaceTool(page, '改动核对')
        const qualityViews = '[role="tablist"][aria-label="改动核对视图"]'
        const verifyQualityViewMotion = async (name) => {
          const tab = page.locator(qualityViews).getByRole('tab', { name, exact: true })
          const index = await tab.evaluate((item) =>
            [...item.closest('[role="tablist"]').querySelectorAll('[role="tab"]')].indexOf(item)
          )
          await verifySlidingMotion(page, assert, qualityViews, index)
        }
        await page.getByRole('tab', { name: '风险与缺口', exact: true }).click()
        await page.locator('.erp-dev-quality-coverage').waitFor()
        await verifyQualityViewMotion('门禁证据')
        await page
          .locator('.erp-dev-quality-governance-view .ant-table-row')
          .first()
          .waitFor()
        await inFirstScreen('.erp-dev-quality-view-tools')
        const header = page.getByRole('tablist', { name: '门禁证据分类', exact: true })
        const info = page.getByRole('button', { name: '工作区判断依据', exact: true })
        const stateLabel = page.getByRole('region', { name: '当前质量门禁上下文' })
        await stateLabel.getByRole('alert').waitFor()
        const operations = page.locator('[data-workbench-area="operations"]:visible')
        await expect(operations.locator('.erp-dev-quality-view-tools')).toHaveCount(1)
        await expect(operations.getByRole('button', { name: '工作区判断依据' })).toHaveClass(/erp-business-toolbar-button/u)
        const tabsBox = await header.boundingBox()
        const refreshBox = await refreshButton.boundingBox()
        const searchBox = await page.getByRole('button', { name: '打开全局搜索' }).boundingBox()
        assert(Math.abs(searchBox.y - refreshBox.y) < 1 && refreshBox.y + refreshBox.height < tabsBox.y, '刷新与全局搜索同行，位于门禁分类上方')
        assert.equal(await page.locator('.erp-dev-quality-status-banner').count(), 0, '保留当前异常结论，长解释不占正文')
        const tableTop = (await page.locator('.erp-dev-quality-governance-view table').first().boundingBox()).y
        assert(tableTop < 180, `门禁目录在首屏紧接筛选，表头距页面顶部 ${tableTop}px`)
        await info.focus()
        await info.press('Enter')
        await page.locator('.erp-dev-quality-context-help').getByText('判断依据与边界', { exact: true }).waitFor()
        await page.keyboard.press('Escape')
        await page.locator('.erp-dev-quality-context-help').waitFor({ state: 'hidden' })
        const toolsBox = await page
          .locator('.erp-dev-quality-view-tools')
          .boundingBox()
        assert(
          toolsBox.height <= 44,
          `directory search and scope should share a row when space is sufficient: ${toolsBox.height}`
        )
        const search = page.getByRole('textbox', { name: '搜索门禁名称或风险' })
        await search.fill('不存在的门禁布局样例')
        await search.press('Enter')
        await page
          .getByText('当前筛选下没有相关门禁', { exact: true })
          .waitFor()
        const emptyBox = await page
          .locator('.erp-dev-quality-view-tools')
          .boundingBox()
        for (const key of ['x', 'y', 'width', 'height']) {
          assert(
            Math.abs(emptyBox[key] - toolsBox[key]) <= 1,
            `empty results must not move tools ${key}`
          )
        }
        await page
          .locator('.erp-dev-quality-empty')
          .getByRole('button', { name: '清除搜索', exact: true })
          .click()
        await page
          .locator('.erp-dev-quality-governance-view .ant-table-row')
          .first()
          .waitFor()
        assert.equal(await search.inputValue(), '')
        const allGates = page.getByRole('group', { name: '门禁范围' }).getByRole('button', { name: '全部门禁', exact: true })
        await allGates.click()
        await page.getByRole('group', { name: '门禁范围' }).getByRole('button', { name: '全部门禁', pressed: true }).waitFor()
        await page.waitForURL((url) => url.searchParams.get('filter') === 'all')
        const gateRows = page.locator('.erp-dev-quality-governance-view .ant-table-row')
        const gateLabel = await gateRows.first().getByRole('cell').first().innerText()
        await search.fill(gateLabel)
        await search.press('Enter')
        await page.waitForURL((url) => url.searchParams.get('q') === gateLabel)
        const gateRow = gateRows.filter({ has: page.getByRole('cell', { name: gateLabel, exact: true }) })
        assert.equal(await gateRows.getByRole('button').count(), 0)
        await gateRow.getByRole('cell').last().click()
        const gateDrawer = page.getByRole('dialog', { name: gateLabel, exact: true })
        await gateDrawer.getByText('调整条件', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, 'governance evidence drawer')
        await gateDrawer.locator('.app-panel-close').click()
        await gateDrawer.waitFor({ state: 'hidden' })
        assert.equal(await search.inputValue(), gateLabel, '关闭门禁依据后保留原查询')
        assert.equal(await gateRow.isVisible(), true)
        await search.fill('')
        await search.press('Enter')
        await page.waitForURL((url) => !url.searchParams.has('q'))
        state.empty = true
        await page.getByText('与当前改动有关', { exact: true }).click()
        await page.getByText('当前没有待核对的改动', { exact: true }).waitFor()
        assert.equal(
          await page.locator('.erp-dev-quality-complexity').count(),
          0
        )
        await page
          .getByRole('button', { name: '查看全部门禁', exact: true })
          .click()
        await page
          .locator('.erp-dev-quality-governance-view .ant-table-row')
          .first()
          .waitFor()
        let releaseGovernance
        state.governanceWait = new Promise((resolve) => { releaseGovernance = resolve })
        await refreshButton.click()
        await page.getByText('正在刷新；以下为上次读取的门禁目录。', { exact: true }).waitFor()
        assert(await page.locator('.erp-dev-quality-governance-view .ant-table-row').count() > 0)
        state.governanceWait = null
        await page.getByText('与当前改动有关', { exact: true }).click()
        await page.getByText('当前没有待核对的改动', { exact: true }).waitFor()
        releaseGovernance()
        await page.waitForTimeout(100)
        assert.equal(await page.locator('.erp-dev-quality-governance-view .ant-table-row').count(), 0, '迟到的全部门禁结果不能覆盖已切换的相关范围')
        await page.getByRole('button', { name: '查看全部门禁', exact: true }).click()
        await page.locator('.erp-dev-quality-governance-view .ant-table-row').first().waitFor()
        state.error = 'governance'
        await refresh()
        await page.getByText('门禁目录读取失败', { exact: true }).waitFor()
        assert(await page.locator('.erp-dev-quality-governance-view .ant-table-row').count() > 0, '刷新失败保留当前筛选的上次门禁目录')
        await page.getByText('上次读取 · 待核对', { exact: true }).first().waitFor()
        state.error = ''
        await page.getByRole('region', { name: '门禁目录结果', exact: true })
          .getByRole('button', { name: '重新读取', exact: true }).click()
        await page.getByText('门禁目录读取失败', { exact: true }).waitFor({ state: 'hidden' })
        await gateRows.first().waitFor()
        await verifyQualityViewMotion('风险与缺口')
        await page.getByText('当前没有待核对的改动', { exact: true }).waitFor()
        assert.equal(
          await page
            .locator('.erp-dev-quality-gap-empty[data-tone="warning"]')
            .count(),
          0
        )
        assert.equal(await page.locator('.erp-dev-quality-gap-flow').count(), 0)
        await inFirstScreen('.erp-dev-quality-gap-empty')
        await page.getByText('已暂存改动', { exact: true }).click()
        await page.getByText('当前没有已暂存改动', { exact: true }).waitFor()
        await page.reload()
        await page.getByText('当前没有已暂存改动', { exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('range'), 'staged')
        await chooseWorkspaceTool(page, '改动核对')
        await chooseWorkspaceTool(page, '质量门禁')
        await page.getByRole('tab', { name: '门禁规则', selected: true }).waitFor()
        await page.getByRole('tab', { name: '同源真源核对', exact: true }).click()
        await page.locator('[data-model-review="truth"]').waitFor()
        await page.getByRole('tab', { name: '同源真源核对', selected: true }).waitFor()
        const truthURL = page.url()
        await page.getByRole('tab', { name: '门禁规则', exact: true }).click()
        await page.getByRole('tab', { name: '门禁目录', selected: true }).waitFor()
        await page.getByRole('link', { name: 'GitLab 流水线', exact: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: '重新读取 CI' }).count(), 0)
        await page.goBack()
        assert.equal(page.url(), truthURL, '返回应恢复原核对视图')
        await page.getByRole('tab', { name: '同源真源核对', selected: true }).waitFor()
        await page.goBack()
        await page.getByRole('tab', { name: '门禁规则', selected: true }).waitFor()
        await page.goBack()
        await page.getByRole('group', { name: '验证路径', exact: true }).waitFor()
        await page.goBack()
        await page.getByText('当前没有已暂存改动', { exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('range'), 'staged')
        state.empty = false
        state.unknown = true
        await refresh()
        await page.getByText('当前改动没有匹配门禁', { exact: true }).waitFor()
        await page.getByText('改动尚未匹配已登记的风险规则。需先分析影响范围，再补验证。', { exact: true }).waitFor()
        assert.equal(await page.getByRole('link', { name: '核对验证范围', exact: true }).count(), 0, '未知改动保留范围核对说明，不重复提供跨页入口')
        const highRisk = page.getByRole('group', { name: '风险范围' }).getByRole('button', { name: '只看高风险', exact: true })
        await highRisk.click()
        await page.getByRole('group', { name: '风险范围' }).getByRole('button', { name: '只看高风险', pressed: true }).waitFor()
        await page
          .getByText('当前筛选下没有高风险匹配项', { exact: true })
          .waitFor()
        await page
          .getByRole('button', { name: '查看全部风险', exact: true })
          .click()
        state.unknown = false
        await refresh()
        await page
          .getByRole('heading', { name: '风险 × 门禁覆盖矩阵' })
          .waitFor()
        await inFirstScreen('.erp-dev-quality-coverage')
        await page.locator('.erp-dev-quality-gap-category .erp-dev-reading-section').first().waitFor()
        const firstRisk = page.locator('.erp-dev-quality-coverage th[scope="row"] a').first()
        assert.equal(await page.locator('.erp-dev-quality-gap-category').count(), 1)
        const otherRisk = page.locator('.erp-dev-quality-coverage tbody tr').last()
        const otherLabel = await otherRisk.locator('th a').innerText()
        await otherRisk.locator('td a').first().click()
        await page.locator('.erp-dev-quality-gap-category').getByRole('heading', { name: otherLabel, exact: true }).waitFor()
        assert.equal(await page.locator('.erp-dev-quality-gap-category').count(), 1)
        const cross = page.getByRole('group', { name: '同一门禁关联' })
        await cross.getByRole('button', { name: otherLabel, exact: true, pressed: true }).waitFor()
        const gateName = await otherRisk.locator('td a').first().evaluate((cell) => cell.parentElement.dataset.check)
        assert.equal(await page.locator('.erp-dev-quality-coverage thead [data-related=true]').innerText(), gateName)
        const targetId = (await firstRisk.getAttribute('href')).slice(1)
        await firstRisk.click()
        await page.waitForFunction((id) => document.activeElement?.id === id, targetId)
        assert.equal(await cross.count(), 0)
        const detail = page.locator('.erp-dev-quality-gap-category').first()
        await detail.getByRole('heading', { name: await firstRisk.innerText(), exact: true }).waitFor()
        const evidence = detail.locator('section.erp-dev-reading-section').filter({ hasText: '风险证据清单' })
        assert.equal(await evidence.locator('ul').isVisible(), true)
        await evidence.locator('li').first().waitFor()
        assert.equal(await detail.getByRole('button', { name: /跨会话|Codex|GPT|复制命令/u }).count(), 0)
        await assertNoHorizontalOverflow(page, 'risk evidence')
        state.error = 'gaps'
        await refresh()
        await page.getByText('改动缺口读取失败', { exact: true }).waitFor()
        assert.equal(await page.locator('.erp-dev-quality-coverage').count(), 1, '刷新失败保留已有矩阵，不能把缺少新数据当成没有缺口')
        state.error = ''
        await refresh()
        await page.locator('.erp-dev-quality-coverage').waitFor()

        await chooseWorkspaceTool(page, '改动核对')
        await chooseWorkspaceTool(page, '质量门禁')
        await page.goto(sourceURL)
        await verifyReadOnly()
        await verifyRunRecovery()
      },
    },
  ]
  return [
    ...scenarios,
    {
      ...scenarios[0],
      name: 'dev-diagnostic-history-readonly-desktop',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      expectedConsoleErrorPatterns: [],
      beforeNavigate: async (page) => {
        await scenarios[0].beforeNavigate(page)
        Object.assign(states.get(page), { mode: 'history', localGate: 'full' })
      },
      verify: async (page) => {
        assert.equal(await page.getByRole('region', { name: '本次选测' }).count(), 0)
        await page.getByText(/当前工作区没有匹配的诊断记录/u).waitFor()
        assert.equal(await page.getByRole('region', { name: '本次诊断结果' }).count(), 0)
        const environment = page.getByRole('region', { name: '浏览器测试环境' })
        await environment.getByText('150.0.1234.5', { exact: true }).waitFor()
        assert.equal(await environment.getByText('暂无记录', { exact: true }).count(), 2)
        const report = { recordedAt: '2026-08-09T07:00:00.000Z', playwrightVersion: '1.60.0', selectedCount: 2, failed: 0, passed: 1 }
        const refreshEnvironment = async (browserEnvironment) => {
          states.get(page).browserEnvironment = browserEnvironment
          await Promise.all([
            page.waitForResponse('**/__dev/api/qa/quality-gates'),
            page.getByRole('button', { name: /刷新门禁状态$/u }).click(),
          ])
        }
        await refreshEnvironment({
          installedPlaywright: '1.59.0',
          chromiumRun: { ...report, browserVersion: '149.0.1234.5' },
          chromeRun: { ...report, browserVersion: '147.0.1234.6', failed: 1 },
        })
        await environment.getByText('未完成', { exact: true }).waitFor()
        await environment.getByText('未通过', { exact: true }).waitFor()
        assert.equal(await environment.getByText(/与锁定版本不符/u).count(), 2)
        await environment.getByText('与当前安装版本不同').waitFor()
        assert.equal(await environment.locator('time').count(), 2)
        await assertNoHorizontalOverflow(page, '浏览器版本差异')
        await refreshEnvironment({
          chromiumRun: 'invalid',
          chromeRun: { ...report, browserVersion: '148.0.1234.6', passed: 2 },
        })
        await environment.getByText(/报告无效/u).waitFor()
        await environment.getByText('通过', { exact: true }).waitFor()
        assert.doesNotMatch(await environment.innerText(), /版本不符|未通过|未完成|与当前安装版本不同/u)
        const history = page.locator('section.erp-dev-quality-history')
        await history.locator('table').waitFor()
        assert.equal(await history.locator('summary,details').count(), 0)
        await history.locator('tbody .ant-table-row').first().waitFor()
        assert.equal(await page.getByText('手动干预', { exact: true }).count(), 0)
        assert.equal(states.get(page).writes + states.get(page).sessions, 0)
        await assertNoHorizontalOverflow(page, '本机诊断历史与缺证')
        await page.goto(new URL('/__dev/testing?view=archive&section=diagnostics', page.url()).href)
        const receipt = page.getByRole('link', { name: '查看诊断回执', exact: true })
        await receipt.click()
        const detail = page.getByRole('dialog', { name: '执行与证据', exact: true })
        await detail.getByText(/^记录版本 /u).waitFor()
        assert.equal(await page.getByRole('dialog').count(), 1, '指定诊断回执直接显示在阅读栏')
        assert.equal(await detail.locator('.erp-dev-quality-history').count(), 0)
        assert.equal(await page.getByRole('textbox', { name: '查找记录' }).isVisible(), true)
        await detail.getByRole('button', { name: '关闭', exact: true }).click()
        await detail.waitFor({ state: 'hidden' })
        assert.equal(states.get(page).writes + states.get(page).sessions, 0)
      },
    },
    {
      ...scenarios[0],
      name: 'dev-coverage-operation-readonly-desktop',
      path: '/__dev/quality',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      expectedConsoleErrorPatterns: [],
      beforeNavigate: async (page) => {
        await scenarios[0].beforeNavigate(page)
        const state = states.get(page)
        Object.assign(state, { mode: 'idle', empty: true, reads: 0, polls: 0, snapshots: 0 })
        const date = '2026-11-24T07:00:00.000Z'
        const id = 'b3000000-0000-4000-8000-000000000000'
        function operation(done) {
          const status = done ? 'completed' : 'running'
          const stage = done ? 'finished' : 'go'
          const message = done ? '采集完成' : '采集代码覆盖'
          return {
            kind: 'plush.dev-qa-coverage-operation-public',
            profile: 'baseline',
            id,
            revision: done ? 2 : 1,
            repository: { commit: 'b'.repeat(40), dirty: true, fingerprint: 'c'.repeat(64) },
            status,
            stage,
            message,
            outcome: done ? 'passed' : null,
            exitCode: done ? 0 : null,
            createdAt: date,
            updatedAt: date,
            finishedAt: done ? date : null,
            events: [{ at: date, stage, status, message }],
          }
        }
        await page.route('**/__dev/api/qa/business-chain-audit*', (route) => route.fulfill({ json: { batches: [] } }))
        await page.route('**/__dev/api/qa/coverage**', async (route) => {
          const { pathname } = new URL(route.request().url())
          if (route.request().method() !== 'GET' || pathname.endsWith('/session')) {
            state.writes++
            return route.fulfill({ status: 403 })
          }
          if (pathname.endsWith('/snapshot')) {
            state.snapshots++
            return route.fulfill({ json: { status: 'missing' } })
          }
          if (pathname.endsWith(`/operations/${id}`)) {
            state.polls++
            return route.fulfill({ json: { kind: 'plush.dev-qa-coverage-operation-result', operation: operation(true) } })
          }
          state.reads++
          if (state.currentReport) {
            return route.fulfill({ json: {
              status: 'current',
              report: {
                schemaVersion: 'plush-test-coverage-report/v1',
                generatedAt: date,
                repository: operation(true).repository,
                codeCoverage: { go: { status: 'collected', metrics: { statements: { covered: 8, total: 10 } } } },
              },
            } })
          }
          return route.fulfill({ json: { status: 'missing', operation: operation(state.polls > 0) } })
        })
      },
      verify: async (page) => {
        const state = states.get(page)
        await page.getByText('明细表', { exact: true }).click()
        const reports = page.getByRole('table', { name: '最近验证结果', exact: true })
        const progress = reports.getByRole('row').filter({ has: page.getByRole('rowheader', { name: '代码覆盖', exact: true }) }).getByText('第 3/11 阶段 · Go 测试与代码覆盖', { exact: true })
        await progress.waitFor()
        assert.equal(state.snapshots, 0, '正在采集时不预读历史报告')
        const { reads } = state
        await progress.waitFor({ state: 'hidden' })
        await reports.getByText('暂无覆盖结果', { exact: true }).first().waitFor()
        const legend = page.getByRole('group', { name: '按报告状态筛选' })
        await legend.getByRole('button', { name: /^待补证据/u }).waitFor()
        assert.equal(state.polls, 1)
        assert(state.reads > reads, '采集结束重新核对报告')
        assert.equal(state.snapshots, 1, '采集结束仍缺少报告时才核对历史来源')
        assert.equal(state.writes + state.sessions, 0)
        assert.equal(await reports.getByText('采集完成', { exact: true }).count(), 0, '采集结束不能替代覆盖报告')
        const gaps = legend.getByRole('button', { name: /^待补证据/u })
        const missing = await reports.getByText('暂无覆盖结果', { exact: true }).count()
        assert.equal(missing, 2)
        await legend.locator('.erp-dev-breakdown__bar label[data-tone="attention"]').last().click()
        await gaps.waitFor()
        assert.equal(await gaps.getAttribute('aria-pressed'), 'true')
        await gaps.press('Enter')
        await legend.getByRole('button', { name: /^全部/u, pressed: true }).waitFor()
        await gaps.press('Space')
        await legend.getByRole('button', { name: /^待补证据/u, pressed: true }).waitFor()
        assert.equal(await reports.locator('tbody tr').count(), 3)
        assert.equal(await reports.getByText('暂无覆盖结果', { exact: true }).count(), missing)
        assert.equal(await reports.getByText('仅提交通过', { exact: true }).count(), 0)
        await legend.getByRole('button', { name: /^全部/u }).click()
        await reports.getByText('暂无覆盖结果', { exact: true }).first().waitFor()
        state.currentReport = true
        await page.getByRole('button', { name: '刷新本次验证', exact: true }).click()
        const code = reports.getByRole('row').filter({ has: page.getByRole('rowheader', { name: '代码覆盖', exact: true }) })
        await code.getByText('工作区采集', { exact: true }).waitFor()
        assert.equal(state.snapshots, 1, '已取得工作区覆盖结果时不再请求历史快照')
        assert.equal(state.writes + state.sessions, 0)
        await assertNoHorizontalOverflow(page, '本次验证概览')
      },
    },
    {
      ...scenarios[0],
      name: 'dev-quality-gates-local-diagnostics-desktop-light',
      deviceScaleFactor: 2,
      expectedConsoleErrorPatterns: [
        /console error.*status of 503.*\/__dev\/api\/qa\/quality-gates:0:0$/u,
      ],
      verify: async (page) => {
        states.get(page).localOnly = true
        await scenarios[0].verify(page)
      },
    },
    {
      ...scenarios[0],
      name: 'dev-workbench-content-desktop-light',
      path: '/__dev/quality-gates?view=governance&filter=all',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      expectedConsoleErrorPatterns: [],
      verify: async (page) => {
        const view = page.locator('.erp-dev-quality-governance-view')
        await view.locator('.ant-table-row').first().waitFor()
        const row = view.locator('.ant-table-row').first()
        assert.equal(await view.locator('tbody tr[data-row-key] button').count(), 0)
        const label = await row.getByRole('cell').first().innerText()
        await row.getByRole('cell').nth(1).click()
        const detail = page.getByRole('dialog', { name: label, exact: true })
        await detail.waitFor()
        const listBox = await view.boundingBox()
        const detailBox = await detail.boundingBox()
        assert(listBox.x + listBox.width <= detailBox.x + 1, '宽屏门禁详情与清单左右并排')
        const next = view.locator('.ant-table-row').nth(1)
        const nextLabel = await next.getByRole('cell').first().innerText()
        await next.getByRole('cell').last().click()
        await page.getByRole('dialog', { name: nextLabel, exact: true }).waitFor()
        await row.press('Enter')
        await detail.waitFor()
        assert.equal(await detail.locator('[data-source-reference]').count(), 0)
        for (const label of ['防范风险', '触发时机', '适用范围', '失败影响', '与其他门禁关系', '调整条件']) await detail.getByText(label, { exact: true }).waitFor()
        assert(!/Stable key|正式执行入口引用|唯一验证记录/u.test(await detail.innerText()))
        await page.keyboard.press('Escape')
        await detail.waitFor({ state: 'hidden' })
        for (const width of [390, 1024, 1280, 1920]) {
          await page.setViewportSize({ width, height: 1080 })
          await page.waitForFunction(() => {
            const table = document.querySelector('.erp-dev-quality-governance-view table')
            return table && table.getBoundingClientRect().width <= table.closest('.ant-table-wrapper').clientWidth + 1
          })
          await row.getByText(label, { exact: true }).first().waitFor()
          await row.press(width === 390 ? 'Space' : 'Enter')
          await detail.waitFor()
          await page.keyboard.press('Escape')
          await detail.waitFor({ state: 'hidden' })
          await page.waitForFunction(() => document.activeElement?.matches('.erp-dev-quality-governance-view tr[data-row-key]'))
          await assertNoHorizontalOverflow(page, '门禁规则摘要')
        }
        assert.equal(states.get(page).writes, 0)
      },
    },
  ]
}
