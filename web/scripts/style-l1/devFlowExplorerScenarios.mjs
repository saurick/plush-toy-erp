import { selectModelTool } from './modelWorkspaceMenu.mjs'
import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { ROLE_DISPLAY_NAMES } from '../../src/erp/utils/roleKeys.mjs'
import { expectSourceReflow, verifyLegendDivider, verifyReadingDivider } from './splitDividerAssertions.mjs'
import { assertFitCenter } from './diagramGeometryScenario.mjs'
import { measureWorkbenchAreas, workbenchAreas } from './pageLayoutAreas.mjs'
import { assertStraightWires } from './diagramRoutingAssertions.mjs'
import { expectCanvasFits } from './devBusinessChainDesignViewportScenarios.mjs'
import { layoutTrigger, grainControl, chooseChainScope, chooseGranularity, chooseLayout } from './devFlowExplorerControls.mjs'
import { createFlowExplorerExportScenario } from './devFlowExplorerExportScenario.mjs'
import { expectDiagramControlTooltip, verifyDiagramControlTooltips } from './diagramViewControlsAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { installMissingCoverage } from './devTestingOverviewAssertions.mjs'
import { assertReadableOnBackground } from './colorAssertions.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } from '../../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { projectBusinessChainMap, showBusinessChainWhole } from '../../src/dev-workbench/config/devBusinessChainMap.mjs'
import { projectBusinessChainDrawing } from '../../src/dev-workbench/config/devBusinessChainNotation.mjs'
import { businessChainEdgeLabel } from '../../src/dev-workbench/config/devBusinessChainDesignView.mjs'
import { CHAIN_READING_LAYERS, businessChainHandoffView } from '../../src/dev-workbench/config/devBusinessChainReading.mjs'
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
  const canvas = area.getByRole('group', { name: '生产主线和条件分支' })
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
  await expect(opener).toBeInViewport({ratio: 1})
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
    status: 'not_run', statusLabel: '未执行', observed: `模拟读回${index + 1}`, fromLabel: '准备', toLabel: '读回',
    preconditions: ['已登记'], actions: [], results: ['模拟断言'], facts: [],
    evidence: [{ path: 'missing.json', label: '模拟附件' }],
  }))
  const report = {
    title: '采购分栏模拟批次', generatedAt, verdict: '仅验证布局',
    scope: { sourceCommit: 'a'.repeat(40), customer: 'demo', data: '页面夹具', mode: 'fixture', terminal: '读回', notIncluded: ['真实业务'], chainCount: 3, stepCount: 6, registeredScenarioCount: 0 },
    chains: chainKeys.map((key, index) => ({
      key, label: ['到货', '拒收', '纠正'][index], summary: '模拟核对', status: 'not_run', statusLabel: '未执行',
      stepCount: 2,
      steps: stepsFor(key),
      scenarios: [],
      evidence: [],
    })),
    metrics: { stepStates: { not_run: 6 } }, lineage: [], findings: [], evidence: [], coverageLimits: ['仅验证布局'],
    createEdit: [], mobileActions: [], pages: [], printing: { templates: [] }, pdfValidation: { templates: [] },
  }
  const url = '**/__dev/api/qa/business-chain-audit**'
  const read = (route) => route.fulfill({ json: new URL(route.request().url()).pathname.endsWith('/report')
    ? { batch, report, files: [], freshness: 'historical' }
    : { batches: [{ id: batch, generatedAt, chainKeys, status: 'ready' }] } })
  await page.route(url, read)
  try {
    await page.getByRole('button', { name: '采购分支实测', exact: true }).click()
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
    const width = (await index.boundingBox()).width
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

async function verifySceneSplit(page, detail, assertNoHorizontalOverflow) {
  const divider = detail.getByRole('slider', { name: '调整环节步骤列表宽度' })
  const selected = detail.getByRole('group', { name: '本环节动作' }).getByRole('button', { pressed: true })
  await divider.scrollIntoViewIfNeeded()
  const initial = Number(await divider.getAttribute('aria-valuenow'))
  const before = (await detail.locator('article').first().boundingBox()).width
  const box = await divider.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + 20
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y, { steps: 8 })
  await expect.poll(async () => (await detail.locator('article').first().boundingBox()).width).toBeCloseTo(before - 60, 0)
  if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/scene-split-drag.png` })
  await page.mouse.up()
  await expect(divider).toHaveAttribute('aria-valuenow', String(initial + 60))
  await expect(selected).toContainText('创建生产订单草稿')
  await page.reload()
  await expect(divider).toHaveAttribute('aria-valuenow', String(initial + 60))
  await divider.press('Home')
  await expect(divider).toHaveAttribute('aria-valuenow', '260')
  await divider.press('End')
  await assertNoHorizontalOverflow(page, '环节步骤列表最大宽度')
  await page.setViewportSize({ width: 720, height: 864 })
  await expect(divider).toHaveCount(0)
  await expect(selected).toContainText('创建生产订单草稿')
  await page.setViewportSize({ width: 1536, height: 864 })
  await divider.press('Enter')
  await expect(divider).toHaveAttribute('aria-valuenow', String(initial))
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
const wholeChain = (chainKey, layers, mode = 'all', layout = 'lanes') => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chainKey)
  const arranged = { ...draft, presentation: { ...draft.presentation, layout } }
  const projected = projectBusinessChainMap(arranged, library, mode, { automaticLayout: true })
  return projectBusinessChainDrawing(projected, library, { scope: 'whole', mode, layout, layers })
}

async function verifyAtlasBranches(page, assertNoHorizontalOverflow) {
  const original = page.viewportSize()
  const chart = page.locator('[data-chart="fulfillment"]')
  const stage = (key) => chart.locator(`[data-graph-node="${key}"]`)
  const panel = page.getByRole('region', { name: '履约环节说明' })
  const detail = panel.getByRole('heading', { level: 2 })
  const branches = chart.locator('path[data-connection-kind="condition"]')
  const { edges } = fulfillmentConnections(buildFulfillmentChain())
  await page.setViewportSize({ width: 1920, height: 873 })
  await expect(chart.locator('path[data-connection-kind="main"]')).toHaveCount(14)
  await expect(stage('customer_advance')).toContainText('按订单约定')
  await expect(stage('supplier_advance')).toContainText('按合同约定')
  await expect(chart.getByRole('button', { name: '按约定办理 2' })).toBeVisible()
  const areas = await page.locator('.erp-model-page').evaluate(measureWorkbenchAreas, { selectors: workbenchAreas })
  expect(areas).toMatchObject({ kinds: ['title', 'operations', 'content'], reading: false, errors: [] })
  await stage('customer_advance').click()
  for (const direction of ['LR', 'TB']) {
    await assertFitCenter(page, `订单履约总图 ${direction}`, true)
    await assertStraightWires(branches, direction === 'LR' ? 'TB' : 'LR', 2)
    // 对照登记端点量取箭头，防止按编号把首付串入主线。
    const detached = await chart.evaluate((root, wires) => {
      const bounds = (key) => root.querySelector(`[data-graph-node="${key}"] rect`).getBoundingClientRect()
      return wires.filter(({ key, from, to, kind }) => {
        const line = root.querySelector(`path[data-graph-edge="${key}"][data-connection-kind="${kind}"]`)
        if (!line?.hasAttribute('marker-end') || (getComputedStyle(line).strokeDasharray !== 'none') !== (kind === 'condition')) return true
        const point = (offset) => line.getPointAtLength(offset).matrixTransform(line.getScreenCTM())
        const a = point(0)
        const b = point(line.getTotalLength())
        const source = bounds(from)
        const target = bounds(to)
        const at = (point, x, y) => Math.abs(x - point.x) <= 1 && Math.abs(y - point.y) <= 1
        const across = at(a, source.right, source.y + source.height / 2) && at(b, target.left, target.y + target.height / 2)
        const down = at(a, source.x + source.width / 2, source.bottom) && at(b, target.x + target.width / 2, target.top)
        return !across && !down
      }).map(({ key }) => key)
    }, edges)
    expect(detached).toEqual([])
    await expect(stage('customer_advance')).toHaveAttribute('aria-pressed', 'true')
    await expect(detail).toHaveText('2. 客户首款与分期')
    if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/atlas-${direction}.png`, animations: 'disabled' })
    if (direction === 'LR') await chart.getByRole('button', { name: /切换订单履约总图.*为纵向布局/u }).click()
  }
  await panel.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await stage('supplier_advance').press('Enter')
  await expect(detail).toHaveText('4. 采购 / 委外首付')
  await expect(detail).toBeInViewport({ ratio: 1 })
  await expect(stage('supplier_advance')).toBeFocused()
  await chart.getByRole('button', { name: /切换订单履约总图.*为横向布局/u }).click()
  await expect(stage('supplier_advance')).toHaveAttribute('aria-pressed', 'true')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    chart.getByRole('button', { name: '导出 SVG' }).click(),
  ])
  const exported = await fs.readFile(await download.path(), 'utf8')
  expect(exported.match(/data-graph-node=/gu)).toHaveLength(17)
  expect(exported.match(/data-connection-kind="condition"/gu)).toHaveLength(2)
  await page.setViewportSize({ width: 390, height: 844 })
  await stage('financial_settlement').press('Space')
  await expect(detail).toHaveText('17. 尾款、对账与结清')
  await assertNoHorizontalOverflow(page, '窄屏履约总图')
  await page.setViewportSize(original)
}

async function verifyModelWorkspace(page, assertNoHorizontalOverflow) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const capture = async (name) => {
    if (process.env.STYLE_L1_OUTPUT_DIR) {
      await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/workbench-${name}.png`, animations: 'disabled' })
    }
  }
  const selected = page.locator('[data-selected-node]')
  await expect(selected).toContainText('仓库确认本次合格行入库')
  const primary = page.getByRole('tablist', { name: '业务地图视图' })
  await expect(primary.getByRole('tab')).toHaveText(['建模目录 (285)', '流程编排与验证 (BPMN)', '业务地图与订单履约', '版本对比'])
  await expect(page.getByRole('table', { name: '建模清单' }).getByRole('columnheader')).toHaveText(['名称', '领域', '类型', '关联岗位', '引用'])
  await expect(selected).toContainText('37 / 285')
  const categories = page.getByLabel('建模分类', { exact: true })
  await expect(categories.locator('.ant-segmented-item-label')).toHaveText([
    '全部 (285)', '标准动作 (118)', '业务对象 (69)', '流程环节 (129)',
  ])
  await expect(page.getByRole('button', { name: /^(查阅范围|档案索引)/u })).toHaveCount(0)
  const ref = page.locator('[data-archive-id="step:purchase_order:starts_process:purchase_approval"]')
  await expect(ref.locator('th')).toContainText('引用')
  await expect(ref.locator('td').nth(1)).toHaveText('业务动作')
  await expect(selected.locator('[role="tab"]')).toHaveText(['节点全貌', '规则与异常 (3 DMN)', '状态与任务 (2)', '事实与技术 (2)', '测试与审计 (9)'])
  for (const width of [1920, 1024, 1440]) {
    await page.setViewportSize({ width, height: width === 1920 ? 873 : 900 })
    if (width >= 1440) {
      await expect
        .poll(
          () => selected.getByRole('tablist', { name: '节点内容' }).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          { message: `${width}px 动作节点五元组 5 切片完整同排可见` }
        )
        .toBe(true)
    }
    await expect(selected.getByRole('heading', { name: /仓库确认本次合格行入库 · 契约关联/u })).toBeVisible()
    await expect(selected.locator('svg.erp-model-plot [data-graph-node]')).toHaveCount(8)
    await expect(selected.locator('svg.erp-model-plot path[data-graph-edge]:not([aria-hidden="true"])')).toHaveCount(7)
    await expect(page.locator('.erp-model-side')).toBeInViewport({ ratio: 0.98 })
    await assertNoHorizontalOverflow(page, `建模工作台分栏 ${width}`)
    const star = selected.locator('[data-chart="star"]')
    await expect.poll(() => star.evaluate(root => {
      const box = root.querySelector('.erp-diagram-canvas').getBoundingClientRect()
      return [...root.querySelectorAll('[data-graph-node]')].every(item=>{
        const r=item.getBoundingClientRect()
        return r.width>0 && r.height>0 && r.top>=box.top && r.bottom<=box.bottom && r.left>=box.left && r.right<=box.right
      })
    }), {message:'星形图全部端点在初始画布内'}).toBe(true)
    if (width === 1920) {
      await expect(star.locator('[data-graph-node="output"] text').last()).toHaveText('1 项去向 · 已入库的合格批次')
      await expect(star.locator('[data-graph-node="api"] text').last()).toHaveText('1 项 RPC · 6 层映射')
      await expect(selected.locator('[data-spoke-detail="center"]')).toBeInViewport({ ratio: 0.98 })
    }
    await capture(`nodes-${width}`)
  }
  const direct = page.url()
  for (const [key,name] of [['roles','岗位与权限'],['rules','规则清单 (DMN)'],['input','输入来源'],['output','输出去向'],['tests','测试与验证'],['blocked','阻断与恢复'],['api','接口与架构'],['center','仓库确认本次合格行入库']]) {
    const item = selected.locator(`[data-graph-node="${key}"]`)
    await expect(item).toHaveAccessibleName(name)
    await item.press('Enter')
    await expect(selected.locator('[data-spoke-detail]')).toHaveAttribute('data-spoke-detail',key)
    await expect(page).toHaveURL(direct)
  }
  await primary.getByRole('tab', {name:/流程编排与验证/u}).click()
  await expect(page.getByRole('heading', {name:/采购到货.*BPMN/u})).toBeVisible()
  await expect(page.locator('#flow-review-panel')).toContainText('仓库确认本次合格行入库')
  await expect(page.getByRole('tab',{name:'节点契约',exact:true})).toBeVisible()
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
  await expect(topic).toHaveText('闭环与反例')
  await capture('process')
  await primary.getByRole('tab',{name:'业务地图与订单履约'}).click()
  const atlas = page.locator('[data-chart="fulfillment"]')
  const atlasURL = page.url()
  await expect(atlas.locator('[data-graph-node]')).toHaveCount(17)
  const stageInfo = page.locator('#flow-review-panel')
  for (const stage of ['customer_advance', 'supplier_advance', 'purchase_count', 'incoming_quality']) {
    const node = atlas.locator(`[data-graph-node="${stage}"]`)
    await node.click()
    await expect(stageInfo).toContainText('办理方式')
    await expect(stageInfo.locator('a, [href]')).toHaveCount(0)
    await expect(page).toHaveURL(atlasURL)
  }
  await expect(page.locator('[data-chart="fulfillment"] .erp-model-plot-title').filter({hasText:'…'})).toHaveCount(0)
  await expect(topic).toHaveText('履约总图')
  await capture('atlas')
  await verifyAtlasBranches(page, assertNoHorizontalOverflow)
  await primary.getByRole('tab',{name:'版本对比'}).click()
  await expect(page.getByRole('table',{name:'登记流程版本'})).toBeVisible()
  await expect(page.locator('[data-chart="comparison"] [data-graph-node]')).toHaveCount(6)
  await page.locator('[data-chart="comparison"] [data-graph-node="after"]').click()
  await expect(page.locator('[data-version-comparison]')).toContainText('对比方案')
  await capture('versions')
  const versionsURL = page.url()
  await expect(page.getByRole('button', { name:'全部功能', exact:true })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(versionsURL)
  await expect(primary.getByRole('tab', { selected: true })).toHaveAccessibleName('版本对比')
  await primary.getByRole('tab', {name:/建模目录/u}).click()
  await expect(primary.getByRole('tab', { selected: true })).toHaveAccessibleName('建模目录 (285)')
  await expect(selected).toHaveAttribute('data-selected-node', 'step:purchase_accepted:posts_fact:purchase_lot')
  await expect(page).toHaveURL(direct)
  await selectModelTool(page, '全库检索')
  const lookup = page.getByRole('searchbox', { name:'搜索整个建模工作台' })
  await expect(page.getByRole('tablist', { name: '匹配分类' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^匹配分类/u })).toBeVisible()
  await lookup.fill('仓库确认本次合格行入库')
  await lookup.press('Enter')
  const results = page.getByRole('table', {name:'建模检索结果'})
  await expect(results).toContainText('仓库确认本次合格行入库')
  await expect(results.locator('button,a')).toHaveCount(0)
  await capture('directory')
  await selectModelTool(page, '跨链交接')
  const relations = page.locator('main .erp-dev-tool-table tbody tr')
  await expect(relations).toHaveCount(7)
  await relations.first().click()
  await expect(page.locator('.erp-model-guard')).toBeVisible()
  await page.getByLabel('交接范围', { exact: true }).getByText(/全部关系/u).click()
  await expect(relations).toHaveCount(18)
  await page.setViewportSize({ width: 390, height: 844 })
  await assertNoHorizontalOverflow(page, '跨链交接清单')
  await page.setViewportSize({ width: 1440, height: 900 })
  await selectModelTool(page, '流程编排')
  const path = page.getByLabel('候选方案', { exact: true })
  await expect(path).toContainText('接续相符 5 / 5')
  await expect(path).toContainText('1 处缺依据')
  await capture('composition')
  await button('试删入库').click()
  await expect(path).toContainText('定位 1 处断点')
  await page.getByText('跨链选择', { exact: true }).click()
  await page.getByRole('searchbox', { name: '查找编排动作' }).fill('发布生产订单')
  await expect(page.locator('.erp-model-compose-foot strong')).toContainText('发布生产订单')
  await button('追加').click()
  await expect(path.locator('.erp-model-fact').filter({hasText:'发布生产订单'}).first()).toBeVisible()
  await expect(path.locator('[href]')).toHaveCount(0)
  await expect(path).toContainText('第 6 步')
  await expect(path).toContainText('采购到货至应付')
  await button('撤销').click()
  await page.getByRole('button', { name: /^按参考补回/u }).click()
  await expect(path).toContainText('接续相符 5 / 5')
  await page.getByText('方案对比', { exact: true }).click()
  await expect(path.getByRole('cell', { name: '一致' })).toHaveCount(6)
  await selectModelTool(page, '原图对照')
  await page.getByLabel('原图文字', { exact: true }).fill('')
  await button('查看对照结果').click()
  await expect(page.getByText('1 项待确认', { exact: true })).toBeVisible()
  await expect(page.getByText(/第 1 项.*未填写/u)).toBeVisible()
  await selectModelTool(page, '连线规则')
  await page.locator('.erp-model-directory').getByRole('button', { name: '异常回接', exact: true }).click()
  const recovery = page.locator('.erp-model-note [data-example="exception-return"]')
  await expect(recovery.locator('[data-wire]')).toHaveCount(4)
  await recovery.getByRole('button', { name: '返工后', exact: true }).press('Enter')
  await expect(page.locator('.erp-model-note')).toContainText('当前连线 异常处置 → 成品检验 · 返工后')
  await recovery.getByRole('button', { name: '报废', exact: true }).press('Enter')
  await expect(page.locator('.erp-model-note')).toContainText('当前连线 异常处置 → 原批终止 · 报废')
  await selectModelTool(page, '闭环与反例')
  await page.getByRole('tab', { name: '双入口反例', exact: true }).click()
  await page.getByText('整单命令', { exact: true }).click()
  await expect(page.getByLabel('同单推演')).toContainText('整单受阻，未写库存')
  await page.getByText('先退厂', { exact: true }).click()
  await expect(page.getByLabel('同单推演')).toContainText('拒收处置完成后可入库')
  await selectModelTool(page, '验证场景')
  await expect(page.locator('.erp-model-directory button')).toHaveCount(6)
  await assertNoHorizontalOverflow(page, '建模工作台检查点')
  await expect(page.locator('.erp-model-detail [href]')).toHaveCount(0)
  await selectModelTool(page, '清单浏览')
  await expect(page).toHaveURL(direct)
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
        await expect(page.getByRole('button', { name: '逐步试走' })).toBeVisible()
        await expect(page.getByText(/^(查看完整链路图|节点与连线|带入组合|查看履约工序)$/u)).toHaveCount(0)
        const handoff = page.getByRole('group', { name: '关联条件与去向' })
        await expect(handoff).toContainText('发布生产订单')
        await expect(handoff.locator('a,button')).toHaveCount(0)
        await capture('scene')
        await selectModelTool(page, '链路图')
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
        const { height } = await header.boundingBox()
        const checkHeader = async (count) => {
          await expect(header.getByRole('tablist')).toHaveCount(1)
          await expect(views.getByRole('tab')).toHaveCount(4)
          await expect(header.getByRole('tab', { selected: true })).toHaveCount(1)
          const active = views.getByRole('tab', { selected: true })
          await expect(active).toBeInViewport({ ratio: 0.98 })
          if (width === 390) assert.deepEqual(await views.getByRole('tab').allInnerTexts(), ['目录', '流程', '地图', '版本'])
          await expect(header.getByRole('combobox', { name: '建模内容' })).toHaveCount(0)
          await expect(topic).toHaveCount(count)
          if (count) await expect(topic.getByRole('tab')).toHaveCount(4)
          await expect(page.getByRole('dialog', { name: '全部功能' })).toHaveCount(0)
          assert(Math.abs((await header.boundingBox()).height - height) <= 1, '切换主视图不增加导航行')
        }
        const toolbars = page.locator('.erp-flow-explorer__toolbar:visible')
        const checkLayout = async (label) => {
          await expect(heading).toBeVisible()
          await checkHeader(1)
          await expect(views.getByRole('tab',{name:label==='链路图'?'业务地图与订单履约':'流程编排与验证 (BPMN)',exact:true})).toHaveAttribute('aria-selected','true')
          await expect(toolbars).toHaveCount(1)
          await assertNoHorizontalOverflow(page, `${width}px ${label}`)
        }
        const capture = async (name, target) => {
          if (!process.env.STYLE_L1_OUTPUT_DIR) return
          await page.evaluate(() => window.scrollTo(0, 0))
          if (target && width === 390) await target.scrollIntoViewIfNeeded()
          await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/modeling-${width}-${name}.png`, animations: 'disabled' })
        }
        const objects = page.getByRole('group', { name: '核对场景' })
        const action = objects.getByRole('button', { name: /生成采购应付草稿/u })
        const sceneDetail = page.getByRole('region', { name: '当前环节' })
        await checkLayout('业务场景')
        await action.press('Enter')
        await expect(action).toBeFocused()
        await expect(action).toHaveAttribute('aria-pressed', 'true')
        await expect(sceneDetail).toContainText('生成采购应付草稿')
        await capture('scene')
        if (width === 390) {
          await capture('scene-selected', action)
          await capture('scene-detail', sceneDetail)
        }

        await expect(views.getByRole('tab')).toHaveText(['建模目录 (285)', '流程编排与验证 (BPMN)', '业务地图与订单履约', '版本对比'])
        await views.getByRole('tab', { name: /流程编排与验证/u }).press('ArrowRight')
        await expect(views.getByRole('tab', { name: '业务地图与订单履约' })).toHaveAttribute('aria-selected','true')
        await checkHeader(1)
        await views.getByRole('tab', { name: '业务地图与订单履约' }).press('ArrowLeft')
        await checkLayout('业务场景')
        await page.getByRole('tablist', { name: '业务地图视图' }).getByRole('tab', { name: '版本对比', exact: true }).click()
        await checkHeader(0)
        const version = page.locator('.erp-model-page')
        await expect(version.getByRole('table', { name: '登记流程版本' })).toContainText('物料供应（采购提交与审批）')
        await expect(version.getByRole('heading', {name:/候选配置/u})).toBeVisible()
        await expect(version.locator('.erp-workbench-stack a[href]')).toHaveCount(0)
        await views.getByRole('tab',{name:/流程编排与验证/u}).click()
        await expect(version).toBeHidden()
        await expect(views.getByRole('tab', { name: /流程编排与验证/u })).toHaveAttribute('aria-selected','true')
        await selectModelTool(page, '链路图')
        await checkLayout('链路图')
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

        await views.getByRole('tab',{name:/流程编排与验证/u}).click()
        await checkLayout('业务场景')
        await expect(action).toHaveAttribute('aria-pressed', 'true')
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
        const objects = area.getByRole('group', { name: '核对场景', exact: true })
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
        await area.locator('.erp-scene__step-picker').click()
        await expect(picker).toBeEditable()
        await picker.fill('合格')
        await expect(page.getByRole('option', { name: /^独立人工单提交审批/u })).toHaveCount(0)
        await page.getByRole('option', { name: `${lookup} · 已入库的合格批次`, exact: true }).click()
        await assertSelection('route')
        await assertRevealed(objects.getByRole('button', { name: /生成采购应付草稿/u, pressed: true }))

        const openMapping = area.getByRole('button', { name: '动作对应表', exact: true })
        await openMapping.click()
        await assertSelection('mapping')
        const mapping = page.getByRole('dialog', { name: '动作对应表' })
        await expect(mapping.locator('tr[data-active="true"]')).toContainText('CreatePayableFromPurchaseReceipt')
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
        await page.getByRole('tablist',{name:'业务地图视图'}).getByRole('tab',{name:/建模目录/u}).click()
        await expect(page.locator('[data-selected-node]')).toContainText(lookup)
        await expect(page.locator('[data-selected-node]').getByRole('region', { name: '输入、办理与结果', exact: true })).toBeVisible()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await page.goBack()
        await expect(page).toHaveURL(before)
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

        await page.setViewportSize({ width: 1920, height: 900 })
        for (const scene of businessScenes) {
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
          await expect(matrix.locator('thead th')).toHaveText(['办理岗位', ...scene.routes.map((item) => item.title)])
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
            await roles.getByRole('button', { name: '查看业务对象：分批到货与实点记录' }).click()
            await expect(board.getByRole('button', { name: '自动建立逐行待检 IQC', pressed: true })).toBeVisible()
            await expect(board).toContainText('系统')
          }
          for (const item of scene.sections) {
            const action = item.rows[0]
            const column = scene.routes.findIndex((route) => route.key === (item.branch?.at || item.key)) + 1
            const cell = matrix.getByRole('row').filter({ hasText: action.roles[0] }).locator(`td:nth-of-type(${column})`)
            await cell.getByText(action.label, { exact: true }).first().click()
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
        await page.getByRole('tablist',{name:'业务地图视图'}).getByRole('tab',{name:/建模目录/u}).click()
        await expect(page.locator('[data-selected-node]')).toContainText('完成查货包装工序')
        const definition = page.locator('[data-selected-node]').getByRole('tabpanel')
        await expect(definition).toBeVisible()
        await expect(definition.getByRole('tab')).toHaveCount(0)
        await expect(definition.getByRole('region', { name: '输入、办理与结果', exact: true }).getByRole('button', { name: '完成查货包装工序', exact: true })).toBeVisible()
        await expect(definition.locator('a, [role="link"]')).toHaveCount(0)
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
        await expect(overview).toContainText('生产场景总览')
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
        await page.getByRole('button', { name: '读图说明', exact: true }).click()
        const guide = page.getByRole('dialog', { name: '如何读懂业务地图' })
        await expect(guide).toBeVisible()
        await expect(guide.getByRole('region', { name: 'BPMN 标准图例' }).getByRole('img')).toHaveCount(24)
        await expect(guide).toContainText('BPMN 生产流程')
        await expect(guide).toContainText('空心菱形')
        await page.keyboard.press('Escape')
        await expect(guide).toBeHidden()
        await page.getByRole('tablist', { name: '业务地图视图' }).getByRole('tab', { name: '版本对比', exact: true }).click()
        const version = page.locator('.erp-model-page')
        await expect(version.getByText('这条链路没有单独登记的子流程版本。')).toBeVisible()
        await expect(version.getByRole('table', { name: '登记流程版本' })).toHaveCount(0)
        await expect(version).toContainText('候选配置未匹配到当前范围的登记变体')
        await expect(version.getByRole('link', { name: '核对客户配置与差异' })).toHaveCount(0)
        await page.getByRole('tablist', { name: '业务地图视图' }).getByRole('tab',{name:/流程编排与验证/u}).click()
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
        await verifySceneReferences(page, area)
        await verifySceneSplit(page, detail, assertNoHorizontalOverflow)
        await expect(area.locator('input[type="file"]')).toHaveCount(0)
        await expect(area.getByRole('button', { name: /AI 梳理流程|交给 Codex 识别/u })).toHaveCount(0)
        await expect(page.getByRole('tablist', { name: '流程探索视图' })).toHaveCount(0)
        await expect(area.locator('.erp-dev-page-header').getByText('按单核对')).toHaveCount(0)
        const commands = area.locator('[data-workbench-area="operations"]').first()
        await expect(commands.getByText(/查看完整链路图|节点与连线|带入组合|查看履约工序/u)).toHaveCount(0)
        await expect(commands.getByRole('button', { name: '逐步试走', exact: true })).toBeVisible()
        await expect(commands.getByRole('button', { name: '上一步', exact: true })).toBeDisabled()
        const check = commands.getByRole('link', { name: '按单核对', exact: true })
        await expect(check).toHaveCount(0)
        await expect(area.getByRole('button', { name: /建草稿|新建空白视图|撤销|重做/u })).toHaveCount(0)
        const route = area.getByRole('group', { name: '生产主线和条件分支' })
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
        const line = (kind) => legend.locator(`[data-path-meaning="${kind}"]`)
        for (const [kind, label] of Object.entries({
          main: '常规流转 1',
          otherwise: '默认路径 4',
          branch: '条件分支 5',
          exception: '拒绝与异常 1',
          recovery: '恢复与回接 4',
          handoff: '移交包装 1',
        })) await expect(line(kind)).toContainText(label)
        await line('branch').click()
        await line('recovery').click()
        const lit = route.locator('[data-scene-wire][data-connection-focus="lit"]')
        await expect(lit).toHaveCount(9)
        const drawing = area.locator('.erp-scene__drawing')
        await verifyLegendDivider(page, drawing)
        await expect(lit).toHaveCount(9)
        await expect(line('recovery')).toHaveAttribute('aria-pressed', 'true')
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
        await drawing.getByRole('button', { name: '全屏查看生产流程' }).click()
        const exit = drawing.getByRole('button', { name: '退出生产流程全屏' })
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
        const caption = route.locator('g[data-graph-edge][data-connection-focus="lit"]')
        await expect(caption).toHaveAttribute('data-graph-edge', handoffKey)
        await expect(caption.locator('text')).toBeVisible()
        await page.keyboard.press('ArrowRight')
        await expect(lit).toHaveCount(1)
        await expect(lit).not.toHaveAttribute('data-graph-edge', handoffKey)
        await expect(lit).toBeFocused()
        await expect(lit).toHaveCSS('outline-style', 'none')
        await expect(lit).toHaveCSS('stroke-width', '3px')
        await page.keyboard.press('ArrowLeft')
        await expect(lit).toHaveAttribute('data-graph-edge', handoffKey)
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
        await click('读图说明')
        const help = page.getByRole('dialog', { name: '如何读懂业务地图' })
        await expect(help).toContainText('按岗位看交接')
        await page.keyboard.press('Escape')
        await expect(help).toBeHidden()
        await expect(area.locator('[data-design-node]')).toHaveCount(0)
        await page.route('**/__dev/api/qa/testing/flow-proposals/production-cycle', (request) =>
          request.fulfill({ json: { runs: [] } }))
        await route.locator('[data-stage="prepare"]').click()
        const caseTitle = '100 只熊 · 整单案例'
        const caseSource = page.url()
        await click(caseTitle)
        const example = page.getByRole('dialog', { name: caseTitle })
        await expect(example).toContainText('本机近期没有可核对的整单试跑记录')
        const material = example.getByRole('row').filter({ hasText: '交仓库核对' })
        await expect(material).toContainText('缺 30 条')
        await expect(material.getByRole('button')).toHaveCount(0)
        await material.press('Enter')
        await expect(example).toBeVisible()
        await expect(material).toHaveAttribute('aria-selected', 'true')
        await expect(material).toContainText('条件 · ')
        await expect(material).toContainText('结果 · ')
        await expect(page).toHaveURL(caseSource)
        await page.keyboard.press('Escape')
        await expect(example).toBeHidden()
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
        await expect(matrix.locator('[aria-pressed="true"]')).toContainText('补制完工')
        await matrix.getByRole('button', { name: '发起按量返工' }).click()
        await expect(roles).toBeHidden()
        await expect(detail.getByRole('button', { name: '发起按量返工', pressed: true })).toBeVisible()
        await click('逐步试走')
        await click('下一步')
        await expect(detail).toContainText('库存不变')
        await click('下一步')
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
        const sample = area.getByRole('group', { name: '返工库存示例' })
        await sample.getByRole('button', { name: '补制入库 100 只' }).click()
        await expect(detail).toContainText('过账成品入库')
        await sample.getByRole('button', { name: '登记返工 100 只' }).click()
        await expect(detail).toContainText('草稿不扣库存')
        await sample.getByRole('button', { name: '确认扣回 97 只' }).click()
        await expect(detail).toContainText('扣回原批')
        await page.goBack()
        await expect(detail).toContainText('草稿不扣库存')
        await route.locator('[data-stage="receive"]').click()
        await expect(sample).toHaveCount(0)
        await expect(detail.getByRole('heading', { name: '质检与入库' })).toBeVisible()
        const tools = area.getByRole('group', { name: '生产流程视图操作' })
        await page.setViewportSize({ width: 720, height: 768 })
        await checkRoute()
        await expect(tools.locator('[data-diagram-zoom-action="fit-all"]')).toHaveAttribute('aria-pressed', 'true')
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
        await expect(route.locator('[data-stage="prepare"]')).toHaveAttribute('data-destination', 'true')
        await expect(detail.getByText('后续环节 · 核对齐套', { exact: true })).toBeVisible()
        await route.locator('[data-stage="prepare"]').click()
        await expect(route.locator('[data-stage="prepare"]')).toHaveAttribute('aria-pressed', 'true')
        await route.locator('[data-stage="return"]').click()
        await expect(route.locator('[data-destination]')).toHaveCount(0)
        await expect(detail).toContainText('与成品收仓分别办理')
        await assertNoHorizontalOverflow(page)
        await route.locator('[data-stage="replan"]').click()
        await expect(roles).toHaveCount(0)
        const review = area.getByRole('group', { name: '在制变更岗位泳道', exact: true })
        await expect(review.locator('[data-lane]')).toHaveText([ROLE_DISPLAY_NAMES.pmc, '生产经理', '仓库'])
        await expect(review.locator('[data-route] text')).toHaveText(['提交审批', '申请人撤回', '驳回', '批准'])
        await review.getByRole('button', { exact: true, name: '未批准时保留原计划' }).click()
        const declined = detail.getByRole('button', { name: '未批准时保留原计划', pressed: true })
        for (const width of [1024, 1280, 1920]) {
          await page.setViewportSize({ width, height: width === 1920 ? 876 : 720 })
          await page.reload()
          await expect(declined).toBeInViewport({ ratio: 1 })
          if (width === 1280) await expect(review).toBeInViewport({ ratio: 1 })
          await expect(detail.getByText('变更结束 · 原计划有效', { exact: true })).toBeInViewport()
          await expect(detail.getByRole('button', { name: '查看核对齐套' })).toHaveCount(0)
          await assertFitCenter(page, `在制变更岗位泳道/${width}`, true)
          await assertNoHorizontalOverflow(page, '在制变更岗位泳道')
        }
        await click('上一步')
        await expect(review.getByRole('button', { exact: true, name: '生产经理审批变更', pressed: true })).toBeVisible()
        await click('逐步试走')
        await click('驳回')
        await expect(declined).toBeVisible()
        await review.getByRole('button', { exact: true, name: '提交在制变更' }).click()
        await click('申请人撤回')
        await expect(declined).toBeVisible()
        await click('上一步')
        await area.locator('.erp-scene__footer').getByRole('button', { name: '批准后复查齐套' }).click()
        await click('退出试走')
        await expect(detail.getByText('后续环节 · 核对齐套', { exact: true })).toBeVisible()
        await expect(detail).toContainText('物料齐套结果')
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
        await reader.getByRole('tab', { name: /^状态与任务/u }).click()
        const panel = reader.getByRole('tabpanel')
        const graph = panel.getByRole('region', { name: '审批', exact: true }).locator('[data-notation="bpmn"]')
        const legend = graph.getByRole('complementary', { name: '画布图例' })
        const wire = graph.locator('path[data-graph-edge][role="button"]')
        const lit = graph.locator('path[role="button"][data-connection-focus="lit"]')
        const kind = (key) => legend.locator(`[data-path-meaning="${key}"]`)
        const capture = async (name) => {
          if (process.env.STYLE_L1_OUTPUT_DIR) await graph.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/${name}.png`, animations: 'disabled' })
        }
        await expect(wire).toHaveCount(7)
        const layout = graph.locator('.erp-connections')
        await expect(layout).toHaveAttribute('data-split-layout', 'right')
        await page.setViewportSize({ width: 1024, height: 900 })
        await expect(layout).toHaveAttribute('data-split-layout', 'stack')
        await page.setViewportSize({ width: 1920, height: 1080 })
        await expect(layout).toHaveAttribute('data-split-layout', 'right')
        await expect(legend.locator('[data-line-kind="main"]')).toContainText('顺序流 7')
        await expect(kind('main')).toContainText('常规流转 4')
        await expect(kind('passed')).toContainText('通过与放行 1')
        await expect(kind('exception')).toContainText('拒绝与异常 2')
        await expect(graph).not.toContainText('审批路径预览')
        await capture('approval-all')
        await kind('exception').click()
        await expect(lit).toHaveCount(2)
        await expect(legend.locator('.erp-connections__detail')).toHaveCount(0)
        await kind('exception').press('ArrowRight')
        await expect(lit).toHaveCount(1)
        await expect(legend).toContainText('审批决定为拒绝')
        await expect(graph.locator('[data-graph-node="purchase_order_approval"]')).toHaveAttribute('aria-pressed', 'true')
        await capture('approval-selected')
        await kind('exception').press('Escape')
        await expect(lit).toHaveCount(2)
        await wire.first().press('ArrowRight')
        await expect(lit).toBeFocused()
        await expect(lit).toHaveCSS('outline-style', 'none')
        await expect(lit).toHaveCSS('stroke-width', '3px')
        await expect(legend).toBeVisible()
        await wire.first().press('Escape')
        await kind('exception').press('Escape')
        for (const [outcome, other] of [['reject_purchase_order', 'approve_purchase_order'], ['approve_purchase_order', 'reject_purchase_order']]) {
          const branch = graph.locator(`path[role="button"][data-to="${outcome}"]`)
          await branch.press('Enter')
          await expect(graph.locator(`[data-graph-node="${outcome}"]`)).toHaveAttribute('aria-pressed', 'true')
          await expect(graph.locator(`[data-graph-node="${other}"]`)).toHaveAttribute('aria-pressed', 'false')
          await expect(wire).toHaveCount(7)
          await expect(lit).toHaveCount(1)
          await capture(`approval-${outcome}`)
          await branch.press('Escape')
          await expect(lit).toHaveCount(0)
          await expect(legend.locator('.erp-connections__detail')).toHaveCount(0)
        }
        await expect(legend).toBeVisible()
        await reader.getByRole('tab', { name: /^状态/u }).click()
        const state = panel.getByRole('region', { name: '状态', exact: true })
        const action = state.locator('.edgeLabel[data-from="SUBMITTED"][data-to="PASSED"]')
        await action.press('Enter')
        await expect(state.locator('path[data-graph-wire][data-connection-focus="lit"]')).toHaveCount(1)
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
        await expect(page.locator('tr[data-archive-id][aria-selected=true]')).toBeInViewport({ratio:0.98})
        await verifyModelWorkspace(page, assertNoHorizontalOverflow)
        await expect(page.getByRole('combobox', { name: '当前动作' })).toHaveCount(0)
        await views.getByRole('tab',{name:'业务地图与订单履约'}).click()
        await selectModelTool(page, '链路图')
        await expect(page.locator('[data-design-node="map:purchase_to_inventory"]')).toBeVisible()
        await views.getByRole('tab',{name:/建模目录/u}).click()
        await expect(page.locator('tr[data-archive-id]')).toHaveCount(50)
        await page.locator('[data-archive-id="step:purchase_accepted:posts_fact:purchase_lot"]').click()
        const inline = page.locator('[data-selected-node]')
        await expect(inline.getByRole('tabpanel')).toContainText('合格行待入库')
        await inline.getByRole('tab', {name: '规则与异常 (3 DMN)', exact: true}).click()
        await expect(inline.getByRole('table', {name:/采购收货行能否入库/u})).toBeVisible()
        await expect(inline.getByRole('tabpanel')).toContainText('恢复方式')
        await expect(inline.getByRole('button', {name:'核对同一张收货单'})).toHaveCount(0)
        await expect(inline.locator('a[href]')).toHaveCount(0)
        if (process.env.STYLE_L1_OUTPUT_DIR) {
          const original = page.viewportSize()
          await page.setViewportSize({ width: 1920, height: 1080 })
          await waitForFiniteAnimations(page)
          await expect(inline.getByRole('tabpanel')).toContainText('恢复方式')
          await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/workbench-exceptions.png`, animations: 'disabled' })
          await page.setViewportSize(original)
        }
        await inline.getByRole('tab',{name:'状态与任务 (2)'}).click()
        await expect(inline.locator('.erp-model-paths [data-current]')).toHaveCount(2)
        await expect(inline).toContainText('warehouse.inbound.confirm')
        await inline.getByRole('tab', {name: '事实与技术 (2)'}).click()
        await expect(inline.locator('.erp-model-paths')).toHaveCount(0)
        await expect(inline.getByRole('tabpanel')).toContainText('库存批次')
        await expect(inline).toContainText('purchase.post_purchase_receipt')
        await inline.getByRole('tab',{name:/测试与审计/u}).click()
        await expect(inline.getByRole('table', { name: '关联具名验证用例' }).locator('tbody tr')).toHaveCount(9)
        await inline.getByRole('tab',{name:'节点全貌'}).click()
        await expect(inline.getByRole('button', { name: '完整资料' })).toHaveCount(0)
        const panel = inline.getByRole('tabpanel')
        const expectLocal = async (panel) => {
          await expect(panel).toBeVisible()
          await expect(panel.locator('a, [role="link"], [href], [formaction]')).toHaveCount(0)
          await expect(panel.getByRole('button', { name: /在图中定位|核对同一张收货单|查看对方步骤|进入目标链|按单核对/u })).toHaveCount(0)
          await expect(page).toHaveURL(({ pathname, searchParams }) => pathname === '/__dev/flow-explorer' && searchParams.get('library') === 'all')
        }
        await expectLocal(panel)
        await expect(panel.getByRole('region', { name: '输入、办理与结果', exact: true }).getByRole('button', { name: '生成采购应付草稿', exact: true })).toBeVisible()
        await expect(panel.getByRole('region', { name: '场景与履约引用' })).toHaveCount(0)
        await inline.getByRole('tab', { name: /^状态与任务/u }).click()
        await expectLocal(panel)
        const references = panel.getByRole('region', { name: '场景与履约引用' })
        await expect(references).toContainText('场景与履约引用 · 3 处')
        await expect(references.getByText(/^来料检验与材料入库/u)).toBeVisible()
        await expect(references.locator('button, [role="button"], [tabindex]')).toHaveCount(0)
        await views.getByRole('tab',{ name:'版本对比' }).click()
        await expect(page.getByRole('table', { name: '登记流程版本' })).toBeVisible()
        await views.getByRole('tab',{name:/建模目录/u}).click()
        const compact = page.getByLabel('建模目录分页', { exact: true })
        await expect(page.getByRole('button', {name:/对照清单|目录选项/u})).toHaveCount(0)
        await expect(compact).toHaveCount(1)
        await compact.getByRole('button', { name: '下一页' }).click()
        await expect(compact).toContainText('51–100 / 285')
        await expect(page).toHaveURL(({ searchParams }) => searchParams.get('page') === '2')
        await compact.getByRole('button', { name: '下一页' }).dblclick()
        await expect(compact).toContainText('151–200 / 285')
        await compact.getByRole('button', { name: '上一页' }).click()
        await expect(compact).toContainText('101–150 / 285')
        const firstId = await page.locator('tr[data-archive-id]').first().getAttribute('data-archive-id')
        await compact.getByRole('button', { name: /^每页：/u }).click()
        await page.getByRole('dialog', { name: '选择每页' }).getByRole('button', { name: '100 条', exact: true }).click()
        await expect(compact).toContainText('101–200 / 285')
        await expect(page.locator('tr[data-archive-id]')).toHaveCount(100)
        await expect(page.locator('[data-selected-node]')).toHaveAttribute('data-selected-node', firstId)
        await expect(page.getByLabel('节点库展示方式')).toHaveCount(0)
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(page).toHaveURL(({ searchParams: p }) => !p.has('list') && p.get('pageSize') === '100' && p.get('page') === '2')
        await page.reload()
        await expect(compact).toContainText('101–200 / 285')
        await expect(page.locator('[data-selected-node]')).toHaveAttribute('data-selected-node', firstId)
        await expect(page.locator('tr[data-archive-id]')).toHaveCount(100)
        await expect(page.locator('tr[data-archive-id]').first()).toHaveAttribute('data-archive-id', firstId)
        await compact.getByRole('button', { name: /^每页：/u }).click()
        await page.getByRole('dialog', { name:'选择每页' }).getByRole('button', {name:'50 条',exact:true}).click()
        await expect(compact).toContainText('101–150 / 285')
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
            await expect(graph.locator('[data-diagram-zoom-action="fit-all"]')).toHaveAttribute('aria-pressed', 'true')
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
        const checkDiagrams = async (last = /^(节点|对象|环节)全貌$/u) => {
          for (const [tab, chart] of [[/^(节点|对象|环节)全貌$/u, '输入、办理与结果'], [/^(状态与任务|关联状态与分工)/u, '任务与单据关系图']]) {
            await readPane(tab)
            if (chart) await expect(panel.getByRole('region', { name: chart, exact: true })).toBeVisible()
            await checkPane(panel)
          }
          await readPane(last)
        }
        await checkDiagrams()
        const path = order.getByRole('region', { name: '输入、办理与结果', exact: true })
        await expect(path).toHaveAttribute('data-flow-node-count', '4')
        await expect(path).toHaveAttribute('data-flow-edge-count', '3')
        await expect(inline.getByText(/用料财务审核通过/u).filter({ visible: true })).toHaveCount(1)
        await readPane(/^状态与任务/u)
        await expect(order.getByRole('region', { name: '场景与履约引用' })).toBeVisible()
        await readPane('节点全貌')
        const orderUrl = page.url()
        for (const width of [1024, 1920]) {
          await page.setViewportSize({ width, height: 900 })
          await waitForFiniteAnimations(page, { selector: '.erp-archive-reader' })
          for (const label of ['财务批准采购', '按厂商生成的已批准采购单']) {
            await path.getByRole('button', { name: label, exact: true }).press('Enter')
            await expect(page).toHaveURL(orderUrl)
            await expect(order).toBeVisible()
            await expect(path.locator('[data-graph-node][aria-pressed="true"]')).toHaveAttribute('aria-label', '生成厂商采购单')
          }
          await assertNoHorizontalOverflow(page, '标准节点资料')
        }
        await expect(openOrder).toHaveAttribute('aria-selected', 'true')
        const openProfile = async (id, title, last = /^(状态与任务|关联状态与分工)/u) => {
          const url = new URL('/__dev/flow-explorer', page.url())
          url.search = new URLSearchParams({ library: 'all', node: id, page: 2 })
          await page.goto(url.href)
          await expect(page.locator('[data-selected-node]')).toHaveAttribute('data-selected-node', id)
          await expect(inline.getByRole('heading', { name: title, exact: true })).toBeVisible()
          await checkDiagrams(last)
          return panel
        }
        const iqc = await openProfile('step:replacement_receipt:creates_fact_draft:replacement_quality', '补换实点确认后建立逐行 IQC', /^状态与任务/u)
        const state = iqc.getByRole('region', { name: '状态', exact: true })
        const quality = state.getByRole('region', { name: '质量检验状态图', exact: true })
        const receipt = state.getByRole('region', { name: '采购入库状态图', exact: true })
        const samePage = page.url()
        await expect(quality.locator('[data-graph-node][aria-pressed="true"]')).toHaveAttribute('data-graph-node', 'SUBMITTED')
        await expect(receipt.locator('[data-graph-node][aria-pressed="true"]')).toHaveAttribute('data-graph-node', 'DRAFT')
        await quality.locator('.edgeLabel[data-graph-edge="SUBMITTED->PASSED"]').press('Enter')
        await quality.locator('[data-graph-node="PASSED"]').press('Enter')
        await expect(quality.locator('[data-graph-node]')).toHaveCount(5)
        await expect(quality).toHaveAttribute('data-flow-edge-count', '5')
        await expect(receipt.locator('[data-graph-node]')).toHaveCount(3)
        await expect(receipt).toHaveAttribute('data-flow-edge-count', '4')
        await expect(receipt.locator('.edgeLabel[data-graph-edge="POSTED->POSTED"]')).toBeVisible()
        await quality.getByRole('button', { name: '全屏查看质量检验状态图', exact: true }).click()
        await page.getByRole('button', { name: '退出质量检验状态图全屏', exact: true }).click()
        await expect(page).toHaveURL(samePage)
        await expect(quality.getByRole('button', { name: '全屏查看质量检验状态图', exact: true })).toBeFocused()
        await page.setViewportSize({ width: 390, height: 844 })
        await readPane(/^状态与任务/u)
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
        const large = await openProfile('node:finance_payment_process', '收付款审批流程', /^(状态与任务|关联状态与分工)/u)
        const objectGraphs = large.locator('[aria-label="状态"] [data-business-flow]')
        await expect(objectGraphs).toHaveCount(8)
        assert.deepEqual(await objectGraphs.evaluateAll((graphs) => ['flowNodeCount', 'flowEdgeCount'].map((key) =>
          graphs.reduce((sum, graph) => sum + Number(graph.dataset[key]), 0))), [34, 37])
        await expect(large.locator('[aria-label="状态"] [data-flow-edge-count="0"]')).toHaveCount(2)
        const group = await openProfile('node:sales_acceptance', '销售订单受理流程')
        await expect(group.locator('[aria-label="审批"] [data-business-flow]')).toHaveCount(2)
        const production = await openProfile('action:effective_bom:creates_source:production_order:create', '创建生产订单草稿')
        await expect(production.getByRole('region', { name: '场景与履约引用' })).toContainText('下达生产')
        await page.goto(new URL('/__dev/flow-explorer?library=all&pageSize=bad', page.url()).href)
        await page.getByRole('button', { name: '返回建模目录' }).click()
        await expect(page.getByRole('heading', { name: /^建模清单/u })).toBeVisible()
        for (const [id, title] of [
          ['step:purchase_order:creates_fact_draft:purchase_receipt', '登记用料采购到货实点'],
          ['step:purchase_receipt:creates_fact_draft:purchase_quality', '自动建立逐行待检 IQC'],
        ]) {
          const profile = await openProfile(id, title)
          const branches = profile.locator('[aria-label="审批"]')
          await branches.locator('[data-graph-node="reject_purchase_order"]').press('Enter')
          await expect(branches.locator('[data-graph-node="approve_purchase_order"]')).toBeVisible()
          await expect(branches.locator('[data-graph-node="purchase_order_rejected_end"]')).toBeVisible()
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
        await views.getByRole('tab',{ name:'业务地图与订单履约' }).click()
        await selectModelTool(page, '链路图')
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
          url.search = new URLSearchParams({ library: 'all', node: 'step:' + step })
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
        await expect(editor.getByRole('tab', { name: '业务地图与订单履约', exact: true })).toHaveAttribute('aria-selected','true')
        await expect(editor.locator('[data-design-node^="map:"]')).toHaveCount(11)
        await expect(
          editor.locator('header.erp-dev-page-header').getByRole('heading', { name: '建模工作台', level: 1 })
        ).toBeVisible()
        await expect(
          page.getByRole('link', { name: '建模工作台', exact: true })
        ).toHaveAttribute('aria-current', 'page')
        const labels = await page
          .getByRole('group', { name: '业务梳理工作入口', exact: true })
          .getByRole('link')
          .allTextContents()
        assert.deepEqual(labels, ['需求变更', '建模工作台', '规则与事实', '岗位与任务'])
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
        await editor.getByRole('button', { name: '平移画布，使用方向键移动视图' }).press('Control+z')
        assert.deepEqual(await readWorking(), workingBefore)
        assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), readingKey), reading)
        const orderResult = editor.getByRole('complementary', { name: '业务节点查找结果' }).getByRole('button', { name: '查看：销售订单', exact: true })
        await orderResult.click()
        await editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
        await expect(orderResult).toBeFocused()
        await selectModelTool(page, '订单履约')
        await expect(page.getByRole('tab', { name: '订单全流程', exact: true })).toHaveAttribute('aria-selected', 'true')
        await selectModelTool(page, '链路图')
        await expect(
          editor.getByRole('status', { name: '视图保存状态' })
        ).toHaveCount(0)
        assert.deepEqual(await readWorking(), workingBefore)
        await page.reload()
        await expect(editor).toBeVisible()
        assert.deepEqual(await readWorking(), workingBefore)

        await page.goto(new URL(
          '/__dev/status-flows?view=chain&chain=all&flow_stage=incoming_quality&flow_role=purchase',
          page.url()
        ).href)
        const related = page.getByRole('region', { name: '关联业务链', exact: true })
        await expect(related).toContainText('采购下单到入库应付')
        await expect(related.locator('a,button')).toHaveCount(0)
        const source = new URL(page.url())
        await selectModelTool(page, '链路图')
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
        await expect(page).toHaveURL(source.href)
        await expect(related).toContainText('采购下单到入库应付')
        await selectModelTool(page, '链路图')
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

        await page.evaluate((key) => {
          const draft = JSON.parse(sessionStorage.getItem(key))
          delete draft.presentation.layout
          sessionStorage.setItem(key, JSON.stringify(draft))
        }, readingKey)
        await page.reload()
        await expect(layoutTrigger(editor)).toContainText('业务泳道')
        await expect(lanes).toHaveCount(3)
        await expect.poll(focusPositions).not.toEqual(stagePositions)
        await assertNoHorizontalOverflow(page)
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
          await canvas.getByRole('button', { name: '查看步骤：首款、结算与退款', exact: true }).click()
        } else {
          await page.goto(new URL('/__dev/flow-explorer?chain=finance_payment_and_reversal', page.url()).href)
        }
        await expect(canvas).toHaveAttribute('data-view-mode', 'all')
        await expect(canvas).toHaveAttribute('data-reading-layers', allRelationLayers.join(' '))
        await expect(layoutTrigger(page)).toContainText('业务泳道')
        await chooseLayout(page, '阶段排布')
        await expect(layoutTrigger(page)).toContainText('阶段排布')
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
        // 收起后，原窗口的完整画布仍须达到原有读图比例。
        await expect(canvas).toHaveAttribute('data-direction', width === 1920 ? 'TB' : 'LR')
        if (width === 1920) await expect.poll(scale).toBeGreaterThan(0.8)
        const fitWidth = page.getByRole('button', { name: '适配画布宽度', exact: true })
        await fitWidth.click()
        await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(scale).toBeGreaterThan(0.75)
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
        assert.equal(await scale(), readingScale, '展开节点详情保留读图比例')

        const correctionControl = canvas.getByRole('button', { name: '查看连线：收付款单 → 冲正收付款', exact: true })
        await correctionControl.press('Enter')
        const edgeDetails = page.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(edgeDetails).toContainText('冲正收付款')
        await expect(direct).toHaveCount(6)
        await edgeDetails.press('Escape')
        await expect(nodeDetails).toBeVisible()

        await page.getByRole('button', { name: '放大画布', exact: true }).click()
        const pan = canvas.getByRole('button', { name: '平移画布，使用方向键移动视图', exact: true })
        await pan.press('ArrowRight')
        await pan.press('ArrowDown')
        await nodeDetails.press('Escape')
        await expect(payment).toBeFocused()
        await expect(direct).toHaveCount(6)
        await payment.press('Escape')
        await expect(nodes).toHaveCount(23)
        await expect(edges).toHaveCount(30)
        await expect(direct).toHaveCount(0)
        await expect(nodeDetails).toHaveCount(0)
        await page.getByRole('button', { name: '适应画布全图', exact: true }).click()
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
      await chooseGranularity(page, '业务步骤')
      const renderedKinds = await edges.evaluateAll((items) => [...new Set(items.map((item) => item.dataset.wireKind))].sort())
      assert.deepEqual((await legendKeys()).edge, renderedKinds, '切换粒度后图例取自实际连线')
      await chooseChainScope(page, '首款、结算与退款')
      await chooseGranularity(page, '业务步骤')
      await chooseLayout(page, '业务泳道')
      await expect(canvas.locator('[data-path-kind="exception"]').first()).toBeVisible()
      await page.reload()
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(canvas.locator('[data-path-kind="exception"]').first()).toBeVisible()
      await expect(layoutTrigger(page)).toContainText('业务泳道')
      await page.setViewportSize({ width: 1920, height: 1080 })
      const returnToMap = page.getByRole('button', { name: '返回流程图', exact: true })
      const search = page.getByRole('textbox', { name: '搜索本链动作' })
      const list = page.getByRole('table', { name: '当前链路的动作清单' })
      const info = page.getByRole('complementary', { name: '办理条件与结果' })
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
        const type = current.locator('button[data-type]').first()
        await type.click()
        await expect(current.locator('button[aria-pressed=true]')).toHaveCount(2)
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
        await checkActions.click()
        await expect(canvas).toBeHidden()
        await expect(search).toBeFocused()
        const rows = list.locator('tbody tr[data-row-key]')
        await expect(rows).toHaveCount(chain.steps.length)
        await rows.last().press('Enter')
        await expect(info.getByRole('heading')).toHaveText(chain.steps.at(-1).label)
        if (chain.key === 'sales_to_production') {
          await search.fill('未匹配的动作')
          await search.press('Enter')
          await expect(rows).toHaveCount(0)
          await expect(info).toBeHidden()
          await expect(returnToMap).toBeVisible()
          await search.fill('两级审核')
          await search.press('Enter')
          await expect(rows).toHaveCount(1)
          await expect(info).toContainText('工程用料审批为“待财务审核”')
          await search.fill('')
          await search.press('Enter')
          await expect(rows).toHaveCount(chain.steps.length)
          await rows.filter({ hasText: '两级审核' }).click()
          await expect(info).toContainText('待老板审核')
          await expect(list.locator('tr[aria-selected=true]')).toHaveCount(1)
          await waitForFiniteAnimations(page, { selector: '.erp-chain-actions' })
          if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/sales-actions.png` })
          await rows.last().press('Enter')
          const scroll = await page.evaluate(() => window.scrollY)
          await expect(info.getByRole('button', { name: '在图中定位' })).toHaveCount(0)
          await expect(info).toContainText('相同对象的接续动作')
          await expect(info.getByRole('heading')).toHaveText(chain.steps.at(-1).label)
          await expect(rows.last()).toBeFocused()
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll)
        }
        if (chain.key === 'production_to_inventory') {
          await rows.last().scrollIntoViewIfNeeded()
          const scroll = await page.evaluate(() => window.scrollY)
          assert(scroll > 0, '长链的末行需要滚动查阅')
          await rows.last().press('Enter')
          await expect(info.getByRole('heading')).toHaveText(chain.steps.at(-1).label)
          await expect(info.locator('button,a')).toHaveCount(0)
          await expect(rows.last()).toBeFocused()
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll)
          await search.fill('已取消')
          await search.press('Enter')
          await expect(rows).toHaveCount(1)
          await expect(info.getByRole('heading')).toHaveText('冲正退仓入库')
          await rows.press('Enter')
          await expect(info).toContainText('相同对象的接续动作')
          await expect(info.locator('button,a')).toHaveCount(0)
          await expect(search).toHaveValue('已取消')
          await expect(rows).toHaveCount(1)
          await expect(rows).toBeFocused()
          await rows.press('Escape')
        } else {
          await returnToMap.click()
        }
        await expect(canvas).toBeVisible()
        await expect(checkActions).toBeFocused()
        await expect.poll(transform, { message: `${chain.label}核对动作后保留原取景` }).toBe(before)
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
      await chooseGranularity(editor, '业务步骤')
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
      const complete = wholeChain(PRODUCTION_SCENE, allRelationLayers)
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
      await chooseGranularity(editor, '业务步骤')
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
      const stageGraph = wholeChain(PRODUCTION_SCENE, allRelationLayers, 'mainline', 'flow')
      await expect(canvas.locator('[data-design-node]')).toHaveCount(stageGraph.nodes.length)
      const stage = await verifyLabels()
      assert.deepEqual(await steps(), laneSteps, '两种排布使用同一组业务步骤')
      await expect(canvas).toHaveAttribute('data-reading-layers', selectedLayers)
      await page.mouse.move(1, 1)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-steps-stages.png`, animations: 'disabled' })
      await expect(canvas.locator('[data-chain-stage-caption]')).toHaveText(['物料齐套与计划调整', '生产执行与入库'])
      const auxiliary = await canvas.locator('[data-readable-label]').allTextContents()
      const captions = stageGraph.edges.map(businessChainEdgeLabel).filter(Boolean)
      assert.deepEqual(auxiliary.sort(), captions.sort())
      assert(await canvas.locator('[data-readable-label][data-label-placement="inline"]').count() >= 4)
      await expect(canvas.locator('[data-readable-label][data-label-placement="callout"]')).toHaveCount(
        captions.length - await canvas.locator('[data-readable-label][data-label-placement="inline"]').count()
      )
      assert.match(stage[0].d, /^M .+ H [^ ]+$/u)
      await assertStraightWires(forward.locator('.erp-chain-design__edge-hit'), 'LR', 1)
      assert.match(stage[1].d, /^M [\d.]+ [\d.]+ H [\d.]+ Q [\d.]+ [\d.]+ [\d.]+ [\d.]+ V [\d.]+$/u, '侧边审批从下方一次转弯接入复查')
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
      const vertical = await verifyLabels()
      assert.match(vertical[0].d, /^M .+ V [^ ]+$/u)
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
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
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
        const area = element.parentElement.getBoundingClientRect()
        const frames = [...element.querySelectorAll('[data-chain-section]')].map((frame) => frame.getBoundingClientRect())
        const cards = [...element.querySelectorAll('[data-design-node]')].map((card) => card.getBoundingClientRect())
        const routes = [...element.querySelectorAll('[data-design-edge]')].map((edge) => edge.getBoundingClientRect())
        const names = [...element.querySelectorAll('[data-chain-section-trigger] strong')].map((name) => {
          const title = name.parentElement.getBoundingClientRect()
          return {
            pixels: parseFloat(getComputedStyle(name).fontSize) * scale,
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
      const fullDetails = wholeChain('all', allRelationLayers)
      assert.equal(defaultView.nodes, fullDetails.nodes.length)
      assert.equal(defaultView.routes, fullDetails.edges.length)
      await assertPaymentRoutes()
      await expect(editor.getByRole('group', { name: '图形显示' }).getByRole('button', { name: '上下游', exact: true })).toHaveCount(0)
      await expect(sectionLinks).toHaveCount(11)
      const initial = await measure()
      const complete = wholeChain('all', allRelationLayers)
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
      await chooseGranularity(editor, '业务步骤')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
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
      const branches = approval.getByRole('region', { name: '审批', exact: true })
      const paymentState = DEV_FLOW_STATE_CATALOG.flows.find(({ key }) => key === 'fact.finance_payment')
      for (const [decision, target, state, action, successor] of [
        ['通过', '批准收付款', '待审批 → 已批准待入账', 'approve_finance_payment', '收付款执行'],
        ['驳回', '驳回收付款', '待审批 → 已退回', 'reject_finance_payment', '驳回结束'],
      ]) {
        const { guard } = paymentState.transitions.find((transition) => transition.action === action)
        const branch = branches.getByRole('button', { name: target, exact: true })
        await branch.click()
        await expect(approval).toBeVisible()
        await expect(branches.locator('[data-graph-node="approve_finance_payment"]')).toBeVisible()
        await expect(branches.locator('[data-graph-node="reject_finance_payment"]')).toBeVisible()
        await branch.click()
        await paymentRoute('finance_payment_approval', decision === '通过' ? 'approve_finance_payment' : 'reject_finance_payment').press('Enter')
        const relation = editor.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(relation).toContainText(target)
        await expect(relation.getByText(state, { exact: true })).toBeVisible()
        await expect(relation.getByRole('region', { name: '登记条件', exact: true })).toContainText(guard)
        await expect(relation.getByRole('region', { name: '后续登记结果', exact: true })).toContainText(successor)
        await expect(paymentRoute('finance_payment_approval', decision === '通过' ? 'approve_finance_payment' : 'reject_finance_payment')).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(async () => (await measure()).transform).toBe(originalCamera)
        await page.goBack()
      }
      await expect(approvalNode).toHaveAttribute('aria-pressed', 'true')
      assert((await canvas.boundingBox()).width < originalWidth, '侧栏打开后缩小可见区域')
      assert.equal((await measure()).transform, originalCamera, '侧栏打开时保留原图取景')

      const focusHere = approval.getByRole('button', { name: '聚焦此处', exact: true })
      await focusHere.click()
      await expect(canvas).toHaveAttribute('data-map-scope', 'local')
      const focusView = await measure()
      await approval.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(approvalNode).toBeFocused()
      await expect.poll(async () => (await measure()).scale).toBeCloseTo(focusView.scale, 5)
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
      await expect.poll(async () => (await measure()).transform).toBe(originalCamera)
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
        await expect.poll(async () => (await measure()).transform).toBe(originalCamera)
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
      await expect(branches.getByRole('button', { name: '驳回收付款', exact: true })).toBeVisible()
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
      await click('查看步骤：采购拒收处置')
      const currentView = () => canvas.locator('.erp-chain-design__surface').evaluate((el) => [el.parentElement.clientWidth, el.style.transform])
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
      for (const width of [1280, 640]) {
        if (width !== 1280) await page.setViewportSize({ width, height: 720 })
        await expect.poll(visibleOverview, { message: `${width}px 自动取景适配全部关系内容` }).toEqual({ cards: 11, labels: 18, arrows: 18 })
        await assertNoHorizontalOverflow(page)
        console.info(`[workbench-camera] ${width}x720 ${JSON.stringify(await visibleOverview())}`)
        if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/all-relations-fit-${width}.png` })
      }
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(18)
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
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
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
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
      await click('查看步骤：销售受理到生产准备')
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备' })).toBeVisible()
      await chooseLayout(editor, '业务泳道')
      await chooseGranularity(editor, '业务步骤')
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
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('业务步骤')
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
      await expect(legend.locator('.erp-connections__key i')).toHaveCount(3)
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
      await expect(canvas.locator('[data-design-edge="known"][data-muted]').first()).toHaveCSS('opacity', '0.25')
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
      for (const [label, active, other] of [
        ['销售订单受理（审批 + PMC）', direct, engineering],
        ['销售订单受理（审批 + 工程 + PMC）', engineering, direct],
      ]) {
        const variant = details.getByRole('region', { name: label, exact: true })
        await expect(details.locator('[aria-label="审批"]')).toHaveCount(2)
        await variant.locator('[aria-label="审批"] [data-graph-node="activate_sales_order"]').click()
        await expect(approval).toHaveAttribute('aria-pressed', 'true')
        await expect(active).toHaveAttribute('data-highlighted', 'true')
        await expect(other).toHaveAttribute('data-muted', 'true')
        await click('关闭画布说明')
        await expect(approval).toBeFocused()
        assert.deepEqual(await nodePositions(), expandedPositions, '查看流程详情保留共同步骤和两条路径')
        if (active === direct) await openSelectedNode(page)
      }
      await page.reload()
      await expect(approval).toHaveCount(1)
      await expect(direct).toHaveCount(1)
      await expect(engineering).toHaveCount(1)
      await chooseGranularity(editor, '业务步骤')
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
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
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
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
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
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      await assertSingleChainFit()
      assert.deepEqual(await nodePositions(), rearrangedSteps, '刷新恢复泳道布局与步骤坐标')
      await chooseGranularity(editor, '业务步骤')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      await assertNoHorizontalOverflow(page)
      await chooseChainScope(page, '业务全流程地图')
      await chooseGranularity(editor, '业务步骤')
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
      await chooseGranularity(editor, '业务步骤')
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
      const camera = () => surface.evaluate((element) => element.style.transform)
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
          ['业务步骤', '看办理顺序和参与岗位'],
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
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await grain.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/granularity-cards.png` })
      }
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('链路概览')
      await chooseGranularity(editor, '业务步骤')
      await assertFullMapCanvas()
      const fullStepCount = await canvas.locator('[data-design-node]').count()
      const sections = canvas.locator('[data-chain-section]')
      const stepSections = await sections.evaluateAll((items) => items.map((item) => item.dataset.chainSection))
      assert(stepSections.includes('sales_to_production') && stepSections.includes('purchase_to_inventory'))
      await expect(editor.locator('[data-picker="sales-variant"]')).toHaveCount(0)
      await expect(canvas.locator('[data-design-node$=":order_approval"]')).toHaveCount(1)
      await chooseGranularity(editor, '节点明细')
      assert(await canvas.locator('[data-design-node]').count() > fullStepCount, '全流程细档补充各链单据与结果')
      await expect(canvas.locator('[data-design-node$=":purchase_order_approval"]')).toHaveCount(1)
      await expect(canvas.locator('[data-design-node$=":order_approval"]')).toHaveCount(1)
      await page.setViewportSize({ width: 1280, height: 900 })
      await assertFullMapCanvas()
      const detailedCount = editor.getByRole('status', { name: '当前探索范围', exact: true })
      await expect(detailedCount).toHaveText(/^\d{3} 个节点$/u)
      await expect.poll(() => detailedCount.evaluate((summary) => {
        const box = summary.getBoundingClientRect()
        const layout = summary.parentElement.querySelector('[data-picker="layout"]').closest('.erp-choice-popover').getBoundingClientRect()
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
      await expect(editor.getByRole('button', { name: '适应画布全图' })).toHaveAttribute('aria-pressed', 'true')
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
      await click('查看步骤：销售受理到生产准备')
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
      // Single-chain fit may prefer a staged layout. Verify an explicit lane selection and its restoration.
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
      await expect(editor.getByRole('button', { name: '适应画布全图', exact: true })).toHaveAttribute('aria-pressed', 'true')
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
      await chooseGranularity(editor, '业务步骤')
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
      await chooseGranularity(editor, '业务步骤')
      const rejectEdge = canvas.locator('[data-design-edge][data-edge-to$=":reject_purchase_order"]')
      await chooseGranularity(editor, '链路概览')
      await expect(rejectEdge).toHaveCount(0)
      await click('查看步骤：采购下单到入库应付')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(crossChain).toHaveCount(0)
      await expect(rejectEdge).toHaveCount(1)
      await chooseGranularity(editor, '业务步骤')
      await click('适应画布全图')
      const normalPositions = await nodePositions()
      const readScale = () => surface.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)
      const normalScale = await readScale()
      await click('查看节点：自动建立逐行待检 IQC')
      await openSelectedNode(page)
      await expect(card).toBeVisible()
      await expect.poll(readScale).toBe(normalScale)
      await click('适应画布全图')
      await expectCanvasFits(editor)
      const selectedPositions = await nodePositions()
      for (const previous of normalPositions) assert.deepEqual(selectedPositions.find((node) => node.id === previous.id), previous, '原位查看不移动原节点')
      const path = card.getByRole('region', { name: '输入、办理与结果', exact: true })
      await expect(path).toHaveAttribute('data-flow-edge-count', '6')
      await expect(card.getByRole('region', { name: '质量检验状态图', exact: true })).toHaveAttribute('data-graph-status', 'rendered')
      await click('关闭画布说明')
      await click('放大画布')
      const beforeFocus = await camera()
      const iqc = canvas.getByRole('button', { name: '查看节点：自动建立逐行待检 IQC', exact: true })
      await iqc.press('Enter')
      await openSelectedNode(page)
      assert.equal(await camera(), beforeFocus, '点选节点时保留手动镜头')
      await click('聚焦此处')
      await expect(editor.getByRole('button', { name: '回到整体', exact: true })).toHaveCount(0)
      await page.goBack()
      await click('关闭画布说明')
      assert.equal(await camera(), beforeFocus, '聚焦后返回恢复整体镜头与范围')
      await expect(iqc).toBeFocused()
      await expect(canvas.getByRole('button', { name: '查看节点：创建来料纠正检验', exact: true })).toBeVisible()
      // 异常办理动作已随业务步骤显示，用明细层的单据验证按需展开。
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
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(canvas.getByRole('button', { name: '查看节点：来料检验记录', exact: true })).toHaveCount(0)
      await click('适应画布全图')
      await expectCanvasFits(editor)
      await card.getByRole('button', { name: '展开此节点', exact: true }).click()
      await expect(canvas.getByRole('button', { name: '查看节点：来料检验记录', exact: true })).toBeVisible()
      await click('关闭画布说明')
      await click('查看节点：提交采购订单')
      await openSelectedNode(page)
      const approvalGraph = card.getByRole('region', { name: '审批', exact: true })
      await approvalGraph.locator('[data-graph-node="reject_purchase_order"]').click()
      await expect(approvalGraph.locator('[data-graph-node="approve_purchase_order"]')).toBeVisible()
      await expect(approvalGraph.locator('[data-graph-node="purchase_order_rejected_end"]')).toBeVisible()
      await expect(editor.locator('[data-design-edge][data-highlighted][data-edge-to$=":reject_purchase_order"]')).toHaveCount(1)
      await expect(editor.locator('[data-design-edge][data-highlighted][data-edge-to$=":approve_purchase_order"]')).toHaveCount(0)
      assert(await editor.locator('[data-design-edge][data-highlighted] .erp-chain-design__edge').evaluateAll((lines) => lines.every((line) => {
        const markerId = /^url\(#(.+)\)$/.exec(line.getAttribute('marker-end'))?.[1]
        const arrow = document.getElementById(markerId)?.querySelector('path')
        return arrow && getComputedStyle(arrow).fill === getComputedStyle(line).stroke
      })), '所选审批路径的线条与箭头使用同一高亮色')
      await click('关闭画布说明')
      await search.fill('IQC')
      await search.press('Enter')
      await click('查看节点：自动建立逐行待检 IQC')
      await openSelectedNode(page)
      await expect(card.getByText('链路交接', { exact: true })).toHaveCount(0)
      await click('适应画布全图')
      await expectCanvasFits(editor)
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
      await click('查看步骤：销售受理到生产准备')
      await expect(canvas).toHaveAttribute('data-view-mode', 'all')
      await chooseGranularity(editor, '业务步骤')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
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
  await expect(editor.getByRole('button', { name: '适应画布全图', exact: true })).toHaveAttribute('aria-pressed', 'true')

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
  const productionSteps = canvas.getByRole('button', { name: `查看步骤：${production}`, exact: true })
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
  const purchaseCard = canvas.getByRole('button', { name: `查看步骤：${purchase}`, exact: true })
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
  for (const width of [1280, 1440, 1920]) {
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
