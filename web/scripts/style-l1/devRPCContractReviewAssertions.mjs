import { RPC_CONTRACT_REVIEW_API } from '../../src/dev-workbench/config/devRPCContractReview.mjs'
import { expect } from 'playwright/test'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { openTestingGuide } from './devTestingOverviewAssertions.mjs'
import {
  DEV_TESTING_AVAILABLE_ACTIONS,
  DEV_TESTING_GIT_HOOK_CHECKS,
} from '../../src/dev-workbench/config/devTestingOperation.mjs'

const METHOD = 'inventory.list_inventory_lots'
const REPOSITORY = { commit: 'a'.repeat(40), fingerprint: 'b'.repeat(64), dirty: true }
const OPERATION_ID = '4b6c68e0-e060-4d4e-adb8-3b31c48d0a04'

function review(range, { synchronized, executed, noChanges }) {
  const staged = range === 'staged'
  return {
    kind: 'plush.rpc-contract-review', range, base: REPOSITORY.commit,
    repository: REPOSITORY, current: true, readAt: '2026-10-19T10:00:00Z', methodCount: 1,
    changes: staged || noChanges ? [] : [{
      key: METHOD, label: '查询库存批次', kind: 'changed',
      source: 'server/internal/service/jsonrpc_inventory.go',
      fields: [{ path: 'response.result.data.total.type', kind: 'changed', before: 'integer', after: 'string' }],
      consumers: [{ key: METHOD, path: 'web/src/erp/api/inventoryApi.mjs', line: 43 }],
    }],
    checks: [
      { key: 'catalog', status: 'passed', message: '后端与正式方法表一致' },
      { key: 'generated', status: staged ? 'missing' : synchronized ? 'passed' : 'failed',
        message: staged ? '暂存范围没有接口相关改动' : synchronized ? '检查通过' : '接口字段合同未同步' },
      { key: 'staging', status: 'missing', message: '暂存范围没有接口改动' },
    ],
    files: [{ path: 'server/docs/api.md', worktreeChanged: true, staged: false }],
    execution: {
      status: 'passed', current: executed && !staged, registered: [METHOD],
      methods: [{ key: METHOD, test: `TestRPCDocumentedExamples/${METHOD}`, status: 'passed', cases: [{ name: 'documented', status: 'passed' }] }],
      receipt: 'output/dev-workbench/contracts/examples.json', finishedAt: '2026-10-19T10:00:00Z',
    },
  }
}
function operation(status) {
  return {
    kind: 'plush.dev-qa-testing-operation-public', id: OPERATION_ID,
    action: 'rpc-examples', status, outcome: status === 'completed' ? 'passed' : null,
    repository: REPOSITORY, revision: status === 'completed' ? 2 : 1,
    createdAt: '2026-10-19T10:00:00Z', updatedAt: '2026-10-19T10:00:01Z',
    stage: status === 'completed' ? 'finished' : 'running',
    finishedAt: status === 'completed' ? '2026-10-19T10:00:01Z' : null,
    exitCode: status === 'completed' ? 0 : null,
    message: status === 'completed' ? '已登记接口样例执行通过，回执已绑定本次源码身份' : '样例核对正在执行',
  }
}

export async function verifyRPCContractReviewTable(page, { assert }) {
  const pattern = `**${RPC_CONTRACT_REVIEW_API}?*`
  let invalid = false
  let empty = false
  let leadingChanges = []
  const routeReport = (route) => {
    const range = new URL(route.request().url()).searchParams.get('range')
    const result = review(range, { synchronized: true, executed: false, noChanges: empty })
    if (range === 'worktree' && !empty) {
      result.changes = [...leadingChanges, ...result.changes]
      result.methodCount += leadingChanges.length
    }
    return route.fulfill({ json: invalid ? { kind: 'invalid' } : result })
  }
  await page.route(pattern, routeReport)
  try {
    const inventory = page.getByRole('tab', { name: '接口目录', exact: true })
    await inventory.click()
    const catalogSearch = page.getByRole('textbox', { name: '搜索接口名称、方法名或用途', exact: true })
    const previousSearch = await catalogSearch.inputValue()
    const catalogURL = page.url()
    await expect(page.getByRole('button', { name: '查看本轮变更' })).toHaveCount(0)
    const quality = page.getByRole('link', { name: '改动核对', exact: true })
    await quality.click()
    const openReport = page.getByRole('link', { name: '接口与数据 · 接口变更', exact: true })
    await expect(openReport).toHaveAttribute('href', '/__dev/integration?view=changes')
    const qualityURL = page.url()
    await openReport.click()
    await expect(page.getByRole('tab', { name: '接口变更', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('link', { name: '接口与数据', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { level: 1, name: '接口与数据' })).toBeVisible()
    await expect(page).toHaveTitle(/^接口与数据 · /u)
    await expect(inventory).toBeVisible()
    const report = page.getByRole('region', { name: '合同变更与兼容性', exact: true })
    const workspace = page.getByRole('region', { name: '本轮接口变更', exact: true })
    await expect(report.getByRole('columnheader')).toHaveText(['对象', '差异', '兼容策略', '核验点'])
    await expect(report.getByText(METHOD, { exact: true })).toBeVisible()
    await expect(report.getByText('待按合同和调用方核对', { exact: true })).toBeVisible()
    await expect(report.getByText('历史通过', { exact: true })).toBeVisible()
    const reportURL = page.url()
    const change = report.locator('tr[data-row-key]').filter({ has: page.getByText(METHOD, { exact: true }) })
    await change.click()
    const dialog = page.getByRole('dialog', { name: '查询库存批次 · 合同差异', exact: true })
    await expect(dialog.getByRole('cell', { name: 'string', exact: true })).toBeVisible()
    await expect(dialog).toContainText('静态检查找到 1 处直接引用')
    await expect(dialog).not.toContainText('inventoryApi.mjs')
    await expect(dialog.locator('[data-source-reference], .ant-typography-copy')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '查看正式合同', exact: true })).toHaveCount(0)
    await expect(dialog.getByRole('region', { name: '当前接口合同' })).toBeVisible()
    await expect(dialog.getByRole('heading', { name: '所选接口样例 · 查询库存批次', exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: '关闭合同差异', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(change).toBeFocused()
    await expect(report.getByRole('button', { name: '打开正式合同' })).toHaveCount(0)
    await change.press('Enter')
    const contract = dialog.getByRole('region', { name: '当前接口合同' })
    await expect(contract).toBeVisible()
    await expect(contract.locator('a[href]')).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await dialog.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(change).toBeFocused()
    assert.equal(new URL(page.url()).searchParams.get('view'), 'changes')
    await change.click()
    await expect(contract).toBeVisible()
    await dialog.getByRole('button', { name: '关闭合同差异', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(change).toBeFocused()
    await expect(page).toHaveURL(reportURL)
    const evidence = workspace.getByText('核验工具、样例回执与暂存来源', { exact: true })
    await evidence.click()
    await expect(workspace.getByRole('heading', { name: '历史回执', exact: true })).toBeVisible()

    const range = workspace.getByRole('button', { name: /^比较范围：/u })
    await range.press('ArrowDown')
    await page.getByRole('dialog', { name: '选择比较范围' }).getByRole('button', { name: 'HEAD → 暂存快照', exact: true }).click()
    await expect(report.getByText('暂无暂存的接口改动', { exact: true })).toBeVisible()
    assert.equal(new URL(page.url()).searchParams.get('contractRange'), 'staged')
    assert(await range.evaluate((trigger) => {
      const value = trigger.querySelector('span')
      const arrow = trigger.querySelector('.anticon-down')
      return trigger.scrollWidth <= trigger.clientWidth + 1 && value.getBoundingClientRect().right <= arrow.getBoundingClientRect().left
    }), '暂存快照选中值完整显示且不与箭头重叠')
    await range.press('ArrowDown')
    await page.getByRole('dialog', { name: '选择比较范围' }).getByRole('button', { name: 'HEAD → 工作区', exact: true }).click()
    await expect(report.getByText(METHOD, { exact: true })).toBeVisible()
    invalid = true
    await page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '重新读取接口变更', exact: true }).click()
    await expect(report.getByRole('alert')).toContainText('接口合同检查读取失败')
    invalid = false
    empty = true
    await report.getByRole('button', { name: '重试', exact: true }).click()
    await expect(report.getByText('本轮无接口合同变化', { exact: true })).toBeVisible()
    empty = false
    leadingChanges = Array.from({ length: 50 }, (_, index) => {
      const suffix = String.fromCharCode(97 + Math.floor(index / 26), 97 + index % 26)
      return {
        key: `fixture.method_${suffix}`,
        label: `核验方法 ${suffix}`,
        kind: 'implementation',
        fields: [],
        consumers: [],
      }
    })
    await page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '重新读取接口变更', exact: true }).click()
    await expect(report.locator('.app-pagination')).toContainText('第 1-50 条 / 共 51 条')
    await report.getByRole('button', { name: '下一页', exact: true }).click()
    await expect(report.locator('.app-pagination')).toContainText('第 51-51 条 / 共 51 条')
    await change.click()
    await dialog.getByRole('button', { name: '关闭合同差异', exact: true }).press('Escape')
    await expect(dialog).toBeHidden()
    await expect(change).toBeFocused()
    await expect(report.getByText(METHOD, { exact: true })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(qualityURL)
    await expect(page.getByRole('tab', { name: '本次验证' })).toHaveAttribute('aria-selected', 'true')
    await page.goForward()
    await expect(page).toHaveURL(reportURL)
    await expect(report).toBeVisible()
    await expect(dialog).toBeHidden()
    await page.reload()
    await expect(report).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(qualityURL)
    await expect(openReport).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(catalogURL)
    await expect(catalogSearch).toHaveValue(previousSearch)
  } finally {
    await page.unroute(pattern, routeReport)
  }
}

export async function verifyRPCContractReviewWorkspace(page, { assert, assertNoHorizontalOverflow }) {
  const originalViewport = page.viewportSize()
  const pattern = `**${RPC_CONTRACT_REVIEW_API}?*`
  const testingPattern = '**/__dev/api/qa/testing'
  let failRead = false
  const state = { synchronized: false, executed: false, noChanges: false }
  let lastOperation = null
  let starts = 0
  const reportRoute = (route) => failRead
    ? route.fulfill({ status: 500, json: { message: 'fixture read unavailable' } })
    : route.fulfill({ json: review(new URL(route.request().url()).searchParams.get('range'), state) })
  const testingRoute = (route) => route.fulfill({ json: {
    kind: 'plush.dev-qa-testing-summary', busy: { active: false, kind: '', profile: '' },
    operations: Object.fromEntries(DEV_TESTING_AVAILABLE_ACTIONS.map(
      (action) => [action.key, action.key === 'rpc-examples' ? lastOperation : null]
    )),
    hooks: {
      expectedHooksPath: '.githooks', configuredHooksPath: '.githooks', status: 'ready',
      checks: DEV_TESTING_GIT_HOOK_CHECKS.map(({ key }) => ({ key, status: 'ready' })),
    },
  } })
  const sessionPattern = '**/__dev/api/qa/testing/session'
  const actionPattern = '**/__dev/api/qa/testing/actions'
  const operationPattern = `**/__dev/api/qa/testing/operations/${OPERATION_ID}`
  const actionRoute = (route) => {
    starts += 1
    return route.fulfill({ status: 403, body: '{}' })
  }
  const operationRoute = (route) => {
    state.executed = true
    state.synchronized = true
    lastOperation = operation('completed')
    return route.fulfill({ json: { kind: 'plush.dev-qa-testing-operation-result', operation: lastOperation } })
  }
  const coveragePattern = '**/__dev/api/qa/coverage**'
  const coverageRoute = (route) => route.fulfill({ json: { status: 'missing' } })
  const routes = [[pattern, reportRoute], [testingPattern, testingRoute], [sessionPattern, actionRoute], [actionPattern, actionRoute], [operationPattern, operationRoute], [coveragePattern, coverageRoute]]
  for (const [url, handler] of routes) await page.route(url, handler)
  try {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(new URL(`/__dev/integration?view=changes&change=${METHOD}`, page.url()).href)
    const workspace = page.locator('.erp-dev-rpc-review')
    const examples = workspace.getByRole('region', { name: '样例执行核对', exact: true })
    const run = examples.getByRole('button', { name: '运行样例核对', exact: true })
    await workspace.getByText('1 项合同检查需要修正', { exact: true }).waitFor()
    const drawer = page.getByRole('dialog', { name: '查询库存批次 · 合同差异', exact: true })
    await drawer.getByRole('cell', { name: 'string', exact: true }).waitFor()
    await drawer.getByRole('button', { name: '关闭合同差异', exact: true }).click()
    await drawer.waitFor({ state: 'hidden' })
    await expect(page).toHaveURL((url) => url.searchParams.get('view') === 'changes' && !url.searchParams.has('change'))
    const evidence = workspace.getByText('核验工具、样例回执与暂存来源', { exact: true })
    await evidence.click()
    await examples.getByText('本轮未验证', { exact: true }).waitFor()
    assert.equal(await workspace.getByRole('region', { name: '样例执行核对', exact: true }).count(), 1)
    assert.equal(await workspace.locator('.erp-dev-rpc-review__checks > section').count(), 3)
    assert.equal(await workspace.getByText('实际执行结果', { exact: true }).count(), 0)
    const history = examples.locator('.erp-dev-rpc-review__evidence')
    await history.getByRole('heading', { name: '历史回执', exact: true }).waitFor()
    await history.getByText('历史通过', { exact: true }).waitFor()
    await history.getByText('未覆盖当前比较对象。', { exact: false }).waitFor()
    await expect(history).not.toContainText('examples.json')
    await expect(history.locator('time')).toBeVisible()
    await examples.locator('.erp-dev-rpc-review__section-head').getByText('本轮未验证', { exact: true }).waitFor()
    await assertNoHorizontalOverflow(page, '合并后的接口检查、样例执行与合同差异')

    assert.equal(await run.count(), 0)
    assert.equal(await examples.getByText('手动复验与命令', { exact: true }).count(), 0)
    assert.equal(starts, 0)
    lastOperation = operation('running')
    await page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '重新读取接口变更', exact: true }).click()
    await examples.getByText('运行中', { exact: true }).waitFor()
    await examples.getByText('本次回执覆盖当前比较对象，结果仅适用于已登记的样例。', { exact: false }).waitFor()
    assert.equal(starts, 0, '追踪已有回执不创建任务或申请执行会话')
    assert.equal(await examples.locator('.erp-dev-rpc-review__section-head').getByText('通过', { exact: true }).count(), 1)
    assert.equal(await workspace.getByText('已登记接口样例执行通过，回执已绑定本次源码身份', { exact: false }).count(), 0,
      '旧执行消息不能覆盖当前回执结论')
    assert.equal(new URL(page.url()).pathname, '/__dev/integration', '直接在接口页核对，不跨页')

    await workspace.getByRole('button', { name: /^比较范围：/u }).click()
    await page.getByText('HEAD → 暂存快照', { exact: true }).last().click()
    await workspace.getByText('暂无暂存的接口改动', { exact: true }).waitFor()
    await workspace.getByText('暂无相关暂存', { exact: true }).waitFor()
    await examples.getByText('本轮未验证', { exact: true }).waitFor()
    assert.equal(await run.count(), 0)
    assert.equal(starts, 0, '暂存视图不能执行工作区样例')
    await page.reload()
    await workspace.getByText('暂无暂存的接口改动', { exact: true }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('contractRange'), 'staged')

    await workspace.getByRole('button', { name: /^比较范围：/u }).click()
    await page.getByText('HEAD → 工作区', { exact: true }).last().click()
    await workspace.getByText(METHOD, { exact: true }).waitFor()
    failRead = true
    await page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '重新读取接口变更', exact: true }).click()
    await workspace.getByText('接口合同检查读取失败', { exact: true }).waitFor()
    failRead = false
    state.noChanges = true
    await workspace.getByRole('button', { name: '重试', exact: true }).click()
    await workspace.getByText('本轮无接口合同变化', { exact: true }).waitFor()
    await evidence.click()
    assert.equal(await run.count(), 0, '无变更时也只查记录')
    assert.equal(await workspace.locator('.erp-dev-rpc-review__checks > section').count(), 3)
    const files = workspace.locator('section').filter({ has: page.getByRole('heading', { name: '合同改动与暂存', exact: true }) }).last()
    await files.getByText('已暂存', { exact: true }).waitFor()
    assert.deepEqual(await files.locator('dd').allTextContents(), ['1', '1', '0'])
    await expect(files).not.toContainText('server/docs/api.md')
    await page.setViewportSize({ width: 760, height: 900 })
    await waitForFiniteAnimations(page)
    await assertNoHorizontalOverflow(page, '窄窗口接口检查与暂存统计')
    await page.setViewportSize({ width: 1280, height: 900 })

    const navigation = page.getByRole('navigation', { name: '开发页面导航', exact: true })
    await navigation.getByRole('link', { name: '改动核对', exact: true }).click()
    await page.getByRole('heading', { name: '改动核对', exact: true }).waitFor()
    assert.equal(await page.getByRole('tab', { name: '接口合同', exact: true }).count(), 0)
    await page.getByRole('tab', { name: '本次验证', exact: true }).click()
    const verification = page.getByRole('main')
    await verification.getByRole('group', { name: '验证路径', exact: true }).waitFor()
    await openTestingGuide(page)
    await verification.getByRole('region', { name: '全项目测试流程', exact: true })
      .getByRole('button', { name: '测试流程总览', exact: true }).waitFor()
    assert.equal(await verification.getByRole('button', { name: '运行样例核对', exact: true }).count(), 0)
    assert.equal(await verification.getByRole('link', { name: '查看并运行', exact: true }).count(), 0)
    await navigation.getByRole('link', { name: '改动核对', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/__dev/quality')
    await verification.getByRole('group', { name: '验证路径', exact: true }).waitFor()
    await page.getByRole('link', { name: '接口与数据 · 接口变更', exact: true }).click()
    await expect(page.getByRole('tab', { name: '接口变更', exact: true })).toHaveAttribute('aria-selected', 'true')
    await workspace.getByText('本轮无接口合同变化', { exact: true }).waitFor()
    assert.equal(new URL(page.url()).pathname, '/__dev/integration')
    assert.equal(starts, 0, '从常驻导航进入不自动启动执行')
    await assertNoHorizontalOverflow(page, '从本轮验证返回同一合同工作区')
  } finally {
    for (const [url, handler] of routes) await page.unroute(url, handler)
    if (originalViewport) await page.setViewportSize(originalViewport)
  }
}
