import { readFile } from 'node:fs/promises'
import { chooseWorkspaceTool } from './devWorkspaceNavigation.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertFitCenter } from './diagramGeometryScenario.mjs'
import { createQualityGateStyleSummary } from './devQualityGateScenarios.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { QUALITY_GATE_HOOK_FILES } from '../../src/dev-workbench/config/devQualityGateGuide.mjs'

export async function installMissingCoverage(page) {
  await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => route.fulfill({
    json: { status: 'missing', message: '尚未采集覆盖报告' },
  }))
}

const testingMap = (page) => page.getByRole('region', { name: '全项目测试流程', exact: true })
export const testingCategory = (page, label) => testingMap(page).getByRole('button', { name: label, exact: true })
export const testingMenu = (page) => page.getByRole('navigation', { name: '开发页面导航', exact: true })
export const testingPageTabs = (page, title) => page.getByRole('tablist', { name: `${title}视图`, exact: true })
export const testingGuideTab = (page, name) => page.getByRole('tablist', { name: '测试指引内容', exact: true }).getByRole('tab', { name, exact: true })
export async function openTestingGuide(page) {
  const entry = page.locator('.erp-dev-workspace-page').getByRole('tab', { name: '测试指引', exact: true })
  if (!(await entry.isVisible())) {
    await chooseWorkspaceTool(page, '用例与覆盖')
  }
  await entry.click()
  await page.waitForURL((url) => url.pathname === '/__dev/testing' && url.searchParams.get('view') === 'guide')
  await page.getByRole('region', { name: '测试指引', exact: true }).waitFor()
}
export const testingTree = (page) => testingMap(page).getByRole('group', { name: '测试流程脑图', exact: true })

async function assertTestingOverviewTable(page, assert, assertNoHorizontalOverflow) {
  const overview = page.getByRole('main')
  const panel = overview.getByRole('region', { name: '最近验证结果', exact: true })
  const table = panel.getByRole('table', { name: '最近验证结果', exact: true })
  const viewport = page.viewportSize()
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(), ['报告', '结果', '来源', '时间'])
  for (const width of [1280, 1024, 390]) {
    await page.setViewportSize({ ...viewport, width })
    const [body, list] = await Promise.all([panel.boundingBox(), table.boundingBox()])
    const chart = await panel.getByRole('group', { name: '按报告状态筛选' }).boundingBox()
    const heading = await panel.getByRole('heading', { level: 2 }).boundingBox()
    assert(heading.y >= body.y && chart.y >= heading.y + heading.height && list.y >= chart.y + chart.height - 1 && list.y - chart.y - chart.height < 25)
    assert(list.x - body.x <= 2 && body.width - list.width <= 2, `${width}px 总览表头贴合单一内容面`)
    const appearance = await table.getByRole('link').first().evaluate((link) => {
      const style = getComputedStyle(link)
      const sample = document.createElement('span')
      sample.style.color = 'var(--erp-primary)'
      link.after(sample)
      const themeLink = getComputedStyle(sample).color
      sample.remove()
      return { linkColor: style.color, themeLink, weight: style.fontWeight }
    })
    assert.equal(appearance.linkColor, appearance.themeLink, '报告入口使用主题链接色')
    assert.equal(appearance.weight, '500', '报告入口和状态有各自轻量字重')
    await assertNoHorizontalOverflow(page, `验证概览 ${width}px`)
  }
  await page.setViewportSize(viewport)
}

function testingChainBatch(id, generatedAt, entries, freshness = 'historical') {
  const chains = entries.map(([key, status, limit]) => {
    const chain = DEV_FLOW_STATE_CATALOG.businessChains.find((item) => item.key === key)
    const steps = chain.steps.slice(0, limit).map((step, index) => ({
      key: step.key,
      label: step.label,
      number: index + 1,
      status,
      statusLabel: status,
      level: '浏览器回归夹具',
      responsibleRole: '浏览器回归岗位',
      fromLabel: '准备',
      toLabel: '读回',
      observed: '本批执行与读回',
      preconditions: [],
      actions: [],
      results: [],
      facts: [],
      evidence: [],
    }))
    return { key, label: chain.label, summary: chain.summary, steps, stepCount: steps.length, status, statusLabel: status, scenarios: [], evidence: [] }
  })
  const sourceCommit = 'a'.repeat(40)
  const stepStates = {}
  for (const chain of chains) stepStates[chain.status] = (stepStates[chain.status] || 0) + chain.steps.length
  return {
    index: { id, title: id, status: 'ready', generatedAt, sourceCommit, chainKeys: chains.map(({ key }) => key) },
    data: {
      batch: id,
      freshness,
      files: [],
      definitionComparison: {
        status: 'changed',
        chains: entries.map(([key, , limit]) => ({ key, status: limit ? 'changed' : 'unchanged', stepChanges: [], unrecordedSteps: [] })),
      },
      report: {
        title: id,
        generatedAt,
        verdict: '浏览器回归夹具',
        chains,
        scope: {
          sourceCommit,
          customer: 'demo',
          data: '模拟样例',
          mode: '模拟读回',
          terminal: '只读',
          chainCount: chains.length,
          stepCount: chains.reduce((total, chain) => total + chain.stepCount, 0),
          registeredScenarioCount: 0,
          notIncluded: [],
        },
        metrics: { stepStates },
        coverageLimits: [],
        evidence: [],
        findings: [],
        lineage: [],
        createEdit: [],
        mobileActions: [],
        pages: [],
        printing: { templates: [] },
        pdfValidation: { templates: [] },
      },
    },
  }
}

async function verifyProjectChainMap(page, assert, assertNoHorizontalOverflow) {
  const home = '2026-11-26T12:00:00Z'
  const broad = testingChainBatch('broad-fixture', home, [['sales_to_production', 'passed'], ['production_to_inventory', 'passed', 1]])
  const focused = testingChainBatch('focused-fixture', '2026-11-28T12:00:00Z', [['purchase_to_inventory', 'failed', 1]], 'unverified')
  const passedBatch = testingChainBatch('passed-fixture', home, [['purchase_to_inventory', 'passed', 1]], 'unverified')
  passedBatch.data.execution = { status: 'verified', outcome: 'passed', environment: '隔离样例', finishedAt: home }
  const base = '**/__dev/api/qa/business-chain-audit'
  let list = [passedBatch.index]
  let reportUnavailable = false
  const listResponse = (route) => route.fulfill({ json: { batches: list } })
  const reportResponse = (route) => {
    const { searchParams } = new URL(route.request().url())
    const report = [broad, focused, passedBatch].find(({ index }) => index.id === searchParams.get('batch'))
    return route.fulfill({ json: reportUnavailable ? {} : report?.data || {} })
  }
  await page.route(base, listResponse)
  await page.route(`${base}/report?*`, reportResponse)
  try {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.getByText('明细表', { exact: true }).click()
    const recent = page.getByRole('table', { name: '最近验证结果', exact: true })
    const limited = recent.getByText('仅本批 · 1 条链路 · 1/1 环节通过', { exact: true })
    await limited.waitFor()
    assert.equal(await limited.getAttribute('data-tone'), 'warning', '未绑定工作区指纹的实测只证明当批')
    const lanes = page.locator('.erp-dev-receipts__lanes')
    const purchase = lanes.locator('a[href*="chain=purchase_to_inventory"]')
    assert.match(await purchase.innerText(), /待复验/u, '只有一个环节通过不能证明整条链')
    assert.equal(await lanes.locator('[data-recorded="true"]').count(), 1)
    list = [focused.index, broad.index]
    await page.reload({ waitUntil: 'domcontentloaded' })
    await recent.getByText('1 条链路 · 0/1 环节通过 · 1 阻断', { exact: true }).waitFor()
    assert.match(await recent.getByRole('link', { name: '链路实测' }).getAttribute('href'), /batch=focused-fixture$/u)
    assert.equal(await recent.getByText('1 条链路 · 0/1 环节通过 · 1 阻断', { exact: true }).getAttribute('data-tone'), 'error')
    assert.match(await purchase.innerText(), /当批阻断/u)
    assert.match(await purchase.getAttribute('href'), /batch=focused-fixture$/u)
    const recordedStep = page.getByRole('region', { name: '本批实测环节' }).getByRole('link')
    const stepUrl = new URL(await recordedStep.getAttribute('href'), page.url())
    assert.equal(stepUrl.searchParams.get('batch'), focused.index.id)
    assert.equal(stepUrl.searchParams.get('chain'), focused.data.report.chains[0].key)
    assert.equal(stepUrl.searchParams.get('step'), focused.data.report.chains[0].steps[0].key)
    assert.equal(await lanes.locator('[data-recorded="true"]').count(), 1, '只计当前批次')
    assert.match(await lanes.locator('a[href*="chain=sales_to_production"]').getAttribute('href'), /flow-explorer/u)
    await assertTestingOverviewTable(page, assert, assertNoHorizontalOverflow)
    assert.equal(await testingMap(page).count(), 0)
    assert.equal(await page.getByRole('heading', { name: 'Codex 全程执行', exact: true }).count(), 0)
    await openTestingGuide(page)
    await testingGuideTab(page, '链路覆盖与待复验').click()
    const map = page.getByRole('region', { name: '业务链路验证', exact: true })
    const detail = map.locator('#testing-overview-chain-detail')
    const label = (key) => DEV_FLOW_STATE_CATALOG.businessChains.find((chain) => chain.key === key).label
    const card = (key) => map.getByRole('button', { name: label(key), exact: true })
    await map.getByText('历史批次', { exact: true }).waitFor()
    await detail.getByRole('heading').waitFor()
    assert.equal(await map.locator('.erp-dev-testing-chain__row[aria-pressed="true"]').count(), 1)
    await detail.getByRole('button', { name: '返回链路列表' }).press('Escape')
    await map.locator('.erp-dev-testing-chain__row[aria-pressed="true"]:focus').waitFor()
    assert.equal(await detail.isVisible(), true)
    assert.equal(await map.locator('.erp-dev-testing-chain__lanes button').count(), DEV_FLOW_STATE_CATALOG.businessChains.length)
    assert.match(await card('sales_to_production').innerText(), /当批通过/u)
    assert.match(await card('production_to_inventory').innerText(), /待复验/u)
    assert.match(await card('purchase_to_inventory').innerText(), /另有批次回执/u)
    assert.match(await card('inventory_adjustment').innerText(), /暂无回执/u)

    const filters = map.getByRole('group', { name: '链路筛选' })
    const currentSteps = DEV_FLOW_STATE_CATALOG.businessChains.reduce((count, row) => count + row.steps.length, 0)
    assert.equal(await map.locator('.erp-dev-test-track__marks .erp-dev-test-mark').count(), currentSteps)
    await filters.getByRole('button', { name: /^待复验/u }).click()
    await filters.getByRole('button', { name: /^待复验/u, pressed: true }).waitFor()
    assert.equal(await map.locator('.erp-dev-testing-chain__row').count(), 1)
    await filters.getByRole('button', { name: /^查证据缺口/u }).click()
    await filters.getByRole('button', { name: /^查证据缺口/u, pressed: true }).waitFor()
    await card('purchase_to_inventory').waitFor()
    await card('production_to_inventory').waitFor()
    assert.equal(await card('sales_to_production').count(), 0)
    await filters.getByRole('button', { name: /^全部/u }).click()
    await card('sales_to_production').waitFor()

    await card('production_to_inventory').press('Enter')
    await detail.getByText(/1 \/ \d+ 个当前环节有记录/u).waitFor()
    assert.equal(await detail.getByRole('button', { name: '按需核对可领量和缺口', exact: true }).count(), 1)
    assert.equal(await detail.getByRole('button', { name: '调整未开工计划或换料', exact: true }).count(), 0)
    await detail.getByText('调整未开工计划或换料', { exact: true }).waitFor()
    const step = detail.getByRole('button', { name: '按需核对可领量和缺口', exact: true })
    await step.press('Enter')
    const drawer = page.getByRole('dialog', { name: '按需核对可领量和缺口', exact: true })
    const evidence = drawer.getByRole('region', { name: '本批交接路径' })
    await evidence.getByText('本批执行与读回', { exact: true }).waitFor()
    await evidence.getByText('预期结果', { exact: true }).waitFor()
    await evidence.getByText('事实边界', { exact: true }).waitFor()
    assert.equal(await drawer.getByRole('button', { name: '查看步骤证据' }).count(), 0)
    await drawer.locator('.app-panel-close').press('Escape')
    await drawer.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '按需核对可领量和缺口')

    await card('purchase_to_inventory').click()
    await detail.getByRole('button', { name: '切换到该链路最近批次', exact: true }).click()
    await map.getByText('尚不能确认受测版本与当前工作区一致', { exact: true }).waitFor()
    assert.match(await card('purchase_to_inventory').innerText(), /当批阻断/u)
    assert.match(await card('sales_to_production').innerText(), /另有批次回执/u)
    assert.equal(await card('purchase_to_inventory').getAttribute('aria-pressed'), 'true')
    assert.equal(await detail.getByRole('heading').evaluate((element) => document.activeElement === element), true)

    reportUnavailable = true
    await card('sales_to_production').click()
    await detail.getByRole('button', { name: '切换到该链路最近批次', exact: true }).click()
    await map.getByText('所选批次报告读取失败', { exact: true }).waitFor()
    assert.equal(await map.locator('.erp-dev-test-track').count(), 0, '失败后不沿用旧批次的环节图')
    assert.equal(await map.getByText('当批阻断', { exact: true }).count(), 0)
    reportUnavailable = false
    await map.getByRole('button', { name: '重试读取', exact: true }).click()
    await map.getByText('历史批次', { exact: true }).waitFor()
    assert.equal(await card('sales_to_production').getAttribute('aria-pressed'), 'true')
    await waitForFiniteAnimations(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await waitForFiniteAnimations(page)
    await assertNoHorizontalOverflow(page, '390px 业务链路图与环节详情')
    await page.setViewportSize({ width: 1440, height: 900 })

    list = []
    await page.reload({ waitUntil: 'domcontentloaded' })
    await map.getByText('暂无链路实测回执', { exact: true }).waitFor()
    assert.equal(await map.locator('.erp-dev-testing-chain__lanes button').count(), DEV_FLOW_STATE_CATALOG.businessChains.length)
  } finally {
    await page.unroute(base, listResponse)
    await page.unroute(`${base}/report?*`, reportResponse)
  }
}

export async function verifyTestingOverview(page, assert, assertNoHorizontalOverflow) {
  await verifyProjectChainMap(page, assert, assertNoHorizontalOverflow)
  await testingGuideTab(page, '全项目测试流程').click()
  const map = testingMap(page)
  await map.getByRole('group', { name: '提交与推送主线' }).waitFor()
  await map.getByRole('button', { name: '目录脑图', exact: true }).click()
  const tree = testingTree(page)
  const topic = map.locator('#project-testing-process-detail')
  const branches = tree.getByRole('list', { name: '验证分类', exact: true }).getByRole('button')
  const processBranch = tree.getByRole('list', { name: '流程或专题', exact: true })
  const stepBranch = tree.getByRole('list', { name: '验证步骤', exact: true })
  await branches.first().waitFor()
  assert.equal(await map.getByRole('button', { name: '全项目测试源码', exact: true }).count(), 0)
  assert.equal(await testingMenu(page).getByRole('link', { name: '测试源码', exact: true }).count(), 0)
  assert.deepEqual(await branches.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label'))), ['选测、Hook 与门禁', '数据准备与隔离', '业务链与场景', '关键规则与用例', '专项验证与压力', '手工验收与真机', '目标环境与证据'])
  await processBranch.getByRole('button', { name: '从改动到质量证据', exact: true, expanded: true }).waitFor()
  await stepBranch.getByRole('button', { name: '按改动选测', exact: true }).waitFor()
  for (const level of ['group', 'process', 'step']) {
    await tree.locator(`[data-connection-level='${level}']`).first().waitFor({ state: 'attached' })
  }
  await assertFitCenter(page, '测试流程脑图', true)
  const horizontalOrder = await tree.evaluate((element) => {
    const leftEdges = ['[data-map-node=root]', '[data-map-level=group]', '[data-map-level=process]', '[data-map-level=step]']
      .map((selector) => element.querySelector(selector).getBoundingClientRect().left)
    return leftEdges.every((edge, index) => index === 0 || edge > leftEdges[index - 1])
  })
  assert.equal(horizontalOrder, true)
  const viewer = map.locator('.erp-dev-visualization__figure')
  await viewer.locator('[data-diagram-zoom-action="zoom-in"]').click()
  assert.equal(await viewer.locator('[data-diagram-zoom-label]').innerText(), '120%')
  assert.equal(await topic.isVisible(), false)
  const writes = []
  const onRequest = (request) => {
    if (request.url().includes('/__dev/api/') && !['GET', 'HEAD'].includes(request.method())) writes.push(request.url())
  }
  page.on('request', onRequest)
  try {
    await processBranch.getByRole('button', { name: 'Hook 入口与实际检查', exact: true }).press('Enter')
    await processBranch.getByRole('button', { name: 'Hook 入口与实际检查', exact: true, expanded: true }).waitFor()
    const hookStepCount = Object.values(QUALITY_GATE_HOOK_FILES).reduce((count, item) => count + item.steps.length, 0)
    assert.equal(await stepBranch.getByRole('button').count(), hookStepCount)
    assert.equal(await stepBranch.evaluate((element) => element.scrollHeight > element.clientHeight), true)
    const lastHookStep = stepBranch.getByRole('button').last()
    await lastHookStep.scrollIntoViewIfNeeded()
    await page.waitForFunction(() => {
      const graph = document.querySelector('.erp-dev-testing-process-map__graph')
      const nodes = [...graph.querySelectorAll('[data-map-level="step"]')]
      const last = nodes.at(-1).getBoundingClientRect()
      return [...graph.querySelectorAll('path[data-connection-level="step"]')].some((wire) => {
        const end = wire.getPointAtLength(wire.getTotalLength()).matrixTransform(wire.getScreenCTM())
        return Math.abs(end.x - last.left) < 1 && end.y >= last.top && end.y <= last.bottom
      })
    })
    const [treeDownload] = await Promise.all([
      page.waitForEvent('download'),
      viewer.locator('[data-diagram-export-action]').click(),
    ])
    const treeFile = await readFile(await treeDownload.path(), 'utf8')
    assert.equal(treeFile.match(/data-map-level="step"/gu)?.length, hookStepCount)
    assert.equal(treeFile.match(/data-connection-level="step"/gu)?.length, hookStepCount)
    await viewer.locator('[data-diagram-fullscreen-action="open"]').click()
    await viewer.locator('[data-diagram-fullscreen-action="close"]').waitFor()
    await lastHookStep.press('Enter')
    await topic.getByRole('region', { name: '步骤详情', exact: true }).waitFor()
    await page.waitForFunction(() => !document.fullscreenElement && document.activeElement?.tagName === 'H4')
    assert.equal(await viewer.locator('[data-diagram-zoom-label]').innerText(), '120%')
    await viewer.locator('[data-diagram-zoom-action="fit-all"]').click()
    await page.goBack()
    assert.equal(await lastHookStep.evaluate((element) => element === document.activeElement), true)
    await lastHookStep.press('Escape')
    await topic.waitFor({ state: 'hidden' })
    await testingCategory(page, '目标环境与证据').click()
    await processBranch.getByRole('button', { name: '固定目标环境验证', exact: true }).click()
    await stepBranch.getByRole('button', { name: '目标预检与身份核对', exact: true }).click()
    const preflight = topic.getByRole('region', { name: '步骤详情', exact: true })
    await preflight.getByText('查目标环境运行回执', { exact: true }).waitFor()
    await preflight.getByText('查固定版本交付合同', { exact: true }).waitFor()
    assert.doesNotMatch(await preflight.textContent(), /发布门禁\.md|部署约定\.md/u)
    assert.equal(await preflight.locator('[data-source-reference], .ant-typography-copy').count(), 0)
    await testingCategory(page, '数据准备与隔离').press('Enter')
    const dataProcess = processBranch.getByRole('button', { name: '登记的测试数据准备', exact: true })
    await dataProcess.waitFor()
    assert.equal(await stepBranch.count(), 0)
    await dataProcess.press('Enter')
    await stepBranch.getByRole('button').first().waitFor()
    const search = map.getByRole('textbox', { name: '搜索项目测试流程', exact: true })
    await search.fill('没有这个检查点XYZ')
    await search.press('Enter')
    await map.getByText('没有匹配的测试步骤', { exact: true }).waitFor()
    await search.fill('真实出货后生成应收')
    await search.press('Enter')
    await map.getByRole('button', { name: /^业务链与场景 .*真实出货后生成应收或发票草稿$/u }).first().click()
    const step = topic.getByRole('region', { name: '步骤详情', exact: true })
    await step.getByText('对应回执', { exact: true }).waitFor()
    assert.equal(await testingCategory(page, '业务链与场景').getAttribute('aria-expanded'), 'true')
    assert.equal(await processBranch.getByRole('button', { expanded: true }).count(), 1)
    assert.equal(await stepBranch.getByRole('button', { name: '真实出货后生成应收或发票草稿', exact: true, pressed: true }).count(), 1)
    for (const label of ['前置条件', '操作', '预期结果']) assert.equal(await step.getByText(label, { exact: true }).count(), 1)
    const relatedButton = step.locator('[aria-label="关联步骤与场景"] button').first()
    await relatedButton.click()
    await page.waitForFunction(() => document.activeElement?.tagName === 'H4')

    const namedCase = 'TestPurchaseReceiptJSONRPCWarehouseScopeAndIdempotentReadback'
    await search.fill(namedCase)
    await search.press('Enter')
    await map.getByRole('button', { name: `关键规则与用例 · 合格行入库与异常收尾 · ${namedCase}`, exact: true }).click()
    await step.getByText(namedCase, { exact: true }).first().waitFor()
    assert.doesNotMatch(await step.textContent(), /jsonrpc_purchase_receipt_access_test\.go/u)
    assert.equal(await step.locator('[data-source-reference], .ant-typography-copy').count(), 0)
    const caseReceipt = step.getByRole('button', { name: '查该用例的执行证据', exact: true })
    await caseReceipt.press('Enter')
    const caseReader = page.getByRole('dialog', { name: '查该用例的执行证据', exact: true })
    await caseReader.locator('.erp-dev-business-rules__tests > h3').waitFor()
    await caseReader.getByRole('table', { name: '合格行入库与异常收尾具名用例' }).getByRole('rowheader', { name: namedCase, exact: true }).waitFor()
    assert.doesNotMatch(await caseReader.textContent(), /jsonrpc_purchase_receipt_access_test\.go/u)
    assert.equal(await caseReader.locator('[data-source-reference], .ant-typography-copy').count(), 0)
    await page.keyboard.press('Escape')
    await caseReader.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === '查该用例的执行证据')
    assert.equal(await search.inputValue(), namedCase)

    const rootButton = map.getByRole('button', { name: '测试流程总览', exact: true })
    await rootButton.click()
    await page.waitForFunction(() => document.querySelector('input[aria-label="搜索项目测试流程"]')?.value === '')
    assert.equal(await topic.isVisible(), false)
    const url = page.url()
    await testingGuideTab(page, '工具与框架').click()
    await page.locator('.erp-dev-test-source h3').waitFor()
    await page.getByRole('table', { name: '工具与证据对照' }).waitFor()
    await page.goBack()
    await map.waitFor()
    assert.equal(page.url(), url)
    assert.deepEqual(writes, [])
  } finally {
    page.off('request', onRequest)
  }
  await assertNoHorizontalOverflow(page, '可视化测试验证总览')
}

export async function installTestingFixtures(page) {
  await page.route('**/__dev/api/qa/quality-gates', (route) => route.fulfill({ json: createQualityGateStyleSummary('idle') }))
  await installMissingCoverage(page)
}

export async function verifyGitlabEntry(page, assert, assertNoHorizontalOverflow) {
  const link = page.getByRole('link', { name: 'GitLab 流水线', exact: true })
  await link.waitFor()
  assert.equal(await link.count(), 1)
  assert.equal(await link.getAttribute('href'), 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines?ref=main')
  const trigger = page.getByRole('button', { name: '更多 GitLab 入口', exact: true })
  const menu = page.getByRole('menu', { name: 'GitLab 快捷入口', exact: true })
  const original = page.url()
  await trigger.press('Enter')
  await menu.waitFor()
  assert.equal(await menu.getByRole('link').count(), 6)
  await menu.locator('a:focus').waitFor()
  await page.keyboard.press('End')
  await menu.getByRole('link', { name: '制品仓库', exact: true }).and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await trigger.evaluate((button) => document.activeElement === button), true)
  assert.equal(page.url(), original)
  assert.equal(await page.getByText(/重新读取 CI|历史流水线|当前提交尚无 CI/u).count(), 0)
  await page.getByRole('region', { name: '最近验证结果' }).waitFor()
  await assertNoHorizontalOverflow(page, '统一 GitLab 入口')
}
