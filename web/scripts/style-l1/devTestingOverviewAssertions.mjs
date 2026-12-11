import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { createQualityGateStyleSummary } from './devQualityGateScenarios.mjs'
import { installDeliverySummaryRoute } from './devVersionCenterScenarios.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { QUALITY_GATE_HOOK_FILES } from '../../src/dev-workbench/config/devQualityGateGuide.mjs'
import { ciCriticalPath } from '../../src/dev-workbench/config/devCiCriticalPath.mjs'
import { projectCiTopology } from '../../dev-server/devCiTopology.mjs'

const testingMap = (page) => page.getByRole('region', { name: '全项目测试流程', exact: true })
export const testingCategory = (page, label) => testingMap(page).getByRole('button', { name: label, exact: true })
export const testingMenu = (page) => page.getByRole('group', { name: '质量验证工作入口', exact: true })
export const testingPageTabs = (page, title) => page.getByRole('tablist', { name: `${title}视图`, exact: true })
export const testingGuideTab = (page, name) => page.getByRole('tablist', { name: '测试指引内容', exact: true }).getByRole('tab', { name, exact: true })
export async function openTestingGuide(page) {
  const entry = page.locator('header.erp-dev-testing-header').getByRole('link', { name: '测试指引', exact: true })
  if (!(await entry.isVisible())) {
    await testingMenu(page).getByRole('link', { name: '验证总览', exact: true }).click()
  }
  await entry.click()
  await page.waitForURL((url) => url.pathname === '/__dev/testing' && url.searchParams.get('view') === 'guide')
  await page.getByRole('region', { name: '测试指引', exact: true }).waitFor()
}
export const testingTree = (page) => testingMap(page).getByRole('group', { name: '测试流程脑图', exact: true })

async function assertTestingOverviewTable(page, assert, assertNoHorizontalOverflow) {
  const overview = page.getByRole('main')
  const panel = overview.getByRole('tabpanel', { name: 'CI 结果', exact: true })
  const table = panel.getByRole('table', { name: '最近验证结果', exact: true })
  const viewport = page.viewportSize()
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(), ['报告', '结果', '来源', '时间'])
  for (const width of [1280, 1024, 390]) {
    await page.setViewportSize({ ...viewport, width })
    const [body, list] = await Promise.all([panel.boundingBox(), table.boundingBox()])
    assert(list.x - body.x <= 2 && list.y - body.y <= 2 && body.width - list.width <= 2, `${width}px 总览表头贴合单一内容面`)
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
    await assertNoHorizontalOverflow(page, `测试总览 ${width}px`)
  }
  await page.setViewportSize(viewport)
}

function testingChainBatch(id, generatedAt, entries, freshness = 'historical') {
  const chains = entries.map(([key, status, limit]) => {
    const chain = DEV_FLOW_STATE_CATALOG.businessChains.find((item) => item.key === key)
    const steps = chain.steps.slice(0, limit).map((step, index) => ({
      key: step.key, label: step.label, number: index + 1, status, statusLabel: status,
      level: '浏览器回归夹具', responsibleRole: '浏览器回归岗位', fromLabel: '准备', toLabel: '读回',
      observed: '本批执行与读回', preconditions: [], actions: [], results: [], facts: [], evidence: [],
    }))
    return { key, label: chain.label, summary: chain.summary, steps, stepCount: steps.length, status, statusLabel: status, scenarios: [], evidence: [] }
  })
  const sourceCommit = 'a'.repeat(40)
  const stepStates = {}
  for (const chain of chains) stepStates[chain.status] = (stepStates[chain.status] || 0) + chain.steps.length
  return {
    index: { id, title: id, status: 'ready', generatedAt, sourceCommit, chainKeys: chains.map(({ key }) => key) },
    data: {
      batch: id, freshness, files: [],
      definitionComparison: {
        status: 'changed',
        chains: entries.map(([key, , limit]) => ({ key, status: limit ? 'changed' : 'unchanged', stepChanges: [] })),
      },
      report: {
        title: id, generatedAt, verdict: '浏览器回归夹具', chains,
        scope: {
          sourceCommit, customer: 'demo', data: '模拟样例', mode: '模拟读回', terminal: '只读',
          chainCount: chains.length, stepCount: chains.reduce((total, chain) => total + chain.stepCount, 0),
          registeredScenarioCount: 0, notIncluded: [],
        },
        metrics: { stepStates }, coverageLimits: [], evidence: [], findings: [],
        lineage: [], createEdit: [], mobileActions: [], pages: [],
        printing: { templates: [] }, pdfValidation: { templates: [] },
      },
    },
  }
}

async function verifyProjectChainMap(page, assert, assertNoHorizontalOverflow) {
  const home = '2026-11-26T12:00:00Z'
  const broad = testingChainBatch('broad-fixture', home, [['sales_to_production', 'passed'], ['production_to_inventory', 'passed', 1]])
  const focused = testingChainBatch('focused-fixture', '2026-11-28T12:00:00Z', [['purchase_to_inventory', 'failed', 1]], 'unverified')
  const base = '**/__dev/api/qa/business-chain-audit'
  let list = [focused.index, broad.index]
  let reportUnavailable = false
  const listResponse = (route) => route.fulfill({ json: { batches: list } })
  const reportResponse = (route) => {
    const { searchParams } = new URL(route.request().url())
    const report = [broad, focused].find(({ index }) => index.id === searchParams.get('batch'))
    return route.fulfill({ json: reportUnavailable ? {} : report?.data || {} })
  }
  await page.route(base, listResponse)
  await page.route(`${base}/report?*`, reportResponse)
  try {
    await page.reload({ waitUntil: 'domcontentloaded' })
    const recent = page.getByRole('table', { name: '最近验证结果', exact: true })
    await recent.getByText('1 条链路 · 0/1 环节通过 · 1 阻断', { exact: true }).waitFor()
    assert.match(await recent.getByRole('link', { name: '链路实测' }).getAttribute('href'), /batch=focused-fixture$/u)
    assert.equal(await recent.getByText('1 条链路 · 0/1 环节通过 · 1 阻断', { exact: true }).getAttribute('data-tone'), 'error')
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
    assert.equal(await map.locator('.erp-dev-testing-chain__lanes button').count(), DEV_FLOW_STATE_CATALOG.businessChains.length)
    assert.match(await card('sales_to_production').innerText(), /当批通过/u)
    assert.match(await card('production_to_inventory').innerText(), /待复验/u)
    assert.match(await card('purchase_to_inventory').innerText(), /另有批次回执/u)
    assert.match(await card('inventory_adjustment').innerText(), /暂无回执/u)

    await card('production_to_inventory').press('Enter')
    await detail.getByText(/1 \/ \d+ 个当前环节有记录/u).waitFor()
    assert.equal(await detail.getByRole('button', { name: '核对可领量和缺口', exact: true }).count(), 1)
    assert.equal(await detail.getByRole('button', { name: '调整未开工计划或换料', exact: true }).count(), 0)
    await detail.getByText('调整未开工计划或换料', { exact: true }).waitFor()
    const step = detail.getByRole('button', { name: '核对可领量和缺口', exact: true })
    await step.press('Enter')
    const drawer = page.getByRole('dialog', { name: '核对可领量和缺口', exact: true })
    await drawer.getByText('本批执行与读回', { exact: true }).first().waitFor()
    await page.keyboard.press('Escape')
    await drawer.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '核对可领量和缺口')

    await card('purchase_to_inventory').click()
    await detail.getByRole('button', { name: '切换到该链路最近批次', exact: true }).click()
    await map.getByText('当前源码一致性未证明', { exact: true }).waitFor()
    assert.match(await card('purchase_to_inventory').innerText(), /当批阻断/u)
    assert.match(await card('sales_to_production').innerText(), /另有批次回执/u)
    assert.equal(await card('purchase_to_inventory').getAttribute('aria-expanded'), 'true')
    assert.equal(await detail.getByRole('heading').evaluate((element) => document.activeElement === element), true)

    reportUnavailable = true
    await card('sales_to_production').click()
    await detail.getByRole('button', { name: '切换到该链路最近批次', exact: true }).click()
    await map.getByText('所选批次报告读取失败', { exact: true }).waitFor()
    assert.equal(await map.getByText('当批阻断', { exact: true }).count(), 0)
    reportUnavailable = false
    await map.getByRole('button', { name: '重试读取', exact: true }).click()
    await map.getByText('历史批次', { exact: true }).waitFor()
    assert.equal(await card('sales_to_production').getAttribute('aria-expanded'), 'true')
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
  const tree = testingTree(page)
  const topic = map.locator('#project-testing-process-detail')
  const branches = tree.getByRole('list', { name: '验证分类', exact: true }).getByRole('button')
  const processBranch = tree.getByRole('list', { name: '流程或专题', exact: true })
  const stepBranch = tree.getByRole('list', { name: '验证步骤', exact: true })
  await branches.first().waitFor()
  assert.equal(await map.getByRole('button', { name: '全项目测试源码', exact: true }).count(), 0)
  assert.equal(await testingMenu(page).getByRole('link', { name: '测试源码', exact: true }).count(), 0)
  assert.deepEqual(await branches.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label'))), ['选测、Hook 与门禁', 'GitLab CI 作业', '数据准备与隔离', '业务链与场景', '关键规则与用例', '专项验证与压力', '手工验收与真机', '目标环境与证据'])
  await processBranch.getByRole('button', { name: '从改动到质量证据', exact: true, expanded: true }).waitFor()
  await stepBranch.getByRole('button', { name: '按改动选测', exact: true }).waitFor()
  for (const level of ['group', 'process', 'step']) {
    await tree.locator(`[data-connection-level='${level}']`).first().waitFor({ state: 'attached' })
  }
  const horizontalOrder = await tree.evaluate((element) => {
    const leftEdges = ['[data-map-node=root]', '[data-map-level=group]', '[data-map-level=process]', '[data-map-level=step]']
      .map((selector) => element.querySelector(selector).getBoundingClientRect().left)
    return leftEdges.every((edge, index) => index === 0 || edge > leftEdges[index - 1])
  })
  assert.equal(horizontalOrder, true)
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
    await lastHookStep.press('Enter')
    await topic.getByRole('region', { name: '步骤详情', exact: true }).waitFor()
    await topic.getByRole('button', { name: '返回选中步骤', exact: true }).click()
    assert.equal(await lastHookStep.evaluate((element) => element === document.activeElement), true)
    await lastHookStep.press('Escape')
    await topic.waitFor({ state: 'hidden' })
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
    await step.getByLabel('来源文件', { exact: true }).getByText('jsonrpc_purchase_receipt_access_test.go', { exact: true }).waitFor()
    const caseReceipt = step.getByRole('button', { name: '查该用例的执行证据', exact: true })
    await caseReceipt.press('Enter')
    const caseReader = page.getByRole('dialog', { name: '查该用例的执行证据', exact: true })
    await caseReader.getByRole('table', { name: '合格行入库与异常收尾具名用例' }).getByRole('rowheader', { name: namedCase, exact: true }).waitFor()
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

function testingCiFixture() {
  const summary = createQualityGateStyleSummary()
  const go = summary.serverEvidence.jobs.find(({ name }) => name === 'quality_server_test_build')
  summary.serverEvidence.reports.coverage.push({ job: go.name, percent: 52, url: go.url, artifactUrl: null })
  return summary
}

export async function installTestingCiFixtures(page, { withTopology = false } = {}) {
  const summary = testingCiFixture()
  if (withTopology) {
    const { serverEvidence } = summary
    const source = await readFile(new URL('../../../.gitlab-ci.yml', import.meta.url), 'utf8')
    serverEvidence.topology = projectCiTopology(source, serverEvidence.jobs.map(({ name }) => name))
    const path = ciCriticalPath(serverEvidence.topology, serverEvidence.jobs)
    if (!path) throw new Error('所登记的 CI 浏览器夹具需具备完整依赖和耗时')
    serverEvidence.pipeline.durationMs = Math.max(serverEvidence.pipeline.durationMs, path.durationMs)
  }
  await page.route('**/__dev/api/qa/quality-gates', (route) => route.fulfill({ json: summary }))
  await page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => route.fulfill({ json: { status: 'missing' } }))
  return summary
}

export async function verifyDefaultTestingCiPath(page, summary, assert, assertNoHorizontalOverflow) {
  const { topology, jobs } = summary.serverEvidence
  const { chain } = ciCriticalPath(topology, jobs)
  const path = page.getByRole('list', { name: 'GitLab CI 关键路径作业', exact: true })
  const tabs = page.getByRole('tablist', { name: '流水线图表', exact: true })
  await tabs.getByRole('tab', { name: '关键路径', selected: true }).waitFor()
  await path.getByRole('button').last().waitFor()
  assert.deepEqual(await path.getByRole('button').evaluateAll((nodes) => nodes.map((node) => node.title)), chain)
  const viewport = page.viewportSize()
  for (const [width, height] of [[1920, 818], [1024, 768]]) {
    await page.setViewportSize({ width, height })
    const allVisible = await path.getByRole('button').evaluateAll((nodes) => nodes.every((node) => {
      const box = node.getBoundingClientRect()
      const name = node.querySelector('strong')
      return box.bottom <= window.innerHeight && name.scrollWidth <= name.clientWidth + 1 && name.scrollHeight <= name.clientHeight + 1
    }))
    assert(allVisible, `${width}×${height} 的默认首屏显示关键路径全部可读作业`)
    await assertNoHorizontalOverflow(page, 'CI 关键路径首屏')
    if (width === 1920 && process.env.STYLE_L1_OUTPUT_DIR) {
      await page.screenshot({ path: join(process.env.STYLE_L1_OUTPUT_DIR, 'quality-ci-key-path-fixture-1920x818.png'), animations: 'disabled' })
    }
  }
  await path.getByRole('button').first().click()
  const guide = page.getByRole('dialog')
  await guide.waitFor()
  await guide.getByRole('button', { name: '关闭', exact: true }).click()
  await guide.waitFor({ state: 'hidden' })
  await tabs.getByRole('tab', { name: '作业依赖图', exact: true }).click()
  await tabs.getByRole('tab', { name: '作业依赖图', exact: true, selected: true }).waitFor()
  const dependencyCanvas = page.getByRole('region', { name: 'GitLab CI 作业依赖图画布', exact: true })
  await dependencyCanvas.locator('g.node.diagramFocus').first().waitFor()
  assert.equal(await dependencyCanvas.locator('g.node.diagramFocus').count(), chain.length)
  await tabs.getByRole('tab', { name: '等待与执行耗时', exact: true }).click()
  await page.getByRole('table', { name: 'CI 作业等待与耗时', exact: true }).waitFor()
  await page.setViewportSize(viewport)
}

export async function verifyTestingCiResults(page, assert, assertNoHorizontalOverflow) {
  const tree = testingMap(page)
  const topic = tree.locator('#project-testing-process-detail')
  const search = tree.getByRole('textbox', { name: '搜索项目测试流程', exact: true })
  const writes = []
  const targetReads = []
  const ciReads = []
  const onRequest = (request) => {
    if (request.url().includes('/__dev/api/') && !['GET', 'HEAD'].includes(request.method())) writes.push(request.url())
    if (request.url().includes('/__dev/api/delivery')) targetReads.push(request.url())
    if (new URL(request.url()).pathname === '/__dev/api/qa/quality-gates') ciReads.push(request.url())
  }
  const summary = testingCiFixture()
  let response = summary
  await page.route('**/__dev/api/qa/quality-gates', (route) => route.fulfill({ json: response }))
  page.on('request', onRequest)
  try {
    const ciLink = testingMenu(page).getByRole('link', { name: 'CI 与门禁', exact: true })
    assert.equal(await testingMenu(page).getByRole('link', { name: 'CI 测试结果', exact: true }).count(), 0)
    const overviewTabs = testingPageTabs(page, '测试总览')
    await overviewTabs.getByRole('tab', { name: 'CI 结果', exact: true }).click()
    const latest = page.getByRole('main').getByRole('table', { name: '最近验证结果', exact: true })
    const passed = latest.getByText('完整 CI 通过', { exact: true })
    await passed.waitFor()
    assert.equal(await passed.getAttribute('data-tone'), 'success')
    const recentCiLink = latest.getByRole('link', { name: 'CI 与服务器', exact: true })
    assert.equal(await recentCiLink.getAttribute('href'), '/__dev/testing?view=server')
    await assertTestingOverviewTable(page, assert, assertNoHorizontalOverflow)
    const source = latest.getByText(`GitLab 流水线 #${summary.serverEvidence.pipeline.id}`, { exact: true })
    const identity = latest.getByText(summary.repository.commit.slice(0, 12), { exact: true })
    assert.equal(await identity.getAttribute('title'), summary.repository.commit)
    assert(Math.abs((await source.boundingBox()).y - (await identity.boundingBox()).y) <= 4, '桌面 CI 来源与短提交号同行')
    await recentCiLink.press('Enter')
    const ci = page.getByRole('main')
    const tabs = testingPageTabs(page, 'CI 与服务器')
    await tabs.getByRole('tab', { name: '流水线与报告', selected: true }).waitFor()
    assert.deepEqual(await tabs.getByRole('tab').allTextContents(), ['流水线与报告', '浏览器作业'])
    await ci.getByRole('region', { name: '当前提交的 CI 结果', exact: true }).getByText(summary.repository.commit.slice(0, 12), { exact: true }).waitFor()
    assert.equal(await ciLink.getAttribute('aria-current'), 'page')
    await ci.getByText('工作区有未提交改动。CI 仅核对已提交的版本。', { exact: true }).waitFor()
    await ci.getByText('测试 120 项 · 成功 118 · 失败 1 · 跳过 1', { exact: true }).waitFor()
    await ci.getByText('Web 行覆盖 81.25%', { exact: true }).waitFor()
    await ci.getByText('Go 语句覆盖 52%', { exact: true }).waitFor()
    assert.equal(await ci.getByRole('link', { name: '查看 GitLab 测试报告' }).getAttribute('href'), summary.serverEvidence.reports.testsUrl)
    const currentJobs = ci.getByRole('region', { name: '当前流水线作业', exact: true })
    await currentJobs.getByRole('button', { name: 'Web', exact: true }).click()
    assert.equal(new URL(page.url()).searchParams.get('ciGroup'), 'web')
    const webJob = summary.serverEvidence.jobs.find(({ name }) => name === 'quality_web_checks')
    const jobTrigger = currentJobs.getByRole('button', { name: `查看 ${webJob.name} 作业说明`, exact: true })
    assert.equal(await currentJobs.getByRole('link', { name: webJob.name, exact: true }).getAttribute('href'), webJob.url)
    await jobTrigger.press('Enter')
    const jobReader = page.getByRole('dialog')
    await jobReader.getByText(webJob.name, { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await jobReader.waitFor({ state: 'hidden' })
    await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, `查看 ${webJob.name} 作业说明`)
    const header = page.locator('header.erp-dev-testing-header')
    const reread = header.getByRole('button', { name: '重新读取 CI', exact: true })
    await header.getByText('报告来源：GitLab CI', { exact: true }).waitFor()
    const reportURL = page.url()
    const readCount = ciReads.length
    const tabSelector = 'main .erp-dev-testing-report-toolbar [role="tablist"]'
    await verifyMobileNavigationMotion(page, assert, tabSelector, 1)
    await page.waitForURL((url) => url.searchParams.get('section') === 'browser')
    await ci.getByRole('region', { name: '浏览器回归作业', exact: true }).waitFor()
    assert.equal(await ci.getByText('Web 行覆盖 81.25%', { exact: true }).count(), 0)
    await page.goBack()
    assert.equal(page.url(), reportURL)
    await currentJobs.getByRole('button', { name: 'Web', pressed: true }).waitFor()
    await page.goForward()
    await tabs.getByRole('tab', { name: '浏览器作业', selected: true }).waitFor()
    await verifyMobileNavigationMotion(page, assert, tabSelector, 0, true)
    await ci.getByRole('link', { name: '查看 GitLab 测试报告' }).waitFor()
    assert.equal(ciReads.length, readCount, '两个 CI 页签共用已读取结果')
    assert.deepEqual(targetReads, [])
    const viewport = page.viewportSize()
    await tabs.getByRole('tab', { name: '浏览器作业', exact: true }).click()
    const browserResults = ci.getByRole('region', { name: '浏览器回归作业', exact: true })
    const browserFilter = browserResults.getByRole('searchbox', { name: '搜索浏览器作业名或状态', exact: true })
    const resultCount = browserResults.getByRole('status').filter({ hasText: /^\d+ \/ \d+ 项$/u })
    const firstShard = browserResults.getByRole('link', { name: 'quality_browser 1/2', exact: true })
    const secondShard = browserResults.getByRole('link', { name: 'quality_browser 2/2', exact: true })
    await browserFilter.fill('QUALITY_BROWSER 1/2')
    await secondShard.waitFor({ state: 'hidden' })
    await firstShard.waitFor()
    assert.equal((await resultCount.textContent()).trim(), '1 / 2 项')
    await tabs.getByRole('tab', { name: '流水线与报告', exact: true }).click()
    await browserFilter.waitFor({ state: 'hidden' })
    await tabs.getByRole('tab', { name: '浏览器作业', exact: true }).click()
    assert.equal(await browserFilter.inputValue(), 'QUALITY_BROWSER 1/2')
    await browserFilter.fill('通过')
    await secondShard.waitFor()
    assert.equal((await resultCount.textContent()).trim(), '2 / 2 项')
    await browserFilter.fill('没有匹配的作业名')
    await browserResults.getByText('没有匹配的浏览器作业', { exact: true }).waitFor()
    assert.equal((await resultCount.textContent()).trim(), '0 / 2 项')
    await browserResults.getByRole('button', { name: '清除搜索', exact: true }).click()
    await firstShard.waitFor()
    assert.equal(new URL(page.url()).searchParams.has('ciQuery'), false)
    assert.equal(ciReads.length, readCount, '按名、状态筛选和清除复用当前作业，未读取新结果')
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: viewport.height })
      const heading = await header.boundingBox()
      const current = await ci.getByRole('region', { name: '当前提交的 CI 结果', exact: true }).boundingBox()
      const filterBox = await browserFilter.boundingBox()
      const countBox = await resultCount.boundingBox()
      const table = await browserResults.getByRole('table').boundingBox()
      assert(current.y - heading.y - heading.height <= 52, `${width}px 下 CI 结果贴近页头`)
      assert(filterBox.width <= 320 && Math.abs(filterBox.y + filterBox.height / 2 - countBox.y - countBox.height / 2) <= 3, `${width}px 下短搜索与结果数同行`)
      assert(table.y - heading.y - heading.height < 150, `${width}px 下作业表紧接读回与操作`)
      await assertNoHorizontalOverflow(page, `CI 页头 ${width}px`)
    }
    await page.setViewportSize(viewport)
    await tabs.getByRole('tab', { name: '流水线与报告', exact: true }).click()
    response = { ...summary, repository: { ...summary.repository, commit: 'c'.repeat(40) } }
    await reread.click()
    await ci.getByRole('alert').getByText('当前提交的 CI 结果读取失败', { exact: true }).waitFor()
    assert.equal(await ci.getByRole('link', { name: '查看 GitLab 测试报告' }).count(), 0)
    response = summary
    await reread.click()
    await ci.getByRole('link', { name: '查看 GitLab 测试报告' }).waitFor()

    await page.goto(new URL(`/__dev/testing?view=ci&job=${webJob.name}&ciGroup=web`, page.url()).href)
    await tabs.getByRole('tab', { name: '流水线与报告', selected: true }).waitFor()
    assert.equal(await ciLink.getAttribute('aria-current'), 'page')
    const named = ci.getByRole('region', { name: `CI 作业 · ${webJob.name}`, exact: true })
    await named.getByRole('link', { name: `查看 GitLab Job #${webJob.id}`, exact: true }).waitFor()
    response = createQualityGateStyleSummary('idle', { serverStatus: 'unavailable' })
    await reread.click()
    await ci.getByRole('alert').getByText('当前提交的 CI 结果读取失败', { exact: true }).waitFor()
    await named.getByText('上次：通过', { exact: true }).waitFor()
    assert.equal(await named.locator('.ant-tag-success').count(), 0)
    await ci.getByText('上次结果：完整 CI 通过', { exact: true }).waitFor()
    await testingMenu(page).getByRole('link', { name: '验证总览', exact: true }).click()
    await testingPageTabs(page, '测试总览').getByRole('tab', { name: 'CI 结果', exact: true }).click()
    await latest.getByText(/读取失败/u).waitFor()
    assert.equal(await latest.getByText(/读取失败/u).getAttribute('data-tone'), 'error')
    response = summary
    await openTestingGuide(page)
    await tree.waitFor()
    const url = page.url()

    await search.fill('浏览器与模拟接口')
    await search.press('Enter')
    const browserPoint = tree.getByRole('button', { name: '专项验证与压力 · 专项验证方式 · 浏览器与模拟接口', exact: true })
    await browserPoint.click()
    await topic.getByRole('button', { name: '查浏览器回归结果', exact: true }).press('Enter')
    const browser = page.getByRole('dialog', { name: '查浏览器回归结果', exact: true })
    const browserJobs = browser.getByRole('region', { name: '浏览器回归作业', exact: true })
    await browserJobs.waitFor()
    const jobs = summary.serverEvidence.jobs.filter(({ group }) => group === 'browser')
    assert(jobs.length > 0)
    for (const job of jobs) {
      assert.equal(await browserJobs.getByRole('link', { name: job.name, exact: true }).getAttribute('href'), job.url)
    }
    await waitForFiniteAnimations(page)
    await assertNoHorizontalOverflow(page, 'GitLab 浏览器作业阅读')
    assert.equal(page.url(), url)
    await page.keyboard.press('Escape')
    await browser.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === '查浏览器回归结果')
    assert.equal(await search.inputValue(), '浏览器与模拟接口')
    assert.equal(await testingTree(page).getByRole('button', { name: '浏览器与模拟接口', exact: true, pressed: true }).count(), 1)
    assert.deepEqual(targetReads, [])

    const jobQuery = new URLSearchParams({ view: 'server', job: jobs[0].name })
    await page.goto(new URL(`/__dev/testing?${jobQuery}`, page.url()).href)
    const shard = ci.getByRole('region', { name: `CI 作业 · ${jobs[0].name}`, exact: true })
    assert.equal(await shard.getByRole('link', { name: `查看 GitLab Job #${jobs[0].id}` }).getAttribute('href'), jobs[0].url)

    await page.setViewportSize({ width: 430, height: 850 })
    await page.goto(new URL('/__dev/testing?view=coverage&coverage=acceptance&acceptanceItem=browser', page.url()).href)
    await tabs.getByRole('tab', { name: '浏览器作业', exact: true, selected: true }).waitFor()
    await page.getByRole('region', { name: '浏览器回归作业', exact: true }).getByRole('link', { name: 'quality_browser 1/2', exact: true }).waitFor()
    assert.equal(await page.getByLabel('测试覆盖状态').count(), 0)
    await assertNoHorizontalOverflow(page, '浏览器回归旧地址')
    await page.goto(new URL('/__dev/testing?view=coverage#coverage-browser', page.url()).href)
    await browserFilter.waitFor()
    await installDeliverySummaryRoute(page)
    await browserFilter.fill('2/2')
    await firstShard.waitFor({ state: 'hidden' })
    assert.equal(new URL(page.url()).hash, '#coverage-browser', '旧浏览器范围锚点在输入后仍直达同一专题')
    await ci.getByRole('link', { name: '查看环境核验', exact: true }).click()
    await page.getByRole('heading', { level: 1, name: '环境核验', exact: true }).waitFor()
    await ci.getByRole('table', { name: '目标服务器验证结果', exact: true }).waitFor()
    await browserFilter.waitFor({ state: 'hidden' })
    await ci.getByRole('link', { name: '返回 CI 与服务器', exact: true }).click()
    await secondShard.waitFor()
    assert.equal(await browserFilter.inputValue(), '2/2')
    assert.equal((await resultCount.textContent()).trim(), '1 / 2 项')
    response = createQualityGateStyleSummary('idle', { serverStatus: 'missing' })
    await page.goto(new URL('/__dev/quality?section=ci', page.url()).href)
    const noCurrentCI = latest.getByText('当前提交尚无 CI', { exact: true })
    await noCurrentCI.waitFor()
    assert.equal(await noCurrentCI.getAttribute('data-tone'), 'default')
    assert.deepEqual(writes, [])
  } finally {
    page.off('request', onRequest)
  }
}
