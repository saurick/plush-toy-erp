import fs from 'node:fs/promises'
import path from 'node:path'
import { expect } from 'playwright/test'
import { applyProductChange, PRODUCT_CHANGE_API } from '../../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { parseProductCoreCapabilities } from '../../src/dev-workbench/config/devProductCore.mjs'
import { TASK_HANDLING_ROWS } from '../../src/dev-workbench/config/devTaskHandling.mjs'
import { chooseProductCoreOption } from './devProductCoreAssertions.mjs'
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
  await expect(canvas.getByText('在画布内向下滚动查看后续步骤', { exact: true })).toBeVisible()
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

export function createBusinessNavigationAcceptance({ assert, assertNoHorizontalOverflow, outputDir }) {
  return {
    name: 'dev-business-navigation-v42-desktop',
    path: '/__dev/product-core',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      await page.route(`**${PRODUCT_CHANGE_API}`, (route) => {
        assert.equal(route.request().method(), 'GET')
        return route.fulfill({ json: { records: [record] } })
      })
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
      const header = page.locator('.erp-dev-page-header[data-business-tool-header]')
      const verifyHeader = async (title) => {
        await header.getByRole('heading', { name: title, exact: true }).waitFor({ timeout: 20000 })
        await expect(header.getByRole('textbox', { name: '全局搜索', exact: true })).toBeVisible()
        const tabs = header.locator('.erp-dev-workspace-tool-views')
        await expect(tabs.getByRole('tab', { selected: true })).toBeVisible()
        await expect.poll(() => tabs.evaluate((node) => getComputedStyle(node, '::before').backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
        await assertNoHorizontalOverflow(page, title)
      }

      await verifyHeader('能力与变更')
      await expect(header.getByRole('tab')).toHaveText(['能力目录', '需求变更'])
      await expect(page.locator('main').getByRole('tab')).toHaveCount(0)
      const table = page.getByRole('region', { name: '产品能力清单', exact: true }).getByRole('table')
      const ledger = parseProductCoreCapabilities(await fs.readFile(new URL('../../../docs/product/产品能力进度台账.md', import.meta.url), 'utf8'))
      await expect(table.getByRole('columnheader')).toHaveText(['产品能力', '台账状态', '内核归属', '当前可用范围'])
      await expect(table.locator('tr[data-membership]')).toHaveCount(ledger.length)
      await capture('01-capability-catalog')

      const directory = page.getByRole('region', { name: '标准节点库', exact: true })
      const nodeRows = directory.locator('tbody tr[data-node-directory-row]')
      const verifyNodeFirstPage = async () => {
        await expect(directory.getByRole('columnheader')).toHaveText(['节点', '业务链', '类型', '岗位', '链路'])
        await expect(nodeRows).toHaveCount(12)
        const visible = await nodeRows.evaluateAll((items) => items.filter((item) => {
          const box = item.getBoundingClientRect()
          return box.top >= 0 && box.bottom <= window.innerHeight
        }).length)
        assert(visible >= 8, '标准节点目录首屏须完整显示多行，实际为 ' + visible)
        await assertNoHorizontalOverflow(page, '标准节点库首屏')
      }
      await goto('/__dev/flow-explorer?library=all')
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
      const inspectionDetail = page.getByRole('dialog', { name: '来料检验记录', exact: true })
      await expect(inspectionDetail.getByRole('region', { name: '输入与输出', exact: true })).toBeVisible()
      await inspectionDetail.getByRole('button', { name: '关闭', exact: true }).click()
      await goto('/__dev/flow-explorer?library=all')
      await chooseProductCoreOption(page, '筛选节点业务范围', '采购下单到入库应付')
      await expect(page).toHaveURL((url) => url.searchParams.get('chain') === 'purchase_to_inventory')
      await expect(nodeRows).toHaveCount(12)
      await expect.poll(() => nodeRows.evaluateAll((rows) => rows.every((row) => row.cells[1].textContent.includes('采购下单到入库应付')))).toBe(true)
      const nodeSearch = input('搜索标准节点')
      await nodeSearch.fill('采购')
      await nodeSearch.press('Enter')
      await expect(page).toHaveURL((url) => url.searchParams.get('q') === '采购')
      await expect(directory.getByRole('status')).toHaveText('28 项节点')
      await directory.locator('.ant-pagination-item[title="2"]').click()
      const scopeAndPage = (url) => url.searchParams.get('chain') === 'purchase_to_inventory' &&
        url.searchParams.get('q') === '采购' && url.searchParams.get('page') === '2'
      await expect(page).toHaveURL(scopeAndPage)
      const receipt = directory.getByRole('button', { name: /^查看 登记采购到货实点/u })
      await receipt.click()
      const receiptDetail = page.getByRole('dialog', { name: '登记采购到货实点', exact: true })
      await expect(receiptDetail.getByRole('region', { name: '输入与输出', exact: true })).toBeVisible()
      const locate = receiptDetail.getByRole('link', { name: /^在图中定位 登记采购到货实点/u })
      await locate.click()
      await expect(page.getByRole('region', { name: '流程探索画布', exact: true })).toHaveAttribute('data-map-scope', 'local')
      await expect(page.getByRole('dialog', { name: '登记采购到货实点', exact: true })).toBeVisible()
      await page.getByRole('button', { name: '返回 标准节点库', exact: true }).click()
      await expect(page).toHaveURL(scopeAndPage)
      await expect(locate).toBeFocused()
      await receiptDetail.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(receipt).toBeFocused()
      await expect(nodeSearch).toHaveValue('采购')
      await goto('/__dev/product-core?catalog=map')
      await expect(page.getByRole('button', { name: '流程范围：业务全流程地图', exact: true })).toBeVisible()
      await expect(page.getByRole('region', { name: '流程探索画布', exact: true })).toHaveAttribute('data-view-mode', 'overview')
      await goto('/__dev/product-core?catalog=map&chain=purchase_to_inventory')
      await expect(page.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()

      await goto('/__dev/task-handling')
      await verifyHeader('岗位与任务')
      await expect(page.getByRole('status').filter({ hasText: `${TASK_HANDLING_ROWS.length} / ${TASK_HANDLING_ROWS.length} 项办理` })).toBeVisible()
      const examples = page.getByRole('button', { name: '办理示例（6 项）', exact: true })
      await capture('05-task-sample-entry')
      await examples.click()
      const gallery = page.getByRole('dialog', { name: '办理示例目录', exact: true })
      await expect(gallery.getByRole('table', { name: '模拟办理目录' }).locator('tbody tr[data-row-key]')).toHaveCount(6)
      const start = gallery.getByRole('button', { name: /打开办理示例.*采购收货/u })
      await start.click()
      const example = page.getByRole('dialog', { name: '任务办理示例', exact: true })
      await expect(example).toBeVisible()
      await expect(page.getByRole('dialog')).toHaveCount(1)
      await example.getByRole('button', { name: '返回办理示例目录', exact: true }).click()
      await expect(start).toBeFocused()
      await gallery.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(examples).toBeFocused()
      await page.getByRole('button', { name: '通用办理规则', exact: true }).click()
      await page.getByRole('button', { name: /筛选全部办理合同/u }).click()
      await expect(input('搜索办理事项')).toBeFocused()
      await goto('/__dev/product-core')
      await tab('需求变更').click()
      await expect(header.getByRole('tab')).toHaveText(['能力目录', '需求变更'])
      await expect(page.locator('main').getByRole('tab')).toHaveCount(0)
      const changeSearch = input('搜索需求变更')
      await changeSearch.fill('到货质检')
      await changeSearch.press('Enter')
      const listImpact = page.getByRole('button', { name: `查看${CHANGE_TITLE}的影响`, exact: true })
      await listImpact.click()
      await expect(page.getByRole('link', { name: '流程与动作合同', exact: true })).toHaveAttribute('href', '/__dev/flow-explorer?chain=purchase_to_inventory')
      const impactCanvas = page.getByRole('region', { name: '能力与业务链路依赖画布', exact: true })
      await impactCanvas.locator('svg').waitFor()
      await expect(impactCanvas).toContainText('采购下单到入库应付')
      await capture('02-change-impact')
      await impactCanvas.getByRole('button', { name: '生产执行、成品入库与包装', exact: true }).click()
      const relatedFlow = page.getByRole('link', { name: '流程与动作合同', exact: true })
      await expect(relatedFlow).toHaveAttribute('href', '/__dev/flow-explorer?chain=production_to_inventory')
      const impactDecision = page.getByRole('button', { name: '查看决定版本', exact: true })
      await impactDecision.click()
      await expect(tab('决定版本')).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByText('先按收货行核对实点数量，再将登记批次送检。', { exact: true })).toBeVisible()
      const backToImpact = page.getByRole('button', { name: '返回影响关系', exact: true })
      await expect(backToImpact).toBeFocused()
      await backToImpact.click()
      await expect(tab('影响范围')).toHaveAttribute('aria-selected', 'true')
      await expect(impactDecision).toBeFocused()
      await expect(changeSearch).toHaveValue('到货质检')
      await expect(page.getByRole('region', { name: '变更详情', exact: true })).toContainText(CHANGE_TITLE)
      await expect(relatedFlow).toHaveAttribute('href', '/__dev/flow-explorer?chain=production_to_inventory')
      await impactDecision.press('Enter')
      await backToImpact.press('Escape')
      await expect(impactDecision).toBeFocused()
      await page.getByRole('button', { name: '返回列表', exact: true }).click()
      await expect(listImpact).toBeFocused()
      const listDecision = page.getByRole('button', { name: `查看${CHANGE_TITLE}的决定版本`, exact: true })
      await listDecision.click()
      await page.getByRole('button', { name: '返回列表', exact: true }).click()
      await expect(listDecision).toBeFocused()
      await expect(page.getByRole('region', { name: '变更详情', exact: true })).toHaveCount(0)

      await goto('/__dev/flow-explorer?chain=sales_to_production')
      await verifyHeader('流程探索')
      await expectCanvasFits(page.getByRole('region', { name: '流程探索', exact: true }))
      await expect(layoutTrigger(page)).toContainText('业务泳道')
      await expect(page.locator('.erp-chain-design__lane')).toHaveCount(6)
      await chooseLayout(page, '阶段排布')
      const canvas = await verifySalesReading(page, assert)
      const contractOpen = page.getByRole('button', { name: '动作合同', exact: true })
      await contractOpen.click()
      const contractTable = page.getByRole('table', { name: '当前链路的动作合同', exact: true })
      await expect(contractTable.getByRole('columnheader')).toHaveText(['动作', '前置状态', '输出或交接', '办理岗位', '依据'])
      await expect(contractTable.locator('tbody tr[data-row-key]')).not.toHaveCount(0)
      await capture('03-flow-action-contracts')
      await contractTable.scrollIntoViewIfNeeded()
      await capture('03b-flow-action-contract-table', { fromTop: false })
      await canvas.scrollIntoViewIfNeeded()
      await page.setViewportSize({ width: 1920, height: 818 })
      await verifySalesReading(page, assert, { chooseWidth: false })
      await page.setViewportSize({ width: 1280, height: 800 })
      await verifySalesReading(page, assert, { chooseWidth: false })
      await assertNoHorizontalOverflow(page, '1280 销售链浏览')
      const later = canvas.getByText('财务批准采购', { exact: true })
      const surface = canvas.locator('.erp-chain-design__surface')
      const camera = () => surface.evaluate((element) => element.style.transform)
      const beforePan = await camera()
      await expect(later).not.toBeInViewport()
      await expect.poll(async () => {
        const [area, node] = await Promise.all([canvas.boundingBox(), later.boundingBox()])
        if (!area || !node) return false
        if (node.y >= area.y + 8 && node.y + node.height <= area.y + area.height - 8) return true
        await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
        await page.mouse.wheel(0, node.y < area.y ? -160 : 160)
        return false
      }, { intervals: [100, 150, 200], message: '向下滚动画布可读到财务批准采购' }).toBe(true)
      await expect.poll(camera).not.toBe(beforePan)
      await expect(later).toBeInViewport({ ratio: 0.9 })
      const firstRule = contractTable.getByRole('button', { name: /查看.+的规则与验证/u }).first()
      const beforeVerification = await camera()
      await firstRule.click()
      const verification = page.getByRole('dialog', { name: '规则与验证', exact: true })
      await verification.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(firstRule).toBeFocused()
      await expect(contractTable).toBeVisible()
      await expect.poll(camera).toBe(beforeVerification)

      const returnMap = page.getByRole('button', { name: /流程探索.*返回业务全流程地图/u })
      const enterSales = canvas.getByRole('button', { name: '查看步骤：销售受理到生产准备', exact: true })
      await returnMap.click()
      await expect(canvas).toHaveAttribute('data-view-mode', 'overview')
      await enterSales.click()
      await verifySalesReading(page, assert)
      await returnMap.click()
      await chooseChainScope(page, '销售受理到生产准备')
      await verifySalesReading(page, assert)
      await chooseLayout(page, '业务泳道')
      await page.locator('[data-diagram-layout-action="toggle"]').click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      const fullFit = page.getByRole('button', { name: '适应画布全图', exact: true })
      await fullFit.click()
      await expect(fullFit).toHaveAttribute('aria-pressed', 'true')
      await returnMap.click()
      await enterSales.click()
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
      await expect(page.getByRole('table', { name: '业务事实目录', exact: true }).getByRole('columnheader')).toHaveText(['事实', '何时成立', '影响', '幂等与纠正', '操作'])
      await tab('审批流程').click()
      await page.locator('summary').filter({ hasText: '节点合同' }).click()
      await expect(page.getByRole('table', { name: '审批流程节点合同', exact: true })).toBeVisible()
      await page.setViewportSize({ width: 1920, height: 1080 })

      await goto('/__dev/product-core')
      await chooseProductCoreOption(page, '台账状态', '可试用')
      await expect(page).toHaveURL((url) => url.searchParams.get('ledger_status') === '可试用')
      await chooseProductCoreOption(page, '内核归属', '已进入内核')
      await expect(page).toHaveURL((url) => url.searchParams.get('status') === 'entered')
      await input('搜索产品能力').fill('采购订单')
      await input('搜索产品能力').press('Enter')
      await expect(page).toHaveURL((url) => url.searchParams.get('q') === '采购订单')
      const ability = table.getByRole('button', { name: PURCHASE_ABILITY, exact: true })
      await ability.press('Enter')
      await expect(page).toHaveURL((url) => url.searchParams.get('status') === 'entered' && url.searchParams.get('q') === '采购订单' && url.searchParams.get('capability') === PURCHASE_ABILITY)
      const detail = page.getByRole('region', { name: '当前能力详情', exact: true })
      const inspection = detail.getByRole('link', { name: 'IQC 逐项验收', exact: true })
      await expect(inspection).toHaveAttribute('href', '/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_quality')
      await inspection.click()
      await expect(page.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()
      await page.getByRole('button', { name: '返回 产品能力', exact: true }).click()
      await expect(inspection).toBeFocused()
      await expect(page).toHaveURL((url) => url.searchParams.get('ledger_status') === '可试用' && url.searchParams.get('status') === 'entered' && url.searchParams.get('q') === '采购订单')

      assert.deepEqual(writes, [], '查阅和回退均为只读')
    },
  }
}
