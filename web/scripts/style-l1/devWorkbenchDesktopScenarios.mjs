import { installIntegrationWorkspaceMock, verifyIntegrationWorkspace, verifyProjectGraphDirectory } from './devProjectGraphAssertions.mjs'
import { DEV_HUB_ITEMS } from '../../src/dev-workbench/config/devHub.mjs'
import { TASK_HANDLING_ROWS } from '../../src/dev-workbench/config/devTaskHandling.mjs'
import { ROLE_DISPLAY_NAMES } from '../../src/erp/utils/roleKeys.mjs'
import { installPermissionRelationshipMock } from './permissionRelationshipScenarios.mjs'
import { assertMermaidFits, fitMermaidDiagram, switchMermaidLayout, verifyMermaidViewer, verifyMermaidDarkTheme, waitForMermaidFit } from './mermaidViewerAssertions.mjs'
import {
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
  DEV_WORKSPACE_NAV_ITEMS,
} from '../../src/dev-workbench/config/devRoutes.mjs'
import { verifyMobileNavigationMotion as verifySlidingMotion } from './slidingMotionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertDevDocsDirectorySpace, createDevDocsReadingFixture, verifyDevDocsReadingNavigation, verifyDevDocsScopeHelp } from './devDocsLayoutAssertions.mjs'
import { installMissingTestingCoverage, testingCategory, testingTree, verifyTestingCiResults, verifyTestingOverview } from './devTestingOverviewAssertions.mjs'
import { openTestingDetails, closeTestingDetails } from './devTestingDetailsActions.mjs'
import { verifyProductCoreLayout, verifyProductCoreRelations } from './devProductCoreAssertions.mjs'

const SPECIALIZED_ROUTES = new Set([
  DEV_BUSINESS_USABILITY_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
])

const DESKTOP_HEADING_BY_ROUTE = Object.freeze({
  '/__dev': '总览',
  [DEV_TESTING_ROUTE]: '测试验证',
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
        : [DEV_TESTING_ROUTE, DEV_QUALITY_ROUTE].includes(item.route)
          ? { beforeNavigate: async (page) => {
              await installMissingTestingCoverage(page)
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
        const tabSelector = '.erp-dev-task-handling__tabs'
        const listTab = page.getByRole('tab', { name: '任务清单', exact: true })
        const rulesTab = page.getByRole('tab', { name: '操作与填写规则', exact: true })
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
        const approvalRow = page.locator('[data-row-key="process/sales_order_acceptance/order_approval"]')
        assert.match(await approvalRow.innerText(), /审批通过 \/ 审批退回/u)
        const header = page.locator('.erp-dev-task-handling__header')
        const before = await header.boundingBox()
        const filter = page.getByRole('region', { name: '任务清单', exact: true }).getByRole('button', { name: /^筛选/u })
        const panel = page.getByRole('dialog', { name: '筛选条件', exact: true })
        const clear = panel.locator('header').getByRole('button', { name: '清空筛选', exact: true })
        const dismiss = panel.locator('footer').getByRole('button', { name: '收起', exact: true })
        const filterBefore = await filter.boundingBox()
        const openFilters = async () => {
          if (await filter.getAttribute('aria-expanded') === 'false') await filter.click()
          await panel.waitFor()
        }
        const filterOption = (group, option) => panel
          .getByRole('group', { name: group, exact: true })
          .getByRole('button', { name: option, exact: true })
        const clearFilters = async () => {
          await openFilters()
          await clear.click()
          for (const group of ['办理岗位', '办理类型', '手机支持']) {
            await filterOption(group, '不限').and(page.locator('[aria-pressed="true"]')).waitFor()
          }
        }
        const chooseFilter = async (group, option) => {
          await openFilters()
          const choice = filterOption(group, option)
          await choice.click()
          await choice.and(page.locator('[aria-pressed="true"]')).waitFor()
        }
        assert.equal(await filter.getAttribute('aria-expanded'), 'false')
        assert.equal(await page.getByRole('button', { name: '清空筛选', exact: true }).count(), 0)
        assert.equal(await page.getByRole('group', { name: '办理岗位', exact: true }).count(), 0)
        await openFilters()
        assert.equal(await clear.count(), 1)
        assert.equal(await clear.isEnabled(), false)
        assert.deepEqual(await panel.getByRole('group').evaluateAll((groups) => groups.map((group) => group.getAttribute('aria-label'))),
          ['办理岗位', '办理类型', '手机支持'])
        assert.equal(await panel.locator('button[aria-pressed="true"] .anticon-check').count(), 3)
        await dismiss.press('Escape')
        await panel.waitFor({ state: 'hidden' })
        assert(await filter.evaluate((button) => document.activeElement === button))
        assert.equal(await listTab.getAttribute('aria-selected'), 'true')
        assert.deepEqual(await page.locator('.erp-dev-task-catalog').getByRole('columnheader').allTextContents(),
          ['办理事项', '办理岗位', '办理类型', '本次办理', '审批与交接', '电脑', '手机'])
        for (const [key, label] of Object.entries(ROLE_DISPLAY_NAMES)) {
          await chooseFilter('办理岗位', label)
          await page.waitForFunction(({ roleKey, roleLabel }) => {
            const rows = [...document.querySelectorAll('.erp-dev-task-catalog .ant-table-row')]
            return new URL(window.location.href).searchParams.get('role') === roleKey &&
              rows.length > 0 && rows.every((row) => row.children[1]?.textContent.startsWith(roleLabel))
          }, { roleKey: key, roleLabel: label })
          const keys = await page.locator('.erp-dev-task-catalog .ant-table-row').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-row-key')))
          assert.deepEqual(keys, TASK_HANDLING_ROWS.filter((row) => row.roleKeys.includes(key)).map((row) => row.key), `${label} 办理事项缺失或混入其他岗位`)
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
        await expectHeading(page, '任务办理')
        assert.equal(new URL(page.url()).searchParams.get('role'), 'sales')
        assert.equal(await filter.getAttribute('aria-expanded'), 'false')
        assert.equal(await page.locator('.erp-dev-task-filter-summary').innerText(), '业务')
        assert.equal(await page.getByRole('alert').count(), 0)
        await clearFilters()
        assert.equal(new URL(page.url()).searchParams.has('role'), false)
        assert.equal(await filter.getAttribute('aria-expanded'), 'true')
        await chooseFilter('办理类型', '审核决策')
        const rows = page.locator('.erp-dev-task-catalog .ant-table-row')
        for (const role of ['老板', 'PMC', '财务']) await rows.filter({ hasText: role }).first().waitFor()
        await chooseFilter('办理岗位', 'PMC')
        await chooseFilter('手机支持', '仅查看')
        assert.equal(await rows.count(), 0)
        await chooseFilter('手机支持', '不限')
        assert.equal(await rows.count(), 1)
        await page.reload()
        await page.getByRole('button', { name: '订单评审', exact: true }).waitFor()
        assert.equal(await rows.count(), 1)
        assert.equal(await page.getByRole('alert').count(), 0)
        await clearFilters()
        await page.locator('.erp-dev-task-filter-summary').waitFor({ state: 'hidden' })
        for (const [locator, original] of [[header, before], [filter, filterBefore]]) {
          const after = await locator.boundingBox()
          for (const key of ['x', 'y', 'width', 'height']) assert(Math.abs(original[key] - after[key]) <= 1, `页头和筛选操作的 ${key} 不应跳动`)
        }
        await page.setViewportSize({ width: 1024, height: 360 })
        await openFilters()
        await waitForFiniteAnimations(page, { selector: '.erp-anchored-control-popover' })
        const trigger = await filter.boundingBox()
        const popup = await panel.evaluate((element) => {
          const bounds = element.closest('.ant-popover').getBoundingClientRect()
          const titleArea = element.querySelector('header')
          const footer = element.querySelector('footer')
          return {
            top: bounds.top,
            bottom: bounds.bottom,
            actionsFit: titleArea.scrollWidth <= titleArea.clientWidth && footer.scrollWidth <= footer.clientWidth,
          }
        })
        assert(popup.top >= trigger.y + trigger.height && popup.bottom <= 360,
          `短窗口中筛选面板应在入口下方完整显示（入口底部 ${trigger.y + trigger.height}，气泡范围 ${popup.top}–${popup.bottom}）`)
        assert(popup.actionsFit, '短窗口中筛选标题和操作应完整显示')
        await chooseFilter('手机支持', '仅查看')
        const groups = panel.locator('.erp-dev-task-filter-panel__groups')
        assert(await groups.evaluate((element) => element.scrollTop > 0), '短窗口中应能在面板内滚动到靠后的筛选选项')
        await clearFilters()
        await assertNoHorizontalOverflow(page)
        await dismiss.click()
        await panel.waitFor({ state: 'hidden' })
        assert(await filter.evaluate((button) => document.activeElement === button))

        await chooseFilter('办理岗位', '仓库')
        await dismiss.click()
        const detail = page.getByRole('button', { name: '材料入库', exact: true })
        await detail.click()
        const selectedSearch = new URL(page.url()).search
        const tableScroll = page.locator('.erp-dev-task-catalog .ant-table-content')
        const scrollLeft = await tableScroll.evaluate((node) => {
          node.scrollLeft = 96
          return node.scrollLeft
        })
        assert(scrollLeft > 0, '验证窄窗口下表内横向滚动的恢复')
        await page.evaluate(() => window.scrollTo({ top: 420, behavior: 'instant' }))
        const scrollTop = await page.evaluate(() => window.scrollY)
        assert(scrollTop > 0, '验证列表恢复前必须实际离开页首')
        assert(Math.abs((await page.locator(tabSelector).getByRole('tablist').boundingBox()).y) <= 1, '滚动后仍能在窗口顶部切换页签')
        await rulesTab.click()
        await inputs.waitFor()
        await waitForFiniteAnimations(page, { selector: tabSelector })
        assert.equal(await page.evaluate(() => window.scrollY), 0)
        await listTab.click()
        await waitForFiniteAnimations(page, { selector: tabSelector })
        const restoredTop = await page.evaluate(() => window.scrollY)
        assert(Math.abs(restoredTop - scrollTop) <= 1, `切回清单应恢复纵向位置 ${scrollTop}，实际为 ${restoredTop}`)
        assert.equal(await tableScroll.evaluate((node) => node.scrollLeft), scrollLeft)
        assert.equal(new URL(page.url()).search, selectedSearch)
        assert.equal(await detail.getAttribute('aria-expanded'), 'true')
        assert.equal(await page.locator('.erp-dev-task-filter-summary').innerText(), '仓库')
        await assertNoHorizontalOverflow(page)
      }
      if (item.route === '/__dev') {
        const nav = page.locator('.erp-dev-workspace-nav')
        for (const entry of DEV_SECONDARY_NAV_ITEMS.filter(
          (entry) => entry.showInNavigation !== false
        )) {
          assert.equal(
            await nav.locator(`a[href="${entry.route}"]`).count(),
            1,
            `${entry.label} 应可直接进入`
          )
        }
        const search = page.getByRole('textbox', { name: '搜索全部开发工具' })
        await search.fill('质量门禁 / Quality Gates')
        await search.press('Enter')
        await page
          .locator('table[aria-label="全部开发工具"] tbody tr')
          .first()
          .waitFor()
        await page.waitForFunction(
          () =>
            document.querySelectorAll(
              'table[aria-label="全部开发工具"] tbody tr'
            ).length === 1
        )
        assert.equal(
          await page
            .locator('table[aria-label="全部开发工具"] tbody tr')
            .count(),
          1
        )
        await page
          .getByRole('button', { name: '置顶质量门禁', exact: true })
          .click()
        await page.reload()
        await search.waitFor()
        assert.equal(await search.inputValue(), '质量门禁 / Quality Gates')
        assert.equal(
          await page
            .getByRole('button', { name: '取消置顶质量门禁', exact: true })
            .getAttribute('aria-pressed'),
          'true'
        )
        await page
          .getByRole('button', { name: '清除筛选', exact: true })
          .click()
        await verifySlidingMotion(
          page,
          assert,
          '.erp-dev-overview-view-tabs',
          1
        )
        assert.equal(
          await page
            .locator('table[aria-label="常用开发工具"] tbody tr')
            .count(),
          1
        )
        await page
          .getByRole('button', { name: '取消置顶质量门禁', exact: true })
          .click()
        await page
          .getByText('还没有常用工具，在全部工具中点击图钉即可添加。')
          .waitFor()
        await verifySlidingMotion(
          page,
          assert,
          '.erp-dev-overview-view-tabs',
          2,
          true
        )
        await page.getByRole('table', { name: '开发工具使用指南' }).waitFor()
        await page
          .getByRole('table', { name: '开发工具使用指南' })
          .getByRole('link', { name: '查阅改动规则', exact: true })
          .click()
        await page.waitForURL(
          (url) =>
            url.pathname === DEV_DOCS_ROUTE &&
            url.searchParams.get('path') === 'docs/项目治理地图.md'
        )
        const governanceHeading = page
          .locator('.erp-dev-docs-reader')
          .getByRole('heading', {
            name: '项目治理地图 / Project Governance Map',
            exact: true,
          })
        await governanceHeading.waitFor()
        await assertNoHorizontalOverflow(page, DEV_DOCS_ROUTE)
        await page.reload()
        await governanceHeading.waitFor()
        await page.goBack()
        await page.getByRole('table', { name: '开发工具使用指南' }).waitFor()
        await verifySlidingMotion(
          page,
          assert,
          '.erp-dev-overview-view-tabs',
          0
        )
        await search.fill('不存在的工具名称')
        await search.press('Enter')
        await page.getByText('没有匹配的工具', { exact: true }).waitFor()
        await page
          .getByRole('button', { name: '清除筛选', exact: true })
          .first()
          .click()
        assert.equal(await page.getByRole('button', { name: '查看质量门禁来源与边界', exact: true }).count(), 0)
        await page
          .locator('.erp-dev-overview-library__toolbar .ant-select-selector')
          .click()
        await page.locator('.ant-select-dropdown [title="测试验证"]').click()
        assert.equal(new URL(page.url()).searchParams.get('group'), 'quality')
        const qualityToolCount = DEV_HUB_ITEMS.filter((tool) => tool.areaKey === 'quality').length
        await page.waitForFunction(
          (expected) =>
            document.querySelectorAll(
              'table[aria-label="全部开发工具"] tbody tr'
            ).length === expected,
          qualityToolCount
        )
        assert.equal(
          await page
            .locator('table[aria-label="全部开发工具"] tbody tr')
            .count(),
          qualityToolCount
        )
        await page.reload()
        await page
          .locator('table[aria-label="全部开发工具"] tbody tr')
          .first()
          .waitFor()
        assert.equal(
          await page
            .locator('table[aria-label="全部开发工具"] tbody tr')
            .count(),
          qualityToolCount
        )
        await page
          .getByRole('table', { name: '全部开发工具' })
          .getByRole('link', { name: '质量门禁', exact: true })
          .click()
        await page.waitForURL('**/__dev/quality-gates')
        await page.goBack()
        await page.getByRole('table', { name: '全部开发工具' }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('group'), 'quality')
        assert.equal(
          await page
            .getByRole('table', { name: '全部开发工具' })
            .locator('tbody tr')
            .count(),
          qualityToolCount
        )
      }
      if (item.route === '/__dev/business-chain-audit') {
        const nav = page.locator('.erp-dev-workspace-nav')
        const assertSelectedMenu = async (label) => {
          assert.deepEqual(await nav.locator('a[aria-current="page"]').allTextContents(), [label])
        }
        await installMissingTestingCoverage(page)
        const batch = 'ui-controls-fixture'
        let batches = []
        const chains = ['采购', '出货'].map((label, index) => ({
          key: ['purchase_to_inventory', 'delivery_to_settlement'][index],
          label: `${label}测试链`,
          summary: `${label}模拟读回`,
          status: 'failed',
          stepCount: 1,
          scenarios: [],
          evidence: [],
          steps: [{
            key: `step_${index}`,
            number: 1,
            label: `${label}步骤`,
            responsibleRole: '测试岗位',
            status: 'failed',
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
          currentRepository: { commit: 'b'.repeat(40), dirty: true },
          report: {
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
        await page.route('**/__dev/api/qa/business-chain-audit**', (route) => route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(
            new URL(route.request().url()).pathname.endsWith('/report') ? data : { batches }
          ),
        }))
        await page.goto(new URL('/__dev/business-chain-audit', page.url()).href)
        await page.getByText('尚未采集链路实测报告。', { exact: true }).waitFor()
        await assertSelectedMenu('测试验证')
        assert.equal(await page.locator('.erp-dev-workspace-nav').getByRole('link', { name: '链路实测报告', exact: true }).count(), 0)
        assert.equal(await page.getByRole('combobox', { name: '实跑批次' }).count(), 0)
        assert.equal(await page.getByRole('tab', { name: '链路结果', exact: true }).count(), 0)
        batches = [{ id: batch, status: 'ready', chainKeys: chains.map(({ key }) => key) }]
        await page.getByRole('button', { name: '重新读取', exact: true }).click()
        const reportRoot = page.locator('[data-dev-chain-audit]')
        const purchaseChain = reportRoot.getByRole('button', { name: '采购测试链', exact: true })
        const summaryTable = reportRoot.locator('.erp-dev-chain-audit__results').getByRole('table')
        const stepTable = reportRoot.getByRole('region', { name: '步骤明细' }).getByRole('table')
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        assert.deepEqual(await summaryTable.getByRole('columnheader').allTextContents(), ['链路', '结果', '首个未通过环节'])
        assert.deepEqual(await stepTable.getByRole('columnheader').allTextContents(), ['环节', '结果', '实际操作与读回'])
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 2, '默认直接显示全部链路步骤')
        assert.equal(await reportRoot.getByRole('button', { name: /^(查看全部步骤|收起步骤)$/u }).count(), 0)
        assert.equal(await reportRoot.getByRole('tablist').count(), 0, '技术详情不占默认导航')
        assert.equal(await page.getByRole('combobox', { name: '实跑批次' }).count(), 0, '只有一个批次时无需选择')
        await reportRoot.getByText('历史报告 · 定义待核对', { exact: true }).waitFor()
        await purchaseChain.click()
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
        await stepTable.getByRole('button', { name: '1. 采购步骤', exact: true }).click()
        const stepDrawer = page.getByRole('dialog', { name: '链路执行步骤', exact: true })
        await stepDrawer.getByText('测试岗位', { exact: true }).waitFor()
        await stepDrawer.getByText('页面夹具', { exact: true }).waitFor()
        await stepDrawer.press('Escape')
        await stepDrawer.waitFor({ state: 'hidden' })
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

        await page.getByRole('button', { name: '报告详情', exact: true }).click()
        const details = page.getByRole('dialog', { name: '报告详情', exact: true })
        await details.getByRole('tab', { name: '报告概况', exact: true, selected: true }).waitFor()
        await details.getByText('模拟失败用于验证筛选', { exact: true }).waitFor()
        await details.getByText('a'.repeat(40), { exact: true }).waitFor()
        await details.getByRole('heading', { name: '与当前业务链定义核对', exact: true }).waitFor()
        await page.getByRole('tab', { name: '问题与复验', exact: true }).click()
        await page.getByText('本批次没有登记问题；覆盖边界以执行记录为准。', { exact: true }).waitFor()
        await assertSelectedMenu('测试验证')
        await page.getByRole('tab', { name: '执行与证据', exact: true }).click()
        assert.match(await page.getByRole('link', { name: '下载 report.json', exact: true }).getAttribute('href'), /artifact\?batch=ui-controls-fixture&file=report.json$/u)
        await page.reload()
        await details.getByRole('tab', { name: '执行与证据', exact: true, selected: true }).waitFor()
        await details.getByRole('tab', { name: '执行与证据', exact: true }).press('Escape')
        await details.waitFor({ state: 'hidden' })
        await assertSelectedMenu('测试验证')
        const reportURL = page.url()
        await page.locator('main').getByRole('link', { name: '测试验证', exact: true }).click()
        await expectHeading(page, '测试验证')
        await page.goBack()
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        assert.equal(page.url(), reportURL, '浏览器返回保留报告批次和步骤范围')
        await purchaseChain.click()
        assert.equal(await page.locator('.erp-dev-chain-audit__header').getByRole('link', { name: '业务链路', exact: true }).count(), 0, '报告正文不重复导航入口')
        await nav.getByRole('link', { name: '业务链路', exact: true }).click()
        await page.locator('[data-dev-flow-state-observatory][data-catalog-status="ready"]').waitFor()
        await assertSelectedMenu('业务链路')
        assert.equal(await page.locator('.erp-dev-flow-header').getByRole('link', { name: '查看链路实测报告', exact: true }).count(), 0)
        await page.goBack()
        await page.getByText('1. 采购步骤', { exact: true }).waitFor()
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 1, '从导航返回后保留所选链路')
        await assertSelectedMenu('测试验证')
        await nav.getByRole('link', { name: '业务链路', exact: true }).click()
        await page.locator('[data-dev-flow-state-observatory][data-catalog-status="ready"]').waitFor()
        await page.getByRole('tab', { name: '财务关联概览', exact: true }).click()
        await page.locator('[data-finance-relationships]').waitFor()
        await assertSelectedMenu('业务链路')
        assert.equal(await page.locator('.erp-dev-flow-header').getByRole('link', { name: '查看链路实测报告', exact: true }).count(), 0)
        await page.goBack()
        await page.getByRole('tab', { name: '订单全流程', exact: true, selected: true }).waitFor()
        await page.goBack()
        await page.getByText('1. 采购步骤', { exact: true }).waitFor()
        await assertSelectedMenu('测试验证')
        await nav.getByRole('link', { name: '测试验证', exact: true }).click()
        await page.waitForURL((url) => url.pathname === DEV_QUALITY_ROUTE)
        await expectHeading(page, '测试验证')
        await assertSelectedMenu('测试验证')
        await page.goBack()
        await page.getByText('1. 采购步骤', { exact: true }).waitFor()
        await assertSelectedMenu('测试验证')
        await page.setViewportSize({ width: 1100, height: 800 })
        await assertNoHorizontalOverflow(page, '链路唯一选择入口与窄窗口')
        batches = [{ id: batch, status: 'ready', chainKeys: chains.map(({ key }) => key) }, { id: 'broken-fixture', status: 'invalid' }]
        await page.getByRole('button', { name: '重新读取', exact: true }).click()
        const batchSelect = page.locator('.erp-dev-chain-audit__batch-select .ant-select-selector')
        await batchSelect.click()
        await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByText('broken-fixture · 报告不完整', { exact: true }).click()
        await page.getByText('报告格式不完整', { exact: true }).waitFor()
        assert.equal(await reportRoot.getByRole('table').count(), 0, '损坏批次不能残留上次结果')
        assert.equal(await page.getByText('尚未采集链路实测报告。', { exact: true }).count(), 0, '错误不能伪装成未采集')
        await batchSelect.click()
        await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').getByText(batch, { exact: true }).click()
        await page.getByRole('button', { name: '采购测试链', exact: true }).waitFor()
        await page.goto(new URL(`/__dev/business-chain-audit?batch=${batch}&chain=purchase_to_inventory&step=missing`, page.url()).href)
        await page.getByText('所选批次没有这一步的执行记录；旧的合并步骤不能证明当前拆分后的交接。', { exact: true }).waitFor()
        assert.equal(await stepTable.locator('tbody > tr.ant-table-row').count(), 0)
        await page.getByRole('button', { name: '取消交接定位', exact: true }).click()
        await stepTable.getByText('1. 采购步骤', { exact: true }).waitFor()
        await allChains.click()
        await stepTable.getByText('1. 出货步骤', { exact: true }).waitFor()
        await summaryTable.waitFor()
        assert.equal(await reportRoot.getByRole('button', { name: /^(查看全部步骤|收起步骤)$/u }).count(), 0)
        await assertNoHorizontalOverflow(page, '常显步骤与批次恢复')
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
        const registeredTools = DEV_SECONDARY_NAV_ITEMS.filter((entry) => entry.areaKey === areaKey && entry.showInNavigation !== false).map((entry) => entry.route).sort()
        assert.deepEqual(visibleTools, registeredTools, '按用途分组后全部常驻工具仍各有一个入口')
      }
      if (item.route === DEV_DEVELOPMENT_RESOURCES_ROUTE) {
        await verifyProjectGraphDirectory(page, { assert, assertNoHorizontalOverflow })
      }
      if (item.route === DEV_INTEGRATION_ROUTE) {
        await verifyIntegrationWorkspace(page, { assert, assertNoHorizontalOverflow })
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
  return [...scenarios, {
      name: 'dev-testing-ci-results-desktop-light',
      path: `${DEV_TESTING_ROUTE}?view=overview`,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: installMissingTestingCoverage,
      verify: (page) => verifyTestingCiResults(page, assert, assertNoHorizontalOverflow),
    }, createTestingReportLayoutScenario({ assert, assertNoHorizontalOverflow })]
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
  const writes = []
  return {
    name: 'dev-testing-report-layout-desktop-light',
    path: '/__dev/testing?view=coverage',
    viewport: { width: 1280, height: 720 },
    beforeNavigate: async (page) => {
      page.on('request', (request) => {
        if (request.url().includes('/__dev/api/') && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) writes.push(request.url())
      })
      await page.route('**/__dev/api/qa/coverage', (route) => route.fulfill({ json: { status, report: ['missing', 'failed'].includes(status) ? null : report } }))
      await page.route('**/__dev/api/qa/coverage/snapshot', (route) => route.fulfill({ json: { status: 'snapshot', report: { ...report, snapshot: { kind: 'isolated' } } } }))
    },
    verify: async (page) => {
      const coverage = page.locator('.erp-dev-testing-coverage-view')
      const evidenceCatalog = coverage.getByRole('navigation', { name: '覆盖证据类型' })
      const source = coverage.locator('.erp-dev-testing-coverage-source')
      const reload = () => coverage.getByRole('button', { name: '重新读取', exact: true }).click()
      await coverage.getByText('报告与当前仓库指纹匹配', { exact: true }).waitFor()
      await page.getByLabel('执行与报告来源').getByText('报告来源：本地工作台', { exact: true }).waitFor()
      assert.equal(await page.getByRole('region', { name: '服务器测试与交付证据', exact: true }).count(), 0)
      assert.equal(await coverage.locator('.ant-alert-success').count(), 0, '身份匹配不能呈现为整页测试成功')
      const codeRows = coverage.locator('.erp-dev-testing-coverage-grid--code > article')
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
      await evidenceCatalog.getByRole('button', { name: /^业务场景/u }).click()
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
      await evidenceCatalog.getByRole('button', { name: /^运行与验收/u }).waitFor()
      for (const label of ['业务场景', '关键规则', '门禁结果', '代码覆盖']) {
        const name = new RegExp(`^${label}`, 'u')
        await evidenceCatalog.getByRole('button', { name }).click()
        await evidenceCatalog.getByRole('button', { name, pressed: true }).waitFor()
        assert.equal(await page.getByRole('region', { name: '服务器测试与交付证据', exact: true }).count(), 0, '报告目录不重复挂载服务器证据')
        if (label === '门禁结果') await coverage.getByText('必做缺证', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, label)
      }
      report.acceptance.postgres = { status: 'blocked', blocked: 1, note: '隔离数据库不可用。' }
      await reload()
      await evidenceCatalog.getByRole('button', { name: /^运行与验收/u }).click()
      const acceptance = coverage.getByRole('region', { name: '运行与验收', exact: true })
      await acceptance.getByText('隔离数据库不可用。', { exact: true }).waitFor()
      assert.equal(await acceptance.getByRole('article').count(), 5)
      assert.equal(await acceptance.getByText('未采集', { exact: true }).count(), 4)
      await evidenceCatalog.getByRole('button', { name: /^代码覆盖/u }).click()
      await source.getByText('历史隔离验证', { exact: true }).click()
      await coverage.getByText('正在查看历史隔离验证', { exact: true }).waitFor()
      await page.reload()
      await coverage.getByText('正在查看历史隔离验证', { exact: true }).waitFor()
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
      await page.getByRole('main').getByRole('link', { name: '测试验证', exact: true }).click()
      await testingCategory(page, '关键规则与用例').click()
      const history = page.getByRole('button', { name: '本地覆盖报告', exact: true })
      await history.click()
      const reading = page.getByRole('dialog', { name: '本地覆盖报告', exact: true })
      await reading.getByText('正在查看历史隔离验证', { exact: true }).waitFor()
      await reading.press('Escape')
      await reading.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.activeElement?.textContent.trim() === '本地覆盖报告')
      assert.deepEqual(writes, [], '布局核验不启动采集或其他写入')
    },
  }
}
