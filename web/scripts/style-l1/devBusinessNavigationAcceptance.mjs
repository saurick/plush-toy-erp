import { strictEqual } from 'node:assert/strict'
import path from 'node:path'
import { expect } from 'playwright/test'
import { assertContentTabAffordance } from './controlAffordanceAssertions.mjs'
import { chooseSelectOption } from './selectControlActions.mjs'
import { applyProductChange, PRODUCT_CHANGE_API, PRODUCT_CHANGE_TRACE_API } from '../../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { DEFAULT_BUSINESS_PAGE_SIZE } from '../../src/common/utils/pagination.mjs'
import { buildBusinessChainDesignLibrary, CHAIN_DESIGN_TYPES } from '../../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { TASK_HANDLING_ROWS } from '../../src/dev-workbench/config/devTaskHandling.mjs'
import { chooseChainScope, chooseGranularity, chooseLayout, layoutTrigger } from './devFlowExplorerControls.mjs'
import { expectCanvasFits } from './devBusinessChainDesignViewportScenarios.mjs'

const PURCHASE_ABILITY = '采购订单、收货、质检、退货与调整'
const CHANGE_TITLE = '模拟变更 · 到货质检交接要求'
const at = '2026-12-01T08:00:00.000Z'
const created = applyProductChange(null, {
  action: 'create',
  values: {
    title: CHANGE_TITLE,
    area: 'purchase',
    type: 'rule',
    summary: '模拟按批次核对实点记录和送检交接。',
    feature: PURCHASE_ABILITY,
    source: '/__dev/flow-explorer?chain=purchase_to_inventory',
  },
}, at)
const record = {
  ...applyProductChange(created, {
    action: 'decide',
    revision: created.events.length,
    values: {
      previousRule: '演示原交接记录。',
      rule: '先按收货行核对实点数量，再将登记批次送检。',
      scope: '模拟采购到货与 IQC 交接。',
      boundary: '仅展示模拟办理由来的影响关系。',
      acceptance: '可从原事项查到链路和决定版本。',
      reason: '用于核对变更影响入口。',
      confirmation: '浏览器回归夹具。',
    },
  }, at),
  id: 1,
}

async function verifySalesReading(page, assert, { chooseWidth = true } = {}) {
  const canvas = page.getByRole('region', { name: '流程探索画布', exact: true })
  await expect(page.getByRole('button', { name: '流程范围：销售受理到生产准备', exact: true })).toBeVisible()
  await expect(layoutTrigger(page)).toContainText('阶段排布')
  await expect(canvas).toHaveAttribute('data-direction', 'TB')
  const fitWidth = page.getByRole('button', { name: '适配画布宽度', exact: true })
  if (chooseWidth) {
    await chooseGranularity(page, '业务步骤')
    await fitWidth.click()
  }
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('在图内向下滚动查看后续步骤', { exact: true })).toBeVisible()
  const geometry = await canvas.evaluate((area) => {
    const viewport = area.getBoundingClientRect()
    const scale = new DOMMatrix(getComputedStyle(area.querySelector('.erp-chain-design__surface')).transform).a
    const names = ['提交销售订单', '订单审批', '生效销售订单']
    const labels = [...area.querySelectorAll('.erp-chain-design__node-body > strong')]
    return {
      scale,
      viewport: { width: viewport.width, height: viewport.height },
      nodes: names.map((name) => {
        const label = labels.find((node) => node.textContent === name)
        const box = label?.getBoundingClientRect()
        return box ? {
          name,
          top: box.top - viewport.top,
          bottom: box.bottom - viewport.top,
          font: parseFloat(getComputedStyle(label).fontSize) * scale,
        } : { name }
      }),
    }
  })
  assert(geometry.scale >= 0.82, `主动适配宽度后单链文字须可读 ${JSON.stringify(geometry)}`)
  assert(geometry.nodes.every(({ top, bottom, font }) => top >= 0 && bottom <= geometry.viewport.height && font >= 11.5), `首屏须看全提交、审批与生效三个标签 ${JSON.stringify(geometry)}`)
  const condition = canvas.locator('.erp-chain-design__edge-label').filter({ hasText: '直接评审' }).first()
  await expect(condition).toBeInViewport({ ratio: 0.9 })
  console.log(`[v42:sales-reading] ${JSON.stringify({ pageViewport: page.viewportSize(), ...geometry })}`)
  return canvas
}

export async function installChangeList(page) {
  await page.route(`**${PRODUCT_CHANGE_API}`, (route) => {
    strictEqual(route.request().method(), 'GET')
    return route.fulfill({ json: { records: [record] } })
  })
}

async function verifyChangeTrace(page, assert, capture) {
  const sha = 'a'.repeat(40)
  const other = 'b'.repeat(40)
  const versions = applyProductChange(record, {
    action: 'decide',
    revision: record.events.length,
    values: { rule: '明确新批次的送检条件', scope: '新批次', reason: '区分批次', confirmation: '模拟决定' },
  }, '2026-12-02T08:00:00.000Z')
  await page.route(`**${PRODUCT_CHANGE_API}`, (route) => route.fulfill({ json: { records: [versions] } }))
  let fail = false
  await page.route(`**${PRODUCT_CHANGE_TRACE_API}?*`, (route) => {
    const params = new URL(route.request().url()).searchParams
    assert.equal(route.request().method(), 'GET')
    assert.equal(params.get('id'), '1')
    const version = Number(params.get('version'))
    const data = { id: 1, version, git: 'read', commits: [] }
    if (fail) return route.fulfill({ json: { ...data, id: 2 } })
    if (version === 1) return route.fulfill({ json: data })
    const commit = params.get('sha') || sha
    return route.fulfill({ json: {
      ...data,
      commits: [{ sha, at }, { sha: other, at }],
      sha: commit,
      deployments: { status: 'read', items: [] },
    } })
  })
  await page.goto(new URL('/__dev/product-core?trace=1', page.url()).href)
  const track = page.getByRole('list', { name: '决定与交付证据' })
  await expect(track).toContainText(sha)
  await expect(track).not.toContainText('GitLab CI')
  await expect(track).toContainText('未登记')
  await expect(track).not.toContainText('验收通过')
  await capture('07-change-trace')
  const choose = (name, label) => chooseSelectOption(page.getByRole('combobox', { name, exact: true }), { label })
  await choose('核对实现提交', other.slice(0, 10))
  await expect(track).toContainText(other)
  await expect(track).not.toContainText('完整检查通过')
  await choose('追踪决定版本', '第 1 版')
  await expect(track).toContainText('待关联提交')
  await expect(track).not.toContainText(other)
  fail = true
  const refresh = page.getByRole('button', { name: '刷新交付证据' })
  await refresh.click()
  await expect(page.getByRole('alert')).toContainText('交付证据读取失败')
  await expect(track).not.toContainText('待关联提交')
  fail = false
  await refresh.click()
  await expect(track).toContainText('待关联提交')
}

export function createBusinessNavigationAcceptance({ assert, assertNoHorizontalOverflow, outputDir }) {
  return {
    name: 'dev-business-navigation-v42-desktop',
    path: '/__dev/product-core',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      await installChangeList(page)
      await page.route('**/__dev/api/qa/business-chain-audit**', (route) => route.fulfill({ json: { batches: [] } }))
    },
    verify: async (page) => {
      const writes = []
      page.on('request', (request) => {
        if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method()) && new URL(request.url()).pathname.startsWith('/__dev/api/')) writes.push(request.method())
      })
      const { origin } = new URL(page.url())
      const goto = (route) => page.goto(new URL(route, origin).href)
      const capture = async (name, { fromTop = true } = {}) => {
        await page.evaluate(async (resetScroll) => {
          await document.fonts.ready
          if (resetScroll) window.scrollTo({ top: 0, behavior: 'instant' })
        }, fromTop)
        await page.screenshot({ path: path.join(outputDir, `v42-${name}.png`), animations: 'disabled', scale: 'device' })
      }
      const tab = (name) => page.getByRole('tab', { name, exact: true })
      const input = (name) => page.getByRole('textbox', { name, exact: true })
      const header = page.locator('.erp-dev-page-header[data-workbench-area="title"]')
      const verifyHeader = async (title) => {
        await header.getByRole('heading', { name: title, exact: true }).waitFor({ timeout: 20000 })
        await expect(header.getByRole('button', { name: '打开全局搜索', exact: true })).toBeVisible()
        if (title === '需求变更') {
          await expect(header.getByRole('tablist')).toHaveCount(0)
          await expect(input('搜索需求变更')).toBeVisible()
          await assertNoHorizontalOverflow(page, title)
          return
        }
        await expect(header.getByRole('tablist')).toHaveCount(1)
        if (title === '建模工作台') {
          await expect(header.getByText('按单核对')).toHaveCount(0)
          const tool = page.getByRole('group', { name: '链路探索工具', exact: true })
          await expect(tool.getByRole('link', { name: '按单核对', exact: true })).toHaveCount(0)
          const views = header.getByLabel('业务地图视图', { exact: true })
          await expect(views.getByRole('tab', { selected: true })).toHaveAccessibleName('L1 业务链与推演 (11 链)')
          await assertNoHorizontalOverflow(page, title)
          return
        }
        const tabs = header.locator('.erp-dev-workspace-tool-views')
        await expect(tabs.getByRole('tab', { selected: true })).toBeVisible()
        await assertContentTabAffordance(tabs)
        await assertNoHorizontalOverflow(page, title)
      }

      await verifyHeader('需求变更')
      await expect(page.locator('tr[data-row-key]').filter({ hasText: CHANGE_TITLE })).toBeVisible()
      await capture('01-changes')

      const directory = page.getByRole('region', { name: '建模目录', exact: true })
      const nodeRows = directory.locator('tr[data-archive-id]')
      const library = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)
      const purchaseRows = library.nodes.filter((node) => node.chainKey === 'purchase_to_inventory')
      const verifyNodeFirstPage = async () => {
        await expect(directory.locator('[data-archive-id]')).toHaveCount(DEFAULT_BUSINESS_PAGE_SIZE)
        await expect(directory.getByRole('combobox', { name: '当前动作' })).toHaveCount(0)
        await expect(directory.locator('[data-archive-id][aria-selected=true]')).toBeInViewport({ ratio: 0.98 })
        await assertNoHorizontalOverflow(page, '建模清单首屏')
        await expect(directory.getByRole('button', { name: /对照清单|目录选项/u })).toHaveCount(0)
        await expect(directory.getByRole('table', { name: '建模清单' }).getByRole('columnheader')).toHaveText(['名称', '领域', '类型', '关联岗位', '引用'])
        await expect(nodeRows).toHaveCount(DEFAULT_BUSINESS_PAGE_SIZE)
        const visible = await nodeRows.evaluateAll((items) => items.filter((item) => {
          const box = item.getBoundingClientRect()
          return box.top >= 0 && box.bottom <= window.innerHeight
        }).length)
        assert(visible >= 8, `建模清单首屏须完整显示多行，实际为 ${visible}`)
        await assertNoHorizontalOverflow(page, '建模目录首屏')
      }
      await goto('/__dev/flow-explorer?workspace=directory')
      await expect(page).toHaveURL((url) => url.search === '?library=all')
      await expect(page.getByRole('tablist', { name: '建模内容' })).toHaveCount(0)
      await expect(directory.getByRole('button', { name: '清除筛选' })).toHaveCount(0)
      await expect(directory.getByRole('tablist', { name: '节点内容' }).getByRole('tab')).toHaveCount(6)
      await expect(directory.getByRole('tab', { name: /^状态跃迁/u })).toBeVisible()
      await verifyNodeFirstPage()
      await capture('06-standard-node-library')
      for (const dimensions of [{ width: 1920, height: 818 }, { width: 1280, height: 800 }]) {
        await page.setViewportSize(dimensions)
        await goto('/__dev/product-core?catalog=nodes')
        await expect(page).toHaveURL((url) => url.pathname === '/__dev/flow-explorer' && url.searchParams.get('library') === 'all')
        await verifyNodeFirstPage()
      }
      await page.setViewportSize({ width: 1920, height: 1080 })
      await goto('/__dev/product-core?catalog=nodes&chain=purchase_to_inventory&node=node%3Apurchase_quality')
      await expect(page).toHaveURL((url) => url.pathname === '/__dev/flow-explorer' &&
        url.searchParams.get('node') === 'node:purchase_quality' && url.searchParams.get('chain') === 'purchase_to_inventory')
      await expect(page.locator('[data-selected-node]')).toHaveAttribute('data-selected-node', 'node:purchase_quality')
      const inspectionDetail = directory.locator('[data-selected-node]')
      await expect(inspectionDetail.getByRole('heading', { name: '来料检验记录', exact: true })).toBeVisible()
      await expect(inspectionDetail.locator('[data-chart="carrier"]')).toBeVisible()
      await goto('/__dev/flow-explorer?library=all')
      await directory.getByLabel('建模目录分页').getByRole('button', { name: '下一页', exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('page') === '2')
      await expect(directory.getByLabel('建模目录分页')).toContainText('第 51-100 条')
      const pageTwoNode = nodeRows.nth(1)
      await expect(pageTwoNode).toHaveAttribute('data-archive-id', library.nodes[DEFAULT_BUSINESS_PAGE_SIZE + 1].id)
      await pageTwoNode.press('Enter')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(pageTwoNode).toHaveAttribute('aria-selected', 'true')
      await expect(pageTwoNode).toBeFocused()
      await expect(page).toHaveURL((url) => url.searchParams.get('page') === '2')
      await directory.getByRole('button', { name: /^业务范围：/u }).click()
      await page.getByRole('dialog', { name: '选择业务范围' }).getByRole('button', { name: '采购下单到入库应付', exact: true }).click()
      await expect(page).toHaveURL((url) => url.searchParams.get('chain') === 'purchase_to_inventory')
      await expect(nodeRows).toHaveCount(Math.min(DEFAULT_BUSINESS_PAGE_SIZE, purchaseRows.length))
      // 采购审批节点显示其流程名，按登记的节点身份和实际来源逐行核对。
      await expect.poll(() => nodeRows.evaluateAll((rows) => rows.map((row) => [row.dataset.archiveId, row.cells[0].title]))).toEqual(
        purchaseRows.slice(0, DEFAULT_BUSINESS_PAGE_SIZE).map((node) => [node.id, [node.label, node.chainLabel, node.variantLabel, CHAIN_DESIGN_TYPES[node.type]].filter(Boolean).join(' · ')])
      )
      const nodeSearch = page.getByRole('searchbox', { name: '搜索建模目录' })
      await nodeSearch.fill('采购')
      await nodeSearch.press('Enter')
      await expect(page).toHaveURL((url) => url.searchParams.get('q') === '采购')
      await expect(directory.getByLabel('建模目录分页')).toContainText('第 1-30 条 / 共 30 条')
      await nodeRows.filter({ has: page.getByText('登记采购到货实点', { exact: true }) }).click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.locator('[data-selected-node] h2').first()).toContainText('登记采购到货实点')
      const countDetail = directory.locator('[data-selected-node]')
      await expect(countDetail.getByRole('heading', { name: '登记采购到货实点', exact: true })).toBeVisible()
      await expect(countDetail.locator('[data-chart="contract"]')).toBeVisible()
      const scopeAndPage = (url) => url.searchParams.get('chain') === 'purchase_to_inventory' &&
        url.searchParams.get('q') === '采购' && Number(url.searchParams.get('page') || 1) === 1
      await expect(page).toHaveURL(scopeAndPage)
      const receipt = nodeRows.filter({ has: page.getByText('仓库确认本次合格行入库', { exact: true }) })
      await receipt.click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.locator('[data-selected-node] h2').first()).toContainText('仓库确认本次合格行入库')
      const receiptDetail = directory.locator('[data-selected-node]')
      await expect(receiptDetail.getByRole('heading', { name: '仓库确认本次合格行入库', exact: true })).toBeVisible()
      await expect(receiptDetail.locator('[data-chart="contract"]')).toBeVisible()
      await expect(receipt).toBeFocused()
      await receiptDetail.getByRole('tab', { name: '协同分工' }).click()
      await expect(receiptDetail.getByRole('group', { name: '节点查阅方式' })).toHaveCount(0)
      await expect(receiptDetail.getByRole('region', { name: '任务与单据关系图', exact: true })).toBeVisible()
      await expect(receiptDetail.locator('a, [role="link"]')).toHaveCount(0)
      await expect(page).toHaveURL(scopeAndPage)
      await expect(receipt).toHaveAttribute('aria-selected', 'true')
      await expect(nodeSearch).toHaveValue('采购')
      await goto('/__dev/product-core?catalog=map')
      await expect(page.getByRole('button', { name: '流程范围：业务全流程地图', exact: true })).toBeVisible()
      await expect(page.getByRole('region', { name: '流程探索画布', exact: true })).toHaveAttribute('data-view-mode', 'overview')
      await goto('/__dev/product-core?catalog=map&chain=purchase_to_inventory')
      await expect(page.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()

      await goto('/__dev/task-handling')
      await verifyHeader('岗位与任务')
      await expect(page.getByRole('status').filter({ hasText: `${TASK_HANDLING_ROWS.length} / ${TASK_HANDLING_ROWS.length} 项办理` })).toBeVisible()
      const examples = page.getByRole('button', { name: '含交互示例', exact: true })
      await capture('05-task-sample-entry')
      await examples.click()
      await expect(examples).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('.erp-dev-task-catalog [data-task-entry]')).toHaveCount(6)
      const start = page.locator('[data-task-entry="purchase_receipt"]')
      await start.click()
      const detailTabs = page.getByRole('tablist', { name: '事项详情' })
      await expect(detailTabs.getByRole('tab', { name: '分工契约' })).toHaveAttribute('aria-selected', 'true')
      await detailTabs.getByRole('tab', { name: '交互示例' }).click()
      await expect(page.getByText('PO-DEMO-003', { exact: true })).toBeVisible()
      await expect(page.getByRole('dialog', { name: /办理示例/u })).toHaveCount(0)
      await page.goBack()
      await expect(start).toBeFocused()
      await examples.click()
      const taskTabs = header.getByRole('tablist', { name: '岗位与任务视图' })
      await expect(page.getByRole('button', { name: '通用办理规则' })).toHaveCount(0)
      await taskTabs.getByRole('tab', { name: '通用办理规则' }).click()
      await expect(tab('任务数量守恒')).toHaveAttribute('aria-selected', 'true')
      await tab('协作与填写要求').click()
      await expect(page.getByRole('table', { name: '任务处理填写规则' })).toBeVisible()
      await expect(page.getByRole('button', { name: /筛选全部办理合同|返回任务清单/u })).toHaveCount(0)
      const taskList = taskTabs.getByRole('tab', { name: '任务清单' })
      await taskList.click()
      await expect(taskList).toBeFocused()
      await expect(input('搜索办理事项')).toBeVisible()
      await goto('/__dev/product-core')
      await verifyHeader('需求变更')
      const changeSearch = input('搜索需求变更')
      await changeSearch.fill('到货质检')
      await changeSearch.press('Enter')
      const listDecision = page.locator('tr[data-row-key]').filter({ hasText: CHANGE_TITLE })
      await listDecision.click()
      const listImpact = tab('影响关系')
      await listImpact.click()
      await expect(page.getByRole('link', { name: '查看链路图', exact: true })).toHaveAttribute('href', '/__dev/flow-explorer?chain=purchase_to_inventory')
      const impactCanvas = page.getByRole('region', { name: '能力与业务链路依赖画布', exact: true })
      await impactCanvas.locator('svg').waitFor()
      await expect(impactCanvas).toContainText('采购下单到入库应付')
      await capture('02-change-impact')
      await impactCanvas.getByRole('button', { name: '生产执行、成品入库与包装', exact: true }).click()
      const relatedFlow = page.getByRole('link', { name: '查看链路图', exact: true })
      await expect(relatedFlow).toHaveAttribute('href', '/__dev/flow-explorer?chain=production_to_inventory')
      const impactDecision = tab('决定版本')
      await impactDecision.click()
      await expect(tab('决定版本')).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByText('先按收货行核对实点数量，再将登记批次送检。', { exact: true })).toBeVisible()
      await expect(impactDecision).toBeFocused()
      await page.goBack()
      await expect(listImpact).toHaveAttribute('aria-selected', 'true')
      await expect(listImpact).toBeFocused()
      await expect(changeSearch).toHaveValue('到货质检')
      await expect(page.getByRole('complementary', { name: CHANGE_TITLE, exact: true })).toBeVisible()
      await expect(relatedFlow).toHaveAttribute('href', '/__dev/flow-explorer?chain=production_to_inventory')
      await impactDecision.press('Enter')
      await expect(impactDecision).toBeFocused()
      await impactDecision.press('Escape')
      await expect(listImpact).toBeFocused()
      await page.goBack()
      await expect(listDecision).toBeFocused()
      await listDecision.click()
      await tab('决定版本').click()
      await expect(tab('决定版本')).toHaveAttribute('aria-selected', 'true')
      await page.goBack()
      await expect(listDecision).toBeFocused()
      await expect(page.getByRole('region', { name: '变更详情', exact: true })).toHaveCount(0)

      await goto('/__dev/flow-explorer?chain=sales_to_production')
      await verifyHeader('建模工作台')
      await expectCanvasFits(page.getByRole('region', { name: '流程探索', exact: true }))
      await expect(layoutTrigger(page)).toContainText('业务泳道')
      await expect(page.locator('.erp-chain-design__lane')).toHaveCount(6)
      await chooseLayout(page, '阶段排布')
      const canvas = await verifySalesReading(page, assert)
      await expect(page.getByRole('button', { name: /^(节点目录|动作合同|用途与交接)$/u })).toHaveCount(0)
      await expect(page.getByLabel('链路查看方式')).toHaveCount(0)
      const contractOpen = page.getByRole('group', { name: '图形显示', exact: true }).getByRole('button', { name: '动作核对', exact: true })
      const diagramOpen = page.getByRole('button', { name: '返回流程图', exact: true })
      await capture('03-flow-toolbar')
      await contractOpen.click()
      const contractTable = page.getByRole('table', { name: '当前链路的动作清单', exact: true })
      await expect(contractTable.getByRole('columnheader')).toHaveText(['动作', '办理岗位', '前置状态', '输出或交接'])
      await expect(contractTable.locator('tbody tr[data-row-key]')).not.toHaveCount(0)
      await capture('03-flow-action-contracts')
      await contractTable.scrollIntoViewIfNeeded()
      const review = contractTable.locator('tbody tr[data-row-key]').filter({ hasText: '两级审核' })
      await review.click()
      await expect(review).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('complementary', { name: '办理条件与结果' })).toContainText('待财务审核')
      await capture('03b-flow-action-contract-table', { fromTop: false })
      await expect(canvas).toBeHidden()
      await diagramOpen.click()
      await expect(contractTable).toBeHidden()
      await expect(contractOpen).toBeFocused()
      await canvas.scrollIntoViewIfNeeded()
      await page.setViewportSize({ width: 1920, height: 818 })
      await verifySalesReading(page, assert, { chooseWidth: false })
      await page.setViewportSize({ width: 1280, height: 800 })
      await verifySalesReading(page, assert, { chooseWidth: false })
      await expect(contractOpen).toBeInViewport({ ratio: 1 })
      await capture('03c-flow-toolbar-narrow')
      await contractOpen.press('Enter')
      await expect(contractTable).toBeVisible()
      await expect(review).toHaveAttribute('aria-selected', 'true')
      await assertNoHorizontalOverflow(page, '1280 动作核对')
      await input('搜索本链动作').press('Escape')
      await expect(contractOpen).toBeFocused()
      await expect(canvas).toBeVisible()
      await assertNoHorizontalOverflow(page, '1280 销售链浏览')
      // 阶段排布把财务审批放在左列，末端的受理完成仍需向下滚动才能读到。
      const finance = canvas.getByText('财务批准采购', { exact: true })
      const later = canvas.getByText('销售订单受理完成', { exact: true })
      const camera = () => canvas.evaluate((area) => JSON.stringify([
        area.scrollLeft, area.scrollTop, area.querySelector('.erp-chain-design__surface').style.transform,
      ]))
      const beforeScroll = await camera()
      await expect(later).not.toBeInViewport()
      await expect.poll(async () => {
        const [area, node] = await Promise.all([canvas.boundingBox(), later.boundingBox()])
        if (!area || !node) return false
        if (node.y >= area.y + 8 && node.y + node.height <= area.y + area.height - 8) return true
        await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
        await page.mouse.wheel(0, node.y < area.y ? -160 : 160)
        return false
      }, { intervals: [100, 150, 200], message: '向下滚动画布可读到销售订单受理完成' }).toBe(true)
      await expect.poll(camera).not.toBe(beforeScroll)
      await expect(finance).toBeInViewport({ ratio: 0.9 })
      await expect(later).toBeInViewport({ ratio: 0.9 })
      const firstRule = contractTable.locator('tbody tr[data-row-key]').first()
      const beforeDetails = await camera()
      const drawing = page.locator('.erp-chain-design__drawing')
      const beforeSplit = await drawing.getAttribute('data-split-layout')
      await contractOpen.click()
      await firstRule.click()
      const info = page.getByRole('complementary', { name: '办理条件与结果' })
      await expect(info).toBeVisible()
      await expect(contractTable).toBeVisible()
      await expect(drawing).toHaveAttribute('data-split-layout', beforeSplit)
      await diagramOpen.click()
      await expect.poll(camera).toBe(beforeDetails)

      await expect(page.getByRole('button', { name: /返回业务全流程地图/u })).toHaveCount(0)
      const enterSales = canvas.getByRole('button', { name: '查看步骤：销售受理到生产准备', exact: true })
      await chooseChainScope(page, '业务全流程地图')
      await expect(canvas).toHaveAttribute('data-view-mode', 'overview')
      await enterSales.click()
      await verifySalesReading(page, assert)
      await page.goBack()
      await expect(canvas).toHaveAttribute('data-view-mode', 'overview')
      await chooseChainScope(page, '销售受理到生产准备')
      await verifySalesReading(page, assert)
      await chooseLayout(page, '业务泳道')
      await page.locator('[data-diagram-layout-action="toggle"]').click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      const fullFit = page.getByRole('button', { name: '适应画布全图', exact: true })
      await fullFit.click()
      await expect(fullFit).toHaveAttribute('aria-pressed', 'true')
      const mode = await canvas.getAttribute('data-view-mode')
      await page.goBack()
      await expect(canvas).toHaveAttribute('data-view-mode', 'overview')
      await expect(enterSales).toBeVisible()
      await page.goForward()
      await expect(canvas).toHaveAttribute('data-view-mode', mode)
      await expect(layoutTrigger(page)).toContainText('业务泳道')
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(fullFit).toHaveAttribute('aria-pressed', 'true')
      await page.setViewportSize({ width: 1920, height: 1080 })

      await goto('/__dev/business-rules?flow=fact.shipment_finance_release')
      await verifyHeader('规则与事实')
      const transitions = page.getByRole('table', { name: '状态转换条件', exact: true })
      await expect(transitions.locator('tbody tr[data-transition-key]')).toHaveCount(2)
      await expect(transitions).toContainText('财务')
      await expect(transitions).toContainText('workflow.task.approve')
      await expect(transitions).toContainText('workflow.task.reject')
      await capture('04-shipment-release-rules')
      await page.setViewportSize({ width: 1920, height: 818 })
      const lastRow = transitions.locator('tbody tr[data-transition-key]').last()
      assert(await lastRow.evaluate((row) => row.getBoundingClientRect().bottom <= window.innerHeight), '出货财务放行两条转换均位于矮屏首屏')
      await tab('业务事实').click()
      await expect(page.getByRole('table', { name: '业务事实目录', exact: true }).getByRole('columnheader')).toHaveText(['事实', '何时成立', '影响', '幂等与纠正'])
      await tab('审批流程').click()
      await page.getByRole('button', { name: '办理节点', exact: true }).click()
      const approvalNodes = page.getByRole('table', { name: '审批流程节点合同', exact: true }).locator('tbody tr[data-row-key]')
      await expect(approvalNodes.first()).toBeVisible()
      await expect(page.getByRole('heading', { name: `办理节点 · ${await approvalNodes.count()} 项`, exact: true })).toBeVisible()
      await page.setViewportSize({ width: 1920, height: 1080 })

      await goto('/__dev/product-core?view=changes')
      await verifyHeader('需求变更')
      await listDecision.click()
      await listImpact.click()
      const ledger = page.getByRole('link', { name: '打开能力台账' })
      await ledger.click()
      await expect(page).toHaveURL((url) => url.pathname === '/__dev/docs' && url.searchParams.get('path') === 'docs/product/产品能力进度台账.md')
      await page.goBack()
      await expect(ledger).toBeFocused()
      await expect(impactCanvas).toBeVisible()
      await goto('/__dev/product-core?catalog=list')
      await expect(page).toHaveURL((url) => url.pathname === '/__dev/docs' && decodeURIComponent(url.hash) === '#能力状态')

      await verifyChangeTrace(page, assert, capture)
      assert.deepEqual(writes, [], '查阅和回退均为只读')
    },
  }
}
