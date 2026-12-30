import { readFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { chooseWorkspaceTool, domainTools } from './devWorkspaceNavigation.mjs'
import { chooseWorkbenchFilter } from './workbenchFilter.mjs'
import { assertInViewport, assertNoNestedVerticalScroll } from './pageLayoutViewport.mjs'
import { assertCompactGridSurface } from './businessTableAssertions.mjs'
import { selectModelTool, verifyArchiveLinks } from './modelWorkspaceMenu.mjs'
import { assertReadingView, assertCompleteDiagramTools } from './diagramViewControlsAssertions.mjs'
import { chooseChainScope } from './devFlowExplorerControls.mjs'
import { expectDefaultDesignSamples } from './devUIDesignNavigation.mjs'
import { BUSINESS_PAGE_SIZE_OPTIONS } from '../../src/common/utils/pagination.mjs'
import { BUSINESS_RULES } from '../../src/dev-workbench/config/devBusinessRules.mjs'
import { createQualityGapFixture } from './devQualityGateScenarios.mjs'
import { installIntegrationWorkspaceMock, verifyIntegrationWorkspace, verifyProjectGraphDirectory } from './devProjectGraphAssertions.mjs'
import { DEV_WORKSPACE_DOMAINS } from '../../src/dev-workbench/config/devWorkspaceDomains.mjs'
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
  DEV_TASK_HANDLING_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
  DEV_VISUALIZATION_ROUTE,
  DEV_WORKSPACE_NAV_ITEMS,
} from '../../src/dev-workbench/config/devRoutes.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertDevDocsDirectorySpace, createDevDocsReadingFixture, verifyDevDocsApiReading, verifyDevDocsCardNavigation, verifyDevDocsLibrary, verifyDevDocsReadingNavigation, verifyDevDocsScopeHelp, withDevDocsFilters } from './devDocsLayoutAssertions.mjs'
import { installMissingCoverage, installTestingFixtures, testingCategory, testingMenu, testingPageTabs, testingTree, verifyGitlabEntry, verifyTestingOverview } from './devTestingOverviewAssertions.mjs'
import { openTestingDetails, closeTestingDetails } from './devTestingDetailsActions.mjs'
import { installChangeList } from './devBusinessNavigationAcceptance.mjs'
import { createProductChangeDraftScenario } from './devProductCoreDraftScenarios.mjs'
import { createDataPreparationBrowserFixture, installDataPreparationBrowserRoutes } from './devDataPreparationScenarios.mjs'

const SPECIALIZED_ROUTES = new Set([
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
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
  [DEV_PRODUCT_ENGINEERING_ROUTE]: '建模工作台',
  [DEV_DEVELOPMENT_RESOURCES_ROUTE]: '接口与数据',
  [DEV_QUALITY_ROUTE]: '改动核对',
  [DEV_TESTING_ROUTE]: '用例与覆盖',
  '/__dev/business-chain-audit': '执行与证据',
  [DEV_DOCS_ROUTE]: '文档与规范',
  [DEV_PROJECT_SKILLS_ROUTE]: 'Agent 规范与约束',
  [DEV_VISUALIZATION_ROUTE]: '文档与规范',
})

const ORDINARY_DEV_ROUTES = Object.freeze(
  [...DEV_WORKSPACE_NAV_ITEMS, ...DEV_SECONDARY_NAV_ITEMS]
    .filter((item) => !SPECIALIZED_ROUTES.has(item.route))
    .map((item) => {
      return Object.freeze({
        key: item.key,
        route: item.route,
        expectedRoute: item.route === DEV_PRODUCT_ENGINEERING_ROUTE ? '/__dev/flow-explorer'
          : item.route === DEV_DEVELOPMENT_RESOURCES_ROUTE ? DEV_INTEGRATION_ROUTE : item.route,
        title:
          DESKTOP_HEADING_BY_ROUTE[item.route] ||
          DEV_PAGE_TITLE_BY_ROUTE[item.route] ||
          item.label,
      })
    })
)

export function createDevWorkbenchDesktopScenarios({
  outputDir,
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
    ...(item.route === '/__dev/business-chain-audit' ? {
      expectedConsoleErrorPatterns: [/console error.*status of 404.*\/__dev\/api\/qa\/business-chain-audit\/artifact\?batch=ui-controls-fixture&file=observation\.json:0:0$/u],
    } : {}),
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
        `${item.route} 应只有一个控制台页面根节点`
      )
      assert.equal(
        new URL(page.url()).pathname.replace(/\/+$/u, '') || '/',
        item.expectedRoute.replace(/\/+$/u, '') || '/',
        `${item.route} 桌面 smoke 必须落到登记页面`
      )
      if (item.route === DEV_PRODUCT_CORE_ROUTE) {
        await page.getByRole('button', { name: '打开全局搜索' }).click()
        const dialog = page.getByRole('dialog', { name: '全局搜索' })
        const input = dialog.getByRole('searchbox', { name: '搜索控制台' })
        for (const [term, target] of [
          ['需求记录', 'product-core'], ['子代理', 'project-skills?view=agent-roles'],
          ['决策表', 'business-rules?view=decisions'], ['s3', 'infrastructure?view=storage'],
          ['开发文档', 'docs'], ['测试执行', 'quality'],
        ]) {
          await input.fill(term)
          await expect(dialog.locator(`a[href="/__dev/${target}"]`)).toBeVisible()
        }
        await dialog.getByRole('button', { name: /关闭/u }).first().click()
        await expect(dialog).toBeHidden()
      }
      if (item.route === '/__dev/ui-design') await expectDefaultDesignSamples(page)
      if (item.route === DEV_TASK_HANDLING_ROUTE) {
        const header = root.locator('.erp-dev-task-handling__header')
        const main = root.locator('main')
        const title = header.getByRole('heading', { name: '岗位与任务', exact: true })
        const tabSelector = '.erp-dev-task-handling__header [role="tablist"]'
        const tabList = header.getByRole('tablist', { name: '岗位与任务视图', exact: true })
        const listTab = tabList.getByRole('tab', { name: '任务清单', exact: true })
        const commonRules = tabList.getByRole('tab', { name: '通用办理规则', exact: true })
        assert.equal(await main.getByRole('button', { name: /通用办理规则|查看任务流/u }).count(), 0)
        const tabBox = await tabList.boundingBox()
        const titleBox = await title.boundingBox()
        assert(tabBox.x >= titleBox.x + titleBox.width, '桌面页签应位于标题右侧')
        assert(Math.abs(titleBox.y + titleBox.height / 2 - tabBox.y - tabBox.height / 2) <= 1, '桌面标题与页签应同排居中')
        assert.equal(await main.getByRole('tablist').count(), 0)
        assert.equal(await page.getByRole('tablist', { name: '岗位与任务视图', exact: true }).count(), 1)
        assert.equal(await listTab.getAttribute('aria-selected'), 'true')
        assert.equal(await page.getByRole('region', { name: '必填与选填', exact: true }).count(), 0)
        await commonRules.click()
        await expect(commonRules).toHaveAttribute('aria-selected', 'true')
        await expect(main.getByRole('button', { name: /筛选全部办理合同|返回任务清单/u })).toHaveCount(0)
        await expect(page.getByRole('region', { name: '任务清单', exact: true })).toHaveCount(0)
        const rules = main.getByRole('tablist', { name: '通用办理规则内容' })
        await expect(rules.getByRole('tab', { selected: true })).toHaveText('任务数量守恒')
        await expect(main.getByRole('table', { name: '任务处理填写规则' })).toHaveCount(0)
        await rules.getByRole('tab', { name: '协作与填写要求' }).click()
        await expect(main.locator('.erp-dev-task-rules .erp-diagram-canvas')).toHaveCount(0)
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
        const operations = list.locator('[data-workbench-area="operations"]')
        const filters = operations.getByRole('group', { name: '任务清单筛选', exact: true })
        const clear = filters.getByRole('button', { name: '清空筛选', exact: true })
        const table = list.locator('.erp-dev-task-catalog')
        await expect(table).toBeVisible()
        const filterGroups = ['办理岗位', '办理类型', '手机支持']
        const filterDefaults = { 办理岗位: '全部岗位', 办理类型: '全部类型', 手机支持: '全部手机范围' }
        const filterGroup = (name) => filters.getByRole('button', { name: new RegExp(`^${name}：`, 'u') })
        const filterValue = (group, value) => filterGroup(group).filter({ hasText: value })
        const searchFilter = filters.locator('input[aria-label="搜索办理事项"]')
        const clearFilters = async () => {
          await clear.click()
          for (const group of filterGroups) await filterValue(group, filterDefaults[group]).waitFor()
          assert.equal(await clear.isEnabled(), false)
          assert(await filters.evaluate((element) => document.activeElement === element))
        }
        const chooseFilter = async (group, option) => {
          await filterGroup(group).press('ArrowDown')
          const panel = page.getByRole('dialog', { name: `选择${group}`, exact: true })
          await panel.getByRole('button', { name: option, exact: true }).click()
          await panel.waitFor({ state: 'hidden' })
          await filterValue(group, option).waitFor()
        }
        const clearFilter = (group) => chooseFilter(group, filterDefaults[group])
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
        await expect(filters.getByRole('status')).toHaveText(`${TASK_HANDLING_ROWS.length} / ${TASK_HANDLING_ROWS.length} 项`)
        assert((await operations.boundingBox()).height <= 54, '1440px 任务清单的搜索、筛选、计数与清空操作只占一排')
        assert.equal(await list.getByRole('button', { name: /^筛选/u }).count(), 0)
        assert.equal(await filters.getByRole('button', { name: '收起', exact: true }).count(), 0)
        assert.equal(await page.getByRole('dialog', { name: '筛选条件', exact: true }).count(), 0)
        assert.equal(await clear.count(), 1)
        assert.equal(await clear.isEnabled(), false)
        const filterBefore = await filters.boundingBox()
        const clearBefore = await clear.boundingBox()
        assert.equal(await filters.getByRole('combobox').count(), 0)
        assert.deepEqual(await filters.locator('.erp-choice-popover > label').allTextContents(), filterGroups)
        for (const group of filterGroups) await filterValue(group, filterDefaults[group]).waitFor()
        assert.equal(await listTab.getAttribute('aria-selected'), 'true')
        assert.deepEqual(await table.getByRole('columnheader').allTextContents(),
          ['办理事项', '办理岗位', '办理类型', '办理条件与输入', '结果与交接', '电脑', '手机'])
        const dataRows = table.locator('.ant-table-row')
        assert.equal(await dataRows.count(), TASK_HANDLING_PAGE_SIZE)
        await expect(list.getByRole('button', { name: '查看办理条件' })).toHaveCount(0)
        await expect(table.getByRole('radio')).toHaveCount(0)
        const qc = table.locator('[data-task-entry="finished_goods_qc"]')
        await qc.click()
        const pane = page.locator('.app-side-target [data-task-detail]')
        await expect(pane.locator('.erp-workbench-record-context')).toBeHidden()
        await expect(pane.locator('[data-graph-status]')).toHaveAttribute('data-graph-status', 'rendered')
        const graphLabels = await pane.locator('svg .node').allTextContents()
        assert.match(graphLabels.join('').replace(/\s/gu, ''), /生产在制批次/u)
        assert.match(graphLabels.join('').replace(/\s/gu, ''), /成品质量关口/u)
        const legend = pane.getByLabel('画布图例')
        await expect(legend.getByText('来源与产出', { exact: false })).toBeVisible()
        await expect(legend.locator('.erp-connections__other')).toHaveCount(0)
        await expect(legend.locator('[data-line-kind="condition"]')).toHaveCount(0)
        const detailTabs = page.getByRole('tablist', { name: '事项详情', exact: true })
        await expect(detailTabs.getByRole('tab', { name: '交互示例', exact: true })).toBeVisible()
        await expect(pane.locator('.erp-dev-action-relations__conditions')).toBeInViewport()
        await page.getByRole('button', { name: '关闭办理条件' }).click()
        await expect(qc).toBeFocused()
        await table.locator('.ant-pagination-next button').click()
        await page.waitForURL((url) => url.searchParams.get('page') === '2')
        const secondPageEntry = table.locator('tr[data-task-entry]').first()
        const conditions = page.locator('.app-side-target [data-task-detail]')
        const expectSplit = async (entry) => {
          await expect(conditions).toBeVisible()
          await expect(table).toBeVisible()
          await expect(entry).toHaveAttribute('aria-selected', 'true')
          await expect(entry).toHaveAttribute('aria-expanded', 'true')
          const label = await entry.locator('td').first().evaluate((cell) => cell.firstChild.textContent)
          await expect(conditions).toHaveAttribute('aria-label', label)
          const left = await table.boundingBox()
          const right = await conditions.boundingBox()
          assert(left.x + left.width <= right.x, '办理条件应在清单右侧，不能遮住或替换清单')
          await assertNoHorizontalOverflow(page)
        }
        await secondPageEntry.click()
        await expectSplit(secondPageEntry)
        const nextEntry = dataRows.nth(1)
        await nextEntry.click()
        await expectSplit(nextEntry)
        await page.locator('.app-side-target [role="dialog"]').press('Escape')
        await expect(conditions).toHaveCount(0)
        await expect(nextEntry).toBeFocused()
        await secondPageEntry.press('Space')
        await expectSplit(secondPageEntry)
        await page.goBack()
        await page.waitForURL((url) => url.searchParams.get('page') === '2' && !url.searchParams.has('stage'))
        await expect(secondPageEntry).toBeFocused()
        for (const [key, label] of Object.entries(ROLE_DISPLAY_NAMES)) {
          await chooseFilter('办理岗位', label)
          await page.waitForFunction(({ roleKey, roleLabel }) => {
            const rows = [...document.querySelectorAll('.erp-dev-task-catalog .ant-table-row')]
            return new URL(window.location.href).searchParams.get('role') === roleKey &&
              rows.length > 0 && rows.every((row) => row.children[1]?.textContent.startsWith(roleLabel))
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
        await chooseFilter('办理岗位', ROLE_DISPLAY_NAMES.pmc)
        await chooseFilter('手机支持', '仅查看')
        assert.equal(await rows.count(), 0)
        await verifyInlineFilters()
        await clearFilter('手机支持')
        assert.equal(await rows.count(), 1)
        await page.reload()
        await rows.filter({ hasText: '订单评审' }).waitFor()
        assert.equal(await rows.count(), 1)
        await filterValue('办理岗位', ROLE_DISPLAY_NAMES.pmc).waitFor()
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
        assert(await tabList.evaluate((element) => {
          const tabs = [...element.querySelectorAll('[role="tab"]')]
          return element.scrollWidth <= element.clientWidth && tabs.length === 5 &&
            tabs.every((tab) => tab.offsetTop === tabs[0].offsetTop && tab.offsetHeight >= 44)
        }), '320px 窗口同排展示五个可触达的岗位与任务页签')
        await assertNoHorizontalOverflow(page)

        await dataRows.nth(1).press('Enter')
        await expect(conditions).toBeVisible()
        const mountedTable = page.locator('.app-side-source .erp-dev-task-catalog')
        await expect(mountedTable).toHaveCount(1)
        await expect(mountedTable).toBeHidden()
        await expect(conditions.locator('.erp-workbench-record-context')).toBeVisible()
        await expect(conditions).toContainText('办理条件与输入')
        await page.getByRole('button', { name: '关闭办理条件' }).click()
        await expect(dataRows.nth(1)).toBeFocused()
        await page.setViewportSize({ width: 1024, height: 360 })
        await verifyInlineFilters()
        assert(await filters.evaluate((element) => element.scrollWidth <= element.clientWidth), '窄窗口中筛选区应完整显示')
        await chooseFilter('手机支持', '仅查看')
        await clearFilters()
        await assertNoHorizontalOverflow(page)

        await chooseFilter('办理岗位', '生产经理')
        await chooseFilter('办理类型', '单据与明细编辑')
        await chooseFilter('手机支持', '仅查看')
        const detail = table.locator('tr[data-task-entry="sewing_execute"]')
        const tableScroll = table.locator('.ant-table-content, .ant-table-body')
        await detail.focus()
        const scrollLeft = await tableScroll.evaluate((node) => {
          node.scrollLeft = 96
          return node.scrollLeft
        })
        assert(scrollLeft > 0, '验证窄窗口下表内横向滚动的恢复')
        await detail.press('Enter')
        const actionDetail = conditions.locator('[data-relation-action]')
        const initialAction = await actionDetail.getAttribute('data-relation-action')
        await conditions.getByRole('button', { name: /^关联动作：/u }).press('ArrowDown')
        await page.getByRole('group', { name: '关联动作', exact: true }).getByRole('button').last().click()
        await page.waitForFunction(() => new URL(window.location.href).searchParams.has('action'))
        const selectedSearch = new URL(page.url()).search
        const action = new URLSearchParams(selectedSearch).get('action')
        assert.notEqual(action, initialAction)
        await page.waitForFunction((selected) => document.querySelector('[data-relation-action]')?.dataset.relationAction === selected, action)
        await page.evaluate(() => window.scrollTo({ top: 160, behavior: 'instant' }))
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
        await expectSplit(detail)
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
        await verifyTaskFlow(page, assert, assertNoHorizontalOverflow)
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
          await review.getByText('发布候选', { exact: true }).waitFor()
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
          files: ['report.json', 'observation.json', 'screen.png', 'print.pdf'].map((file) => ({
            path: file, bytes: 1, sha256: 'a'.repeat(64),
          })),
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
            evidence: [
              { path: 'observation.json', label: '操作读回' },
              { path: 'screen.png', label: '执行截图' },
              { path: 'print.pdf', label: '打印回执' },
            ],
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
        const fullData = {
          ...data,
          batch: fullBatch,
          report: {
            ...data.report,
            evidence: [{ path: 'report.json', label: '下载本批原始回执' }],
            scope: { ...data.report.scope, chainCount: 11, stepCount: 97 },
            metrics: { stepStates: { failed: 96, passed: 1 } },
            chains: fullChains,
          },
        }
        let reportReads = 0
        let missingFile = true
        const readFiles = []
        const downloads = []
        const popups = []
        page.on('download', (item) => downloads.push(item.suggestedFilename()))
        page.on('popup', (popup) => popups.push(popup.url()))
        await page.route('**/__dev/api/qa/business-chain-audit**', (route) => {
          const { pathname, searchParams } = new URL(route.request().url())
          if (pathname.endsWith('/artifact')) {
            const file = searchParams.get('file')
            readFiles.push([searchParams.get('batch'), file])
            if (missingFile) return route.fulfill({ status: 404, json: {} })
            const headers = { 'content-disposition': `attachment; filename="${file}"` }
            if (file === 'screen.png') {
              return route.fulfill({
                headers,
                contentType: 'image/png',
                body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+HgAAAAASUVORK5CYII=', 'base64'),
              })
            }
            if (file === 'print.pdf') return route.fulfill({ headers, contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF\n' })
            return route.fulfill({ headers, json: { quantity: 0, requestID: 'fixture-readback', passed: false } })
          }
          if (!pathname.endsWith('/report')) return route.fulfill({ json: { batches } })
          reportReads += 1
          return route.fulfill({ json: { [batch]: data, [fullBatch]: fullData }[searchParams.get('batch')] || {} })
        })
        await page.goto(new URL('/__dev/business-chain-audit', page.url()).href)
        await page.getByText('尚未采集链路实测报告。', { exact: true }).waitFor()
        assert.equal(await page.locator('main .erp-dev-testing-scope').count(), 0)
        await assertSelectedMenu('执行与证据')
        assert.equal(await page.getByRole('combobox', { name: '实跑批次' }).count(), 0)
        const auditTabs = testingPageTabs(page, '执行与证据')
        assert.deepEqual(await auditTabs.getByRole('tab').allTextContents(), ['链路实测', '完整回归', '性能与对账', '执行记录'])
        await auditTabs.evaluate((node) => { node.dataset.qaOriginalTabs = 'true' })
        batches = [readyBatch]
        await page.getByRole('button', { name: '重读链路实测', exact: true }).click()
        const reportRoot = page.locator('[data-dev-chain-audit]')
        const chainPicker = reportRoot.getByRole('button', { name: /^实测链路：/u })
        const chooseChain = async (label) => {
          await chainPicker.click()
          const panel = page.getByRole('dialog', { name: '选择实测链路' })
          await panel.getByRole('button', { name: label, exact: true }).click()
          await expect(panel).toBeHidden()
        }
        const choosePurchase = () => chooseChain('采购测试链 · 阻断 · 采购步骤')
        const clearChain = () => chooseChain('全部链路')
        const allHeading = reportRoot.getByRole('heading', { name: '全部链路步骤', exact: true })
        const steps = reportRoot.getByRole('region', { name: '步骤明细', exact: true })
        const inspector = steps.getByRole('complementary', { name: '批次证据' })
        const stepTable = steps.getByRole('table')
        const commands = reportRoot.locator('[data-workbench-area="operations"]')
        const flow = commands.getByText('交接图', { exact: true })
        const tableMode = commands.getByText('读回对照表', { exact: true })
        const nodes = steps.locator('.erp-dev-chain-audit__node')
        await expect(nodes).toHaveCount(2)
        await expect(inspector).toContainText('测试未通过')
        await nodes.last().click()
        await expect(inspector).toContainText('出货执行已核对')
        await expect(steps.getByRole('button', { name: '采购测试链', exact: true })).toHaveCount(0)
        await expect(commands.getByRole('button', { name: /^实测链路：/u })).toBeVisible()
        await tableMode.click()
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        await expect(stepTable.getByRole('row').filter({ hasText: '采购测试链' })).toContainText('阻断')
        assert.equal(await steps.getByText('当前操作').count(), 0)
        assert.equal(await stepTable.getByRole('radio').count(), 0)
        assert.deepEqual(await stepTable.getByRole('columnheader').allTextContents(), ['链路', '岗位', '环节', '实际读回', '结果'])
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 2, '默认直接显示全部链路步骤')
        assert.equal(await reportRoot.getByRole('button', { name: /^(查看全部步骤|收起步骤)$/u }).count(), 0)
        assert.equal(await reportRoot.getByRole('tablist').count(), 0, '正文不再分离链路和证据')
        assert.equal(await auditTabs.getAttribute('data-qa-original-tabs'), 'true', '空态和读到报告后保持原页签节点')
        assert.equal(await page.getByRole('combobox', { name: '实跑批次' }).count(), 0, '只有一个批次时无需选择')
        const execution = reportRoot.and(page.getByRole('region', { name: '本批执行', exact: true }))
        await execution.getByText('本批 · 运行未通过 · 2 条链路 · 1/2 环节通过 · 1 阻断', { exact: true }).waitFor()
        await expect(reportRoot.getByText(data.execution.command, { exact: true })).toHaveCount(0)
        const runInfo = execution.getByRole('button', { name: '运行信息' })
        const batchPanel = page.getByRole('dialog', { name: '批次资料', exact: true })
        const assertAuditPanel = async (panel) => {
          await expect(panel).toHaveAttribute('aria-modal', 'false')
          await expect(page.locator('.ant-drawer, .ant-modal-mask')).toHaveCount(0)
          const host = panel.locator('xpath=ancestor::*[contains(@class, "app-side-layout")][1]')
          const source = host.locator(':scope > .app-side-source')
          const target = host.locator(':scope > .app-side-target')
          await expect(host).toHaveAttribute('data-split-layout', 'right')
          const [left, right, grip] = await Promise.all([
            source.boundingBox(), target.boundingBox(), host.locator(':scope > .app-split-divider').boundingBox(),
          ])
          assert(left.width > 0 && left.x + left.width <= grip.x && grip.x + grip.width <= right.x, '来源、分隔条与资料各占一列')
          assert.equal(right.width, Math.round((left.width + right.width) * 0.35))
          assert.notEqual(await target.evaluate((node) => getComputedStyle(node).position), 'fixed')
        }
        await runInfo.click()
        await assertAuditPanel(batchPanel)
        await batchPanel.getByRole('heading', { name: '批次与运行命令', exact: true }).waitFor()
        const command = batchPanel.getByText(data.execution.command, { exact: true })
        assert.equal(await command.isVisible(), true, '批次运行命令直接可见')
        const commandBox = await command.boundingBox()
        assert(commandBox.y + commandBox.height < 720, '运行命令在首屏可读')
        assert.equal(await execution.getByRole('button', { name: '复制命令', exact: true }).count(), 0)
        await closeTestingDetails(page)
        await expect(runInfo).toBeFocused()
        await page.setViewportSize({ width: 412, height: 820 })
        await runInfo.click()
        await expect(batchPanel).toBeVisible()
        await expect(reportRoot).toBeHidden()
        await assertNoHorizontalOverflow(page, '批次资料窄屏单栏')
        await batchPanel.press('Escape')
        await expect(runInfo).toBeFocused()
        await expect(stepTable.getByRole('columnheader', { name: '环节与实际读回' })).toBeVisible()
        await expect(stepTable.getByText('出货执行已核对', { exact: true })).toBeVisible()
        await assertNoHorizontalOverflow(page, '链路实测窄屏与表格')
        await choosePurchase()
        const stepHeading = steps.getByRole('heading', { name: '采购测试链 · 步骤', exact: true })
        await stepHeading.waitFor()
        await expect(chainPicker).toBeFocused()
        const auditTrack = steps.getByRole('list', { name: '所选链路执行轨迹', exact: true })
        const shownStep = auditTrack.getByRole('button', { name: /^1\. 采购步骤/u })
        await shownStep.press('Enter')
        assert.equal(await shownStep.getAttribute('aria-pressed'), 'true')
        assert.equal(new URL(page.url()).searchParams.get('stepFocus'), chains[0].steps[0].key)
        await page.reload()
        await auditTrack.getByRole('button', { name: /^1\. 采购步骤/u, pressed: true }).waitFor()
        await page.goBack()
        await expect(allHeading).toBeAttached()
        assert.equal(new URL(page.url()).searchParams.has('chain'), false)
        await choosePurchase()
        await clearChain()
        await expect(allHeading).toBeAttached()
        await page.getByRole('button', { name: '打开控制台导航', exact: true }).click()
        const compact = page.getByRole('dialog', { name: '开发页面导航', exact: true })
        await compact.getByRole('group', { name: '业务地图工作入口', exact: true }).waitFor()
        await compact.getByRole('link', { name: '改动核对', exact: true }).click()
        await compact.waitFor({ state: 'hidden' })
        await page.goBack()
        await execution.waitFor()
        await page.setViewportSize({ width: 1440, height: 900 })
        await reportRoot.getByText(/历史报告.*缺少当时的定义快照/u).waitFor()
        for (const width of [1024, 1280]) {
          await page.setViewportSize({ width, height: 850 })
          const before = await steps.locator('.erp-dev-chain-audit__steps-content').boundingBox()
          await choosePurchase()
          await stepHeading.waitFor()
          const reader = await steps.locator('.erp-dev-chain-audit__steps-content').boundingBox()
          const table = await stepTable.boundingBox()
          const track = await auditTrack.boundingBox()
          assert(Math.abs(before.x - reader.x) <= 1 && Math.abs(before.width - reader.width) <= 1, `${width}px 筛选链路不改变主区宽度`)
          assert(table.width >= reader.width * 0.95 && table.y + table.height <= track.y, `${width}px 步骤表占整行，执行轨迹位于表后`)
          await assertNoHorizontalOverflow(page, `链路目录与步骤 ${width}px`)
          if (width === 1024) await clearChain()
        }
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor({ state: 'hidden' })
        assert.equal(new URL(page.url()).searchParams.get('chain'), 'purchase_to_inventory')
        await expect(stepHeading).toBeVisible()
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 1)
        assert.equal(new URL(page.url()).searchParams.get('batch'), batch, '默认读取的实际批次写入 URL，关联返回不漂移到另一批次')
        const relatedActions = reportRoot.getByRole('group', { name: '关联能力操作' })
        await expect(relatedActions.getByRole('link')).toHaveText(['产品能力核验依据', '在流程探索中查看当前链路'])
        const evidenceLink = relatedActions.getByRole('link', { name: '产品能力核验依据', exact: true })
        await evidenceLink.click()
        await expect(page).toHaveURL((url) => url.pathname === '/__dev/docs' && url.searchParams.get('path') === 'docs/README.md' && url.hash === '#capability-evidence')
        await page.goBack()
        await stepTable.waitFor()
        assert.equal(new URL(page.url()).searchParams.get('batch'), batch)
        assert.equal(new URL(page.url()).searchParams.get('chain'), 'purchase_to_inventory')
        await expect(evidenceLink).toBeFocused()
        const stepDrawer = page.getByRole('dialog', { name: '链路执行步骤', exact: true })
        const purchaseStep = stepTable.getByRole('row').filter({ hasText: '1. 采购步骤' })
        await purchaseStep.click()
        await expect(purchaseStep).toBeFocused()
        await expect(inspector).toContainText('测试未通过')
        await expect(inspector.getByText('测试岗位', { exact: true })).toBeVisible()
        await expect(inspector.getByText('页面夹具', { exact: true })).toBeVisible()
        await expect(inspector.getByRole('button', { name: '查看步骤证据' })).toHaveCount(0)
        await expect(stepDrawer).toHaveCount(0)
        const selectedChainURL = page.url()
        const reloaded = await page.reload()
        assert.equal(reloaded.status(), 200)
        await expect(page).toHaveURL(selectedChainURL)
        await stepHeading.waitFor()
        await clearChain()
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 2)
        assert.equal(new URL(page.url()).searchParams.has('chain'), false)
        const stepSearch = page.getByRole('textbox', { name: '搜索链路、环节、岗位或实际读回', exact: true })
        await expect(allHeading).toBeAttached()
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
        const reviewFilter = page.getByRole('button', { name: '待复验 1', exact: true })
        await stepTable.getByText('出货执行已核对', { exact: true }).waitFor()
        await flow.click()
        await expect(nodes).toHaveCount(2)
        await expect(nodes.first()).toContainText('测试未通过')
        await nodes.first().click()
        await expect(inspector).toContainText('测试未通过')
        await expect(nodes.first()).toBeFocused()
        await reviewFilter.click()
        await expect(nodes).toHaveCount(1)
        await tableMode.click()
        await expect(stepTable).toBeVisible()
        await page.waitForURL((url) => url.searchParams.get('status') === 'review')
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor({ state: 'hidden' })
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 1)
        await stepTable.getByText('测试未通过', { exact: true }).waitFor()
        await assertSelectedMenu('执行与证据')
        const filesButton = inspector.getByRole('button', { name: '完整回执', exact: true })
        await expect(inspector.getByRole('button', { name: /全部凭据/u })).toHaveCount(0)
        await stepTable.evaluate((node) => { node.dataset.qaSource = 'steps' })
        const sourceURL = page.url()
        await filesButton.click()
        await expect(batchPanel).toBeVisible()
        await expect(stepTable).toHaveAttribute('data-qa-source', 'steps')
        await expect(reviewFilter).toHaveAttribute('aria-pressed', 'true')
        assert.equal(await auditTabs.getAttribute('data-qa-original-tabs'), 'true', '报告页签切换保持同一节点')
        const resultHeading = batchPanel.getByRole('heading', { name: '执行结果', exact: true })
        await expect(resultHeading).toBeVisible()
        await expect(batchPanel.getByText(/本批未记录：.*页面补验/u)).toBeVisible()
        await expect(batchPanel.getByRole('table').getByText('出货执行已核对')).toBeVisible()
        await expect(batchPanel.getByRole('region', { name: '业务链定义核对' })).toHaveCount(0)
        await expect(batchPanel.locator('details, a[download], .anticon-download')).toHaveCount(0)
        await expect(batchPanel.getByText(/未记录 个必跑族/u)).toHaveCount(0)
        assert.doesNotMatch(await batchPanel.innerText(), /下载|report\.(?:html|md|json)/u)
        const receipt = batchPanel.getByRole('button', { name: '操作读回', exact: true })
        const readingURL = page.url()
        await receipt.click()
        const observation = page.getByRole('dialog', { name: '操作读回', exact: true })
        await expect(observation.getByRole('status')).toContainText('凭据不存在')
        missingFile = false
        await observation.getByRole('button', { name: '重新读取凭据' }).click()
        await expect(observation.getByText('fixture-readback', { exact: true })).toBeVisible()
        await expect(observation.getByText('0', { exact: true })).toBeVisible()
        await expect(observation.getByText('否', { exact: true })).toBeVisible()
        await observation.getByRole('searchbox').fill('请求编号')
        await expect(observation.getByText('0', { exact: true })).toHaveCount(0)
        await observation.press('Escape')
        await expect(receipt).toBeFocused()
        const screenshot = batchPanel.getByRole('button', { name: '执行截图' })
        await screenshot.click()
        const picture = page.getByRole('dialog', { name: '执行截图' })
        const image = picture.getByRole('img', { name: '执行截图' })
        await image.evaluate((node) => node.decode())
        const { width } = await image.boundingBox()
        await picture.getByRole('button', { name: '放大截图' }).click()
        await expect.poll(async () => (await image.boundingBox()).width).toBeGreaterThan(width)
        await picture.getByRole('button', { name: '适应宽度' }).click()
        await expect.poll(async () => (await image.boundingBox()).width).toBe(width)
        await picture.getByRole('button', { name: '关闭凭据' }).click()
        await expect(screenshot).toBeFocused()
        await batchPanel.getByRole('button', { name: '打印回执' }).click()
        const pdf = page.getByRole('dialog', { name: '打印回执' })
        if (await page.evaluate(() => navigator.pdfViewerEnabled === false)) {
          await expect(pdf.getByRole('status')).toContainText('未启用 PDF 阅读器')
        } else {
          await expect(pdf.locator('iframe')).toHaveAttribute('src', /^blob:.*#toolbar=0/u)
        }
        await pdf.press('Escape')
        await expect(batchPanel).toBeVisible()
        assert.deepEqual(readFiles, ['observation.json', 'observation.json', 'screen.png', 'print.pdf'].map((file) => [batch, file]))
        assert.deepEqual(downloads, [])
        assert.deepEqual(popups, [])
        assert.equal(page.url(), readingURL)
        await closeTestingDetails(page)
        await expect(filesButton).toBeFocused()
        assert.equal(page.url(), sourceURL)
        await expect(stepTable).toHaveAttribute('data-qa-source', 'steps')
        await expect(inspector).toContainText('测试未通过')
        await filesButton.click()
        await expect(resultHeading).toBeVisible()
        assert.equal(reportReads, readsBeforeTabs, '查看同批不同页签复用已读报告')
        await page.reload()
        await reportRoot.waitFor()
        await expect(resultHeading).toBeVisible()
        await page.goBack()
        await expect(batchPanel).toBeHidden()
        await expect(inspector).toBeVisible()
        await page.getByRole('button', { name: '待复验 1', exact: true, pressed: true }).waitFor()
        await page.goForward()
        await expect(resultHeading).toBeVisible()
        await page.goto(new URL(`/__dev/business-chain-audit?batch=${batch}&details=report`, page.url()).href)
        await batchPanel.getByText('模拟失败用于验证筛选', { exact: true }).waitFor()
        await batchPanel.getByText('a'.repeat(40), { exact: true }).waitFor()
        await batchPanel.getByRole('button', { name: '定义与覆盖' }).click()
        await expect(batchPanel.getByRole('region', { name: '业务链定义核对' }).getByRole('table').first()).toBeVisible()
        const batchMatrix = batchPanel.getByRole('table', { name: '链路与场景覆盖' })
        await assertNoNestedVerticalScroll(batchMatrix.getByRole('row').last(), '批次资料中的验收矩阵')
        await batchPanel.getByRole('heading', { name: '与当前业务链定义核对', exact: true }).waitFor()
        assert.equal(await page.getByRole('dialog', { name: '报告详情' }).count(), 0)
        await closeTestingDetails(page)
        await tableMode.click()
        await choosePurchase()
        await page.waitForURL((url) => url.searchParams.get('chain') === 'purchase_to_inventory')
        await stepSearch.fill('采购')
        await stepSearch.press('Enter')
        await page.waitForURL((url) => url.searchParams.get('q') === '采购')
        await expect(stepTable.locator('tbody > tr.ant-table-row')).toHaveCount(1)
        const reportURL = page.url()
        await chooseWorkspaceTool(page, '改动核对')
        await testingPageTabs(page, '改动核对').getByRole('tab', { name: '本次验证', exact: true, selected: true }).waitFor()
        assert((await domainTools(page)).some((tool) => tool.label === '执行与证据'))
        await page.goBack()
        await stepTable.waitFor()
        assert.equal(page.url(), reportURL, '浏览器返回保留报告批次和步骤范围')
        assert.equal(await page.locator('.erp-dev-chain-audit-header').getByRole('link', { name: '业务链路', exact: true }).count(), 0, '报告正文不重复导航入口')
        assert.equal(await stepSearch.inputValue(), '采购')
        assert.equal(await nav.getByRole('group', { name: '业务地图工作入口', exact: true }).count(), 1, '测试报告保留业务地图工作域入口')
        await chooseWorkspaceTool(page, '改动核对')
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
        await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').getByText(/10\/22/u).click()
        await steps.getByText('采购测试链', { exact: true }).first().waitFor()
        await page.goto(new URL(`/__dev/business-chain-audit?batch=${fullBatch}&chain=${fullChains[2].key}&step=${fullChains[2].steps[0].key}`, page.url()).href)
        const path = steps.getByRole('region', { name: '本批交接路径', exact: true })
        await path.waitFor()
        const neighbors = path.getByRole('group', { name: '本批相邻环节' }).getByRole('button')
        assert.equal(await neighbors.count(), fullChains[2].steps.length)
        assert.equal(await steps.getByRole('button', { name: '回放记录', exact: true }).count(), 0)
        await neighbors.nth(1).click()
        await page.waitForURL((url) => url.searchParams.get('step') === fullChains[2].steps[1].key)
        await path.getByText(`2. ${fullChains[2].steps[1].label}`, { exact: true }).waitFor()
        await expect(path.getByText('执行读回', { exact: true })).toBeVisible()
        await expect(path.getByText('事实边界', { exact: true })).toBeVisible()
        await expect(stepDrawer).toHaveCount(0)
        await commands.getByRole('button', { name: '查看同批步骤', exact: true }).click()
        await stepTable.waitFor()
        await page.goto(new URL(`/__dev/business-chain-audit?batch=${batch}&chain=purchase_to_inventory&step=missing`, page.url()).href)
        await page.getByText('所选批次没有这一步的执行记录；旧的合并步骤不能证明当前拆分后的交接。', { exact: true }).waitFor()
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 0)
        await page.getByRole('button', { name: '取消交接定位', exact: true }).click()
        await tableMode.click()
        await expect(page).toHaveURL((url) => !url.searchParams.has('step') && url.searchParams.get('layout') === 'table')
        await stepTable.getByText('1. 采购步骤', { exact: true }).waitFor()
        await clearChain()
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        await allHeading.waitFor()
        assert.equal(await reportRoot.getByRole('button', { name: /^(查看全部步骤|收起步骤)$/u }).count(), 0)
        await assertNoHorizontalOverflow(page, '常显步骤与批次恢复')
        await page.goto(new URL(`/__dev/business-chain-audit?batch=${batch}&chain=missing&layout=table&q=采购`, page.url()).href)
        await commands.getByText('本批未记录所选链路', { exact: true }).waitFor()
        await expect(steps.getByText('所选批次没有这条链路')).toBeVisible()
        await clearChain()
        await expect(stepSearch).toHaveValue('采购')
        await expect(stepTable.getByText('1. 采购步骤', { exact: true })).toBeVisible()
        await expect(stepTable.getByText('1. 出货步骤', { exact: true })).toHaveCount(0)

        batches = [{ ...readyBatch, id: fullBatch, chainKeys: fullChains.map(({ key }) => key) }]
        await page.setViewportSize({ width: 1024, height: 768 })
        await page.goto(new URL(`/__dev/business-chain-audit?batch=${fullBatch}`, page.url()).href)
        await steps.getByText('97 个步骤', { exact: true }).waitFor()
        const allResults = await steps.boundingBox()
        await expect(commands.getByRole('button', { name: /^实测链路：/u })).toBeVisible()
        await chooseChain('第 1 条样例链路 · 阻断 · 样例交接 1')
        await steps.getByText('10 个步骤', { exact: true }).waitFor()
        await stepTable.getByText('1. 样例交接 1', { exact: true }).waitFor()
        const focusedSteps = await steps.boundingBox()
        assert(Math.abs(focusedSteps.width - allResults.width) <= 1, '长批次筛选保留完整宽度')
        await flow.click()
        await expect(nodes).toHaveCount(10)
        await expect(steps.locator('.erp-dev-chain-audit__nodes > .anticon')).toHaveCount(9)
        await page.reload()
        await steps.getByText('10 个步骤', { exact: true }).waitFor()
        await expect(nodes).toHaveCount(10)
        const secondStep = nodes.nth(1)
        const stepTop = (await secondStep.boundingBox()).y
        await secondStep.click()
        await expect(secondStep).toBeFocused()
        const evidenceBox = await inspector.boundingBox()
        const selectedBox = await secondStep.boundingBox()
        assert(Math.abs(selectedBox.y - stepTop) <= 1, '选择环节不滚离当前阅读位置')
        assert(evidenceBox.x >= selectedBox.x + selectedBox.width && evidenceBox.y < page.viewportSize().height, '窄桌面在交接图右侧查证据')
        await expect(inspector).toContainText('样例交接 2')
        const selectedStepURL = page.url()
        const fileList = inspector.getByRole('region', { name: '凭据清单' })
        await expect(fileList.getByRole('heading', { name: '凭据 · 1' })).toBeVisible()
        await expect(fileList.getByRole('button', { name: '本批原始回执', exact: true })).toBeVisible()
        await expect(inspector.getByRole('button', { name: /全部凭据|返回所选环节/u })).toHaveCount(0)
        await filesButton.click()
        await expect(resultHeading).toBeVisible()
        await closeTestingDetails(page)
        await expect(filesButton).toBeFocused()
        assert.equal(page.url(), selectedStepURL, '关闭资料后保留所选环节')
        await expect.poll(async () => Math.abs((await secondStep.boundingBox()).y - stepTop), {
          message: '关闭批次资料后回到原来对照的环节位置',
        }).toBeLessThanOrEqual(1)
        await expect(nodes).toHaveCount(10)
        await expect(inspector).toContainText('样例交接 2')
        await expect(nodes.nth(1)).toHaveAttribute('aria-pressed', 'true')
        await expect(inspector.getByText('页面夹具', { exact: true })).toBeVisible()
        await expect(stepDrawer).toHaveCount(0)
        await assertNoHorizontalOverflow(page, '整批报告规模下的 1024px 链路步骤')
      }
      if (item.route === DEV_TESTING_ROUTE) {
        assert.equal(new URL(page.url()).searchParams.get('view'), 'matrix')
        await expect(root.locator('.erp-dev-page-header').getByRole('tab', { selected: true })).toHaveAccessibleName('六类验证矩阵')
        await expect(root.locator('.erp-dev-workspace-nav [aria-current="page"]')).toHaveText('用例与覆盖')
      }
      if (item.route === DEV_QUALITY_ROUTE) {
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
        await testingTree(page).getByRole('list', { name: '流程或专题', exact: true }).getByRole('button').first()
          .press('Enter')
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
        await withDevDocsFilters(page, async (panel) => {
          const searchScope = panel.getByRole('group', { name: '项目文档搜索方式', exact: true })
          for (const label of ['仅标题', '全文搜索']) {
            await searchScope.getByRole('button', { name: label, exact: true }).click()
            await searchScope.getByRole('button', { name: label, exact: true, pressed: true }).waitFor()
          }
        })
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
        await page.route((url) => url.pathname.endsWith(encodeURI('/docs/business/页面来源生成入口规则.md')) && !url.search, (route) => route.fulfill({
          contentType: 'text/plain; charset=utf-8',
          body: createDevDocsReadingFixture(keyword),
        }))
        // 从文档首页检索尚未打开的正文，避免沿用上一项的阅读位置。
        await page.goto(new URL(`${DEV_DOCS_ROUTE}?path=docs%2FREADME.md&focus=full`, page.url()).href)
        await page.locator('.erp-dev-docs-document').waitFor()
        await page.getByRole('textbox', { name: '搜索项目文档' }).fill(keyword)
        await page.getByRole('textbox', { name: '搜索项目文档' }).press('Enter')
        await page.locator('.erp-dev-docs-list__open').filter({ hasText: '页面来源生成入口规则' }).waitFor()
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
        await expect(root.locator('.erp-dev-page-header').getByRole('tablist')).toHaveCount(0)
        await expect(root.getByRole('button', { name: '新增变更' })).toBeEnabled()
        const rows = root.getByRole('region', { name: '变更记录列表' }).locator('tr[data-row-key]')
        await expect(rows).toHaveCount(1)
        await expect(root.getByRole('button', { name: /^(取消)?分栏$/u })).toHaveCount(0)
        const title = rows.first()
        await expect(title).toContainText('模拟变更')
        await expect(title.getByRole('button')).toHaveCount(0)
        const detail = root.getByRole('region', { name: '变更详情', exact: true })
        await expect(detail).toHaveCount(0)
        await title.press('Enter')
        await expect(detail).toBeVisible()
        await expect(page.getByRole('dialog', { name: '需求变更详情' })).toHaveCount(0)
        await expect(root.getByRole('checkbox')).toHaveCount(0)
        await expect(root.getByRole('group', { name: '当前记录操作' })).toHaveCount(0)
        await expect(root.getByRole('tab')).toHaveText(['详情', '影响关系', '决定版本', '交付追踪', '修改历史'])
        await expect(root.getByRole('button', { name: '追加决定', exact: true })).toBeEnabled()
        await expect(root.getByRole('button', { name: '修正记录', exact: true })).toBeEnabled()
        await expect(detail.getByRole('region', { name: '规则变化' })).toContainText('演示原交接记录。')
        await expect(detail).not.toContainText('未填写')
        const divider = root.getByRole('slider', { name: '调整记录详情宽度' })
        const initial = await divider.getAttribute('aria-valuenow')
        await divider.press('ArrowRight')
        await expect(divider).not.toHaveAttribute('aria-valuenow', initial)
        await divider.press('Enter')
        await expect(divider).toHaveAttribute('aria-valuenow', initial)
        const listBox = await rows.first().boundingBox()
        const detailBox = await detail.boundingBox()
        assert(listBox.x + listBox.width <= detailBox.x, '打开记录后左侧列表与右侧详情并排')
        await root.getByRole('button', { name: '关闭详情' }).click()
        await expect(detail).toHaveCount(0)
        await expect(title).toBeFocused()
        await expect(root.getByRole('columnheader', { name: '决定版本' })).toBeVisible()
        await page.setViewportSize({ width: 1024, height: 800 })
        await title.click()
        await expect(page.getByRole('dialog', { name: '需求变更详情' }).getByRole('region', { name: '变更详情' })).toBeVisible()
        await assertNoHorizontalOverflow(page)
      }
      if ([DEV_PRODUCT_ENGINEERING_ROUTE, DEV_DEVELOPMENT_RESOURCES_ROUTE].includes(item.route)) {
        const groups = page.locator('.erp-dev-workspace-nav__secondary')
        const actual = await groups.evaluateAll((sections) => sections.map((section) => ({
          label: section.getAttribute('aria-label'),
          links: [...section.querySelectorAll('a')].map((link) => [link.textContent.trim(), link.getAttribute('href'), link.getAttribute('aria-current')]),
        })))
        assert.deepEqual(actual, DEV_WORKSPACE_DOMAINS.map(({ label, tools }) => ({
          label: `${label}工作入口`,
          links: tools.map((tool) => [tool.label, tool.route + tool.search, tool.label === item.title ? 'page' : null]),
        })), '旧路由直达后五组工具完整且当前项唯一')
        if (item.route === DEV_PRODUCT_ENGINEERING_ROUTE) assert.equal(new URL(page.url()).searchParams.get('workspace'), 'handoffs')
        else assert.equal(new URL(page.url()).searchParams.get('architectureTab'), 'relationships')
      }
      if (item.route === DEV_DEVELOPMENT_RESOURCES_ROUTE) {
        await verifyProjectGraphDirectory(page, { assert, assertNoHorizontalOverflow })
      }
      if (item.route === DEV_INTEGRATION_ROUTE) {
        await verifyIntegrationWorkspace(page, { assert, assertNoHorizontalOverflow })
      }
      if (item.route === DEV_VISUALIZATION_ROUTE) {
        await page.getByRole('navigation', { name: '图形目录', exact: true }).waitFor()
        await page.getByRole('button', { name: '用途速查', exact: true }).click()
        const specificationButton = page.getByTitle('查看规范 · 节点上下游关系图', { exact: true })
        await specificationButton.waitFor()
        const directory = page.getByRole('table', { name: '正式控制台图形目录', exact: true })
        const questions = await directory.locator('th[scope="row"]').allTextContents()
        await specificationButton.press('Enter')
        const specification = page.getByRole('dialog')
        await specification.getByText('依据与查证', { exact: true }).click()
        await expect(specification.locator('a[href]')).toHaveCount(0)
        await specification.getByRole('button', { name: '关闭规范' }).click()
        await expect(specificationButton).toBeFocused()
        await page.getByRole('link', { name: '规则源文档', exact: true }).click()
        await page.waitForURL((url) => url.pathname === DEV_DOCS_ROUTE && url.hash === '#workbench-visualization-entries')
        const usage = page.getByRole('table').filter({ hasText: '采购到货交检的五元组契约' })
        await usage.waitFor()
        const sourceQuestions = await usage.locator('tbody tr > :first-child').allTextContents()
        assert.deepEqual(sourceQuestions.sort(), questions.sort())
        const link = usage.getByRole('link', { name: '采购到货交检的五元组契约', exact: true })
        await link.click()
        await page.locator('[data-selected-node] [data-chart="contract"]').waitFor()
        await page.goBack()
        await usage.waitFor()
        await chooseWorkspaceTool(page, '接口与数据')
        const toolViews = page.getByRole('tablist', { name: '接口与数据视图', exact: true })
        await toolViews.getByRole('tab', { name: '架构与数据', exact: true }).click()
        await chooseWorkbenchFilter(page, '链路图形', 'ERD 实体关系')
        await chooseWorkbenchFilter(page, '业务链路', '采购下单到入库应付')
        await expect(page.locator('[data-integration-chain="purchase_to_inventory"]')).toBeVisible()
        await page.getByRole('button', { name: '采购入库行，查看详情', exact: true }).press('Enter')
        await expect(page).toHaveURL((url) => url.searchParams.get('table') === 'purchase_receipt_items')
        const fields = page.getByRole('link', { name: '查看采购入库明细字段与约束', exact: true })
        assert.equal(await fields.getAttribute('target'), null)
        await fields.click()
        await page.waitForURL((url) => url.pathname === DEV_DOCS_ROUTE && url.hash === '#table-purchase-receipt-items')
        await page.locator('#table-purchase-receipt-items').waitFor({ state: 'attached' })
        await page.goBack()
        await page.getByRole('button', { name: '采购入库行，查看详情', exact: true, pressed: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('table'), 'purchase_receipt_items')
      }
      if (item.route === DEV_CUSTOMER_CONFIG_ROUTE) {
        const sections = page.getByRole('tablist', { name: '配置核对内容', exact: true })
        await sections.getByRole('tab', { name: '影响分析', selected: true }).waitFor()
        await sections.getByRole('tab', { name: '配置字段', exact: true }).click()
        await sections.getByRole('tab', { name: '配置字段', selected: true }).waitFor()
        await page.getByRole('table', { name: '配置字段及影响' }).waitFor()
        await sections.getByRole('tab', { name: '流程与策略', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('section') === 'flow')
        const policies = page.getByRole('region', { name: '本包的流程与策略' })
        await policies.getByRole('table', { name: '发布候选流程' }).waitFor()
        assert.doesNotMatch(await policies.innerText(), /已登记绑定|实现来自已登记部署包/u)
        await page.getByRole('tab', { name: '扩展与 SDK 边界', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('review') === 'extensions')
        await page.getByText('暂无扩展登记', { exact: true }).waitFor()
        await page.reload()
        await page.getByRole('tab', { name: '扩展与 SDK 边界', selected: true }).waitFor()
        await page.getByRole('tab', { name: '配置差异与影响', exact: true }).click()
        await sections.getByRole('tab', { name: '配置字段', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('section') === 'fields')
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
        await page.getByRole('button', { name: '查看明细：采购下单到入库应付', exact: true }).click()
        await page.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true }).waitFor()
        await page.goBack()
        await page.waitForFunction(() => document.querySelectorAll('.erp-chain-design__surface [data-design-edge]').length === 18)
        await assertNoHorizontalOverflow(page, '1440 控制台能力地图')
        await page.setViewportSize({ width: 1024, height: 768 })
        await assertNoHorizontalOverflow(page, '1024 控制台能力地图')
        const globalSearch = page.getByRole('button', { name: '打开全局搜索', exact: true })
        await globalSearch.click()
        await page.getByRole('searchbox', { name: '搜索控制台', exact: true }).fill('补换待收记录')
        await page.getByRole('region', { name: '节点与单据定义', exact: true }).getByRole('link', { name: '补换待收记录', exact: true }).click()
        await page.getByRole('heading', { name: /^建模清单/u }).waitFor()
        await expect(page.locator('[data-selected-node]')).toContainText('补换待收记录')
        const node = page.locator('[data-selected-node]')
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(node.locator('[data-chart="carrier"]')).toBeVisible()
        await verifyArchiveLinks(node)
        await expect(node.getByRole('link', { name: '在节点拓扑定位', exact: true })).toBeVisible()
        await assertNoHorizontalOverflow(page, '1024 建模目录')
        await page.goto(new URL('/__dev/integration?view=architecture&chain=purchase_to_inventory', page.url()).href)
        await page.getByRole('heading', { name: '采购、质量、库存与财务 · Ent Schema 关系', exact: true }).waitFor()
        await tab('ERD 实体关系').click()
        await page.getByRole('button', { name: '库存流水，查看详情', exact: true }).press('Enter')
        await page.getByRole('link', { name: '查看库存流水字段与约束', exact: true }).waitFor()
        await page.getByRole('button', { name: '关闭图中详情', exact: true }).click()
        await tab('数据血缘').click()
        await page.getByRole('button', { name: '采购单与采购行，查看详情', exact: true }).press('Enter')
        const handoff = page.getByRole('region', { name: '办理与交接', exact: true })
        await expect(handoff).toContainText('采购订单')
        await expect(handoff).toContainText('采购下单到入库应付')
        await expect(handoff.locator('a,button')).toHaveCount(0)
        await page.goto(new URL('/__dev/project-skills', page.url()).href)
        const engineeringViews = page.locator('.erp-dev-page-header').getByRole('tablist', { name: 'Agent 规范与约束视图' })
        await engineeringViews.waitFor()
        await expect(engineeringViews.getByRole('tab')).toHaveText(['项目 Skill', '项目规则', 'Agent 分工', 'CLI 与门禁映射'])
        await page.goto(new URL('/__dev/visualization', page.url()).href)
        await tab('图例与交互').click()
        await page.waitForURL((url) => url.pathname === '/__dev/visualization' && url.searchParams.get('view') === 'semantics')
        const examples = page.getByRole('region', { name: '连线规则', exact: true }).locator('svg.erp-rule-example')
        const openExamples = page.getByRole('button', { name: /^在查看器中打开/u })
        await expect(page.getByRole('radio', { name: 'BPMN 流程', exact: true })).toBeChecked()
        await expect(examples).toHaveCount(6)
        await expect(openExamples).toHaveCount(6)
        await page.getByRole('radio', { name: '血缘与关联', exact: true }).locator('..').click()
        await expect(examples).toHaveCount(3)
        await expect(openExamples).toHaveCount(3)
        await page.goto(new URL(DEV_TASK_HANDLING_ROUTE, page.url()).href)
        await tab('岗位职责').click()
        await page.getByRole('table', { name: '岗位与办理事项', exact: true }).waitFor()
        assert.equal(await page.getByRole('dialog', { name: /岗位职责/u }).count(), 0)
        await page.getByText('职责图', { exact: true }).click()
        await page.getByRole('heading', { name: '岗位职责图', exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, '1024 控制台正文视图')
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
          await expect(switches.getByRole('tab', { selected: true })).toHaveAccessibleName(name)
          await expect(page.getByLabel('业务地图视图', { exact: true })).toHaveCount(1)
          await expect(flowHeader.getByText('按单核对')).toHaveCount(0)
          assert(await strip.evaluate((node) => node.isConnected), '切换地图保留同一个切换栏')
          await expect(flowHeader.locator('.erp-dev-workspace-search')).toBeVisible()
          await expect.poll(() => flowHeader.evaluate((header) => {
            const center = (el) => el ? el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2 : NaN
            const y = center(header.querySelector('h1'))
            return ['[aria-label="业务地图视图"]', '.erp-dev-workspace-search'].every((selector) =>
              Math.abs(center(header.querySelector(selector)) - y) <= 1)
          }), { message: `${name}的标题、切换栏和全局搜索同一行` }).toBe(true)
          await assertNoHorizontalOverflow(page, name)
        }
        await verifyMapHeader('L0 订单履约全景')
        const closeFormula = async (panel) => {
          await panel.getByRole('button', { name: '已钉住 · 关闭', exact: true }).click()
          await expect(panel).toHaveCount(0)
        }
        const inspectFormula = async (topic) => {
          const badge = page.locator(`[data-workbench-area="operations"] button[data-model-topic="${topic}"]`)
          await expect(badge).toBeVisible()
          await expect(page.locator('[data-formula-topic]')).toHaveCount(0)
          if (topic === 'handoff') {
            await badge.click()
            const panel = page.locator('.erp-formula-ref__card:visible')
            await expect(panel).toContainText('产出')
            await expect(panel).toContainText('五问切分律')
            await expect(panel).not.toContainText('来料检验')
            await closeFormula(panel)
          }
        }
        await expect(switches.getByRole('tab')).toHaveCount(4)
        const original = page.url()
        const badge = page.locator('[data-workbench-area="operations"] button[data-model-topic="atlas"]')
        await badge.hover()
        const card = page.locator('.erp-formula-ref__card:visible')
        await expect(card).toContainText('ERP = ⋃ Chain(1..11)')
        await expect(card).toContainText('L0 → L1 → L2')
        await card.hover()
        await expect(badge).toHaveAttribute('aria-pressed', 'false')
        await badge.press('Enter')
        await page.mouse.move(0, 0)
        await expect(card.getByRole('button', { name: '已钉住 · 关闭' })).toBeVisible()
        await expect.poll(() => card.evaluate((element) => {
          const bounds = element.getBoundingClientRect()
          return bounds.left >= 0 && bounds.right <= innerWidth
        })).toBe(true)
        await closeFormula(card)
        await badge.press('Space')
        await expect(badge).toHaveAttribute('aria-pressed', 'true')
        await badge.click()
        await expect(badge).toHaveAttribute('aria-expanded', 'false')
        await expect(page).toHaveURL(original)
        await inspectFormula('atlas')
        const atlas = page.locator('[data-fulfillment-chain]')
        await expect(atlas.locator('[data-graph-node]')).toHaveCount(17)
        await page.getByRole('button', { name: /^参与岗位/u }).click()
        await page.getByRole('dialog', { name: '选择参与岗位' }).getByText('品质', { exact: true }).click()
        await expect(atlas.locator('[data-chain-stage="incoming_quality"]')).toHaveAttribute('data-role-match', 'true')
        await expect(atlas.locator('[data-chain-stage="sales_order"]')).not.toHaveAttribute('data-role-match', 'true')
        await atlas.locator('[data-graph-node="handwork_execute"]').click()
        await expect(page.locator('[data-stage-normal="handwork_execute"]')).toBeVisible()
        await switches.getByRole('tab', { name: /^L1 业务链与推演/u }).click()
        await expect(page).toHaveURL(/scene=production_to_inventory/u)
        await verifyMapHeader('L1 业务链与推演 (11 链)')
        await expect(flowHeader).not.toContainText('编排公式')
        await inspectFormula('handoff')
        await expect(page.getByText('核对齐套', { exact: true }).first()).toBeVisible()
        await page.goBack()
        await switches.getByRole('tab', { name: /^L2 节点契约字典/u }).click()
        await verifyMapHeader('L2 节点契约字典 (285)')
        await expect(page.locator('[data-selected-node]')).toHaveAttribute('data-selected-node', 'step:purchase_accepted:posts_fact:purchase_lot')
        await expect(page.getByRole('group', { name: '链路探索工具' })).toHaveCount(0)
        await expect(page.getByText('按单核对', { exact: true })).toHaveCount(0)
        await switches.getByRole('tab', { name: /^L1 业务链/u }).click()
        await verifyMapHeader('L1 业务链与推演 (11 链)')
        await selectModelTool(page, '阶段路线')
        await page.locator('.erp-scene__stage[data-stage="release"]').click()
        await expect(page.getByRole('region', { name: '当前环节' })).toContainText('发布生产订单')
        await expect(page.getByRole('group', { name: '场景探索工具', exact: true })).toBeVisible()
        await verifyMapHeader('L1 业务链与推演 (11 链)')
        await expect(flowHeader.getByRole('button', { name: '节点目录', exact: true })).toHaveCount(0)
        await selectModelTool(page, '节点拓扑')
        await expect(page.getByRole('group', { name: '链路探索工具', exact: true }).getByRole('button', { name: '节点目录', exact: true })).toHaveCount(0)
        await verifyMapHeader('L1 业务链与推演 (11 链)')
        await expect(page.getByRole('link', { name: '按单核对', exact: true })).toHaveCount(0)
        await expect(page.getByRole('button', { name: '流程范围：生产执行、成品入库与包装', exact: true })).toBeVisible()
        await chooseChainScope(page, '业务全流程地图')
        await page.getByRole('button', { name: '查看明细：采购下单到入库应付', exact: true }).click()
        await expect(page.getByRole('group', { name: '链路探索工具' })).toBeVisible()
        await expect(page.getByText('按单核对', { exact: true })).toHaveCount(0)
        await expect(switches.getByRole('tab', { name: 'L1 业务链与推演 (11 链)', exact: true })).toHaveAttribute('aria-selected', 'true')
        await switches.getByRole('tab', { name: '版本对比', exact: true }).click()
        await inspectFormula('versions')
        await page.goto(new URL('/__dev/flow-explorer', page.url()).href)
        const fulfillmentTab = page.getByRole('tab', { name: 'L0 订单履约全景', exact: true })
        await expect(fulfillmentTab).toHaveAttribute('aria-selected', 'true')
        const observatoryHeader = await verifyHeader('建模工作台')
        const globalSearch = observatoryHeader.locator('.erp-dev-workspace-search')
        const controls = page.locator('[data-workbench-area="operations"]')
        await expect(controls.getByRole('button', { name: '导出', exact: true })).toHaveCount(0)
        await expect(controls.getByRole('tab')).toHaveText(['17 环节履约总图', '11 链跨链交接'])
        for (const width of [1440, 1280, 640]) {
          await page.setViewportSize({ width, height: 900 })
          await assertNoHorizontalOverflow(page, '订单履约')
          if (width >= 1280) {
            const boxes = await Promise.all([controls.getByRole('tablist'), controls.getByRole('button', { name: /^参与岗位/u }), controls.locator('button[data-model-topic="atlas"]')].map((item) => item.boundingBox()))
            const centers = boxes.map((box) => box.y + box.height / 2)
            const offset = width === 1440 ? 0 : 44
            assert(Math.abs(centers[1] - centers[0] - offset) <= 2 && Math.abs(centers[2] - centers[1]) <= 2, '履约页签、筛选与公式按操作区宽度对齐')
            await expect(controls).toHaveCSS('height', `${44 + offset}px`)
          }
        }
        const globalSearchTrigger = globalSearch.getByRole('button', { name: '打开全局搜索', exact: true })
        await globalSearchTrigger.click()
        const globalSearchDrawer = page.getByRole('dialog', { name: '全局搜索', exact: true })
        await expect(globalSearchDrawer).toBeVisible()
        await globalSearchDrawer.getByRole('button', { name: /^(?:关闭|Close)$/u }).click()
        await expect(globalSearchDrawer).toBeHidden()
        await expect(page.getByRole('tab', { name: '财务记录', exact: true })).toHaveCount(0)
        await page.setViewportSize({ width: 1440, height: 900 })
        for (const label of ['11 链跨链交接', '17 环节履约总图']) {
          await selectModelTool(page, label)
          await expect(fulfillmentTab).toHaveAttribute('aria-selected', 'true')
          await expect(sidebar.locator('[aria-current="page"]')).toHaveText('建模工作台')
          await expect(page.locator('[data-workbench-area="operations"] [role="tablist"]')).toHaveCount(1)
          assert.equal(new URL(page.url()).pathname, '/__dev/flow-explorer')
          assert.equal(new URL(page.url()).searchParams.get('workspace') || 'atlas', label === '11 链跨链交接' ? 'handoffs' : 'atlas')
        }
        await chooseWorkspaceTool(page, '需求变更')
        await verifyHeader('需求变更')
        await chooseWorkspaceTool(page, '规则与事实')
        const rulesHeader = await verifyHeader('规则与事实')
        await expect(rulesHeader.getByRole('group', { name: '规则视图工具' })).toHaveCount(0)
        await expect(page.locator('#dev-flow-state-select')).toBeVisible()
        await expect(page.getByRole('button', { name: '搜索定义', exact: true, includeHidden: true })).toHaveCount(0)
        await expect(page.getByRole('button', { name: '导出', exact: true, includeHidden: true })).toHaveCount(0)
        await chooseWorkspaceTool(page, '岗位与任务')
        await verifyHeader('岗位与任务')
        const roles = page.getByRole('tablist', { name: '岗位与任务视图', exact: true })
        await roles.getByRole('tab', { name: '通用办理规则', exact: true }).click()
        await expect(page.getByRole('tab', { name: '任务数量守恒', exact: true })).toHaveAttribute('aria-selected', 'true')
        const taskFormulas = page.getByRole('button', { name: '守恒公式', exact: true })
        await taskFormulas.click()
        const choices = card.getByRole('radiogroup', { name: '切换公式图解' })
        await expect(choices.getByRole('radio')).toHaveCount(4)
        for (const code of ['W01', 'W02', 'W03', 'W04']) {
          await choices.getByText(code, { exact: true }).click()
          await expect(card.locator('svg.erp-formula-mini-svg')).toHaveCount(1)
          await expect(card.locator('[data-ref-code]')).toHaveAttribute('data-ref-code', code)
          await expect(card.getByRole('img')).toContainText('算例示意')
          await expect(taskFormulas).toHaveAttribute('aria-pressed', 'true')
        }
        await expect(card).not.toContainText(/库存可用量|动作契约/u)
        await expect(card.getByRole('link')).toHaveCount(0)
        await closeFormula(card)
        await page.getByRole('tab', { name: '协作与填写要求', exact: true }).click()
        await page.getByRole('region', { name: '必填与选填', exact: true }).waitFor()
        await expect(taskFormulas).toHaveCount(0)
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
        await chooseWorkspaceTool(page, '用例与覆盖')
        await page.getByRole('tab', { name: '测试指引', exact: true }).click()
        await page.getByRole('heading', { name: '用例与覆盖', exact: true, level: 1 }).waitFor()
        await chooseWorkspaceTool(page, '交付核对')
        const delivery = page.getByRole('tablist', { name: '交付核对视图', exact: true })
        await delivery.getByRole('tab', { name: '环境核验', exact: true }).click()
        const environmentHeader = page.locator('.erp-dev-page-header').filter({ has: page.getByRole('heading', { level: 1, name: '交付核对', exact: true }) })
        await environmentHeader.getByRole('tablist', { name: '交付核对视图', exact: true }).getByRole('tab', { name: '环境核验', exact: true }).and(page.locator('[aria-current="page"]')).waitFor()
        assert.equal(await page.getByRole('tablist', { name: 'CI 与服务器视图', exact: true }).count(), 0)
        assert.equal(await delivery.count(), 1)
        await page.getByRole('main').getByRole('table', { name: '目标服务器验证结果', exact: true }).waitFor()
        assert.equal(await sidebar.getByRole('link', { name: '交付核对', exact: true }).getAttribute('aria-current'), 'page')
        assert.equal(new URL(page.url()).searchParams.get('view'), 'environments')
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
    createSourceCasesScenario({ assert, assertNoHorizontalOverflow }),
    createQualityMenuNavigationScenario({ assert, assertNoHorizontalOverflow }),
    createTestingReportLayoutScenario({ assert, assertNoHorizontalOverflow, outputDir }),
  ]
}

function createSourceCasesScenario({ assert, assertNoHorizontalOverflow }) {
  return {
    name: 'dev-testing-source-cases',
    path: `${DEV_TESTING_ROUTE}?view=source-cases&sourceChain=sales_to_production`,
    viewport: { width: 1920, height: 960 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      await installTestingFixtures(page)
      await page.route('**/__dev/api/qa/business-chain-audit', (route) => route.fulfill({ json: { batches: [] } }))
    },
    verify: async (page) => {
      const pathGraph = page.locator('[aria-label="业务链验收步骤"] [data-mermaid-status="rendered"]')
      await pathGraph.waitFor()
      const inspector = page.getByRole('region', { name: '当前验收环节' })
      const pathView = page.locator('[data-workbench-area="operations"]').getByLabel('链路用例视图', { exact: true })
      const steps = page.getByRole('table', { name: '验收环节明细' })
      const showChain = page.getByRole('checkbox', { name: /显示全链路/u })
      const auditLink = inspector.getByRole('link', { name: /查验收记录|查本批实测/u })
      await expect(page.getByText(/全部登记环节/u)).toHaveCount(0)
      await expect(steps).toHaveCount(0)
      await page.getByRole('button', { name: '查看条件：完成工程资料并启用 BOM', exact: true }).click()
      await expect(inspector).toContainText('完成工程资料并启用 BOM')
      await pathView.getByText('环节明细', { exact: true }).click()
      await expect(steps.getByRole('rowheader')).toHaveCount(9)
      await expect(steps.getByRole('link')).toHaveCount(0)
      assert(await steps.evaluate((table) => table.scrollWidth <= table.parentElement.clientWidth + 1), '环节列适应当前阅读宽度')
      await expect(pathGraph).toHaveCount(0)
      const prepare = steps.getByRole('row', { name: /完成工程资料并启用 BOM/u })
      await expect(prepare).toHaveAttribute('aria-selected', 'true')
      await steps.getByRole('row', { name: /启动受理并提交订单/u }).press('Space')
      await expect(inspector).toContainText('启动受理并提交订单')
      await prepare.press('Enter')
      await expect(inspector).toContainText('完成工程资料并启用 BOM')
      await pathView.getByText('流程图', { exact: true }).click()
      await pathGraph.waitFor()
      await expect(inspector).toContainText('完成工程资料并启用 BOM')
      await pathView.getByText('环节明细', { exact: true }).click()
      await expect(prepare).toHaveAttribute('aria-selected', 'true')
      await chooseWorkbenchFilter(page, '验收场景', /无权限/u)
      await expect(steps.getByRole('rowheader')).toHaveCount(1)
      await expect(auditLink).toHaveAttribute('href', /scenario=unauthorized/u)
      await showChain.click()
      await expect(showChain).toBeChecked()
      await expect(steps.getByRole('rowheader')).toHaveCount(10)
      await expect(steps.getByText('场景外', { exact: true })).toHaveCount(9)
      await steps.getByRole('row', { name: /审批拒绝后结束本次办理/u }).click()
      await expect(inspector).toContainText('审批拒绝后结束本次办理')
      await expect(auditLink).not.toHaveAttribute('href', /scenario=/u)
      await page.reload()
      await expect(inspector).toContainText('审批拒绝后结束本次办理')
      await showChain.click()
      await expect(showChain).not.toBeChecked()
      await expect(steps.getByRole('rowheader')).toHaveCount(1)
      await expect(inspector).toContainText('启动受理并提交订单')
      await showChain.click()
      await expect(showChain).toBeChecked()
      await chooseWorkbenchFilter(page, '验收场景', /正常主路径/u)
      await expect(showChain).not.toBeChecked()
      await expect(steps.getByRole('rowheader')).toHaveCount(9)
      const originalViewport = page.viewportSize()
      await page.setViewportSize({ width: 390, height: 844 })
      await steps.getByRole('row', { name: /PMC 建单/u }).click()
      await expect(inspector).toContainText('PMC 建单')
      await expect(inspector).toBeInViewport({ ratio: 0.99 })
      assert(await steps.evaluate((table) => table.scrollWidth <= table.parentElement.clientWidth + 1), '窄屏无须横滚查看关联规则')
      await page.setViewportSize(originalViewport)
      await pathView.getByText('流程图', { exact: true }).click()
      await pathGraph.waitFor()
      await expect(inspector).toContainText('PMC 建单')
      await assertNoHorizontalOverflow(page, '链路用例')
    },
  }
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
      const top = (title) => page.getByRole('tablist', { name: `${title}视图`, exact: true })
      const sub = (title) => page.getByRole('tablist', { name: title, exact: true })
      const choose = (tabs, name) => tabs.getByRole('tab', { name, exact: true }).click()
      const selected = (tabs, name) => tabs.getByRole('tab', { name, exact: true, selected: true }).waitFor()
      const switchTool = (title) => chooseWorkspaceTool(page, title)
      const openCoverage = async (label) => {
        await switchTool('用例与覆盖')
        await verify('用例与覆盖', '六类验证矩阵')
        await page.getByRole('tab', { name: label, exact: true }).click()
        await expect(page.getByRole('dialog', { name: '用例与覆盖' })).toHaveCount(0)
      }
      const verify = async (title, view) => {
        await page.getByRole('heading', { name: title, exact: true, level: 1 }).waitFor()
        await selected(top(title), view)
        await page.waitForFunction((label) => document.title.startsWith(`${label} · `), title)
        assert.deepEqual(await menu.locator('[aria-current="page"]').allTextContents(), [title])
        assert.equal(await top(title).getByRole('tab', { selected: true }).count(), 1)
      }
      await verify('改动核对', '本次验证')
      assert.deepEqual((await domainTools(page)).map((tool) => tool.label), ['用例与覆盖', '改动核对', '执行与证据', '质量门禁'])
      assert.deepEqual(await top('改动核对').getByRole('tab').allTextContents(), ['本次验证', '规则一致性', '风险与缺口', '门禁证据'])
      const results = page.getByRole('table', { name: '最近验证结果', exact: true })
      const graph = page.getByRole('group', { name: '验证路径', exact: true })
      await graph.locator('button[data-station]').first().waitFor()
      const pathDiagram = page.locator('.erp-workbench-check-graph')
      await expect(pathDiagram.locator('[data-diagram-notation="flowchart"]')).toBeVisible()
      await expect(pathDiagram).toContainText('流程连接')
      await expect(pathDiagram).toContainText('核对路径')
      assert.equal(await graph.locator('button[data-station]').count(), 5)
      assert.equal(await graph.locator('g[data-graph-edge]').count(), 4)
      assert.equal(await results.count(), 0)
      assert.equal(await graph.locator('[data-station="ci"]').count(), 0)
      const overview = page.getByRole('region', { name: '最近验证结果', exact: true })
      await graph.locator('[data-station="business"]').click()
      const coverageReport = overview.getByRole('link', { name: '查看场景', exact: true })
      await coverageReport.waitFor()
      assert.equal(await coverageReport.getAttribute('aria-haspopup'), null)
      assert.equal(await overview.getByRole('button', { name: '查看详情', exact: true }).count(), 0)
      const reportSource = page.url()
      await coverageReport.click()
      await verify('用例与覆盖', '业务覆盖')
      assert.equal(await page.locator('.erp-dev-reference').count(), 0)
      await page.goBack()
      await page.waitForURL(reportSource)
      await coverageReport.and(page.locator(':focus')).waitFor()
      await graph.locator('[data-station="business"][aria-pressed="true"]').waitFor()
      await graph.locator('[data-station="risk"]').click()
      await graph.locator('[data-station="risk"][aria-pressed="true"]').waitFor()
      assert.equal(await overview.getByRole('link', { name: '风险与缺口' }).count(), 0)
      await page.getByRole('link', { name: 'GitLab 流水线', exact: true }).waitFor()
      await page.getByText('明细表', { exact: true }).click()
      await results.waitFor()
      assert.deepEqual(await results.getByRole('rowheader').allTextContents(), ['改动风险', '链路实测', '业务覆盖', '代码覆盖'])
      await page.getByRole('button', { name: '整理复验任务', exact: true }).click()
      const draft = page.getByRole('dialog', { name: '复验任务草稿', exact: true })
      await draft.getByText(/只整理复验方案/u).waitFor()
      await draft.locator('.app-panel-close').click()
      await draft.waitFor({ state: 'hidden' })
      const bounds = await results.boundingBox()
      assert(bounds.y + bounds.height <= page.viewportSize().height, '最近结果全表在首屏内')
      assert.equal(await page.getByRole('table', { name: '链路与场景覆盖' }).count(), 0)
      await expect(page.getByRole('navigation', { name: '验证明细' })).toHaveCount(0)
      await openCoverage('验收要求')
      await verify('用例与覆盖', '验收要求')
      const scenarioSummary = page.getByLabel('链路与场景摘要', { exact: true })
      await scenarioSummary.getByText('暂无依据', { exact: true }).waitFor()
      const scenarioTable = page.getByRole('table', { name: '链路与场景覆盖', exact: true })
      await scenarioTable.getByText('未采集', { exact: true }).first().waitFor()
      const scenarioCell = scenarioTable.getByRole('button', { name: '查看 销售受理到生产准备 正常主路径', exact: true })
      await scenarioCell.click()
      const scenarioDetail = page.getByRole('dialog', { name: '链路场景与执行依据', exact: true })
      await scenarioDetail.getByText('正常主路径', { exact: true }).waitFor()
      await expect(scenarioDetail.locator('a[href]')).toHaveCount(0)
      await expect(scenarioDetail).toContainText('执行读回')
      await scenarioDetail.getByRole('button', { name: '关闭', exact: true }).click()
      await scenarioDetail.waitFor({ state: 'hidden' })
      await expect(scenarioCell).toBeFocused()
      await openCoverage('测试指引')
      await verify('用例与覆盖', '测试指引')
      await selected(sub('测试指引内容'), '全项目测试流程')

      await openCoverage('业务用例')
      await verify('用例与覆盖', '业务用例')
      const coverage = top('用例与覆盖')
      assert.deepEqual(await coverage.getByRole('tab').allTextContents(), ['六类验证矩阵', '缺口与漂移', '业务用例', '业务覆盖', '代码覆盖', '验收要求', '测试指引'])
      await page.getByLabel('业务用例索引', { exact: true }).waitFor()
      const distribution = page.getByRole('region', { name: '业务用例验证分布' })
      await distribution.waitFor()
      await expect(distribution.getByRole('heading', { name: '业务用例验证分布' })).toBeVisible()
      await expect(distribution.locator('[data-diagram-notation="distribution"]')).toHaveText('环形图与堆叠条形图')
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
      await expect(page.getByRole('link', { name: '逐链验收矩阵', exact: true })).toHaveCount(0)
      await choose(coverage, '验收要求')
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
      await chooseWorkbenchFilter(page, '验收场景', /重复提交/u)
      await page.waitForURL((url) => url.searchParams.get('sourceScenario') === 'idempotency')
      await pathGraph.waitFor()
      const caseReference = inspector.getByRole('link', { name: '查验收记录', exact: true }).or(inspector.getByRole('link', { name: '查本批实测', exact: true }))
      const chainLocation = page.url()
      await caseReference.click()
      await page.waitForURL((url) => url.pathname === '/__dev/business-chain-audit')
      await page.getByRole('region', { name: '本批执行', exact: true }).waitFor()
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
      const caseGroups = technical.locator('.erp-dev-case-group')
      await expect(caseGroups).toHaveCount(8)
      await assertNoNestedVerticalScroll(caseGroups.first(), '具名用例')
      await caseGroups.first().getByRole('heading').hover()
      await page.mouse.wheel(0, 360)
      const caseTop = () => technical.locator('.app-panel-body').evaluate((node) => node.scrollTop)
      await expect.poll(caseTop).toBeGreaterThan(0)
      await technical.getByRole('button', { name: '下一页', exact: true }).click()
      await expect(technical.locator('.app-pagination')).toContainText('第 9-16 条')
      await expect.poll(caseTop).toBe(0)
      await assertInViewport(caseGroups.first().getByRole('heading'), '翻页后的首组用例')
      const caseName = 'TestSalesOrderProcessDomainCommandSubmitBindsUsecase'
      await caseSearch.fill(caseName)
      await caseSearch.press('Enter')
      await page.waitForURL((url) => url.searchParams.get('caseQuery') === caseName)
      const group = technical.locator('section.erp-dev-case-group').filter({ has: page.getByText(caseName, { exact: true }) })
      await expect(group.locator('h3')).toContainText('销售提交、受理与拒绝')
      await expect(group.getByText(caseName, { exact: true })).toBeVisible()
      await expect(group).toContainText('Go 后端单元与合同')
      await expect(group.locator('p').last()).not.toBeEmpty()
      await expect(technical.locator('a[href]')).toHaveCount(0)
      await expect(technical).not.toContainText(/sales_order_test\.go|用例来源|文件与用例/u)
      await expect(technical.locator('[data-source-reference], .ant-typography-copy')).toHaveCount(0)
      await technical.getByLabel('规则与用例分类', { exact: true }).getByText('业务规则', { exact: true }).click()
      await technical.getByRole('heading', { name: '业务规则与预期要求', exact: true }).waitFor()
      await expect(technical.getByRole('columnheader')).toHaveText(['业务规则', '预期要求'])
      await expect(technical.locator('a[href]')).toHaveCount(0)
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
      await expect(top('执行与证据').getByRole('tab')).toHaveCount(4)
      const primary = await top('执行与证据').boundingBox()
      const secondary = await page.getByRole('region', { name: '本批执行', exact: true }).boundingBox()
      const reread = await page.getByRole('button', { name: '重读链路实测', exact: true }).boundingBox()
      const globalSearchBox = await page.getByRole('button', { name: '打开全局搜索' }).boundingBox()
      assert(primary.y + primary.height <= secondary.y && Math.abs(globalSearchBox.y - reread.y) < 1 && reread.y < secondary.y, '窄桌面重读与全局搜索同排，报告另起一行')
      await assertNoHorizontalOverflow(page, '执行与证据页头')
      for (const label of ['完整回归', '性能与对账']) {
        await choose(top('执行与证据'), label)
        await verify('执行与证据', label)
      }
      const lookup = top('执行与证据').getByRole('tab', { name: '执行记录', exact: true })
      await lookup.click()
      await verify('执行与证据', '执行记录')
      await expect(page.locator('[data-workbench-area="operations"] [aria-label="记录类别"]')).toBeVisible()
      await expect(page.locator('[data-workbench-area="operations"] h2')).toHaveCount(0)
      await page.getByText('数据准备', { exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('section') === 'preparations')
      await page.getByText('测试批次', { exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('section') === 'batches')
      await page.goBack()
      await expect(page).toHaveURL((url) => url.searchParams.get('section') === 'preparations')
      await page.getByRole('button', { name: '返回报告' }).click()
      await verify('执行与证据', '性能与对账')
      await openCoverage('验收要求')
      await page.getByRole('tab', { name: '样本覆盖', exact: true }).click()
      await verify('用例与覆盖', '验收要求')
      await page.getByText(/^准备阶段清单/u).waitFor()
      await page.getByRole('region', { name: '业务步骤分支图画布' }).waitFor()
      await page.getByRole('region', { name: '步骤核对', exact: true }).waitFor()
      await page.goBack()
      await page.getByRole('tab', { name: '运行与验收', exact: true, selected: true }).waitFor()

      await switchTool('执行与证据')
      await lookup.click()
      await page.getByText('诊断', { exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('section') === 'diagnostics')
      await switchTool('改动核对')
      await choose(top('改动核对'), '门禁证据')
      await verify('改动核对', '门禁证据')
      const checks = sub('门禁证据分类')
      await selected(checks, '本地检查')
      assert.deepEqual(await checks.getByRole('tab').allTextContents(), ['本地检查', 'Git 收口检查'])
      await choose(checks, 'Git 收口检查')
      await selected(checks, 'Git 收口检查')
      await switchTool('质量门禁')
      await verify('质量门禁', '门禁规则')
      await page.getByRole('tab', { name: '门禁目录', selected: true }).waitFor()
      await page.getByRole('heading', { name: '质量门禁', level: 1 }).waitFor()
      await expect(top('质量门禁').getByRole('tab')).toHaveText(['门禁规则', '同源真源核对', 'CI 与原型门禁'])
      await selected(top('质量门禁'), '门禁规则')
      await choose(sub('门禁规则内容'), '执行流程')
      await page.reload()
      await page.getByRole('heading', { name: '质量门禁', level: 1 }).waitFor()
      await expect(top('质量门禁').getByRole('tab')).toHaveText(['门禁规则', '同源真源核对', 'CI 与原型门禁'])
      await selected(top('质量门禁'), '门禁规则')
      await selected(sub('门禁规则内容'), '执行流程')
      await page.getByRole('link', { name: '发布门禁', exact: true }).waitFor()
      await assertNoHorizontalOverflow(page, '门禁规则')

      await page.setViewportSize({ width: 1280, height: 720 })
      await switchTool('改动核对')
      await verify('改动核对', '本次验证')
      await page.getByText('明细表', { exact: true }).click()
      assert.equal(await results.getByText('仅提交通过', { exact: true }).count(), 0)
      await results.getByText('暂无实测报告', { exact: true }).waitFor()
      await results.getByText('正在核对', { exact: true }).waitFor({ state: 'hidden' })
      await expect(page.getByRole('navigation', { name: '验证明细', exact: true })).toHaveCount(0)
      const bottom = await results.boundingBox()
      assert(bottom.y + bottom.height <= page.viewportSize().height, '返回概览后四项结果均在首屏')
      await assertNoHorizontalOverflow(page, '验证概览首屏')
    },
  }
}

function createTestingReportLayoutScenario({ assert, assertNoHorizontalOverflow, outputDir }) {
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
      domains: [{ key: 'fact-finance', label: 'Fact / Finance', status: 'failed', total: 10, executed: 10, passed: 9, failed: 1, scenarios }],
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
    deviceScaleFactor: 2,
    path: '/__dev/testing?view=coverage',
    viewport: { width: 1280, height: 720 },
    beforeNavigate: async (page) => {
      await page.route('**/__dev/api/qa/business-chain-audit', (route) => route.fulfill({ json: { batches: [] } }))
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
        kind: 'plush.integration-evidence',
        current: false,
        scenarios: [],
        ruleTests: [],
        run: { status: 'passed', finishedAt: '2026-10-22T04:15:00Z', receipt: 'output/dev-workbench/database/ci-testing-density.json', cleanupComplete: true },
      } }))
    },
    verify: async (page) => {
      const coverage = page.locator('.erp-dev-testing-coverage-view')
      const evidenceCatalog = testingPageTabs(page, '用例与覆盖')
      const evidenceContent = page.getByRole('tablist', { name: '本地覆盖报告内容', exact: true })
      const source = page.getByRole('button', { name: /^覆盖报告来源：/u })
      const reload = () => page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '重读报告', exact: true }).click()
      const snapshotSelected = () => expect(source).toHaveAccessibleName('覆盖报告来源：历史隔离验证')
      await coverage.getByText('报告与当前仓库指纹匹配', { exact: true }).waitFor()
      await page.getByLabel('执行与报告来源').getByText('报告来源：本地控制台', { exact: true }).waitFor()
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
      const domains = coverage.getByRole('table', { name: '业务域覆盖总览' })
      await expect(domains.locator('tbody button')).toHaveCount(0)
      const financeRow = domains.getByRole('row').filter({ has: page.getByRole('rowheader', { name: '财务事实 · Fact / Finance', exact: true }) })
      await financeRow.getByRole('cell').first().click()
      const domain = page.getByRole('dialog', { name: '业务域场景与证据', exact: true })
      const result = domain.getByRole('region', { name: '场景执行结果', exact: true })
      await result.waitFor()
      await expect(result.locator('tbody button')).toHaveCount(0)
      const scenarioRow = (index) => result.getByRole('row').filter({ has: page.getByText(`对账核对场景 ${index}`, { exact: true }) })
      assert.equal(await result.locator('.ant-table-row').count(), 8)
      assert.equal(await result.getByText('TestSettlement1_1', { exact: true }).count(), 0)
      await result.locator('.ant-table-pagination .ant-pagination-next button').click()
      await scenarioRow(10).press('Enter')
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
      await scenarioRow(9).press('Enter')
      const singlePage = result.getByRole('region', { name: '对账核对场景 9 · 执行记录', exact: true })
      await expect(singlePage.locator('.ant-list-item')).toHaveCount(8)
      await expect(singlePage.locator('.app-pagination')).toHaveCount(0)
      await scenarioRow(10).press('Enter')
      await expect(recordPager).toContainText('第 1-8 条 / 共 12 条')
      await result.getByRole('checkbox', { name: '仅看未通过场景', exact: true }).check()
      assert.equal(await result.locator('.ant-table-row').count(), 1)
      await assertNoHorizontalOverflow(page, '覆盖场景与用例精确分页')
      await closeTestingDetails(page)
      assert.deepEqual(await evidenceCatalog.getByRole('tab').allTextContents(), ['六类验证矩阵', '缺口与漂移', '业务用例', '业务覆盖', '代码覆盖', '验收要求', '测试指引'])
      await evidenceCatalog.evaluate((node) => { node.dataset.qaOriginalTabs = 'true' })
      await evidenceCatalog.getByRole('tab', { name: '验收要求', exact: true }).click()
      const acceptance = coverage.getByRole('region', { name: '运行与验收', exact: true })
      await acceptance.waitFor()
      assert.equal(await acceptance.getByText('未采集', { exact: true }).count(), 5, '验收要求保留每类证据的未采集状态')
      const chainMatrix = page.getByRole('region', { name: '逐链验收矩阵', exact: true })
      const summary = chainMatrix.getByLabel('链路与场景摘要')
      await chainMatrix.getByText('未采集', { exact: true }).first().waitFor()
      await assertInViewport(source, '当前工作区来源', { initial: true })
      await assertInViewport(summary, '工作区链路缺口', { initial: true })
      const originalSummary = await summary.innerText()
      await expect(summary.locator('dt')).toHaveText(['关联步骤覆盖', '步骤失败场景', '待补步骤证据', '独立断言通过'])
      const reportDetails = await openTestingDetails(page, coverage.getByRole('button', { name: '报告信息', exact: true }), '覆盖报告信息')
      await expect(reportDetails).toContainText('切换来源只更新运行报告')
      await closeTestingDetails(page)
      await chooseWorkbenchFilter(page, '覆盖报告来源', '历史隔离验证')
      await snapshotSelected()
      await chainMatrix.getByText('未采集', { exact: true }).first().waitFor()
      assert.equal(await summary.innerText(), originalSummary, '运行来源不得改变实测批次')
      const viewport = page.viewportSize()
      const matrixTable = chainMatrix.getByRole('table', { name: '链路与场景覆盖' })
      await expect(matrixTable).toHaveAttribute('data-table-kind', 'matrix')
      await assertCompactGridSurface(matrixTable, outputDir, 'scenario-matrix')
      await expect(matrixTable.locator('tbody button span').first()).toHaveCSS('line-height', '19.5px')
      await expect(matrixTable.locator('tbody button span').first()).toHaveCSS('font-weight', '400')
      await expect(matrixTable.getByRole('button').first()).toHaveCSS('border-top-width', '0px')
      await expect(matrixTable.getByRole('button').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      const rows = matrixTable.locator('tbody tr')
      const lastRow = rows.last()
      for (const [width, height, minRows] of [[1024, 768, 7], [1280, 720, 8], [1440, 900, 11], [1920, 817, 11], [1920, 1080, 11]]) {
        await page.setViewportSize({ width, height })
        await assertInViewport(source, '运行报告来源', { initial: true })
        await assertInViewport(coverage.getByRole('button', { name: '报告信息', exact: true }), '报告信息', { initial: true })
        await assertInViewport(acceptance.getByRole('article'), '五项验收证据', { count: 5, initial: true })
        await assertInViewport(acceptance.getByRole('button'), '五项结果入口', { count: 5, initial: true })
        await assertInViewport(chainMatrix.getByRole('heading'), '逐链矩阵标题', { initial: true })
        await assertInViewport(summary, '链路缺口', { initial: true })
        const buttonTops = await acceptance.getByRole('button').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top))
        assert(Math.max(...buttonTops) - Math.min(...buttonTops) <= 1, `${width}px 五项验收入口应同排`)
        await assertInViewport(rows.nth(minRows - 1), `${width}×${height} 首屏至少完整显示 ${minRows} 行`, { initial: true })
        await assertNoNestedVerticalScroll(lastRow, `逐链验收矩阵 ${width}`)
        if (height === 1080) await assertInViewport(lastRow, '高窗直接显示末行', { initial: true })
        await assertNoHorizontalOverflow(page, `运行与验收 ${width}`)
      }
      const shortWindow = { width: 1024, height: 768 }
      await page.setViewportSize(shortWindow)
      const firstCell = chainMatrix.getByRole('button').first()
      const lastCell = lastRow.getByRole('button').last()
      await assertInViewport(firstCell, '矩阵首格', { initial: true })
      await expect(lastRow).not.toBeInViewport({ ratio: 1 })
      await firstCell.hover()
      await page.mouse.wheel(0, shortWindow.height)
      await expect(lastRow).toBeInViewport({ ratio: 1 })
      const pageTop = () => page.evaluate(() => window.scrollY)
      const bottom = await pageTop()
      assert(bottom > 0, '指针停在矩阵内时应滚动整页')
      await assertInViewport(lastRow, '逐链矩阵末行')
      await assertInViewport(chainMatrix.getByRole('columnheader').first(), '长矩阵列标题')
      await openTestingDetails(page, lastCell, '链路场景与执行依据')
      await closeTestingDetails(page)
      await expect(lastCell).toBeFocused()
      await expect.poll(pageTop).toBe(bottom)
      await lastCell.hover()
      await page.mouse.wheel(0, -shortWindow.height)
      await expect.poll(pageTop).toBe(0)
      await assertInViewport(source, '向上滚回报告来源', { initial: true })
      await page.setViewportSize(viewport)
      await chooseWorkbenchFilter(page, '覆盖报告来源', '当前工作区')
      await coverage.getByText('报告与当前仓库指纹匹配', { exact: true }).waitFor()
      await acceptance.getByRole('button', { name: '客户验收', exact: true }).click()
      await page.getByRole('dialog', { name: '客户验收 / UAT' }).waitFor()
      await closeTestingDetails(page)
      await expect(acceptance.getByRole('button', { name: '客户验收', exact: true })).toBeFocused()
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
      await assertInViewport(acceptance.getByText('隔离数据库不可用。', { exact: true }), '验收阻断')
      await assertInViewport(acceptance.getByRole('button', { name: '客户验收', exact: true }), '阻断提示不遮挡末项')
      assert.equal(await acceptance.getByRole('article').count(), 5)
      assert.equal(await acceptance.getByText('未采集', { exact: true }).count(), 4)
      await evidenceCatalog.getByRole('tab', { name: /^代码覆盖/u }).click()
      await chooseWorkbenchFilter(page, '覆盖报告来源', '历史隔离验证')
      await snapshotSelected()
      const coverageURL = page.url()
      assert.equal(await evidenceCatalog.getAttribute('data-qa-original-tabs'), 'true', '证据和来源切换均保留页头节点')
      const rulesLink = evidenceCatalog.getByRole('tab', { name: '业务用例', exact: true })
      await rulesLink.click()
      await page.getByRole('region', { name: '关键规则与发布门禁', exact: true }).waitFor()
      assert.equal(await rulesLink.getAttribute('aria-selected'), 'true')
      assert.equal(new URL(page.url()).searchParams.get('coverage'), 'rules')
      const rulesPage = page.getByRole('region', { name: '关键规则与发布门禁', exact: true })
      const category = rulesPage.getByRole('button', { name: /^关键规则专项：/u })
      const categoryPanel = page.getByRole('dialog', { name: '选择关键规则专项' })
      const checkCategory = async (label) => {
        await expect(category).toHaveText(label)
        await expect(categoryPanel).toBeHidden()
        await waitForFiniteAnimations(page, { selector: '.erp-dev-business-rules__category' })
        const bounds = await category.evaluate((button) => {
          const text = document.createRange()
          text.selectNodeContents(button.firstElementChild)
          return {
            lines: text.getClientRects().length,
            clipped: button.scrollWidth > button.clientWidth || text.getBoundingClientRect().right > button.lastElementChild.getBoundingClientRect().left,
            width: button.getBoundingClientRect().width,
          }
        })
        assert.equal(bounds.lines, 1, `${label} 应完整显示在一行`)
        assert.equal(bounds.clipped, false)
        return bounds.width
      }
      const categoryWidth = await checkCategory('全部专项')
      await category.click()
      await categoryPanel.getByRole('button', { name: '数据增长与资源边界', exact: true }).click()
      await page.waitForURL((url) => url.searchParams.get('ruleCategory') === 'growth')
      assert.equal(await checkCategory('数据增长与资源边界'), categoryWidth)
      await assertNoHorizontalOverflow(page, '关键规则专项长选项')
      await page.goBack()
      await checkCategory('全部专项')
      await category.click()
      await categoryPanel.getByRole('button', { name: '数量与金额', exact: true }).click()
      await page.waitForURL((url) => url.searchParams.get('ruleCategory') === 'quantity')
      await page.goBack()
      await page.waitForURL((url) => url.searchParams.get('coverage') === 'rules' && !url.searchParams.has('ruleCategory'))
      await checkCategory('全部专项')
      await page.goBack()
      await snapshotSelected()
      assert.equal(page.url(), coverageURL, '跨专题浏览器后退恢复原报告来源与地址')
      await page.reload()
      await snapshotSelected()
      await chooseWorkbenchFilter(page, '覆盖报告来源', '当前工作区')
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
      await snapshotSelected()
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
      const pager = rules.locator('.app-pagination')
      const ruleRows = rules.locator('tbody tr.ant-table-row')
      const total = BUSINESS_RULES.length
      await expect(ruleRows).toHaveCount(50)
      await expect(pager).toContainText(`第 1-50 条 / 共 ${total} 条`)
      await pager.getByRole('button', { name: '下一页', exact: true }).click()
      await expect(ruleRows.first()).toContainText(BUSINESS_RULES[50].label)
      await ruleRows.first().press('Enter')
      const ruleDrawer = page.getByRole('dialog', { name: '业务规则与验证门禁' })
      await ruleDrawer.waitFor()
      await page.reload()
      await ruleDrawer.waitFor()
      await expect(pager.locator('.ant-pagination-item-active')).toHaveText('2')
      await ruleDrawer.press('Escape')
      await ruleDrawer.waitFor({ state: 'hidden' })
      await expect(pager.locator('.ant-pagination-item-active')).toHaveText('2')
      await pager.locator('.ant-select-selector').click()
      const sizes = page.locator('.ant-select-dropdown:visible .ant-select-item-option-content')
      await expect(sizes).toHaveText(BUSINESS_PAGE_SIZE_OPTIONS.map((size) => `${size} 条/页`))
      await sizes.getByText('100 条/页', { exact: true }).click()
      await expect(ruleRows).toHaveCount(Math.min(100, total))
      await expect(ruleRows.first()).toContainText(BUSINESS_RULES[0].label)
      await ruleSearch.fill('销售')
      await ruleSearch.press('Enter')
      await page.waitForURL((url) => url.searchParams.get('ruleQuery') === '销售')
      await expect(pager.locator('.ant-select-selection-item')).toHaveText('100 条/页')
      const queried = page.url()
      await chooseWorkbenchFilter(page, '覆盖报告来源', '当前工作区')
      await rules.getByText('当前工作区暂无覆盖报告', { exact: true }).waitFor()
      await page.goBack()
      await snapshotSelected()
      assert.equal(page.url(), queried, '更换来源后可返回历史报告与规则查询')
      assert.equal(await ruleSearch.inputValue(), '销售')
      await page.setViewportSize({ width: 1280, height: 720 })
      await chooseWorkspaceTool(page, '改动核对')
      const guideLink = page.getByRole('link', { name: '用例与覆盖 · 测试指引', exact: true })
      await expect(guideLink).toHaveAttribute('href', '/__dev/testing?view=guide')
      await guideLink.click()
      await expect(page.getByRole('tab', { selected: true, name: '测试指引', exact: true })).toBeVisible()
      await testingCategory(page, '关键规则与用例').click()
      const history = page.getByRole('link', { name: '本地覆盖报告', exact: true })
      await expect(history).toHaveAttribute('href', '/__dev/testing?view=coverage&reportSource=snapshot')
      const guideURL = page.url()
      await history.click()
      await page.waitForURL((url) => url.pathname === '/__dev/testing' && url.searchParams.get('view') === 'coverage' && url.searchParams.get('reportSource') === 'snapshot')
      await expect(page.getByRole('dialog', { name: '本地覆盖报告' })).toHaveCount(0)
      await snapshotSelected()
      await page.getByLabel('执行与报告来源').getByText('报告来源：本地控制台', { exact: true }).waitFor()
      await page.goBack()
      await expect(history).toBeFocused()
      assert.equal(page.url(), guideURL, '返回测试指引后保留原来的规则选区')
      await verifyTestingArchiveTabs(page, assert)
      await page.setViewportSize({ width: 1280, height: 720 })
      const longNote = `隔离数据库不可用。${'请核对测试实例与回执范围。'.repeat(30)}`
      report.acceptance.postgres.note = longNote
      await page.goto(new URL('/__dev/testing?view=coverage&coverage=acceptance&reportSource=snapshot', page.url()).href)
      await snapshotSelected()
      await acceptance.getByText(/^隔离数据库不可用。.*…$/u).waitFor()
      await chainMatrix.getByText('未采集', { exact: true }).first().waitFor()
      await assertInViewport(summary, '长阻断信息下的矩阵摘要', { initial: true })
      await assertInViewport(source, '验收直达报告来源', { initial: true })
      await assertInViewport(acceptance.getByRole('article'), '直达五项验收证据', { count: 5, initial: true })
      await acceptance.getByRole('button', { name: 'PostgreSQL' }).click()
      await page.getByRole('dialog', { name: 'PostgreSQL' }).getByText(longNote, { exact: true }).waitFor()
      await closeTestingDetails(page)
      await page.goto(new URL('/__dev/testing?view=acceptance-matrix', page.url()).href)
      const directMatrix = page.getByRole('table', { name: '链路与场景覆盖', exact: true })
      await assertNoNestedVerticalScroll(directMatrix.getByRole('row').last(), '直接打开验收矩阵')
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
    id,
    title,
    createdAt: at,
    definitions: { inventory: { title: '库存回执原检查' } },
    versions: [{ number: 1, createdAt: at, repository: { commit: 'a'.repeat(40) }, data: { batch: 'archive-data-fixture' } }],
    conclusions: [{ version: 1, at, note: '原始结论保留失败', checks: [{ attemptId: attempt.id, caseId: attempt.caseId, status: 'failed' }] }],
    attempts: [attempt],
  }
  const rounds = Array.from({ length: 100 }, (_, i) => ({ id: `earlier-${i}`, title: `历史样本 ${i}`, createdAt: at }))
  rounds.push({ id, title, createdAt: at })
  const routePattern = `**${DEV_QA_TESTING_ROUNDS}**`
  const fixture = (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname.endsWith('/evidence')) {
      const receipt = {
        status: 'failed',
        at,
        note: '本次库存余额读回有差异',
        rpcExamples: {
          counts: { total: 4, passed: 0, failed: 1, skipped: 1, missing: 2 },
          diagnosis: '两项缺少执行记录',
          digest: 'b'.repeat(64),
        },
      }
      return route.fulfill({ json: { receipts: { [attempt.id]: receipt } } })
    }
    return route.fulfill({ json: pathname.endsWith(`/${id}`) ? { round } : { rounds } })
  }
  await page.route(routePattern, fixture)
  try {
    await chooseWorkspaceTool(page, '执行与证据')
    await page.getByRole('tab', { name: '执行记录', exact: true }).click()
    await page.getByRole('link', { name: '旧版归档', exact: true }).click()
    const archiveTabs = page.getByRole('tablist', { name: '执行记录分类', exact: true })
    const historyDetail = page.getByRole('dialog', { name: '历史验证详情', exact: true })
    const conclusions = historyDetail.getByRole('heading', { name: '验证结论', exact: true })
    const receipt = historyDetail.getByRole('region', { name: '执行回执', exact: true })
    await archiveTabs.getByRole('tab', { name: '旧版归档', selected: true }).waitFor()
    const archiveSearch = page.getByRole('textbox', { name: '搜索历史记录', exact: true })
    const pager = page.getByRole('region', { name: '历史目录', exact: true }).locator('.app-pagination')
    await expect(pager).toContainText('第 1-50 条 / 共 101 条')
    await pager.locator('.ant-select-selector').click()
    await page.locator('.ant-select-dropdown:visible').getByText('100 条/页', { exact: true }).click()
    await expect(pager).toContainText('第 1-100 条 / 共 101 条')
    await pager.getByRole('button', { name: '下一页', exact: true }).click()
    await expect(pager).toContainText('第 101-101 条 / 共 101 条')
    await page.getByRole('button', { name: title, exact: true }).click()
    await conclusions.waitFor()
    await expect(pager).toBeVisible()
    await page.goBack()
    await expect(pager).toContainText('第 101-101 条 / 共 101 条')
    await archiveSearch.fill('找不到的验证记录')
    await archiveSearch.press('Enter')
    await page.getByText('没有匹配的历史验证记录', { exact: true }).waitFor()
    await archiveSearch.fill('页签夹具')
    await archiveSearch.press('Enter')
    await expect(pager).toContainText('第 1-1 条 / 共 1 条')
    await expect(pager.locator('.ant-select-selection-item')).toHaveText('100 条/页')
    await page.getByRole('button', { name: title, exact: true }).click()
    await conclusions.waitFor()
    await expect(pager).toBeVisible()
    await page.getByText('原始结论保留失败', { exact: true }).waitFor()
    await page.getByRole('button', { name: '库存回执原检查', exact: true }).click()
    await expect(receipt).toBeVisible()
    await expect(conclusions).toBeVisible()
    await page.getByText('本次库存余额读回有差异', { exact: true }).waitFor()
    await expect(receipt).toContainText('共 4 项 · 通过 0 · 失败 1 · 跳过 1 · 缺少结果 2')
    await expect(receipt).toContainText('两项缺少执行记录')
    await expect(receipt).toContainText('b'.repeat(64))
    await expect(receipt).not.toContainText('"counts"')
    assert.equal(new URL(page.url()).searchParams.get('round'), id)
    assert.equal(new URL(page.url()).searchParams.get('candidate'), '1')
    await expect(historyDetail.getByText('原始结论保留失败', { exact: true })).toBeVisible()
    await historyDetail.press('Escape')
    await expect(historyDetail).toBeHidden()
    await expect(page.getByRole('button', { name: title, exact: true })).toBeFocused()
    assert.equal(await archiveSearch.inputValue(), '页签夹具')
    await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === `${DEV_QA_TESTING_ROUNDS}/${id}/evidence`),
      page.goto(new URL(`/__dev/testing?round=${id}&roundAttempt=${attempt.id}`, page.url()).href),
    ])
    await expect(receipt).toBeVisible()
    await expect(conclusions).toBeVisible()
    await page.getByText('本次库存余额读回有差异', { exact: true }).waitFor()
  } finally {
    await page.unroute(routePattern, fixture)
  }
}

async function verifyTaskFlow(page, assert, assertNoHorizontalOverflow) {
  const workflowRequests = []
  const observe = (request) => {
    if (new URL(request.url()).pathname === '/rpc/workflow') workflowRequests.push(request.method())
  }
  page.on('request', observe)
  const at = (query) => page.goto(new URL(`/__dev/task-handling?${query}`, page.url()).href)
  await page.setViewportSize({ width: 1440, height: 900 })
  await at('stage=source%2Fsales_order%2Ffinance_review')
  const taskTabs = page.getByRole('tablist', { name: '岗位与任务视图' })
  await expect(page.getByRole('button', { name: '查看任务流', exact: true })).toHaveCount(0)
  await taskTabs.getByRole('tab', { name: '任务流', exact: true }).click()
  const flow = page.getByRole('region', { name: '任务流', exact: true })
  const operations = flow.locator('[data-workbench-area="operations"]')
  const paths = operations.getByRole('radiogroup', { name: '模拟审批路径' })
  await expect(operations.locator('#task-flow-step')).toBeVisible()
  await expect(paths).toBeVisible()
  await expect(flow.locator('[data-workbench-area="content"] [aria-label="模拟审批路径"]')).toHaveCount(0)
  assert((await operations.boundingBox()).height <= 54, '1440px 任务流的事项与模拟路径同排')
  const lanes = flow.locator('svg.erp-task-pool')
  await expect(lanes.locator('[aria-pressed="true"]')).toHaveAttribute('aria-label', '另一位财务复核')
  await expect(lanes.locator('[data-gateway="exclusive"]')).toHaveCount(3)
  await verifyLaneViewer(page, assert, flow, '另一位财务复核', 10)
  for (const [path, exits] of [['老板退回', 0], ['财务退回', 1], ['两级通过', 3]]) {
    await paths.getByText(path, { exact: true }).click()
    await expect(lanes.locator('[data-route="passed"]')).toHaveCount(exits)
    await expect(lanes.locator('[data-route="exception"]')).toHaveCount(exits === 3 ? 0 : 2)
    await expect(lanes.locator('[data-route="return"]')).toHaveCount(exits === 3 ? 0 : 1)
    const legend = flow.getByRole('complementary', { name: '画布图例' })
    await expect(legend.locator('[aria-pressed="true"]')).toHaveCount(0)
    if (path === '财务退回') {
      const rejected = legend.locator('[data-path-meaning="exception"]')
      const retry = legend.locator('[data-path-meaning="return"]')
      await expect(rejected).toHaveText('异常分支 2')
      await expect(retry).toHaveText('恢复与回接 1')
      await expect(lanes.locator('[data-route="return"]')).toHaveText('重新申请')
      for (const type of ['exception', 'passed', 'return']) {
        const color = await lanes.locator(`[data-route="${type}"]`).first().evaluate((g) => getComputedStyle(g).color)
        await expect(legend.locator(`[data-path-meaning="${type}"] svg`)).toHaveCSS('color', color)
      }
      await rejected.click()
      const lit = lanes.locator('path[role="button"][data-connection-focus="lit"]')
      await expect(lit).toHaveCount(2)
      await retry.click()
      await expect(lit).toHaveCount(3)
      await retry.press('ArrowRight')
      await expect(lit).toHaveCount(1)
      await expect(legend).toContainText('重新申请')
      await retry.press('Escape')
      await expect(lit).toHaveCount(3)
    }
  }
  await lanes.getByRole('button', { name: '老板审核用料', exact: true }).press('Enter')
  await expect(flow.locator('[aria-label="所选交接节点"]')).toContainText('通过后交另一位财务复核')
  await expect(flow.getByText('任务生命周期', { exact: true })).toHaveCount(0)
  await expect(flow.locator('[aria-label="任务流视角"]')).toHaveCount(0)
  await expect(flow.getByText('实际办理轨迹', { exact: true })).toHaveCount(0)
  await expect(flow.getByRole('textbox', { name: '搜索实际任务' })).toHaveCount(0)
  await expect(flow.getByRole('link', { name: '登录 ERP' })).toHaveCount(0)
  await expect(flow.getByRole('table', { name: '状态转换条件' })).toHaveCount(0)
  await paths.getByText('财务退回', { exact: true }).click()
  await lanes.getByRole('button', { name: '修订并完成工程资料', exact: true }).click()
  await flow.locator('[data-diagram-zoom-action="zoom-in"]').click()
  const zoom = await flow.locator('[data-diagram-zoom-label]').innerText()
  const materialRules = flow.getByRole('link', { name: '查看状态流转 · 工程用料审批', exact: true })
  const transitions = page.getByRole('table', { name: '状态转换条件' }).locator('tbody tr[data-transition-key]')
  await materialRules.click()
  await expect(page).toHaveURL(/view=states&flow=source\.engineering_material_request$/u)
  await expect(transitions).toHaveCount(4)
  await page.goBack()
  await expect(materialRules).toBeFocused()
  await expect(lanes.locator('[aria-pressed="true"]')).toHaveAttribute('aria-label', '修订并完成工程资料')
  await expect(lanes.locator('[data-route="exception"]')).toHaveCount(2)
  await expect(lanes.locator('[data-route="return"]')).toHaveCount(1)
  await expect(lanes.locator('[data-route="passed"]')).toHaveCount(1)
  await expect(flow.locator('[data-diagram-zoom-label]')).toHaveText(zoom)
  await lanes.getByRole('button', { name: '按厂商生成采购单', exact: true }).click()
  await expect(materialRules).toHaveCount(0)
  await expect(flow.getByRole('link', { name: '查看状态流转 · 采购订单' })).toHaveAttribute('href', /flow=source\.purchase_order$/u)
  await page.getByRole('tab', { name: '任务清单', exact: true }).click()
  await expect(page.locator('[data-task-entry="source/sales_order/finance_review"]')).toHaveAttribute('aria-selected', 'true')
  await at('view=flow&stage=material_inbound')
  await expect(lanes.locator('[data-gateway="exclusive"]')).toHaveCount(1)
  await expect(lanes.locator('[data-graph-edge="exception>inspect"][role="button"]')).toBeVisible()
  await expect(flow).not.toContainText(/模拟 B 行|按行模拟交接/u)
  await lanes.getByRole('button', { name: '采购退厂或补换', exact: true }).click()
  const receiptWires = await lanes.locator('path[data-graph-edge][role="button"]').count()
  assert(receiptWires >= 4)
  await verifyLaneViewer(page, assert, flow, '采购退厂或补换', receiptWires)
  await flow.getByRole('link', { name: '查看入库决策规则' }).click()
  const receiptRules = page.getByRole('region', { name: '决策依据' })
  await expect(receiptRules).toContainText('不重复入库')
  await page.reload()
  await expect(receiptRules).toContainText('按行核对已有流水')
  await receiptRules.getByRole('link', { name: '查看入库交接图' }).click()
  await expect(lanes.locator('[data-graph-edge="exception>inspect"][role="button"]')).toBeVisible()
  await at('view=flow&stage=process%2Fsales_order_acceptance%2Forder_approval')
  await expect(lanes.locator('[aria-pressed="true"]')).toHaveAttribute('aria-label', '订单审批')
  await operations.getByRole('button', { name: /^办理分支：/u }).click()
  await page.getByRole('button', { name: '驳回', exact: true }).click()
  await expect(lanes.getByRole('button', { name: '驳回销售订单', exact: true })).toBeVisible()
  await expect(lanes.locator('[data-gateway="exclusive"]')).toHaveCount(1)
  await expect(lanes.locator('[data-route="idle"]')).toHaveCount(3)
  await verifyLaneViewer(page, assert, flow, '订单审批', 8)
  const definition = flow.getByRole('link', { name: '查看审批流程', exact: true })
  await expect(flow.getByRole('table', { name: '审批流程节点合同' })).toHaveCount(0)
  await lanes.getByRole('button', { name: '驳回销售订单', exact: true }).click()
  await definition.click()
  await expect(page).toHaveURL(/process=sales_order_acceptance%2Fapproval_pmc&process_node=reject_sales_order$/u)
  await page.getByRole('button', { name: '办理节点', exact: true }).click()
  await expect(page.getByRole('table', { name: '审批流程节点合同' }).locator('[aria-current="true"]')).toContainText('驳回销售订单')
  await page.goBack()
  await expect(definition).toBeFocused()
  await expect(lanes.getByRole('button', { name: '驳回销售订单', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const commonState = flow.getByRole('link', { name: '查看协同任务状态', exact: true })
  await commonState.click()
  await expect(page).toHaveURL(/view=states&flow=workflow\.task$/u)
  await expect(transitions).toHaveCount(7)
  await page.goBack()
  await expect(commonState).toBeFocused()
  await expect(operations.getByRole('button', { name: '办理分支：驳回', exact: true })).toBeVisible()
  page.off('request', observe)
  assert.deepEqual(workflowRequests, [], '查看交接图、切换分支和返回规则均不查询真实任务')
  await assertNoHorizontalOverflow(page)
}

async function verifyLaneViewer(page, assert, flow, selected, count) {
  const viewer = flow.locator('.erp-dev-visualization__figure')
  const pool = viewer.locator('svg.erp-task-pool')
  const wires = pool.locator('path[data-graph-edge][role="button"]')
  const zoom = (action) => viewer.locator(`[data-diagram-zoom-action="${action}"]`)
  await expect(pool).toBeVisible()
  await assertCompleteDiagramTools(page, '任务流泳道图')
  await expect(viewer.locator('[data-diagram-notation="bpmn"]')).toHaveCount(1)
  const heading = viewer.locator('.erp-diagram-view-controls__heading')
  await expect(heading).toContainText('条泳道')
  await expect(heading.getByRole('button', { name: '查看图形规范' })).toHaveText('BPMN 2.0')
  await expect(viewer.locator('[data-line-kind="main"]')).not.toContainText('BPMN')
  await expect(wires).toHaveCount(count)
  const legend = viewer.getByRole('complementary', { name: '画布图例' })
  await expect(legend.locator('[data-line-kind="main"]')).toHaveText(`顺序流 ${count}`)
  await expect(legend.locator('.erp-connections__other')).toHaveCount(0)
  const symbols = legend.locator('[data-symbol-kind="user"]')
  await symbols.click()
  await expect(pool.locator('[data-graph-node][data-connection-focus="lit"]')).toHaveCount(await pool.locator('[data-node-kind="user"]').count())
  await expect(pool.locator('path[role="button"][data-connection-focus="lit"]')).toHaveCount(0)
  await symbols.press('Escape')
  await wires.first().press('Enter')
  await expect(legend).toContainText('单条高亮')
  await expect(pool.locator('[data-graph-node][data-connection-focus="lit"]')).toHaveCount(2)
  await wires.first().press('ArrowRight')
  await expect(wires.nth(1)).toBeFocused()
  await wires.nth(1).press('Escape')
  await expect(legend).not.toContainText('单条高亮')
  const layout = viewer.locator('[data-diagram-layout-action]')
  const original = await pool.getAttribute('viewBox')
  await layout.click()
  await expect(viewer).toHaveAttribute('data-direction', 'TB')
  await expect(pool).not.toHaveAttribute('viewBox', original)
  await expect(pool.getByRole('button', { name: selected, exact: true })).toHaveAttribute('aria-pressed', 'true')
  await assertReadingView(zoom('fit-all'))
  const legendToggle = viewer.locator('[data-diagram-legend-action]')
  await legendToggle.click()
  await expect(legend).toBeHidden()
  await legendToggle.click()
  await expect(legend).toBeVisible()
  await zoom('fit').click()
  await expect(zoom('fit')).toHaveAttribute('aria-pressed', 'true')
  await zoom('reset').click()
  await zoom('zoom-in').click()
  const percent = viewer.locator('[data-diagram-zoom-label]')
  await expect(percent).toHaveText('120%')
  const fullscreen = viewer.locator('[data-diagram-fullscreen-action]')
  await fullscreen.click()
  await expect(fullscreen).toHaveAttribute('data-diagram-fullscreen-action', 'close')
  await layout.click()
  await fullscreen.click()
  await expect(viewer).toHaveAttribute('data-direction', 'TB')
  await expect(percent).toHaveText('120%')
  await expect(fullscreen).toBeFocused()
  const [download] = await Promise.all([page.waitForEvent('download'), viewer.locator('[data-diagram-export-action]').click()])
  const xml = await readFile(await download.path(), 'utf8')
  const exported = await pool.evaluate((svg, text) => {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    const copy = doc.querySelector('svg.erp-task-pool')
    const box = svg.viewBox.baseVal
    return Boolean(copy && copy.getAttribute('viewBox') === svg.getAttribute('viewBox') &&
      Number(doc.documentElement.getAttribute('width')) === box.width &&
      Number(doc.documentElement.getAttribute('height')) === box.height &&
      copy.textContent === svg.textContent && !doc.querySelector('.erp-connections__hit') &&
      copy.querySelectorAll('[marker-end]').length === svg.querySelectorAll('[marker-end]').length)
  }, xml)
  assert(exported, '缩放后导出保留完整泳道、方向、文字和箭头')
  await layout.click()
  await expect(pool).toHaveAttribute('viewBox', original)
}
