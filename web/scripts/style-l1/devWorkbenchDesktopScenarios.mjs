import { expect } from 'playwright/test'
import { createQualityGapFixture } from './devQualityGateScenarios.mjs'
import { installIntegrationWorkspaceMock, verifyIntegrationWorkspace, verifyProjectGraphDirectory } from './devProjectGraphAssertions.mjs'
import { getDevWorkspaceAreaTools } from '../../src/dev-workbench/config/devWorkspaceTools.mjs'
import { DEV_QA_TESTING_ROUNDS } from '../../src/dev-workbench/config/devVerificationRoundPaths.mjs'
import { TASK_HANDLING_PAGE_SIZE, TASK_HANDLING_ROWS } from '../../src/dev-workbench/config/devTaskHandling.mjs'
import { ROLE_DISPLAY_NAMES } from '../../src/erp/utils/roleKeys.mjs'
import { installPermissionRelationshipMock } from './permissionRelationshipScenarios.mjs'
import { assertMermaidFits, fitMermaidDiagram, switchMermaidLayout, verifyMermaidViewer, verifyMermaidDarkTheme, waitForMermaidFit } from './mermaidViewerAssertions.mjs'
import {
  DEV_BUSINESS_RULES_ROUTE,
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_DOCS_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_INTEGRATION_ROUTE,
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_PERMISSION_RELATIONSHIPS_ROUTE,
  DEV_PRODUCT_ENGINEERING_ROUTE,
  DEV_DEVELOPMENT_RESOURCES_ROUTE,
  DEV_PRODUCT_CORE_ROUTE,
  DEV_PROJECT_SKILLS_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_QUALITY_ROUTE,
  DEV_SECONDARY_NAV_ITEMS,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_TASK_HANDLING_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
  DEV_VISUALIZATION_ROUTE,
  DEV_WORKSPACE_NAV_ITEMS,
} from '../../src/dev-workbench/config/devRoutes.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertDevDocsDirectorySpace, createDevDocsReadingFixture, verifyDevDocsApiReading, verifyDevDocsCardNavigation, verifyDevDocsLibrary, verifyDevDocsReadingNavigation, verifyDevDocsScopeHelp } from './devDocsLayoutAssertions.mjs'
import { installMissingCoverage, installTestingFixtures, testingCategory, testingMenu, testingPageTabs, testingTree, verifyGitlabEntry, verifyTestingOverview } from './devTestingOverviewAssertions.mjs'
import { openTestingDetails, closeTestingDetails } from './devTestingDetailsActions.mjs'
import { chooseSelectOption } from './selectControlActions.mjs'
import { installChangeList } from './devBusinessNavigationAcceptance.mjs'
import { createProductChangeDraftScenario } from './devProductCoreDraftScenarios.mjs'
import { createDataPreparationBrowserFixture, installDataPreparationBrowserRoutes } from './devDataPreparationScenarios.mjs'

const SPECIALIZED_ROUTES = new Set([
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
])

const DESKTOP_HEADING_BY_ROUTE = Object.freeze({
  [DEV_PRODUCT_CORE_ROUTE]: '需求变更',
  [DEV_TASK_HANDLING_ROUTE]: '岗位与任务',
  [DEV_PERMISSION_RELATIONSHIPS_ROUTE]: '岗位与任务',
  [DEV_INTEGRATION_ROUTE]: '接口与数据',
  [DEV_BUSINESS_RULES_ROUTE]: '规则与事实',
  '/__dev/ui-design': '设计与组件',
  '/__dev/delivery': '交付核对',
  [DEV_QUALITY_ROUTE]: '改动核对',
  [DEV_TESTING_ROUTE]: '改动核对',
  '/__dev/business-chain-audit': '执行与证据',
  [DEV_DOCS_ROUTE]: '文档与规范',
  [DEV_PROJECT_SKILLS_ROUTE]: '文档与规范',
  [DEV_VISUALIZATION_ROUTE]: '文档与规范',
})

const ORDINARY_DEV_ROUTES = Object.freeze(
  [...DEV_WORKSPACE_NAV_ITEMS, ...DEV_SECONDARY_NAV_ITEMS]
    .filter((item) => !SPECIALIZED_ROUTES.has(item.route))
    .map((item) => {
      return Object.freeze({
        key: item.key,
        route: item.route,
        expectedRoute: item.route,
        title:
          DESKTOP_HEADING_BY_ROUTE[item.route] ||
          DEV_PAGE_TITLE_BY_ROUTE[item.route] ||
          item.label,
      })
    })
)

export function createDevWorkbenchDesktopScenarios({
  assert,
  assertNoHorizontalOverflow,
  expectHeading,
}) {
  const scenarios = ORDINARY_DEV_ROUTES.map((item) => ({
    name: `dev-page-${item.key}-desktop-light`,
    path: item.route,
    ...(item.route === DEV_PRODUCT_CORE_ROUTE ? { beforeNavigate: installChangeList } : {}),
    ...(item.route === DEV_PERMISSION_RELATIONSHIPS_ROUTE
      ? { beforeNavigate: installPermissionRelationshipMock }
      : item.route === DEV_INTEGRATION_ROUTE
        ? { beforeNavigate: installIntegrationWorkspaceMock }
        : item.route === DEV_TESTING_ROUTE || item.route === DEV_QUALITY_ROUTE || item.route === '/__dev/business-chain-audit'
          ? { beforeNavigate: async (page) => {
              await installMissingCoverage(page)
              await page.route('**/__dev/api/qa/quality-gates/integration-evidence', (route) => route.fulfill({ json: {
                kind: 'plush.integration-evidence', current: false, scenarios: [], run: null, ruleTests: [],
              } }))
            } }
        : {}),
    viewport: { width: 1440, height: 900 },
    ...(item.route === DEV_INTEGRATION_ROUTE
      ? { expectedConsoleErrorPatterns: [/console error.*status of 500.*\/__dev\/api\/qa\/quality-gates\/rpc-contract-review\?range=worktree/u] }
      : {}),
    verify: async (page) => {
      await expectHeading(page, item.title)
      const root = page.locator('.erp-dev-workspace-page')
      await root.waitFor({ state: 'visible', timeout: 10_000 })
      assert.equal(
        await root.count(),
        1,
        `${item.route} 应只有一个工作台页面根节点`
      )
      assert.equal(
        new URL(page.url()).pathname.replace(/\/+$/u, '') || '/',
        item.expectedRoute.replace(/\/+$/u, '') || '/',
        `${item.route} 桌面 smoke 必须落到登记页面`
      )
      if (item.route === DEV_TASK_HANDLING_ROUTE) {
        const header = root.locator('.erp-dev-task-handling__header')
        const main = root.locator('main')
        const title = header.getByRole('heading', { name: '岗位与任务', exact: true })
        const tabSelector = '.erp-dev-task-handling__header [role="tablist"]'
        const tabList = header.getByRole('tablist', { name: '岗位与任务视图', exact: true })
        const listTab = tabList.getByRole('tab', { name: '任务清单', exact: true })
        const commonRules = header.getByRole('button', { name: '通用办理规则', exact: true })
        const tabBox = await tabList.boundingBox()
        const titleBox = await title.boundingBox()
        assert(tabBox.x >= titleBox.x + titleBox.width, '桌面页签应位于标题右侧')
        assert(Math.abs(titleBox.y + titleBox.height / 2 - tabBox.y - tabBox.height / 2) <= 1, '桌面标题与页签应同排居中')
        assert.equal(await main.getByRole('tablist').count(), 0)
        assert.equal(await page.getByRole('tablist', { name: '岗位与任务视图', exact: true }).count(), 1)
        assert.equal(await listTab.getAttribute('aria-selected'), 'true')
        assert.equal(await page.getByRole('region', { name: '必填与选填', exact: true }).count(), 0)
        await commonRules.click()
        await expect(page.getByRole('region', { name: '任务清单', exact: true })).toHaveCount(0)
        const common = page.locator('[aria-label="通用任务协作条件"]')
        assert.deepEqual(await common.locator('dt').allTextContents(), ['标记任务受阻', '解除任务阻塞', '转交任务', '催办任务'])
        assert.equal(await common.getByRole('button').count(), 0, 'the workbench describes conditions without granting task actions')
        const inputs = page.getByRole('region', { name: '必填与选填', exact: true })
        const inputRows = inputs.locator('.ant-table-row')
        assert.equal(await inputRows.count(), 9)
        for (const [action, input] of [
          ['解除任务阻塞', '处理说明选填'], ['催办任务', '催办说明选填'],
          ['普通审批通过、用料审核通过', '审批意见选填'],
          ['收付款、库存调整和生产异常审批通过', '审批意见必填'],
          ['退回／驳回', '退回原因必填'], ['完成协调跟进', '处理结果必填'],
        ]) assert.match(await inputRows.filter({ hasText: action }).innerText(), new RegExp(input, 'u'))
        assert.match(await inputs.innerText(), /未补充说明.*未记录/su)
        assert.equal(await inputs.getByRole('button').count(), 0)
        await assertNoHorizontalOverflow(page)
        await listTab.click()
        const before = await header.boundingBox()
        const list = page.getByRole('region', { name: '任务清单', exact: true })
        const filters = list.getByRole('group', { name: '任务清单筛选', exact: true })
        const clear = filters.getByRole('button', { name: '清空筛选', exact: true })
        const table = list.locator('.erp-dev-task-catalog')
        await expect(table).toBeVisible()
        const filterGroups = ['办理岗位', '办理类型', '手机支持']
        const filterDefaults = { 办理岗位: '全部岗位', 办理类型: '全部类型', 手机支持: '全部手机范围' }
        const filterInput = (name) => filters.getByRole('combobox', { name, exact: true })
        const filterGroup = (name) => filters.locator('.app-select').filter({
          has: page.getByRole('combobox', { name, exact: true }),
        })
        const filterValue = (group, value) => filterGroup(group)
          .locator('.ant-select-selection-item, .ant-select-selection-placeholder')
          .filter({ hasText: value })
        const searchFilter = filters.locator('input[aria-label="搜索办理事项"]')
        const clearFilters = async () => {
          await clear.click()
          for (const group of filterGroups) await filterValue(group, filterDefaults[group]).waitFor()
          assert.equal(await clear.isEnabled(), false)
          assert(await filters.evaluate((element) => document.activeElement === element))
        }
        const chooseFilter = async (group, option) => {
          await filterInput(group).press('ArrowDown')
          await page.locator('.ant-select-dropdown:visible .ant-select-item-option')
            .getByText(option, { exact: true }).click()
          await filterValue(group, option).waitFor()
        }
        const clearFilter = async (group) => {
          const control = filterGroup(group)
          await control.hover()
          await control.locator('.ant-select-clear').click()
          await filterValue(group, filterDefaults[group]).waitFor()
        }
        const verifyInlineFilters = async () => {
          const filterBox = await filters.boundingBox()
          const tableBox = await table.boundingBox()
          assert(filterBox.y + filterBox.height <= tableBox.y, '筛选区应在表格上方且不覆盖表格')
          for (const name of filterGroups) {
            const group = filterGroup(name)
            assert(await group.isVisible(), `${name}应直接显示`)
            assert(await group.evaluate((element) => element.scrollWidth <= element.clientWidth), `${name}筛选控件应完整显示`)
          }
        }
        await verifyInlineFilters()
        assert.equal(await list.getByRole('button', { name: /^筛选/u }).count(), 0)
        assert.equal(await filters.getByRole('button', { name: '收起', exact: true }).count(), 0)
        assert.equal(await page.getByRole('dialog', { name: '筛选条件', exact: true }).count(), 0)
        assert.equal(await clear.count(), 1)
        assert.equal(await clear.isEnabled(), false)
        const filterBefore = await filters.boundingBox()
        const clearBefore = await clear.boundingBox()
        assert.deepEqual(await filters.getByRole('combobox').evaluateAll((controls) => controls.map((control) => control.getAttribute('aria-label'))), filterGroups)
        for (const group of filterGroups) await filterValue(group, filterDefaults[group]).waitFor()
        assert.equal(await listTab.getAttribute('aria-selected'), 'true')
        assert.deepEqual(await table.getByRole('columnheader').allTextContents(),
          ['', '办理事项', '办理岗位', '办理类型', '办理条件与输入', '结果与交接', '电脑', '手机'])
        const dataRows = table.locator('.ant-table-row')
        assert.equal(await dataRows.count(), TASK_HANDLING_PAGE_SIZE)
        const openRecord = list.getByRole('button', { name: '查看办理条件', exact: true })
        await expect(openRecord).toBeDisabled()
        await dataRows.first().getByRole('radio').check()
        await expect(openRecord).toBeEnabled()
        await table.locator('.ant-pagination-next button').click()
        await page.waitForURL((url) => url.searchParams.get('page') === '2')
        const secondPageEntry = dataRows.first().locator('button[data-task-entry]')
        await secondPageEntry.click()
        await page.locator('[data-task-detail]').waitFor()
        assert.equal(await table.count(), 0)
        await page.goBack()
        await page.waitForURL((url) => url.searchParams.get('page') === '2' && !url.searchParams.has('stage'))
        await expect(secondPageEntry).toBeFocused()
        for (const [key, label] of Object.entries(ROLE_DISPLAY_NAMES)) {
          await chooseFilter('办理岗位', label)
          await page.waitForFunction(({ roleKey, roleLabel }) => {
            const rows = [...document.querySelectorAll('.erp-dev-task-catalog .ant-table-row')]
            return new URL(window.location.href).searchParams.get('role') === roleKey &&
              rows.length > 0 && rows.every((row) => row.children[2]?.textContent.startsWith(roleLabel))
          }, { roleKey: key, roleLabel: label })
          const readKeys = () => dataRows.evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-key')))
          const keys = await readKeys()
          const expected = TASK_HANDLING_ROWS.filter((row) => row.roleKeys.includes(key)).map((row) => row.key)
          for (let pageNumber = 2; (pageNumber - 1) * TASK_HANDLING_PAGE_SIZE < expected.length; pageNumber += 1) {
            await table.locator('.ant-pagination-next button').click()
            await page.waitForURL((url) => Number(url.searchParams.get('page')) === pageNumber)
            await dataRows.first().and(page.locator(`[data-row-key="${expected[(pageNumber - 1) * TASK_HANDLING_PAGE_SIZE]}"]`)).waitFor()
            keys.push(...await readKeys())
          }
          assert.deepEqual(keys, expected, `${label} 办理事项缺失或混入其他岗位`)
          await assertNoHorizontalOverflow(page)
          if (key === 'engineering') {
            assert.equal(keys.length, 2)
            const text = await page.locator('.erp-dev-task-matrix').innerText()
            assert.match(text, /工程资料修订与自动送审/u)
            assert.match(text, /老板审核.*另一位财务复核/u)
            assert.doesNotMatch(text, /销售订单编制与提交|订单审批/u)
          }
        }
        await chooseFilter('办理岗位', '业务')
        await page.reload()
        await expectHeading(page, '岗位与任务')
        assert.equal(new URL(page.url()).searchParams.get('role'), 'sales')
        await filterValue('办理岗位', '业务').waitFor()
        assert.equal(await page.getByRole('alert').count(), 0)
        await clearFilters()
        assert.equal(new URL(page.url()).searchParams.has('role'), false)
        await filters.press('Tab')
        assert(await searchFilter.evaluate((input) => document.activeElement === input))
        await chooseFilter('办理类型', '审核决策')
        const rows = table.locator('.ant-table-row')
        for (const role of ['老板', 'PMC', '财务']) await rows.filter({ hasText: role }).first().waitFor()
        const approvalRow = page.locator('[data-row-key="process/sales_order_acceptance/order_approval"]')
        assert.match(await approvalRow.innerText(), /审批通过 \/ 审批退回/u)
        await chooseFilter('办理岗位', 'PMC')
        await chooseFilter('手机支持', '仅查看')
        assert.equal(await rows.count(), 0)
        await verifyInlineFilters()
        await clearFilter('手机支持')
        assert.equal(await rows.count(), 1)
        await page.reload()
        await page.getByRole('button', { name: '订单评审', exact: true }).waitFor()
        assert.equal(await rows.count(), 1)
        await filterValue('办理岗位', 'PMC').waitFor()
        await filterValue('办理类型', '审核决策').waitFor()
        assert.equal(await page.getByRole('alert').count(), 0)
        await clearFilters()
        for (const [locator, original] of [[header, before], [filters, filterBefore], [clear, clearBefore]]) {
          const after = await locator.boundingBox()
          for (const key of ['x', 'y', 'width', 'height']) assert(Math.abs(original[key] - after[key]) <= 1, `页头和筛选操作的 ${key} 不应跳动`)
        }
        await page.setViewportSize({ width: 320, height: 720 })
        const narrowTabs = await tabList.boundingBox()
        const narrowTitle = await title.boundingBox()
        const narrowMain = await main.boundingBox()
        assert(narrowTabs.y >= narrowTitle.y + narrowTitle.height, '空间不足时页签应在页头内换行')
        assert(narrowTabs.y + narrowTabs.height <= narrowMain.y, '窄窗口页签应完整位于正文前')
        assert(await tabList.evaluate((element) => element.scrollWidth <= element.clientWidth), '320px 窗口应完整显示岗位与任务页签')
        await assertNoHorizontalOverflow(page)

        await page.setViewportSize({ width: 1024, height: 360 })
        await verifyInlineFilters()
        assert(await filters.evaluate((element) => element.scrollWidth <= element.clientWidth), '窄窗口中筛选区应完整显示')
        await chooseFilter('手机支持', '仅查看')
        await clearFilters()
        await assertNoHorizontalOverflow(page)

        await chooseFilter('办理岗位', '生产经理')
        await chooseFilter('办理类型', '单据与明细编辑')
        await chooseFilter('手机支持', '仅查看')
        const detail = table.locator('[data-row-key="sewing_execute"]').getByRole('button').first()
        const tableScroll = table.locator('.ant-table-content, .ant-table-body')
        await detail.focus()
        const scrollLeft = await tableScroll.evaluate((node) => {
          node.scrollLeft = 96
          return node.scrollLeft
        })
        assert(scrollLeft > 0, '验证窄窗口下表内横向滚动的恢复')
        await detail.press('Enter')
        const actionDetail = list.locator('[data-relation-action]')
        const initialAction = await actionDetail.getAttribute('data-relation-action')
        await list.getByRole('combobox', { name: '关联动作', exact: true }).press('ArrowDown')
        await page.getByRole('option').last().click()
        await page.waitForFunction(() => new URL(window.location.href).searchParams.has('action'))
        const selectedSearch = new URL(page.url()).search
        const action = new URLSearchParams(selectedSearch).get('action')
        assert.notEqual(action, initialAction)
        await page.waitForFunction((selected) => document.querySelector('[data-relation-action]')?.dataset.relationAction === selected, action)
        await page.evaluate(() => window.scrollTo({ top: 420, behavior: 'instant' }))
        const scrollTop = await page.evaluate(() => window.scrollY)
        assert(scrollTop > 0, '验证列表恢复前必须实际离开页首')
        const stickyHeader = await header.boundingBox()
        const stickyTabs = await tabList.boundingBox()
        assert(Math.abs(stickyHeader.y) <= 1 && stickyTabs.y >= 0 && stickyTabs.y + stickyTabs.height <= stickyHeader.y + stickyHeader.height, '滚动后仍能在吸顶页头切换页签')
        await commonRules.click()
        await inputs.waitFor()
        await waitForFiniteAnimations(page, { selector: tabSelector })
        assert.equal(await page.evaluate(() => window.scrollY), 0)
        await listTab.press('Enter')
        await listTab.and(page.locator('[aria-selected="true"]')).waitFor()
        await waitForFiniteAnimations(page, { selector: tabSelector })
        await page.waitForFunction(() => document.activeElement?.id === 'dev-task-handling-tab-list')
        const restoredTop = await page.evaluate(() => window.scrollY)
        assert(Math.abs(restoredTop - scrollTop) <= 1, `切回清单应恢复纵向位置 ${scrollTop}，实际为 ${restoredTop}`)
        assert.equal(new URL(page.url()).search, selectedSearch)
        assert.equal(await table.count(), 0)
        assert.equal(await actionDetail.getAttribute('data-relation-action'), action)
        await filterValue('办理岗位', '生产经理').waitFor()
        await filterValue('办理类型', '单据与明细编辑').waitFor()
        await filterValue('手机支持', '仅查看').waitFor()
        // 规则、关联动作和详情分别保留浏览历史，逐层返回原清单。
        await page.goBack()
        await expect(inputs).toBeVisible()
        await page.goBack()
        await expect(actionDetail).toHaveAttribute('data-relation-action', action)
        await page.goBack()
        await expect(actionDetail).toHaveAttribute('data-relation-action', initialAction)
        await page.goBack()
        await expect(detail).toBeFocused()
        await expect.poll(() => tableScroll.evaluate((node) => node.scrollLeft)).toBe(scrollLeft)
        await assertNoHorizontalOverflow(page)
      }
      if (item.route === DEV_CUSTOMER_CONFIG_ROUTE) {
        const initialURL = page.url()
        const unexpected = []
        const observe = (request) => {
          const path = new URL(request.url()).pathname
          if (path.startsWith('/__dev/api/customer-') && (request.method() !== 'GET' || path.endsWith('/session'))) unexpected.push(path)
        }
        page.on('request', observe)
        try {
          await page.goto(new URL('/__dev/customer-config?customer=yoyoosun&view=preflight&section=flow&reviewChain=production_exception', page.url()).href)
          const review = page.getByRole('region', { name: '链路配置与核对', exact: true })
          await review.getByText('已登记候选，按目标读回核对', { exact: true }).waitFor()
          await review.getByText(/exception_decision_approval/u).first().waitFor()
          assert.equal(await page.getByRole('button', { name: /生成客户包流程候选|下载流程候选|校验候选|从模板新建草稿/u, includeHidden: true }).count(), 0)
          assert.equal(await page.getByText(/--process-candidate|--deployment-target/u).count(), 0)
          assert.deepEqual(unexpected, [])
        } finally {
          page.off('request', observe)
        }
        await page.goto(initialURL)
      }
      if (item.route === '/__dev/business-chain-audit') {
        const nav = page.locator('.erp-dev-workspace-nav')
        const assertSelectedMenu = async (label) => {
          assert.deepEqual(await nav.locator('a[aria-current="page"]').allTextContents(), [label])
        }
        const batch = 'ui-controls-fixture'
        let batches = []
        const chains = ['采购', '出货'].map((label, index) => ({
          key: ['purchase_to_inventory', 'delivery_to_settlement'][index],
          label: `${label}测试链`,
          summary: `${label}模拟读回`,
          status: index === 0 ? 'failed' : 'passed',
          statusLabel: index === 0 ? '阻断' : '通过',
          stepCount: 1,
          scenarios: [],
          evidence: [],
          steps: [{
            key: `step_${index}`,
            number: 1,
            label: `${label}步骤`,
            responsibleRole: '测试岗位',
            status: index === 0 ? 'failed' : 'passed',
            statusLabel: index === 0 ? '阻断' : '通过',
            level: '页面夹具',
            observed: index === 0 ? '测试未通过' : '出货执行已核对',
            fromLabel: '准备',
            toLabel: '读回',
            preconditions: [],
            actions: [],
            results: [],
            facts: [],
          }],
        }))
        const data = {
          batch,
          files: [{ path: 'report.json', bytes: 1, sha256: 'a'.repeat(64) }],
          freshness: 'historical',
          definitionComparison: { status: 'unverified', chains: [] },
          execution: { status: 'verified', environment: '执行机本地 · 隔离 PostgreSQL · 模拟数据', finishedAt: '2026-10-22T03:00:00Z', command: 'node scripts/qa/transaction-browser-isolated.mjs --run --fulfillment-branches', outcome: 'failed' },
          currentRepository: { commit: 'b'.repeat(40), dirty: true },
          report: {
            title: '链路读取模拟批次',
            generatedAt: '2026-10-22T03:00:00Z',
            verdict: '模拟失败用于验证筛选',
            scope: {
              sourceCommit: 'a'.repeat(40),
              customer: 'demo',
              data: '页面夹具',
              mode: 'fixture',
              terminal: '读回',
              notIncluded: ['真实业务'],
              chainCount: 2,
              stepCount: 2,
              registeredScenarioCount: 0,
            },
            metrics: { stepStates: { failed: 1, passed: 1 } },
            chains,
            lineage: [],
            findings: [],
            coverageLimits: ['仅证明页面操作'],
            createEdit: [],
            mobileActions: [],
            pages: [],
            printing: { templates: [] },
            pdfValidation: { templates: [] },
            evidence: [],
          },
        }
        const readyBatch = { id: batch, status: 'ready', generatedAt: data.report.generatedAt, chainKeys: chains.map(({ key }) => key) }
        const fullBatch = `${batch}-full`
        const fullChains = [...chains, ...Array.from({ length: 9 }, (_, index) => {
          const stepCount = index === 8 ? 15 : 10
          return {
            ...chains[0],
            key: `sample_${index}`,
            label: `第 ${index + 1} 条样例链路`,
            stepCount,
            steps: Array.from({ length: stepCount }, (_, step) => ({
              ...chains[0].steps[0], key: `sample_step_${step}`, number: step + 1, label: `样例交接 ${step + 1}`,
            })),
          }
        })]
        const fullData = { ...data, batch: fullBatch, report: {
          ...data.report,
          scope: { ...data.report.scope, chainCount: 11, stepCount: 97 },
          metrics: { stepStates: { failed: 96, passed: 1 } },
          chains: fullChains,
        } }
        let reportReads = 0
        await page.route('**/__dev/api/qa/business-chain-audit**', (route) => {
          const { pathname, searchParams } = new URL(route.request().url())
          if (!pathname.endsWith('/report')) return route.fulfill({ json: { batches } })
          reportReads += 1
          return route.fulfill({ json: { [batch]: data, [fullBatch]: fullData }[searchParams.get('batch')] || {} })
        })
        await page.goto(new URL('/__dev/business-chain-audit', page.url()).href)
        await page.getByText('尚未采集链路实测报告。', { exact: true }).waitFor()
        assert.equal(await page.locator('main .erp-dev-testing-scope').count(), 0)
        await assertSelectedMenu('执行与证据')
        assert.equal(await page.getByRole('combobox', { name: '实跑批次' }).count(), 0)
        const auditTabs = page.getByRole('main').getByRole('tablist', { name: '链路实测报告视图', exact: true })
        const auditTab = (name) => auditTabs.getByRole('tab', { name, exact: true })
        assert.deepEqual(await auditTabs.getByRole('tab').allTextContents(), ['链路结果', '批次证据'])
        await auditTabs.evaluate((node) => { node.dataset.qaOriginalTabs = 'true' })
        batches = [readyBatch]
        await page.getByRole('button', { name: '重读链路实测', exact: true }).click()
        const reportRoot = page.locator('[data-dev-chain-audit]')
        const purchaseChain = reportRoot.getByRole('button', { name: '采购测试链', exact: true })
        const chainList = reportRoot.getByRole('navigation', { name: '链路结果', exact: true })
        const steps = reportRoot.getByRole('region', { name: '步骤明细', exact: true })
        const stepTable = steps.getByRole('table')
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        await purchaseChain.getByText('阻断 · 采购步骤', { exact: true }).waitFor()
        assert.deepEqual(await stepTable.getByRole('columnheader').allTextContents(), ['', '环节', '结果', '实际操作与读回'])
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 2, '默认直接显示全部链路步骤')
        assert.equal(await reportRoot.getByRole('button', { name: /^(查看全部步骤|收起步骤)$/u }).count(), 0)
        assert.equal(await reportRoot.getByRole('tablist').count(), 1, '正文只保留链路报告内签')
        assert.equal(await auditTabs.getAttribute('data-qa-original-tabs'), 'true', '空态和读到报告后保持原页签节点')
        assert.equal(await page.getByRole('combobox', { name: '实跑批次' }).count(), 0, '只有一个批次时无需选择')
        const execution = reportRoot.getByRole('region', { name: '本批执行', exact: true })
        await execution.getByText('运行未通过 · 2 条链路 · 1/2 环节通过 · 1 阻断').waitFor()
        const batchDetails = execution.getByText('批次与运行命令', { exact: true })
        const command = execution.getByText(data.execution.command, { exact: true })
        assert.equal(await command.isVisible(), false, '批次技术详情按需查看')
        await batchDetails.click()
        const commandBox = await command.boundingBox()
        assert(commandBox.y + commandBox.height < 720, '展开后运行命令在首屏可读')
        assert.equal(await execution.getByRole('button', { name: '复制命令', exact: true }).count(), 0)
        await batchDetails.click()
        await page.setViewportSize({ width: 412, height: 820 })
        await assertNoHorizontalOverflow(page, '链路实测窄屏与表格')
        await purchaseChain.click()
        const stepHeading = steps.getByRole('heading', { name: '采购测试链 · 步骤', exact: true })
        await stepHeading.waitFor()
        assert.equal(await stepHeading.evaluate((element) => document.activeElement === element), true)
        const auditTrack = steps.getByRole('list', { name: '所选链路执行轨迹', exact: true })
        const shownStep = auditTrack.getByRole('button', { name: /^1\. 采购步骤/u })
        await shownStep.press('Enter')
        assert.equal(await shownStep.getAttribute('aria-pressed'), 'true')
        assert.equal(new URL(page.url()).searchParams.get('stepFocus'), chains[0].steps[0].key)
        await page.reload()
        await auditTrack.getByRole('button', { name: /^1\. 采购步骤/u, pressed: true }).waitFor()
        await page.goBack()
        await expect(chainList.getByRole('textbox')).toBeFocused()
        assert.equal(new URL(page.url()).searchParams.has('chain'), false)
        await purchaseChain.click()
        await steps.getByRole('button', { name: '查看全部链路', exact: true }).click()
        await expect(chainList.getByRole('textbox')).toBeFocused()
        await page.getByRole('button', { name: '打开工作台导航', exact: true }).click()
        const compact = page.getByRole('dialog', { name: '开发页面导航', exact: true })
        await compact.getByRole('link', { name: '建模工作台', exact: true }).waitFor()
        await compact.getByRole('link', { name: '质量验证', exact: true }).click()
        await compact.waitFor({ state: 'hidden' })
        await page.goBack()
        await execution.waitFor()
        await page.setViewportSize({ width: 1440, height: 900 })
        await reportRoot.getByText('历史报告 · 定义待核对', { exact: true }).waitFor()
        for (const width of [1024, 1280]) {
          await page.setViewportSize({ width, height: 850 })
          const before = await chainList.boundingBox()
          await purchaseChain.click()
          await stepHeading.waitFor()
          const after = await chainList.boundingBox()
          const reader = await steps.boundingBox()
          const table = await stepTable.boundingBox()
          const track = await auditTrack.boundingBox()
          assert(after.x + after.width <= reader.x && Math.abs(after.y - reader.y) <= 1, width + 'px 目录和步骤同排')
          assert(Math.abs(before.y - after.y) <= 1, width + 'px 选择链路不会移动目录和步骤首行')
          assert(table.y - reader.y < 140 && table.y + table.height <= track.y, width + 'px 步骤表紧接筛选，执行轨迹位于表后')
          await assertNoHorizontalOverflow(page, '链路目录与步骤 ' + width + 'px')
          if (width === 1024) await steps.getByRole('button', { name: '查看全部链路', exact: true }).click()
        }
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor({ state: 'hidden' })
        assert.equal(new URL(page.url()).searchParams.get('chain'), 'purchase_to_inventory')
        assert.equal(await purchaseChain.getAttribute('aria-current'), 'true')
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 1)
        assert.equal(new URL(page.url()).searchParams.get('batch'), batch, '默认读取的实际批次写入 URL，关联返回不漂移到另一批次')
        const ledger = reportRoot.getByRole('link', { name: '产品能力进度台账', exact: true })
        await ledger.click()
        await expect(page).toHaveURL((url) => url.pathname === '/__dev/docs' && url.searchParams.get('path') === 'docs/product/产品能力进度台账.md')
        await page.goBack()
        await stepTable.waitFor()
        assert.equal(new URL(page.url()).searchParams.get('batch'), batch)
        assert.equal(new URL(page.url()).searchParams.get('chain'), 'purchase_to_inventory')
        await expect(ledger).toBeFocused()
        const stepDrawer = page.getByRole('dialog', { name: '链路执行步骤', exact: true })
        for (const trigger of [stepTable.getByRole('button', { name: '1. 采购步骤', exact: true }), steps.getByRole('button', { name: '查看步骤证据', exact: true })]) {
          await trigger.click()
          await stepDrawer.getByText('测试岗位', { exact: true }).waitFor()
          await stepDrawer.getByText('页面夹具', { exact: true }).waitFor()
          await stepDrawer.press('Escape')
          await stepDrawer.waitFor({ state: 'hidden' })
          await page.waitForFunction((name) => document.activeElement?.textContent.trim() === name, (await trigger.textContent()).trim())
        }
        await page.reload()
        const allChains = reportRoot.getByRole('button', { name: '查看全部链路', exact: true })
        await allChains.click()
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 2)
        assert.equal(new URL(page.url()).searchParams.has('chain'), false)
        const stepSearch = page.getByRole('textbox', { name: '搜索环节、岗位或实际读回', exact: true })
        assert.equal(await stepSearch.evaluate((element) => element === document.activeElement), true, '清除链路筛选后焦点留在步骤筛选区')
        await stepSearch.fill('采购')
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 2, 'typing keeps the current chain results')
        await stepSearch.press('Enter')
        await page.waitForURL((url) => url.searchParams.get('q') === '采购')
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor({ state: 'hidden' })
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 1)
        await stepSearch.locator('xpath=..').getByRole('button', { name: '清除搜索', exact: true }).click()
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 2)

        const readsBeforeTabs = reportReads
        await auditTabs.evaluate((node) => { node.dataset.qaOriginalTabs = 'true' })
        const reviewFilter = page.getByRole('button', { name: '待复验', exact: true })
        const readback = stepTable.locator('.erp-dev-chain-audit__readback')
        await readback.locator('summary').click()
        await readback.getByText('出货执行已核对', { exact: true }).waitFor()
        await reviewFilter.click()
        await page.waitForURL((url) => url.searchParams.get('status') === 'review')
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor({ state: 'hidden' })
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 1)
        await stepTable.getByText('测试未通过', { exact: true }).waitFor()
        await assertSelectedMenu('执行与证据')
        await auditTab('批次证据').click()
        assert.equal(await auditTabs.getAttribute('data-qa-original-tabs'), 'true', '报告页签切换保持同一节点')
        assert.match(await page.getByRole('link', { name: '下载 JSON 回执', exact: true }).getAttribute('href'), /artifact\?batch=ui-controls-fixture&file=report.json$/u)
        assert.equal(await reportRoot.getByRole('heading', { name: /可下载证据清单/u }).count(), 0)
        assert.doesNotMatch(await reportRoot.innerText(), /下载 report\.(?:html|md|json)/u)
        assert.equal(reportReads, readsBeforeTabs, '查看同批不同页签复用已读报告')
        await page.reload()
        await auditTabs.getByRole('tab', { name: '批次证据', exact: true, selected: true }).waitFor()
        await page.goBack()
        await auditTabs.getByRole('tab', { name: '链路结果', exact: true, selected: true }).waitFor()
        await page.getByRole('button', { name: '待复验', exact: true, pressed: true }).waitFor()
        await page.goForward()
        await auditTabs.getByRole('tab', { name: '批次证据', exact: true, selected: true }).waitFor()
        await page.goto(new URL('/__dev/business-chain-audit?batch=' + batch + '&details=report', page.url()).href)
        await auditTabs.getByRole('tab', { name: '批次证据', exact: true, selected: true }).waitFor()
        await reportRoot.getByText('模拟失败用于验证筛选', { exact: true }).waitFor()
        await reportRoot.getByText('a'.repeat(40), { exact: true }).waitFor()
        await reportRoot.getByRole('heading', { name: '与当前业务链定义核对', exact: true }).waitFor()
        assert.equal(await page.getByRole('dialog', { name: '报告详情' }).count(), 0)
        await auditTab('链路结果').click()
        await purchaseChain.click()
        await page.waitForURL((url) => url.searchParams.get('chain') === 'purchase_to_inventory')
        const chainSearch = page.getByRole('textbox', { name: '查找链路', exact: true })
        await chainSearch.fill('采购')
        await chainSearch.press('Enter')
        await page.waitForURL((url) => url.searchParams.get('chainQuery') === '采购')
        await chainList.getByRole('button', { name: '出货测试链', exact: true }).waitFor({ state: 'hidden' })
        assert.equal(await chainList.getByRole('button', { name: /测试链$/u }).count(), 1)
        const reportURL = page.url()
        await testingMenu(page).getByRole('link', { name: '改动核对', exact: true }).click()
        await testingPageTabs(page, '改动核对').getByRole('tab', { name: '本次验证', exact: true, selected: true }).waitFor()
        await testingMenu(page).getByRole('link', { name: '执行与证据', exact: true }).waitFor()
        await page.goBack()
        await stepTable.waitFor()
        assert.equal(page.url(), reportURL, '浏览器返回保留报告批次和步骤范围')
        assert.equal(await page.locator('header.erp-dev-chain-audit-header').getByRole('link', { name: '业务链路', exact: true }).count(), 0, '报告正文不重复导航入口')
        assert.equal(await chainSearch.inputValue(), '采购')
        assert.equal(await nav.getByRole('link', { name: '建模工作台', exact: true }).count(), 1, '测试报告保留其他责任区二级入口')
        await testingMenu(page).getByRole('link', { name: '改动核对', exact: true }).click()
        await page.waitForURL((url) => url.pathname === DEV_QUALITY_ROUTE)
        await expectHeading(page, '改动核对')
        await assertSelectedMenu('改动核对')
        await page.goBack()
        await stepTable.getByText('1. 采购步骤', { exact: true }).waitFor()
        await assertSelectedMenu('执行与证据')
        await page.setViewportSize({ width: 1100, height: 800 })
        await assertNoHorizontalOverflow(page, '链路唯一选择入口与窄窗口')
        const returnLink = testingMenu(page).getByRole('link', { name: '改动核对', exact: true })
        const reloadReport = page.getByRole('button', { name: '重读链路实测', exact: true })
        const controlsBefore = [await returnLink.boundingBox(), await reloadReport.boundingBox()]
        batches = [readyBatch, { id: 'broken-fixture', status: 'invalid' }]
        await reloadReport.click()
        await page.getByRole('combobox', { name: '实跑批次' }).waitFor()
        const controlsAfter = [await returnLink.boundingBox(), await reloadReport.boundingBox()]
        for (const [index, before] of controlsBefore.entries()) {
          for (const axis of ['x', 'y']) assert(Math.abs(before[axis] - controlsAfter[index][axis]) <= 1, '批次选项就绪后返回和重读入口保持位置')
        }
        const batchSelect = page.locator('.erp-dev-chain-audit__batch-select .ant-select-selector')
        await batchSelect.click()
        await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByText('broken-fixture · 报告不完整', { exact: true }).click()
        await page.getByText('链路报告读取失败，请核对批次与证据清单', { exact: true }).waitFor()
        assert.equal(await reportRoot.getByRole('table').count(), 0, '损坏批次不能残留上次结果')
        assert.equal(await page.getByText('尚未采集链路实测报告。', { exact: true }).count(), 0, '错误不能伪装成未采集')
        await batchSelect.click()
        await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').getByText(/2026/u).click()
        await page.getByRole('button', { name: '采购测试链', exact: true }).waitFor()
        await page.goto(new URL(`/__dev/business-chain-audit?batch=${fullBatch}&chain=${fullChains[2].key}&step=${fullChains[2].steps[0].key}`, page.url()).href)
        const path = steps.getByRole('region', { name: '本批交接路径', exact: true })
        await path.waitFor()
        const neighbors = path.getByRole('group', { name: '本批相邻环节' }).getByRole('button')
        assert.equal(await neighbors.count(), fullChains[2].steps.length)
        assert.equal(await steps.getByRole('button', { name: '回放记录', exact: true }).count(), 0)
        await neighbors.nth(1).click()
        await page.waitForURL((url) => url.searchParams.get('step') === fullChains[2].steps[1].key)
        await path.getByText(`2. ${fullChains[2].steps[1].label}`, { exact: true }).waitFor()
        await path.getByRole('button', { name: '查看步骤证据' }).click()
        await stepDrawer.waitFor()
        await stepDrawer.press('Escape')
        await stepDrawer.waitFor({ state: 'hidden' })
        await steps.getByRole('button', { name: '展开步骤清单', exact: true }).click()
        await stepTable.waitFor()
        await page.goto(new URL(`/__dev/business-chain-audit?batch=${batch}&chain=purchase_to_inventory&step=missing`, page.url()).href)
        await page.getByText('所选批次没有这一步的执行记录；旧的合并步骤不能证明当前拆分后的交接。', { exact: true }).waitFor()
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 0)
        await page.getByRole('button', { name: '取消交接定位', exact: true }).click()
        await stepTable.getByText('1. 采购步骤', { exact: true }).waitFor()
        await allChains.click()
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        await chainList.waitFor()
        assert.equal(await reportRoot.getByRole('button', { name: /^(查看全部步骤|收起步骤)$/u }).count(), 0)
        await assertNoHorizontalOverflow(page, '常显步骤与批次恢复')

        batches = [{ ...readyBatch, id: fullBatch, chainKeys: fullChains.map(({ key }) => key) }]
        await page.setViewportSize({ width: 1024, height: 768 })
        await page.goto(new URL(`/__dev/business-chain-audit?batch=${fullBatch}`, page.url()).href)
        await steps.getByText('97 个步骤', { exact: true }).waitFor()
        const allResults = await chainList.boundingBox()
        await chainList.getByRole('button', { name: '第 1 条样例链路', exact: true }).click()
        await steps.getByText('10 个步骤', { exact: true }).waitFor()
        await stepTable.getByRole('button', { name: '1. 样例交接 1', exact: true }).waitFor()
        const focusedSteps = await steps.boundingBox()
        assert(focusedSteps.x >= allResults.x + allResults.width && Math.abs(focusedSteps.y - allResults.y) <= 1, '11 条链路和 97 个环节规模下，选择链路后直接在相邻步骤区阅读')
        await assertNoHorizontalOverflow(page, '整批报告规模下的 1024px 链路步骤')
      }
      if ([DEV_TESTING_ROUTE, DEV_QUALITY_ROUTE].includes(item.route)) {
        await verifyTestingOverview(page, assert, assertNoHorizontalOverflow)
        await testingCategory(page, '关键规则与用例').click()
        assert.equal(await root.getByRole('button', { name: '本地覆盖报告', exact: true }).count(), 0)
        await testingTree(page).getByRole('list', { name: '流程或专题', exact: true }).waitFor()
        await testingCategory(page, '关键规则与用例').press('Space')
        await waitForFiniteAnimations(page)
        await page.setViewportSize({ width: 390, height: 844 })
        await waitForFiniteAnimations(page)
        await assertNoHorizontalOverflow(page, '测试验证窄屏')
        await testingCategory(page, '业务链与场景').press('Enter')
        await testingTree(page).getByRole('list', { name: '流程或专题', exact: true }).getByRole('button').first().press('Enter')
        const narrowBranch = testingTree(page).locator('[data-map-branch=group] [data-map-branch=process] [data-map-branch=step]')
        await narrowBranch.waitFor()
        assert.equal(await narrowBranch.locator('.erp-dev-testing-process-map__node').first().evaluate((element) => (
          getComputedStyle(element, '::after').borderTopWidth === '1px'
        )), true)
        await assertNoHorizontalOverflow(page, '测试验证窄屏专题')
      }
      if (item.route === DEV_DOCS_ROUTE) {
        await assertDevDocsDirectorySpace(page, assert)
        await verifyDevDocsScopeHelp(page, assert)
        await page.setViewportSize({ width: 1024, height: 800 })
        await assertDevDocsDirectorySpace(page, assert)
        await verifyDevDocsScopeHelp(page, assert)
        await assertNoHorizontalOverflow(page, '窄窗口中的文档目录检索')
        await page.setViewportSize({ width: 1440, height: 900 })
        await assertDevDocsDirectorySpace(page, assert)
        const searchScope = page.getByRole('group', { name: '项目文档搜索方式', exact: true })
        for (const label of ['仅标题', '全文搜索']) {
          await searchScope.getByRole('button', { name: label, exact: true }).click()
          await searchScope.getByRole('button', { name: label, exact: true, pressed: true }).waitFor()
        }
        const search = page.getByRole('textbox', { name: '搜索项目文档' })
        await search.fill('不存在的文档检索内容 navigation-no-result')
        await search.press('Enter')
        await page
          .getByText('没有匹配的文档，阅读操作已隐藏', { exact: true })
          .waitFor()
        await page.getByRole('button', { name: '清除搜索', exact: true }).click()
        await page.getByRole('region', { name: '文档目录', exact: true }).waitFor()
        assert.equal(await search.inputValue(), '')
        const source = 'docs/engineering/跨层公共契约与生成规范.md'
        await page.setViewportSize({ width: 1920, height: 1080 })
        await page.goto(
          new URL(
            `${DEV_DOCS_ROUTE}?path=${encodeURIComponent(source)}&focus=full`,
            page.url()
          ).href
        )
        const diagrams = page.locator(
          '.erp-dev-docs-markdown .erp-markdown-mermaid'
        )
        const index = page.getByRole('navigation', { name: '图文速览' })
        await index.getByRole('button', { name: /图解/u }).click()
        assert(await index.locator('.erp-dev-scan__sections button').count() > 0)
        await index.getByRole('button', { name: /图解/u }).click()
        await verifyMermaidViewer(page, diagrams.first(), assert)
        await verifyMermaidDarkTheme(page, diagrams.first(), assert)
        // The second diagram is much taller; its preview stays bounded without losing content.
        const tallViewport = diagrams
          .nth(1)
          .locator('.erp-markdown-mermaid__viewport')
        await tallViewport.waitFor()
        assert((await tallViewport.boundingBox()).height <= 520)
        await waitForMermaidFit(page, diagrams.nth(1))
        await assertMermaidFits(diagrams.nth(1), assert)
        await switchMermaidLayout(page, diagrams.nth(1), assert)
        await switchMermaidLayout(page, diagrams.nth(1), assert)
        await fitMermaidDiagram(diagrams.nth(1), assert)
        await page.setViewportSize({ width: 1440, height: 900 })
        await waitForMermaidFit(page, diagrams.first())
        assert(
          await diagrams
            .first()
            .locator('.erp-markdown-mermaid__viewport')
            .evaluate((node) => node.scrollWidth <= node.clientWidth + 2)
        )
      }
      if (item.route === DEV_DOCS_ROUTE) {
        await verifyDevDocsCardNavigation(page, assert)
        await verifyDevDocsApiReading(page, assert)
        await verifyDevDocsLibrary(page, assert)
        const keyword = '仅在未打开业务文档正文中的检索探针'
        await page.route((url) => url.pathname.endsWith('/docs/business/README.md') && !url.search, (route) => route.fulfill({
          contentType: 'text/plain; charset=utf-8',
          body: createDevDocsReadingFixture(keyword),
        }))
        // 上一项会记住单章阅读位置，本项从文档首页全文开始，确保检索栏不被收起。
        await page.goto(new URL(`${DEV_DOCS_ROUTE}?path=docs%2FREADME.md&focus=full`, page.url()).href)
        await page.locator('.erp-dev-docs-document').waitFor()
        await page.getByRole('textbox', { name: '搜索项目文档' }).fill(keyword)
        await page.getByRole('textbox', { name: '搜索项目文档' }).press('Enter')
        await page.locator('.erp-dev-docs-list__open').filter({ hasText: '工厂业务规则' }).waitFor()
        assert.equal(await page.getByText('没有匹配的文档', { exact: true }).count(), 0)
        await verifyDevDocsReadingNavigation(page, assert)
      }
      if (item.route === DEV_PERMISSION_RELATIONSHIPS_ROUTE) {
        const tab = (name) => page.getByRole('tab', { name, exact: true })
        await expect(tab('岗位职责')).toHaveAttribute('aria-selected', 'true')
        await expect(page.getByRole('radio', { name: '责任矩阵', exact: true })).toBeChecked()
        const roleFilter = page.locator('.ant-select').filter({
          has: page.getByRole('combobox', { name: '选择要查看的岗位', exact: true }),
        })
        await expect(roleFilter).toContainText('全部岗位')
        const matrix = page.getByRole('table', { name: '岗位与办理事项', exact: true })
        const duties = TASK_HANDLING_ROWS.filter(({ roleKeys }) => roleKeys.length > 0)
        const roles = new Set(duties.flatMap(({ roleKeys }) => roleKeys))
        await expect(matrix).toBeVisible()
        await expect(matrix.getByRole('columnheader')).toHaveCount(2 + roles.size)
        await expect(matrix.getByRole('rowheader')).toHaveCount(duties.length)
        await tab('有效权限').click()
        await tab('权限关系图').click()
        await expect(tab('权限关系图')).toHaveAttribute('aria-selected', 'true')
        assert((await page.locator('.erp-permission-relationship > .ant-alert-warning').count()) <= 1, '权限读取问题集中显示，避免重复警告')
        await verifyMermaidViewer(
          page,
          page.locator('.erp-permission-relationship .erp-markdown-mermaid'),
          assert
        )
      }
      if (item.route === DEV_PRODUCT_CORE_ROUTE) {
        await expect(root.getByRole('textbox', { name: '搜索需求变更' })).toBeVisible()
        await expect(root.locator('header').getByRole('tablist')).toHaveCount(0)
        await expect(root.getByRole('button', { name: '新增变更' })).toBeEnabled()
        const rows = root.getByRole('region', { name: '变更记录列表' }).locator('tr[data-row-key]')
        await expect(rows).toHaveCount(1)
        await rows.first().getByRole('button', { name: /^模拟变更/u }).press('Enter')
        const detail = page.getByRole('dialog', { name: '需求变更详情' })
        await expect(detail.getByRole('region', { name: '变更详情' })).toBeVisible()
        await assertNoHorizontalOverflow(page)
      }
      if ([DEV_PRODUCT_ENGINEERING_ROUTE, DEV_DEVELOPMENT_RESOURCES_ROUTE].includes(item.route)) {
        const areaKey = item.route === DEV_PRODUCT_ENGINEERING_ROUTE ? 'product-engineering' : 'development-resources'
        const visibleTools = await page.locator('.erp-dev-tool-table tbody th a').evaluateAll((links) => links.map((link) => link.getAttribute('href')).sort())
        const registeredTools = getDevWorkspaceAreaTools(areaKey).map((entry) => entry.route + entry.search).sort()
        assert.deepEqual(visibleTools, registeredTools, '按用途分组后全部常驻工具仍各有一个入口')
      }
      if (item.route === DEV_DEVELOPMENT_RESOURCES_ROUTE) {
        await verifyProjectGraphDirectory(page, { assert, assertNoHorizontalOverflow })
      }
      if (item.route === DEV_INTEGRATION_ROUTE) {
        await verifyIntegrationWorkspace(page, { assert, assertNoHorizontalOverflow })
      }
      if (item.route === DEV_VISUALIZATION_ROUTE) {
        await page.getByRole('button', { name: '规范 输入输出端口关系图', exact: true }).click()
        const specification = page.getByRole('dialog')
        await specification.getByText('依据与查证', { exact: true }).click()
        await specification.getByRole('link', { name: '正式工作台入口登记', exact: true }).click()
        await page.waitForURL((url) => url.pathname === DEV_DOCS_ROUTE && url.hash === '#workbench-visualization-entries')
        const usage = page.getByRole('table').filter({ hasText: '采购到货交检的上下游与来源' })
        await usage.waitFor()
        assert.equal(await usage.locator('tbody tr').count(), 25)
        const link = usage.getByRole('link', { name: '采购到货交检的上下游与来源', exact: true })
        await link.click()
        await page.getByRole('dialog', { name: '规则与验证', exact: true }).getByRole('tab', { name: '上下游与来源', selected: true }).waitFor()
        await page.goBack()
        await usage.waitFor()
        const sidebar = page.getByRole('navigation', { name: '开发页面导航', exact: true })
        await sidebar.getByRole('link', { name: '接口与数据', exact: true }).click()
        const toolViews = page.getByRole('tablist', { name: '接口与数据视图', exact: true })
        await toolViews.getByRole('tab', { name: '架构与数据', exact: true }).click()
        await page.getByRole('tablist', { name: '链路图形', exact: true }).getByRole('tab', { name: 'ERD 实体关系', exact: true }).click()
        await page.getByRole('button', { name: '采购入库行，查看详情', exact: true }).press('Enter')
        const fields = page.getByRole('link', { name: '查看采购入库明细字段与约束', exact: true })
        assert.equal(await fields.getAttribute('target'), null)
        await fields.click()
        await page.waitForURL((url) => url.pathname === DEV_DOCS_ROUTE && url.hash === '#table-purchase-receipt-items')
        await page.goBack()
        await page.getByRole('button', { name: '采购入库行，查看详情', exact: true, pressed: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('table'), 'purchase_receipt_items')
      }
      if (item.route === DEV_CUSTOMER_CONFIG_ROUTE) {
        const sections = page.getByRole('tablist', { name: '配置核对内容', exact: true })
        await sections.getByRole('tab', { name: '配置字段', selected: true }).waitFor()
        await page.getByRole('table', { name: '配置字段及影响' }).waitFor()
        await sections.getByRole('tab', { name: '流程与策略', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('section') === 'flow')
        const policies = page.getByRole('region', { name: '本包的流程与策略' })
        await policies.getByRole('table', { name: '发布候选流程' }).waitFor()
        assert.doesNotMatch(await policies.innerText(), /已登记绑定|实现来自已登记部署包/u)
        await sections.getByRole('tab', { name: '扩展登记', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('section') === 'extensions')
        await page.getByText('暂无扩展登记', { exact: true }).waitFor()
        await page.reload()
        await sections.getByRole('tab', { name: '扩展登记', selected: true }).waitFor()
        await sections.getByRole('tab', { name: '配置字段', exact: true }).click()
        await page.waitForURL((url) => !url.searchParams.has('section'))
      }
      await assertNoHorizontalOverflow(page, item.route)
    },
  }))
  return [
    ...scenarios,
    createProductChangeDraftScenario(),
    {
      name: 'dev-workbench-catalog-reading-desktop',
      path: `${DEV_PRODUCT_CORE_ROUTE}?catalog=map`,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: installPermissionRelationshipMock,
      verify: async (page) => {
        const tab = (name) => page.getByRole('tab', { name, exact: true })
        const surface = page.locator('.erp-chain-design__surface:visible')
        const handoffs = page.getByRole('table', { name: '跨链关系精确清单', exact: true })
        await page.getByRole('heading', { name: '建模工作台', exact: true }).waitFor()
        await page.getByRole('button', { name: '流程范围：业务全流程地图', exact: true }).waitFor()
        assert.equal(await surface.locator('[data-overview-card=true]').count(), 11)
        assert.equal(await surface.locator('[data-design-edge]').count(), 2)
        await page.getByText('全部跨链关系 · 18', { exact: true }).click()
        await page.waitForFunction(() => document.querySelectorAll('.erp-chain-design__surface [data-design-edge]').length === 18)
        await page.getByRole('button', { name: /跨链关系精确清单/u }).click()
        assert.equal(await handoffs.locator('tbody tr').count(), 18)
        await page.getByRole('dialog', { name: '跨链关系精确清单', exact: true }).getByRole('button', { name: '关闭', exact: true }).click()
        await page.getByRole('button', { name: '查看步骤：采购下单到入库应付', exact: true }).click()
        await page.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true }).waitFor()
        await page.goBack()
        await page.waitForFunction(() => document.querySelectorAll('.erp-chain-design__surface [data-design-edge]').length === 18)
        await assertNoHorizontalOverflow(page, '1440 工作台能力地图')
        await page.setViewportSize({ width: 1024, height: 768 })
        await assertNoHorizontalOverflow(page, '1024 工作台能力地图')
        const globalSearch = page.getByRole('button', { name: '打开全局搜索', exact: true })
        await globalSearch.click()
        await page.getByRole('searchbox', { name: '搜索工作台', exact: true }).fill('补换待收记录')
        await page.getByRole('region', { name: '节点与单据定义', exact: true }).getByRole('link', { name: '补换待收记录', exact: true }).click()
        await page.getByRole('heading', { name: '标准节点库', exact: true }).waitFor()
        const node = page.getByRole('dialog', { name: '补换待收记录', exact: true })
        await node.getByRole('link', { name: /^在图中定位 补换待收记录/u }).waitFor()
        await node.getByRole('button', { name: '关闭', exact: true }).click()
        await assertNoHorizontalOverflow(page, '1024 标准节点库')
        await page.goto(new URL('/__dev/integration?view=architecture&chain=purchase_to_inventory', page.url()).href)
        await page.getByRole('heading', { name: '采购、质量、库存与财务 · Ent Schema 关系', exact: true }).waitFor()
        await tab('ERD 实体关系').click()
        await page.getByRole('button', { name: '库存流水，查看详情', exact: true }).press('Enter')
        await page.getByRole('link', { name: '查看库存流水字段与约束', exact: true }).waitFor()
        await page.getByRole('button', { name: '关闭图中详情', exact: true }).click()
        await tab('数据血缘').click()
        await page.getByRole('button', { name: '采购单与采购行，查看详情', exact: true }).press('Enter')
        await page.getByRole('link', { name: '在采购链中定位本节点', exact: true }).waitFor()
        await page.goto(new URL('/__dev/project-skills', page.url()).href)
        const engineeringViews = page.getByRole('tablist', { name: '工程规范内容' })
        await engineeringViews.waitFor()
        assert.deepEqual(await engineeringViews.getByRole('tab').allTextContents(), ['项目 Skill', 'Agent 分工'])
        await page.goto(new URL('/__dev/visualization', page.url()).href)
        await tab('语义与样式').click()
        await page.waitForURL((url) => url.pathname === '/__dev/visualization' && url.searchParams.get('view') === 'semantics')
        await tab('交互示例').click()
        await page.waitForURL((url) => url.pathname === '/__dev/visualization' && url.searchParams.get('view') === 'interactions')
        await page.goto(new URL(DEV_TASK_HANDLING_ROUTE, page.url()).href)
        await tab('岗位职责').click()
        await page.getByRole('table', { name: '岗位与办理事项', exact: true }).waitFor()
        assert.equal(await page.getByRole('dialog', { name: /岗位职责/u }).count(), 0)
        await page.getByText('职责图', { exact: true }).click()
        await page.getByRole('heading', { name: '岗位职责图', exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, '1024 工作台正文视图')
      },
    },
    {
      name: 'dev-workbench-tool-views-desktop',
      path: '/__dev/flow-explorer',
      viewport: { width: 1440, height: 900 },
      auth: 'admin',
      mockAdminRpc: true,
      beforeNavigate: async (page) => {
        await installPermissionRelationshipMock(page)
        await installTestingFixtures(page)
      },
      verify: async (page) => {
        const sidebar = page.getByRole('navigation', { name: '开发页面导航', exact: true })
        const verifyHeader = async (name) => {
          const title = page.getByRole('heading', { level: 1, name, exact: true })
          await title.waitFor({ state: 'visible' })
          await expect(page).toHaveTitle(new RegExp(`^${name} · `, 'u'))
          const header = page.locator('.erp-dev-page-header').filter({ has: title })
          const primary = header.getByRole('tablist', { name: `${name}视图`, exact: true })
          if (name === '建模工作台' || name === '需求变更') await expect(primary).toHaveCount(0)
          else await expect(primary).toBeVisible()
          await expect(header.locator('.erp-dev-workspace-search')).toBeVisible()
          const headerBox = await header.boundingBox()
          const titleBox = await title.boundingBox()
          assert(Math.abs(titleBox.x - headerBox.x - 13) <= 1, `${name}页头标题应与公共页头左侧对齐`)
          assert(Math.abs(titleBox.height - 22.5) <= 1, `${name}标题应沿用公共页头字号与行高`)
          return header
        }
        const flowHeader = await verifyHeader('建模工作台')
        const switches = flowHeader.getByLabel('业务地图视图', { exact: true })
        const strip = await switches.elementHandle()
        const verifyMapHeader = async (name) => {
          await expect(switches.getByRole('radio', { checked: true })).toHaveAccessibleName(name)
          await expect(page.getByLabel('业务地图视图', { exact: true })).toHaveCount(1)
          await expect(flowHeader.getByText('按单核对')).toHaveCount(0)
          assert(await strip.evaluate((node) => node.isConnected), '切换地图保留同一个切换栏')
          await expect.poll(() => flowHeader.evaluate((header) => {
            const center = (el) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2
            const y = center(header.querySelector('h1'))
            return ['[aria-label="业务地图视图"]', '.erp-dev-workspace-search'].every((selector) =>
              Math.abs(center(header.querySelector(selector)) - y) <= 1)
          }), { message: `${name}的标题、切换栏和全局搜索同一行` }).toBe(true)
          await assertNoHorizontalOverflow(page, name)
        }
        await verifyMapHeader('按场景看')
        await switches.getByText('订单履约', { exact: true }).click()
        await verifyMapHeader('订单履约')
        await switches.getByText('标准节点库', { exact: true }).click()
        await verifyMapHeader('标准节点库')
        await expect(page.getByRole('group', { name: '链路探索工具' })).toHaveCount(0)
        await expect(page.getByText('按单核对', { exact: true })).toHaveCount(0)
        await switches.getByText('按场景看', { exact: true }).click()
        await verifyMapHeader('按场景看')
        await expect(flowHeader.getByRole('button', { name: '节点目录', exact: true })).toHaveCount(0)
        await expect(page.getByRole('group', { name: '场景探索工具', exact: true })).toBeVisible()
        await page.getByLabel('业务地图视图', { exact: true }).getByText('链路图', { exact: true }).click()
        await expect(page.getByRole('group', { name: '链路探索工具', exact: true }).getByRole('button', { name: '节点目录', exact: true })).toBeVisible()
        await verifyMapHeader('链路图')
        await expect(page.getByRole('link', { name: '按单核对', exact: true })).toHaveCount(0)
        await page.getByRole('button', { name: '查看步骤：采购下单到入库应付', exact: true }).click()
        const checkLink = page.getByRole('group', { name: '链路探索工具' }).getByRole('link', { name: '按单核对', exact: true })
        await expect(checkLink).toHaveAttribute('href', '/__dev/status-flows?view=tracking&chain=purchase_to_inventory')
        await checkLink.click()
        await expect(page.getByPlaceholder('搜单号或任务')).toBeVisible()
        await page.reload()
        await expect(page.getByPlaceholder('搜单号或任务')).toBeVisible()
        await page.goBack()
        await expect(page.getByRole('radio', { name: '链路图', exact: true })).toBeChecked()
        await page.getByLabel('业务地图视图', { exact: true }).getByText('订单履约', { exact: true }).click()
        await page.waitForURL((url) => url.pathname === DEV_STATUS_FLOWS_ROUTE)
        await page.goto(new URL(`${DEV_STATUS_FLOWS_ROUTE}?view=chain&chain=all`, page.url()).href)
        const fulfillmentTab = page.getByRole('radio', { name: '订单履约', exact: true })
        await expect(fulfillmentTab).toBeChecked()
        const observatoryHeader = await verifyHeader('建模工作台')
        const viewTools = observatoryHeader.getByRole('group', { name: '流程探索工具', exact: true })
        const definitions = viewTools.getByRole('button', { name: '搜索定义', exact: true })
        const exportButton = viewTools.getByRole('button', { name: '导出', exact: true })
        const globalSearch = observatoryHeader.locator('.erp-dev-workspace-search')
        const actionButtons = await Promise.all([definitions, exportButton].map((locator) => locator.elementHandle()))
        await expect(exportButton).toBeEnabled()
        for (const name of ['搜索定义', '导出']) {
          await expect(page.getByRole('button', { name, exact: true, includeHidden: true })).toHaveCount(1)
        }
        const verifyActionLayout = async (width, viewName) => {
          await page.setViewportSize({ width, height: 900 })
          const [headerBox, headingBox, definitionsBox, exportBox, searchBox] = await Promise.all(
            [observatoryHeader, observatoryHeader.getByRole('heading', { level: 1 }), definitions, exportButton, globalSearch].map((locator) => locator.boundingBox())
          )
          assert(Math.abs(definitionsBox.y - exportBox.y) <= 1 && definitionsBox.x < exportBox.x, `${width}px 两个操作始终同行`)
          assert(definitionsBox.y >= headingBox.y + headingBox.height || definitionsBox.x >= headingBox.x + headingBox.width, `${width}px 操作组与标题保持间隔`)
          assert(searchBox.x - exportBox.x - exportBox.width >= 12 && searchBox.x + searchBox.width < headerBox.x + headerBox.width, `${width}px 页内操作与右侧全局搜索分隔`)
          await assertNoHorizontalOverflow(page, `${width}px ${viewName}`)
        }
        for (const width of [1440, 1280, 640]) {
          await verifyActionLayout(width, '履约与关系')
          await expect.poll(async () => {
            const [title, views, tools] = await Promise.all([
              observatoryHeader.getByRole('heading', { level: 1 }), page.getByLabel('业务地图视图', { exact: true }), definitions,
            ].map((locator) => locator.boundingBox()))
            const center = (r) => r.y + r.height / 2
            return Math.max(...[views, tools].map((r) => Math.abs(center(r) - center(title))))
          }, { message: `${width}px 订单履约的视图与操作同行` }).toBeLessThanOrEqual(1)
        }
        await definitions.click()
        const definitionsDrawer = page.getByRole('dialog', { name: '搜索定义', exact: true })
        await expect(definitionsDrawer.getByRole('textbox')).toBeVisible()
        await definitionsDrawer.getByRole('button', { name: /^(?:关闭|Close)$/u }).click()
        await expect(definitionsDrawer).toBeHidden()
        await exportButton.hover()
        const exportOptions = page.getByRole('menuitem')
        await expect(exportOptions).toHaveText(['当前视图 · 打印 / 保存 PDF', '客户校对稿…'])
        await page.mouse.move(0, 0)
        await expect(exportOptions).toHaveCount(0)
        await page.setViewportSize({ width: 1440, height: 900 })
        await expect(viewTools.getByRole('button', { name: '按单核对', exact: true })).toHaveCount(0)
        await page.locator('.erp-dev-fulfillment-guide__heading').getByRole('button', { name: '按单核对', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('view') === 'tracking')
        const trackingTabs = page.getByRole('tablist', { name: '关联信息类型', exact: true })
        const taskLookup = page.locator('#dev-flow-task-search')
        await expect(trackingTabs).toHaveCount(0)
        await expect(taskLookup).toBeVisible()
        for (const width of [1440, 640]) await verifyActionLayout(width, '按单核对')
        const globalSearchTrigger = globalSearch.getByRole('button', { name: '打开全局搜索', exact: true })
        await globalSearchTrigger.click()
        const globalSearchDrawer = page.getByRole('dialog', { name: '全局搜索', exact: true })
        await expect(globalSearchDrawer).toBeVisible()
        await globalSearchDrawer.getByRole('button', { name: /^(?:关闭|Close)$/u }).click()
        await expect(globalSearchDrawer).toBeHidden()
        await expect(page.getByRole('tab', { name: '财务记录', exact: true })).toHaveCount(0)
        const lookupBox = await taskLookup.boundingBox()
        const actionBox = await viewTools.boundingBox()
        assert(actionBox.y + actionBox.height < lookupBox.y, '先定位单据，选定任务后才显示核对结果导航')
        for (const button of actionButtons) assert(await button.evaluate((node) => node.isConnected), '视图与尺寸切换保留同一按钮')
        await page.setViewportSize({ width: 1440, height: 900 })
        const trackingURL = page.url()
        await definitions.click()
        const definitionInput = definitionsDrawer.getByRole('textbox')
        await definitionInput.fill('销售订单')
        await definitionInput.press('Enter')
        await definitionsDrawer.getByRole('button', { name: /source\.sales_order$/u }).click()
        await expect(page.locator('[data-selected-flow="source.sales_order"]')).toBeVisible()
        await page.goBack()
        await expect(page).toHaveURL(trackingURL)
        await expect(trackingTabs).toHaveCount(0)
        await expect(taskLookup).toBeVisible()
        await page.goBack()
        await expect(fulfillmentTab).toBeChecked()
        await expect(definitions).toBeVisible()
        await expect(exportButton).toBeVisible()
        await sidebar.getByRole('link', { name: '需求变更', exact: true }).click()
        await verifyHeader('需求变更')
        await sidebar.getByRole('link', { name: '规则与事实', exact: true }).click()
        const rulesHeader = await verifyHeader('规则与事实')
        const rulesTools = rulesHeader.getByRole('group', { name: '规则视图工具', exact: true })
        for (const name of ['搜索定义', '导出']) {
          await expect(rulesTools.getByRole('button', { name, exact: true })).toBeVisible()
          await expect(page.getByRole('button', { name, exact: true, includeHidden: true })).toHaveCount(1)
        }
        await sidebar.getByRole('link', { name: '岗位与任务', exact: true }).click()
        await verifyHeader('岗位与任务')
        const roles = page.getByRole('tablist', { name: '岗位与任务视图', exact: true })
        await page.getByRole('button', { name: '通用办理规则', exact: true }).click()
        await page.getByRole('region', { name: '必填与选填', exact: true }).waitFor()
        await roles.getByRole('tab', { name: '岗位职责', exact: true }).click()
        await verifyHeader('岗位与任务')
        await page.getByRole('table', { name: '岗位与办理事项', exact: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: '岗位职责', exact: true }).count(), 0)
        await page.goto(new URL(`${DEV_PERMISSION_RELATIONSHIPS_ROUTE}?target=finance&q=销售&tab=details`, page.url()).href)
        await roles.getByRole('tab', { name: '有效权限', exact: true }).click()
        await page.getByRole('tab', { name: '有效权限', exact: true, selected: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('target'), 'finance')
        assert.equal(new URL(page.url()).searchParams.get('q'), '销售')
        await roles.getByRole('tab', { name: '岗位职责', exact: true }).click()
        const finance = page.getByRole('button', { name: '查看 财务 应收登记', exact: true })
        await finance.click()
        const responsibility = page.getByRole('dialog', { name: '财务 · 应收登记', exact: true })
        await responsibility.getByRole('button', { name: '关闭', exact: true }).click()
        await responsibility.waitFor({ state: 'hidden' })
        await sidebar.getByRole('link', { name: '质量验证', exact: true }).click()
        await page.getByRole('tab', { name: '测试指引', exact: true }).click()
        await page.getByRole('heading', { name: '改动核对', exact: true, level: 1 }).waitFor()
        await sidebar.getByRole('link', { name: '交付实施', exact: true }).click()
        const delivery = page.getByRole('tablist', { name: '交付核对视图', exact: true })
        await delivery.getByRole('tab', { name: '环境核验', exact: true }).click()
        const environmentHeader = page.locator('.erp-dev-page-header').filter({ has: page.getByRole('heading', { level: 1, name: '交付核对', exact: true }) })
        await environmentHeader.getByRole('tablist', { name: '交付核对视图', exact: true }).getByRole('tab', { name: '环境核验', exact: true }).and(page.locator('[aria-current="page"]')).waitFor()
        assert.equal(await page.getByRole('tablist', { name: 'CI 与服务器视图', exact: true }).count(), 0)
        assert.equal(await delivery.count(), 1)
        await page.getByRole('main').getByRole('table', { name: '目标服务器验证结果', exact: true }).waitFor()
        assert.equal(await sidebar.getByRole('link', { name: '交付核对', exact: true }).getAttribute('aria-current'), 'page')
        assert.equal(new URL(page.url()).searchParams.get('section'), 'targets')
        await assertNoHorizontalOverflow(page, '合并工具视图')
      },
    },
    {
      name: 'dev-testing-gitlab-entry-desktop-light',
      path: `${DEV_TESTING_ROUTE}?view=overview`,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: installTestingFixtures,
      verify: (page) => verifyGitlabEntry(page, assert, assertNoHorizontalOverflow),
    },
    createQualityMenuNavigationScenario({ assert, assertNoHorizontalOverflow }),
    createTestingReportLayoutScenario({ assert, assertNoHorizontalOverflow }),
  ]
}

function createQualityMenuNavigationScenario({ assert, assertNoHorizontalOverflow }) {
  return {
    name: 'dev-quality-menu-navigation-desktop-light',
    path: '/__dev/quality',
    viewport: { width: 1024, height: 800 },
    beforeNavigate: async (page) => {
      await installTestingFixtures(page)
      await page.route('**/__dev/api/qa/quality-gates/gaps?*', (route) => route.fulfill({ json: createQualityGapFixture() }))
      await page.route('**/__dev/api/qa/business-chain-audit', (route) => route.fulfill({ json: { batches: [] } }))
      await installDataPreparationBrowserRoutes(page, createDataPreparationBrowserFixture())
    },
    verify: async (page) => {
      const menu = testingMenu(page)
      const home = menu.getByRole('link', { name: '质量验证', exact: true })
      const top = (title) => page.getByRole('tablist', { name: `${title}视图`, exact: true })
      const sub = (title) => page.getByRole('tablist', { name: title, exact: true })
      const choose = (tabs, name) => tabs.getByRole('tab', { name, exact: true }).click()
      const selected = (tabs, name) => tabs.getByRole('tab', { name, exact: true, selected: true }).waitFor()
      const switchTool = (title) => menu.getByRole('link', { name: title, exact: true }).click()
      const verify = async (title, view) => {
        await page.getByRole('heading', { name: title, exact: true, level: 1 }).waitFor()
        await selected(top(title), view)
        await page.waitForFunction((label) => document.title.startsWith(`${label} · `), title)
        assert.deepEqual(await menu.locator('[aria-current="page"]').allTextContents(), [title])
        assert.equal(await top(title).getByRole('tab', { selected: true }).count(), 1)
      }
      await verify('改动核对', '本次验证')
      assert.deepEqual(await menu.getByRole('group', { name: '质量验证工作入口' }).getByRole('link').allTextContents(), ['改动核对', '执行与证据', '用例与覆盖', '质量门禁'])
      assert.deepEqual(await top('改动核对').getByRole('tab').allTextContents(), ['本次验证', '风险与缺口', '测试指引'])
      const results = page.getByRole('table', { name: '最近验证结果', exact: true })
      const graph = page.getByRole('group', { name: '验证路径', exact: true })
      await graph.getByRole('button').first().waitFor()
      assert.equal(await graph.getByRole('button').count(), 5)
      assert.equal(await results.count(), 0)
      assert.equal(await graph.locator('[data-station="ci"]').count(), 0)
      await page.getByRole('link', { name: 'GitLab 流水线', exact: true }).waitFor()
      await page.getByText('明细表', { exact: true }).click()
      await results.waitFor()
      assert.deepEqual(await results.getByRole('rowheader').allTextContents(), ['改动风险', '链路实测', '业务覆盖', '代码覆盖'])
      await page.getByRole('button', { name: '整理复验任务', exact: true }).click()
      const draft = page.getByRole('dialog', { name: '复验任务草稿', exact: true })
      await draft.getByText(/只整理复验方案/u).waitFor()
      await draft.locator('.ant-drawer-close').click()
      await draft.waitFor({ state: 'hidden' })
      const bounds = await results.boundingBox()
      assert(bounds.y + bounds.height <= page.viewportSize().height, '最近结果全表在首屏内')
      assert.equal(await page.getByRole('table', { name: '链路与场景覆盖' }).count(), 0)
      await page.getByRole('link', { name: '逐链验收矩阵', exact: true }).click()
      await verify('用例与覆盖', '验收要求')
      const scenarioSummary = page.getByLabel('链路与场景摘要', { exact: true })
      await scenarioSummary.getByText('未证明', { exact: true }).waitFor()
      const scenarioTable = page.getByRole('table', { name: '链路与场景覆盖', exact: true })
      await scenarioTable.getByText('未采集', { exact: true }).first().waitFor()
      const scenarioCell = scenarioTable.getByRole('button', { name: '查看 销售受理到生产准备 正常主路径', exact: true })
      await scenarioCell.click()
      const scenarioDetail = page.getByRole('dialog', { name: '链路场景与执行依据', exact: true })
      await scenarioDetail.getByText('正常主路径', { exact: true }).waitFor()
      await scenarioDetail.getByRole('button', { name: '关闭', exact: true }).click()
      await scenarioDetail.waitFor({ state: 'hidden' })
      await expect(scenarioCell).toBeFocused()
      await home.click()
      await page.getByRole('tab', { name: '测试指引', exact: true }).click()
      await verify('改动核对', '测试指引')
      await selected(sub('测试指引内容'), '全项目测试流程')

      await switchTool('用例与覆盖')
      await verify('用例与覆盖', '业务用例')
      const coverage = top('用例与覆盖')
      assert.deepEqual(await coverage.getByRole('tab').allTextContents(), ['业务用例', '业务覆盖', '代码覆盖', '验收要求'])
      await page.getByLabel('业务用例索引', { exact: true }).waitFor()
      const distribution = page.getByRole('region', { name: '业务用例验证分布' })
      await distribution.waitFor()
      assert.equal(await page.getByRole('columnheader', { name: '用例与执行结果' }).count(), 0)
      await distribution.getByRole('button', { name: /^数量与金额，/u }).click()
      await page.waitForURL((url) => url.searchParams.get('ruleCategory') === 'quantity')
      await page.getByRole('columnheader', { name: '用例与执行结果' }).waitFor()
      await page.goBack()
      await distribution.waitFor()
      await page.getByLabel('验证结果视图', { exact: true }).getByText('明细', { exact: true }).click()
      await page.getByRole('columnheader', { name: '用例与执行结果', exact: true }).waitFor()
      await page.getByRole('columnheader', { name: '证据有效性', exact: true }).waitFor()
      await page.getByText('5 项具名用例', { exact: true }).first().waitFor()
      await page.getByRole('link', { name: '逐链验收矩阵', exact: true }).click()
      await verify('用例与覆盖', '验收要求')
      await page.getByRole('table', { name: '链路与场景覆盖', exact: true }).waitFor()
      await choose(coverage, '业务覆盖')
      await verify('用例与覆盖', '业务覆盖')
      assert.equal(await scenarioTable.count(), 0)
      await page.getByRole('region', { name: '当前覆盖证据', exact: true }).waitFor()
      await page.goBack()
      await verify('用例与覆盖', '验收要求')

      await choose(coverage, '业务用例')
      await page.getByLabel('业务用例索引', { exact: true }).getByText('按链路', { exact: true }).click()
      await verify('用例与覆盖', '业务用例')
      const pathGraph = page.locator('[aria-label="业务链验收步骤"] [data-mermaid-status="rendered"]')
      await pathGraph.waitFor()
      const inspector = page.getByRole('region', { name: '当前验收环节' })
      await inspector.waitFor()
      await page.getByRole('button', { name: '采购下单到入库应付', exact: true }).click()
      await page.waitForURL((url) => url.searchParams.get('sourceChain') === 'purchase_to_inventory')
      await page.getByRole('group', { name: '验收场景' }).getByRole('button', { name: /重复提交/u }).click()
      await page.waitForURL((url) => url.searchParams.get('sourceScenario') === 'idempotency')
      await pathGraph.waitFor()
      const caseReference = inspector.getByRole('link', { name: '查验收记录', exact: true }).or(inspector.getByRole('link', { name: '查本批实测', exact: true }))
      const chainLocation = page.url()
      await caseReference.click()
      await page.waitForURL((url) => url.pathname === '/__dev/business-chain-audit')
      await page.getByRole('tablist', { name: '链路实测报告视图', exact: true }).waitFor()
      assert.equal(await page.getByRole('button', { name: '返回 链路用例', exact: true }).count(), 0)
      await page.goBack()
      await pathGraph.waitFor()
      assert.equal(page.url(), chainLocation)
      await expect(caseReference).toBeFocused()
      const relatedRule = inspector.getByRole('link', { name: '合格行入库与异常收尾', exact: true })
      await relatedRule.click()
      const relatedDrawer = page.getByRole('dialog', { name: '业务规则与验证门禁', exact: true })
      await relatedDrawer.waitFor()
      assert.equal(await page.getByRole('button', { name: '返回 链路用例', exact: true }).count(), 0)
      await relatedDrawer.press('Escape')
      await pathGraph.waitFor()
      assert.equal(page.url(), chainLocation)
      await expect(relatedRule).toBeFocused()
      assert.equal(await page.getByRole('textbox', { name: '搜索用例或规则' }).count(), 0)
      await page.getByRole('button', { name: '规则与用例', exact: true }).click()
      const technical = page.getByRole('dialog', { name: '规则与用例', exact: true })
      const caseSearch = page.getByRole('textbox', { name: '搜索用例或规则', exact: true })
      const caseName = 'TestSalesOrderProcessDomainCommandSubmitBindsUsecase'
      await caseSearch.fill(caseName)
      await caseSearch.press('Enter')
      await page.waitForURL((url) => url.searchParams.get('caseQuery') === caseName)
      const group = technical.locator('details').filter({ has: page.getByText(caseName, { exact: true }) })
      await expect(group.locator('summary')).toContainText('销售提交、受理与拒绝')
      await expect(group.getByText(caseName, { exact: true })).toBeVisible()
      await expect(group).toContainText('Go 后端单元与合同')
      await expect(technical).not.toContainText(/sales_order_test\.go|用例来源|文件与用例/u)
      await expect(technical.locator('[data-source-reference], .ant-typography-copy')).toHaveCount(0)
      await technical.getByLabel('规则与用例分类', { exact: true }).getByText('业务规则', { exact: true }).click()
      await technical.getByRole('heading', { name: '业务规则与预期要求', exact: true }).waitFor()
      await expect(technical.getByRole('columnheader')).toHaveText(['业务规则', '预期要求'])
      await expect(technical.locator('[data-source-reference], .ant-typography-copy')).toHaveCount(0)
      await technical.getByRole('button', { name: '关闭', exact: true }).click()
      await technical.waitFor({ state: 'hidden' })
      const sourceURL = page.url()
      await page.reload()
      await pathGraph.waitFor()
      assert.equal(new URL(page.url()).searchParams.get('sourceScenario'), 'idempotency')
      assert.equal(await technical.isVisible(), false)
      await page.getByRole('region', { name: '业务链验收步骤', exact: true }).waitFor()
      await choose(coverage, '验收要求')
      await verify('用例与覆盖', '验收要求')
      const matrix = page.getByRole('region', { name: '逐链验收矩阵', exact: true })
      await matrix.getByRole('button', { name: /查看 采购下单到入库应付/u }).first().click()
      await page.getByRole('dialog', { name: '链路场景与执行依据', exact: true }).waitFor()
      await page.getByRole('dialog', { name: '链路场景与执行依据', exact: true }).getByRole('button', { name: '关闭', exact: true }).click()
      await page.getByRole('dialog', { name: '链路场景与执行依据', exact: true }).waitFor({ state: 'hidden' })
      await assertNoHorizontalOverflow(page, '验收矩阵')
      await choose(coverage, '验收要求')
      await verify('用例与覆盖', '验收要求')
      await choose(sub('本地覆盖报告内容'), '门禁结果')
      await verify('用例与覆盖', '验收要求')
      await page.goto(sourceURL)
      await verify('用例与覆盖', '业务用例')
      await pathGraph.waitFor()
      assert.equal(new URL(page.url()).searchParams.get('sourceScenario'), 'idempotency')
      assert.equal(await technical.isVisible(), false)

      await switchTool('改动核对')
      await choose(top('改动核对'), '风险与缺口')
      await verify('改动核对', '风险与缺口')
      await switchTool('执行与证据')
      await verify('执行与证据', '链路实测')
      const auditTabs = sub('链路实测报告视图')
      await selected(auditTabs, '链路结果')
      const primary = await top('执行与证据').boundingBox()
      const secondary = await auditTabs.boundingBox()
      const reread = await page.getByRole('button', { name: '重读链路实测', exact: true }).boundingBox()
      assert(primary.y + primary.height < secondary.y && Math.abs(secondary.y - reread.y) < 6, '窄桌面一级页签与报告内签分行，重读与报告内签对齐')
      await assertNoHorizontalOverflow(page, '执行与证据页头')
      for (const label of ['完整回归', '性能与对账', '执行记录']) {
        await choose(top('执行与证据'), label)
        await verify('执行与证据', label)
      }
      await sub('执行记录分类').waitFor()
      assert.deepEqual(await sub('执行记录分类').getByRole('tab').allTextContents(), ['历史目录', '保存结论', '执行回执', '数据准备记录'])
      assert.equal(await page.getByRole('main').getByRole('tablist').count(), 1)
      await choose(sub('执行记录分类'), '数据准备记录')
      await verify('执行与证据', '执行记录')
      await selected(sub('执行记录分类'), '数据准备记录')
      await choose(sub('执行记录分类'), '历史目录')
      await selected(sub('执行记录分类'), '历史目录')
      assert.equal(new URL(page.url()).searchParams.get('view'), 'archive')
      await page.goBack()
      await selected(sub('执行记录分类'), '数据准备记录')
      await page.getByRole('region', { name: '数据准备记录', exact: true }).waitFor()
      await switchTool('用例与覆盖')
      await choose(top('用例与覆盖'), '验收要求')
      await page.getByRole('tab', { name: '样本覆盖', exact: true }).click()
      await verify('用例与覆盖', '验收要求')
      await page.getByText(/^准备阶段清单/u).waitFor()
      await page.getByText('查看办理路径与步骤', { exact: true }).click()
      await page.getByRole('region', { name: '步骤核对', exact: true }).waitFor()
      await page.goBack()
      await page.getByRole('tab', { name: '运行与验收', exact: true, selected: true }).waitFor()

      await switchTool('质量门禁')
      await verify('质量门禁', '本机诊断')
      const checks = sub('质量门禁环境与规则')
      await selected(checks, '本地检查')
      assert.deepEqual(await checks.getByRole('tab').allTextContents(), ['本地检查', 'Git 收口检查'])
      await choose(checks, 'Git 收口检查')
      await selected(checks, 'Git 收口检查')
      await choose(top('质量门禁'), '门禁规则')
      await verify('质量门禁', '门禁规则')
      await choose(sub('门禁规则内容'), '评审原则')
      await page.reload()
      await verify('质量门禁', '门禁规则')
      await selected(sub('门禁规则内容'), '评审原则')
      await page.getByRole('link', { name: '发布门禁', exact: true }).waitFor()
      await assertNoHorizontalOverflow(page, '门禁规则')

      await page.setViewportSize({ width: 1280, height: 720 })
      await home.click()
      await verify('改动核对', '本次验证')
      await page.getByText('明细表', { exact: true }).click()
      assert.equal(await results.getByText('仅提交通过', { exact: true }).count(), 0)
      await results.getByText('暂无实测报告', { exact: true }).waitFor()
      await results.getByText('正在核对', { exact: true }).waitFor({ state: 'hidden' })
      const shortcuts = page.getByRole('navigation', { name: '验证明细', exact: true })
      const bottom = await shortcuts.boundingBox()
      assert(bottom.y + bottom.height <= page.viewportSize().height, '返回概览后四项结果和明细入口均在首屏')
      await assertNoHorizontalOverflow(page, '验证概览首屏')
    },
  }
}

function createTestingReportLayoutScenario({ assert, assertNoHorizontalOverflow }) {
  const counts = { total: 100, executed: 100, passed: 100, failed: 0, skipped: 0 }
  const scenarios = Array.from({ length: 10 }, (_, index) => ({
    id: `scenario-${index + 1}`,
    label: `对账核对场景 ${index + 1}`,
    status: index === 9 ? 'failed' : 'passed',
    package: 'example.com/quality/settlement',
    matchedTests: Array.from({ length: index === 8 ? 8 : 12 }, (_, test) => `TestSettlement${index + 1}_${test + 1}`),
  }))
  const placeholder = { status: 'not_collected', total: 0, executed: 0, passed: 0, failed: 0, skipped: 0, blocked: 0, missing: 0, evidence: ['output/qa/coverage/baseline.json'] }
  const report = {
    schemaVersion: 'plush-test-coverage-report/v1',
    generatedAt: '2026-10-24T04:49:17Z',
    repository: { commit: 'a'.repeat(40), fingerprint: 'b'.repeat(64), dirty: false },
    codeCoverage: {
      go: { ...counts, status: 'collected', metrics: { statements: { covered: 42305, total: 252400 } }, note: 'Go 包含生成代码，未执行 PostgreSQL 测试。', evidence: [`output/qa/${'long-evidence-path-'.repeat(16)}coverage.out`] },
      web: { ...counts, status: 'collected', metrics: { lines: { percentage: 59.4 }, branches: { percentage: 84.1 }, functions: { percentage: 79.7 } }, note: 'Web 仅统计实际加载模块，不等于浏览器覆盖。' },
    },
    businessCoverage: {
      ...counts,
      status: 'partial',
      domains: [{ key: 'finance', label: '财务', status: 'failed', total: 10, executed: 10, passed: 9, failed: 1, scenarios }],
    },
    gates: [
      { key: 'T5', label: '页面与浏览器', ...counts, status: 'passed' },
      { key: 'T7', label: '目标环境验证', ...placeholder, required: true, total: 1, missing: 1 },
    ],
    acceptance: Object.fromEntries(['postgres', 'browser', 'readiness', 'targetEnvironment', 'uat'].map((key) => [key, { ...placeholder }])),
  }
  let status = 'current'
  let databaseUnavailable = false
  let coverageReads = 0
  let pendingSnapshot = null
  const writes = []
  return {
    name: 'dev-testing-report-layout-desktop-light',
    path: '/__dev/testing?view=coverage',
    viewport: { width: 1280, height: 720 },
    beforeNavigate: async (page) => {
      page.on('request', (request) => {
        if (request.url().includes('/__dev/api/') && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) writes.push(request.url())
      })
      await page.route('**/__dev/api/qa/coverage', (route) => {
        coverageReads += 1
        return route.fulfill({ json: { status, report: ['missing', 'failed'].includes(status) ? null : report } })
      })
      await page.route('**/__dev/api/qa/coverage/snapshot', async (route) => {
        if (pendingSnapshot) await pendingSnapshot
        return route.fulfill({ json: { status: 'snapshot', report: { ...report, snapshot: { kind: 'isolated' } } } })
      })
      await page.route('**/__dev/api/qa/quality-gates/integration-evidence', (route) => route.fulfill({ json: databaseUnavailable ? {} : {
        kind: 'plush.integration-evidence', current: false, scenarios: [], ruleTests: [],
        run: { status: 'passed', finishedAt: '2026-10-22T04:15:00Z', receipt: 'output/dev-workbench/database/ci-testing-density.json', cleanupComplete: true },
      } }))
    },
    verify: async (page) => {
      const coverage = page.locator('.erp-dev-testing-coverage-view')
      const evidenceCatalog = testingPageTabs(page, '用例与覆盖')
      const evidenceContent = page.getByRole('tablist', { name: '本地覆盖报告内容', exact: true })
      const source = coverage.locator('.erp-dev-testing-coverage-source')
      const reload = () => coverage.getByRole('button', { name: '重读报告', exact: true }).click()
      const snapshotSelected = (scope) => scope.locator('.erp-dev-testing-coverage-source .erp-segmented-item-selected').getByText('历史隔离验证', { exact: true }).waitFor()
      await coverage.getByText('报告与当前仓库指纹匹配', { exact: true }).waitFor()
      await page.getByLabel('执行与报告来源').getByText('报告来源：本地工作台', { exact: true }).waitFor()
      assert.equal(await page.getByLabel('执行与报告来源').count(), 1, '来源只在报告操作区显示')
      assert.equal(await page.getByRole('region', { name: '服务器测试与交付证据', exact: true }).count(), 0)
      assert.equal(await coverage.locator('.ant-alert-success').count(), 0, '身份匹配不能呈现为整页测试成功')
      const codeRows = coverage.getByRole('table', { name: '代码覆盖结果', exact: true }).locator('tbody > tr')
      const go = codeRows.filter({ hasText: '后端 Go' })
      for (const viewport of [{ width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 1920, height: 1080 }]) {
        await page.setViewportSize(viewport)
        await page.locator('.erp-dev-testing-header').scrollIntoViewIfNeeded()
        const readingBoxes = await codeRows.evaluateAll((rows) => rows.map((row) => {
          const rect = row.getBoundingClientRect()
          return { top: rect.top, bottom: rect.bottom }
        }))
        assert.equal(readingBoxes.length, 2)
        assert(readingBoxes.every((box) => box.top >= 0 && box.bottom < viewport.height - 40), `Go / Web 读数应在 ${viewport.width} 首屏完整可读`)
        await assertNoHorizontalOverflow(page, `报告布局 ${viewport.width}`)
      }
      assert.equal(await go.getByText(report.codeCoverage.go.note, { exact: true }).isVisible(), false, '正常口径按需阅读')
      const goDetails = await openTestingDetails(page, go.getByRole('button', { name: '结果详情', exact: true }))
      await goDetails.getByText(report.codeCoverage.go.note, { exact: true }).waitFor()
      assert.doesNotMatch(await goDetails.textContent(), /coverage\.out|long-evidence-path/u)
      await goDetails.getByRole('heading', { name: '统计口径', exact: true }).waitFor()
      await assertNoHorizontalOverflow(page, '覆盖报告按需查看统计口径')
      await closeTestingDetails(page)
      const reportInfo = await openTestingDetails(page, coverage.getByRole('button', { name: '报告信息', exact: true }), '覆盖报告信息')
      await reportInfo.getByText(report.repository.fingerprint, { exact: true }).waitFor()
      await closeTestingDetails(page)
      await evidenceCatalog.getByRole('tab', { name: '业务覆盖', exact: true }).click()
      await coverage.getByRole('heading', { name: '业务覆盖矩阵', exact: true }).waitFor()
      await coverage.getByRole('button', { name: '查看 财务 场景与证据', exact: true }).click()
      const domain = page.getByRole('dialog', { name: '业务域场景与证据', exact: true })
      const result = domain.getByRole('region', { name: '场景执行结果', exact: true })
      await result.waitFor()
      assert.equal(await result.locator('.ant-table-row').count(), 8)
      assert.equal(await result.getByText('TestSettlement1_1', { exact: true }).count(), 0)
      await result.locator('.ant-table-pagination .ant-pagination-next button').click()
      await result.getByRole('button', { name: '查看 对账核对场景 10 执行记录', exact: true }).click()
      const currentRecord = result.getByRole('region', { name: '对账核对场景 10 · 执行记录', exact: true })
      const recordPager = currentRecord.locator('.app-pagination')
      await currentRecord.getByText('TestSettlement10_1', { exact: true }).waitFor()
      await expect(currentRecord.locator('.ant-list-item')).toHaveCount(8)
      await expect(currentRecord.locator('.ant-list-pagination')).toHaveCount(0)
      await expect(recordPager).toHaveCSS('margin', '0px')
      await expect(recordPager).toContainText('第 1-8 条 / 共 12 条')
      await recordPager.getByRole('button', { name: '下一页', exact: true }).press('Enter')
      await currentRecord.getByText('TestSettlement10_12', { exact: true }).waitFor()
      await expect(currentRecord.locator('.ant-list-item')).toHaveCount(4)
      await expect(recordPager).toContainText('第 9-12 条 / 共 12 条')
      await expect(recordPager.getByRole('button', { name: '下一页', exact: true })).toBeDisabled()
      await result.getByRole('button', { name: '查看 对账核对场景 9 执行记录', exact: true }).click()
      const singlePage = result.getByRole('region', { name: '对账核对场景 9 · 执行记录', exact: true })
      await expect(singlePage.locator('.ant-list-item')).toHaveCount(8)
      await expect(singlePage.locator('.app-pagination')).toHaveCount(0)
      await result.getByRole('button', { name: '查看 对账核对场景 10 执行记录', exact: true }).click()
      await expect(recordPager).toContainText('第 1-8 条 / 共 12 条')
      await result.getByRole('checkbox', { name: '仅看未通过场景', exact: true }).check()
      assert.equal(await result.locator('.ant-table-row').count(), 1)
      await assertNoHorizontalOverflow(page, '覆盖场景与用例精确分页')
      await closeTestingDetails(page)
      assert.deepEqual(await evidenceCatalog.getByRole('tab').allTextContents(), ['业务用例', '业务覆盖', '代码覆盖', '验收要求'])
      await evidenceCatalog.evaluate((node) => { node.dataset.qaOriginalTabs = 'true' })
      await evidenceCatalog.getByRole('tab', { name: '验收要求', exact: true }).click()
      const acceptance = coverage.getByRole('region', { name: '运行与验收', exact: true })
      await acceptance.waitFor()
      assert.equal(await acceptance.getByText('未采集', { exact: true }).count(), 5, '验收要求保留每类证据的未采集状态')
      await evidenceContent.getByRole('tab', { name: '门禁结果', exact: true }).click()
      await coverage.getByText('必做缺证', { exact: true }).waitFor()
      for (const name of ['业务覆盖', '代码覆盖']) {
        await evidenceCatalog.getByRole('tab', { name, exact: true }).click()
        await evidenceCatalog.getByRole('tab', { name, exact: true, selected: true }).waitFor()
        assert.equal(await page.getByRole('region', { name: '服务器测试与交付证据', exact: true }).count(), 0, '报告目录不重复挂载服务器证据')
        await assertNoHorizontalOverflow(page, name)
      }
      report.acceptance.postgres = { status: 'blocked', blocked: 1, note: '隔离数据库不可用。' }
      await reload()
      await evidenceCatalog.getByRole('tab', { name: '验收要求', exact: true }).click()
      await acceptance.getByText('隔离数据库不可用。', { exact: true }).waitFor()
      assert.equal(await acceptance.getByRole('article').count(), 5)
      assert.equal(await acceptance.getByText('未采集', { exact: true }).count(), 4)
      await evidenceCatalog.getByRole('tab', { name: /^代码覆盖/u }).click()
      await source.getByText('历史隔离验证', { exact: true }).click()
      await snapshotSelected(coverage)
      const coverageURL = page.url()
      assert.equal(await evidenceCatalog.getAttribute('data-qa-original-tabs'), 'true', '证据和来源切换均保留页头节点')
      const rulesLink = evidenceCatalog.getByRole('tab', { name: '业务用例', exact: true })
      await rulesLink.click()
      await page.getByRole('region', { name: '关键规则与发布门禁', exact: true }).waitFor()
      assert.equal(await rulesLink.getAttribute('aria-selected'), 'true')
      assert.equal(new URL(page.url()).searchParams.get('coverage'), 'rules')
      const rulesPage = page.getByRole('region', { name: '关键规则与发布门禁', exact: true })
      await chooseSelectOption(rulesPage.getByRole('combobox', { name: '关键规则专项', exact: true }), { label: '数量与金额' })
      await page.waitForURL((url) => url.searchParams.get('ruleCategory') === 'quantity')
      await page.goBack()
      await page.waitForURL((url) => url.searchParams.get('coverage') === 'rules' && !url.searchParams.has('ruleCategory'))
      await rulesPage.locator('.erp-dev-business-rules__category').getByText('全部专项', { exact: true }).filter({ visible: true }).waitFor()
      await page.goBack()
      await snapshotSelected(coverage)
      assert.equal(page.url(), coverageURL, '跨专题浏览器后退恢复原报告来源与地址')
      await page.reload()
      await snapshotSelected(coverage)
      await source.getByText('当前工作区', { exact: true }).click()
      await coverage.getByText('报告与当前仓库指纹匹配', { exact: true }).waitFor()
      status = 'stale'
      report.codeCoverage.go = { ...report.codeCoverage.go, status: 'failed', passed: 99, failed: 1, note: '编译失败，测试未完成。' }
      await reload()
      await coverage.getByText('覆盖报告已过期', { exact: true }).waitFor()
      await go.getByText('编译失败，测试未完成。', { exact: true }).waitFor()
      await go.locator('[data-issue="failed"]').getByText('失败 1', { exact: true }).waitFor()
      await assertNoHorizontalOverflow(page, '过期与失败报告')
      report.codeCoverage.go = { ...report.codeCoverage.go, status: 'collected', failed: 0, skipped: 1, note: '已有覆盖率，但有 1 条用例跳过。' }
      await reload()
      await go.getByText(report.codeCoverage.go.note, { exact: true }).waitFor()
      await go.locator('[data-issue="skipped"]').getByText('跳过 1', { exact: true }).waitFor()
      status = 'failed'
      await reload()
      await coverage.getByText('覆盖报告读取失败', { exact: true }).waitFor()
      await coverage.getByText(/^上次采集/u).waitFor()
      await go.locator('[data-issue="skipped"]').getByText('跳过 1', { exact: true }).waitFor()
      status = 'missing'
      await reload()
      await coverage.getByText('当前工作区暂无覆盖报告', { exact: true }).waitFor()
      assert.equal(await codeRows.count(), 0, '缺报告不能回填旧读数')
      status = 'current'
      report.codeCoverage.go = { ...report.codeCoverage.go, status: 'collected', passed: 100, failed: 0, skipped: 0, note: 'Go 包含生成代码，未执行 PostgreSQL 测试。' }
      await reload()
      await coverage.getByText('报告与当前仓库指纹匹配', { exact: true }).waitFor()
      const currentGoDetails = await openTestingDetails(page, go.getByRole('button', { name: '结果详情', exact: true }))
      await currentGoDetails.getByText('已执行 100', { exact: true }).waitFor()
      await closeTestingDetails(page)
      status = 'missing'
      await reload()
      await coverage.getByText('当前工作区暂无覆盖报告', { exact: true }).waitFor()
      const rules = page.getByRole('region', { name: '关键规则与发布门禁', exact: true })
      const ruleSearch = rules.getByRole('textbox', { name: '搜索关键规则', exact: true })
      const reloadDatabase = rules.getByRole('button', { name: '重读数据库', exact: true })
      const reloadCoverage = rules.getByRole('button', { name: '重读报告', exact: true })
      const readPositions = () => Promise.all([ruleSearch, reloadCoverage, reloadDatabase].map((control) => control.boundingBox()))
      for (const width of [1280, 1024]) {
        await page.setViewportSize({ width, height: 720 })
        let supplySnapshot
        pendingSnapshot = new Promise((resolve) => { supplySnapshot = resolve })
        try {
          await page.goto(new URL('/__dev/testing?view=coverage&coverage=rules', page.url()).href)
          await ruleSearch.waitFor()
          await rules.getByLabel('验证结果视图', { exact: true }).getByText('明细', { exact: true }).click()
          await reloadCoverage.waitFor()
          await reloadDatabase.waitFor()
          await rules.getByText('正在读取报告', { exact: true }).waitFor()
          const browserRule = rules.getByRole('row').filter({ hasText: 'BOM 物料选择与历史关联' })
          assert(await browserRule.getByText(/待核对 \d+/u).count() > 0, '报告读取中显示待核对')
          assert.equal(await browserRule.getByText(/缺证 \d+/u).count(), 0, '未返回报告时没有缺证结论')
          assert.equal(await rules.locator('.erp-dev-testing-coverage-source').count(), 0)
          const before = await readPositions()
          supplySnapshot()
          await rules.locator('.erp-dev-testing-coverage-source').waitFor()
          const after = await readPositions()
          for (let index = 0; index < before.length; index += 1) {
            const control = ['搜索', '重读报告', '重读数据库'][index]
            for (const axis of ['x', 'y']) {
              assert(Math.abs(before[index][axis] - after[index][axis]) <= 1, `${width}px 下来源就绪后，${control}的 ${axis} 从 ${before[index][axis]} 移至 ${after[index][axis]}`)
            }
          }
        } finally {
          supplySnapshot()
          pendingSnapshot = null
        }
      }
      await page.goto(new URL('/__dev/testing?view=coverage&coverage=rules&reportSource=snapshot', page.url()).href)
      await snapshotSelected(rules)
      await rules.getByLabel('验证结果视图', { exact: true }).getByText('明细', { exact: true }).click()
      await rules.getByText('清理已读回', { exact: true }).waitFor()
      assert.equal(await rules.getByText('正在查看历史隔离验证', { exact: true }).count(), 0, '历史来源选中状态只显示一次')
      assert.equal(await rules.locator('.erp-workbench-facts dt').count(), 2, '覆盖与数据库结果各有一项身份')
      const rulesURL = page.url()
      const rulesHeader = rules.getByRole('columnheader', { name: '关键规则', exact: true })
      const ruleTabs = page.getByLabel('业务用例索引', { exact: true })
      for (const [width, budget] of [[1280, 145], [1024, 205]]) {
        await page.setViewportSize({ width, height: 720 })
        const heading = await page.locator('.erp-dev-testing-header').boundingBox()
        const nav = await ruleTabs.boundingBox()
        const table = await rulesHeader.boundingBox()
        const search = await ruleSearch.boundingBox()
        const reloadBounds = await reloadDatabase.boundingBox()
        assert(nav.height <= 44 && nav.y + nav.height <= search.y, `${width}px 下用例规则的内页签保持单行，证据工具位于下方`)
        const distance = table.y - heading.y - heading.height - nav.height
        assert(distance <= budget, `${width}px 下证据带之后即见规则表，实测间距 ${distance}px`)
        if (width === 1280) assert(Math.abs(search.y + search.height / 2 - reloadBounds.y - reloadBounds.height / 2) <= 2, '搜索与数据库重读在同一行')
        await assertNoHorizontalOverflow(page, `关键用例证据带 ${width}px`)
      }
      const reportReadsBefore = coverageReads
      databaseUnavailable = true
      await reloadDatabase.click()
      await rules.getByRole('alert').getByText('数据库场景证据读取失败，请重新读取；规则与测试关联仍可查看。', { exact: true }).waitFor()
      const previousDatabase = rules.locator('.erp-workbench-facts dd').filter({ hasText: '上次读取' })
      await previousDatabase.getByText('清理已读回', { exact: true }).waitFor()
      databaseUnavailable = false
      await reloadDatabase.click()
      await rules.getByText('清理已读回', { exact: true }).waitFor()
      await previousDatabase.waitFor({ state: 'hidden' })
      assert.equal(coverageReads, reportReadsBefore, '重读数据库没有重读前后端报告')
      assert.equal(page.url(), rulesURL)
      await ruleSearch.fill('销售')
      await ruleSearch.press('Enter')
      await page.waitForURL((url) => url.searchParams.get('ruleQuery') === '销售')
      const queried = page.url()
      await rules.getByText('当前工作区', { exact: true }).click()
      await rules.getByText('当前工作区暂无覆盖报告', { exact: true }).waitFor()
      await page.goBack()
      await snapshotSelected(rules)
      assert.equal(page.url(), queried, '更换来源后可返回历史报告与规则查询')
      assert.equal(await ruleSearch.inputValue(), '销售')
      await page.setViewportSize({ width: 1280, height: 720 })
      await testingMenu(page).getByRole('link', { name: '质量验证', exact: true }).click()
      await page.getByRole('tab', { name: '测试指引', exact: true }).click()
      await testingCategory(page, '关键规则与用例').click()
      const history = page.getByRole('button', { name: '本地覆盖报告', exact: true })
      await history.click()
      const reading = page.getByRole('dialog', { name: '本地覆盖报告', exact: true })
      await snapshotSelected(reading)
      await reading.getByText('报告来源：本地工作台', { exact: true }).waitFor()
      await reading.press('Escape')
      await reading.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.activeElement?.textContent.trim() === '本地覆盖报告')
      await verifyTestingArchiveTabs(page, assert)
      assert.deepEqual(writes, [], '布局核验不启动采集或其他写入')
    },
  }
}

async function verifyTestingArchiveTabs(page, assert) {
  const id = 'archive-tabs-fixture'
  const at = '2026-10-24T04:49:17Z'
  const title = '历史报告页签夹具'
  const attempt = { id: 'attempt-1', caseId: 'inventory', type: 'runner', version: 1, at, status: 'failed' }
  const round = {
    id, title, createdAt: at,
    definitions: { inventory: { title: '库存回执原检查' } },
    versions: [{ number: 1, createdAt: at, repository: { commit: 'a'.repeat(40) }, data: { batch: 'archive-data-fixture' } }],
    conclusions: [{ version: 1, at, note: '原始结论保留失败', checks: [{ attemptId: attempt.id, caseId: attempt.caseId, status: 'failed' }] }],
    attempts: [attempt],
  }
  const routePattern = `**${DEV_QA_TESTING_ROUNDS}**`
  const fixture = (route) => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname.endsWith('/evidence')) return route.fulfill({ json: { receipts: { [attempt.id]: { status: 'failed', at, note: '本次库存余额读回有差异' } } } })
    return route.fulfill({ json: pathname.endsWith(`/${id}`) ? { round } : { rounds: [{ id, title, createdAt: at }] } })
  }
  await page.route(routePattern, fixture)
  try {
    await testingMenu(page).getByRole('link', { name: '执行与证据', exact: true }).click()
    await testingPageTabs(page, '执行与证据').getByRole('tab', { name: '执行记录', exact: true }).click()
    const archiveTabs = page.getByRole('tablist', { name: '执行记录分类', exact: true })
    await archiveTabs.getByRole('tab', { name: '历史目录', selected: true }).waitFor()
    const archiveSearch = page.getByRole('textbox', { name: '搜索历史记录', exact: true })
    await archiveSearch.fill('找不到的验证记录')
    await archiveSearch.press('Enter')
    await page.getByText('没有匹配的历史验证记录', { exact: true }).waitFor()
    await archiveSearch.fill('页签夹具')
    await archiveSearch.press('Enter')
    await page.getByRole('button', { name: title, exact: true }).click()
    await archiveTabs.getByRole('tab', { name: '保存结论', selected: true }).waitFor()
    await page.getByText('原始结论保留失败', { exact: true }).waitFor()
    await page.getByRole('button', { name: '库存回执原检查', exact: true }).click()
    await archiveTabs.getByRole('tab', { name: '执行回执', selected: true }).waitFor()
    await page.getByText('本次库存余额读回有差异', { exact: true }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('round'), id)
    assert.equal(new URL(page.url()).searchParams.get('candidate'), '1')
    await archiveTabs.getByRole('tab', { name: '历史目录', exact: true }).click()
    assert.equal(await archiveSearch.inputValue(), '页签夹具')
    await page.goto(new URL(`/__dev/testing?round=${id}&roundAttempt=${attempt.id}`, page.url()).href)
    await archiveTabs.getByRole('tab', { name: '执行回执', selected: true }).waitFor()
    await page.getByText('本次库存余额读回有差异', { exact: true }).waitFor()
  } finally {
    await page.unroute(routePattern, fixture)
  }
}
