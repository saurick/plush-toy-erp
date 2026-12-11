import { readFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { installIntegrationWorkspaceMock, verifyIntegrationWorkspace, verifyProjectGraphDirectory } from './devProjectGraphAssertions.mjs'
import { DEV_WORKSPACE_TOOLS, getDevWorkspaceAreaTools } from '../../src/dev-workbench/config/devWorkspaceTools.mjs'
import { DEV_WORKBENCH_JOURNEYS } from '../../src/dev-workbench/config/devWorkbenchJourneys.mjs'
import { DEV_QA_TESTING_ROUNDS } from '../../src/dev-workbench/config/devVerificationRoundPaths.mjs'
import { TASK_HANDLING_PAGE_SIZE, TASK_HANDLING_ROWS } from '../../src/dev-workbench/config/devTaskHandling.mjs'
import { ROLE_DISPLAY_NAMES } from '../../src/erp/utils/roleKeys.mjs'
import { installPermissionRelationshipMock } from './permissionRelationshipScenarios.mjs'
import { assertMermaidFits, fitMermaidDiagram, switchMermaidLayout, verifyMermaidViewer, verifyMermaidDarkTheme, waitForMermaidFit } from './mermaidViewerAssertions.mjs'
import {
  DEV_BUSINESS_RULES_ROUTE,
  DEV_BUSINESS_USABILITY_ROUTE,
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_DATA_PREPARATION_ROUTE,
  DEV_DOCS_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_INTEGRATION_ROUTE,
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_PERMISSION_RELATIONSHIPS_ROUTE,
  DEV_PRODUCT_ENGINEERING_ROUTE,
  DEV_DEVELOPMENT_RESOURCES_ROUTE,
  DEV_PRODUCT_CORE_ROUTE,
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
import { verifyMobileNavigationMotion as verifySlidingMotion } from './slidingMotionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertAntdModalCentered } from './modalAssertions.mjs'
import { assertDevDocsDirectorySpace, createDevDocsReadingFixture, verifyDevDocsReadingNavigation, verifyDevDocsScopeHelp } from './devDocsLayoutAssertions.mjs'
import { installTestingCiFixtures, openTestingGuide, testingCategory, testingMenu, testingPageTabs, testingTree, verifyTestingCiResults, verifyTestingOverview } from './devTestingOverviewAssertions.mjs'
import { openTestingDetails, closeTestingDetails } from './devTestingDetailsActions.mjs'
import { chooseSelectOption } from './selectControlActions.mjs'
import { verifyProductCoreLayout, verifyProductCoreRelations } from './devProductCoreAssertions.mjs'
import { createProductChangeDraftScenario } from './devProductCoreDraftScenarios.mjs'

const SPECIALIZED_ROUTES = new Set([
  DEV_BUSINESS_USABILITY_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
])

const DESKTOP_HEADING_BY_ROUTE = Object.freeze({
  '/__dev': '工作总览',
  [DEV_PRODUCT_CORE_ROUTE]: '能力与变更',
  [DEV_TASK_HANDLING_ROUTE]: '岗位与任务',
  [DEV_PERMISSION_RELATIONSHIPS_ROUTE]: '岗位与任务',
  [DEV_INTEGRATION_ROUTE]: '接口与数据',
  [DEV_BUSINESS_RULES_ROUTE]: '规则与事实',
  '/__dev/ui-design': '设计与组件',
  '/__dev/delivery': '交付准备',
  [DEV_QUALITY_ROUTE]: '测试总览',
  [DEV_TESTING_ROUTE]: '测试总览',
  [DEV_DATA_PREPARATION_ROUTE]: '测试数据',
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
    ...(item.route === DEV_PERMISSION_RELATIONSHIPS_ROUTE
      ? { beforeNavigate: installPermissionRelationshipMock }
      : item.route === DEV_INTEGRATION_ROUTE
        ? { beforeNavigate: installIntegrationWorkspaceMock }
        : item.route === DEV_TESTING_ROUTE || item.route === DEV_QUALITY_ROUTE
          ? { beforeNavigate: async (page) => {
              await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => route.fulfill({ json: {
                status: 'missing', message: '尚未采集覆盖报告',
              } }))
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
        const rulesTab = tabList.getByRole('tab', { name: '办理规则', exact: true })
        const tabBox = await tabList.boundingBox()
        const titleBox = await title.boundingBox()
        assert(tabBox.x >= titleBox.x + titleBox.width, '桌面页签应位于标题右侧')
        assert(Math.abs(titleBox.y + titleBox.height / 2 - tabBox.y - tabBox.height / 2) <= 1, '桌面标题与页签应同排居中')
        assert.equal(await main.getByRole('tablist').count(), 0)
        assert.equal(await page.getByRole('tablist', { name: '岗位与任务视图', exact: true }).count(), 1)
        assert.equal(await listTab.getAttribute('aria-selected'), 'true')
        assert.equal(await page.getByRole('region', { name: '必填与选填', exact: true }).count(), 0)
        await verifySlidingMotion(page, assert, tabSelector, 1)
        assert.equal(await page.getByRole('region', { name: '任务清单', exact: true }).count(), 0)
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
        await verifySlidingMotion(page, assert, tabSelector, 0, true)
        const before = await header.boundingBox()
        const list = page.getByRole('region', { name: '任务清单', exact: true })
        const filters = list.getByRole('group', { name: '任务清单筛选', exact: true })
        const clear = filters.getByRole('button', { name: '清空筛选', exact: true })
        const table = list.locator('.erp-dev-task-catalog')
        const filterGroups = ['办理岗位', '办理类型', '手机支持']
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
          for (const group of filterGroups) await filterValue(group, '不限').waitFor()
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
          await filterValue(group, '不限').waitFor()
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
        for (const group of filterGroups) await filterValue(group, '不限').waitFor()
        assert.equal(await listTab.getAttribute('aria-selected'), 'true')
        assert.deepEqual(await table.getByRole('columnheader').allTextContents(),
          ['办理事项', '办理岗位', '办理类型', '本次办理', '审批与交接', '电脑', '手机'])
        const dataRows = table.locator('.ant-table-row')
        assert.equal(await dataRows.count(), TASK_HANDLING_PAGE_SIZE)
        await table.locator('.ant-pagination-next button').click()
        await page.waitForURL((url) => url.searchParams.get('page') === '2')
        const secondPageEntry = dataRows.first().locator('button[data-task-entry]')
        await secondPageEntry.click()
        await page.locator('[data-task-detail]').waitFor()
        assert.equal(await table.count(), 0)
        await list.getByRole('button', { name: '返回任务清单', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('page') === '2' && !url.searchParams.has('stage'))
        assert(await secondPageEntry.evaluate((button) => document.activeElement === button))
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
        const tableScroll = table.locator('.ant-table-content')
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
        await rulesTab.click()
        await inputs.waitFor()
        await waitForFiniteAnimations(page, { selector: tabSelector })
        assert.equal(await page.evaluate(() => window.scrollY), 0)
        await rulesTab.press('ArrowLeft')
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
        await list.getByRole('button', { name: '返回任务清单', exact: true }).click()
        assert.equal(await tableScroll.evaluate((node) => node.scrollLeft), scrollLeft)
        assert(await detail.evaluate((button) => document.activeElement === button))
        await assertNoHorizontalOverflow(page)
      }
      if (item.route === '/__dev') {
        const cards = page.locator('.erp-dev-journey-card')
        assert.deepEqual(await cards.getByRole('heading').allTextContents(), DEV_WORKBENCH_JOURNEYS.map(({ label }) => label))
        await verifySlidingMotion(page, assert, '.erp-dev-overview-view-tabs', 1)
        const groups = page.getByRole('tablist', { name: '工具目录内容', exact: true })
        assert.deepEqual(await groups.getByRole('tab').allTextContents(), ['业务工具', '研发资源', '交付工具'])
        const nav = page.locator('.erp-dev-workspace-nav')
        for (const entry of DEV_WORKSPACE_TOOLS) {
          assert.equal(await nav.locator(`a[href="${entry.route}${entry.search}"]`).count(), 1, entry.label)
        }
        await groups.getByRole('tab', { name: '研发资源', exact: true }).click()
        const result = page.getByRole('table', { name: '研发资源', exact: true })
        await result.waitFor()
        const search = page.getByRole('textbox', { name: '搜索开发工具', exact: true })
        await search.fill('门禁检查')
        await search.press('Enter')
        await page.waitForFunction(() => document.querySelectorAll('table[aria-label="研发资源"] tbody tr').length === 1)
        const pin = result.getByRole('button', { name: '置顶CI 与门禁', exact: true })
        await pin.waitFor()
        assert.equal(await result.locator('tbody tr').count(), 1)
        await pin.click()
        await page.reload()
        assert.equal(await search.inputValue(), '门禁检查')
        await result.getByRole('button', { name: '取消置顶CI 与门禁', exact: true }).waitFor()
        await page.getByRole('button', { name: '清除筛选', exact: true }).click()
        await page.getByRole('button', { name: '仅看置顶', exact: true }).click()
        await page.waitForFunction(() => document.querySelectorAll('table[aria-label="研发资源"] tbody tr').length === 1)
        await result.getByRole('button', { name: '取消置顶CI 与门禁', exact: true }).click()
        await page.getByText('在全部工具中点击图钉即可添加常用工具。', { exact: true }).waitFor()
        await page.getByRole('button', { name: '全部工具', exact: true }).click()
        await page.waitForURL((url) => !url.searchParams.has('pinned'))
        await result.waitFor()
        await search.fill('不存在的工具名称')
        await search.press('Enter')
        await page.getByText('没有匹配的工具', { exact: true }).waitFor()
        await page.getByRole('button', { name: '清除筛选', exact: true }).first().click()
        await page.waitForURL((url) => !url.searchParams.has('q'))
        await result.waitFor()
        await page.getByRole('group', { name: '开发工具分组' }).getByRole('button', { name: '质量验证', exact: true }).click()
        const qualityToolCount = getDevWorkspaceAreaTools('quality').length
        await page.waitForFunction((expected) => document.querySelectorAll('table[aria-label="研发资源"] tbody tr').length === expected, qualityToolCount)
        await page.reload()
        await result.getByRole('link', { name: 'CI 与门禁', exact: true }).click()
        await page.getByRole('tab', { name: '流水线', exact: true, selected: true }).waitFor()
        await page.goBack()
        await result.waitFor()
        assert.equal(new URL(page.url()).searchParams.get('group'), 'quality')
        assert.equal(await result.locator('tbody tr').count(), qualityToolCount)
        await page.getByRole('tab', { name: '最近活动', exact: true }).click()
        const recent = page.getByRole('table', { name: '最近打开的工作台视图', exact: true })
        await recent.getByRole('link', { name: '流水线', exact: true }).click()
        await page.getByRole('tab', { name: '流水线', exact: true, selected: true }).waitFor()
        await page.goBack()
        await recent.waitFor()
        await page.goto(new URL('/__dev?view=tools&catalog=path', page.url()).href)
        await page.getByRole('table', { name: '开发工具使用指南', exact: true }).getByRole('link', { name: '查阅改动规则', exact: true }).click()
        await page.waitForURL((url) => url.pathname === DEV_DOCS_ROUTE && url.searchParams.get('path') === 'docs/项目治理地图.md')
        await page.goBack()
        await page.getByRole('table', { name: '开发工具使用指南', exact: true }).waitFor()
        const browserReport = '/__dev/testing?view=coverage#coverage-browser'
        await installTestingCiFixtures(page)
        await page.goto(new URL(browserReport, page.url()).href)
        assert.equal(new URL(page.url()).hash, '#coverage-browser')
        await page.getByRole('tab', { name: '浏览器作业', exact: true, selected: true }).waitFor()
        const rulesLink = '/__dev/status-flows?view=states&flow=source.sales_order&fact=fact.shipment#states'
        await page.goto(new URL(rulesLink, page.url()).href)
        await page.waitForURL((url) => url.pathname === DEV_BUSINESS_RULES_ROUTE && url.searchParams.get('flow') === 'source.sales_order' && !url.searchParams.has('fact') && url.hash === '#states')
        await page.getByRole('heading', { name: '规则与事实', exact: true, level: 1 }).waitFor()
      }
      if (item.route === DEV_CUSTOMER_CONFIG_ROUTE) {
        const initialURL = page.url()
        await page.goto(new URL('/__dev/customer-config?customer=yoyoosun&view=preflight&section=flow', page.url()).href)
        await page.getByRole('button', { name: '生成流程候选', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: '生成流程候选', exact: true })
        await assertAntdModalCentered(page, dialog, '客户包流程候选弹窗')
        await dialog.getByRole('button', { name: '校验候选', exact: true }).click()
        const downloadButton = dialog.getByRole('button', { name: '下载流程候选', exact: true })
        const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()])
        const candidate = JSON.parse(await readFile(await download.path(), 'utf8'))
        assert.equal(candidate.customerKey, 'yoyoosun')
        assert.match(candidate.previewRevision, /^yoyoosun-config\.[0-9a-f]{24}$/u)
        assert.equal(download.suggestedFilename(), `${candidate.previewRevision}-process-candidate.json`)
        assert(candidate.basePreviewRevision)
        assert(candidate.baseReleaseRevision)
        assert(candidate.runtimeProcessSelections.some(({ variantKey }) => variantKey === 'approval_engineering_pmc'))
        await dialog.getByRole('combobox', { name: '选择计划目标' }).click()
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option').getByText('demo 环境', { exact: true }).click()
        assert.match(await dialog.textContent(), /--deployment-target demo-133/u)
        assert.match(await dialog.textContent(), /--process-candidate/u)
        assert((await dialog.textContent()).includes(download.suggestedFilename()))
        await dialog.getByRole('button', { name: '取消', exact: true }).click()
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
          status: 'failed',
          statusLabel: '阻断',
          stepCount: 1,
          scenarios: [],
          evidence: [],
          steps: [{
            key: `step_${index}`,
            number: 1,
            label: `${label}步骤`,
            responsibleRole: '测试岗位',
            status: 'failed',
            statusLabel: '阻断',
            level: '页面夹具',
            observed: '测试未通过',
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
            metrics: { stepStates: { failed: 2 } },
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
          metrics: { stepStates: { failed: 97 } },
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
        const auditTabs = page.locator('header.erp-dev-page-header').getByRole('tablist', { name: '链路实测报告视图', exact: true })
        const auditTab = (name) => auditTabs.getByRole('tab', { name, exact: true })
        assert.deepEqual(await auditTabs.getByRole('tab').allTextContents(), ['链路结果', '问题与复验', '执行与证据'])
        await auditTabs.evaluate((node) => { node.dataset.qaOriginalTabs = 'true' })
        batches = [readyBatch]
        await page.getByRole('button', { name: '重新读取', exact: true }).click()
        const reportRoot = page.locator('[data-dev-chain-audit]')
        const purchaseChain = reportRoot.getByRole('button', { name: '采购测试链', exact: true })
        const chainList = reportRoot.getByRole('navigation', { name: '链路结果', exact: true })
        const steps = reportRoot.getByRole('region', { name: '步骤明细', exact: true })
        const stepTable = steps.getByRole('table')
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        await purchaseChain.getByText('首个未通过：采购步骤', { exact: true }).waitFor()
        assert.deepEqual(await stepTable.getByRole('columnheader').allTextContents(), ['环节', '结果', '实际操作与读回'])
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 2, '默认直接显示全部链路步骤')
        assert.equal(await reportRoot.getByRole('button', { name: /^(查看全部步骤|收起步骤)$/u }).count(), 0)
        assert.equal(await reportRoot.getByRole('tablist').count(), 0, '正文不重复页头导航')
        assert.equal(await auditTabs.getAttribute('data-qa-original-tabs'), 'true', '空态和读到报告后保持原页签节点')
        assert.equal(await page.getByRole('combobox', { name: '实跑批次' }).count(), 0, '只有一个批次时无需选择')
        const execution = reportRoot.getByRole('region', { name: '本批执行', exact: true })
        await execution.getByText('运行未通过 · 2 条链路 · 0/2 环节通过 · 2 阻断').waitFor()
        const batchDetails = execution.getByText('批次与运行命令', { exact: true })
        const command = execution.getByText(data.execution.command, { exact: true })
        assert.equal(await command.isVisible(), false, '批次技术详情按需查看')
        await batchDetails.click()
        const commandBox = await command.boundingBox()
        assert(commandBox.y + commandBox.height < 720, '展开后运行命令在首屏可读')
        await execution.getByRole('button', { name: '复制命令', exact: true }).waitFor()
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
        await steps.getByRole('button', { name: '返回链路列表', exact: true }).click()
        assert.equal(await chainList.getByRole('textbox').evaluate((element) => document.activeElement === element), true)
        await steps.getByRole('button', { name: '查看全部链路', exact: true }).click()
        await page.getByRole('button', { name: '打开工作台导航', exact: true }).click()
        const compact = page.getByRole('dialog', { name: '开发页面导航', exact: true })
        await compact.getByRole('link', { name: '流程探索', exact: true }).waitFor()
        await compact.getByRole('link', { name: '验证总览', exact: true }).click()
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
        const capabilityLink = reportRoot.getByRole('link', { name: '采购订单、收货、质检、退货与调整', exact: true })
        await capabilityLink.click()
        await page.getByRole('region', { name: '当前能力详情', exact: true }).getByRole('heading', { name: '采购订单、收货、质检、退货与调整', exact: true }).waitFor()
        await page.getByRole('button', { name: '返回 链路实测报告', exact: true }).click()
        await stepTable.waitFor()
        assert.equal(new URL(page.url()).searchParams.get('batch'), batch)
        assert.equal(new URL(page.url()).searchParams.get('chain'), 'purchase_to_inventory')
        await page.waitForFunction(() => document.activeElement?.textContent === '采购订单、收货、质检、退货与调整')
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
        await auditTab('问题与复验').click()
        await page.getByText('本批次没有登记问题；覆盖边界以执行记录为准。', { exact: true }).waitFor()
        await assertSelectedMenu('执行与证据')
        await auditTab('执行与证据').click()
        assert.equal(await auditTabs.getAttribute('data-qa-original-tabs'), 'true', '报告页签切换保持同一节点')
        assert.match(await page.getByRole('link', { name: '下载 report.json', exact: true }).getAttribute('href'), /artifact\?batch=ui-controls-fixture&file=report.json$/u)
        assert.equal(reportReads, readsBeforeTabs, '查看同批不同页签复用已读报告')
        await page.reload()
        await auditTabs.getByRole('tab', { name: '执行与证据', exact: true, selected: true }).waitFor()
        await page.goBack()
        await auditTabs.getByRole('tab', { name: '问题与复验', exact: true, selected: true }).waitFor()
        await page.goForward()
        await auditTabs.getByRole('tab', { name: '执行与证据', exact: true, selected: true }).waitFor()
        await page.goto(new URL('/__dev/business-chain-audit?batch=' + batch + '&details=report', page.url()).href)
        await auditTabs.getByRole('tab', { name: '执行与证据', exact: true, selected: true }).waitFor()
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
        await page.getByRole('link', { name: '返回测试总览', exact: true }).click()
        await testingPageTabs(page, '测试总览').getByRole('tab', { name: '链路与覆盖', exact: true, selected: true }).waitFor()
        await testingMenu(page).getByRole('link', { name: '执行与证据', exact: true }).waitFor()
        await page.goBack()
        await stepTable.waitFor()
        assert.equal(page.url(), reportURL, '浏览器返回保留报告批次和步骤范围')
        assert.equal(await page.locator('header.erp-dev-chain-audit-header').getByRole('link', { name: '业务链路', exact: true }).count(), 0, '报告正文不重复导航入口')
        assert.equal(await chainSearch.inputValue(), '采购')
        assert.equal(await nav.getByRole('link', { name: '流程探索', exact: true }).count(), 1, '测试报告保留其他责任区二级入口')
        await nav.getByRole('link', { name: '验证总览', exact: true }).click()
        await page.waitForURL((url) => url.pathname === DEV_QUALITY_ROUTE)
        await expectHeading(page, '测试总览')
        await assertSelectedMenu('验证总览')
        await page.goBack()
        await page.getByText('1. 采购步骤', { exact: true }).waitFor()
        await assertSelectedMenu('执行与证据')
        await page.setViewportSize({ width: 1100, height: 800 })
        await assertNoHorizontalOverflow(page, '链路唯一选择入口与窄窗口')
        const returnLink = page.getByRole('link', { name: '返回测试总览', exact: true })
        const reloadReport = page.getByRole('button', { name: '重新读取', exact: true })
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
        await assertNoHorizontalOverflow(page, '文档检索页头窄窗口')
        await page.setViewportSize({ width: 1440, height: 900 })
        await assertDevDocsDirectorySpace(page, assert)
        const searchScope = page.getByRole('group', { name: '项目文档搜索范围', exact: true })
        for (const label of ['仅标题', '全部']) {
          await searchScope.getByRole('button', { name: label, exact: true }).click()
          await searchScope.getByRole('button', { name: label, exact: true, pressed: true }).waitFor()
        }
        const selector = '[aria-label="项目文档层级"]'
        const selectedLifecycle = page.locator(
          `${selector} .erp-segmented-item-selected`
        )
        for (const target of [1, 2, 0, 2, 1, 0]) {
          await verifySlidingMotion(page, assert, selector, target)
        }
        await page.goBack()
        await selectedLifecycle.filter({ hasText: /^评审与参考$/u }).waitFor()
        assert.equal(await selectedLifecycle.innerText(), '评审与参考')
        await page.goForward()
        await selectedLifecycle.filter({ hasText: /^当前$/u }).waitFor()
        assert.equal(await selectedLifecycle.innerText(), '当前')
        await page.reload()
        await page.locator(`${selector} [data-sliding-ready="true"]`).waitFor()
        assert.equal(await selectedLifecycle.innerText(), '当前')
        const search = page.getByRole('textbox', { name: '搜索项目文档' })
        await search.fill('不存在的文档检索内容 navigation-no-result')
        await search.press('Enter')
        await page
          .getByText('没有匹配的文档，阅读操作已隐藏', { exact: true })
          .waitFor()
        await verifySlidingMotion(page, assert, selector, 1)
        assert.equal(await search.inputValue(), '', '切换层级清除当前搜索')
        await verifySlidingMotion(page, assert, selector, 0)
        const source = 'docs/engineering/跨层公共契约与生成规范.md'
        await page.setViewportSize({ width: 1920, height: 1080 })
        await page.goto(
          new URL(
            `${DEV_DOCS_ROUTE}?path=${encodeURIComponent(source)}`,
            page.url()
          ).href
        )
        const diagrams = page.locator(
          '.erp-dev-docs-markdown .erp-markdown-mermaid'
        )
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
        assert(
          await diagrams
            .first()
            .locator('.erp-markdown-mermaid__viewport')
            .evaluate((node) => node.scrollWidth <= node.clientWidth + 2)
        )
      }
      if (item.route === DEV_DOCS_ROUTE) {
        const keyword = '仅在未打开归档正文中的检索探针'
        await page.route('**/docs/archive/progress-2026-10-10-before-task-governance.md*', (route) => route.fulfill({
          contentType: 'application/javascript',
          body: `export default ${JSON.stringify(createDevDocsReadingFixture(keyword))}`,
        }))
        await page.locator('[aria-label="项目文档层级"]').getByText('历史', { exact: true }).click()
        await page.getByRole('textbox', { name: '搜索项目文档' }).fill(keyword)
        await page.getByRole('textbox', { name: '搜索项目文档' }).press('Enter')
        await page.getByText('归档全文检索探针', { exact: true }).waitFor()
        assert.equal(await page.getByText('没有匹配的文档', { exact: true }).count(), 0)
        await verifyDevDocsReadingNavigation(page, assert)
      }
      if (item.route === DEV_PERMISSION_RELATIONSHIPS_ROUTE) {
        assert.equal(await page.getByRole('tab', { name: '关系图', exact: true }).getAttribute('aria-selected'), 'true')
        assert((await page.locator('.erp-permission-relationship > .ant-alert-warning').count()) <= 1, '权限读取问题集中显示，避免重复警告')
        await page.getByRole('tab', { name: '关系图', exact: true }).click()
        await verifyMermaidViewer(
          page,
          page.locator('.erp-permission-relationship .erp-markdown-mermaid'),
          assert
        )
      }
      if (item.route === DEV_PRODUCT_CORE_ROUTE) {
        await page.getByRole('heading', { name: 'ERP 业务全景', exact: true }).waitFor()
        await page.getByRole('tab', { name: '能力清单', exact: true }).click()
        await verifyProductCoreLayout(page, { assertNoHorizontalOverflow })
        const filters = page.locator('.erp-dev-product-core-filters .erp-filter-chip')
        await filters.nth(1).click()
        await page.waitForFunction(() => document.querySelectorAll('.erp-dev-product-core-filters .erp-filter-chip')[1]?.getAttribute('aria-pressed') === 'true')
        assert.equal(new URL(page.url()).searchParams.get('status'), 'entered')
        assert.equal(await filters.nth(1).getAttribute('aria-pressed'), 'true')
        await page.reload()
        await page.waitForFunction(() => document.querySelectorAll('.erp-dev-product-core-filters .erp-filter-chip')[1]?.getAttribute('aria-pressed') === 'true')
        assert.equal(await filters.nth(1).getAttribute('aria-pressed'), 'true')
        assert((await page.locator('.erp-dev-product-core-group').evaluateAll((groups) => groups.every((group) => group.dataset.membership === 'entered'))), '筛选与返回必须保持同一能力范围')
        assert.equal(await page.getByRole('dialog').count(), 0, '默认能力目录不同时铺开详情')
        const capability = page.locator('.erp-dev-product-core-group button').nth(2)
        const name = await capability.innerText()
        await capability.click()
        assert.equal(new URL(page.url()).searchParams.get('capability'), name)
        await page.getByRole('region', { name: '当前能力详情', exact: true }).getByRole('heading', { name, exact: true }).waitFor()
        await page.reload()
        const detail = page.getByRole('region', { name: '当前能力详情', exact: true })
        await detail.waitFor()
        await detail.getByRole('heading', { name: '当前边界', exact: true }).waitFor()
        const nextCapability = page.locator('.erp-dev-product-core-group button').nth(3)
        const nextName = await nextCapability.innerText()
        await nextCapability.click()
        await detail.getByRole('heading', { name: nextName, exact: true }).waitFor()
        assert.equal(await page.getByRole('dialog').count(), 0, '能力目录与详情直接联动，不阻断下一项')
        await detail.getByRole('button', { name: '收起能力详情', exact: true }).click()
        await detail.waitFor({ state: 'hidden' })
        assert.equal(new URL(page.url()).searchParams.get('status'), 'entered')
        assert.equal(new URL(page.url()).searchParams.has('capability'), false)
        const catalogFits = await page.locator('.erp-dev-product-core-groups').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)
        assert(catalogFits, '能力目录不依赖横向滚动')
        await verifyProductCoreRelations(page, { assertNoHorizontalOverflow })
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
        await page.getByRole('link', { name: '正式工作台入口', exact: true }).click()
        const usage = page.getByRole('table').filter({ hasText: '节点输入输出端口' })
        await usage.waitFor()
        assert.equal(await usage.locator('tbody tr').count(), 18)
        const link = usage.getByRole('link', { name: '采购到货交检的上下游与来源', exact: true })
        await link.click()
        await page.getByRole('dialog', { name: '规则与验证', exact: true }).getByRole('tab', { name: '上下游与来源', selected: true }).waitFor()
        await page.goBack()
        await usage.waitFor()
        const sidebar = page.getByRole('navigation', { name: '开发页面导航', exact: true })
        await sidebar.getByRole('link', { name: '接口与数据', exact: true }).click()
        const toolViews = page.getByRole('navigation', { name: '接口与数据视图', exact: true })
        await toolViews.getByRole('link', { name: '采购表关系', exact: true }).click()
        await page.getByRole('button', { name: '采购入库明细', exact: true }).click()
        const fields = page.getByRole('link', { name: '查看采购入库明细字段与约束', exact: true })
        assert.equal(await fields.getAttribute('target'), null)
        await fields.click()
        await page.waitForURL((url) => url.pathname === DEV_DOCS_ROUTE && url.hash === '#table-purchase-receipt-items')
        await page.goBack()
        await fields.waitFor()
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
      path: DEV_PRODUCT_CORE_ROUTE,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: installPermissionRelationshipMock,
      verify: async (page) => {
        const tab = (name) => page.getByRole('tab', { name, exact: true })
        const surface = page.locator('.erp-chain-design__surface:visible')
        const handoffs = page.getByRole('table', { name: '跨链关系精确清单', exact: true })
        await page.getByRole('heading', { name: 'ERP 业务全景', exact: true }).waitFor()
        assert.equal(await surface.locator('[data-overview-card=true]').count(), 11)
        assert.equal(await surface.locator('[data-design-edge]').count(), 2)
        await page.getByText('全部跨链关系 · 18', { exact: true }).click()
        await page.waitForFunction(() => document.querySelectorAll('.erp-chain-design__surface [data-design-edge]').length === 18)
        await page.locator('summary').filter({ hasText: '跨链关系精确清单' }).click()
        assert.equal(await handoffs.locator('tbody tr').count(), 18)
        await page.getByRole('button', { name: '查看步骤：采购下单到入库应付', exact: true }).click()
        const openChain = page.getByRole('link', { name: '进入流程探索', exact: true })
        await openChain.click()
        await page.getByRole('button', { name: '返回 业务地图', exact: true }).click()
        await openChain.waitFor()
        await page.waitForFunction(() => document.querySelectorAll('.erp-chain-design__surface [data-design-edge]').length === 18)
        await assertNoHorizontalOverflow(page, '1440 工作台能力地图')
        await page.setViewportSize({ width: 1024, height: 768 })
        await assertNoHorizontalOverflow(page, '1024 工作台能力地图')
        const globalSearch = page.getByRole('button', { name: '打开全局搜索', exact: true })
        await globalSearch.click()
        await page.getByRole('searchbox', { name: '搜索工作台', exact: true }).fill('补换待收记录')
        await page.getByRole('region', { name: '节点与单据定义', exact: true }).getByRole('link', { name: '补换待收记录', exact: true }).click()
        await tab('标准节点库').and(page.locator('[aria-selected="true"]')).waitFor()
        const node = page.getByRole('dialog', { name: '补换待收记录', exact: true })
        await node.getByRole('button', { name: '在业务链中定位', exact: true }).waitFor()
        await node.getByRole('button', { name: '关闭', exact: true }).click()
        await assertNoHorizontalOverflow(page, '1024 标准节点库')
        await page.goto(new URL('/__dev/integration?view=architecture', page.url()).href)
        await page.getByRole('heading', { name: '采购入库请求时序', exact: true }).waitFor()
        await tab('ERD 实体关系').click()
        await page.getByRole('button', { name: '库存流水', exact: true }).click()
        await page.getByRole('link', { name: '查看库存流水字段与约束', exact: true }).waitFor()
        await tab('数据血缘').click()
        await page.getByRole('link', { name: '在采购链中定位本节点', exact: true }).waitFor()
        await page.goto(new URL('/__dev/project-skills', page.url()).href)
        await tab('页面说明检查').click()
        await page.getByRole('heading', { name: '页面说明检查范围', exact: true }).waitFor()
        await tab('说明检查结果').click()
        await page.getByRole('heading', { name: '页面说明覆盖', exact: true }).waitFor()
        await page.goto(new URL('/__dev/visualization', page.url()).href)
        await tab('语义与样式').click()
        await page.waitForURL((url) => url.hash === '#visual-semantics')
        await tab('交互规范').click()
        await page.waitForURL((url) => url.hash === '#visual-interaction')
        await page.goto(new URL(DEV_TASK_HANDLING_ROUTE, page.url()).href)
        await tab('岗位职责').click()
        await tab('关系图').and(page.locator('[aria-selected="true"]')).waitFor()
        assert.equal(await page.getByRole('dialog', { name: /岗位职责/u }).count(), 0)
        await tab('责任矩阵').click()
        await tab('责任矩阵').and(page.locator('[aria-selected="true"]')).waitFor()
        await assertNoHorizontalOverflow(page, '1024 工作台正文视图')
      },
    },
    {
      name: 'dev-workbench-journeys-desktop',
      path: '/__dev',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const writes = []
        page.on('request', (request) => {
          if (!['GET', 'HEAD'].includes(request.method()) && new URL(request.url()).pathname.startsWith('/__dev/api/')) writes.push(request.method())
        })
        const cards = page.locator('.erp-dev-journey-card')
        const cardGeometry = () => cards.evaluateAll((elements) => elements.map((element) => {
          const { x, y, bottom } = element.getBoundingClientRect()
          return { x, y, bottom }
        }))
        for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }]) {
          await page.setViewportSize(viewport)
          const boxes = await cardGeometry()
          assert.equal(boxes.length, 4)
          assert(boxes[0].x < boxes[1].x && boxes[0].y === boxes[1].y)
          assert(boxes[2].y > boxes[0].y && boxes[3].bottom < viewport.height)
          assert.equal(await page.getByRole('navigation', { name: '常用工具直达' }).getByRole('link').count(), 6)
          await assertNoHorizontalOverflow(page, `任务入口 ${viewport.width}`)
        }
        const bar = page.getByRole('region', { name: '当前任务', exact: true })
        for (const journey of DEV_WORKBENCH_JOURNEYS) {
          const start = page.getByRole('button', { name: `开始${journey.label}`, exact: true })
          await start.click()
          for (const [index, step] of journey.steps.entries()) {
            const target = typeof step.to === 'string' ? new URL(step.to, page.url()).pathname : step.to.pathname
            await page.waitForURL((url) => url.pathname === target)
            await bar.locator('li[aria-current="step"]').getByText(step.label, { exact: true }).waitFor()
            await page.locator('h1:visible').waitFor()
            await assertNoHorizontalOverflow(page, `${journey.label} · ${step.label}`)
            if (journey.key === 'delivery-readiness' && index === 0) {
              const checklist = page.getByRole('table', { name: '交付准备清单', exact: true })
              await checklist.waitFor()
              assert.equal(await checklist.locator('tbody tr').count(), 8)
            }
            const next = journey.steps[index + 1]
            if (next) await bar.getByRole('button', { name: next.label, exact: true }).click()
          }
          await page.reload()
          await bar.locator('li[aria-current="step"]').getByText(journey.steps.at(-1).label, { exact: true }).waitFor()
          await bar.getByRole('button', { name: '上一处', exact: true }).click()
          await bar.locator('li[aria-current="step"]').getByText(journey.steps.at(-2).label, { exact: true }).waitFor()
          await bar.getByRole('button', { name: '回到起点', exact: true }).click()
          await start.waitFor()
          await page.waitForFunction((label) => document.activeElement?.getAttribute('aria-label') === label, `开始${journey.label}`)
        }
        await page.getByRole('tab', { name: '最近活动', exact: true }).click()
        await page.getByRole('table', { name: '最近打开的工作台视图' }).getByRole('link', { name: '环境核验', exact: true }).waitFor()
        assert.deepEqual(writes, [], '任务导航只读取当前工具及正式证据')
      },
    },
    {
      name: 'dev-workbench-tool-views-desktop',
      path: '/__dev/flow-explorer',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installPermissionRelationshipMock(page)
        await installTestingCiFixtures(page)
        await page.route('**/rpc/operational_fact', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'list_finance_facts') return route.fallback()
          await route.fulfill({
            json: {
              jsonrpc: '2.0',
              id,
              result: styleRpcResult(stylePaginatedRpcData([], 'finance_facts', params)),
            },
          })
        })
      },
      verify: async (page) => {
        const sidebar = page.getByRole('navigation', { name: '开发页面导航', exact: true })
        const flow = page.getByRole('tablist', { name: '流程探索视图', exact: true })
        await flow.getByRole('tab', { name: '设计草稿', exact: true }).click()
        await page.getByRole('tab', { name: '设计草稿', selected: true }).waitFor()
        await page.getByRole('button', { name: '新建空白视图', exact: true }).waitFor()
        await page.reload()
        await page.getByRole('tab', { name: '设计草稿', selected: true }).waitFor()
        await flow.getByRole('tab', { name: '履约与关系', exact: true }).click()
        await page.waitForURL((url) => url.pathname === DEV_STATUS_FLOWS_ROUTE)
        await page.goto(new URL(`${DEV_STATUS_FLOWS_ROUTE}?view=chain&chain=all`, page.url()).href)
        const fulfillmentTab = flow.getByRole('tab', { name: '履约与关系', exact: true })
        await expect(fulfillmentTab).toHaveAttribute('aria-selected', 'true')
        const observatoryHeader = page.locator('.erp-dev-flow-header')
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
          const [headerBox, tabsBox, definitionsBox, exportBox, searchBox] = await Promise.all(
            [observatoryHeader, flow, definitions, exportButton, globalSearch].map((locator) => locator.boundingBox())
          )
          assert(Math.abs(definitionsBox.y - exportBox.y) <= 1 && definitionsBox.x < exportBox.x, `${width}px 两个操作始终同行`)
          assert.equal(definitionsBox.y >= tabsBox.y + tabsBox.height, width === 640, `${width}px 操作组按空间换行`)
          assert(searchBox.x - exportBox.x - exportBox.width >= 12 && searchBox.x + searchBox.width < headerBox.x + headerBox.width, `${width}px 页内操作与右侧全局搜索分隔`)
          await assertNoHorizontalOverflow(page, `${width}px ${viewName}`)
        }
        for (const width of [1440, 1280, 640]) await verifyActionLayout(width, '履约与关系')
        await definitions.click()
        const definitionsDrawer = page.getByRole('dialog', { name: '搜索定义', exact: true })
        await expect(definitionsDrawer.getByRole('textbox')).toBeVisible()
        await definitionsDrawer.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(definitionsDrawer).toBeHidden()
        await exportButton.hover()
        const exportOptions = page.getByRole('menuitem')
        await expect(exportOptions).toHaveText(['当前视图 · 打印 / 保存 PDF', '客户校对稿…'])
        await page.mouse.move(0, 0)
        await expect(exportOptions).toHaveCount(0)
        await page.setViewportSize({ width: 1440, height: 900 })
        await flow.getByRole('tab', { name: '实例跟踪', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('view') === 'tracking')
        await expect(flow.getByRole('tab', { name: '实例跟踪', exact: true })).toHaveAttribute('aria-selected', 'true')
        const trackingTabs = page.getByRole('tablist', { name: '关联信息类型', exact: true })
        const relatedTasks = trackingTabs.getByRole('tab', { name: '关联任务', exact: true })
        const taskLookup = page.locator('#dev-flow-task-search')
        await expect(relatedTasks).toHaveAttribute('aria-selected', 'true')
        await expect(taskLookup).toBeVisible()
        for (const width of [1440, 640]) await verifyActionLayout(width, '实例跟踪')
        const globalSearchTrigger = globalSearch.getByRole('button', { name: '打开全局搜索', exact: true })
        await globalSearchTrigger.click()
        const globalSearchDrawer = page.getByRole('dialog', { name: '全局搜索', exact: true })
        await expect(globalSearchDrawer).toBeVisible()
        await globalSearchDrawer.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(globalSearchDrawer).toBeHidden()
        const trackingStrip = await trackingTabs.elementHandle()
        const trackingStripBox = await trackingTabs.boundingBox()
        const actionBox = await viewTools.boundingBox()
        assert(actionBox.y + actionBox.height < trackingStripBox.y, '二级页签在页头操作组下方')
        for (const [label, view] of [
          ['协同记录', 'workflow'], ['流程轨迹', 'runtime'], ['财务记录', 'finance_records'], ['关联任务', 'tracking'],
        ]) {
          const tab = trackingTabs.getByRole('tab', { name: label, exact: true })
          await tab.click()
          await expect(tab).toHaveAttribute('aria-selected', 'true')
          assert.equal(new URL(page.url()).searchParams.get('view'), view)
          await expect(taskLookup).toHaveCount(view === 'finance_records' ? 0 : 1)
          for (const name of ['搜索定义', '导出']) {
            await expect(page.getByRole('button', { name, exact: true, includeHidden: true })).toHaveCount(1)
          }
          const nextStripBox = await trackingTabs.boundingBox()
          const nextActionBox = await viewTools.boundingBox()
          assert(Math.abs(nextStripBox.y - trackingStripBox.y) <= 1 && Math.abs(nextStripBox.width - trackingStripBox.width) <= 1, '二级页签切换保持导航位置与宽度')
          assert(Math.abs(nextActionBox.x - actionBox.x) <= 1 && Math.abs(nextActionBox.y - actionBox.y) <= 1, '二级页签切换保持页头操作位置')
        }
        assert(await trackingStrip.evaluate((node) => node.isConnected), '二级页签持续挂载')
        for (const button of actionButtons) assert(await button.evaluate((node) => node.isConnected), '视图与尺寸切换保留同一按钮')
        await page.setViewportSize({ width: 1440, height: 900 })
        const trackingURL = page.url()
        await definitions.click()
        const definitionInput = definitionsDrawer.getByRole('textbox')
        await definitionInput.fill('销售订单')
        await definitionInput.press('Enter')
        await definitionsDrawer.getByRole('button', { name: /source\.sales_order$/u }).click()
        await expect(page.locator('[data-selected-flow="source.sales_order"]')).toBeVisible()
        await page.getByRole('button', { name: '返回 实例跟踪', exact: true }).click()
        await expect(page).toHaveURL(trackingURL)
        await expect(relatedTasks).toHaveAttribute('aria-selected', 'true')
        await expect(taskLookup).toBeVisible()
        await fulfillmentTab.click()
        await expect(fulfillmentTab).toHaveAttribute('aria-selected', 'true')
        await expect(definitions).toBeVisible()
        await expect(exportButton).toBeVisible()
        await sidebar.getByRole('link', { name: '规则与事实', exact: true }).click()
        const rulesHeader = page.locator('.erp-dev-flow-header')
        const ruleViews = rulesHeader.getByRole('tablist', { name: '规则与事实视图', exact: true })
        const ruleTools = rulesHeader.getByRole('group', { name: '规则视图工具', exact: true })
        const ruleDefinitions = ruleTools.getByRole('button', { name: '搜索定义', exact: true })
        const ruleExport = ruleTools.getByRole('button', { name: '导出', exact: true })
        for (const name of ['审批流程', '业务事实', '财务口径', '状态流转']) {
          const tab = ruleViews.getByRole('tab', { name, exact: true })
          await tab.click()
          await expect(tab).toHaveAttribute('aria-selected', 'true')
          await expect(ruleDefinitions).toBeVisible()
          await expect(ruleExport).toBeVisible()
        }
        await expect(ruleTools).toHaveCSS('border-inline-end-width', '1px')
        await sidebar.getByRole('link', { name: '岗位与任务', exact: true }).click()
        const roles = page.getByRole('tablist', { name: '岗位与任务视图', exact: true })
        await roles.getByRole('tab', { name: '办理规则', exact: true }).click()
        await page.getByRole('region', { name: '必填与选填', exact: true }).waitFor()
        await roles.getByRole('tab', { name: '岗位职责', exact: true }).click()
        await page.getByRole('button', { name: '岗位职责', exact: true }).click()
        const responsibilities = page.getByRole('dialog', { name: / · 岗位职责$/u })
        await responsibilities.waitFor()
        await responsibilities.getByRole('button', { name: '关闭', exact: true }).click()
        await page.goto(new URL(`${DEV_PERMISSION_RELATIONSHIPS_ROUTE}?target=finance&q=销售&tab=details`, page.url()).href)
        await roles.getByRole('tab', { name: '菜单权限', exact: true }).click()
        await page.getByRole('tab', { name: '菜单权限', exact: true, selected: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('target'), 'finance')
        assert.equal(new URL(page.url()).searchParams.get('q'), '销售')
        await roles.getByRole('tab', { name: '岗位职责', exact: true }).click()
        await page.getByRole('button', { name: '岗位职责', exact: true }).click()
        await page.getByRole('dialog', { name: '财务 · 岗位职责', exact: true }).waitFor()
        await responsibilities.getByRole('button', { name: '关闭', exact: true }).click()
        await responsibilities.waitFor({ state: 'hidden' })
        await sidebar.getByRole('link', { name: '验证总览', exact: true }).click()
        const validation = page.getByRole('tablist', { name: '验证总览视图', exact: true })
        await validation.getByRole('tab', { name: '测试指引', exact: true }).click()
        await page.getByRole('heading', { name: '测试指引', exact: true, level: 1 }).waitFor()
        await sidebar.getByRole('link', { name: '版本与环境', exact: true }).click()
        const delivery = page.getByRole('tablist', { name: '版本与环境视图', exact: true })
        await delivery.getByRole('tab', { name: '环境核验', exact: true }).click()
        const environmentHeader = page.locator('.erp-dev-page-header').filter({ has: page.getByRole('heading', { level: 1, name: '版本与环境', exact: true }) })
        await environmentHeader.getByRole('tablist', { name: '版本与环境视图', exact: true }).getByRole('tab', { name: '环境核验', exact: true }).and(page.locator('[aria-current="page"]')).waitFor()
        assert.equal(await page.getByRole('tablist', { name: 'CI 与服务器视图', exact: true }).count(), 0)
        assert.equal(await delivery.count(), 1)
        await page.getByRole('main').getByRole('table', { name: '目标服务器验证结果', exact: true }).waitFor()
        assert.equal(await sidebar.getByRole('link', { name: '版本与环境', exact: true }).getAttribute('aria-current'), 'page')
        assert.equal(new URL(page.url()).searchParams.get('section'), 'targets')
        await assertNoHorizontalOverflow(page, '合并工具视图')
      },
    },
    {
      name: 'dev-testing-ci-results-desktop-light',
      path: `${DEV_TESTING_ROUTE}?view=overview`,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: installTestingCiFixtures,
      verify: (page) => verifyTestingCiResults(page, assert, assertNoHorizontalOverflow),
    },
    createTestingReportLayoutScenario({ assert, assertNoHorizontalOverflow }),
  ]
}

function createTestingReportLayoutScenario({ assert, assertNoHorizontalOverflow }) {
  const counts = { total: 100, executed: 100, passed: 100, failed: 0, skipped: 0 }
  const scenarios = Array.from({ length: 10 }, (_, index) => ({
    id: `scenario-${index + 1}`,
    label: `对账核对场景 ${index + 1}`,
    status: index === 9 ? 'failed' : 'passed',
    package: 'example.com/quality/settlement',
    matchedTests: Array.from({ length: 12 }, (_, test) => `TestSettlement${index + 1}_${test + 1}`),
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
      const evidenceCatalog = testingPageTabs(page, '本地覆盖报告')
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
      await goDetails.getByText(report.codeCoverage.go.evidence[0], { exact: true }).waitFor()
      await assertNoHorizontalOverflow(page, '长证据路径按需查看')
      await closeTestingDetails(page)
      const reportInfo = await openTestingDetails(page, coverage.getByRole('button', { name: '报告信息', exact: true }), '覆盖报告信息')
      await reportInfo.getByText(report.repository.fingerprint, { exact: true }).waitFor()
      await closeTestingDetails(page)
      await evidenceCatalog.getByRole('tab', { name: /^业务场景/u }).click()
      await coverage.getByRole('button', { name: '查看 财务 场景与证据', exact: true }).click()
      const domain = page.getByRole('dialog', { name: '业务域场景与证据', exact: true })
      const result = domain.getByRole('region', { name: '场景执行结果', exact: true })
      await result.waitFor()
      assert.equal(await result.locator('.ant-table-row').count(), 8)
      assert.equal(await result.getByText('TestSettlement1_1', { exact: true }).count(), 0)
      await result.locator('.ant-table-pagination .ant-pagination-next button').click()
      await result.getByRole('button', { name: '查看 对账核对场景 10 执行记录', exact: true }).click()
      const currentRecord = result.getByRole('region', { name: '对账核对场景 10 · 执行记录', exact: true })
      await currentRecord.getByText('TestSettlement10_1', { exact: true }).waitFor()
      assert.equal(await currentRecord.getByText('TestSettlement10_12', { exact: true }).count(), 0)
      await currentRecord.getByRole('button', { name: '下一页', exact: true }).click()
      await currentRecord.getByText('TestSettlement10_12', { exact: true }).waitFor()
      await result.getByRole('checkbox', { name: '仅看未通过场景', exact: true }).check()
      assert.equal(await result.locator('.ant-table-row').count(), 1)
      await assertNoHorizontalOverflow(page, '覆盖场景与用例精确分页')
      await closeTestingDetails(page)
      assert.deepEqual(await evidenceCatalog.getByRole('tab').allTextContents(), ['代码覆盖', '业务场景', '门禁结果', '运行与验收'])
      await evidenceCatalog.evaluate((node) => { node.dataset.qaOriginalTabs = 'true' })
      await evidenceCatalog.getByRole('tab', { name: '运行与验收', exact: true }).click()
      await coverage.getByText('当前报告没有该类证据。', { exact: true }).waitFor()
      for (const label of ['业务场景', '门禁结果', '代码覆盖']) {
        const name = new RegExp(`^${label}`, 'u')
        await evidenceCatalog.getByRole('tab', { name }).click()
        await evidenceCatalog.getByRole('tab', { name, selected: true }).waitFor()
        assert.equal(await page.getByRole('region', { name: '服务器测试与交付证据', exact: true }).count(), 0, '报告目录不重复挂载服务器证据')
        if (label === '门禁结果') await coverage.getByText('必做缺证', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, label)
      }
      report.acceptance.postgres = { status: 'blocked', blocked: 1, note: '隔离数据库不可用。' }
      await reload()
      await evidenceCatalog.getByRole('tab', { name: /^运行与验收/u }).click()
      const acceptance = coverage.getByRole('region', { name: '运行与验收', exact: true })
      await acceptance.getByText('隔离数据库不可用。', { exact: true }).waitFor()
      assert.equal(await acceptance.getByRole('article').count(), 1)
      assert.equal(await acceptance.getByText('未采集', { exact: true }).count(), 0)
      await evidenceCatalog.getByRole('tab', { name: /^代码覆盖/u }).click()
      await source.getByText('历史隔离验证', { exact: true }).click()
      await snapshotSelected(coverage)
      const coverageURL = page.url()
      assert.equal(await evidenceCatalog.getAttribute('data-qa-original-tabs'), 'true', '证据和来源切换均保留页头节点')
      const rulesLink = page.getByRole('navigation', { name: '用例与覆盖视图', exact: true }).getByRole('link', { name: '关键测试用例', exact: true })
      await rulesLink.click()
      await page.getByRole('region', { name: '关键规则与发布门禁', exact: true }).waitFor()
      assert.equal(await rulesLink.getAttribute('aria-current'), 'page')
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
          await reloadCoverage.waitFor()
          await reloadDatabase.waitFor()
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
      await rules.getByText('清理已读回', { exact: true }).waitFor()
      assert.equal(await rules.getByText('正在查看历史隔离验证', { exact: true }).count(), 0, '历史来源选中状态只显示一次')
      assert.equal(await rules.locator('.erp-workbench-facts dt').count(), 2, '覆盖与数据库结果各有一项身份')
      const rulesURL = page.url()
      const rulesHeader = rules.getByRole('columnheader', { name: '关键规则', exact: true })
      for (const [width, budget] of [[1280, 145], [1024, 205]]) {
        await page.setViewportSize({ width, height: 720 })
        const heading = await page.locator('.erp-dev-testing-header').boundingBox()
        const table = await rulesHeader.boundingBox()
        const search = await ruleSearch.boundingBox()
        const reloadBounds = await reloadDatabase.boundingBox()
        const distance = table.y - heading.y - heading.height
        assert(distance <= budget, `${width}px 下证据带之后即见规则表，实测间距 ${distance}px`)
        if (width === 1280) assert(Math.abs(search.y + search.height / 2 - reloadBounds.y - reloadBounds.height / 2) <= 2, '搜索与数据库重读在同一行')
        await assertNoHorizontalOverflow(page, `关键用例证据带 ${width}px`)
      }
      const reportReadsBefore = coverageReads
      databaseUnavailable = true
      await reloadDatabase.click()
      await rules.getByRole('alert').getByText('数据库场景证据读取失败，请重新读取；规则与测试关联仍可查看。', { exact: true }).waitFor()
      assert.equal(await rules.getByText('清理已读回', { exact: true }).count(), 0)
      databaseUnavailable = false
      await reloadDatabase.click()
      await rules.getByText('清理已读回', { exact: true }).waitFor()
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
      await openTestingGuide(page)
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
    await page.getByRole('navigation', { name: '执行与证据视图', exact: true }).getByRole('link', { name: '历史验证记录', exact: true }).click()
    const archiveTabs = testingPageTabs(page, '历史验证记录')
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
