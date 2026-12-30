import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { domainTools } from './devWorkspaceNavigation.mjs'
import { assertFulfillmentChainGeometry } from './fulfillmentChainAssertions.mjs'
import { chooseWorkbenchFilter } from './workbenchFilter.mjs'
import { chooseNodeObject, verifyArchiveLinks, verifyNodeRelations, verifyNodeSlice, selectModelTool } from './modelWorkspaceMenu.mjs'
import { ROLE_DISPLAY_NAMES } from '../../src/erp/utils/roleKeys.mjs'
import { expectSourceReflow, verifyLegendDivider, verifyReadingDivider } from './splitDividerAssertions.mjs'
import { assertFitCenter } from './diagramGeometryScenario.mjs'
import { measureWorkbenchAreas, workbenchAreas } from './pageLayoutAreas.mjs'
import { straightRuns } from '../../src/common/components/diagram/diagramRouting.mjs'
import { assertStraightWires } from './diagramRoutingAssertions.mjs'
import { expectCanvasFits } from './devBusinessChainDesignViewportScenarios.mjs'
import { layoutTrigger, grainControl, chooseChainScope, chooseGranularity, chooseLayout } from './devFlowExplorerControls.mjs'
import { createFlowExplorerExportScenario } from './devFlowExplorerExportScenario.mjs'
import { assertReadingView, chooseDiagramOverview, expectDiagramControlTooltip, verifyDiagramControlTooltips } from './diagramViewControlsAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { installMissingCoverage } from './devTestingOverviewAssertions.mjs'
import { assertReadableOnBackground } from './colorAssertions.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } from '../../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { showBusinessChainWhole } from '../../src/dev-workbench/config/devBusinessChainMap.mjs'
import { projectBusinessChainDrawing, singleChainDrawing } from '../../src/dev-workbench/config/devBusinessChainNotation.mjs'
import { businessChainEdgeLabel } from '../../src/dev-workbench/config/devBusinessChainDesignView.mjs'
import { CHAIN_READING_LAYERS, DEFAULT_BUSINESS_CHAIN_LAYOUT, businessChainHandoffView } from '../../src/dev-workbench/config/devBusinessChainReading.mjs'
import { buildBusinessScenes, PRODUCTION_SCENE } from '../../src/dev-workbench/config/devBusinessScenes.mjs'
import { buildFulfillmentChain, fulfillmentConnections } from '../../src/dev-workbench/config/devFulfillmentChain.mjs'

async function openSelectedNode(page) {
  await expect(page.locator('.erp-chain-design__card')).toHaveCount(0)
  await page.getByRole('button', { name: '查看节点资料', exact: true }).click()
  await expect(page.getByRole('button', { name: '关闭画布说明', exact: true })).toBeVisible()
}

async function expectStepNavigation(steps) {
  const action = steps.locator('tr[data-active="true"] th[scope="row"]')
  await expect(steps.getByRole('button', { name: '关闭', exact: true })).toBeInViewport()
  await expect(action).toBeInViewport({ ratio: 1 })
  await expect(action.locator('small')).toBeInViewport({ ratio: 1 })
}

async function verifySceneReferences(page, area) {
  const canvas = area.getByRole('group', { name: '业务链主线和条件分支' })
  const commands = area.locator('[data-workbench-area="operations"]').first()
  const entry = page.url()
  const geometry = () => canvas.evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return [x, y, width, height, window.scrollY, node.scrollLeft, node.scrollTop]
  })
  await expect(commands.locator('a')).toHaveCount(0)
  await expect(commands.getByRole('button', { name: /核对生产单与工序|核对同一张收货单/u })).toHaveCount(0)
  await expect(area.getByRole('group', { name: '关联条件与去向' }).locator('button, a')).toHaveCount(0)
  await canvas.evaluate((node) => { node.dataset.qaSource = 'original' })
  await expect(page.getByRole('button', { name: '全部功能', exact: true })).toHaveCount(0)
  const opener = page.getByRole('button', { name: '单据核对', exact: true })
  if (!await opener.count()) {
    await expect(page.getByRole('tablist', { name: '建模内容' }).getByRole('tab', { selected: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: /收货单核对|生产齐套核对/u })).toHaveCount(0)
    await expect(page).toHaveURL(entry)
    return
  }
  {
    const name = '单据核对'
    await opener.scrollIntoViewIfNeeded()
    const before = await geometry()
    await opener.click()
    const active = page.locator('.app-side-target [role="dialog"]:visible')
    await expect(active).toHaveCount(1)
    await expect(active.getByRole('tab', { name: '生产齐套核对', selected: true })).toBeVisible()
    await expect(active.locator('a[href]')).toHaveCount(0)
    await waitForFiniteAnimations(page)
    await expect(canvas).toHaveAttribute('data-qa-source', 'original')
    await expectSourceReflow(active)
    const during = await geometry()
    expect(during[2], name).toBeGreaterThan(0)
    expect(during[2], name).toBeLessThan(before[2])
    expect(during[0] + during[2], name).toBeLessThanOrEqual((await active.boundingBox()).x)
    expect(during.slice(5), name).toEqual(before.slice(5))
    await page.keyboard.press('Escape')
    await expect(active).toHaveCount(0)
    await expect(page).toHaveURL(entry)
    await expect(opener).toBeFocused()
    await expect.poll(geometry, { message: name }).toEqual(before)
  }
  const viewport = page.viewportSize()
  await page.setViewportSize({ width: 690, height: 470 })
  await waitForFiniteAnimations(page)
  // 页头入口在窄屏会换行，先让入口完整可见，再验证关闭时不会重置滚动位置。
  await opener.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 6))
  await expect(opener).toBeInViewport({ ratio: 1 })
  const top = await page.evaluate(() => window.scrollY)
  expect(top).toBeGreaterThan(0)
  await opener.click()
  const dialog = page.getByRole('dialog', { name: '单据核对', exact: true })
  await expect(dialog.getByRole('tab', { name: '生产齐套核对', selected: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(opener).toBeFocused()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toEqual(top)
  await page.setViewportSize(viewport)
  await waitForFiniteAnimations(page)
}

async function verifyReceiptSplit(page) {
  const batch = 'purchase-e2e-split-fixture'
  const generatedAt = '2026-10-22T03:00:00Z'
  const chainKeys = ['purchase_to_inventory', 'purchase_quality_disposition', 'purchase_posting_corrections']
  const stepsFor = (chainKey) => ['实点', '逐行核对'].map((label, index) => ({
    key: DEV_FLOW_STATE_CATALOG.businessChains.find((item) => item.key === chainKey).steps[index].key,
    label,
    number: index + 1,
    responsibleRole: '仓库',
    level: '页面夹具',
    status: 'not_run',
    statusLabel: '未执行',
    observed: `模拟读回${index + 1}`,
    fromLabel: '准备',
    toLabel: '读回',
    preconditions: ['已登记'],
    actions: [],
    results: ['模拟断言'],
    facts: [],
    evidence: [{ path: 'missing.json', label: '模拟附件' }],
  }))
  const report = {
    title: '采购分栏模拟批次',
    generatedAt,
    verdict: '仅验证布局',
    scope: { sourceCommit: 'a'.repeat(40), customer: 'demo', data: '页面夹具', mode: 'fixture', terminal: '读回', notIncluded: ['真实业务'], chainCount: 3, stepCount: 6, registeredScenarioCount: 0 },
    chains: chainKeys.map((key, index) => ({
      key,
      label: ['到货', '拒收', '纠正'][index],
      summary: '模拟核对',
      status: 'not_run',
      statusLabel: '未执行',
      stepCount: 2,
      steps: stepsFor(key),
      scenarios: [],
      evidence: [],
    })),
    metrics: { stepStates: { not_run: 6 } },
    lineage: [],
    findings: [],
    evidence: [],
    coverageLimits: ['仅验证布局'],
    createEdit: [],
    mobileActions: [],
    pages: [],
    printing: { templates: [] },
    pdfValidation: { templates: [] },
  }
  const url = '**/__dev/api/qa/business-chain-audit**'
  const read = (route) => route.fulfill({ json: new URL(route.request().url()).pathname.endsWith('/report')
    ? { batch, report, files: [], freshness: 'historical' }
    : { batches: [{ id: batch, generatedAt, chainKeys, status: 'ready' }] } })
  await page.route(url, read)
  try {
    await page.locator('.erp-scene__stage[data-side="main"]').first().click()
    await page.getByRole('region', { name: '当前环节' }).getByRole('button', { name: '采购分支实测', exact: true }).click()
    const original = page.viewportSize()
    const panel = page.getByRole('region', { name: '采购分支实测' })
    const divider = panel.getByRole('slider', { name: '调整采购核对步骤宽度' })
    const list = panel.getByRole('table', { name: '本批登记步骤' })
    await expect(list.locator('button, a')).toHaveCount(0)
    await list.getByRole('row').filter({ hasText: '逐行核对' }).click()
    await expect(panel.locator('a[href]')).toHaveCount(0)
    const receiptPanel = page.getByRole('dialog').filter({ has: panel })
    await expect(receiptPanel).toContainText(batch)
    await expect(receiptPanel).toContainText('历史报告')
    await expect(panel.locator('article')).toContainText('本批验证依据')
    await expect(panel.locator('article')).toContainText('模拟断言')
    await expect(panel.locator('article')).toContainText('模拟附件 · 未找到归档文件')
    await expect(panel.locator('article')).toContainText('未覆盖 · 真实业务')
    await expect(panel.locator('article')).toContainText(report.scope.sourceCommit)
    await expect(panel.locator('article')).toContainText('模拟读回2')
    // 外层查阅栏占用部分宽度。用足够宽的视口验证内层可调分栏，再回到原视口。
    await page.setViewportSize({ width: 1920, height: 1080 })
    await divider.waitFor()
    const index = panel.locator('.erp-receipt-check__index')
    const { width } = await index.boundingBox()
    await divider.press('ArrowRight')
    await expect.poll(async () => (await index.boundingBox()).width).toBeCloseTo(width + 20, 0)
    await divider.press('Enter')
    await expect(panel.locator('article')).toContainText('模拟读回2')
    await divider.press('Escape')
    await expect(panel).toBeHidden()
    await page.setViewportSize(original)
  } finally {
    await page.unroute(url, read)
  }
}

async function verifyMapSplit(page, panel, ratio) {
  const label = '调整右侧面板宽度'
  const handle = page.getByRole('slider', { name: label, exact: true })
  await handle.press('Enter')
  const expected = await handle.evaluate((el, fraction) => Math.round((el.parentElement.clientWidth - el.offsetWidth) * fraction), ratio)
  const width = () => handle.evaluate((el) => document.getElementById(el.getAttribute('aria-controls')).getBoundingClientRect().width)
  await expect.poll(width).toBeCloseTo(expected, 0)
  await expectSourceReflow(panel)
  await verifyReadingDivider(page, label, { right: true })
  await handle.press('End')
  await expect.poll(width).toBeGreaterThan(expected + 64)
  await expectSourceReflow(panel)
  await handle.press('Enter')
  await expect.poll(width).toBeCloseTo(expected, 0)
}

async function verifySceneSplit(page, detail, assertNoHorizontalOverflow) {
  const divider = page.getByRole('slider', { name: '调整当前环节详情宽度' })
  const selected = detail.getByRole('group', { name: '本环节动作' }).getByRole('button', { pressed: true })
  const stage = page.locator('.erp-scene__drawing [data-stage="release"]')
  const drawing = page.locator('.erp-scene__drawing')
  const close = detail.getByRole('button', { name: '关闭环节详情' })
  const original = (await drawing.boundingBox()).width
  await stage.focus()
  await expect(detail).toHaveCount(0)
  await expect(divider).toHaveCount(0)
  await stage.press('Enter')
  await expect(selected).toContainText('创建生产订单草稿')
  await expect(divider).toBeVisible()
  await expect.poll(async () => (await drawing.boundingBox()).width).toBeLessThan(original)
  await close.press('Escape')
  await expect(stage).toBeFocused()
  await expect(divider).toHaveCount(0)
  await expect.poll(async () => (await drawing.boundingBox()).width).toBeCloseTo(original, 0)
  const tools = page.getByRole('group', { name: '场景探索工具' })
  await expect(tools.getByRole('button', { name: /试走/u })).toHaveCount(0)
  await stage.click()
  await expect(selected).toContainText('创建生产订单草稿')
  await expect(detail.getByRole('button', { name: /^(上一步|下一步)$/u })).toHaveCount(0)
  await detail.getByRole('group', { name: '关联条件与去向' }).getByRole('button', { name: /发布生产订单/u }).click()
  await expect(selected).toContainText('发布生产订单')
  await page.goBack()
  await expect(selected).toContainText('创建生产订单草稿')
  await close.click()
  await stage.click()
  await divider.scrollIntoViewIfNeeded()
  const initial = Number(await divider.getAttribute('aria-valuenow'))
  const before = (await detail.boundingBox()).width
  const box = await divider.boundingBox()
  const x = box.x + box.width / 2
  // 顶栏吸顶时可能遮住分隔条上端，拖动用户实际看到的手柄。
  const y = box.y + box.height / 2
  expect(await divider.evaluate((node, point) => document.elementFromPoint(point.x, point.y) === node, { x, y })).toBe(true)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y, { steps: 8 })
  await expect.poll(async () => (await detail.boundingBox()).width).toBeCloseTo(before - 60, 0)
  if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/scene-split-drag.png` })
  await page.mouse.up()
  await expect(divider).toHaveAttribute('aria-valuenow', String(initial - 60))
  await expect(selected).toContainText('创建生产订单草稿')
  await page.reload()
  await expect(divider).toHaveAttribute('aria-valuenow', String(initial - 60))
  await divider.press('Home')
  await expect(divider).toHaveAttribute('aria-valuenow', '396')
  await divider.press('End')
  await assertNoHorizontalOverflow(page, '环节详情最大宽度')
  await page.setViewportSize({ width: 720, height: 864 })
  await expect(divider).toHaveCount(0)
  await expect(selected).toContainText('创建生产订单草稿')
  await expect(drawing).toBeHidden()
  await close.click()
  await expect(drawing).toBeVisible()
  await expect(stage).toBeFocused()
  await stage.click()
  await expect(detail).toBeVisible()
  await page.setViewportSize({ width: 1536, height: 864 })
  await divider.press('Enter')
  await expect(divider).toHaveAttribute('aria-valuenow', String(initial))
  await close.click()
  await expect(drawing).toBeVisible()
  await expect(detail).toHaveCount(0)
  await page.evaluate(() => window.scrollTo(0, 0))
}

const workingKey = 'plush-workbench:business-chain-design:working'
const readingKey = 'plush-workbench:business-chain-design:reading'
const recentDraft = {
  nodes: [{ id: 'node:purchase_order', x: 96, y: 80, manual: true }],
  edges: [],
  ideas: [{ text: '保留原来的阅读备注' }],
  presentation: { mode: 'all' },
}

const library = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)
const businessScenes = buildBusinessScenes(DEV_FLOW_STATE_CATALOG, library)
const productionScene = businessScenes.find(({ key }) => key === PRODUCTION_SCENE)
const allRelationLayers = CHAIN_READING_LAYERS.map(({ value }) => value)
const wholeChain = (chainKey, layers, mode = 'all', layout = DEFAULT_BUSINESS_CHAIN_LAYOUT) => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chainKey)
  const arranged = { ...draft, presentation: { ...draft.presentation, layout } }
  const projected = singleChainDrawing(arranged, library, mode)
  return projectBusinessChainDrawing(projected, library, { scope: 'whole', mode, layout, layers })
}

async function verifyAtlasHeight(page) {
  const original = page.viewportSize()
  const chart = page.locator('[data-fulfillment-chain]')
  const toolbar = page.locator('.erp-model-page [data-workbench-area="operations"]')
  const measurements = []
  for (const [key, label, width] of [
    ['atlas', '17 环节履约总图', original.width],
    ['handoffs', '11 链跨链交接', original.width],
    ['return', '17 环节履约总图', original.width],
    ['wrapped', '17 环节履约总图', 1024],
    ['restored', '17 环节履约总图', original.width],
  ]) {
    if (page.viewportSize().width !== width) await page.setViewportSize({ ...original, width })
    await selectModelTool(page, label)
    await toolbar.locator('.erp-formula-ref').waitFor()
    await waitForFiniteAnimations(page)
    const metrics = await toolbar.evaluate((panel) => {
      const style = getComputedStyle(panel)
      const bounds = panel.getBoundingClientRect()
      const tabs = panel.querySelector('[role="tablist"]').getBoundingClientRect()
      const tools = panel.querySelector('.erp-formula-ref').getBoundingClientRect()
      return {
        padding: style.padding,
        height: bounds.height,
        edges: [
          tabs.top - bounds.top - parseFloat(style.borderTopWidth),
          bounds.right - tools.right - parseFloat(style.borderRightWidth),
          bounds.bottom - tools.bottom - parseFloat(style.borderBottomWidth),
          tabs.left - bounds.left - parseFloat(style.borderLeftWidth),
        ],
      }
    })
    measurements.push({ key, ...metrics })
    await toolbar.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/toolbar-${key}.png` })
  }
  await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/toolbar-insets.json`, JSON.stringify(measurements, null, 2))
  for (const { key, edges, height } of measurements) {
    expect(edges, `${key} 页签和末尾工具距操作区内沿`).toEqual([6, 12, 6, 12])
    expect(height, `${key} 操作区高度`).toBe(key === 'wrapped' ? 94 : 50)
  }
  for (const size of [original, { width: 1920, height: 873 }]) {
    await page.setViewportSize(size)
    await assertFulfillmentChainGeometry(chart)
    await expect(chart.locator('[data-stage-card]')).toHaveCount(17)
  }
  await chart.getByRole('button', { name: '隐藏图例' }).click()
  await assertFulfillmentChainGeometry(chart)
  await chart.getByRole('button', { name: '显示图例' }).click()
  await page.setViewportSize(original)
}

async function verifyAtlasBranches(page, assertNoHorizontalOverflow) {
  const original = page.viewportSize()
  const chart = page.locator('[data-fulfillment-chain]')
  const panel = page.getByRole('region', { name: '流程详情' })
  const areas = await page.locator('.erp-model-page').evaluate(measureWorkbenchAreas, { selectors: workbenchAreas })
  expect(areas).toMatchObject({ kinds: ['title', 'operations', 'content'], reading: false, errors: [] })
  const { edges } = fulfillmentConnections(buildFulfillmentChain())
  await assertFulfillmentChainGeometry(chart)
  for (const { from, to, kind } of edges) {
    const wire = chart.locator(`[data-wire-from="${from}"][data-wire-to="${to}"]`)
    await expect(wire).toHaveCount(1)
    await expect(wire).toHaveAttribute('data-connection-kind', kind)
    if (kind !== 'condition') continue
    const card = chart.locator(`[data-graph-node="${to}"]`)
    await expect(card).toContainText(to === 'customer_advance' ? '按订单约定' : '按合同约定')
    await card.press('Enter')
    await expect(card).toHaveAttribute('aria-pressed', 'true')
    await expect(panel.locator('[data-stage-normal]')).toHaveAttribute('data-stage-normal', to)
    await expect(panel.getByRole('tab', { name: '异常处理' })).toBeVisible()
  }
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    chart.getByRole('button', { name: '导出 SVG' }).click(),
  ])
  const exported = await fs.readFile(await download.path(), 'utf8')
  expect(exported.match(/data-graph-node=/gu)).toHaveLength(17)
  expect(exported.match(/data-conditional-wire=/gu)).toHaveLength(2)
  await page.locator('.app-panel-close').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await chart.locator('[data-graph-node="financial_settlement"]').press('Space')
  await expect(panel.locator('[data-stage-normal="financial_settlement"]')).toBeVisible()
  const tabs = panel.getByRole('tablist', { name: '履约环节详情' })
  const drill = panel.getByRole('link', { name: '下钻 L1 所属业务链', exact: true })
  await expect(drill).toBeVisible()
  expect(await tabs.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  const [strip, link] = await Promise.all([tabs.boundingBox(), drill.boundingBox()])
  expect(Math.abs(strip.y + strip.height / 2 - link.y - link.height / 2)).toBeLessThanOrEqual(1)
  await assertNoHorizontalOverflow(page, '窄屏履约总图')
  await page.locator('.app-panel-close').click()
  await page.setViewportSize(original)
}

function versionTab(page, label) {
  return page.locator('[data-workbench-area="operations"]').getByRole('tablist', { name: '版本查阅方式' })
    .getByRole('tab', { name: label, exact: true })
}

async function verifyDirectoryPresence(page) {
  const selected = page.locator('[data-selected-node]')
  const filters = page.getByRole('group', { name: '建模目录筛选' })
  const change = (option) => chooseWorkbenchFilter(page, '画布归属', option)
  const pager = page.getByLabel('建模目录分页', { exact: true })
  const heading = page.locator('.erp-archive-heading')
  const statistics = filters.getByRole('button', { name: '查看统计口径说明' })
  const references = page.locator('.erp-archive-catalog thead').getByRole('button', { name: '查看引用次数说明' })
  await expect(heading).toHaveText('建模清单（285）')
  await references.focus()
  await expect(page.getByText(/同一步骤在不同阶段出现，分别计次/u)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(references).toHaveAttribute('aria-expanded', 'false')
  await change('上画布节点 (213)')
  await expect(pager).toContainText('共 213 条')
  await expect(page.locator('tr[data-archive-id] [data-canvas-role]')).toHaveCount(0)
  await expect.poll(() => filters.evaluate((root) => {
    const controls = [...root.querySelectorAll('.erp-choice-popover__trigger, .erp-archive-presence button, input, .erp-workbench-toolbar__actions button')]
    const centers = controls.map((control) => {
      const box = control.getBoundingClientRect()
      return box.top + box.height / 2
    })
    const values = [...root.querySelectorAll('.erp-choice-popover__trigger > span:first-child')]
    return controls.length >= 9 && Math.max(...centers) - Math.min(...centers) < 4 &&
      values.every((value) => value.scrollWidth <= value.clientWidth + 1)
  }), { message: '1440px 画布归属、搜索及清除筛选同排' }).toBe(true)
  await change('父级聚合分组 (42)')
  const parent = library.byId.get('step:effective_bom:calls_domain_command:material_request')
  const row = page.locator(`[data-archive-id="${parent.id}"]`)
  await expect(row.locator('th')).toContainText('· 聚合分组（含 3 个子动作 · 画布已拆解）')
  await expect(row.locator('.ant-tag-purple')).toHaveText('流程分组')
  await row.click()
  await expect(heading).toHaveText('建模清单（42）')
  await expect(selected).toHaveAttribute('data-selected-node', parent.id)
  const current = page.url()
  const scrollTop = () => page.locator('.erp-archive-scroll').evaluate((element) => element.scrollTop)
  const position = await scrollTop()
  await statistics.click()
  const counts = page.getByRole('table', { name: '全库登记项的画布归属' })
  await expect(counts).toBeInViewport({ ratio: 0.98 })
  await expect(counts.locator('tbody tr')).toHaveText([
    /上画布节点213单独显示节点/u, /聚合分组42展开子节点/u, /引用23复用标准定义/u, /流程变体7与代表节点合并显示/u,
  ])
  await expect(page.getByText('全库登记 285 项（不随筛选变化）')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(counts).toBeHidden()
  await expect(statistics).toBeFocused()
  await expect(page).toHaveURL(current)
  await expect(selected).toHaveAttribute('data-selected-node', parent.id)
  expect(await scrollTop()).toBe(position)
  const members = selected.getByRole('group', { name: '包含节点' })
  await expect(members).toContainText('不重复绘制父框')
  await expect(selected.getByRole('link', { name: '在节点拓扑定位拆解节点' })).toBeInViewport()
  await members.getByRole('button').nth(1).click()
  await expect(selected).toHaveAttribute('data-selected-node', parent.splitInto[1])
  await expect(page.locator('tr[data-archive-id][aria-selected=true]')).toHaveAttribute('data-archive-id', parent.splitInto[1])
  await selected.getByRole('group', { name: '所属分组' }).locator(`[data-node-target="${parent.id}"]`).click()
  await expect(selected).toHaveAttribute('data-selected-node', parent.id)
  await page.goBack()
  await expect(selected).toHaveAttribute('data-selected-node', parent.splitInto[1])
  await page.goBack()
  await expect(selected).toHaveAttribute('data-selected-node', parent.id)
  await expect(pager).toContainText('共 42 条')
  await change('引用与变体 (30)')
  await expect(pager).toContainText('共 30 条')
  await expect(page.locator('[data-canvas-role="variants"]')).toHaveCount(7)
  const ref = library.byId.get('step:purchase_order:starts_process:purchase_approval')
  await page.locator(`[data-archive-id="${ref.id}"]`).click()
  await expect(selected.getByRole('link', { name: '在节点拓扑定位代表节点' })).toBeInViewport()
  await selected.getByRole('button', { name: /^标准定义/u }).click()
  await expect(selected).toHaveAttribute('data-selected-node', ref.representedBy)
  await expect(page).toHaveURL(({ searchParams }) => searchParams.get('library') === 'all' && !searchParams.has('presence'))
  await selected.getByRole('group', { name: '复用本定义的引用条目' }).locator(`[data-node-target="${ref.id}"]`).click()
  await expect(selected).toHaveAttribute('data-selected-node', ref.id)
  await page.goBack()
  await expect(selected).toHaveAttribute('data-selected-node', ref.representedBy)
  await page.goBack()
  await expect(selected).toHaveAttribute('data-selected-node', ref.id)
  await filters.getByRole('button', { name: '清除筛选' }).click()
  await expect(page).toHaveURL(({ search }) => search === '?library=all')
}

async function verifyModelWorkspace(page, assertNoHorizontalOverflow) {
  const capture = async (name) => {
    if (process.env.STYLE_L1_OUTPUT_DIR) {
      await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/workbench-${name}.png`, animations: 'disabled' })
    }
  }
  const selected = page.locator('[data-selected-node]')
  await expect(selected).toContainText('仓库确认本次合格行入库')
  const primary = page.getByRole('tablist', { name: '业务地图视图' })
  await expect(primary.getByRole('tab')).toHaveText(['L0 订单履约全景', 'L1 业务链与推演 (11 链)', 'L2 节点契约字典 (285)', '版本对比'])
  await expect(page.getByRole('table', { name: '建模清单' }).getByRole('columnheader')).toHaveText(['名称', '领域', '类型', '关联岗位', '引用'])
  await expect(selected).toContainText('37 / 285')
  await page.getByRole('button', { name: /^建模分类：/u }).click()
  const categories = page.getByRole('dialog', { name: '选择建模分类' })
  await expect(categories.locator('.erp-filter-chip__label')).toHaveText([
    '全部 (285)', '标准动作 (118)', '业务对象 (69)', '流程环节 (129)',
  ])
  await categories.getByRole('button', { name: '关闭建模分类面板' }).click()
  await expect(page.getByRole('button', { name: /^(查阅范围|档案索引)/u })).toHaveCount(0)
  const ref = page.locator('[data-archive-id="step:purchase_order:starts_process:purchase_approval"]')
  await expect(ref.locator('th')).toContainText('引用')
  await expect(ref.locator('td').nth(1)).toHaveText('业务动作')
  await expect(selected.locator('[role="tab"]')).toHaveText(['契约全貌', '准入规则 (2)', '状态跃迁 (2)', '协同分工', '账本事实 (2)', '验证依据 (9)'])
  for (const width of [1920, 1024, 1440]) {
    await page.setViewportSize({ width, height: width === 1920 ? 873 : 900 })
    if (width >= 1440) {
      await expect
        .poll(
          () => selected.getByRole('tablist', { name: '节点内容' }).evaluate((el) => {
            const tabs = [...el.querySelectorAll('[role="tab"]')]
            return tabs.length === 6 && el.scrollWidth <= el.clientWidth + 1 &&
              tabs.every((tab) => tab.offsetTop === tabs[0].offsetTop && tab.offsetWidth > 0)
          }),
          { message: `${width}px 动作节点六个页签完整同排可见` }
        )
        .toBe(true)
    }
    await expect(selected.getByRole('heading', { name: /仓库确认本次合格行入库 · 动作契约/u })).toBeVisible()
    await expect(selected.locator('svg.erp-model-plot [data-graph-node]')).toHaveCount(5)
    await expect(selected.locator('svg.erp-model-plot path[data-graph-edge]:not([aria-hidden="true"])')).toHaveCount(6)
    await expect(page.locator('.erp-model-side')).toBeInViewport({ ratio: 0.98 })
    await assertNoHorizontalOverflow(page, `建模工作台分栏 ${width}`)
    const contract = selected.locator('[data-chart="contract"]')
    await expect.poll(() => contract.evaluate((root) => {
      const box = root.querySelector('.erp-diagram-canvas').getBoundingClientRect()
      return [...root.querySelectorAll('[data-graph-node]')].every((item) => {
        const r = item.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && r.top >= box.top && r.bottom <= box.bottom && r.left >= box.left && r.right <= box.right
      })
    }), { message: '五元组全部端点在初始画布内' }).toBe(true)
    if (width === 1920) {
      await expect(contract.locator('[data-graph-node="output"] text').last()).toHaveText('办理结果与交接')
      await expect(selected.locator('[data-contract-detail="input"]')).toBeVisible()
    }
    await capture(`nodes-${width}`)
  }
  const direct = page.url()
  await verifyNodeSlice(selected, '契约全貌')
  await expect(selected.locator('[data-chart="contract"]')).toHaveCount(1)
  await expect(selected.locator('.erp-model-bridge')).toBeVisible()
  await expect(selected.locator('svg.erp-model-bridge__svg')).toBeVisible()
  await expect(selected.locator('.erp-model-bridge')).toContainText('InventoryUsecase.PostPurchaseReceiptForAccess')
  const bindingSwitch = selected.getByRole('group', { name: 'ERP 1:1 对应视图', exact: true })
  await bindingSwitch.getByRole('button', { name: '六维落点明细表', exact: true }).click()
  const binding = selected.getByRole('table', { name: 'ERP 系统对应落点' })
  await expect(binding).toBeVisible()
  await expect(selected.locator('.erp-model-bridge')).toHaveCount(0)
  await expect(binding.locator('tbody tr')).toHaveCount(6)
  await expect(binding).toContainText('InventoryUsecase.PostPurchaseReceiptForAccess')
  await bindingSwitch.getByRole('button', { name: '1:1 映射拓扑', exact: true }).click()
  await expect(selected.locator('.erp-model-bridge')).toBeVisible()
  for (const [key, name] of [['input', 'In 输入与前态'], ['guard', 'Guard 岗位·权限·决策表'], ['execution', 'Exec 接口与六层落点'], ['commit', 'Commit 事务·幂等·账本事实'], ['output', 'Out 产出状态与下游']]) {
    const item = selected.locator(`[data-graph-node="${key}"]`)
    await expect(item).toHaveAccessibleName(name)
    await item.press('Enter')
    await expect(selected.locator('[data-contract-detail]')).toHaveAttribute('data-contract-detail', key)
    await expect(page).toHaveURL(direct)
  }
  const contractPlot = selected.locator('[data-chart="contract"]')
  const currentCamera = () => contractPlot.evaluate((root) => {
    const viewport = root.querySelector('[data-diagram-viewport], .erp-dev-visualization__figure-viewport')
    const { x, y, width, height } = root.querySelector('.erp-model-plot').getBoundingClientRect()
    return [x, y, width, height, viewport.scrollLeft, viewport.scrollTop]
  })
  const camera = await currentCamera()
  const guide = selected.getByRole('button', { name: '五元组公式', exact: true })
  const noAutomaticGuide = async () => {
    await expect(page.getByRole('dialog', { name: '就地解读' })).toHaveCount(0)
    await expect(guide).toBeVisible()
    await expect(page.locator('[data-chart="contract"]')).toHaveCount(1)
  }
  await contractPlot.locator('[data-graph-node="commit"]').click()
  await noAutomaticGuide()
  for (const key of ['input-commit', 'commit-output']) {
    const edge = contractPlot.locator(`path[data-graph-edge="${key}"][role="button"]`)
    await edge.press('Enter')
    await expect(edge).toBeFocused()
    await expect(edge).toHaveAttribute('data-connection-focus', 'lit')
    await expect(selected.locator('[data-contract-detail="commit"]')).toBeVisible()
    await noAutomaticGuide()
  }
  await expect(selected.locator('[data-part], [data-formula-topic]')).toHaveCount(0)
  await expect(selected.locator('button[data-model-topic]')).toHaveCount(1)
  await guide.click()
  const tupleCard = page.locator('.erp-formula-ref__card:visible')
  await expect(tupleCard).toContainText('Node = ⟨In, Guard, Exec, Commit, Out⟩')
  await expect(tupleCard).toContainText('五问切分律')
  await expect(tupleCard.locator('svg.erp-formula-mini-svg')).toHaveCount(2)
  await expect(tupleCard.getByRole('img', { name: /^五元组/u })).toContainText('Commit 提交')
  await expect(tupleCard.getByRole('img', { name: /^五问切分律/u })).toContainText('拆分为独立节点')
  await expect.poll(() => tupleCard.evaluate((card) => {
    const figures = [...card.querySelectorAll('svg.erp-formula-mini-svg')]
    return card.clientHeight <= Math.min(innerHeight * 0.72, 560) + 1 && figures.every((svg) => {
      const bounds = svg.getBoundingClientRect()
      const boxes = [...svg.querySelectorAll('text')].map((text) => text.getBoundingClientRect())
      return [...svg.querySelectorAll('text')].every((text, i) => {
        const scale = text.getScreenCTM()
        const box = boxes[i]
        return parseFloat(getComputedStyle(text).fontSize) * Math.hypot(scale.a, scale.b) >= 12 &&
          box.left >= bounds.left && box.right <= bounds.right && box.top >= bounds.top && box.bottom <= bounds.bottom &&
          boxes.slice(i + 1).every((other) => box.right <= other.left || box.left >= other.right ||
            box.bottom <= other.top || box.top >= other.bottom)
      })
    })
  }), { message: '钉住后文字可读，微缩图内无重叠或裁切' }).toBe(true)
  await expect(tupleCard.getByRole('link')).toHaveCount(0)
  await expect(tupleCard).not.toContainText(/库存可用量|仓库确认本次合格行入库|业务覆盖/u)
  await page.keyboard.press('Escape')
  await contractPlot.locator('[data-graph-node="guard"]').click()
  await expect(contractPlot.locator('[data-graph-node="guard"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(selected.locator('[data-contract-detail="guard"]')).toBeVisible()
  await contractPlot.locator('[data-graph-node="commit"]').click()
  await expect.poll(currentCamera).toEqual(camera)
  await expect(page).toHaveURL(direct)
  await primary.getByRole('tab', { name: /^L1 业务链/u }).click()
  await expect(page.getByRole('group', { name: '场景探索工具' })).toBeVisible()
  await selectModelTool(page, '阶段路线')
  const bookmark = async (workspace) => {
    await page.goto(new URL(`/__dev/flow-explorer?workspace=${workspace}`, page.url()).href)
    await expect(page.getByRole('tablist', { name: '建模内容' }).getByRole('tab')).toHaveText(['阶段路线', '节点拓扑'])
  }
  await bookmark('process')
  await expect(page.getByRole('heading', { name: /采购到货.*BPMN/u })).toBeVisible()
  await expect(page.locator('#flow-review-panel')).toContainText('仓库确认本次合格行入库')
  await expect(page.getByRole('tab', { name: '节点契约', exact: true })).toBeVisible()
  await expect
    .poll(
      () =>
        page
          .locator('#flow-review-panel')
          .getByRole('tablist', { name: '流程节点资料' })
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      { message: '1440px 流程节点资料 5 个页签完整同排可见' }
    )
    .toBe(true)
  const topic = page.getByRole('tablist', { name: '建模内容' }).getByRole('tab', { selected: true })
  await expect(topic).toHaveText('阶段路线')
  await capture('process')
  await primary.getByRole('tab', { name: 'L0 订单履约全景' }).click()
  const atlas = page.locator('[data-fulfillment-chain]')
  await expect(atlas.locator('[data-graph-node]')).toHaveCount(17)
  const stageInfo = page.locator('[aria-label="流程详情"]')
  const entries = buildFulfillmentChain().phases.flatMap((phase) => phase.entries)
  for (const stage of ['customer_advance', 'supplier_advance', 'purchase_count', 'incoming_quality']) {
    const node = atlas.locator(`[data-graph-node="${stage}"]`)
    await node.click()
    await expect(stageInfo).toContainText('办理结果与岗位交接')
    const chain = entries.find(({ step }) => step.stage === stage).step.business_chain
    await expect(stageInfo.getByRole('link', { name: '下钻 L1 所属业务链', exact: true })).toHaveAttribute('href', `/__dev/flow-explorer?scene=${chain}`)
    await expect(page).toHaveURL((url) => url.searchParams.get('flow_stage') === stage)
  }
  await expect(topic).toHaveText('17 环节履约总图')
  await capture('atlas')
  await verifyAtlasBranches(page, assertNoHorizontalOverflow)
  await primary.getByRole('tab', { name: '版本对比' }).click()
  const versions = page.getByRole('table', { name: '登记流程版本' })
  const processView = page.locator('.erp-dev-flow-process-definition')
  await expect(versionTab(page, '交接差异')).toHaveAttribute('aria-selected', 'true')
  const originalViewport = page.viewportSize()
  await page.setViewportSize({ width: 1440, height: 900 })
  const comparisonBar = page.locator('.erp-model-page [data-workbench-area="operations"]')
  await expect(comparisonBar.getByRole('tab')).toHaveCount(4)
  await expect(comparisonBar.locator('button[data-picker="fixed"]')).toHaveCount(3)
  await expect(comparisonBar.getByRole('button', { name: '版本规则' })).toBeVisible()
  await expect.poll(async () => (await comparisonBar.boundingBox()).height).toBeLessThanOrEqual(54)
  await chooseWorkbenchFilter(page, '对照范围', '自选对比')
  await expect(comparisonBar.getByRole('button', { name: /^对比基准：/u })).toBeVisible()
  await expect(comparisonBar.getByRole('button', { name: '交换方案' })).toBeVisible()
  await expect.poll(async () => (await comparisonBar.boundingBox()).height).toBeLessThanOrEqual(54)
  await chooseWorkbenchFilter(page, '对照范围', '同版变体')
  await page.setViewportSize(originalViewport)
  await expect(page.locator('.erp-model-page:visible [data-workbench-area="content"]:visible')).toHaveCount(1)
  await expect(versions).toHaveCount(0)
  await expect(processView).toHaveCount(0)
  await expect(page.locator('[data-chart="comparison"] [data-graph-node]')).toHaveCount(6)
  const after = page.locator('[data-chart="comparison"] [data-graph-node="after"]')
  const detail = page.getByRole('dialog', { name: '交接差异详情' })
  await after.focus()
  await expect(detail).toHaveCount(0)
  await after.click()
  await expect(detail).toContainText('对比方案')
  await expect(detail).toContainText('基准方案')
  await capture('versions')
  await detail.press('Escape')
  await expect(after).toBeFocused()
  await expect(detail).toHaveCount(0)
  await versionTab(page, '完整流程').click()
  await expect(processView).toBeVisible()
  await expect(page.locator('[data-chart="comparison"]')).toHaveCount(0)
  await versionTab(page, '登记版本').click()
  await expect(versions).toBeVisible()
  await expect(processView).toHaveCount(0)
  await versionTab(page, '候选配置').click()
  await expect(versions).toHaveCount(0)
  await expect(page.getByRole('tabpanel', { name: '候选配置' })).toContainText('候选配置')
  await versionTab(page, '交接差异').click()
  await expect(after).toHaveAttribute('aria-pressed', 'true')
  await expect(detail).toHaveCount(0)
  await after.press('Enter')
  await expect(detail).toContainText('对比方案')
  await detail.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(after).toBeFocused()
  const versionsURL = page.url()
  await expect(page.getByRole('button', { name: '全部功能', exact: true })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(versionsURL)
  await expect(primary.getByRole('tab', { selected: true })).toHaveAccessibleName('版本对比')
  await primary.getByRole('tab', { name: /^L2 节点契约字典/u }).click()
  await expect(primary.getByRole('tab', { selected: true })).toHaveAccessibleName('L2 节点契约字典 (285)')
  await expect(selected).toHaveAttribute('data-selected-node', 'step:purchase_accepted:posts_fact:purchase_lot')
  await expect(page).toHaveURL(direct)
  await selectModelTool(page, '节点契约字典')
  const lookup = page.getByRole('searchbox', { name: '搜索建模目录' })
  await lookup.fill('仓库确认本次合格行入库')
  await lookup.press('Enter')
  const results = page.getByRole('table', { name: '建模清单' })
  await expect(results).toContainText('仓库确认本次合格行入库')
  await expect(results.locator('button,a')).toHaveCount(1)
  await expect(results.locator('thead button')).toHaveAccessibleName('查看引用次数说明')
  await expect(results.locator('tbody button, tbody a')).toHaveCount(0)
  await capture('directory')
  await selectModelTool(page, '11 链跨链交接')
  const scope = page.getByLabel('交接范围', { exact: true })
  const map = page.locator('.erp-dev-handoffs .erp-diagram-canvas')
  const relations = page.getByRole('table', { name: '跨链交接清单' }).locator('tbody tr')
  await expect(map).toBeVisible()
  await expect(relations).toHaveCount(0)
  await scope.getByText(/直接关系清单/u).click()
  await expect(map).toHaveCount(0)
  await expect(relations).toHaveCount(7)
  await relations.first().click()
  await expect(page.locator('.erp-model-guard')).toBeVisible()
  await expect(map).toBeVisible()
  await expect(relations).toHaveCount(0)
  await scope.getByText(/全部关系清单/u).click()
  await expect(map).toHaveCount(0)
  await expect(relations).toHaveCount(18)
  await page.setViewportSize({ width: 390, height: 844 })
  await assertNoHorizontalOverflow(page, '跨链交接清单')
  await page.setViewportSize({ width: 1440, height: 900 })
  await bookmark('connections')
  await expect(page.getByRole('tablist', { name: '编排工具' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '试删入库' })).toHaveCount(0)
  await page.locator('.erp-model-directory').getByRole('button', { name: '异常回接', exact: true }).click()
  const recovery = page.locator('.erp-model-note [data-example="exception-return"]')
  await expect(page.locator('.erp-model-note .erp-diagram-view-controls')).toHaveCount(1)
  await expect(recovery.locator('[data-wire]')).toHaveCount(4)
  await recovery.getByRole('button', { name: '返工后', exact: true }).press('Enter')
  await expect(page.locator('.erp-model-note')).toContainText('当前连线 异常处置 → 成品检验 · 返工后')
  await recovery.getByRole('button', { name: '报废', exact: true }).press('Enter')
  await expect(page.locator('.erp-model-note')).toContainText('当前连线 异常处置 → 原批终止 · 报废')
  await bookmark('process')
  await page.getByRole('tab', { name: '双入口反例', exact: true }).click()
  await page.getByText('整单命令', { exact: true }).click()
  await expect(page.getByLabel('同单推演')).toContainText('整单受阻，未写库存')
  await page.getByText('先退厂', { exact: true }).click()
  await expect(page.getByLabel('同单推演')).toContainText('拒收处置完成后可入库')
  await bookmark('checks')
  await expect(page.locator('.erp-model-directory button')).toHaveCount(6)
  await assertNoHorizontalOverflow(page, '建模工作台检查点')
  await expect(page.locator('.erp-model-detail [href]')).toHaveCount(0)
  await selectModelTool(page, '节点契约字典')
  await expect(page).toHaveURL((url) => url.search === '?library=all')
  await expect(page.locator('[data-selected-node]')).toContainText('仓库确认本次合格行入库')
}

export function createDevFlowExplorerScenarios({
  assert,
  assertNoHorizontalOverflow,
  startNoWriteAudit,
}) {
  const writes = new WeakMap()
  const packagingRPCs = new WeakMap()
  return [
    {
      name: 'dev-navigation-in-context',
      path: '/__dev/task-handling?stage=material_inbound',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const capture = async (name) => {
          if (process.env.STYLE_L1_OUTPUT_DIR) {
            await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/${name}.png`, animations: 'disabled' })
          }
        }
        const detail = page.getByRole('region', { name: '动作关联' })
        await expect(detail.getByText('办理条件', { exact: true })).toBeVisible()
        await expect(detail).toContainText('仓库确认本次合格行入库')
        await expect(page.getByText('查看标准节点与连线', { exact: true })).toHaveCount(0)
        await expect(detail.locator('a')).toHaveCount(0)
        await capture('task')
        await page.goto(new URL('/__dev/flow-explorer?scene=production_to_inventory', page.url()).href)
        await page.locator('.erp-scene__stage[data-stage="release"]').click()
        await expect(page.getByRole('group', { name: '场景探索工具' }).getByRole('button', { name: /试走/u })).toHaveCount(0)
        await expect(page.getByText(/^(查看完整链路图|节点与连线|带入组合|查看履约工序)$/u)).toHaveCount(0)
        const handoff = page.getByRole('group', { name: '关联条件与去向' })
        await expect(handoff).toContainText('发布生产订单')
        await expect(handoff.locator('a')).toHaveCount(0)
        await handoff.getByRole('button', { name: /发布生产订单/u }).click()
        await expect(page.locator('.erp-scene__list [aria-pressed="true"]')).toContainText('发布生产订单')
        await page.goBack()
        await expect(page.locator('.erp-scene__list [aria-pressed="true"]')).toContainText('创建生产订单草稿')
        await capture('scene')
        await selectModelTool(page, '节点拓扑')
        await expect(page.getByRole('button', { name: '流程范围：生产执行、成品入库与包装', exact: true })).toBeVisible()
        assert.deepEqual(writes.get(page), [])
      },
    },
    ...[1920, 390].map((width) => ({
      name: `dev-modeling-views-${width}`,
      path: '/__dev/flow-explorer?scene=purchase_to_inventory',
      viewport: { width, height: width === 390 ? 844 : 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const views = page.getByRole('tablist', { name: '业务地图视图' })
        const heading = page.getByRole('heading', { name: '建模工作台', level: 1 })
        const header = page.locator('.erp-dev-page-header').filter({ has: views })
        const topic = page.locator('[data-workbench-area="operations"]').getByRole('tablist', { name: '建模内容' })
        await expect(topic).toBeVisible()
        const { height } = await views.boundingBox()
        const checkHeader = async (count) => {
          await expect(header.getByRole('tablist')).toHaveCount(1)
          await expect(views.getByRole('tab')).toHaveCount(4)
          await expect(header.getByRole('tab', { selected: true })).toHaveCount(1)
          const active = views.getByRole('tab', { selected: true })
          await expect(active).toBeInViewport({ ratio: 0.98 })
          if (width === 390) {
            assert.deepEqual(await views.getByRole('tab').allInnerTexts(), ['全景', '业务链', '字典', '版本'])
          }
          await expect(header.getByRole('combobox', { name: '建模内容' })).toHaveCount(0)
          await expect(topic).toHaveCount(count ? 1 : 0)
          if (count) await expect(topic.getByRole('tab')).toHaveCount(count)
          await expect(page.getByRole('dialog', { name: '全部功能' })).toHaveCount(0)
          const expectedHeight = width >= 768 && await header.getAttribute('data-compact-canvas') ? 42 : height
          assert(Math.abs((await views.boundingBox()).height - expectedHeight) <= 1, '地图紧凑页签和普通页签均为单行')
        }
        const toolbars = page.locator('.erp-flow-explorer__toolbar:visible')
        const checkLayout = async (label) => {
          await expect(heading).toBeVisible()
          await checkHeader(2)
          await expect(views.getByRole('tab', { name: 'L1 业务链与推演 (11 链)', exact: true })).toHaveAttribute('aria-selected', 'true')
          await expect(toolbars).toHaveCount(1)
          await assertNoHorizontalOverflow(page, `${width}px ${label}`)
        }
        const capture = async (name, target) => {
          if (!process.env.STYLE_L1_OUTPUT_DIR) return
          await page.evaluate(() => window.scrollTo(0, 0))
          if (target && width === 390) await target.scrollIntoViewIfNeeded()
          await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/modeling-${width}-${name}.png`, animations: 'disabled' })
        }
        const objects = page.getByRole('group', { name: '业务链主线和条件分支' })
        const action = objects.locator('[data-stage="source-purchase_lot"]')
        const sceneDetail = page.getByRole('region', { name: '当前环节' })
        await checkLayout('业务场景')
        await action.press('Enter')
        await expect(sceneDetail).toContainText('生成采购应付草稿')
        if (width === 390) {
          await expect(objects).toBeHidden()
          await expect(sceneDetail).toBeFocused()
          await expect(sceneDetail.getByRole('button', { name: '生成采购应付草稿' })).toHaveAttribute('aria-pressed', 'true')
          await capture('scene-detail', sceneDetail)
          await sceneDetail.getByRole('button', { name: '关闭环节详情' }).click()
          await expect(sceneDetail).toBeHidden()
        }
        await expect(action).toBeFocused()
        await expect(action).toHaveAttribute('aria-pressed', 'true')
        await capture('scene')
        if (width === 390) await capture('scene-selected', action)

        await expect(views.getByRole('tab')).toHaveText(['L0 订单履约全景', 'L1 业务链与推演 (11 链)', 'L2 节点契约字典 (285)', '版本对比'])
        await views.getByRole('tab', { name: /^L1 业务链/u }).press('ArrowLeft')
        await expect(views.getByRole('tab', { name: 'L0 订单履约全景' })).toHaveAttribute('aria-selected', 'true')
        await checkHeader(2)
        if (width === 1920) await verifyAtlasHeight(page)
        await views.getByRole('tab', { name: 'L0 订单履约全景' }).press('ArrowRight')
        await checkLayout('业务场景')
        await page.getByRole('tablist', { name: '业务地图视图' }).getByRole('tab', { name: '版本对比', exact: true }).click()
        await checkHeader(0)
        const version = page.locator('.erp-model-page')
        await assertNoHorizontalOverflow(page, `${width}px 版本对比`)
        await versionTab(page, '登记版本').click()
        await expect(version.getByRole('table', { name: '登记流程版本' })).toContainText('物料供应（采购提交与审批）')
        await versionTab(page, '候选配置').click()
        await expect(version.getByRole('heading', { name: /候选配置/u })).toBeVisible()
        await assertNoHorizontalOverflow(page, `${width}px 候选配置`)
        await expect(version.locator('.erp-workbench-stack a[href]')).toHaveCount(0)
        await views.getByRole('tab', { name: /^L1 业务链/u }).click()
        await expect(version).toBeHidden()
        await expect(views.getByRole('tab', { name: /^L1 业务链/u })).toHaveAttribute('aria-selected', 'true')
        await selectModelTool(page, '节点拓扑')
        await checkLayout('链路图')
        const topology = page.locator('.erp-chain-design-shell')
        await expect(topology.locator('[data-workbench-area="content"]:visible')).toHaveClass(/erp-chain-design__workspace/u)
        const areas = await topology.evaluate(measureWorkbenchAreas, { selectors: workbenchAreas })
        assert.deepEqual(areas.kinds, ['title', 'operations', 'content'])
        assert.deepEqual(areas.errors, [])
        const scope = page.getByRole('button', { name: /^流程范围：/u })
        await expect(scope).toHaveAccessibleName('流程范围：采购下单到入库应付')
        await scope.press('Enter')
        const panel = page.getByRole('dialog', { name: '选择流程范围' })
        await panel.getByRole('button', { name: '采购下单到入库应付', exact: true }).press('Enter')
        await expect(scope).toBeFocused()
        await chooseGranularity(page, '节点明细')
        const canvas = page.getByRole('region', { name: '流程探索画布', exact: true })
        const node = canvas.getByRole('button', { name: '查看节点：采购订单', exact: true })
        await node.press('Enter')
        await openSelectedNode(page)
        const nodeDetail = page.getByRole('dialog', { name: '采购订单', exact: true })
        await expect(nodeDetail).toBeFocused()
        await expect(node).toHaveAttribute('aria-pressed', 'true')
        await capture('graph-detail', nodeDetail)
        await nodeDetail.press('Escape')
        await expect(nodeDetail).toHaveCount(0)
        await expect(node).toBeFocused()
        if (width === 390) await capture('graph-tools')
        await capture('graph', canvas)

        await selectModelTool(page, '阶段路线')
        await checkLayout('业务场景')
        if (width === 390) {
          // 返回已定位的动作时，窄栏先恢复该动作的详情，关闭后原按钮才可见。
          await expect(sceneDetail.getByRole('button', { name: '生成采购应付草稿' })).toHaveAttribute('aria-pressed', 'true')
          await sceneDetail.getByRole('button', { name: '关闭环节详情' }).click()
          // 跨画布重新进入时原触发按钮已卸载，焦点回到已选环节，动作保持选中。
          await expect(objects.getByRole('button', { name: /已入库的合格批次/u, pressed: true })).toBeFocused()
        }
        await expect(action).toHaveAttribute('aria-pressed', 'true')

        await selectModelTool(page, '节点契约字典')
        await checkHeader(0)
        const results = page.getByRole('table', { name: '建模清单' })
        const lookupPager = page.getByLabel('建模目录分页', { exact: true })
        await chooseWorkbenchFilter(page, '建模分类', '标准动作 (118)')
        await page.getByRole('button', { name: '清除筛选', exact: true }).click()
        await expect(results.locator('tbody tr')).toHaveCount(50)
        await expect(lookupPager).toContainText('第 1-50 条 / 共 285 条')
        await results.locator('tbody tr').last().scrollIntoViewIfNeeded()
        await expect(results.locator('thead')).toBeInViewport()
        await expect(results.locator('tbody tr').first()).not.toBeInViewport()
        await lookupPager.getByRole('button', { name: '下一页', exact: true }).click()
        await expect(lookupPager).toContainText('第 51-100 条')
        await expect(results.locator('tbody tr').first()).toBeInViewport()
        await page.getByRole('searchbox', { name: '搜索建模目录' }).fill('仓库确认本次合格行入库')
        await expect(lookupPager).toContainText('第 1-')
        await expect(results).toContainText('仓库确认本次合格行入库')
        await assertNoHorizontalOverflow(page, `字典检索 ${width}`)
        assert.deepEqual(writes.get(page), [])
      },
    })),
    {
      name: 'dev-flow-explorer-step-location',
      path: '/__dev/flow-explorer?scene=purchase_to_inventory',
      viewport: { width: 1366, height: 768 },
      deviceScaleFactor: 1,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const area = page.getByRole('region', { name: '流程探索', exact: true })
        await expect(area.getByLabel('场景展示方式', { exact: true })).toHaveCount(0)
        const steps = page.getByRole('dialog', { name: '全部步骤', exact: true })
        const roles = page.getByRole('dialog', { name: '岗位分工', exact: true })
        const picker = area.getByRole('combobox', { name: '定位步骤', exact: true })
        await verifyReceiptSplit(page)
        const lookup = '生成采购应付草稿'
        const identified = 'step:purchase_lot:creates_fact_draft:purchase_payable_draft'
        const objects = area.getByRole('group', { name: '业务链主线和条件分支', exact: true })
        const openSteps = area.getByRole('button', { name: '全部步骤', exact: true })
        const openRoles = area.getByRole('button', { name: '岗位分工', exact: true })
        const assertNaturalHeight = async (region) => {
          await expect.poll(() => region.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1)
        }
        const assertSelection = async (mode) => {
          await expect.poll(() => {
            const url = new URL(page.url())
            return [url.searchParams.get('scene'), url.searchParams.get('stage'), url.searchParams.get('at'), url.searchParams.get('display')]
          }).toEqual(['purchase_to_inventory', 'source-purchase_lot', identified, mode])
        }
        const assertRevealed = async (target) => {
          await expect(target).toBeInViewport()
          await expect(picker).toBeInViewport()
        }

        await expect(objects).toBeVisible()
        await assertNaturalHeight(objects)
        const inbound = objects.locator('[data-stage="source-purchase_accepted"]')
        await inbound.click()
        const destinations = area.getByRole('group', { name: '关联条件与去向' })
        const payable = destinations.getByRole('button', { name: '查看状态相符 · 生成采购应付草稿' })
        await expect(payable).toBeInViewport()
        await expect(area.getByRole('button', { name: /试走|上一步|下一步/u })).toHaveCount(0)
        await payable.press('Enter')
        await assertSelection('route')
        await expect(objects.locator('[data-stage="source-purchase_lot"]')).toHaveAttribute('aria-pressed', 'true')
        await page.goBack()
        await expect(inbound).toHaveAttribute('aria-pressed', 'true')
        await expect(payable).toBeVisible()
        await area.locator('.erp-scene__step-picker').click()
        await expect(picker).toBeEditable()
        await picker.fill('合格')
        await expect(page.getByRole('option', { name: /^独立人工单提交审批/u })).toHaveCount(0)
        await page.getByRole('option', { name: /^生成采购应付草稿 · 已入库的合格批次/u }).click()
        await assertSelection('route')
        const current = area.getByRole('region', { name: '当前环节' })
        await assertRevealed(current.getByRole('button', { name: lookup, pressed: true }))
        await expect(objects.locator('[data-stage="source-purchase_lot"]')).toHaveAttribute('aria-pressed', 'true')

        const openMapping = area.getByRole('button', { name: '动作对应表', exact: true })
        await openMapping.click()
        await assertSelection('mapping')
        const mapping = page.getByRole('dialog', { name: '动作对应表' })
        const activeMapping = mapping.locator('tr[data-active="true"]')
        await expect(activeMapping).toContainText('CreatePayableFromPurchaseReceipt')
        await expect(activeMapping).toContainText(/前置状态.*结果状态.*相同对象的接续动作/su)
        await mapping.getByRole('button', { name: '显示用例名' }).click()
        await expect(mapping.locator('tr[data-active="true"]')).toContainText('Test')
        await page.keyboard.press('Escape')
        await expect(openMapping).toBeFocused()
        await assertSelection('route')
        await openSteps.click()
        await assertSelection('model')
        const currentStep = steps.locator('tr[data-active="true"]').filter({ hasText: lookup })
        await expectStepNavigation(steps)
        await expect(currentStep).toContainText('结算快照完整')
        await expect(steps.locator('[data-table-sticky-header]')).toBeInViewport()
        await expect(steps.locator('[data-table-sticky-header]')).toContainText('匹配来源')
        await expect(objects).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(openSteps).toBeFocused()
        await assertSelection('route')
        await openRoles.click()
        await assertSelection('roles')
        const board = roles.locator('.erp-lanes__board')
        await expect(board.getByRole('button', { name: lookup, pressed: true })).toBeInViewport()
        await page.keyboard.press('Escape')
        await expect(openRoles).toBeFocused()
        const before = page.url()
        await expect(current.getByRole('link', { name: '在 L2 查阅完整节点契约' })).toHaveCount(0)
        const views = page.getByRole('tablist', { name: '业务地图视图' })
        await views.getByRole('tab', { name: /^L2 节点契约字典/u }).click()
        await expect(page.locator('[data-selected-node]')).toContainText(lookup)
        await verifyNodeSlice(page.locator('[data-selected-node]'), 'ERP 对应落点')
        const nodePanel = page.locator('[data-selected-node]')
        await expect(nodePanel.locator('.erp-model-bridge')).toBeVisible()
        const nodeBindingSwitch = nodePanel.getByRole('group', { name: 'ERP 1:1 对应视图', exact: true })
        await nodeBindingSwitch.getByRole('button', { name: '六维落点明细表', exact: true }).click()
        await expect(nodePanel.getByRole('table', { name: 'ERP 系统对应落点' })).toBeVisible()
        await nodeBindingSwitch.getByRole('button', { name: '1:1 映射拓扑', exact: true }).click()
        await expect(nodePanel.locator('.erp-model-bridge')).toBeVisible()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await views.getByRole('tab', { name: /^L1 业务链/u }).click()
        await expect(page).toHaveURL(before)
        await assertRevealed(current.getByRole('button', { name: lookup, pressed: true }))
        await openSteps.click()
        await page.reload()
        await assertSelection('model')
        await expect(currentStep).toBeVisible()
        await page.setViewportSize({ width: 390, height: 844 })
        await expectStepNavigation(steps)
        await assertNoHorizontalOverflow(page, '采购全部步骤窄栏')
        await currentStep.press('Space')
        await expect(steps).toBeHidden()
        await openRoles.click()
        await assertSelection('roles')
        await expect(board.getByRole('button', { name: lookup, pressed: true })).toBeInViewport()
        await assertFitCenter(page, '采购岗位分工窄栏', true)
        await assertNoHorizontalOverflow(page, '采购岗位分工窄栏')

        await page.setViewportSize({ width: 320, height: 568 })
        await page.goto(new URL('/__dev/flow-explorer?scene=production_to_inventory&stage=pack&display=roles', page.url()).href)
        await roles.getByRole('table').getByRole('button', { name: '按收仓单移交包装', exact: true }).first().click()
        await expect(roles).toBeHidden()
        await openSteps.click()
        await expect(steps.locator('tr[data-active="true"]')).toContainText('按收仓单移交包装')
        await expectStepNavigation(steps)
        await assertNoHorizontalOverflow(page, '查货包装全部步骤窄栏')

        await page.setViewportSize({ width: 1920, height: 873 })
        await page.goto(new URL('/__dev/flow-explorer?scene=purchase_to_inventory&stage=source-purchase_order&at=step%3Apurchase_order%3Astarts_process%3Apurchase_approval&display=route', page.url()).href)
        const purchase = area.locator('.erp-scene__drawing')
        const all = purchase.locator('[data-diagram-zoom-action="fit-all"]')
        const legend = purchase.locator('[data-diagram-legend-action]')
        await expect(current).toBeVisible()
        await assertReadingView(all)
        await expect(purchase.locator('[data-diagram-zoom-action="zoom-in"]')).toBeVisible()
        await purchase.locator('[data-diagram-zoom-action="zoom-in"]').click()
        await expect(all).toHaveAttribute('aria-pressed', 'false')
        await all.click()
        await assertReadingView(all)
        await legend.click()
        await assertReadingView(all)
        await legend.click()
        await assertReadingView(all)
        await page.setViewportSize({ width: 1920, height: 900 })
        for (const scene of businessScenes) {
          await page.goto(new URL(`/__dev/flow-explorer?scene=${scene.key}`, page.url()).href)
          const drawing = area.locator('.erp-scene__drawing')
          await expect(drawing).toContainText(scene.label)
          await assertReadingView(drawing.locator('[data-diagram-zoom-action="fit-all"]'))
          await expect(drawing.locator('[data-diagram-notation="bpmn"]')).toHaveCount(1)
          await expect(drawing.locator('[data-stage]')).toHaveCount(scene.sections.length)
          await assertStraightWires(drawing.locator('[data-scene-wire="main"]'), 'LR', scene.routes.length - 1)
          await expect(drawing.locator('[data-scene-wire="branch"]')).toHaveCount(scene.branches.length)
          await expect(drawing.locator('[data-scene-wire="resume"]')).toHaveCount(scene.branches.filter((item) => item.branch.next).length)
          await drawing.locator('[data-stage]').last().click()
          await expect(current).toBeVisible()
          await assertReadingView(drawing.locator('[data-diagram-zoom-action="fit-all"]'))
          await expect(area.getByRole('group', { name: '场景探索工具' }).getByRole('button', { name: /试走/u })).toHaveCount(0)
          await expect(current.getByRole('button', { name: /^(逐步试走|上一步|下一步)$/u })).toHaveCount(0)
          await expect(current.getByRole('link', { name: '在 L2 查阅完整节点契约' })).toHaveCount(0)
          const openLanes = async (section) => {
            const action = section.rows[0]
            const query = new URLSearchParams({ scene: scene.key, stage: section.key, at: action.id, display: 'roles' })
            await page.goto(new URL(`/__dev/flow-explorer?${query}`, page.url()).href)
            await expect(board.getByRole('button', { name: action.label, exact: true, pressed: true })).toBeInViewport()
            await expect(board).toContainText(action.roles[0])
            await assertNoHorizontalOverflow(page, scene.label)
          }
          await openLanes(scene.sections[0])
          const matrix = roles.getByRole('table')
          await expect(matrix.getByRole('row')).toHaveCount(scene.roles.length + 1)
          const count = scene.sections.flatMap((section) => section.rows).reduce((sum, action) => sum + action.roles.length, 0)
          await expect(matrix.getByRole('button')).toHaveCount(count)
          await expect(matrix.locator('thead th')).toHaveText(['办理岗位', ...scene.routes.map((item) => `${item.title} · ${item.routeLabel}`)])
          if (scene.key === PRODUCTION_SCENE) {
            const nodes = board.locator('.erp-lanes__action')
            await expect(board.locator('.erp-scene__wires text')).toHaveText(['草稿', '自动触发'])
            const [create, release, root] = await nodes.evaluateAll((items) =>
              items.map((node) => node.getBoundingClientRect().toJSON()))
            assert(create.right < release.left && release.right < root.left && release.bottom < root.top)
            await nodes.nth(1).click()
            await expect(board.locator('[data-scene-wire][data-active]')).toHaveCount(2)
            await expect(area.locator('.erp-scene__list [aria-pressed="true"]')).toContainText('发布生产订单')
            await assertFitCenter(page, '下达生产岗位交接', true)
            await openLanes(scene.sections.find((item) => item.key === 'receive'))
            await expect(board.locator('.erp-scene__wires text')).toHaveText(['合格', '订单要求时'])
          }
          if (scene.key === 'purchase_to_inventory') {
            await openLanes(scene.routes.find((item) => item.key === 'source-purchase_approval'))
            await roles.getByRole('button', { name: '查看业务对象：分批到货与实点记录' }).click()
            await expect(board.getByRole('button', { name: '自动建立逐行待检 IQC', pressed: true })).toBeVisible()
            await expect(board).toContainText('系统')
          }
          for (const item of scene.sections) {
            const action = item.rows[0]
            const column = scene.routes.findIndex((route) => route.key === (item.branch?.at || item.key)) + 1
            const role = page.getByRole('rowheader', { name: action.roles[0], exact: true })
            const cell = matrix.getByRole('row').filter({ has: role }).locator(`td:nth-of-type(${column})`)
            // 同一岗位的主线和返工分支可能引用同一个动作，按路线区分。
            const target = cell.getByRole('button', { name: action.label, exact: true })
              .and(cell.locator(`[data-route-role="${item.routeRole}"]`))
            await expect(target).toHaveText(item.branch ? `${item.routeLabel} · ${action.label}` : action.label)
            await target.click()
            await expect(roles).toBeHidden()
            await expect.poll(() => new URL(page.url()).searchParams.get('stage')).toBe(item.key)
            await expect(area.locator('.erp-scene__list [aria-pressed="true"]')).toContainText(action.label)
            await openRoles.click()
            const current = page.getByRole('group', { name: `${item.title}岗位泳道`, exact: true })
            await expect(current.getByRole('button', { name: action.label, exact: true, pressed: true })).toBeVisible()
            await expect(current).toContainText(action.roles[0])
          }
          await expect(area.getByText('查看内容', { exact: true })).toHaveCount(0)
        }
        assert.deepEqual(writes.get(page), [])
      },
    },
    {
      name: 'dev-production-packaging-contract',
      path: '/__dev/flow-explorer?scene=production_to_inventory&stage=pack',
      viewport: { width: 1536, height: 864 },
      deviceScaleFactor: 2.5,
      beforeNavigate: (page) => {
        startNoWriteAudit(page, writes)
        const requests = []
        packagingRPCs.set(page, requests)
        page.on('request', (request) => {
          const path = new URL(request.url()).pathname
          if (path.startsWith('/rpc/')) requests.push(path)
        })
      },
      verify: async (page) => {
        const section = page.getByRole('region', { name: '当前环节' })
        const actions = section.getByRole('group', { name: '本环节动作' })
        const detail = section.getByRole('article')
        const select = (name) => actions.getByRole('button', { name, exact: true }).click()
        await select('按收仓单移交包装')
        await expect(detail).toContainText('同一手工批的一张已过账成品收仓单')
        await expect(detail).toContainText('补制收仓另算')
        await select('确认包材要求')
        await expect(detail).toContainText('该确认在包装开工时校验')
        await select('开始查货包装工序')
        await expect(detail).toContainText('同一生产行')
        await select('完成查货包装工序')
        await expect(detail).toContainText('直接进入已接收')
        await expect(detail).toContainText('按绑定的收仓单释放可发货数量')
        await expect(detail).not.toContainText('待质量判定')
        await expect(actions.getByRole('button', { name: '判定包装工序质量', exact: true })).toHaveCount(0)

        const current = page.url()
        await page.getByRole('tablist', { name: '业务地图视图' }).getByRole('tab', { name: /^L2 节点契约字典/u }).click()
        await expect(page.locator('[data-selected-node]')).toContainText('完成查货包装工序')
        const definition = page.locator('[data-selected-node]').getByRole('tabpanel')
        await expect(definition).toBeVisible()
        await expect(definition.getByRole('tab')).toHaveCount(0)
        await expect(definition.locator('[data-chart="contract"] [data-graph-node="execution"]')).toBeVisible()
        await verifyArchiveLinks(definition)
        await expect(definition.getByRole('link', { name: '在节点拓扑定位', exact: true })).toBeVisible()
        await page.goBack()
        await expect(page).toHaveURL(current)
        await expect(actions.getByRole('button', { name: '完成查货包装工序', exact: true })).toHaveAttribute('aria-pressed', 'true')
        await assertNoHorizontalOverflow(page, '生产包装合同')

        const obsolete = new URL(current)
        obsolete.searchParams.set('at', 'action:packaging_confirmation:posts_fact:packaging_execution:quality')
        await page.goto(obsolete.href)
        await expect(page.getByText('这个场景或步骤已变化，请重新选择。')).toBeVisible()
        assert.deepEqual(writes.get(page), [])
        assert.deepEqual(packagingRPCs.get(page), [])
      },
    },
    {
      name: 'dev-business-modeling',
      path: '/__dev/flow-explorer?scene=production_to_inventory&stage=receive',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const handoff = page.getByRole('group', { name: '质检入库与包材确认后包装' })
        await expect(handoff.getByRole('img', { name: /^并行连接示例/u })).toBeVisible()
        await expect(handoff.getByRole('img', { name: /^汇合连接示例/u })).toBeVisible()
        await expect(handoff).toContainText('条件齐备')
        await expect(handoff.locator('[data-gateway="parallel"]')).toHaveCount(2)
        await expect(handoff.locator('.erp-production-handoff__links')).toBeVisible()
        const overview = page.locator('.erp-scene__drawing')
        await expect(overview).toContainText(productionScene.label)
        const fitAll = overview.locator('[data-diagram-zoom-action="fit-all"]')
        const legend = overview.locator('[data-diagram-legend-action]')
        await assertReadingView(fitAll)
        await legend.click()
        await assertReadingView(fitAll)
        await legend.click()
        await assertReadingView(fitAll)
        await expect(overview.locator('[data-diagram-notation="bpmn"]')).toHaveCount(1)
        await expect(overview.locator('[data-symbol-kind="subprocess"] b')).toHaveText('12')
        await expect(overview.locator('[data-line-kind="main"] b')).toHaveText('16')
        await expect(overview.locator('path[data-scene-wire="branch"][marker-start]')).toHaveCount(6)
        assert(await overview.locator('path[data-scene-wire]').evaluateAll((paths) =>
          paths.every((path) => getComputedStyle(path).strokeDasharray === 'none')))
        await overview.getByRole('button', { name: '岗位交接' }).click()
        const pool = page.locator('[data-notation="bpmn"][data-business-flow]')
        await expect(pool).toHaveCount(1)
        await expect(overview).toHaveCount(0)
        await expect(pool.locator('[data-diagram-notation="bpmn"]')).toHaveCount(1)
        await expect(pool.locator('[data-graph-node="quality"]')).toHaveAttribute('aria-pressed', 'true')
        await expect(pool.getByRole('complementary', { name: '画布图例' })).toContainText('顺序流')
        await pool.locator('[data-graph-node="sampling"]').click()
        await expect(pool.locator('a[href]')).toHaveCount(0)
        await expect(page.locator('[aria-label="场景岗位交接"] [aria-live="polite"]')).toContainText('上一关通过后才生成下一关')
        await expect(pool.locator('[data-graph-node="sampling"]')).toHaveAttribute('aria-pressed', 'true')
        await pool.getByRole('button', { name: '返回场景总览' }).click()
        await expect(overview).toBeVisible()
        await expect(overview.locator('[data-diagram-notation="bpmn"]')).toBeVisible()
        await page.getByRole('tablist', { name: '业务地图视图' }).getByRole('tab', { name: '版本对比', exact: true }).click()
        const version = page.locator('.erp-model-page')
        await expect(version.getByText('这条链路没有单独登记的子流程版本。')).toBeVisible()
        await expect(version.getByRole('table', { name: '登记流程版本' })).toHaveCount(0)
        await versionTab(page, '登记版本').click()
        await expect(version.getByText('这条链路没有单独登记的子流程版本。')).toBeVisible()
        await versionTab(page, '候选配置').click()
        await expect(version).toContainText('候选配置未匹配到当前范围的登记变体')
        await expect(version.getByRole('link', { name: '核对客户配置与差异' })).toHaveCount(0)
        await page.getByRole('tablist', { name: '业务地图视图' }).getByRole('tab', { name: /^L1 业务链/u }).click()
        await expect(handoff).toBeVisible()
        assert.deepEqual(writes.get(page), [])
      },
    },
    {
      name: 'dev-flow-explorer-scenes',
      path: '/__dev/flow-explorer?scene=production_to_inventory',
      viewport: { width: 1536, height: 864 },
      deviceScaleFactor: 2.5,
      beforeNavigate: async (page) => {
        startNoWriteAudit(page, writes)
        await installMissingCoverage(page)
      },
      verify: async (page) => {
        const area = page.getByRole('region', { name: '流程探索', exact: true })
        const detail = area.getByRole('region', { name: '当前环节' })
        await expect(area.getByLabel('场景展示方式', { exact: true })).toHaveCount(0)
        const steps = page.getByRole('dialog', { name: '全部步骤', exact: true })
        const roles = page.getByRole('dialog', { name: '岗位分工', exact: true })
        const click = (name) => area.getByRole('button', { name, exact: true }).click()
        await expect(area.locator('.erp-scene__stage')).toHaveCount(productionScene.sections.length)
        for (const section of productionScene.sections) {
          const stage = area.locator(`.erp-scene__stage[data-stage="${section.key}"]`)
          await expect(stage).toHaveAttribute('data-route-role', section.routeRole)
          await expect(stage).toContainText(section.routeLabel)
        }
        await verifySceneReferences(page, area)
        await verifySceneSplit(page, detail, assertNoHorizontalOverflow)
        await expect(area.locator('input[type="file"]')).toHaveCount(0)
        await expect(area.getByRole('button', { name: /AI 梳理流程|交给 Codex 识别/u })).toHaveCount(0)
        await expect(page.getByRole('tablist', { name: '流程探索视图' })).toHaveCount(0)
        await expect(area.locator('.erp-dev-page-header').getByText('按单核对')).toHaveCount(0)
        const commands = area.locator('[data-workbench-area="operations"]').first()
        await expect(commands.getByText(/查看完整链路图|节点与连线|带入组合|查看履约工序/u)).toHaveCount(0)
        await expect(commands.getByRole('button', { name: /试走/u })).toHaveCount(0)
        await expect(commands.getByRole('button', { name: /上一步|读图说明/u })).toHaveCount(0)
        await expect(commands.getByRole('button', { name: '动作对应表' })).toHaveCount(1)
        const check = commands.getByRole('link', { name: '按单核对', exact: true })
        await expect(check).toHaveCount(0)
        await expect(area.getByRole('button', { name: /建草稿|新建空白视图|撤销|重做/u })).toHaveCount(0)
        const route = area.getByRole('group', { name: '业务链主线和条件分支' })
        const checkRoute = async () => {
          await assertStraightWires(route.locator('[data-scene-wire="main"]'), 'LR', productionScene.routes.length - 1)
          await expect(route.locator('[data-scene-wire="branch"]')).toHaveCount(productionScene.branches.length)
          const exits = await route.locator('[data-scene-wire="resume"]').evaluateAll((lines) =>
            lines.map(({ dataset }) => [dataset.from, dataset.to]).sort()
          )
          assert.deepEqual(exits, [
            ['change', 'prepare'], ['exception', 'hand'], ['replan', 'prepare'], ['rework', 'pack'], ['short', 'prepare'],
          ], '改量、在制变更、缺料、整批异常和按量返工各自回接，余料单独退仓')
          const captions = route.locator('[data-scene-label]')
          await expect(captions).toHaveText(productionScene.branches.map(({ branch }) => branch.next ? branch.outcome : '单独办理'))
          await expect(route.locator('.erp-scene__label-leader')).toHaveCount(productionScene.branches.length)
          await expect.poll(() => route.evaluate((root) => {
            const canvas = root.querySelector('.erp-scene__wires').getBoundingClientRect()
            const cards = [...root.querySelectorAll('[data-stage]')].map((card) => [card.dataset.stage, card.getBoundingClientRect()])
            const labels = [...root.querySelectorAll('[data-scene-label]')].map((label) => [label, label.getBoundingClientRect()])
            const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
            return labels.flatMap(([label, box], index) => {
              const name = label.dataset.sceneLabel
              if (getComputedStyle(label).visibility !== 'visible' || !box.width ||
                box.left < canvas.left || box.right > canvas.right || box.top < canvas.top || box.bottom > canvas.bottom) return [name]
              return [
                ...cards.filter(([, other]) => overlaps(box, other)).map(([stage]) => `${name}/${stage}`),
                ...labels.slice(index + 1).filter(([, other]) => overlaps(box, other))
                  .map(([other]) => `${name}/${other.dataset.sceneLabel}`),
              ]
            })
          }), { message: '全部分支标签完整可见，并避开其他标签和环节卡片' }).toEqual([])
          await expect.poll(() => route.evaluate((root) => {
            const cards = [...root.querySelectorAll('[data-stage]')]
            const boxes = new Map(cards.map((node) => [node.dataset.stage, node.getBoundingClientRect()]))
            const main = cards.filter((node) => node.dataset.side === 'main').map((node) => boxes.get(node.dataset.stage))
            if (main.length !== 6 || main.some((box, i) => box.y !== main[0].y || (i && box.left <= main[i - 1].right))) return false
            const inside = (point, box) => point.x > box.left && point.x < box.right && point.y > box.top && point.y < box.bottom
            const touches = (point, box) => point.x >= box.left - 1 && point.x <= box.right + 1 &&
              point.y >= box.top - 1 && point.y <= box.bottom + 1 &&
              [box.left - point.x, box.right - point.x, box.top - point.y, box.bottom - point.y].some((d) => Math.abs(d) < 1)
            return [...root.querySelectorAll('[data-scene-wire]')].every((path) => {
              const { from, to } = path.dataset
              const length = path.getTotalLength()
              const point = (offset) => path.getPointAtLength(offset).matrixTransform(path.getScreenCTM())
              if (!path.hasAttribute('marker-end') || !touches(point(0), boxes.get(from)) || !touches(point(length), boxes.get(to))) return false
              for (let i = 2; i < length - 1; i += 5) {
                const p = point(i)
                if ([...boxes.values()].some((box) => inside(p, box))) return false
              }
              return true
            })
          }), { message: '主线同排，分支和回接箭头落在相应节点边缘且不穿过其他节点' }).toBe(true)
        }
        const captureRoute = async (width) => {
          if (!process.env.STYLE_L1_OUTPUT_DIR) return
          await route.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/scene-route-${width}.png`, animations: 'disabled' })
        }
        await checkRoute()
        const legend = area.getByRole('complementary', { name: '画布图例' })
        await expect(legend.locator('[data-line-kind]')).toHaveCount(1)
        await expect(legend.locator('[data-line-kind="main"]')).toContainText('顺序流 16')
        const routes = legend.getByRole('group', { name: '任务路线', exact: true })
        const colors = async (items) => items.evaluateAll((nodes) => new Set(nodes.map((node) => getComputedStyle(node).color)).size)
        await expect(routes.locator('[data-node-category]')).toHaveCount(4)
        assert.equal(await colors(route.locator('[data-stage] .erp-scene__hint b')), 4)
        await routes.locator('[data-node-category="blocking_branch"]').click()
        await expect(route.locator('[data-stage][data-connection-focus="lit"]')).toHaveCount(3)
        await expect(route.locator('[data-scene-wire][data-connection-focus="lit"]')).toHaveCount(6)
        await routes.locator('[data-node-category="non_blocking_branch"]').click()
        await expect(route.locator('[data-stage][data-connection-focus="lit"]')).toHaveCount(4)
        await expect(route.locator('[data-scene-wire][data-connection-focus="lit"]')).toHaveCount(7)
        await legend.getByRole('button', { name: '清除', exact: true }).click()
        await expect(route.locator('[data-connection-focus]')).toHaveCount(0)
        const line = (kind) => legend.locator(`[data-path-meaning="${kind}"]`)
        for (const [kind, label] of Object.entries({
          main: '常规流转 1',
          otherwise: '默认路径 4',
          condition: '条件分支 5',
          exception: '异常分支 1',
          return: '恢复与回接 4',
          handoff: '业务移交 1',
        })) await expect(line(kind)).toContainText(label)
        await line('condition').click()
        await line('return').click()
        const lit = route.locator('[data-scene-wire][data-connection-focus="lit"]')
        await expect(lit).toHaveCount(9)
        const drawing = area.locator('.erp-scene__drawing')
        await verifyLegendDivider(page, drawing)
        await expect(lit).toHaveCount(9)
        await expect(line('return')).toHaveAttribute('aria-pressed', 'true')
        const snapshot = async (name) => {
          if (process.env.STYLE_L1_OUTPUT_DIR) {
            await drawing.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/${name}.png`, animations: 'disabled' })
          }
        }
        await page.mouse.move(0, 0)
        await snapshot('production-legend')
        const legendToggle = drawing.locator('[data-diagram-legend-action]')
        await legendToggle.click()
        await expect(legend).toBeHidden()
        await expect(lit).toHaveCount(9)
        await page.mouse.move(0, 0)
        await snapshot('production-legend-hidden')
        await drawing.getByRole('button', { name: `全屏查看${productionScene.label}` }).click()
        const exit = drawing.getByRole('button', { name: `退出${productionScene.label}全屏` })
        await expect(exit).toBeVisible()
        await expect(legendToggle).toHaveAccessibleName('显示图例')
        await legendToggle.click()
        await expect(legend).toBeVisible()
        await expect(lit).toHaveCount(9)
        await exit.click()
        await expect(legendToggle).toHaveAccessibleName('隐藏图例')
        await expect(legend).toBeVisible()
        await waitForFiniteAnimations(page)
        await checkRoute()
        const before = await route.locator('[data-stage="prepare"]').boundingBox()
        await expect(legend.getByRole('button', { name: '无向关联', exact: true })).toHaveCount(0)
        await legend.locator('[data-symbol-kind="subprocess"]').click()
        await expect(route.locator('[data-stage][data-connection-focus="lit"]')).toHaveCount(12)
        await snapshot('production-legend-symbols')
        await legend.locator('[data-symbol-kind="subprocess"]').click()
        await expect(lit).toHaveCount(9)
        assert.deepEqual(await route.locator('[data-stage="prepare"]').boundingBox(), before)
        await route.locator('[data-scene-wire][data-from="rework"]').press('Enter')
        await expect(lit).toHaveCount(1)
        await expect(line('handoff')).toHaveAttribute('data-related', 'true')
        await expect(line('handoff')).toHaveAttribute('aria-pressed', 'false')
        const handoffKey = await lit.getAttribute('data-graph-edge')
        const handoffBadge = page.getByRole('button', { name: '衔接公式', exact: true })
        await handoffBadge.click()
        await lit.focus()
        const liveFormula = page.locator('.erp-formula-ref__card:visible [aria-live="polite"]')
        await expect(liveFormula.locator('svg [data-mini-kind="handoff"]')).toContainText(/非空可接|待核交集/u)
        await expect(liveFormula).toContainText('产出')
        await expect(liveFormula).toContainText('准入')
        const handoffReading = await liveFormula.innerText()
        const caption = route.locator('g[data-graph-edge][data-connection-focus="lit"]')
        await expect(caption).toHaveAttribute('data-graph-edge', handoffKey)
        await expect(caption.locator('text')).toBeVisible()
        await page.keyboard.press('ArrowRight')
        await expect(lit).toHaveCount(1)
        await expect(lit).not.toHaveAttribute('data-graph-edge', handoffKey)
        await expect.poll(() => liveFormula.innerText()).not.toBe(handoffReading)
        await expect(lit).toBeFocused()
        await expect(lit).toHaveCSS('outline-style', 'none')
        await expect(lit).toHaveCSS('stroke-width', '3px')
        await page.keyboard.press('ArrowLeft')
        await expect(lit).toHaveAttribute('data-graph-edge', handoffKey)
        await expect.poll(() => liveFormula.innerText()).toBe(handoffReading)
        await page.keyboard.press('Escape')
        await expect(handoffBadge).toHaveAttribute('aria-expanded', 'false')
        await snapshot('production-single')
        const [legendExport] = await Promise.all([
          page.waitForEvent('download'),
          drawing.getByRole('button', { name: '导出 SVG', exact: true }).click(),
        ])
        const exportText = await fs.readFile(await legendExport.path(), 'utf8')
        assert(!exportText.includes('data-connection-focus'))
        assert.equal(exportText.match(/data-scene-wire=/gu)?.length, 16)
        await expect(lit).toHaveCount(1)
        await legend.getByRole('button', { name: '恢复图例选择' }).click()
        await expect(lit).toHaveCount(9)
        await legend.getByRole('button', { name: '清除', exact: true }).click()
        await expect(lit).toHaveCount(0)
        await captureRoute(1536)
        await expect(area.getByRole('group', { name: '质检与入库的分支' }).getByRole('button')).toHaveCount(2)
        await route.locator('[data-stage="prepare"]').click()
        await expect(detail.getByRole('heading', { name: '核对齐套' })).toBeVisible()
        await expect(detail.getByRole('button', { name: '上一步' })).toHaveCount(0)
        const destinations = detail.getByRole('group', { name: '关联条件与去向' })
        await destinations.getByRole('button', { name: /补料再复查/u }).click()
        await expect(route.locator('[data-stage="short"]')).toHaveAttribute('aria-pressed', 'true')
        await detail.getByRole('button', { name: '后续环节 · 核对齐套' }).click()
        await expect(route.locator('[data-stage="prepare"]')).toHaveAttribute('aria-pressed', 'true')
        await area.getByRole('button', { name: /返工与复检.*验收后按量返工/u }).click()
        await expect(detail).toContainText('原手工批已验收')
        await click('岗位分工')
        const lanes = roles.locator('.erp-lanes__board')
        await expect(lanes.getByRole('button', { name: '发起按量返工', pressed: true })).toBeVisible()
        await roles.getByRole('button', { name: '下一组动作' }).click()
        await expect(lanes.getByRole('button', { name: '补制完工', pressed: true })).toBeVisible()
        const matrix = roles.getByRole('table')
        await expect(matrix).toContainText('生产经理')
        assert.equal(await colors(matrix.locator('button[data-route-role]')), 4)
        await expect(matrix.locator('[aria-pressed="true"]')).toContainText('补制完工')
        await matrix.getByRole('button', { name: '发起按量返工' }).click()
        await expect(roles).toBeHidden()
        await expect(detail.getByRole('button', { name: '发起按量返工', pressed: true })).toBeVisible()
        await destinations.getByRole('button', { name: /核对返工实物/u }).click()
        await expect(detail).toContainText('库存不变')
        await destinations.getByRole('button', { name: /确认返工并建立补制批/u }).click()
        await expect(detail).toContainText('扣回原批')
        await expect(detail.getByRole('group', { name: '关联条件与去向' })).toContainText('异常 · 前置依赖')
        await click('全部步骤')
        await expect(steps.locator('tr[data-active="true"]')).toContainText('确认返工并建立补制批')
        await expectStepNavigation(steps)
        await page.reload()
        await area.waitFor({ state: 'visible' })
        await expect(steps.locator('tr[data-active="true"]')).toContainText('确认返工并建立补制批')
        await steps.locator('tr[data-active="true"]').press('Enter')
        await expect(detail).toContainText('扣回原批')
        await expect(steps).toBeHidden()
        const sample = area.getByRole('group', { name: '返工与补制' })
        await sample.getByRole('button', { name: '补制入库' }).click()
        await expect(detail).toContainText('过账成品入库')
        await sample.getByRole('button', { name: '登记返工' }).click()
        await expect(detail).toContainText('草稿不扣库存')
        await sample.getByRole('button', { name: '确认扣回' }).click()
        await expect(detail).toContainText('扣回原批')
        await page.goBack()
        await expect(detail).toContainText('草稿不扣库存')
        await route.locator('[data-stage="receive"]').click()
        await expect(sample).toHaveCount(0)
        await expect(detail.getByRole('heading', { name: '质检与入库' })).toBeVisible()
        const tools = area.getByRole('group', { name: `${productionScene.label}视图操作` })
        const returnToMap = () => detail.getByRole('button', { name: '关闭环节详情' }).click()
        await page.setViewportSize({ width: 720, height: 768 })
        await expect(route).toBeHidden()
        await returnToMap()
        await checkRoute()
        await chooseDiagramOverview(tools.locator('[data-diagram-zoom-action="fit-all"]'))
        await expect.poll(() => route.evaluate((canvas) => canvas.scrollWidth <= canvas.clientWidth + 1)).toBe(true)
        await tools.locator('[data-diagram-zoom-action="reset"]').click()
        assert(await route.evaluate((canvas) => canvas.scrollWidth > canvas.clientWidth), '窄栏按原尺寸阅读时在图内横向滚动')
        await tools.locator('[data-diagram-layout-action]').click()
        await expect(route.locator('.erp-scene__route')).toHaveAttribute('data-vertical', 'true')
        await assertStraightWires(route.locator('[data-scene-wire="main"]'), 'TB', productionScene.routes.length - 1)
        await expect(route.locator('.erp-scene__wires text:visible')).toHaveCount(productionScene.branches.length)
        await tools.locator('[data-diagram-layout-action]').click()
        await checkRoute()
        await assertNoHorizontalOverflow(page)
        await page.setViewportSize({ width: 1024, height: 768 })
        await checkRoute()
        await captureRoute(1024)
        await route.locator('[data-stage="short"]').click()
        await expect(check).toHaveCount(0)
        await expect(detail.getByText('后续环节 · 核对齐套', { exact: true })).toBeVisible()
        await returnToMap()
        await expect(route.locator('[data-stage="prepare"]')).toHaveAttribute('data-destination', 'true')
        await route.locator('[data-stage="prepare"]').click()
        await returnToMap()
        await expect(route.locator('[data-stage="prepare"]')).toHaveAttribute('aria-pressed', 'true')
        await route.locator('[data-stage="return"]').click()
        await expect(route.locator('[data-destination]')).toHaveCount(0)
        await expect(detail).toContainText('与成品收仓分别办理')
        await returnToMap()
        await assertNoHorizontalOverflow(page)
        await route.locator('[data-stage="replan"]').click()
        await expect(roles).toHaveCount(0)
        const showLanes = () => detail.getByText('岗位泳道', { exact: true }).click()
        const showSteps = () => detail.getByText('办理步骤', { exact: true }).click()
        await showLanes()
        const review = area.getByRole('group', { name: '在制变更岗位泳道', exact: true })
        await expect(review.locator('[data-lane]')).toHaveText([ROLE_DISPLAY_NAMES.pmc, '生产经理', '仓库'])
        await expect(review.locator('[data-route] text')).toHaveText(['提交审批', '申请人撤回', '驳回', '批准'])
        await review.getByRole('button', { exact: true, name: '未批准时保留原计划' }).click()
        const declined = detail.getByRole('group', { name: '本环节动作' })
          .getByRole('button', { name: '未批准时保留原计划', pressed: true })
        for (const width of [1024, 1280, 1920]) {
          await page.setViewportSize({ width, height: width === 1920 ? 876 : 720 })
          await page.reload()
          await expect(declined).toBeInViewport({ ratio: 1 })
          await expect(review).toBeHidden()
          await expect(detail.getByText('变更结束 · 原计划有效', { exact: true })).toBeInViewport()
          await expect(detail.getByRole('button', { name: '查看核对齐套' })).toHaveCount(0)
          await showLanes()
          await expect(declined).toBeHidden()
          await expect(review.getByRole('button', { name: '未批准时保留原计划', pressed: true })).toBeVisible()
          await expect(review).toBeInViewport()
          await assertFitCenter(page, `在制变更岗位泳道/${width}`, true)
          await assertNoHorizontalOverflow(page, '在制变更岗位泳道')
        }
        await showSteps()
        await click('生产经理审批变更')
        await expect(detail.getByRole('button', { exact: true, name: '生产经理审批变更', pressed: true })).toBeVisible()
        await destinations.getByRole('button', { name: /驳回/u }).click()
        await expect(declined).toBeVisible()
        await showLanes()
        await review.getByRole('button', { exact: true, name: '提交在制变更' }).click()
        await showSteps()
        await destinations.getByRole('button', { name: /申请人撤回/u }).click()
        await expect(declined).toBeVisible()
        await click('生产经理审批变更')
        await destinations.getByRole('button', { name: /批准后复查齐套/u }).click()
        await expect(detail.getByText('后续环节 · 核对齐套', { exact: true })).toBeVisible()
        await expect(detail).toContainText('物料齐套结果')
        await page.goto(new URL('/__dev/flow-explorer?scene=production_to_inventory&stage=exception', page.url()).href)
        const disposition = detail.getByRole('group', { name: '生产异常去向' })
        await expect(disposition.getByRole('button')).toHaveCount(4)
        await disposition.getByRole('button', { name: '查看报废执行步骤' }).click()
        await expect(detail).toContainText('原批终止，不再复检（当前出口）')
        await expect(detail).not.toContainText('后续环节')
        await assertNoHorizontalOverflow(page, '生产异常报废终点')
        await page.goto(new URL('/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_receipt', page.url()).href)
        const fromNode = page.getByRole('link', { name: '从此节点按单核对', exact: true })
        await expect(page.locator('.erp-dev-page-header').first()).toBeVisible()
        await expect(fromNode).toHaveCount(0)
        await assertNoHorizontalOverflow(page, '采购节点详情')
        assert.deepEqual(writes.get(page), [])
      },
    },
    {
      name: 'dev-approval-wire-selection',
      path: '/__dev/flow-explorer?library=all&node=step%3Apurchase_receipt%3Acreates_fact_draft%3Apurchase_quality&page=1',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const reader = page.locator('[data-selected-node]')
        await expect(reader.getByRole('heading', { name: '自动建立逐行待检 IQC', exact: true })).toBeVisible()
        await reader.getByRole('tab', { name: '协同分工' }).click()
        const panel = reader.getByRole('tabpanel')
        await verifyNodeSlice(panel, '协同分工')
        await expect(panel.locator('[data-notation="bpmn"]')).toHaveCount(0)
        const graph = panel.getByRole('region', { name: '任务与单据关系图', exact: true })
        await expect(graph).toHaveAttribute('data-graph-status', 'rendered')
        await graph.locator('[data-graph-node]').first().press('Enter')
        await reader.getByRole('tab', { name: /^状态跃迁/u }).click()
        await expect(panel).toContainText('业务事件与交接凭据')
        await expect(panel.locator('.edgeLabel')).toHaveCount(0)
        await expect(reader.getByRole('heading', { name: '自动建立逐行待检 IQC', exact: true })).toBeVisible()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await assertNoHorizontalOverflow(page, '建模目录审批和状态选线')
        assert.deepEqual(writes.get(page), [])
      },
    },
    {
      name: 'dev-flow-explorer-composition',
      path: '/__dev/flow-explorer?library=all',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const views = page.getByRole('tablist', { name: '业务地图视图' })
        await expect(page.locator('tr[data-archive-id]')).toHaveCount(50)
        await expect(page.locator('tr[data-archive-id][aria-selected=true]')).toBeInViewport({ ratio: 0.98 })
        await verifyDirectoryPresence(page)
        await verifyModelWorkspace(page, assertNoHorizontalOverflow)
        await expect(page.getByRole('combobox', { name: '当前动作' })).toHaveCount(0)
        await views.getByRole('tab', { name: 'L0 订单履约全景' }).click()
        await selectModelTool(page, '节点拓扑')
        await chooseChainScope(page, '业务全流程地图')
        await expect(page.locator('[data-design-node="map:purchase_to_inventory"]')).toBeVisible()
        await views.getByRole('tab', { name: /^L2 节点契约字典/u }).click()
        await expect(page.locator('tr[data-archive-id]')).toHaveCount(50)
        await page.locator('[data-archive-id="step:purchase_accepted:posts_fact:purchase_lot"]').click()
        const inline = page.locator('[data-selected-node]')
        await expect(inline.getByRole('tabpanel')).toContainText('合格行待入库')
        await inline.getByRole('tab', { name: '准入规则 (2)', exact: true }).click()
        await expect(inline.getByRole('table', { name: /采购收货行能否入库/u })).toBeVisible()
        await verifyNodeSlice(inline, '准入规则')
        await expect(inline.getByRole('tabpanel')).toContainText('恢复方式')
        await expect(inline.getByRole('button', { name: '核对同一张收货单' })).toHaveCount(0)
        await verifyArchiveLinks(inline)
        const decision = inline.locator('a[href*="view=decisions"]')
        await expect(decision).toHaveAttribute('href', '/__dev/business-rules?view=decisions&decision=fact.purchase_receipt')
        await inline.getByRole('button', { name: '来料有效检验如何判定', exact: true }).click()
        await expect(decision).toHaveAttribute('href', '/__dev/business-rules?view=decisions&decision=quality.incoming')
        await decision.click()
        await expect(page.locator('.erp-decision-directory [aria-pressed="true"]')).toContainText('来料有效检验如何判定')
        await page.goBack()
        await expect(inline.getByRole('tab', { selected: true })).toHaveText('准入规则 (2)')
        await expect(decision).toHaveAttribute('href', '/__dev/business-rules?view=decisions&decision=quality.incoming')
        await inline.getByRole('button', { name: '采购收货行能否入库', exact: true }).click()
        if (process.env.STYLE_L1_OUTPUT_DIR) {
          const original = page.viewportSize()
          await page.setViewportSize({ width: 1920, height: 1080 })
          await waitForFiniteAnimations(page)
          await expect(inline.getByRole('tabpanel')).toContainText('恢复方式')
          await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/workbench-exceptions.png`, animations: 'disabled' })
          await page.setViewportSize(original)
        }
        await inline.getByRole('tab', { name: '状态跃迁 (2)' }).click()
        await expect(inline.locator('.erp-model-paths [data-current]')).toHaveCount(2)
        await inline.locator('.erp-model-trigger').last().press('Enter')
        await inline.locator('a[href*="transition="]').click()
        await expect(page.locator('[data-selected-flow="fact.purchase_receipt"] [data-transition-key="POSTED->POSTED"]')).toHaveAttribute('data-selected-related', 'true')
        await page.goBack()
        await expect(inline.getByRole('tab', { selected: true })).toHaveText('状态跃迁 (2)')
        await expect(inline.locator('a[href*="transition="]')).toContainText('继续入库')
        await inline.getByRole('tab', { name: '协同分工' }).click()
        await expect(inline.getByRole('tabpanel')).toContainText('办理权限见「准入规则」')
        await expect(inline.getByRole('tabpanel')).not.toContainText('warehouse.inbound.confirm')
        await expect(inline.getByRole('region', { name: '场景与履约引用' })).toContainText('场景与履约引用 · 3 处')
        await inline.getByRole('tab', { name: '账本事实 (2)' }).click()
        await chooseNodeObject(inline, '事实对象', '质量检验', 2)
        await expect(inline.getByRole('tabpanel')).toContainText('事后纠正')
        await chooseNodeObject(inline, '事实对象', '库存批次', 2)
        await expect(inline.locator('.erp-model-paths')).toHaveCount(0)
        await expect(inline.getByRole('tabpanel')).toContainText('库存批次')
        await expect(inline.getByRole('tabpanel')).toContainText('防止重复')
        await expect(inline.getByRole('tabpanel')).toContainText('事后纠正')
        await inline.getByRole('tab', { name: /验证依据/u }).click()
        await expect(inline.getByRole('table', { name: '关联具名验证用例' }).locator('tbody tr')).toHaveCount(9)
        await inline.getByRole('tab', { name: '契约全貌' }).click()
        await inline.locator('[data-graph-node="execution"]').click()
        await expect(inline.locator('[data-contract-detail="execution"]')).toContainText('purchase.post_purchase_receipt')
        await expect(inline.getByRole('button', { name: '完整资料' })).toHaveCount(0)
        const panel = inline.getByRole('tabpanel')
        const expectLocal = async (panel) => {
          await expect(panel).toBeVisible()
          await verifyArchiveLinks(panel)
          await expect(panel.locator('[data-formula-topic], button[data-model-topic]')).toHaveCount(0)
          await expect(panel.getByRole('button', { name: /在图中定位|核对同一张收货单|查看对方步骤|进入目标链|按单核对/u })).toHaveCount(0)
          await expect(page).toHaveURL(({ pathname, searchParams }) => pathname === '/__dev/flow-explorer' && searchParams.get('library') === 'all')
        }
        await expectLocal(panel)
        await panel.locator('[data-graph-node="output"]').click()
        await expect(panel.locator('[data-contract-detail="output"]')).toContainText('已入库的合格批次')
        await expect(panel.locator('.erp-node-references a[href*="scene="]')).toHaveCount(2)
        await expect(panel.locator('.erp-node-references a[href*="flow_stage=incoming_quality"]')).toHaveCount(1)
        await inline.getByRole('tab', { name: '协同分工' }).click()
        await expectLocal(panel)
        const references = panel.getByRole('region', { name: '场景与履约引用' })
        await expect(references).toContainText('场景与履约引用 · 3 处')
        await expect(references.getByText(/^来料检验与材料入库/u)).toBeVisible()
        await expect(references.locator('button, [role="button"], [tabindex]')).toHaveCount(0)
        await views.getByRole('tab', { name: '版本对比' }).click()
        await versionTab(page, '登记版本').click()
        await expect(page.getByRole('table', { name: '登记流程版本' })).toBeVisible()
        await views.getByRole('tab', { name: /^L2 节点契约字典/u }).click()
        const compact = page.getByLabel('建模目录分页', { exact: true })
        await expect(page.getByRole('button', { name: /对照清单|目录选项/u })).toHaveCount(0)
        await expect(compact).toHaveCount(1)
        await expect(compact.getByRole('group', { name: '建模目录翻页' })).toHaveClass(/app-pagination--adjacent/u)
        await compact.getByRole('button', { name: '下一页' }).click()
        await expect(compact).toContainText('第 51-100 条 / 共 285 条')
        await expect(page).toHaveURL(({ searchParams }) => searchParams.get('page') === '2')
        await compact.getByRole('button', { name: '下一页' }).dblclick()
        await expect(compact).toContainText('第 151-200 条 / 共 285 条')
        await compact.getByRole('button', { name: '上一页' }).click()
        await expect(compact).toContainText('第 101-150 条 / 共 285 条')
        const firstId = await page.locator('tr[data-archive-id]').first().getAttribute('data-archive-id')
        await compact.getByRole('button', { name: /^每页：/u }).click()
        await page.getByRole('dialog', { name: '选择每页' }).getByRole('button', { name: '100 条', exact: true }).click()
        await expect(compact).toContainText('第 101-200 条 / 共 285 条')
        await expect(page.locator('tr[data-archive-id]')).toHaveCount(100)
        await expect(page.locator('[data-selected-node]')).toHaveAttribute('data-selected-node', firstId)
        await expect(page.getByLabel('节点库展示方式')).toHaveCount(0)
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(page).toHaveURL(({ searchParams: p }) => !p.has('list') && p.get('pageSize') === '100' && p.get('page') === '2')
        await page.reload()
        await expect(compact).toContainText('第 101-200 条 / 共 285 条')
        await expect(page.locator('[data-selected-node]')).toHaveAttribute('data-selected-node', firstId)
        await expect(page.locator('tr[data-archive-id]')).toHaveCount(100)
        await expect(page.locator('tr[data-archive-id]').first()).toHaveAttribute('data-archive-id', firstId)
        await compact.getByRole('button', { name: /^每页：/u }).click()
        await page.getByRole('dialog', { name: '选择每页' }).getByRole('button', { name: '50 条', exact: true }).click()
        await expect(compact).toContainText('第 101-150 条 / 共 285 条')
        await expect(page.locator('tr[data-archive-id]')).toHaveCount(50)
        await expect(page.locator('[data-selected-node]')).toHaveAttribute('data-selected-node', firstId)
        await expect(page.locator('tr[data-archive-id][aria-selected=true]')).toHaveAttribute('data-archive-id', firstId)
        await page.setViewportSize({ width: 1024, height: 768 })
        await assertNoHorizontalOverflow(page, '建模目录')
        const search = page.getByRole('searchbox', { name: '搜索建模目录', exact: true })
        await search.fill('生成厂商采购单')
        await search.press('Enter')
        const openOrder = page.getByRole('row', { name: /^生成厂商采购单/u })
        await openOrder.click()
        await expect(openOrder).toBeFocused()
        await expect(inline.getByRole('heading', { name: '生成厂商采购单', exact: true })).toBeVisible()
        const order = panel
        const checkPane = async (content) => {
          await expectLocal(content)
          await expect(content.locator('[role="tab"], [role="combobox"], [data-related-node]')).toHaveCount(0)
          await expect(content.getByText(/链路交接|查看该节点资料|选择一条受理流程/u)).toHaveCount(0)
          const diagrams = content.locator('[data-business-flow]')
          await expect(content.locator('[data-business-flow]:not([data-graph-status="rendered"])')).toHaveCount(0)
          for (const graph of await diagrams.all()) {
            await assertReadingView(graph.locator('[data-diagram-zoom-action="fit-all"]'))
            await expect(graph.locator('[data-graph-node]')).toHaveCount(Number(await graph.getAttribute('data-flow-node-count')))
            await expect(graph.locator('path[data-graph-wire], .erp-task-pool path[data-graph-edge][role="button"]')).toHaveCount(Number(await graph.getAttribute('data-flow-edge-count')))
          }
          assert(await content.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), '节点资料没有横向溢出')
        }
        const readPane = async (name) => {
          const tab = inline.getByRole('tab', { name })
          await tab.click()
          await expect(tab).toHaveAttribute('aria-selected', 'true')
          await expect(panel).toHaveAccessibleName(name)
        }
        const checkDiagrams = async (last = /^(契约|对象|环节)全貌$/u) => {
          for (const [tab, chart] of [[/^(契约|对象|环节)全貌$/u, null], [/^(协同分工|生命周期|协同引用)$/u, '任务与单据关系图']]) {
            await readPane(tab)
            if (chart) {
              await verifyNodeSlice(panel, '任务与单据')
              await expect(panel.getByRole('region', { name: chart, exact: true })).toBeVisible()
            } else {
              await verifyNodeSlice(panel, 'ERP 对应落点')
              await expect(panel.locator('.erp-model-bridge')).toBeVisible()
              const panelBindingSwitch = panel.getByRole('group', { name: 'ERP 1:1 对应视图', exact: true })
              await panelBindingSwitch.getByRole('button', { name: '六维落点明细表', exact: true }).click()
              await expect(panel.getByRole('table', { name: 'ERP 系统对应落点' })).toBeVisible()
              await panelBindingSwitch.getByRole('button', { name: '1:1 映射拓扑', exact: true }).click()
              await expect(panel.locator('.erp-model-bridge')).toBeVisible()
            }
            await checkPane(panel)
          }
          await readPane(last)
        }
        await checkDiagrams()
        const path = order.locator('[data-chart="contract"]')
        await expect(path.locator('[data-graph-node]')).toHaveCount(5)
        await expect(path.locator('path[data-connection-kind="main"]')).toHaveCount(6)
        await expect(inline.locator('.erp-archive-role')).toContainText('用料财务审核通过')
        await readPane('协同分工')
        await expect(order.getByRole('region', { name: '场景与履约引用' })).toBeVisible()
        await readPane('契约全貌')
        const orderUrl = page.url()
        for (const width of [1024, 1920]) {
          await page.setViewportSize({ width, height: 900 })
          await waitForFiniteAnimations(page, { selector: '.erp-archive-reader' })
          for (const label of ['In 输入与前态', 'Out 产出状态与下游']) {
            await path.getByRole('button', { name: label, exact: true }).press('Enter')
            await expect(page).toHaveURL(orderUrl)
            await expect(order).toBeVisible()
            await expect(path.locator('[data-graph-node][aria-pressed="true"]')).toHaveAttribute('aria-label', label)
          }
          await assertNoHorizontalOverflow(page, '标准节点资料')
        }
        await expect(openOrder).toHaveAttribute('aria-selected', 'true')
        const openProfile = async (id, title, last = /^(协同分工|生命周期|协同引用)$/u) => {
          const url = new URL('/__dev/flow-explorer', page.url())
          url.search = new URLSearchParams({ library: 'all', node: id, page: 2 })
          await page.goto(url.href)
          await expect(page.locator('[data-selected-node]')).toHaveAttribute('data-selected-node', id)
          await expect(inline.getByRole('heading', { name: title, exact: true })).toBeVisible()
          await checkDiagrams(last)
          return panel
        }
        const iqc = await openProfile('step:replacement_receipt:creates_fact_draft:replacement_quality', '补换实点确认后建立逐行 IQC', /^状态跃迁/u)
        await checkPane(iqc)
        await expect(iqc).toContainText('业务事件与交接凭据')
        await expect(iqc.locator('.edgeLabel')).toHaveCount(0)
        await verifyNodeSlice(iqc, '状态跃迁')
        await page.setViewportSize({ width: 390, height: 844 })
        await readPane('协同分工')
        const rolesUrl = page.url()
        const related = iqc.getByRole('region', { name: '任务与单据关系图', exact: true })
        for (const target of ['确认补换来料实点', '采购拒收处置单']) {
          await related.getByRole('button', { name: target, exact: true }).click()
          await expect(page).toHaveURL(rolesUrl)
          await expect(iqc).toBeVisible()
        }
        await checkDiagrams()
        await assertNoHorizontalOverflow(page, '补换检验窄屏')
        await page.setViewportSize({ width: 1440, height: 900 })
        for (const [id, title] of [
          ['node:finance_payment_process', '收付款审批流程'],
          ['node:sales_acceptance', '销售订单受理流程'],
        ]) {
          const group = await openProfile(id, title)
          await expect(group.locator('[data-notation="bpmn"], [aria-label="状态"]')).toHaveCount(0)
          await expect(group.getByRole('region', { name: '任务与单据关系图', exact: true })).toBeVisible()
          if (id === 'node:sales_acceptance') {
            await group.locator('a[href*="approval_engineering_pmc&process_node=submit_sales_order"]').click()
            await page.getByRole('button', { name: '办理节点', exact: true }).click()
            await expect(page.getByRole('table', { name: '审批流程节点合同' }).locator('[aria-current="true"]')).toContainText('提交销售订单')
            await page.goBack()
            await expect(inline).toHaveAttribute('data-selected-node', id)
          }
        }
        const production = await openProfile('action:effective_bom:creates_source:production_order:create', '创建生产订单草稿')
        await expect(production.getByRole('region', { name: '场景与履约引用' })).toContainText('下达生产')
        await page.goto(new URL('/__dev/flow-explorer?library=all&pageSize=bad', page.url()).href)
        await page.getByRole('button', { name: '返回建模目录' }).click()
        await expect(page.getByRole('table', { name: '建模清单' })).toBeVisible()
        for (const [id, title] of [
          ['step:purchase_order:creates_fact_draft:purchase_receipt', '登记用料采购到货实点'],
          ['step:purchase_receipt:creates_fact_draft:purchase_quality', '自动建立逐行待检 IQC'],
        ]) {
          const profile = await openProfile(id, title)
          await verifyNodeSlice(profile, title)
          await expect(profile.locator('[data-notation="bpmn"]')).toHaveCount(0)
          await expectLocal(profile)
        }
        const approval = await openProfile('process:purchase_to_inventory:material_supply/purchase_order_approval:purchase_order_approval', '采购订单审批')
        const taskMap = approval.getByRole('region', { name: '任务与单据关系图', exact: true })
        await expect(taskMap.locator('[data-graph-node][aria-pressed="true"]')).toHaveAttribute('aria-label', '采购订单审批')
        await expect(taskMap).toContainText('独立人工单提交审批')
        await expect(taskMap).toHaveAttribute('data-flow-edge-count', '7')
        const reject = taskMap.locator('[data-graph-node$=":reject_purchase_order"]')
        await reject.press('Enter')
        await expect(approval).toBeVisible()
        const terminal = taskMap.locator('path[data-graph-wire][data-from$=":reject_purchase_order"][data-to$=":purchase_order_rejected_end"]')
        // 正垂直的 SVG 路径包围盒宽度为零，检查实际线长、落点和描边。
        assert(await terminal.evaluate((wire) => {
          const style = getComputedStyle(wire)
          const target = wire.ownerSVGElement.querySelector('[data-graph-node$=":purchase_order_rejected_end"]').getBoundingClientRect()
          const end = wire.getPointAtLength(wire.getTotalLength()).matrixTransform(wire.getScreenCTM())
          return wire.getTotalLength() > 0 && style.stroke !== 'none' && parseFloat(style.strokeWidth) > 0 &&
            style.visibility === 'visible' && end.x >= target.left && end.x <= target.right && Math.abs(end.y - target.top) < 8
        }), '驳回分支的连线进入本次终点')
        await expect(taskMap.locator('[data-from$=":reject_purchase_order"][data-to$=":purchase_receipt"]')).toHaveCount(0)
        assert(await taskMap.evaluate((el) => {
          const box = (key) => el.querySelector(`[data-graph-node$=":${key}"]`).getBoundingClientRect()
          const pass = box('approve_purchase_order')
          const reject = box('reject_purchase_order')
          return box('purchase_order').bottom < box('submit_purchase_order').top &&
            box('submit_purchase_order').bottom < box('purchase_order_approval').top &&
            box('purchase_order_approval').bottom < pass.top && Math.abs(pass.top - reject.top) < 2 &&
            pass.bottom < box('purchase_receipt').top && el.scrollWidth <= el.clientWidth + 1
        }), '来源、提交、审批和并列出口可直接对照')
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await views.getByRole('tab', { name: 'L0 订单履约全景' }).click()
        await selectModelTool(page, '节点拓扑')
        await chooseChainScope(page, '业务全流程地图')
        const filters = page.getByLabel('业务地图关系', { exact: true })
        for (const [label, count] of [['供给', 2], ['异常与回接', 5], ['过账后纠正', 2], ['横切影响', 3], ['主线与结算', 6], ['全部跨链关系', 18]]) {
          await filters.getByText(label, { exact: false }).click()
          await expect(page.locator('[data-design-edge]')).toHaveCount(count)
          await expect(page.locator('[data-overview-card]')).toHaveCount(11)
        }
        const edge = page.locator('[data-design-edge]').first()
        await edge.focus()
        await expect(page.locator('[data-overview-card]:not([data-dimmed])')).toHaveCount(2)
        await expect(page.locator('[data-design-edge]:not([data-muted])')).toHaveCount(1)
        await filters.getByText('主业务流', { exact: true }).click()
        await expect(page.locator('[data-overview-card][data-dimmed]')).toHaveCount(0)
        await assertNoHorizontalOverflow(page, '关系分类')
        assert.deepEqual(writes.get(page), [])
      },
    },
    createFlowExplorerExportScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerReadingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerOverviewLanesScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerProductionRoutingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerDenseFitScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createSingleChainLayerFocusScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    {
      name: 'dev-flow-explorer-required-handoffs',
      path: '/__dev/flow-explorer?chain=all',
      viewport: { width: 1280, height: 900 },
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        for (const [step, title] of [
          ['purchase_receipt:creates_fact_draft:purchase_quality', '自动建立逐行待检 IQC'],
          ['purchase_quality:posts_fact:purchase_accepted', 'IQC 确认本行检验通过'],
        ]) {
          const url = new URL('/__dev/flow-explorer', page.url())
          url.search = new URLSearchParams({ focus: `step:${step}` })
          await page.goto(url.href)
          const node = page.getByRole('dialog', { name: title, exact: true })
          await expect(node.getByRole('tab')).toHaveCount(0)
          await expect(node.getByRole('region', { name: '输入、办理与结果', exact: true }).getByRole('button', { name: title, exact: true })).toBeVisible()
          await assertNoHorizontalOverflow(page, title)
        }
        assert.deepEqual(writes.get(page), [], '查阅交接对象只读取已登记数据')
      },
    },
    {
      name: 'dev-flow-explorer-navigation-desktop',
      path: '/__dev/flow-explorer?chain=all',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        startNoWriteAudit(page, writes)
        await page.addInitScript(
          ({ key, draft }) => {
            if (!localStorage.getItem(key)) {
              localStorage.setItem(key, JSON.stringify({ draft }))
            }
          },
          { key: workingKey, draft: recentDraft }
        )
      },
      verify: async (page) => {
        const editor = page.getByRole('region', {
          name: '流程探索',
          exact: true,
        })
        const readWorking = () =>
          page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), workingKey)
        const tabs = editor.getByRole('tablist', { name: '流程探索视图', exact: true })
        await expect(tabs).toHaveCount(0)
        await expect(editor.locator('a[href*="view=tracking"]')).toHaveCount(0)
        await expect(editor.locator('.erp-dev-page-header').getByLabel('业务地图视图', { exact: true })).toBeVisible()
        await expect(editor.getByRole('tab', { name: 'L1 业务链与推演 (11 链)', exact: true })).toHaveAttribute('aria-selected', 'true')
        await expect(editor.locator('[data-design-node^="map:"]')).toHaveCount(11)
        await expect(
          editor.locator('.erp-dev-page-header').getByRole('heading', { name: '建模工作台', level: 1 })
        ).toBeVisible()
        const domain = await domainTools(page)
        assert.deepEqual(domain.filter((item) => item.current).map((item) => item.label), ['建模工作台'])
        const labels = domain.map((item) => item.label)
        assert.deepEqual(labels, ['建模工作台', '需求变更', '岗位与任务'])
        await expect(editor.getByRole('combobox', { name: '选择收藏视图' })).toHaveCount(0)
        await assertCompactExplorerLayout(page, editor, assert, assertNoHorizontalOverflow)
        const search = editor.getByRole('textbox', { name: '搜索链路或业务节点', exact: true })
        await search.fill('销售')
        await search.press('Enter')
        await expect(editor.getByRole('group', { name: '匹配链路' })).toContainText('销售受理到生产准备')
        await expect(editor.getByRole('button', { name: /^加入：/u })).toHaveCount(0)
        const readingSurface = editor.locator('.erp-chain-design__surface')
        await editor.getByRole('button', { name: '缩小画布', exact: true }).click()
        const readingCamera = await readingSurface.evaluate((element) => element.style.transform)
        const reading = await page.evaluate((key) => sessionStorage.getItem(key), readingKey)
        await search.fill('销售订单')
        const workingBefore = await readWorking()
        await expect(search).toHaveValue('销售订单')
        await expect(editor.getByRole('group', { name: '匹配链路' })).toContainText('销售受理到生产准备')
        assert.equal(await readingSurface.evaluate((element) => element.style.transform), readingCamera)
        await expect(editor.getByRole('button', { name: '撤销', exact: true })).toHaveCount(0)
        await expect(editor.getByRole('button', { name: /^从.+拖出连线$/u })).toHaveCount(0)
        await editor.getByRole('region', { name: '流程探索画布', exact: true }).press('Control+z')
        assert.deepEqual(await readWorking(), workingBefore)
        assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), readingKey), reading)
        const orderResult = editor.getByRole('complementary', { name: '业务节点查找结果' }).getByRole('button', { name: '查看：销售订单', exact: true })
        await orderResult.click()
        await editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
        await expect(orderResult).toBeFocused()
        // L1 定位后也使用无查询串的地址，刷新该历史项会恢复节点拓扑。
        await selectModelTool(page, '17 环节履约总图')
        const atlas = page.locator('[data-fulfillment-chain]')
        await expect(atlas).toBeVisible()
        await expect(atlas.locator('[data-stage-card]')).toHaveCount(17)
        await selectModelTool(page, '节点拓扑')
        await expect(
          editor.getByRole('status', { name: '视图保存状态' })
        ).toHaveCount(0)
        assert.deepEqual(await readWorking(), workingBefore)
        await page.reload()
        await expect(editor).toBeVisible()
        assert.deepEqual(await readWorking(), workingBefore)

        await page.goto(new URL(
          '/__dev/flow-explorer?workspace=atlas&flow_stage=incoming_quality&flow_role=purchase',
          page.url()
        ).href)
        const related = page.getByRole('region', { name: '关联业务链', exact: true })
        await expect(related).toContainText('采购下单到入库应付')
        await expect(related.locator('a,button')).toHaveCount(0)
        const source = new URL(page.url())
        await selectModelTool(page, '节点拓扑')
        await editor.waitFor({ state: 'visible' })
        const purchaseScope = editor.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })
        await expect(purchaseScope).toBeVisible()
        await chooseLayout(editor, '业务泳道')
        await expect(layoutTrigger(editor)).toContainText('业务泳道')
        await expect(editor.locator('.erp-chain-design__lane[data-domain="purchase"]')).toBeVisible()
        await expect(page).toHaveURL(/\/__dev\/flow-explorer$/u)
        const heading = editor.getByRole('heading', { name: '建模工作台', level: 1 })
        await expect(heading).toBeVisible()
        await expect(heading.getByRole('button')).toHaveCount(0)
        await page.goBack()
        await expect(page.getByRole('group', { name: '场景探索工具' })).toBeVisible()
        await page.goBack()
        await expect(page).toHaveURL(source.href)
        await expect(related).toContainText('采购下单到入库应付')
        await selectModelTool(page, '节点拓扑')
        await expect(editor).toBeVisible()
        await expect.poll(() => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)).map.scope, readingKey)).toBe('whole')
        assert.equal(await readWorking(), null)
        assert.deepEqual(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), workingKey), { draft: recentDraft })

        await page.goto(new URL('/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_receipt', page.url()).href)
        const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
        const lanes = canvas.locator('.erp-chain-design__lane')
        const focusPositions = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)).map.focusPositions, readingKey)
        await expect(page).toHaveURL(/\/__dev\/flow-explorer$/u)
        await expect(canvas).toHaveAttribute('data-map-scope', 'local')
        await expect(layoutTrigger(editor)).toContainText('业务泳道')
        await expect(lanes).toHaveCount(3)

        await chooseLayout(editor, '阶段排布')
        await expect(lanes).toHaveCount(0)
        const stagePositions = await focusPositions()
        await page.reload()
        await expect(layoutTrigger(editor)).toContainText('阶段排布')
        assert.deepEqual(await focusPositions(), stagePositions)

        await chooseLayout(editor, '业务泳道')
        await expect(lanes).toHaveCount(3)
        await expect.poll(focusPositions).not.toEqual(stagePositions)
        await page.evaluate((key) => {
          const draft = JSON.parse(sessionStorage.getItem(key))
          delete draft.presentation.layout
          sessionStorage.setItem(key, JSON.stringify(draft))
        }, readingKey)
        await page.reload()
        await expect(layoutTrigger(editor)).toContainText('阶段排布')
        await expect(lanes).toHaveCount(0)
        await expect.poll(focusPositions).toEqual(stagePositions)
        await assertNoHorizontalOverflow(page)
        // 上一步清除查询参数后，裸地址仍可能恢复历史中的单链取景。
        for (const address of ['/__dev/flow-explorer?workspace=atlas', '/__dev/flow-explorer?chain=purchase_to_inventory&layer=mainline']) {
          await page.goto(new URL(address, page.url()).href)
          const singleChain = address.includes('chain=')
          const area = page.locator(singleChain ? '.erp-chain-design__canvas-area' : '[data-fulfillment-chain]')
          await expect(area).toBeVisible()
          const header = page.locator('[data-workbench-area="title"]')
          const toolbar = page.locator('[data-workbench-area="operations"]')
          await expect(header).toHaveCSS('height', '44px')
          await expect(toolbar).toHaveCSS('height', '50px')
          const initial = page.url()
          const viewer = page.locator('.erp-diagram-view-controls:has(.erp-map-summary)')
          const summary = viewer.locator('.erp-map-summary')
          const percent = viewer.locator('[data-diagram-zoom-label]')
          const zoomAction = (action) => viewer.locator(`[data-diagram-zoom-action="${action}"]`).click()
          await expect(viewer.locator('.erp-diagram-view-controls__button')).toHaveCount(9)
          await expect(toolbar.getByRole('radiogroup', { name: '语义缩放' })).toHaveCount(0)
          await expect(summary).toContainText('标准工位')
          await expect(summary).not.toContainText('读取中')
          const cards = area.locator(singleChain ? '[data-design-node]' : '[data-chain-stage]')
          const checkZoom = async () => {
            const zoom = Number(await viewer.getAttribute('data-diagram-zoom'))
            assert(zoom > 0)
            await expect(percent).toHaveText(`${Number((zoom * 100).toFixed(zoom < 0.01 ? 2 : 0))}%`)
            await expect(area.locator('.erp-map-contract')).toHaveCount(0)
            await expect.poll(() => cards.evaluateAll((nodes, { topology, scale }) => {
              if (!nodes.length) return ['画布缺少节点']
              return nodes.filter((node) => {
                const body = node.querySelector(topology ? '.erp-chain-design__node-body' : '.erp-dev-chain__stage-main')
                const type = body.querySelector(topology ? '.erp-chain-design__node-type' : 'small:not(.erp-map-signal)')
                if (!type?.textContent.trim() || !type.getClientRects().length || getComputedStyle(type).visibility !== 'visible') return true
                if (topology && (node.offsetWidth !== 176 || node.offsetHeight !== 88 || !type.querySelector('[data-node-type-icon] svg'))) return true
                const box = body.getBoundingClientRect()
                if (topology) {
                  const titleSize = parseFloat(getComputedStyle(body.querySelector('strong')).fontSize)
                  const typeSize = parseFloat(getComputedStyle(type).fontSize)
                  if (scale >= 0.85 && (titleSize !== 15 || typeSize !== 12.5)) return true
                  if (scale <= 0.7 && node.dataset.nodeOutline !== 'end' && !body.querySelector('small:not(.erp-chain-design__node-type)') &&
                    (titleSize < 16.5 || titleSize > 18.5 || typeSize < 13.5 || typeSize > 14)) return true
                  const icon = type.querySelector('[data-node-type-icon] svg')
                  const glyph = icon.getBoundingClientRect()
                  const text = type.querySelector('span:not([data-node-type-icon])').getBoundingClientRect()
                  if (!glyph.width || !glyph.height || getComputedStyle(icon).visibility !== 'visible' ||
                    (glyph.left < text.right && text.left < glyph.right && glyph.top < text.bottom && text.top < glyph.bottom)) return true
                }
                const labels = [...body.querySelectorAll(':scope > :is(span, strong, small)')]
                const rects = labels.map((label) => label.getBoundingClientRect())
                return labels.some((label, i) => {
                  const rect = rects[i]
                  return !rect.width || !rect.height || getComputedStyle(label).visibility !== 'visible' ||
                    label.scrollWidth > label.clientWidth + 1 || label.scrollHeight > label.clientHeight + 1 ||
                    rect.left < box.left - 1 || rect.right > box.right + 1 || rect.top < box.top - 1 || rect.bottom > box.bottom + 1 ||
                    rects.slice(i + 1).some((other) => rect.left < other.right && other.left < rect.right && rect.top < other.bottom && other.top < rect.bottom)
                })
              }).map((node) => node.dataset.designNode || node.dataset.chainStage)
            }, { topology: singleChain, scale: zoom }), { message: '节点类型、标题和提示应完整可见且互不遮挡' }).toEqual([])
          }
          await expect(viewer).toHaveAttribute('data-diagram-mode', 'fit-all')
          if (!singleChain) {
            await expect(cards).toHaveCount(17)
            await expect(area.locator('.erp-dev-visualization__figure')).toHaveAttribute('data-layout', 'fluid')
            await expect.poll(async () => Number(await viewer.getAttribute('data-diagram-zoom'))).toBeGreaterThanOrEqual(0.99)
          }
          await checkZoom()
          for (const lens of ['配置影响', '版本 Diff', '测试新鲜度', '标准工位']) {
            const lensOption = toolbar.getByRole('radio', { name: lens, exact: true })
            await lensOption.locator('xpath=ancestor::label[1]').click()
            await expect(lensOption).toBeChecked()
            await expect(summary).toContainText(lens)
            await expect.poll(() => cards.evaluateAll((nodes, station) => nodes.every((node) => {
              const tone = node.dataset.mapTone
              const signal = node.querySelector('.erp-map-signal')
              if (station) return tone === 'station' && !signal
              if (!tone || tone === 'station' || signal?.dataset.signal !== tone) return false
              const style = getComputedStyle(node)
              const tinted = ['config', 'definition', 'implementation', 'stale', 'missing', 'failed', 'blocked'].includes(tone)
              return Boolean(style.getPropertyValue('--map-tone').trim()) &&
                Boolean(style.getPropertyValue('--map-fill').trim()) === tinted
            }), lens === '标准工位')).toBe(true)
            if (singleChain && (lens === '测试新鲜度' || lens === '标准工位')) {
              const plot = area.locator('.erp-diagram-canvas').first()
              for (const target of [0.5, 0.7, 1, 1.25]) {
                await zoomAction('reset')
                if (target !== 1) await plot.dispatchEvent('wheel', { ctrlKey: true, deltaY: -Math.log(target) / 0.002 })
                await expect.poll(async () => Number(await viewer.getAttribute('data-diagram-zoom'))).toBeCloseTo(target, 4)
                await checkZoom()
              }
            }
            for (const action of ['reset', 'zoom-out', 'zoom-out', 'reset', 'zoom-in', 'zoom-in', 'fit-all']) {
              await zoomAction(action)
              await checkZoom()
              assert.equal(page.url(), initial, '缩放与透镜不改写深链')
              if (action === 'reset') await expect(percent).toHaveText('100%')
            }
          }
          await viewer.locator('[data-diagram-zoom-action="reset"]').click()
          await expect(percent).toHaveText('100%')
          const viewport = area.locator('.erp-diagram-canvas').first()
          await viewport.dispatchEvent('wheel', { ctrlKey: true, deltaY: -120 })
          await expect(percent).not.toHaveText('100%')
          await checkZoom()
          await viewer.locator('[data-diagram-zoom-action="fit-all"]').click()
          await expect(viewer).toHaveAttribute('data-diagram-mode', 'fit-all')
          await checkZoom()
          if (!singleChain) {
            const frame = area.getByRole('region', { name: '订单履约总图画布', exact: true })
            await expect(frame).toHaveCSS('border-top-width', '1px')
            await expect(frame).toHaveCSS('padding-top', '8px')
            await expect.poll(() => frame.evaluate((el) => el.clientHeight - el.firstElementChild.offsetHeight)).toBeLessThanOrEqual(17)
          }
          const checkToolbar = async (rows) => {
            await expect(toolbar).toHaveCSS('height', `${50 + (rows - 1) * 44}px`)
            await expect.poll(() => toolbar.evaluate((panel) => {
              const bounds = panel.getBoundingClientRect()
              const items = panel.querySelectorAll('.erp-workbench-toolbar, .erp-workbench-toolbar > *, .erp-search-input, .erp-anchored-control-trigger, [role="radiogroup"], [role="tablist"], .erp-formula-ref')
              return [...items].filter((item) => {
                const box = item.getBoundingClientRect()
                return box.left < bounds.left || box.right > bounds.right || box.bottom > bounds.bottom ||
                  item.scrollWidth > item.clientWidth + 1 || (item.matches('.erp-search-input--submitted') && (box.width < 248 || box.width > 268)) ||
                  (item.matches('.erp-map-search') && (box.width < 140 || box.width > 176))
              }).map((item) => item.className)
            })).toEqual([])
          }
          await page.setViewportSize({ width: 1024, height: 900 })
          await checkToolbar(2)
          await page.setViewportSize({ width: 1440, height: 900 })
          await checkToolbar(1)
          if (!singleChain) {
            await assertFulfillmentChainGeometry(area)
            await zoomAction('reset')
            await zoomAction('zoom-in')
            await zoomAction('zoom-in')
            await expect(percent).toHaveText('140%')
          }
          const station = singleChain ? area.locator('[data-design-node] button.erp-chain-design__node-body').first()
            : area.locator('[data-graph-node="customer_advance"]')
          await station.hover()
          await station.click()
          const inspector = page.getByRole('region', { name: '工位核对' })
          await expect(inspector).toBeVisible()
          await expect(inspector).toContainText('链路实跑')
          const contract = inspector.locator('.erp-map-contract')
          await expect(contract).toBeVisible()
          await expect(contract).toContainText(/准入 · .+权限 · .+幂等 · .+事实 · .+/u)
          if (!singleChain) {
            await expect(viewer.locator('h2')).toBeInViewport({ ratio: 1 })
            await expect(header).toBeInViewport({ ratio: 1 })
            await expect(inspector.locator('.erp-map-method').filter({ hasText: 'FinanceFactUsecase.CreateFinancePayment' }).locator('wbr')).toHaveCount(1)
          }
          await expectSourceReflow(inspector)
          await expect(header.locator('h1')).toHaveCSS('white-space', 'nowrap')
          await page.setViewportSize({ width: 1920, height: 1080 })
          await verifyMapSplit(page, inspector, singleChain ? 0.38 : 0.47)
          await checkToolbar(2)
          await expect.poll(() => inspector.evaluate((element) => {
            const body = element.closest('.app-panel-body')
            const nodes = [body, element, ...element.querySelectorAll('.erp-map-source, .erp-map-filename, .erp-map-contract, code, p, pre')]
            return nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.className)
          })).toEqual([])
          await page.locator('.app-side-target .app-panel-close:visible').click()
          await expect(inspector).toHaveCount(0)
          await checkToolbar(1)
          await page.setViewportSize({ width: 1920, height: 1080 })
          await assertNoHorizontalOverflow(page)
        }
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.goto(new URL('/__dev/flow-explorer?flow_stage=sewing_execute', page.url()).href)
        const sewing = page.locator('[data-business-flow]').filter({ has: page.locator('.erp-task-pool[aria-label*="车缝"]') })
        await expect(sewing).toBeVisible()
        await verifyMapSplit(page, sewing, 0.47)
        await assertNoHorizontalOverflow(page, '安排车缝分栏拖动后恢复')
        assert.deepEqual(writes.get(page), [], '探索与保存只使用浏览器视图存储')
      },
    },
  ]
}

function createSingleChainLayerFocusScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-single-chain-layer-focus',
    path: '/__dev/flow-explorer?chain=all',
    viewport: { width: 1920, height: 960 },
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const canvas = page.getByRole('region', { name: '流程探索画布', exact: true })
      const nodes = canvas.locator('[data-design-node]')
      const edges = canvas.locator('[data-design-edge]')
      const direct = canvas.locator('[data-direct-relation]')
      const surface = canvas.locator('.erp-chain-design__surface')
      const transform = () => surface.evaluate((element) => element.style.transform)
      const scale = () => surface.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)
      await expect(page.getByRole('button', { name: '返回原位置', exact: true })).toHaveCount(0)
      const checkActions = page.getByRole('group', { name: '图形显示', exact: true }).getByRole('button', { name: '动作核对', exact: true })
      await expect(canvas).toBeVisible()
      await expect(checkActions).toHaveCount(0)
      const legend = page.getByRole('complementary', { name: '画布图例', exact: true })
      const current = legend.locator('[data-current-legend]')
      const routeKey = (role) => current.locator(`[data-legend-route="${role}"]`)
      const checkRouteCounts = async () => {
        const counts = await nodes.evaluateAll((items) => Object.fromEntries(
          [...Map.groupBy(items, (item) => item.dataset.routeRole)].map(([key, group]) => [key, group.length])
        ))
        assert(!Object.hasOwn(counts, 'undefined'))
        await expect(current.locator('[data-legend-route]')).toHaveCount(Object.keys(counts).length)
        for (const [role, count] of Object.entries(counts)) await expect(routeKey(role)).toHaveAttribute('data-count', String(count))
      }
      await expect(current.locator('[data-legend-route]')).toHaveCount(0)
      // 显隐图例可能让自动排布换方向，分别核对画布边界和取景，不能按宽度等比推算。
      const expectSplitFit = async (name, previousScale) => {
        await expect(legend).toBeVisible()
        await expectCanvasFits(page)
        await expect.poll(scale).toBeCloseTo(previousScale, 3)
        const measurements = await assertFitCenter(page, name, true)
        const frame = measurements.find(({ layer }) => layer === '.erp-chain-design__viewport/content')
        assert(frame && (previousScale === 1 || Math.min(frame.left, frame.top) <= 40), JSON.stringify(measurements))
      }
      const legendKeys = () => current.evaluate((element) => Object.fromEntries(
        ['domain', 'outline', 'edge'].map((key) => [key,
          [...new Set([...element.querySelectorAll(key === 'edge' ? '[data-line-kind]' : `[data-legend-${key}]`)].map((item) => item.dataset.lineKind || item.getAttribute(`data-legend-${key}`)))].sort(),
        ]),
      ))
      const exportLegend = async (expected) => {
        await page.getByRole('button', { name: '导出当前范围', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          dialog.getByRole('button', { name: '导出 SVG', exact: true }).click(),
        ])
        const svg = await fs.readFile(await download.path(), 'utf8')
        for (const [key, values] of Object.entries(expected)) {
          const exported = [...svg.matchAll(new RegExp(`data-export-legend-${key}="([^"]+)"`, 'gu'))].map((match) => match[1]).sort()
          assert.deepEqual([...new Set(exported)], values, `当前图例和导出图例的 ${key} 一致`)
        }
        await dialog.press('Escape')
        return svg
      }

      for (const width of [1920, 1280]) {
        await page.setViewportSize({ width, height: 960 })
        await page.evaluate((key) => sessionStorage.removeItem(key), readingKey)
        if (width === 1920) {
          await canvas.getByRole('button', { name: '查看明细：首款、结算与退款', exact: true }).click()
        } else {
          await page.goto(new URL('/__dev/flow-explorer?chain=finance_payment_and_reversal', page.url()).href)
        }
        await expect(canvas).toHaveAttribute('data-view-mode', 'all')
        await expect(canvas).toHaveAttribute('data-reading-layers', allRelationLayers.join(' '))
        await expect(layoutTrigger(page)).toContainText('阶段排布')
        await expect(canvas).toHaveAttribute('data-direction', 'LR')
        await expect(nodes).toHaveCount(23)
        await expect(edges).toHaveCount(30)
        await expectCanvasFits(page)
        await expect(legend).toBeVisible()
        const toggle = page.locator('[data-diagram-legend-action]')
        const splitWidth = (await canvas.boundingBox()).width
        const splitScale = await scale()
        await toggle.click()
        await expect(legend).toBeHidden()
        await expectCanvasFits(page)
        // 横向审批主轴保留方向，收起图例后用释放的宽度放大整图。
        await expect(canvas).toHaveAttribute('data-direction', 'LR')
        if (width === 1920) await expect.poll(scale).toBeGreaterThanOrEqual(splitScale)
        const overviewScale = await scale()
        const fitWidth = page.getByRole('button', { name: '适配画布宽度', exact: true })
        await fitWidth.click()
        await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(scale).toBeGreaterThan(overviewScale)
        if (width === 1920) await expect.poll(scale).toBeGreaterThan(0.75)
        await page.getByRole('button', { name: '适应画布全图', exact: true }).click()
        await expectCanvasFits(page)
        const fullWidth = (await canvas.boundingBox()).width
        assert(fullWidth > splitWidth, '隐藏图例释放画布宽度')
        await toggle.click()
        await expectSplitFit('财务链路', splitScale)
        await expect(page.locator('button[data-picker="relations"]')).toHaveCount(0)
        await expect(current.locator('[data-line-kind="main"]')).toBeVisible()
        await expect(current.locator('[data-legend-domain="finance"]')).toBeVisible()
        await expect(current.locator('[data-legend-domain]')).toHaveCount(1)
        const mainLegend = await legendKeys()
        await expect(legend.locator('[data-complete-legend], [data-connection-rule]')).toHaveCount(0)
        await expect(legend.locator('[data-legend-domain]')).toHaveCount(1)
        const payment = canvas.getByRole('button', { name: '查看节点：收付款单', exact: true })
        const paymentId = 'node:finance_payment'
        const readingScale = await scale()
        if (width === 1920) await payment.click()
        else await payment.press('Enter')
        await openSelectedNode(page)
        await expect(payment).toHaveAttribute('aria-pressed', 'true')
        const nodeDetails = page.getByRole('dialog', { name: '收付款单', exact: true })
        await expect(nodeDetails).toBeVisible()
        await expect(nodeDetails.getByRole('region', { name: '输入、办理与结果', exact: true })).toBeVisible()
        await expect(nodeDetails).not.toContainText('画布直接连线')
        await expect(direct).toHaveCount(6)
        assert.deepEqual((await direct.evaluateAll((relations, id) => relations.map((edge) => ({
          direction: edge.dataset.edgeTo === id ? 'upstream' : 'downstream',
          label: edge.getAttribute('aria-label'),
        })), paymentId)).sort((a, b) => a.label.localeCompare(b.label)), [
          { direction: 'upstream', label: '查看连线：过账并核销收付款 → 收付款单' },
          { direction: 'upstream', label: '查看连线：撤销首款抵扣 → 收付款单' },
          { direction: 'downstream', label: '查看连线：收付款单 → 登记余额退款' },
          { direction: 'downstream', label: '查看连线：收付款单 → 结算款核销结果' },
          { direction: 'downstream', label: '查看连线：收付款单 → 抵扣订单首款' },
          { direction: 'downstream', label: '查看连线：收付款单 → 冲正收付款' },
        ].sort((a, b) => a.label.localeCompare(b.label)))
        await expect(canvas.locator('[data-reading-neighbor]')).toHaveCount(6)
        assert(await canvas.locator('[data-design-edge][data-muted]').count() > 0)
        // 全图按分栏后的净宽重新取景；同一宽度主动适配应与自动适配一致。
        await expect(page.getByRole('button', { name: '适应画布全图', exact: true })).toHaveAttribute('aria-pressed', 'true')
        await assertFitCenter(page, '收付款单分栏', true)
        const detailScale = await scale()
        await expectCanvasFits(page)
        await expect.poll(scale).toBe(detailScale)

        const correctionControl = canvas.getByRole('button', { name: '查看连线：收付款单 → 冲正收付款', exact: true })
        await correctionControl.press('Enter')
        const edgeDetails = page.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(edgeDetails).toContainText('冲正收付款')
        await expect(canvas.locator('[data-edge-from="step:finance_payment:reverses:open_finance_fact"]')).toHaveAttribute('data-highlighted', 'true')
        await expect(direct).toHaveCount(6)
        await edgeDetails.press('Escape')
        await expect(nodeDetails).toBeVisible()

        await page.getByRole('button', { name: '放大画布', exact: true }).click()
        await canvas.press('ArrowRight')
        await canvas.press('ArrowDown')
        await nodeDetails.press('Escape')
        await expect(payment).toBeFocused()
        await expect(canvas.locator('[data-muted], [data-dimmed], [data-direct-relation]')).toHaveCount(0)
        await payment.press('Escape')
        await expect(nodes).toHaveCount(23)
        await expect(edges).toHaveCount(30)
        await expect(direct).toHaveCount(0)
        await expect(nodeDetails).toHaveCount(0)
        await page.getByRole('button', { name: '适应画布全图', exact: true }).click()
        await expect.poll(scale).toBe(readingScale)
        await expect(current.locator('[data-path-meaning="exception"]')).toBeVisible()
        await expect(current.locator('[data-path-meaning="correction"]')).toBeVisible()
        await expect(current.locator('[data-line-kind="pending"]')).toHaveCount(0)
        await expect(canvas.locator('[data-exception-node]').first()).toBeVisible()
        const allLegend = await legendKeys()
        if (width === 1920) await exportLegend(allLegend)
        const creditNote = canvas.getByRole('button', { name: '查看节点：红冲单', exact: true })
        await creditNote.press('Enter')
        await openSelectedNode(page)
        const creditNoteDetails = page.getByRole('dialog', { name: '红冲单', exact: true })
        await expect(canvas.locator('[data-direct-relation][data-edge-from="node:finance_credit_note"]')).toHaveCount(3)
        await expect(canvas.locator('[data-direct-relation][data-edge-to="node:finance_credit_note"]')).toHaveCount(1)
        for (const target of ['余额结清结果', '撤销账款红冲', '未结应收 / 应付']) {
          const relation = canvas.getByRole('button', { name: `查看连线：红冲单 → ${target}`, exact: true })
          await expect(relation).toHaveAttribute('data-direct-relation', 'true')
        }
        const branches = await direct.evaluateAll((relations) => relations.filter((edge) => edge.dataset.edgeFrom === 'node:finance_credit_note').map((edge) => {
          const p = edge.querySelector('.erp-chain-design__edge-hit').getPointAtLength(0)
          return `${p.x},${p.y}`
        }))
        assert.equal(new Set(branches).size, 3, '红冲单三个出口各自从独立接点出发')
        await creditNoteDetails.press('Escape')
        await expect(creditNote).toBeFocused()
        await creditNote.press('Escape')
        await expect(direct).toHaveCount(0)
        await expect(edges).toHaveCount(30)
        assert.deepEqual(await legendKeys(), mainLegend, '切换节点后完整图例不变')

        await chooseChainScope(page, '采购拒收处置')
        await expect(nodes).toHaveCount(9)
        await expect(edges).toHaveCount(11)
        await expect(canvas.locator('[data-wire-kind="dataAssociation"]')).toHaveCount(8)
        await expect(canvas.locator('[data-wire-kind="main"]')).toHaveCount(1)
        await expect(canvas.locator('[data-wire-kind="directedAssociation"]')).toHaveCount(2)
        await expect(canvas).toHaveAttribute('data-view-mode', 'all')
        await expect(canvas).toHaveAttribute('data-reading-layers', allRelationLayers.join(' '))
        await expectCanvasFits(page)
        const rejectionScale = await scale()
        await toggle.click()
        await expect(legend).toBeHidden()
        await expectCanvasFits(page)
        await expect.poll(scale).toBeGreaterThan(0.78)
        await toggle.click()
        await expectSplitFit('采购拒收', rejectionScale)
        await assertNoHorizontalOverflow(page)
      }
      await chooseChainScope(page, '采购下单到入库应付')
      await chooseGranularity(page, '节点明细')
      await chooseLayout(page, '业务泳道')
      await expectCanvasFits(page)
      const fullCount = await nodes.count()
      await expect.poll(() => canvas.evaluate((area) => {
        const lanes = [...area.querySelectorAll('.erp-chain-design__lane')]
        return [...area.querySelectorAll('[data-design-node]')].every((node) => {
          const matches = lanes.filter((lane) => lane.dataset.domain === node.dataset.domain)
          if (matches.length !== 1) return false
          const band = matches[0].getBoundingClientRect()
          const box = node.getBoundingClientRect()
          return box.left >= band.left && box.right <= band.right && box.top >= band.top && box.bottom <= band.bottom
        })
      })).toBe(true)
      await expect(canvas.locator('[data-design-node="node:purchase_receipt"]')).toHaveAttribute('data-domain', 'inventory')
      for (const width of [1600, 1440, 1280]) {
        await page.setViewportSize({ width, height: 960 })
        await expect.poll(() => page.getByRole('group', { name: '图形显示', exact: true }).evaluate((row) => {
          const settings = row.querySelector('.erp-chain-design__settings').getBoundingClientRect()
          const actions = row.querySelector('.erp-chain-design__canvas-actions').getBoundingClientRect()
          return row.scrollWidth <= row.clientWidth + 1 && row.offsetHeight <= 80 &&
            settings.right <= actions.left && Math.abs(settings.top + settings.bottom - actions.top - actions.bottom) <= 2
        }), { message: `${width}px 图层、计数与画布操作紧凑并排` }).toBe(true)
        await assertNoHorizontalOverflow(page)
      }
      await expectCanvasFits(page)
      await checkRouteCounts()
      const blocking = routeKey('blocking_branch')
      const main = routeKey('mainline')
      const sample = canvas.locator('[data-design-node][data-route-role="blocking_branch"]').first()
      const fill = await sample.locator('.erp-chain-design__node-body').evaluate((node) => getComputedStyle(node).backgroundColor)
      await blocking.hover()
      await expect(legend.getByRole('status')).toContainText('预览')
      await expect(blocking).toHaveAttribute('aria-pressed', 'false')
      await expect(blocking).toHaveCSS('color', await blocking.locator('[data-route-role]').evaluate((item) => getComputedStyle(item).borderTopColor))
      await expect(sample).toHaveAttribute('data-route-lit', 'true')
      await expect(sample).toHaveCSS('outline-width', '1px')
      await expect(sample.locator('.erp-chain-design__node-body')).toHaveCSS('background-color', fill)
      assert(await canvas.evaluate((plot) => {
        const ids = new Set([...plot.querySelectorAll('[data-design-node][data-route-role="blocking_branch"]')].map((node) => node.dataset.designNode))
        return [...plot.querySelectorAll('[data-design-edge]')].every((edge) => {
          const hit = ids.has(edge.dataset.edgeFrom) || ids.has(edge.dataset.edgeTo)
          return edge.hasAttribute('data-branch-emphasis') === hit && edge.hasAttribute('data-muted') !== hit
        })
      }), '悬停阻塞支线只点亮相邻连线')
      await current.locator('.erp-connections__head').hover()
      await expect(canvas.locator('[data-route-lit], [data-dimmed], [data-muted]')).toHaveCount(0)
      await blocking.click()
      await main.click()
      await expect(current.locator('[data-legend-route][aria-pressed="true"]')).toHaveCount(2)
      await expect(canvas.locator('[data-route-lit]')).toHaveCount(Number(await main.getAttribute('data-count')) + Number(await blocking.getAttribute('data-count')))
      await main.press('Escape')
      await expect(canvas.locator('[data-route-lit]')).toHaveCount(0)
      await blocking.click()
      const fullDirection = await canvas.getAttribute('data-direction')
      const bridge = canvas.getByRole('button', { name: '查看连线：批准采购订单 → 登记采购到货实点', exact: true })
      const dataKind = current.locator('[data-line-kind="dataAssociation"]')
      await dataKind.click()
      await chooseGranularity(page, '主干步骤')
      await expect(dataKind).toHaveCount(0)
      await checkRouteCounts()
      await expect(current.locator('[data-legend-route][aria-pressed="true"]')).toHaveCount(0)
      await expect(canvas.locator('[data-dimmed], [data-muted], [data-exception-node], [data-type="document"], [data-type="record"]')).toHaveCount(0)
      await expect(canvas).toHaveAttribute('data-direction', fullDirection)
      await expect(bridge).toHaveAttribute('data-wire-kind', 'directedAssociation')
      const visible = await nodes.count()
      assert(visible > 0 && visible < fullCount)
      await expect(page.getByRole('status', { name: '当前探索范围' })).toContainText(`${visible} / ${fullCount} 节点`)
      await expect(canvas.locator('[data-design-node$=":purchase_order_approval"] button[title*="已折叠"]')).toHaveCount(1)
      await chooseGranularity(page, '含异常步骤')
      await expect(canvas).toHaveAttribute('data-direction', fullDirection)
      await expect(bridge).toHaveAttribute('data-path-kind', 'reference')
      await expect(canvas.locator('[data-exception-node]').first()).toBeVisible()
      await expect(canvas.locator('[data-wire-kind="dataAssociation"]')).toHaveCount(0)
      await expect(canvas).toHaveAttribute('data-view-mode', 'exception')
      await chooseGranularity(page, '节点明细')
      await expect(canvas).toHaveAttribute('data-view-mode', 'all')
      await expect(nodes).toHaveCount(fullCount)
      await expect(dataKind).toHaveAttribute('aria-pressed', 'false')
      await nodes.first().locator('button').first().click()
      await expect(canvas.locator('[data-dimmed]').first()).toBeAttached()
      const firstID = await nodes.first().getAttribute('data-design-node')
      assert(await canvas.evaluate((plot, id) => {
        const edges = [...plot.querySelectorAll('[data-design-edge]')]
        return edges.length > 0 && edges.every((edge) => {
          const direct = edge.dataset.edgeFrom === id || edge.dataset.edgeTo === id
          return edge.hasAttribute('data-muted') !== direct
        })
      }, firstID), '首次点选只强调直接关系，悬停追踪不能覆盖选中范围')
      await canvas.click({ position: { x: 3, y: 3 } })
      await expect(canvas.locator('[data-muted], [data-dimmed]')).toHaveCount(0)
      const purchaseLink = (source, target) => canvas.getByRole('button', { name: `查看连线：${source} → ${target}`, exact: true })
      const reference = purchaseLink('来料检验记录', 'IQC 确认本行检验通过')
      const update = purchaseLink('IQC 确认本行检验通过', '合格行待入库')
      const handoff = purchaseLink('合格行待入库', '仓库确认本次合格行入库')
      const post = purchaseLink('仓库确认本次合格行入库', '已入库的合格批次')
      await expect(reference).toHaveAttribute('data-relation-cue', 'reference')
      await expect(update).toHaveAttribute('data-relation-cue', 'continuation')
      await expect(handoff).toHaveAttribute('data-relation-cue', 'handoff')
      await expect(post).toHaveAttribute('data-relation-cue', 'continuation')
      for (const [line, cue, detail] of [
        [reference, '引用', '前置条件'],
        [update, '接续 · 更新仓库待办', '库存由仓库另行确认'],
        [handoff, '接手 · 仓库确认入库', '必须由仓库确认才写库存'],
        [post, '接续 · 写入库存流水', '写入逐行 IN 流水'],
      ]) {
        await expect(line.locator('text[data-route]')).toHaveText(cue)
        await line.press('Enter')
        const dialog = page.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(dialog.getByRole('region', { name: '连线含义' })).toContainText(detail)
        await dialog.press('Escape')
      }
      for (const cue of ['reference', 'handoff']) {
        await expect(current.locator(`[data-path-meaning="${cue}"]`)).toBeVisible()
      }
      await expect(current.locator('[data-line-kind="main"]')).toContainText('顺序流')
      await expect(current.locator('[data-line-kind="dataAssociation"]')).toContainText('数据关联')
      const purchaseLegend = await legendKeys()
      const svg = await exportLegend(purchaseLegend)
      for (const cue of ['reference', 'handoff', 'main']) assert(svg.includes(`data-export-meaning="${cue}"`), cue)
      assert(svg.includes('data-export-edge="dataAssociation"'))
      await chooseGranularity(page, '含异常步骤')
      const renderedKinds = await edges.evaluateAll((items) => [...new Set(items.map((item) => item.dataset.wireKind))].sort())
      assert.deepEqual((await legendKeys()).edge, renderedKinds, '切换粒度后图例取自实际连线')
      await chooseChainScope(page, '首款、结算与退款')
      await chooseGranularity(page, '含异常步骤')
      await chooseLayout(page, '业务泳道')
      await expect(canvas.locator('[data-path-kind="exception"]').first()).toBeVisible()
      await page.reload()
      await expect(canvas).toHaveAttribute('data-view-mode', 'exception')
      await expect(canvas.locator('[data-path-kind="exception"]').first()).toBeVisible()
      await expect(layoutTrigger(page)).toContainText('业务泳道')
      await page.setViewportSize({ width: 1920, height: 1080 })
      for (const chain of DEV_FLOW_STATE_CATALOG.businessChains) {
        await chooseChainScope(page, chain.label)
        await expectCanvasFits(page)
        await expect(legend).toBeVisible()
        const domain = current.locator('button[data-legend-domain]').first()
        const key = await domain.getAttribute('data-legend-domain')
        const before = await transform()
        await domain.click()
        await expect(domain).toHaveAttribute('aria-pressed', 'true')
        await expect(canvas.locator('[data-branch-endpoint]')).toHaveCount(await canvas.locator(`[data-design-node][data-domain="${key}"]`).count())
        const checkAdjacent = () => canvas.evaluate((plot) => {
          const ids = new Set([...plot.querySelectorAll('[data-design-node][data-branch-endpoint]')].map((node) => node.dataset.designNode))
          return [...plot.querySelectorAll('[data-design-edge]')].every((edge) => {
            const hit = ids.has(edge.dataset.edgeFrom) || ids.has(edge.dataset.edgeTo)
            return edge.hasAttribute('data-branch-emphasis') === hit && edge.hasAttribute('data-muted') !== hit
          })
        })
        await expect(domain.locator('i')).toHaveText('✓')
        assert(await checkAdjacent(), '领域只点亮命中节点的一跳连线')
        const type = current.locator('button[data-type]').first()
        await type.click()
        await expect(current.locator('button[aria-pressed=true]')).toHaveCount(2)
        await expect(type.locator('i')).toHaveText('✓')
        assert(await checkAdjacent(), '领域与节点类型多选时按并集追线')
        await type.press('Escape')
        await expect(current.locator('button[aria-pressed=true]')).toHaveCount(0)
        const wire = current.locator('button[data-line-kind]').first()
        await wire.click()
        await wire.press('ArrowRight')
        await expect(canvas.locator('[data-design-edge][data-branch-emphasis]')).toHaveCount(1)
        await wire.press('Escape')
        await expect(wire).toHaveAttribute('aria-pressed', 'true')
        await legend.getByRole('button', { name: '清除', exact: true }).click()
        await expect(canvas.locator('[data-branch-emphasis]')).toHaveCount(0)
        assert.equal(await transform(), before, chain.label)
        await expect(page.getByRole('radio', { name: /^(动作清单|流程图)$/u })).toHaveCount(0)
        await expect(checkActions).toHaveCount(0)
        await expect(page.getByRole('group', { name: '关系图层', exact: true })).toHaveCount(0)
        await expect(grainControl(page).getByRole('radio')).toHaveCount(4)
        await expect(canvas).toBeVisible()
        await expect.poll(transform, { message: `${chain.label}图例高亮保留原取景` }).toBe(before)
        await assertNoHorizontalOverflow(page)
      }
      assert.deepEqual(writes.get(page), [], '关系层、详情和返回只读取流程目录')
    },
  }
}

function createFlowExplorerProductionRoutingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-production-routing',
    path: '/__dev/flow-explorer?chain=production_to_inventory',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      await chooseGranularity(editor, '含异常步骤')
      await chooseLayout(editor, '业务泳道')
      const canvas = page.getByRole('region', { name: '流程探索画布', exact: true })
      const fit = editor.getByRole('button', { name: '适应画布全图', exact: true })
      const forward = canvas.getByRole('button', { name: '查看连线：调整数量或换料 → 复查物料齐套', exact: true })
      const approved = canvas.getByRole('button', { name: '查看连线：生产经理审批变更 → 复查物料齐套', exact: true })
      await expect(canvas.getByRole('button', { name: '查看连线：复查物料齐套 → 调整数量或换料', exact: true })).toHaveCount(0)
      const close = editor.getByRole('button', { name: '关闭画布说明', exact: true })
      const detail = editor.getByRole('dialog', { name: '接入条件', exact: true })
      const readEdge = (edge) => edge.evaluate((group) => {
        const path = group.querySelector('.erp-chain-design__edge')
        const hit = group.querySelector('.erp-chain-design__edge-hit')
        const leader = group.querySelector('.erp-chain-design__outlet-leader')
        const label = group.querySelector('.erp-chain-design__edge-label')
        const text = label.querySelector('text')
        const rect = label.getBoundingClientRect()
        const viewport = group.closest('.erp-chain-design__viewport').getBoundingClientRect()
        const transform = hit.getScreenCTM()
        const center = new DOMPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).matrixTransform(transform.inverse())
        const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
        const surface = group.closest('.erp-chain-design__surface')
        const cards = [...surface.querySelectorAll('[data-design-node]')].map((node) => node.getBoundingClientRect())
        const otherLabels = [...surface.querySelectorAll('[data-readable-label]')].filter((other) => other !== label).map((other) => other.getBoundingClientRect())
        const leaderAnchor = new DOMPoint(leader.x1.baseVal.value, leader.y1.baseVal.value)
        const leaderTip = new DOMPoint(leader.x2.baseVal.value, leader.y2.baseVal.value)
        const samples = Array.from({ length: 12 }, (_, index) => {
          const t = index / 11
          return new DOMPoint(leaderAnchor.x + (leaderTip.x - leaderAnchor.x) * t, leaderAnchor.y + (leaderTip.y - leaderAnchor.y) * t).matrixTransform(transform)
        })
        return {
          d: path.getAttribute('d'),
          caption: text.textContent,
          mode: label.dataset.labelPlacement,
          onLine: hit.isPointInStroke(center),
          leaderOnLine: Math.hypot(leaderAnchor.x - leaderTip.x, leaderAnchor.y - leaderTip.y) > 0 && hit.isPointInStroke(leaderAnchor),
          leaderClear: cards.every((card) => samples.every(({ x, y }) => x <= card.left || x >= card.right || y <= card.top || y >= card.bottom)),
          pixels: transform.a * parseFloat(getComputedStyle(text).fontSize),
          scale: transform.a,
          height: rect.height,
          radius: label.querySelector('rect').rx.baseVal.value * transform.a,
          border: getComputedStyle(label.querySelector('rect')).stroke,
          visible: rect.width > 0 && rect.left >= viewport.left - 1 && rect.right <= viewport.right + 1 &&
            rect.top >= viewport.top - 1 && rect.bottom <= viewport.bottom + 1,
          clear: [...cards, ...otherLabels].every((other) => !intersects(rect, other)),
          color: getComputedStyle(text).fill,
          background: getComputedStyle(label.querySelector('rect')).fill,
        }
      })
      const verifyLabels = async ({ inline = true } = {}) => {
        const pair = await Promise.all([readEdge(forward), readEdge(approved)])
        assert.deepEqual(pair.map(({ caption }) => caption), ['按新计划重查', '按新计划重查'])
        for (const edge of pair) {
          assert(edge.visible && edge.clear && Math.abs(edge.pixels - 12 * edge.scale) < 0.1, JSON.stringify(edge))
          assert(Math.abs(edge.height - 28 * edge.scale) < 0.2 && Math.abs(edge.radius - 14 * edge.scale) < 0.2 && edge.border !== 'none', JSON.stringify(edge))
          if (inline || edge.mode === 'inline') assert(edge.mode === 'inline' && edge.onLine, JSON.stringify(edge))
          else assert(edge.mode === 'callout' && edge.leaderOnLine && edge.leaderClear, JSON.stringify(edge))
          assertReadableOnBackground(edge.color, edge.background, edge.caption)
        }
        return pair
      }
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await fit.click()
      await verifyLabels({ inline: false })
      for (const recheck of [forward, approved]) await expect(recheck).toHaveAttribute('data-path-kind', 'return')
      await expect(canvas.getByRole('button', { name: '查看连线：复查物料齐套 → 调整数量或换料', exact: true })).toHaveCount(0)
      await chooseGranularity(editor, '节点明细')
      await expect(canvas).toHaveAttribute('data-reading-layers', allRelationLayers.join(' '))
      await expectCanvasFits(editor)
      const legend = editor.getByRole('complementary', { name: '画布图例' })
      await expect(legend.locator('[data-legend-domain="production"]')).toBeVisible()
      await expect(legend.locator('[data-line-kind="main"]')).toBeVisible()
      await expect(legend.locator('[data-visibility], [role="checkbox"]')).toHaveCount(0)
      await expect(legend.locator('.erp-connections__other')).toHaveCount(0)
      await expect(legend.getByText('本图未使用', { exact: false })).toHaveCount(0)
      await page.mouse.move(0, 0)
      await expect(legend.locator('[data-legend-marker], [data-complete-legend], [data-connection-rule]')).toHaveCount(0)
      assert(await legend.evaluate((panel) => panel.scrollWidth <= panel.clientWidth), '图例文字不横向溢出')
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-legend.png`, animations: 'disabled' })
      await expect(legend.locator('[data-path-meaning="exception"]')).toBeVisible()
      await fit.click()
      const complete = wholeChain(PRODUCTION_SCENE, allRelationLayers, 'all', 'lanes')
      await expect(editor.locator('[data-diagram-notation="bpmn"]')).toHaveCount(1)
      const link = (name) => canvas.getByRole('button', { name: `查看连线：${name}`, exact: true })
      const transfer = link('登记余料退仓 → 确认余料入库')
      const correctionPoint = await link('冲正余料入库 → 余料退仓记录').evaluate((el) => {
        const path = el.querySelector('.erp-chain-design__edge')
        const point = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM())
        return [point.x, point.y]
      })
      await page.mouse.move(...correctionPoint)
      await expect(legend.locator('[data-path-meaning="correction"]')).toHaveAttribute('data-related', 'true')
      await page.mouse.move(0, 0)
      await expect(transfer).toHaveAttribute('data-wire-kind', 'main')
      await expect(transfer.locator('.erp-chain-design__edge')).toHaveCSS('stroke-dasharray', 'none')
      for (const name of ['登记余料退仓 → 余料退仓记录', '余料退仓记录 → 确认余料入库', '冲正余料入库 → 余料退仓记录']) {
        const association = link(name)
        await expect(association).toHaveAttribute('data-wire-kind', 'dataAssociation')
        await expect(association.locator('.erp-chain-design__edge')).toHaveCSS('stroke-dasharray', '1px, 4px')
      }
      await transfer.press('Enter')
      const conditions = editor.getByRole('dialog', { name: '接入条件', exact: true })
      await expect(conditions.getByRole('button', { name: '余料退仓记录', exact: true })).toBeVisible()
      await conditions.press('Escape')
      await expect(conditions).toBeHidden()
      await fit.click()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(complete.nodes.length)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(complete.edges.length)
      await expect(canvas.getByRole('button', { name: '查看连线：复查物料齐套 → 物料齐套结果', exact: true })).toHaveAttribute('data-design-edge', 'exception')
      const directScale = await canvas.locator('.erp-chain-design__surface').evaluate((element) =>
        new DOMMatrix(getComputedStyle(element).transform).a)
      assert(directScale > 0.30, `生产单链直达节点明细的适应比例 ${directScale}`)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-routing-direct-nodes.png` })
      await chooseGranularity(editor, '含异常步骤')
      await expectCanvasFits(editor)
      const steps = () => canvas.locator('[data-design-node]').evaluateAll((nodes) => nodes.map((node) => node.dataset.designNode).sort())
      const laneSteps = await steps()
      const selectedLayers = await canvas.getAttribute('data-reading-layers')
      await page.mouse.move(1, 1)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-steps-lanes.png`, animations: 'disabled' })
      await chooseLayout(editor, '阶段排布')
      const direction = editor.locator('[data-diagram-layout-action="toggle"]')
      if (await canvas.getAttribute('data-direction') === 'TB') await direction.click()
      await expect(canvas).toHaveAttribute('data-direction', 'LR')
      await fit.click()
      const stageGraph = wholeChain(PRODUCTION_SCENE, allRelationLayers, 'exception')
      await expect(canvas.locator('[data-design-node]')).toHaveCount(stageGraph.nodes.length)
      const stage = await verifyLabels()
      assert.deepEqual(await steps(), laneSteps, '两种排布使用同一组业务步骤')
      await expect(canvas).toHaveAttribute('data-reading-layers', selectedLayers)
      await page.mouse.move(1, 1)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-steps-stages.png`, animations: 'disabled' })
      await expect(canvas.locator('[data-chain-stage-caption]')).toHaveText(['生产执行与入库', '物料齐套与计划调整'])
      const auxiliary = await canvas.locator('[data-readable-label]').allTextContents()
      const captions = stageGraph.edges.map(businessChainEdgeLabel).filter(Boolean)
      assert.deepEqual(auxiliary.sort(), captions.sort())
      assert(await canvas.locator('[data-readable-label][data-label-placement="inline"]').count() >= 4)
      await expect(canvas.locator('[data-readable-label][data-label-placement="callout"]')).toHaveCount(
        captions.length - await canvas.locator('[data-readable-label][data-label-placement="inline"]').count()
      )
      const assertApprovalReturn = (d, axis) => {
        // 审批支线两次圆角转向，首尾顺向，中段回到复查轨。直段不能退化为微折。
        const horizontal = axis === 'LR'
        const pattern = horizontal
          ? /^M [\d.]+ [\d.]+ H [\d.]+ Q [\d.]+ [\d.]+ [\d.]+ [\d.]+ V [\d.]+ Q [\d.]+ [\d.]+ [\d.]+ [\d.]+ H [\d.]+$/u
          : /^M [\d.]+ [\d.]+ V [\d.]+ Q [\d.]+ [\d.]+ [\d.]+ [\d.]+ H [\d.]+ Q [\d.]+ [\d.]+ [\d.]+ [\d.]+ V [\d.]+$/u
        assert.match(d, pattern)
        const runs = straightRuns(d)
        assert.equal(runs.length, 3)
        const along = horizontal ? 'x' : 'y'
        const across = horizontal ? 'y' : 'x'
        for (const [i, { start, end }] of runs.entries()) {
          const span = i === 1 ? start[across] - end[across] : end[along] - start[along]
          assert(span >= 16, `${axis} 审批回接直段过短或方向错误 ${d}`)
        }
      }
      assert.match(stage[0].d, /^M [\d.]+ [\d.]+ H [\d.]+$/u)
      await assertStraightWires(forward.locator('.erp-chain-design__edge-hit'), 'LR', 1)
      assertApprovalReturn(stage[1].d, 'LR')
      for (const pair of [
        '登记普通领料 → 确认领料出库', '登记余料退仓 → 确认余料入库',
        '发起按量返工 → 核对返工实物', '核对返工实物 → 确认返工并建立补制批',
      ]) {
        const line = canvas.getByRole('button', { name: `查看连线：${pair}`, exact: true }).locator('.erp-chain-design__edge')
        await expect(line).toHaveAttribute('d', /^M .+ [HV] [^ ]+$/u)
      }
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-routing-desktop.png` })

      await forward.locator('text').click()
      await expect(detail).toContainText('调整成功后按需读取生产单当前版本的有效用料与可见库存')
      await close.click()
      await approved.focus()
      await approved.press('Enter')
      const productionChain = DEV_FLOW_STATE_CATALOG.businessChains.find(({ key }) => key === PRODUCTION_SCENE)
      const adjustment = productionChain.edges.find(({ readingLabel }) => readingLabel === '按新计划重查')
      await expect(detail).toContainText(adjustment.condition)
      await close.click()

      await direction.click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      const vertical = await verifyLabels({ inline: false })
      assert.match(vertical[0].d, /^M [\d.]+ [\d.]+ V [\d.]+$/u)
      assertApprovalReturn(vertical[1].d, 'TB')
      await assertStraightWires(forward.locator('.erp-chain-design__edge-hit'), 'TB', 1)
      await direction.click()
      await expect(canvas).toHaveAttribute('data-direction', 'LR')
      assert.deepEqual((await verifyLabels()).map(({ d }) => d), stage.map(({ d }) => d))

      const exportImage = async (format) => {
        await editor.getByRole('button', { name: '导出当前范围', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          dialog.getByRole('button', { name: `导出 ${format}`, exact: true }).click(),
        ])
        await expect(dialog).toBeHidden()
        return fs.readFile(await download.path())
      }
      const svg = (await exportImage('SVG')).toString()
      for (const { caption, d } of stage) {
        assert(svg.includes(`d="${d}"`), '导出保留当前画布的同一路径')
        assert(svg.includes(`>${caption}</text>`), '导出保留对应方向的标签')
      }
      assert(svg.includes('>物料齐套与计划调整</text>') && svg.includes('>生产执行与入库</text>'))
      assert(svg.includes('>有余料</text>') && svg.includes('>检验合格</text>'))
      const png = await exportImage('PNG')
      const dimensions = svg.match(/<svg[^>]+width="(\d+)" height="(\d+)"/u)
      assert(dimensions)
      assert.equal(png.readUInt32BE(16), Number(dimensions[1]) * 2)
      assert.equal(png.readUInt32BE(20), Number(dimensions[2]) * 2)
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/production-routing.svg`, svg)
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/production-routing.png`, png)
      }

      await page.emulateMedia({ colorScheme: 'dark' })
      await expect(page.locator('html')).toHaveAttribute('data-erp-theme', 'dark')
      await page.setViewportSize({ width: 480, height: 900 })
      await fit.click()
      await verifyLabels({ inline: false })
      await assertNoHorizontalOverflow(page)
      if (process.env.STYLE_L1_OUTPUT_DIR) await canvas.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-routing-narrow-dark.png` })
      await page.setViewportSize({ width: 1920, height: 1080 })
      await transfer.press('Enter')
      await conditions.getByRole('button', { name: '展开这段节点', exact: true }).click()
      await expect(conditions).toBeHidden()
      await expect(canvas).toHaveAttribute('data-view-mode', 'all')
      await expect(transfer).toHaveAttribute('data-wire-kind', 'main')
      await expect(link('登记余料退仓 → 余料退仓记录')).toHaveAttribute('data-wire-kind', 'dataAssociation')
      await expect(link('余料退仓记录 → 确认余料入库')).toHaveAttribute('data-wire-kind', 'dataAssociation')
      const expandedSvg = (await exportImage('SVG')).toString()
      const exportedRelations = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        return [...doc.querySelectorAll('[data-export-edge]')].map((edge) =>
          [edge.querySelector('title').textContent, edge.getAttribute('data-export-edge')])
      }, expandedSvg)
      for (const [relation, kind] of [
        ['登记余料退仓 → 确认余料入库', 'main'],
        ['登记余料退仓 → 余料退仓记录', 'dataAssociation'],
        ['余料退仓记录 → 确认余料入库', 'dataAssociation'],
      ]) assert.deepEqual(exportedRelations.filter(([name]) => name === relation), [[relation, kind]])
      assert.deepEqual(writes.get(page), [], '浏览和适应全图只改变本地视图')
    },
  }
}

function createFlowExplorerDenseFitScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-dense-fit',
    path: '/__dev/flow-explorer?chain=all',
    viewport: { width: 1920, height: 874 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      await startNoWriteAudit(page, writes)
      await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) =>
        route.request().method() === 'GET'
          ? route.fulfill({ json: { status: 'missing', report: null } })
          : route.continue())
    },
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
      const fit = editor.getByRole('button', { name: '适应画布全图', exact: true })
      const width = editor.getByRole('button', { name: '适配画布宽度', exact: true })
      const surface = canvas.locator('.erp-chain-design__surface')
      const sectionLinks = canvas.getByRole('button', { name: /^查看单链：/u })
      const measure = () => surface.evaluate((element) => {
        const scale = new DOMMatrix(getComputedStyle(element).transform).a
        const area = element.closest('.erp-chain-design__viewport').getBoundingClientRect()
        const frames = [...element.querySelectorAll('[data-chain-section]')].map((frame) => frame.getBoundingClientRect())
        const cards = [...element.querySelectorAll('[data-design-node]')].map((card) => card.getBoundingClientRect())
        const routes = [...element.querySelectorAll('[data-design-edge]')].map((edge) => edge.getBoundingClientRect())
        const names = [...element.querySelectorAll('[data-chain-section-trigger] strong')].map((name) => {
          const title = name.parentElement.getBoundingClientRect()
          return {
            pixels: parseFloat(getComputedStyle(name).fontSize) * scale,
            chain: name.closest('[data-chain-section]').dataset.chainSection,
            full: name.scrollWidth <= name.clientWidth + 1,
            clear: cards.every((card) => title.right <= card.left || title.left >= card.right || title.bottom <= card.top || title.top >= card.bottom),
          }
        })
        const visible = (selector) => [...element.querySelectorAll(selector)]
          .filter((node) => getComputedStyle(node).visibility === 'visible' && getComputedStyle(node).display !== 'none').length
        return {
          scale,
          transform: element.style.transform,
          detail: element.dataset.edgeLabelDetail,
          nodes: element.querySelectorAll('[data-design-node]').length,
          routes: routes.length,
          labels: visible('[data-readable-label]'),
          leaders: visible('.erp-chain-design__outlet-leader'),
          frames: frames.length,
          names,
          inView: [...frames, ...cards, ...routes].every((box) => box.left >= area.left - 1 && box.right <= area.right + 1 && box.top >= area.top - 1 && box.bottom <= area.bottom + 1),
          widthUse: (Math.max(...frames.map((frame) => frame.right)) - Math.min(...frames.map((frame) => frame.left))) / area.width,
        }
      })
      await expect(canvas.locator('[data-design-node]')).toHaveCount(11)
      await chooseGranularity(editor, '节点明细')
      await chooseLayout(editor, '业务泳道')
      const financePaymentPrefix = 'process:finance_payment_and_reversal:finance_payment_approval/approval_post:'
      const paymentRoute = (from, to) => canvas.locator(`[data-edge-from="${financePaymentPrefix}${from}"][data-edge-to="${financePaymentPrefix}${to}"]`)
      const assertPaymentRoutes = async () => {
        const approved = paymentRoute('approve_finance_payment', 'finance_payment_execution')
        const executed = paymentRoute('finance_payment_execution', 'post_finance_payment')
        await expect(approved).toHaveCount(1)
        await expect(executed).toHaveCount(1)
        await expect(approved).toHaveAccessibleName('查看连线：批准收付款 → 收付款执行')
        await expect(executed).toHaveAccessibleName('查看连线：收付款执行 → 过账并核销收付款')
        await expect(paymentRoute('approve_finance_payment', 'post_finance_payment')).toHaveCount(0)
      }
      const defaultView = await measure()
      const fullDetails = wholeChain('all', allRelationLayers, 'all', 'lanes')
      assert.equal(defaultView.nodes, fullDetails.nodes.length)
      assert.equal(defaultView.routes, fullDetails.edges.length)
      await assertPaymentRoutes()
      await expect(editor.getByRole('group', { name: '图形显示' }).getByRole('button', { name: '上下游', exact: true })).toHaveCount(0)
      await expect(sectionLinks).toHaveCount(11)
      await chooseDiagramOverview(fit)
      const initial = await measure()
      const complete = wholeChain('all', allRelationLayers, 'all', 'lanes')
      assert.equal(initial.nodes, complete.nodes.length)
      assert.equal(initial.routes, complete.edges.length)
      await assertPaymentRoutes()
      assert.equal(initial.detail, 'structure')
      assert(initial.inView && initial.widthUse > 0.62 && initial.scale > 0.13, JSON.stringify(initial))
      assert(initial.names.every(({ pixels, full, clear }) => Math.abs(pixels - 13) < 0.1 && full && clear), JSON.stringify(initial.names))
      for (let i = 0; i < 4; i++) {
        await fit.click()
        const view = await measure()
        assert.equal(view.transform, initial.transform, '反复适应全图不会缩小已取景的节点与路径')
        assert.equal(view.labels + view.leaders, 0)
      }
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await page.mouse.move(0, 0)
        await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/dense-details-fit.png` })
      }

      await width.click()
      assert((await measure()).scale >= initial.scale)
      await fit.click()
      assert.equal((await measure()).transform, initial.transform)
      const zoom = editor.getByRole('button', { name: '放大画布', exact: true })
      for (let i = 0; i < 9 && (await measure()).detail === 'structure'; i++) await zoom.click()
      const zoomed = await measure()
      assert.equal(zoomed.detail, 'inline')
      assert(zoomed.labels > 0 && zoomed.leaders === 0, JSON.stringify(zoomed))
      await editor.getByRole('button', { name: '重置画布为 100%', exact: true }).click()
      assert.equal((await measure()).detail, 'full')
      await fit.click()
      assert.equal((await measure()).transform, initial.transform)

      const production = sectionLinks.filter({ hasText: '生产执行、成品入库与包装' })
      await production.press('Enter')
      await expect(editor.getByRole('button', { name: '流程范围：生产执行、成品入库与包装', exact: true })).toBeVisible()
      await expect(canvas).toHaveAttribute('data-view-mode', 'all')
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await expect(surface).toHaveAttribute('data-edge-label-detail', 'full')
      await page.goBack()
      await expect(production).toBeFocused()
      assert.equal((await measure()).transform, initial.transform)

      await editor.getByRole('button', { name: '导出当前范围', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('button', { name: '导出 SVG', exact: true }).click(),
      ])
      const svg = await fs.readFile(await download.path(), 'utf8')
      const content = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        const capsules = [...doc.querySelectorAll('[data-export-label] rect')]
        return {
          nodes: doc.querySelectorAll('[data-export-node]').length,
          edges: doc.querySelectorAll('[data-export-edge]').length,
          sections: doc.querySelectorAll('[data-export-chain-section]').length,
          labels: capsules.length,
          registeredHandoffs: doc.querySelectorAll('[data-export-relation]').length,
          returnLabels: [...doc.querySelectorAll('[data-export-label] text')].filter(({ textContent }) => textContent === '按新计划重查').length,
          paymentRoutes: [...doc.querySelectorAll('[data-export-edge] > title')].map(({ textContent }) => textContent)
            .filter((title) => /^(批准收付款|收付款执行) → /u.test(title)).sort(),
          logicalSize: capsules.every((rect) => +rect.getAttribute('height') <= 32 && +rect.getAttribute('stroke-width') <= 1.01),
        }
      }, svg)
      assert.deepEqual(content, {
        nodes: complete.nodes.length,
        edges: complete.edges.length,
        sections: DEV_FLOW_STATE_CATALOG.businessChains.length,
        labels: complete.edges.map(businessChainEdgeLabel).filter(Boolean).length,
        registeredHandoffs: businessChainHandoffView(DEV_FLOW_STATE_CATALOG, library, { chainKey: 'all', scope: 'whole' }, 'all', allRelationLayers).listedHandoffs.length,
        returnLabels: complete.edges.filter((edge) => businessChainEdgeLabel(edge) === '按新计划重查').length,
        logicalSize: true,
        paymentRoutes: ['批准收付款 → 收付款执行', '收付款执行 → 过账并核销收付款'],
      })
      assert.equal((await measure()).transform, initial.transform, '导出不调整当前镜头')
      if (process.env.STYLE_L1_OUTPUT_DIR) await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/dense-details.svg`, svg)

      await editor.locator('[data-diagram-layout-action="toggle"]').click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await fit.click()
      const vertical = await measure()
      assert(vertical.inView && vertical.nodes === complete.nodes.length && vertical.frames === complete.sections.length)
      assert(vertical.names.every(({ clear }) => clear), JSON.stringify(vertical.names))
      await fit.click()
      assert.equal((await measure()).transform, vertical.transform)
      await chooseGranularity(editor, '含异常步骤')
      await expect(canvas).toHaveAttribute('data-view-mode', 'exception')
      assert((await measure()).nodes < complete.nodes.length)
      await page.setViewportSize({ width: 520, height: 900 })
      await fit.click()
      await expect(sectionLinks).toHaveCount(11)
      const narrow = await measure()
      assert(narrow.inView && narrow.detail === 'structure' && narrow.scale > 0.04, JSON.stringify(narrow))
      assert(narrow.names.every(({ pixels }) => Math.abs(pixels - 13) < 0.1))
      await assertNoHorizontalOverflow(page)

      await page.setViewportSize({ width: 1280, height: 720 })
      await chooseChainScope(page, '首款、结算与退款')
      await chooseGranularity(editor, '节点明细')
      await chooseLayout(editor, '业务泳道')
      await fit.click()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(23)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(30)
      const approvalNode = canvas.getByRole('button', { name: '查看节点：收付款审批', exact: true })
      const originalWidth = (await canvas.boundingBox()).width
      const originalCamera = (await measure()).transform
      await approvalNode.click()
      await openSelectedNode(page)
      const approval = editor.getByRole('dialog', { name: '收付款审批', exact: true })
      await expect.poll(() => approvalNode.evaluate((node) => {
        const bounds = node.closest('.erp-chain-design__viewport').getBoundingClientRect()
        const box = node.getBoundingClientRect()
        return box.left >= bounds.left - 1 && box.right <= bounds.right + 1 && box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1
      })).toBe(true)
      await expect(approval.locator('[aria-label="节点办理总览"]')).toContainText('启动时登记的来源单据（收付款单）')
      await expect(approval.locator('[aria-label="节点办理总览"]')).toContainText('老板')
      await expect(fit).toHaveAttribute('aria-pressed', 'true')
      await assertFitCenter(page, '收付款审批分栏', true)
      const splitCamera = (await measure()).transform
      await verifyNodeSlice(approval, '收付款审批')
      await expect(approval.getByRole('link', { name: '在 L2 查阅完整节点契约' })).toBeVisible()
      const paymentState = DEV_FLOW_STATE_CATALOG.flows.find(({ key }) => key === 'fact.finance_payment')
      for (const [decision, target, state, action, successor] of [
        ['通过', '批准收付款', '待审批 → 已批准待入账', 'approve_finance_payment', '收付款执行'],
        ['驳回', '驳回收付款', '待审批 → 已退回', 'reject_finance_payment', '驳回结束'],
      ]) {
        const { guard } = paymentState.transitions.find((transition) => transition.action === action)
        await paymentRoute('finance_payment_approval', decision === '通过' ? 'approve_finance_payment' : 'reject_finance_payment').press('Enter')
        const relation = editor.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(relation).toContainText(target)
        await expect(relation.getByText(state, { exact: true })).toBeVisible()
        await expect(relation.getByRole('region', { name: '登记条件', exact: true })).toContainText(guard)
        await expect(relation.getByRole('region', { name: '后续登记结果', exact: true })).toContainText(successor)
        await expect(paymentRoute('finance_payment_approval', decision === '通过' ? 'approve_finance_payment' : 'reject_finance_payment')).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(async () => (await measure()).transform).toBe(splitCamera)
        await page.goBack()
        await expect(approval).toBeVisible()
      }
      await expect(approvalNode).toHaveAttribute('aria-pressed', 'true')
      assert((await canvas.boundingBox()).width < originalWidth, '侧栏打开后缩小可见区域')
      assert.equal((await measure()).transform, splitCamera, '等宽侧栏之间切换保留取景')

      const focusHere = approval.getByRole('button', { name: '聚焦此处', exact: true })
      await focusHere.click()
      await expect(canvas).toHaveAttribute('data-map-scope', 'local')
      await assertFitCenter(page, '聚焦收付款审批', true)
      const focusView = await measure()
      await approval.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(approvalNode).toBeFocused()
      await assertFitCenter(page, '关闭聚焦侧栏', true)
      const closedFocus = await measure()
      const approvedNode = canvas.getByRole('button', { name: '查看节点：批准收付款', exact: true })
      await approvedNode.press('Enter')
      await openSelectedNode(page)
      const approved = editor.getByRole('dialog', { name: '批准收付款', exact: true })
      await expect(approved).toBeVisible()
      await expect.poll(async () => (await measure()).scale).toBeCloseTo(focusView.scale, 5)
      await approved.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(approvedNode).toBeFocused()
      await expect.poll(async () => (await measure()).transform).toBe(closedFocus.transform)
      await page.goBack()
      await expect(approvalNode).toHaveAttribute('aria-pressed', 'true')
      await expect(focusHere).toBeFocused()
      await expect.poll(async () => (await measure()).transform).toBe(splitCamera)
      await approval.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(approvalNode).toBeFocused()
      await expect.poll(async () => (await canvas.boundingBox()).width).toBe(originalWidth)
      await expect.poll(async () => (await measure()).transform).toBe(originalCamera)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(30)

      const postingNode = canvas.getByRole('button', { name: '查看节点：过账并核销收付款', exact: true })
      const nodeDialog = (name) => editor.getByRole('dialog', { name, exact: true })
      const localPath = (dialog) => dialog.getByRole('region', { name: '输入、办理与结果', exact: true })
      const posting = nodeDialog('过账并核销收付款')
      await postingNode.click()
      await openSelectedNode(page)
      await expect(posting).toContainText('财务办理任务后由系统处理')
      await expect(posting).toContainText('已批准待入账')
      const postingGuard = paymentState.transitions.find(({ action }) => action === 'post_finance_payment').guard
      await expect(posting).toContainText(postingGuard)
      const postingPath = localPath(posting)
      await expect(postingPath).toHaveAttribute('data-flow-edge-count', '6')
      const originalUrl = page.url()
      for (const name of ['收付款执行', '收付款单', '收付款审批完成', '冲正收付款']) {
        await postingPath.getByRole('button', { name, exact: true }).click()
        await expect(posting).toBeVisible()
        await expect(page).toHaveURL(originalUrl)
        await expect(postingPath.locator('[data-graph-node][aria-pressed=true]')).toHaveAttribute('aria-label', '过账并核销收付款')
        await expect.poll(async () => (await measure()).transform).toBe(splitCamera)
      }
      await expect(postingPath.locator('path[data-graph-wire][data-from$=":post_finance_payment"]')).toHaveCount(5)
      await expect(postingPath.locator('path[data-graph-wire][data-to$=":post_finance_payment"]')).toHaveCount(1)
      await posting.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(postingNode).toBeFocused()
      await expect.poll(async () => (await measure()).transform).toBe(originalCamera)

      await page.setViewportSize({ width: 520, height: 900 })
      await postingNode.press('Enter')
      await openSelectedNode(page)
      await expect(localPath(posting).locator('path[data-graph-wire][data-from$=":post_finance_payment"]')).toHaveCount(5)
      await assertNoHorizontalOverflow(page)
      await posting.press('Escape')
      await expect(posting).toBeHidden()
      await expect(postingNode).toBeFocused()
      await approvalNode.press('Enter')
      await openSelectedNode(page)
      await expect(approval).toBeVisible()
      await expect(localPath(approval).getByRole('button', { name: '驳回收付款', exact: true })).toBeVisible()
      await approval.press('Escape')
      await expect(approval).toBeHidden()
      await expect(approvalNode).toBeFocused()
      await assertNoHorizontalOverflow(page)

      await chooseChainScope(page, '销售受理到生产准备')
      await chooseGranularity(editor, '节点明细')
      await canvas.getByRole('button', { name: '查看节点：有效 BOM 版本', exact: true }).press('Enter')
      await openSelectedNode(page)
      const requiredBOM = localPath(nodeDialog('有效 BOM 版本'))
      await expect(requiredBOM).toContainText('引用此对象')
      await requiredBOM.getByRole('button', { name: '完成订单工程资料', exact: true }).click()
      await expect(nodeDialog('有效 BOM 版本')).toBeVisible()
      assert.deepEqual(writes.get(page), [], '取景、缩放与展开图仅改变本地阅读视图')
    },
  }
}

function createFlowExplorerOverviewLanesScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-overview-lanes-desktop',
    path: '/__dev/flow-explorer?chain=all',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
      const nodePositions = () => canvas.locator('[data-design-node]').evaluateAll((nodes) => nodes.map((node) => ({ id: node.dataset.designNode, x: node.style.left, y: node.style.top })))
      const click = (name) => editor.getByRole('button', { name, exact: true }).click()
      const switchLayout = editor.locator('.erp-chain-design__canvas-actions [data-diagram-layout-action="toggle"]')
      const fitAll = editor.getByRole('button', { name: '适应画布全图', exact: true })
      const controls = editor.getByRole('group', { name: '画布视图操作', exact: true })
      const edgePaths = () => canvas.locator('[data-design-edge] .erp-chain-design__edge').evaluateAll((paths) => paths.map((path) => path.getAttribute('d')))
      await page.setViewportSize({ width: 1280, height: 720 })
      await click('查看明细：采购拒收处置')
      const currentView = () => canvas.evaluate((el) => [
        el.clientWidth, el.scrollLeft, el.scrollTop, el.querySelector('.erp-chain-design__surface').style.transform,
      ])
      const originalView = await currentView()
      await click('查看节点：创建采购拒收处置')
      assert.deepEqual(await currentView(), originalView, '选中只追线，画布宽度和取景不变')
      await openSelectedNode(page)
      const nodeDetails = editor.getByRole('dialog', { name: '创建采购拒收处置', exact: true })
      const currentURL = page.url()
      const path = nodeDetails.getByRole('region', { name: '输入、办理与结果', exact: true })
      await path.getByRole('button', { name: '确认补换来料实点', exact: true }).click()
      await expect(path.locator('[data-graph-node][aria-pressed="true"]')).toHaveAttribute('aria-label', '创建采购拒收处置')
      await expect(nodeDetails.getByRole('button', { name: '查看该节点资料' })).toHaveCount(0)
      await expect(page).toHaveURL(currentURL)
      await click('关闭画布说明')
      await expect.poll(currentView).toEqual(originalView)
      await expect(canvas.getByRole('button', { name: '查看节点：创建采购拒收处置' })).toHaveAttribute('aria-pressed', 'true')
      await openSelectedNode(page)
      const fixedActions = nodeDetails.locator('.erp-chain-design__card-actions')
      await expect(fixedActions.getByRole('button', { name: '聚焦此处' })).toBeInViewport({ ratio: 1 })
      await click('显示直接下游')
      await page.goBack()
      await editor.getByLabel('业务地图关系', { exact: true }).getByText(/^全部跨链关系/u).click()
      const visibleOverview = () => canvas.evaluate((area) => {
        const bounds = area.getBoundingClientRect()
        const contains = ({ left, right, top, bottom }) =>
          left >= bounds.left && top >= bounds.top && right <= bounds.right && bottom <= bounds.bottom
        const visible = (selector) => [...area.querySelectorAll(selector)].filter((element) =>
          getComputedStyle(element).visibility === 'visible' && contains(element.getBoundingClientRect())).length
        const marker = area.querySelector('[data-design-arrow]')
        const arrowBox = marker.querySelector('path').getBBox()
        const { width, height } = marker.viewBox.baseVal
        const markerScale = Math.min(marker.markerWidth.baseVal.value / width, marker.markerHeight.baseVal.value / height)
        const xOffsets = [arrowBox.x, arrowBox.x + arrowBox.width].map((x) => (x - marker.refX.baseVal.value) * markerScale)
        const yOffsets = [arrowBox.y, arrowBox.y + arrowBox.height].map((y) => (y - marker.refY.baseVal.value) * markerScale)
        const arrows = [...area.querySelectorAll('[data-design-edge] > path[marker-end]')].filter((path) => {
          const length = path.getTotalLength()
          const end = path.getPointAtLength(length)
          const before = path.getPointAtLength(Math.max(0, length - 1))
          const angle = Math.atan2(end.y - before.y, end.x - before.x)
          const stroke = Number.parseFloat(getComputedStyle(path).strokeWidth)
          const matrix = path.getScreenCTM()
          return xOffsets.every((x) => yOffsets.every((y) => {
            const point = new DOMPoint(end.x + stroke * (x * Math.cos(angle) - y * Math.sin(angle)),
              end.y + stroke * (x * Math.sin(angle) + y * Math.cos(angle))).matrixTransform(matrix)
            return contains({ left: point.x, right: point.x, top: point.y, bottom: point.y })
          }))
        }).length
        return { cards: visible('[data-design-node^="map:"]'), labels: visible('[data-readable-label]'), arrows }
      })
      await chooseDiagramOverview(fitAll)
      for (const width of [1280, 640]) {
        if (width !== 1280) await page.setViewportSize({ width, height: 720 })
        await expect.poll(visibleOverview, { message: `${width}px 主动总览适配全部关系内容` }).toEqual({ cards: 11, labels: 18, arrows: 18 })
        await assertNoHorizontalOverflow(page)
        console.info(`[workbench-camera] ${width}x720 ${JSON.stringify(await visibleOverview())}`)
        if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/all-relations-fit-${width}.png` })
      }
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(18)
      await chooseDiagramOverview(fitAll)
      await editor.getByLabel('业务地图关系', { exact: true }).getByText('主业务流', { exact: true }).click()
      await page.setViewportSize({ width: 1920, height: 1080 })
      await assertOverviewNeighbors(page, editor, assert, assertNoHorizontalOverflow)
      const mapPositions = await nodePositions()
      const mapEdges = await edgePaths()
      await verifyDiagramControlTooltips(page, controls, '切换为纵向布局', { exportOptions: true })
      await switchLayout.press('Enter')
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(switchLayout).toBeFocused()
      await expectDiagramControlTooltip(controls, '切换为横向布局')
      await chooseDiagramOverview(fitAll)
      const verticalMap = await nodePositions()
      const position = (items, id) => items.find((node) => node.id === `map:${id}`)
      assert(parseFloat(position(mapPositions, 'sales_to_production').y) < parseFloat(position(mapPositions, 'purchase_to_inventory').y))
      assert(parseFloat(position(verticalMap, 'sales_to_production').x) < parseFloat(position(verticalMap, 'purchase_to_inventory').x))
      assert.deepEqual(verticalMap.map((node) => node.id), mapPositions.map((node) => node.id), '方向切换保留全部链路卡片')
      const verticalEdges = await edgePaths()
      assert.equal(verticalEdges.length, mapEdges.length)
      assert.notDeepEqual(verticalEdges, mapEdges, '连线跟随节点重新定位')
      await switchLayout.click()
      await expect(canvas).toHaveAttribute('data-direction', 'LR')
      assert.deepEqual(await nodePositions(), mapPositions, '切回横向恢复原坐标')
      await click('查看明细：销售受理到生产准备')
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备' })).toBeVisible()
      await chooseLayout(editor, '业务泳道')
      await chooseGranularity(editor, '含异常步骤')
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await expect(editor.getByRole('button', { name: '上下游', exact: true })).toHaveCount(0)
      await expect(switchLayout).toBeEnabled()
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      const mainlinePositions = await nodePositions()
      const savedMap = () => page.evaluate((key) => {
        const { nodes, edges, map } = JSON.parse(sessionStorage.getItem(key))
        return { nodes, edges, map }
      }, readingKey)
      const beforeDisplay = await savedMap()
      const grain = grainControl(editor)
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('含异常步骤')
      await chooseGranularity(editor, '节点明细')
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('节点明细')
      assert((await nodePositions()).length > mainlinePositions.length, '细档显示已载入的单据和记录')
      const rejectedEnds = canvas.locator('[data-design-node$=":sales_order_rejected_end"]')
      await expect(rejectedEnds).toHaveCount(1)
      const laneGaps = () => canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => {
        const boxes = lanes.map((lane) => lane.getBoundingClientRect()).sort((a, b) => a.top - b.top)
        return boxes.slice(1).map((box, index) => box.top - boxes[index].bottom)
      })
      const gaps = await laneGaps()
      assert.equal(gaps.length, 5)
      assert(gaps.every((gap) => gap > 0 && Math.abs(gap - gaps[0]) < 1), `包含异常的六条泳道间距应一致，实际为 ${gaps.join(', ')}`)
      const legend = editor.getByRole('complementary', { name: '画布图例' })
      const branches = legend.locator('button[data-path-meaning="exception"]')
      await expect(legend.locator('[data-icon="eye"], [data-icon="eye-invisible"]')).toHaveCount(0)
      await expect(legend.locator('[data-line-kind] > i')).toHaveCount(3)
      const keys = legend.locator('[data-current-legend] button[aria-pressed]')
      await expect(keys.locator(':scope > i:first-child')).toHaveCount(await keys.count())
      await expect(keys.locator(':scope > b:last-child')).toHaveCount(await keys.count())
      await expect(legend.locator('.erp-connections__other')).toHaveCount(0)
      await expect(editor.getByRole('button', { name: '突出分支与回接' })).toHaveCount(0)
      await expect(legend.getByRole('checkbox')).toHaveCount(0)
      await expect(branches).toBeVisible()
      await expect(rejectedEnds).toHaveCount(1)
      const expandedPositions = await nodePositions()
      const geometry = async () => ({
        nodes: await nodePositions(),
        paths: await edgePaths(),
        transform: await canvas.locator('.erp-chain-design__surface').evaluate((node) => node.style.transform),
        layers: await canvas.getAttribute('data-reading-layers'),
      })
      const expanded = await geometry()
      const highlight = branches
      await highlight.click()
      await expect(highlight).toHaveAttribute('aria-pressed', 'true')
      await expect(canvas.locator('[data-design-edge][data-path-kind="exception"][data-branch-emphasis]').first()).toBeVisible()
      assert.deepEqual(await geometry(), expanded, '点关系名称只高亮，不变更显示范围')
      await highlight.press('Escape')
      await expect(highlight).toHaveAttribute('aria-pressed', 'false')
      await branches.press('Enter')
      await expect(branches).toHaveAttribute('aria-pressed', 'true')
      await expect(canvas.locator('[data-design-edge="exception"][data-branch-emphasis]')).toHaveCount(2)
      await expect(canvas.locator('[data-branch-endpoint]')).toHaveCount(3)
      await expect(canvas.locator('[data-design-edge="known"][data-muted]').first()).toHaveCSS('opacity', '0.35')
      await expect(canvas.locator('[data-design-node][data-dimmed]').first()).toHaveCSS('opacity', '0.53')
      assert.deepEqual(await geometry(), expanded, '突出分支不重排或重置取景')
      await branches.press('Space')
      await expect(branches).toHaveAttribute('aria-pressed', 'false')
      await expect(canvas.locator('[data-branch-emphasis], [data-branch-endpoint], [data-muted], [data-dimmed]')).toHaveCount(0)
      assert.deepEqual(await geometry(), expanded, '再次点击恢复原图')
      const approval = canvas.getByRole('button', { name: '查看节点：订单审批', exact: true })
      await expect(approval).toHaveCount(1)
      const rejection = canvas.locator('[data-design-edge="exception"][data-edge-to$=":sales_order_rejected_end"]')
      await expect(rejection).toHaveCount(1)
      await approval.click()
      await openSelectedNode(page)
      const details = editor.getByRole('dialog', { name: '订单审批', exact: true })
      const direct = canvas.locator('[data-edge-from$=":activate_sales_order"][data-edge-to$=":order_review"]')
      const engineering = canvas.locator('[data-edge-from$=":activate_sales_order"][data-edge-to$=":engineering_data"]')
      await expect(editor.locator('[data-picker="sales-variant"]')).toHaveCount(0)
      for (const label of ['销售订单受理（审批 + PMC）', '销售订单受理（审批 + 工程 + PMC）']) {
        const variant = details.getByRole('region', { name: label, exact: true })
        await chooseNodeObject(details, '所属流程', label)
        await verifyNodeRelations(variant, label)
        await expect(variant.getByRole('region', { name: '任务与单据关系图', exact: true })).toBeVisible()
        await expect(approval).toHaveAttribute('aria-pressed', 'true')
        await expect(direct).toHaveCount(1)
        await expect(engineering).toHaveCount(1)
        await click('关闭画布说明')
        await expect(approval).toBeFocused()
        assert.deepEqual(await nodePositions(), expandedPositions, '查看流程详情保留共同步骤和两条路径')
        if (label === '销售订单受理（审批 + PMC）') await openSelectedNode(page)
      }
      await page.reload()
      await expect(approval).toHaveCount(1)
      await expect(direct).toHaveCount(1)
      await expect(engineering).toHaveCount(1)
      await chooseGranularity(editor, '含异常步骤')
      await chooseGranularity(editor, '节点明细')
      await editor.getByRole('button', { name: '隐藏图例', exact: true }).click()
      await editor.getByRole('button', { name: '显示图例', exact: true }).click()
      await expect(branches).toBeVisible()
      assert.deepEqual(await savedMap(), beforeDisplay, '切换颗粒度保留范围、节点、坐标和关系')
      await chooseLayout(editor, '阶段排布')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      await chooseLayout(editor, '业务泳道')
      await chooseGranularity(editor, '链路概览')
      const trigger = layoutTrigger(editor)
      await expect(trigger).toHaveCount(0)
      await expect(canvas.locator('[data-design-node]')).toHaveCount(1)
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      const salesNeighbors = canvas.getByRole('button', { name: '查看上下游（2）：销售受理到生产准备', exact: true })
      await salesNeighbors.click()
      const scopedNeighbors = canvas.getByRole('region', { name: '销售受理到生产准备的上下游', exact: true })
      const downstream = scopedNeighbors.getByRole('region', { name: '下游', exact: true })
      await expect(downstream.getByRole('button')).toHaveCount(2)
      await assertFitCenter(page, '销售受理到生产准备的上下游')
      await expect(downstream.getByRole('button', { name: /销售受理到生产准备 → 生产执行、成品入库与包装/u })).toBeVisible()
      const purchaseHandoff = downstream.getByRole('button', { name: /销售受理到生产准备 → 采购下单到入库应付/u })
      await purchaseHandoff.click()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(1)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(0)
        await expect(scopedNeighbors.locator('[data-neighbor-selection]')).toContainText('采购下单到入库应付')
        await expect(scopedNeighbors.locator('[data-neighbor-selection] button')).toHaveCount(0)
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备', exact: true })).toBeVisible()
      await expect(canvas).toHaveAttribute('data-view-mode', 'overview')
      await expect(purchaseHandoff).toHaveAttribute('aria-pressed', 'true')
        await purchaseHandoff.press('Escape')
      await expect(scopedNeighbors).toBeHidden()
      await expect(salesNeighbors).toBeFocused()
      await click('查看步骤：销售受理到生产准备')
      await expect(canvas).toHaveAttribute('data-view-mode', 'exception')
      await trigger.press('Enter')
      const panel = page.getByRole('dialog', { name: '布局', exact: true })
      await expect(panel.getByRole('radio', { name: '业务泳道' })).toBeChecked()
      await panel.getByRole('radio', { name: '业务泳道' }).press('Escape')
      await expect(trigger).toBeFocused()
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      const stepPositions = await nodePositions()
      for (const previous of mainlinePositions) assert.deepEqual(stepPositions.find((node) => node.id === previous.id), previous, '从卡片进入业务步骤时沿用原位置')
      const assertSingleChainFit = async () => {
        await expect(canvas.locator('[data-design-node^="map:"]')).toHaveCount(0)
        await expect.poll(() => canvas.evaluate((area) => {
          const viewport = area.getBoundingClientRect()
          const boxes = [...area.querySelectorAll('.erp-chain-design__lane,[data-design-node],[data-design-edge]')].map((el) => el.getBoundingClientRect())
          const top = Math.min(...boxes.map((box) => box.top))
          return top >= viewport.top - 1 &&
            boxes.every((box) => box.left >= viewport.left - 1 && box.right <= viewport.right + 1 && box.bottom <= viewport.bottom + 1)
        }), { message: '适应全图包含当前步骤、泳道和连线' }).toBe(true)
      }
      await click('适应画布全图')
      await assertSingleChainFit()
      await click('适配画布宽度')
      await expect.poll(() => canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => {
        const boxes = lanes.map((lane) => lane.getBoundingClientRect()).sort((a, b) => a.top - b.top)
        return boxes.every((box, index) => box.width > 0 && box.height > 0 && (!index || boxes[index - 1].bottom <= box.top))
      }), { message: '单链的领域泳道具有独立且不重叠的可见分区' }).toBe(true)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/swimlane-from-overview.png` })
      await chooseLayout(editor, '阶段排布')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      await click('查看节点：完成订单工程资料')
      await openSelectedNode(page)
      const readDraft = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), readingKey)
      const beforeDirection = await readDraft()
      const stagePositions = await nodePositions()
      await switchLayout.click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(editor.locator('.erp-chain-design__card')).toContainText('完成订单工程资料')
      await assertReadingView(fitAll)
      assert.notDeepEqual(await nodePositions(), stagePositions, '阶段排布按新方向展示节点')
      const afterDirection = await readDraft()
      assert.deepEqual(afterDirection.map, beforeDirection.map, '切换方向保留范围和展开状态')
      assert.deepEqual(afterDirection.nodes, beforeDirection.nodes, '切换方向保留保存的节点坐标')
      assert.deepEqual(afterDirection.edges, beforeDirection.edges, '切换方向保留原有连线')
      await click('关闭画布说明')
      await page.reload()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await switchLayout.click()
      await chooseLayout(editor, '业务泳道')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      const rearrangedSteps = await nodePositions()
      await chooseGranularity(editor, '链路概览')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      await expect(canvas.locator('[data-design-node]:not([data-design-node^="map:"])')).toHaveCount(0)
      await expect(canvas.locator('[data-design-node^="map:"]')).toHaveCount(1)
      await click('查看步骤：销售受理到生产准备')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      assert.deepEqual(await nodePositions(), rearrangedSteps, '概览与步骤往返保留泳道内的步骤坐标')
      await page.addInitScript((key) => {
        const saved = JSON.parse(sessionStorage.getItem(key))
        if (!saved) return
        saved.map.summaries.find((item) => item.id === saved.map.chainKey).y = -800
        saved.presentation.viewport = { mode: 'manual', scale: 1, x: 80, y: 350 }
        sessionStorage.setItem(key, JSON.stringify(saved))
      }, readingKey)
      await page.reload()
      await expect(canvas).toHaveAttribute('data-view-mode', 'exception')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      await assertSingleChainFit()
      assert.deepEqual(await nodePositions(), rearrangedSteps, '刷新恢复泳道布局与步骤坐标')
      await chooseGranularity(editor, '含异常步骤')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      await assertNoHorizontalOverflow(page)
      await chooseChainScope(page, '业务全流程地图')
      await chooseGranularity(editor, '含异常步骤')
      await click('重置画布为 100%')
      const balances = canvas.locator('[data-design-edge]').filter({
        has: page.locator('desc', { hasText: /^撤销抵扣恢复可用余额$/u }),
      })
      const trackCenters = await balances.evaluateAll((relations) => relations.flatMap((relation) => {
        const tag = relation.querySelector('.erp-chain-design__edge-label')
        const label = tag.getBoundingClientRect()
        if (!label.width) return []
        const path = relation.querySelector('.erp-chain-design__edge-hit')
        const leader = relation.querySelector('.erp-chain-design__outlet-leader')
        const point = tag.dataset.labelPlacement === 'inline'
          ? new DOMPoint(label.x + label.width / 2, label.y + label.height / 2).matrixTransform(path.getScreenCTM().inverse())
          : new DOMPoint(leader.x1.baseVal.value, leader.y1.baseVal.value)
        return [{ onOwnLine: path.isPointInStroke(point), y: point.y }]
      }))
      assert(trackCenters.length >= 2 && trackCenters.every(({ onOwnLine }) => onOwnLine), '每条余额说明均落在自己的可点击连线上')
      assert.equal(new Set(trackCenters.map(({ y }) => Math.round(y))).size, trackCenters.length, '密集财务回线分别占用可辨识的横线')
      await chooseGranularity(editor, '节点明细')
      for (const zoom of ['适配画布宽度', '重置画布为 100%']) {
        for (const documentName of ['采购退货', '采购入库调整']) {
          await click(zoom)
          const reversal = `冲正${documentName}`
          const short = canvas.getByRole('button', { name: `查看连线：${documentName} → ${reversal}`, exact: true })
          const back = canvas.getByRole('button', { name: `查看连线：${reversal} → 已过账采购入库`, exact: true })
          await expect(short.locator('text[data-route]')).toHaveText('正式冲正恢复原影响')
          await expect(short.locator('[data-readable-label]')).toHaveAttribute('data-label-placement', /^(?:inline|callout)$/u)
          await expect(short.locator('.erp-chain-design__edge')).toHaveAttribute('marker-end', /url/u)
          if (zoom === '重置画布为 100%') {
            await expect(short.locator('text[data-route]')).toBeVisible()
            await expect(back.locator('text[data-route]')).toBeVisible()
          } else {
            await expect(back.locator('text[data-route]')).toBeAttached()
          }
          assert(await back.locator('text[data-route]').evaluate((label) => {
            const box = label.getBoundingClientRect()
            const surface = label.closest('.erp-chain-design__surface')
            return [...surface.querySelectorAll('[data-design-node], .erp-chain-design__port')].every((element) => {
              const node = element.getBoundingClientRect()
              return box.right <= node.left || box.left >= node.right || box.bottom <= node.top || box.top >= node.bottom
            })
          }), `${documentName}的回线说明避开所有节点和连接圆点`)
          await short.focus()
          await expect(editor.locator('.erp-chain-design__canvas-status')).toContainText('正式冲正恢复原影响')
          await short.press('Enter')
          await expect(editor.getByRole('dialog', { name: '接入条件' })).toContainText('正式冲正恢复原影响')
          await click('关闭画布说明')
        }
      }
      await page.setViewportSize({ width: 1280, height: 720 })
      await chooseChainScope(page, '生产异常决策与执行')
      await chooseGranularity(editor, '含异常步骤')
      await click('查看节点：生产异常决策审批')
      await openSelectedNode(page)
      const approvalDetails = editor.getByRole('dialog', { name: '生产异常决策审批', exact: true })
      await expect(approvalDetails.getByRole('button', { name: '聚焦此处', exact: true })).toBeInViewport({ ratio: 1 })
      await click('放大画布')
      await expect(fitAll).toHaveAttribute('aria-pressed', 'false')
      await fitAll.click()
      await expect(approvalDetails).toBeVisible()
      await expectCanvasFits(editor)
      await assertFitCenter(page, '打开审批侧栏后适应全图')
      await click('关闭画布说明')
      await expectCanvasFits(editor)
      await assertFitCenter(page, '收起审批侧栏后适应全图')
      assert.deepEqual(writes.get(page), [], '布局切换和规则查阅不调用业务写入口')
    },
  }
}

function createFlowExplorerReadingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-reading-desktop',
    path: '/__dev/flow-explorer?chain=all',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
      const card = editor.locator('.erp-chain-design__card')
      const surface = editor.locator('.erp-chain-design__surface')
      const camera = () => canvas.evaluate((area) => ({
        transform: area.querySelector('.erp-chain-design__surface').style.transform,
        left: area.scrollLeft,
        top: area.scrollTop,
      }))
      const nodePositions = () => editor.locator('[data-design-node]').evaluateAll((nodes) => nodes.map((node) => ({ id: node.dataset.designNode, x: node.style.left, y: node.style.top })))
      const click = (name) => editor.getByRole('button', { name, exact: true }).click()
      const search = editor.getByRole('textbox', { name: '搜索链路或业务节点', exact: true })
      const crossChain = editor.getByRole('button', { name: '跨链关系', exact: true })
      const crossChainEdges = canvas.locator('[data-design-edge][data-relation-kind]')
      const assertFullMapCanvas = async () => {
        await expect(editor.getByText(/^全图上下游/u)).toHaveCount(0)
        await expect.poll(() => canvas.evaluate((viewport) => {
          const area = viewport.closest('.erp-chain-design__canvas-area')
          return Math.abs(area.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom)
        }), { message: '全图明细的画布占满底部空间' }).toBeLessThanOrEqual(1)
      }
      await expect(editor.locator('[data-design-node^="map:"]')).toHaveCount(11)
      const grain = grainControl(editor)
      const assertGrainCards = async () => {
        for (const [name, description] of [
          ['链路概览', '每条链路一张卡'],
          ['主干步骤', '只看主干办理和必要交接'],
          ['含异常步骤', '加看驳回、纠正、回接和终止'],
          ['节点明细', '进一步显示单据、记录和结果'],
        ]) {
          const radio = grain.getByRole('radio', { name, exact: true })
          await expect(radio).toHaveAccessibleDescription(description)
          const card = radio.locator('xpath=ancestor::label[1]')
          await expect(card).toHaveAttribute('title', description)
          assert((await card.boundingBox()).height <= 44, '分段选择保持单行，解释通过悬停或辅助技术查阅')
        }
      }
      await assertGrainCards()
      await expect(grain.getByRole('radio')).toHaveCount(4)
      await chooseGranularity(editor, '主干步骤')
      const trunkCount = await canvas.locator('[data-design-node]').count()
      await expect(canvas.locator('[data-chain-section]')).toHaveCount(11)
      await expect(canvas.locator('[data-design-node$=":reject_purchase_order"]')).toHaveCount(0)
      await chooseGranularity(editor, '链路概览')
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await grain.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/granularity-cards.png` })
      }
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('链路概览')
      await chooseGranularity(editor, '含异常步骤')
      await assertFullMapCanvas()
      const fullStepCount = await canvas.locator('[data-design-node]').count()
      assert(fullStepCount > trunkCount)
      await expect(canvas.locator('[data-design-node$=":reject_purchase_order"]')).toHaveCount(1)
      const sections = canvas.locator('[data-chain-section]')
      const stepSections = await sections.evaluateAll((items) => items.map((item) => item.dataset.chainSection))
      assert(stepSections.includes('sales_to_production') && stepSections.includes('purchase_to_inventory'))
      await expect(editor.locator('[data-picker="sales-variant"]')).toHaveCount(0)
      await expect(canvas.locator('[data-design-node$=":order_approval"]')).toHaveCount(1)
      await chooseGranularity(editor, '节点明细')
      await chooseLayout(editor, '业务泳道')
      assert(await canvas.locator('[data-design-node]').count() > fullStepCount, '全流程细档补充各链单据与结果')
      await expect(canvas.locator('[data-design-node$=":purchase_order_approval"]')).toHaveCount(1)
      await expect(canvas.locator('[data-design-node$=":order_approval"]')).toHaveCount(1)
      await page.setViewportSize({ width: 1280, height: 900 })
      await assertFullMapCanvas()
      const detailedCount = editor.getByRole('status', { name: '当前探索范围', exact: true })
      await expect(detailedCount).toHaveText(/^\d{3} 个节点$/u)
      await expect.poll(() => detailedCount.evaluate((summary) => {
        const box = summary.getBoundingClientRect()
        const layout = summary.closest('.erp-chain-design__reading-controls').querySelector('[data-picker="layout"]').closest('.erp-choice-popover').getBoundingClientRect()
        return box.top < layout.bottom && box.bottom > layout.top
      }), { message: '1280px 全图节点明细的三位数摘要仍在阅读设置行' }).toBe(true)
      await page.setViewportSize({ width: 1920, height: 1080 })
      await page.reload()
      await canvas.waitFor({ state: 'visible' })
      await expect.poll(() => sections.evaluateAll((items) => items.map((item) => item.dataset.chainSection))).toEqual(stepSections)
      await assertFullMapCanvas()
      const rejectedOrder = canvas.locator('[data-design-node$=":reject_sales_order"]')
      await expect(editor.locator('button[data-picker="relations"]')).toHaveCount(0)
      await expect(rejectedOrder).toHaveCount(1)
      await assertFullMapCanvas()
      const horizontalNodes = await nodePositions()
      const lanes = canvas.locator('.erp-chain-design__lane')
      const edgePaths = () => canvas.locator('[data-design-edge] .erp-chain-design__edge').evaluateAll((edges) => edges.map((edge) => edge.getAttribute('d')))
      const horizontalEdges = await edgePaths()
      await click('切换画布为纵向布局')
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await chooseDiagramOverview(editor.getByRole('button', { name: '适应画布全图' }))
      for (const key of await sections.evaluateAll((items) => items.map((item) => item.dataset.chainSection))) {
        const columns = await lanes.evaluateAll((items, key) => items.filter((item) => item.dataset.laneChain === key).map((item) => item.getBoundingClientRect().toJSON()).sort((a, b) => a.left - b.left), key)
        assert(columns.length && columns.every((column, index) => !index || column.left >= columns[index - 1].right - 0.01), `${key} 纵向泳道按领域分列`)
      }
      const verticalNodes = await nodePositions()
      assert.deepEqual(verticalNodes.map(({ id }) => id), horizontalNodes.map(({ id }) => id))
      assert.notDeepEqual(verticalNodes, horizontalNodes)
      assert.notDeepEqual(await edgePaths(), horizontalEdges)
      await page.reload()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await click('切换画布为横向布局')
      assert.deepEqual(await nodePositions(), horizontalNodes)
      assert.deepEqual(await edgePaths(), horizontalEdges)
      await expect(rejectedOrder).toHaveCount(1)
      await assertFullMapCanvas()
      await chooseGranularity(editor, '链路概览')
      await expect(canvas.locator('[data-design-node^="map:"]')).toHaveCount(11)
      const scopeSummary = editor.getByRole('status', { name: '当前探索范围', exact: true })
      await expect(scopeSummary).toHaveText('11 条链路')
      await expect(crossChain).toHaveCount(0)
      await expect(editor.getByRole('group', { name: '图层', exact: true })).toHaveCount(0)
      await expect(editor.locator('[data-picker="role"]')).toHaveCount(0)
      const legend = editor.getByRole('complementary', { name: '画布图例', exact: true })
      await expect(legend.locator('[data-current-legend] [data-line-kind]')).toHaveCount(1)
      await expect(legend.locator('[data-current-legend] [data-line-kind="main"]')).toBeVisible()
      await expect(legend.getByText('拖线提示', { exact: true })).toHaveCount(0)
      await expect(crossChainEdges).toHaveCount(2)
      await click('查看明细：销售受理到生产准备')
      await expect(editor.getByRole('button', { name: '上下游', exact: true })).toHaveCount(0)
      await page.goBack()
      const scopeTrigger = editor.getByRole('button', { name: '流程范围：业务全流程地图', exact: true })
      const picker = page.getByRole('dialog', { name: '选择流程范围', exact: true })
      await scopeTrigger.press('ArrowDown')
      const selectedScope = picker.getByRole('button', { pressed: true })
      await expect(selectedScope).toBeFocused()
      await expect(selectedScope).toHaveText('业务全流程地图')
      await expect(picker.getByRole('group')).toHaveCount(4)
      await expect(picker.getByRole('group').getByRole('button')).toHaveCount(11)
      assert(await picker.locator('.erp-choice-popover__options').evaluate((list) => list.scrollHeight <= list.clientHeight + 1), '桌面无需滚动即可看到所有范围')
      await selectedScope.press('End')
      const lastScope = picker.getByRole('button', { name: '采购入库的退货、调整与冲正', exact: true })
      await expect(lastScope).toBeFocused()
      await lastScope.press('Escape')
      await expect(picker).toBeHidden()
      await expect(scopeTrigger).toBeFocused()
      await scopeTrigger.click()
      await expect(selectedScope).toBeFocused()
      await selectedScope.press('ArrowRight')
      const salesScope = picker.getByRole('button', { name: '销售受理到生产准备', exact: true })
      await expect(salesScope).toBeFocused()
      await salesScope.press('Enter')
      await expect(picker).toBeHidden()
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备', exact: true })).toBeFocused()
      await expect(crossChain).toHaveCount(0)
      await expect(layoutTrigger(editor)).toBeEnabled()
      await chooseLayout(editor, '业务泳道')
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(1)
      await expect(editor.locator('.erp-chain-design__lane')).toHaveCount(6)
      const laneStyles = await editor.locator('.erp-chain-design__lane').evaluateAll((lanes) => lanes.map((lane) => {
        const style = getComputedStyle(lane)
        return { background: style.backgroundColor, border: style.borderTopColor, borderWidth: parseFloat(style.borderTopWidth), labelColor: getComputedStyle(lane.querySelector('strong')).color }
      }))
      assert.equal(new Set(laneStyles.map((lane) => lane.background)).size, 6, '各领域泳道使用各自底色')
      assert(laneStyles.every((lane) => lane.borderWidth >= 1 && lane.background !== lane.border && lane.labelColor !== lane.background), '底色、边界与标题保持可区分的层次')
      await chooseDiagramOverview(editor.getByRole('button', { name: '适应画布全图', exact: true }))
      await expect(editor.getByRole('button', { name: '重置画布为 100%', exact: true })).toHaveAttribute('aria-pressed', 'false')
      await expect.poll(() => canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => lanes.every((lane) => {
        const area = lane.closest('.erp-chain-design__viewport').getBoundingClientRect()
        const box = lane.getBoundingClientRect()
        return box.left >= area.left && box.right <= area.right + 1 && box.top >= area.top && box.bottom <= area.bottom + 1
      })), { message: '适应全图包含完整泳道标题和边框' }).toBe(true)
      const assertLaneGaps = async () => {
        const gaps = await canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => {
          const scale = lanes[0].getBoundingClientRect().height / lanes[0].offsetHeight
          const boxes = lanes.map((lane) => lane.getBoundingClientRect()).sort((a, b) => a.top - b.top)
          return boxes.slice(1).map((box, i) => (box.top - boxes[i].bottom) / scale)
        })
        assert.equal(gaps.length, 5)
        assert(gaps.every((gap) => Math.abs(gap - 8) < 1), `节点明细的相邻泳道净距应为 8，实际为 ${gaps.join('、')}`)
      }
      await assertLaneGaps()
      const mainlinePositions = await nodePositions()
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/swimlane-mainline.png` })
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/swimlane-styles.json`, JSON.stringify(laneStyles, null, 2))
      }
      await page.setViewportSize({ width: 390, height: 844 })
      await assertGrainCards()
      for (const radio of await grain.getByRole('radio').all()) {
        const box = await radio.locator('xpath=ancestor::label[1]').boundingBox()
        assert(box && box.x >= 0 && box.x + box.width <= 391, '窄屏每档颗粒度均可直接点击')
      }
      await expect(editor.locator('button[data-picker="relations"]')).toHaveCount(0)
      await assertNoHorizontalOverflow(page)
      await page.setViewportSize({ width: 1920, height: 1080 })
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(1)
      await assertLaneGaps()
      assert.deepEqual(await nodePositions(), mainlinePositions, '窄屏保留全部已登记的步骤和分支')
      await search.fill('入库应付')
      await search.press('Enter')
      await editor.getByRole('group', { name: '匹配链路' }).getByRole('button', { name: '采购下单到入库应付', exact: true }).click()
      await expect(editor.getByRole('complementary', { name: '业务节点查找结果' })).toBeHidden()
      await expect(editor.getByRole('button', { name: '上下游关系图', exact: true })).toHaveCount(0)
      await expect(legend.locator('[data-current-legend] [data-line-kind]')).not.toHaveCount(0)
      await expect(legend.locator('[data-current-legend] [data-line-kind="pending"]')).toHaveCount(0)
      await expect(editor.getByRole('button', { name: '上下游', exact: true })).toHaveCount(0)
      await expect(canvas.locator('[data-design-node$=":reject_purchase_order"]')).toHaveCount(1)
      await expect(canvas.locator('[data-path-kind="reference"][data-edge-from$=":approve_purchase_order"]').first()).toBeVisible()
      await expect(canvas.locator('[data-design-node$=":approve_purchase_order"]')).toHaveCount(1)
      await chooseGranularity(editor, '含异常步骤')
      await chooseGranularity(editor, '节点明细')
      const sharedNode = canvas.getByRole('button', { name: '查看节点：合格行待入库', exact: true })
      await expect(sharedNode.locator('.erp-chain-design__node-type')).toContainText('业务记录 · 2 个岗位')
      const inspectionNode = canvas.getByRole('button', { name: '查看节点：IQC 确认本行检验通过', exact: true })
      await expect(inspectionNode.locator('.erp-chain-design__node-type')).toContainText('业务动作 · 品质')
      await expect(canvas.getByRole('button', { name: '查看节点：仓库确认本次合格行入库', exact: true })).toContainText('仓库')
      await sharedNode.click()
      await openSelectedNode(page)
      await expect(card).toContainText('合格行待入库')
      await click('关闭画布说明')
      await chooseGranularity(editor, '含异常步骤')
      const rejectEdge = canvas.locator('[data-design-edge][data-edge-to$=":reject_purchase_order"]')
      await chooseGranularity(editor, '链路概览')
      await expect(rejectEdge).toHaveCount(0)
      await click('查看步骤：采购下单到入库应付')
      await expect(canvas).toHaveAttribute('data-view-mode', 'exception')
      await expect(crossChain).toHaveCount(0)
      await expect(rejectEdge).toHaveCount(1)
      await chooseGranularity(editor, '主干步骤')
      await expect(rejectEdge).toHaveCount(0)
      await click('查看节点：自动建立逐行待检 IQC')
      await openSelectedNode(page)
      const registration = card.getByRole('region', { name: '登记动作：自动建立逐行待检 IQC', exact: true })
      await expect(registration).toContainText('前置状态 · 采购入库 · 草稿')
      await expect(registration).toContainText('结果状态 · 质量检验 · 已提交')
      await registration.getByRole('button', { name: '保留原判定，另建纠正待检', exact: true }).click()
      await expect(canvas).toBeVisible()
      await expect(canvas).toHaveAttribute('data-view-mode', 'exception')
      await expect(canvas.locator('[data-design-node][data-selected]')).toHaveCount(1)
      await expect(card.locator('[data-business-flow]')).toHaveCount(1)
      await expect(card.getByRole('region', { name: '登记动作：保留原判定，另建纠正待检', exact: true })).toBeVisible()
      await click('关闭画布说明')
      await expect(rejectEdge).toHaveCount(1)
      await click('适应画布全图')
      const normalPositions = await nodePositions()
      const readScale = () => surface.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)
      const normalScale = await readScale()
      await click('查看节点：自动建立逐行待检 IQC')
      await openSelectedNode(page)
      await expect(card).toBeVisible()
      await expect(editor.getByRole('button', { name: '适应画布全图', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await assertFitCenter(page, '采购节点分栏自动取景', true)
      const splitScale = await readScale()
      await click('适应画布全图')
      await expect.poll(readScale).toBe(splitScale)
      await expectCanvasFits(editor)
      const selectedPositions = await nodePositions()
      for (const previous of normalPositions) assert.deepEqual(selectedPositions.find((node) => node.id === previous.id), previous, '原位查看不移动原节点')
      const path = card.getByRole('region', { name: '输入、办理与结果', exact: true })
      await expect(path).toHaveAttribute('data-flow-edge-count', '6')
      await verifyNodeSlice(card, '来料检验')
      await expect(card.getByRole('link', { name: '在 L2 查阅完整节点契约' })).toBeVisible()
      await click('关闭画布说明')
      await expect.poll(readScale).toBe(normalScale)
      await click('放大画布')
      await waitForFiniteAnimations(page)
      const beforeFocus = await camera()
      const iqc = canvas.getByRole('button', { name: '查看节点：自动建立逐行待检 IQC', exact: true })
      await iqc.press('Enter')
      await openSelectedNode(page)
      await waitForFiniteAnimations(page)
      assert.deepEqual(await camera(), beforeFocus, '点选节点时保留手动镜头')
      await click('聚焦此处')
      await expect(editor.getByRole('button', { name: '回到整体', exact: true })).toHaveCount(0)
      await page.goBack()
      await click('关闭画布说明')
      await waitForFiniteAnimations(page)
      assert.deepEqual(await camera(), beforeFocus, '聚焦后返回恢复整体镜头与范围')
      await expect(iqc).toBeFocused()
      await expect(canvas.getByRole('button', { name: '查看节点：创建来料纠正检验', exact: true })).toBeVisible()
      // 搜索单据直接定位到明细，关闭资料后焦点回到搜索结果。
      await search.fill('来料检验记录')
      await search.press('Enter')
      await expect(editor.getByRole('complementary', { name: '业务节点查找结果' })).toBeVisible()
      await click('适应画布全图')
      const inspectionRecord = editor.getByRole('button', { name: '查看：来料检验记录', exact: true })
      await inspectionRecord.press('Enter')
      await expect(card).toBeFocused()
      await card.press('Escape')
      await expect(card).toBeHidden()
      await expect(inspectionRecord).toBeFocused()
      await inspectionRecord.press('Enter')
      await expect(canvas).toHaveAttribute('data-view-mode', 'all')
      await click('适应画布全图')
      await expectCanvasFits(editor)
      await expect(card.getByRole('button', { name: '展开此节点', exact: true })).toHaveCount(0)
      await expect(canvas.getByRole('button', { name: '查看节点：来料检验记录', exact: true })).toBeVisible()
      await click('关闭画布说明')
      await click('查看节点：提交采购订单')
      await openSelectedNode(page)
      await verifyNodeSlice(card, '提交采购订单')
      await expect(card.getByRole('region', { name: '五元组契约摘要' })).toBeVisible()
      await expect(card.locator('[data-notation="bpmn"]')).toHaveCount(0)
      await click('关闭画布说明')
      await search.fill('IQC')
      await search.press('Enter')
      await click('查看节点：自动建立逐行待检 IQC')
      await openSelectedNode(page)
      await expect(card.getByText('链路交接', { exact: true })).toHaveCount(0)
      await click('适应画布全图')
      await expectCanvasFits(editor)
      await verifyNodeRelations(card, '任务与单据')
      await card.getByRole('region', { name: '任务与单据关系图', exact: true }).locator('[data-graph-node]').first().click()
      await expect(search).toHaveValue('IQC')
      await expect(card.locator(':scope > header h2')).toHaveText('自动建立逐行待检 IQC')
      await expectCanvasFits(editor)
      await click('关闭画布说明')
      await click('缩小画布')
      await page.reload()
      await expect(editor).toBeVisible()
      await expectCanvasFits(editor)
      await chooseLayout(editor, '业务泳道')
      await click('适应画布全图')
      const readWorking = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), readingKey)
      await chooseChainScope(page, '业务全流程地图')
      await assertOverviewReading(page, editor, assert, assertNoHorizontalOverflow)
      await expect(editor.getByRole('group', { name: '图层', exact: true })).toHaveCount(0)
      await click('查看明细：销售受理到生产准备')
      await expect(canvas).toHaveAttribute('data-view-mode', 'all')
      await chooseGranularity(editor, '含异常步骤')
      await expect(canvas).toHaveAttribute('data-view-mode', 'exception')
      await assertNoHorizontalOverflow(page)
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await chooseLayout(editor, '阶段排布')
      const beforeReload = await readWorking()
      await page.reload()
      await expect(layoutTrigger(editor)).toContainText('阶段排布')
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(1)
      assert.deepEqual(await readWorking(), beforeReload, '刷新恢复本页的流程范围、排布和分支')
      assert.deepEqual(writes.get(page), [], '流程阅读和模拟示例不调用业务写接口')
    },
  }
}

async function assertOverviewNeighbors(page, editor, assert, assertNoHorizontalOverflow) {
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  const camera = () => canvas.locator('.erp-chain-design__surface').evaluate((element) => element.style.transform)
  const readDraft = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), readingKey)
  const bringIntoCanvas = (control) => expect.poll(async () => {
    const [area, box] = await Promise.all([canvas.boundingBox(), control.boundingBox()])
    if (!area || !box) return false
    if (box.y >= area.y + 8 && box.y + box.height <= area.y + area.height - 8) return true
    const dy = box.y + box.height / 2 - (area.y + area.height / 2)
    await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
    await page.mouse.wheel(0, dy)
    return false
  }, { message: `滚动画布可完整看到 ${control}` }).toBe(true)

  const production = '生产执行、成品入库与包装'
  const productionControl = canvas.getByRole('button', { name: `查看上下游（7）：${production}`, exact: true })
  await expect(canvas.locator('[data-overview-band]')).toHaveCount(4)
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  await expect(canvas.locator('[data-design-edge] [data-readable-label]')).toHaveText(['进入生产', '包装完成'])
  await expect(canvas.locator('[data-neighbor-wire]')).toHaveCount(0)
  await expect(productionControl).toBeVisible()
  // The 640px camera can survive until the next ResizeObserver delivery.
  // Capture the restored desktop view before checking the round trip.
  await expect.poll(camera, { message: '宽屏主业务流恢复原始比例后再记录位置' }).toMatch(/scale\(1\)$/u)
  await editor.getByRole('button', { name: '适应画布全图', exact: true }).click()
  await expectCanvasFits(editor)
  const before = await readDraft()
  await waitForFiniteAnimations(page)
  const overviewCamera = await camera()
  await productionControl.press('Enter')
  const panel = canvas.getByRole('region', { name: `${production}的上下游`, exact: true })
  await expect(panel).toBeVisible()
  await expect(productionControl).toHaveAttribute('aria-expanded', 'true')
  await expect(panel.getByRole('region', { name: '上游', exact: true }).getByRole('button')).toHaveCount(4)
  await expect(panel.getByRole('region', { name: '下游', exact: true }).getByRole('button')).toHaveCount(1)
  await expect(panel.locator('[data-overview-relation]')).toHaveCount(7)
  await expect(panel.locator('[data-neighbor-wire]')).toHaveCount(5)
  await expect(panel.locator('[data-neighbor-wire] [data-label-placement="inline"]')).toHaveCount(5)
  assert(await panel.evaluate((element) => {
    const current = element.querySelector('[data-neighbor-current]').getBoundingClientRect()
    const ports = new Map([...element.querySelectorAll('[data-overview-relation]')].map((port) => [port.dataset.overviewRelation, port]))
    return [...element.querySelectorAll('[data-neighbor-wire]')].every((wire) => {
      const port = ports.get(wire.dataset.neighborWire)
      const peer = port.getBoundingClientRect()
      const incoming = port.closest('[data-neighbor-side]').dataset.neighborSide === 'upstream'
      const path = wire.querySelector('.erp-chain-design__edge')
      const matrix = path.getScreenCTM()
      const start = path.getPointAtLength(0).matrixTransform(matrix)
      const end = path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix)
      const source = incoming ? peer : current
      const target = incoming ? current : peer
      const frame = wire.querySelector('.erp-chain-design__edge-label rect')
      return !path.getAttribute('d').includes(' C ') && Math.abs(frame.getBoundingClientRect().height / matrix.a - 28) < 0.2 &&
        Math.abs(frame.rx.baseVal.value - 14) < 0.2 &&
        Math.abs(start.x - source.right) < 2 && Math.abs(end.x - target.left) < 3 &&
        start.y > source.top && start.y < source.bottom && end.y > target.top && end.y < target.bottom &&
        end.x > start.x && path.getAttribute('marker-end')
    })
  }), '普通连线按业务方向连接两侧的链路和中心卡片')
  assert(await panel.evaluate((element) => {
    const band = element.parentElement.querySelector('[data-overview-band="primary"]').getBoundingClientRect()
    return element.getBoundingClientRect().top > band.bottom
  }), '上下游面板在当前业务分组下展开')
  const details = panel.locator('[data-neighbor-selection]')
  const supply = panel.getByRole('button', { name: /合格材料供应生产/u })
  await bringIntoCanvas(supply)
  const supplyWire = panel.locator(`[data-neighbor-wire="${await supply.getAttribute('data-overview-relation')}"]`)
  await supplyWire.locator('.erp-chain-design__edge-label').click()
  await expect(supply).toHaveAttribute('aria-pressed', 'true')
  await expect(details).toContainText('合格材料供应生产')
  const exceptionTrack = panel.getByRole('region', { name: '生产异常决策与执行的异常与回接', exact: true })
  await expect(exceptionTrack.locator('[data-direction="downstream"]')).toHaveText('在制异常')
  const condition = exceptionTrack.getByRole('button', { name: /生产异常决策与执行 → 生产执行、成品入库与包装/u })
  await expect(condition).toHaveAttribute('data-direction', 'upstream')
  await expect(condition.locator('svg line')).toHaveCSS('stroke-dasharray', 'none')
  await expect(exceptionTrack.locator('[data-direction="downstream"] svg line')).toHaveCSS('stroke-dasharray', '8px, 3px, 3px, 3px')
  await bringIntoCanvas(condition)
  await condition.click()
  await expect(details).toContainText('让步原批或返工重做新批按条件继续；报废原批终止')
  await expect(canvas.locator('[data-overview-endpoint]')).toHaveCount(2)
  await expect(canvas.locator('[data-design-node="map:production_exception"]')).toHaveAttribute('data-overview-endpoint', 'true')
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  assert.deepEqual(await readDraft(), before, '阅读上下游不改阅读位置')
  const peerSummary = panel.locator('[data-neighbor-selection]')
  await bringIntoCanvas(peerSummary)
  await expect(peerSummary.locator('button,a')).toHaveCount(0)
  if (process.env.STYLE_L1_OUTPUT_DIR) {
    await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/flow-explorer-local-relations.png`, animations: 'disabled' })
  }
  await waitForFiniteAnimations(page)
  const panelCamera = await camera()
  await expect(peerSummary).toContainText('生产异常决策与执行')
  await expect(condition).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(camera).toBe(panelCamera)
  await condition.press('Escape')
  await expect(panel).toBeHidden()
  await expect(productionControl).toBeFocused()
  await expect.poll(camera).toBe(overviewCamera)
  assert.deepEqual(await readDraft(), before, '返回与收起保留阅读位置')

  await productionControl.press('Enter')
  await condition.press('Enter')
  const switchLayout = editor.locator('.erp-chain-design__canvas-actions [data-diagram-layout-action="toggle"]')
  for (const direction of ['TB', 'LR']) {
    await switchLayout.press('Enter')
    await expect(canvas).toHaveAttribute('data-direction', direction)
    await expect(productionControl).toHaveAttribute('aria-expanded', 'true')
    await expect(condition).toHaveAttribute('aria-pressed', 'true')
    await expect(details).toBeInViewport({ ratio: 0.9 })
    await expect(switchLayout).toBeFocused()
    await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  }
  await condition.press('Escape')
  await expect(panel).toBeHidden()
  await expect(productionControl).toBeFocused()
  await chooseDiagramOverview(editor.getByRole('button', { name: '适应画布全图', exact: true }))

  await page.setViewportSize({ width: 705, height: 985 })
  const fitWidth = editor.getByRole('button', { name: '适配画布宽度', exact: true })
  await fitWidth.click()
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
  const purchase = canvas.getByRole('button', { name: '查看上下游（7）：采购下单到入库应付', exact: true })
  await bringIntoCanvas(purchase)
  await purchase.click()
  const purchasePanel = canvas.getByRole('region', { name: '采购下单到入库应付的上下游', exact: true })
  const replacement = purchasePanel.getByRole('button', { name: /采购拒收处置 → 采购下单到入库应付/u })
  await bringIntoCanvas(replacement)
  await replacement.click()
  await expect(purchasePanel.locator('[data-neighbor-selection]')).toContainText('补换待收重新进入收货与检验')
  await bringIntoCanvas(purchasePanel.locator('[data-neighbor-selection]'))
  await assertNoHorizontalOverflow(page)
  await page.setViewportSize({ width: 465, height: 985 })
  await expect(purchasePanel.locator('.erp-chain-design__neighbor-lines')).toBeHidden()
  assert(await purchasePanel.evaluate((element) => {
    const upstream = element.querySelector('[data-neighbor-side="upstream"]').getBoundingClientRect()
    const current = element.querySelector('[data-neighbor-current]').getBoundingClientRect()
    const downstream = element.querySelector('[data-neighbor-side="downstream"]').getBoundingClientRect()
    return upstream.bottom < current.top && current.bottom < downstream.top && element.scrollWidth <= element.clientWidth + 1
  }), '窄屏纵向列出上游、当前链路和下游')
  await page.setViewportSize({ width: 705, height: 985 })
  await replacement.press('Escape')
  await expect(purchase).toBeFocused()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await editor.getByRole('button', { name: '适应画布全图', exact: true }).click()
  const fullCamera = await camera()
  await editor.getByRole('button', { name: '放大画布', exact: true }).click()
  await expect.poll(camera).not.toBe(fullCamera)
  const zoomedCamera = await camera()
  const productionSteps = canvas.getByRole('button', { name: `查看明细：${production}`, exact: true })
  await productionSteps.click()
  await expect(canvas).toHaveAttribute('data-view-mode', 'all')
  await expect(canvas).toHaveAttribute('data-reading-layers', allRelationLayers.join(' '))
  await page.goBack()
  await expect(productionSteps).toBeFocused()
  await expect.poll(camera).toBe(zoomedCamera)
  await editor.getByRole('button', { name: '适应画布全图', exact: true }).click()
}

async function assertOverviewReading(page, editor, assert, assertNoHorizontalOverflow) {
  await page.setViewportSize({ width: 1280, height: 720 })
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  const purchase = '采购下单到入库应付'
  const purchaseCard = canvas.getByRole('button', { name: `查看明细：${purchase}`, exact: true })
  const cards = canvas.locator('[data-overview-card]')
  await expect(cards).toHaveCount(11)
  await page.evaluate((key) => {
    const saved = JSON.parse(sessionStorage.getItem(key))
    saved.presentation.layers = ['mainline', 'supply', 'exception', 'correction', 'impact']
    saved.map.expandedChains = ['purchase_to_inventory', 'purchase_quality_disposition', 'production_to_inventory']
    sessionStorage.setItem(key, JSON.stringify(saved))
  }, readingKey)
  await page.reload()
  await expect(canvas.locator('[data-design-node]')).toHaveCount(11)
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
  await expect(canvas.getByRole('button', { name: /^(展开|收起)步骤：/u })).toHaveCount(0)
  await expect(editor.getByRole('group', { name: '图层', exact: true })).toHaveCount(0)
  await expect(editor.getByRole('group', { name: '展开一步', exact: true })).toHaveCount(0)
  const band = canvas.locator('[data-overview-band]')
  await expect(band).toHaveCount(4)
  assert(await band.evaluateAll((bands) => bands.every((node) => {
    return getComputedStyle(node).boxShadow === 'none' &&
      ['::before', '::after'].every((part) => ['none', 'normal'].includes(getComputedStyle(node, part).content))
  })), '分组使用平面底色和边框')
  assert(await cards.evaluateAll((cards) => cards.every((card) => {
    const label = card.querySelector('.erp-chain-design__node-body')
    const title = label.querySelector('strong').getBoundingClientRect()
    const body = label.getBoundingClientRect()
    const bounds = card.getBoundingClientRect()
    const trigger = card.querySelector('[data-overview-neighbors-trigger]')
    const related = trigger.getBoundingClientRect()
    return Math.abs(body.right - related.left) < 1 && Math.abs(body.top - related.top) < 1 &&
      Math.abs(body.height - related.height) < 1 && title.right < related.left &&
      related.right <= bounds.right && related.bottom <= bounds.bottom &&
      parseFloat(getComputedStyle(trigger).borderInlineStartWidth) > 0
  })), '卡片左侧进入链路，右侧是等高的上下游点击区')
  if (process.env.STYLE_L1_OUTPUT_DIR) {
    await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/overview-main-lines.png`, animations: 'disabled' })
  }

  await purchaseCard.click()
  // Opening a different chain from the overview starts in node detail.
  await expect(canvas).toHaveAttribute('data-view-mode', 'all')
  await expect(grainControl(editor).getByRole('radio', { checked: true })).toHaveAccessibleName('节点明细')
  await expect(editor.getByRole('button', { name: `流程范围：${purchase}`, exact: true })).toBeVisible()
  await expect(canvas.getByRole('button', { name: '查看节点：登记采购到货实点', exact: true })).toHaveCount(1)
  await expect(canvas.getByRole('button', { name: '查看节点：创建采购拒收处置', exact: true })).toHaveCount(0)
  await expect(band).toHaveCount(0)
  await expect(cards).toHaveCount(0)
  await page.goBack()
  await expect(purchaseCard).toBeFocused()
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  await assertNoHorizontalOverflow(page)
}

async function assertCompactExplorerLayout(page, editor, assert, assertNoHorizontalOverflow) {
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  const canvasGeometry = () => canvas.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { x: box.x + scrollX, y: box.y + scrollY, width: box.width, height: box.height }
  })
  const search = editor.getByRole('textbox', { name: '搜索链路或业务节点', exact: true })
  const list = editor.getByLabel('匹配节点', { exact: true })
  const readViews = () => page.evaluate((key) => ({
    durable: localStorage.getItem(key), working: sessionStorage.getItem(key),
  }), workingKey)
  const original = await readViews()
  for (const width of [1280, 1440, 1600, 1920]) {
    await page.setViewportSize({ width, height: 816 })
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
    await waitForFiniteAnimations(page, { selector: '.erp-chain-design__canvas-bar' })
    const rows = await editor.evaluate((root) => {
      const box = (selector) => root.querySelector(selector).getBoundingClientRect()
      const header = box('.erp-dev-page-header')
      const tools = box('[aria-label="链路探索工具"]')
      const search = box('[aria-label="链路探索工具"] .erp-search-input')
      const scope = box('[data-picker="scope"].erp-choice-popover__trigger')
      const display = box('.erp-chain-design__granularity')
      const displayElement = root.querySelector('.erp-chain-design__granularity')
      const actions = box('.erp-chain-design__canvas-actions')
      const graph = box('.erp-chain-design__viewport')
      const actionRow = root.querySelector('[aria-label="图形显示"]')
      const actionBounds = actionRow.getBoundingClientRect()
      const controls = [...actionRow.children].map((item) => item.getBoundingClientRect())
      return {
        pickersFit: [...root.querySelectorAll('.erp-choice-popover__trigger')].every((button) =>
          button.getBoundingClientRect().right <= button.parentElement.getBoundingClientRect().right + 1
        ),
        searchInContentToolbar: header.bottom <= tools.top && search.top >= tools.top &&
          search.bottom <= tools.bottom && search.left >= tools.left && search.right <= tools.right,
        scopeInContentToolbar: scope.top >= tools.top && scope.bottom <= tools.bottom && scope.right <= tools.right,
        displayInToolbar: display.left >= actionBounds.left && display.right <= actionBounds.right + 1,
        sharedActionRow: controls.every((item, index) =>
          Math.abs((item.top + item.bottom) - (actions.top + actions.bottom)) <= 2 &&
          item.left >= actionBounds.left && item.right <= actionBounds.right + 1 &&
          (index === 0 || controls[index - 1].right <= item.left)
        ),
        actionsAboveGraph: actions.bottom <= graph.top + 1,
        actionsBelowSettings: actions.top >= tools.bottom,
        layersInToolbar: actionRow.querySelectorAll('[role="checkbox"], [data-picker="layers"]').length,
        lastControlGap: graph.top - actions.bottom,
        diagramControlsHeight: graph.top - tools.bottom,
        canvasHeight: graph.height,
        captionLine: parseFloat(getComputedStyle(displayElement).lineHeight),
      }
    })
    assert(rows.pickersFit, `${width}px 范围和布局按钮不压住相邻控件`)
    assert(rows.searchInContentToolbar, `${width}px 链路搜索在页头下方的正文工具栏完整显示`)
    assert(rows.scopeInContentToolbar, `${width}px 链路范围与搜索位于页面筛选区`)
    assert(rows.displayInToolbar, `${width}px 展示粒度位于图形工具栏内`)
    assert(rows.sharedActionRow, `${width}px 阅读设置与画布操作同排且互不遮挡`)
    assert(rows.actionsAboveGraph && rows.lastControlGap <= 8, `${width}px 画布操作紧贴图的上边界`)
    assert(rows.actionsBelowSettings, '画布操作位于检索栏下方')
    assert.equal(rows.layersInToolbar, 0, '工具栏不平铺关系开关')
    assert(rows.diagramControlsHeight <= 95 + rows.captionLine && rows.canvasHeight >= 500,
      `${width}px 看图设置保持紧凑，首屏留出至少 500px 画布，实测 ${JSON.stringify(rows)}`)
  }
  await page.setViewportSize({ width: 1920, height: 816 })
  await expect(editor.getByRole('complementary', { name: '业务节点查找结果' })).toBeHidden()
  await expect(search).toBeVisible()
  const usedWidth = () => canvas.evaluate((element) => ({
    canvas: element.closest('.erp-chain-design__drawing').getBoundingClientRect().width,
    workspace: element.closest('.erp-chain-design__workspace').clientWidth,
  }))
  await expect.poll(async () => {
    const { canvas, workspace } = await usedWidth()
    return Math.abs(canvas - workspace)
  }, { message: '初始画布与图例占满工作区' }).toBeLessThanOrEqual(2)
  await search.press('Enter')
  await expect(list).toBeVisible()
  await expect(list.locator('.erp-chain-design__library-item')).toHaveCount(0)
  await expect(list).toContainText('建模目录')
  await search.fill('订单')
  await search.press('Enter')
  await expect.poll(async () => {
    const { canvas, workspace } = await usedWidth()
    return workspace - canvas
  }, { message: '打开节点库后为右侧结果留出空间' }).toBeGreaterThan(250)
  await verifyReadingDivider(page, '调整节点查找结果宽度', { right: true })
  const drawing = editor.locator('.erp-chain-design__drawing')
  const initial = await drawing.boundingBox()
  assert((await canvas.boundingBox()).height >= 560, '常见桌面窗口保留至少 560px 画布，容纳入口及范围两行页头')
  const libraryBox = await editor.getByRole('complementary', { name: '业务节点查找结果', exact: true }).boundingBox()
  const libraryWidth = libraryBox.width
  assert(libraryBox.x >= initial.x + initial.width - 1, '搜索结果在画布右侧展开')
  const visibleItems = await list.evaluate((element) => {
    const area = element.getBoundingClientRect()
    return [...element.children].filter((node) => {
      const box = node.getBoundingClientRect()
      return box.top >= area.top && box.bottom <= area.bottom
    }).length
  })
  assert(visibleItems >= 5, '节点库首屏完整展示至少五项，并保留原字号和搜索筛选')
  await search.fill('采购')
  await search.press('Enter')
  await list.evaluate((element) => { element.scrollTop = 160 })
  const scrollTop = await list.evaluate((element) => element.scrollTop)
  await editor.getByRole('button', { name: '收起查找结果', exact: true }).click()
  await expect(search).toBeVisible()
  await expect(list).toBeHidden()
  await expect.poll(async () => (await drawing.boundingBox()).width,
    { message: '收起节点库把横向空间交还画布' }).toBeGreaterThanOrEqual(initial.width + libraryWidth - 1)
  await search.press('Enter')
  await expect(search).toHaveValue('采购')
  assert.equal(await list.evaluate((element) => element.scrollTop), scrollTop, '展开后保留节点库滚动位置')
  await search.fill('')
  await search.press('Enter')
  await list.evaluate((element) => { element.scrollTop = 0 })
  await editor.getByRole('button', { name: '收起查找结果', exact: true }).click()
  await verifyLegendDivider(page, editor)
  for (const size of [
    { width: 1920, height: 816 },
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(size)
    await assertNoHorizontalOverflow(page)
    await expect(editor.getByRole('button', { name: '导出当前范围', exact: true })).toBeInViewport()
    const legend = editor.getByRole('complementary', { name: '画布图例', exact: true })
    const trigger = editor.locator('[data-diagram-legend-action]')
    await expect(legend).toBeVisible()
    await expect(legend.locator('[data-current-legend] [data-type]')).not.toHaveCount(0)
    await expect(editor.locator('[data-complete-legend]')).toHaveCount(0)
    await expect(trigger).toHaveAttribute('aria-controls', await legend.getAttribute('id'))
    const slider = editor.getByRole('slider', { name: '调整图例宽度' })
    const stacked = size.width === 1024
    await expect(drawing).toHaveAttribute('data-split-layout', stacked ? 'stack' : 'right')
    await expect(slider).toBeVisible({ visible: !stacked })
    const before = await canvasGeometry()
    const bounds = await legend.boundingBox()
    const plot = await canvas.boundingBox()
    assert(bounds.x + bounds.width <= size.width, '图例不超出页面')
    if (stacked) assert(bounds.y >= plot.y + plot.height, '空间不足时图例在画布下方')
    else assert(bounds.x >= plot.x + plot.width, '图例紧靠画布右侧，不遮挡画布')
    await trigger.click()
    await expect(legend).toBeHidden()
    await expect(slider).toBeHidden()
    await expect(trigger).toBeFocused()
    const dimension = stacked ? 'height' : 'width'
    await expect.poll(async () => (await canvasGeometry())[dimension]).toBeGreaterThanOrEqual(before[dimension] + bounds[dimension] - 1)
    await trigger.click()
    await expect(legend).toBeVisible()
    await expect.poll(canvasGeometry).toEqual(before)
  }
  assert.deepEqual(await readViews(), original, '布局收起、搜索、图例和窗口变化保留当前探索记录')
  await page.setViewportSize({ width: 1920, height: 1080 })
}
