import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { createQualityGateStyleSummary } from './devQualityGateScenarios.mjs'
import { QUALITY_GATE_HOOK_FILES } from '../../src/dev-workbench/config/devQualityGateGuide.mjs'

export function installMissingTestingCoverage(page) {
  return page.route('**/__dev/api/qa/coverage{,/snapshot}', (route) => route.fulfill({
    json: { status: 'missing', message: '尚未采集覆盖报告' },
  }))
}

const testingMap = (page) => page.getByRole('region', { name: '全项目测试流程', exact: true })
export const testingCategory = (page, label) => testingMap(page).getByRole('button', { name: label, exact: true })
export const testingTree = (page) => testingMap(page).getByRole('group', { name: '测试流程脑图', exact: true })

export async function selectTestingEnvironment(page) {
  await page.locator('.erp-dev-testing-scope').getByRole('link', { name: '测试验证', exact: true }).click()
  await waitForFiniteAnimations(page)
}

export async function verifyTestingOverview(page, assert, assertNoHorizontalOverflow) {
  const overview = page.locator('.erp-dev-testing-overview')
  const map = testingMap(page)
  const tree = testingTree(page)
  const topic = map.locator('#project-testing-process-detail')
  const branches = tree.getByRole('list', { name: '验证分类', exact: true }).getByRole('button')
  const processBranch = tree.getByRole('list', { name: '流程或专题', exact: true })
  const stepBranch = tree.getByRole('list', { name: '验证步骤', exact: true })
  await overview.getByRole('heading', { name: 'Codex 全程执行', exact: true }).waitFor()
  assert.deepEqual(
    await overview.locator('.erp-dev-testing-overview__steps > li strong').allTextContents(),
    ['确认范围', '准备数据', '执行与复测', '收集证据']
  )
  const primary = overview.getByRole('region', { name: '常查资料' })
  assert.deepEqual(await primary.getByRole('button').allTextContents(), ['质量门禁', '测试用例', '测试数据', '工具与框架'])
  await branches.first().waitFor()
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
    assert.equal(await topic.isVisible(), false)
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
    const rootButton = map.getByRole('button', { name: '测试流程总览', exact: true })
    await rootButton.click()
    await page.waitForFunction(() => document.querySelector('input[aria-label="搜索项目测试流程"]')?.value === '')
    assert.equal(await topic.isVisible(), false)
    const url = page.url()
    const sources = map.getByRole('button', { name: '全项目测试源码', exact: true })
    await sources.press('Enter')
    const sourceReader = page.getByRole('dialog', { name: '全项目测试源码', exact: true })
    const sourceQuery = sourceReader.getByRole('textbox', { name: '搜索测试源码', exact: true })
    await sourceQuery.fill('TestPurchaseReceiptJSONRPCWarehouseScopeAndIdempotentReadback')
    await sourceQuery.press('Enter')
    await sourceReader.getByRole('button', { name: 'TestPurchaseReceiptJSONRPCWarehouseScopeAndIdempotentReadback', exact: true }).click()
    await sourceReader.getByLabel('测试源码片段').getByText(/func TestPurchaseReceiptJSONRPCWarehouseScopeAndIdempotentReadback/u).waitFor()
    await page.keyboard.press('Escape')
    await sourceReader.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === '全项目测试源码')
    const tools = primary.getByRole('button', { name: '工具与框架', exact: true })
    await tools.scrollIntoViewIfNeeded()
    const scroll = await page.evaluate(() => window.scrollY)
    await tools.press('Enter')
    const reading = page.getByRole('dialog', { name: '工具与框架', exact: true })
    await reading.getByRole('table', { name: '工具与证据对照' }).waitFor()
    assert.equal(page.url(), url)
    assert.equal(await page.evaluate(() => window.scrollY), scroll)
    await page.keyboard.press('Escape')
    await reading.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === '工具与框架')
    assert.equal(page.url(), url)
    const data = primary.getByRole('button', { name: '测试数据', exact: true })
    await data.click()
    const receipts = page.getByRole('dialog', { name: '测试数据', exact: true })
    await receipts.getByRole('heading', { name: '执行记录', exact: true }).waitFor()
    await receipts.press('Escape')
    await receipts.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === '测试数据')
    assert.equal(page.url(), url)
    assert.deepEqual(writes, [])
  } finally {
    page.off('request', onRequest)
  }
  await assertNoHorizontalOverflow(page, '可视化测试验证总览')
}

export async function verifyTestingCiResults(page, assert, assertNoHorizontalOverflow) {
  const tree = testingMap(page)
  const topic = tree.locator('#project-testing-process-detail')
  const search = tree.getByRole('textbox', { name: '搜索项目测试流程', exact: true })
  const writes = []
  const targetReads = []
  const onRequest = (request) => {
    if (request.url().includes('/__dev/api/') && !['GET', 'HEAD'].includes(request.method())) writes.push(request.url())
    if (request.url().includes('/__dev/api/delivery')) targetReads.push(request.url())
  }
  const summary = createQualityGateStyleSummary()
  const go = summary.serverEvidence.jobs.find(({ name }) => name === 'quality_server_test_build')
  summary.serverEvidence.reports.coverage.push({ job: go.name, percent: 52, url: go.url, artifactUrl: null })
  let response = summary
  await page.route('**/__dev/api/qa/quality-gates', (route) => route.fulfill({ json: response }))
  page.on('request', onRequest)
  try {
    const url = page.url()
    const ciButton = page.locator('.erp-dev-testing-header').getByRole('button', { name: 'CI 测试结果', exact: true })
    await ciButton.press('Enter')
    const ci = page.getByRole('dialog', { name: 'CI 测试结果', exact: true })
    await ci.getByRole('region', { name: '当前提交的 CI 结果', exact: true }).getByText(summary.repository.commit.slice(0, 12), { exact: true }).waitFor()
    await ci.getByText('工作区有未提交改动。CI 仅核对已提交的版本。', { exact: true }).waitFor()
    await ci.getByText('测试 120 项 · 成功 118 · 失败 1 · 跳过 1', { exact: true }).waitFor()
    await ci.getByText('Web 行覆盖 81.25%', { exact: true }).waitFor()
    await ci.getByText('Go 语句覆盖 52%', { exact: true }).waitFor()
    assert.equal(await ci.getByRole('link', { name: '查看 GitLab 测试报告' }).getAttribute('href'), summary.serverEvidence.reports.testsUrl)
    response = { ...summary, repository: { ...summary.repository, commit: 'c'.repeat(40) } }
    const reread = ci.getByRole('button', { name: '重新读取 CI', exact: true })
    await reread.click()
    await ci.getByRole('alert').getByText('当前提交的 CI 结果读取失败', { exact: true }).waitFor()
    assert.equal(await ci.getByRole('link', { name: '查看 GitLab 测试报告' }).count(), 0)
    response = summary
    await reread.click()
    await ci.getByRole('link', { name: '查看 GitLab 测试报告' }).waitFor()
    assert.equal(page.url(), url)
    await page.keyboard.press('Escape')
    await ci.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'CI 测试结果')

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

    await page.setViewportSize({ width: 430, height: 850 })
    await page.goto(new URL('/__dev/testing?view=coverage&coverage=acceptance&acceptanceItem=browser', page.url()).href)
    await page.getByRole('heading', { name: '浏览器回归结果', exact: true, level: 1 }).waitFor()
    await page.getByRole('region', { name: '浏览器回归作业', exact: true }).getByRole('link', { name: 'quality_browser 1/2', exact: true }).waitFor()
    assert.equal(await page.getByLabel('测试覆盖状态').count(), 0)
    await assertNoHorizontalOverflow(page, '浏览器回归旧地址')
    assert.deepEqual(writes, [])
  } finally {
    page.off('request', onRequest)
  }
}
