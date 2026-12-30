import { chooseWorkbenchFilter } from './workbenchFilter.mjs'
import { expect } from 'playwright/test'
import { modelReviewURL } from '../../src/dev-workbench/config/devWorkspaceTools.mjs'

async function checkTableWheel(page, table) {
  const rows = table.locator('tbody tr')
  const first = rows.first()
  const last = rows.last()
  await first.locator('td').first().hover()
  const firstTop = () => first.evaluate((el) => el.getBoundingClientRect().top)
  const start = await firstTop()
  await expect(last).not.toBeInViewport()
  const distance = await table.evaluate((el) => el.scrollHeight)
  await page.mouse.wheel(0, distance)
  await expect(last).toBeInViewport()
  await expect(table.locator('th').first()).toBeInViewport()
  await expect(first).not.toBeInViewport()
  await last.locator('td').first().hover()
  // 表格上方还可能有图和说明，按实际位移返回首行。
  await page.mouse.wheel(0, (await firstTop()) - start)
  await expect(first).toBeInViewport()
}

export function createModelReviewScenarios({ assert, assertNoHorizontalOverflow, outputDir }) {
  const writes = new WeakMap()
  const unavailable = new WeakSet()
  const settings = {
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => {
      const requests = []
      writes.set(page, requests)
      page.on('request', (request) => {
        if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
          requests.push(new URL(request.url()).pathname)
        }
      })
    },
  }
  const read = async (page, view, selector) => {
    const main = ['impact', 'extensions'].includes(view)
      ? page.locator('.erp-dev-customer-page')
      : page.locator(`[data-model-review="${view}"]`)
    await expect(main.locator(selector).first()).toBeVisible({ timeout: 14000 })
    await expect(main.locator('.erp-dev-page-header [role=tab][aria-selected=true]')).toHaveCount(1)
    const bounds = await main.evaluate((el) => {
      const box = el.querySelector('.erp-dev-page-header').getBoundingClientRect()
      const menu = el.querySelector('.erp-dev-workspace-nav')
      return {
        left: box.left,
        menu: getComputedStyle(menu).position === 'fixed' ? menu.getBoundingClientRect().right : 0,
        height: box.height,
      }
    })
    assert(bounds.left >= bounds.menu, `页头和侧栏应分开 ${JSON.stringify(bounds)}`)
    await assertNoHorizontalOverflow(page, view)
    if (view === 'drift') {
      await expect(main.locator('.erp-review-types')).toHaveAttribute('aria-busy', 'false', { timeout: 20000 })
    }
    if (view === 'matrix') {
      await expect(main.locator('.erp-review-count')).toHaveAttribute('aria-busy', 'false', {
        timeout: 20000,
      })
    }
    await page.screenshot({ path: `${outputDir}/view-${view}.png`, animations: 'disabled' })
    assert.deepEqual(writes.get(page), [])
  }
  const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click()
  const menu = (page, name) =>
    page.locator('.erp-dev-workspace-nav__secondary').getByRole('link', { name, exact: true }).click()
  return [
    {
      ...settings,
      name: 'dev-model-review-recovery',
      path: '/__dev/testing?review=matrix',
      beforeNavigate: async (page) => {
        settings.beforeNavigate(page)
        unavailable.add(page)
        await page.route('**/__dev/api/qa/quality-gates/integration-evidence', (route) => {
          const json = unavailable.has(page)
            ? {}
            : { kind: 'plush.integration-evidence', current: false, scenarios: [], ruleTests: [] }
          return route.fulfill({ json })
        })
      },
      verify: async (page) => {
        await expect(page.getByRole('alert').filter({ hasText: '隔离测试读取失败' })).toBeVisible()
        unavailable.delete(page)
        await page.getByRole('button', { name: '刷新视图', exact: true }).click()
        await expect(page.locator('.erp-review-count')).toHaveAttribute('aria-busy', 'false', {
          timeout: 20000,
        })
        await expect(page.getByRole('alert').filter({ hasText: '隔离测试读取失败' })).toHaveCount(0)
        await page.goto(new URL(modelReviewURL('matrix', { origin: 'unknown-step' }), page.url()).href)
        await expect(page.getByText('来源节点已失效', { exact: true })).toBeVisible()
        await expect(page.locator('.erp-review-table tbody tr')).toHaveCount(0)
        await page.locator('.erp-dev-page-header').getByRole('button', { name: '刷新视图' }).waitFor()
        await page.getByRole('button', { name: '清除筛选', exact: true }).first().click()
        await expect(page.locator('.erp-review-table tbody tr').first()).toBeVisible()
        for (const width of [1024, 390]) {
          await page.setViewportSize({ width, height: 850 })
          // 等分栏的 ResizeObserver 按新容器完成重排，再核对整个文档的宽度。
          await expect.poll(() => page.locator('#review-list').evaluate((el) =>
            el.getBoundingClientRect().right <= el.parentElement.getBoundingClientRect().right + 1
          )).toBe(true)
          await assertNoHorizontalOverflow(page, `六类验证矩阵 ${width}`)
        }
        await expect(page.getByRole('button', { name: '打开控制台导航', exact: true })).toBeVisible()
        for (const view of ['impact', 'truth', 'ci', 'extensions', 'mapping', 'drift']) {
          const customer = ['impact', 'extensions'].includes(view)
          const path = view === 'drift' ? '/__dev/testing?review=drift' : customer ? (view === 'impact' ? '/__dev/customer-config?view=import&section=impact' : '/__dev/customer-config?view=preflight&section=extensions') : modelReviewURL(view)
          await page.goto(new URL(path, page.url()).href)
          if (customer) {
            await expect(page.getByRole('tab', { name: view === 'impact' ? '配置差异与影响' : '扩展与 SDK 边界', selected: true })).toBeVisible()
            await expect(page.locator(view === 'impact' ? '.erp-review-table tbody tr' : '[data-chart="sdk"] [data-graph-node]').first()).toBeVisible()
          } else {
            await expect(page.locator(`[data-model-review="${view}"]`).locator('tbody tr, [data-graph-node]').first()).toBeVisible()
          }
          await assertNoHorizontalOverflow(page, `${view} 窄屏`)
        }
        assert.deepEqual(writes.get(page), [])
      },
    },
    {
      ...settings,
      name: 'dev-model-review-navigation',
      path: '/__dev/flow-explorer?workspace=process',
      verify: async (page) => {
        const selected = page.locator('#flow-review-panel')
        await expect(selected).toContainText('仓库确认本次合格行入库')
        const nodeTabs = selected.getByRole('tablist', { name: '流程节点资料' })
        const nodeLabels = ['节点契约', '双入口反例', '测试依据', '联动用例', '配置影响']
        await expect(nodeTabs.getByRole('tab')).toHaveText(nodeLabels)
        await expect(page.getByRole('button', { name: /^案例：/u })).toHaveCount(0)
        await nodeTabs.getByRole('tab', { name: '双入口反例' }).click()
        await expect(selected.getByRole('region', { name: '同单推演' })).toBeVisible()
        await expect(selected).toContainText('拒收行留在原收货单')
        await nodeTabs.getByRole('tab', { name: '节点契约' }).click()
        await page.getByRole('button', { name: /^联动推演：/u }).click()
        await page
          .getByRole('dialog', { name: '选择联动推演' })
          .getByRole('button', { name: '拒收误接仓库', exact: true })
          .click()
        await expect(selected).toContainText('拒收行不能直连')
        await expect(nodeTabs.getByRole('tab')).toHaveText(nodeLabels)
        await expect(nodeTabs.getByRole('tab', { selected: true })).toHaveText('节点契约')
        await expect(page.locator('[data-graph-node="reject"]')).toHaveAttribute('aria-pressed', 'true')
        const original = page.url()
        const chart = page.locator('[data-graph-node="reject"]')
        await chart.evaluate((node) => { node.dataset.origin = 'initial' })
        await selected.getByRole('tab', { name: '联动用例', exact: true }).click()
        await expect(selected).toContainText('关联用例')
        await expect(selected).toContainText('创建采购拒收处置')
        await expect(selected).toContainText('原始证据')
        await expect(selected.locator('a[href]')).toHaveCount(0)
        await selected.getByRole('tab', { name: '配置影响', exact: true }).click()
        await expect(selected).toContainText('当前动作的配置影响')
        await expect(selected).toContainText('采购拒收处置')
        await expect(selected.locator('a[href]')).toHaveCount(0)
        await expect(chart).toHaveAttribute('data-origin', 'initial')
        await expect(chart).toHaveAttribute('aria-pressed', 'true')
        await expect(page).toHaveURL(original)
        await selected.getByRole('button', { name: '恢复基线' }).click()
        await expect(page.locator('[data-graph-node="inbound"]')).toHaveAttribute('aria-pressed', 'true')
        await expect(selected).toContainText('仓库入库确认授权范围')
        await expect(nodeTabs.getByRole('tab', { selected: true })).toHaveText('配置影响')
        await expect(selected.getByRole('button', { name: '恢复基线' })).toHaveCount(0)
        await selected.getByRole('tab', { name: '测试依据' }).click()
        const filters = selected.getByRole('group', { name: '按证据层筛选' })
        const web = filters.getByRole('button', { name: /前端回归/u })
        await web.click()
        await expect(web).toHaveAttribute('aria-pressed', 'true')
        await page.locator('[data-graph-node="return"]').click()
        await expect(selected.getByRole('tab', { name: '测试依据' })).toHaveAttribute('aria-selected', 'true')
        await expect(selected.getByRole('table', { name: '关联具名验证用例' }).locator('tbody tr')).toHaveCount(4)
        // 切换节点后只列当前节点具备的证据层，筛选需复位到全部。
        await expect(filters.getByRole('button', { pressed: true })).toHaveAccessibleName(/^全部\s*4$/u)
        await expect(web).toHaveCount(0)
        await expect(page).toHaveURL(original)
        assert.deepEqual(writes.get(page), [])
      },
    },
    {
      ...settings,
      name: 'dev-model-review-coverage',
      path: modelReviewURL('matrix'),
      verify: async (page) => {
        await read(page, 'matrix', 'tbody tr')
        const matrix = page.getByRole('table', { name: '六类验证矩阵' })
        const pager = page.locator('[data-model-review] .app-pagination')
        const next = pager.getByRole('button', { name: '下一页', exact: true })
        const previous = pager.getByRole('button', { name: '上一页', exact: true })
        await expect(matrix.locator('tbody tr')).toHaveCount(20)
        await checkTableWheel(page, matrix)
        await next.click()
        await expect(matrix.locator('tr[aria-selected=true]')).toContainText('V-021')
        await previous.click()
        const active = page.getByRole('region', { name: '当前选择详情' })
        await expect(active).toContainText('仓库确认本次合格行入库')
        await expect(active.locator('a[href]')).toHaveCount(0)
        await expect(active).toContainText('关联规则')
        await expect(active).toContainText('仓库入库确认授权范围')
        const operations = page.locator('[data-workbench-area="operations"]:visible')
        const status = operations.getByRole('button', { name: /^状态：/u })
        await expect(status).toHaveCount(1)
        await expect(matrix.locator('xpath=ancestor::section[1]').locator('button[aria-pressed]')).toHaveCount(0)
        await status.click()
        const choices = page.getByRole('dialog', { name: '选择状态' })
        for (const name of ['静态契约匹配', '当前实测通过', '受阻或待重测', '历史或未接入']) {
          await expect(choices.getByRole('button', { name: new RegExp(name, 'u') })).toContainText(/\d+/u)
        }
        await choices.getByRole('button', { name: /静态契约匹配/u }).click()
        await expect(matrix.locator('tbody tr').first()).toContainText('静态匹配')
        await operations.getByRole('button', { name: '清除筛选' }).click()
        await page.getByRole('button', { name: '运行推演' }).click()
        await expect(page.getByRole('status').filter({ hasText: '本次推演' })).toBeVisible()
        await operations.getByRole('button', { name: '验证范围：全部范围' }).click()
        const scopes = page.getByRole('dialog', { name: '选择验证范围' })
        await expect(scopes.getByRole('button', { name: /\d+\/\d+/u })).toHaveCount(6)
        await scopes.getByRole('button', { name: /外部集成/u }).click()
        await expect(page.getByRole('table', { name: '六类验证矩阵' }).locator('tbody tr')).toHaveCount(8)
        const search = page.getByRole('searchbox', { name: '搜索验证场景' })
        await search.fill('QMS')
        await search.press('Enter')
        await expect(active).toContainText('未接入')
        await page.getByRole('button', { name: '清除筛选', exact: true }).click()
        await expect(active).toContainText('仓库确认本次合格行入库')
        await tab(page, '业务用例')
        const caseIndex = page.getByLabel('业务用例索引', { exact: true })
        await caseIndex.getByText('按节点映射', { exact: true }).click()
        await expect(page.getByRole('tab', { name: '业务用例', selected: true })).toBeVisible()
        await page.getByRole('button', { name: '关联图', exact: true }).click()
        await read(page, 'mapping', '[data-graph-node]')
        await expect(page.locator('[data-chart="mapping"]')).not.toContainText('无直接节点')
        await page.getByRole('button', { name: '映射明细', exact: true }).click()
        const mapping = page.getByRole('table', { name: '规则与用例映射' })
        await expect(pager).toContainText('共 57 条')
        await expect(mapping.locator('tbody tr')).toHaveCount(20)
        await checkTableWheel(page, mapping)
        await page.getByRole('button', { name: '关联图', exact: true }).click()
        await page.locator('[data-chart="mapping"] [data-graph-node]').nth(4).press('Enter')
        await page.getByRole('button', { name: '映射明细', exact: true }).click()
        await pager.locator('.ant-pagination-item-1').click()
        await expect(pager).toContainText('第 1-20 条')
        await next.click()
        await expect(pager).toContainText('第 21-40 条')
        await next.click()
        await expect(mapping.locator('tbody tr')).toHaveCount(17)
        await page.getByRole('searchbox', { name: '搜索规则映射' }).fill('bom-material-selection')
        await expect(mapping.locator('tbody tr')).toHaveCount(1)
        await expect(mapping).toContainText('BOM 物料选择与历史关联')
        await tab(page, '缺口与漂移')
        await expect(page.locator('.erp-review-sheet a[href]')).toHaveCount(0)
        await read(page, 'drift', 'tbody tr')
        const gaps = page.getByRole('table', { name: '缺口与漂移' })
        await expect(gaps.locator('a[href]')).toHaveCount(0)
        await expect(page.locator('.erp-review-types')).toHaveAttribute('aria-busy', 'false')
        await expect(gaps.locator('tbody tr')).toHaveCount(20)
        await expect(active).toContainText('规则标准')
        await expect(active).toContainText('核对是否属于跨模块规则')
        await expect(active.locator('a[href]')).toHaveCount(0)
        await page.setViewportSize({ width: 1280, height: 720 })
        await expect.poll(() => gaps.evaluate((el) => el.clientWidth)).toBeLessThan(800)
        await checkTableWheel(page, gaps)
        await next.click()
        await expect(pager).toContainText('第 21-40 条')
        const fourth = gaps.locator('tbody tr').nth(3)
        const expectedName = await fourth.locator('td').nth(1).innerText()
        const expectedNumber = await fourth.locator('td').nth(2).innerText()
        await fourth.press('Enter')
        await expect(fourth).toHaveAttribute('aria-selected', 'true')
        await expect(active).toContainText(expectedName)
        await expect(active).toContainText(expectedNumber)
        await page.reload()
        await expect(page.locator('.erp-review-types')).toHaveAttribute('aria-busy', 'false', { timeout: 20000 })
        await expect(active).toContainText(expectedNumber)
        await expect(pager).toContainText('第 21-40 条')
        await expect(gaps.locator('tbody tr').nth(3)).toHaveAttribute('aria-selected', 'true')
        await expect(operations.getByRole('button', { name: /^缺口类型：/u })).toBeVisible()
        await chooseWorkbenchFilter(page, '缺口类型', /未接入/u)
        await expect(gaps.locator('tbody tr')).toHaveCount(1)
        await expect(active).toContainText('外部 QMS 质检执行方')
        await expect(active).toContainText('补齐适配器与沙箱')
        const gapQuery = page.getByRole('searchbox', { name: '搜索缺口' })
        await gapQuery.fill('bom-material-selection')
        await expect(page.getByText('当前条件没有匹配项')).toBeVisible()
        await expect(active).not.toContainText('外部 QMS')
        await chooseWorkbenchFilter(page, '缺口类型', /待关联/u)
        await expect(gaps.locator('tbody tr')).toHaveCount(1)
        await expect(active).toContainText('BOM 新关联只选择启用物料')
        await page.getByRole('button', { name: '清除筛选', exact: true }).click()
        await expect(pager).toContainText('第 1-20 条')
        await expect(gapQuery).toHaveValue('')
        await pager.locator('.ant-select-selector').click()
        await page.locator('.ant-select-dropdown:visible').getByText('50 条/页', { exact: true }).click()
        await expect(gaps.locator('tbody tr')).toHaveCount(50)
        await assertNoHorizontalOverflow(page, '缺口与漂移 1280')
        await page.setViewportSize(settings.viewport)
        await tab(page, '业务用例')
        await expect(page).toHaveURL(/coverage=rules/u)
        await caseIndex.getByText('按节点映射', { exact: true }).click()
        await expect(mapping).toBeVisible()
        await caseIndex.getByText('按链路', { exact: true }).click()
        await expect(page).toHaveURL(/view=source-cases/u)
        await page.goBack()
        await expect(mapping).toBeVisible()
        await caseIndex.getByText('按规则', { exact: true }).click()
        await expect(page).toHaveURL(/coverage=rules/u)
        await menu(page, '客户配置')
        await expect(page.getByRole('tab', { name: '配置差异与影响', selected: true })).toBeVisible()
      },
    },
    {
      ...settings,
      name: 'dev-model-review-configuration',
      path: '/__dev/customer-config?review=impact',
      verify: async (page) => {
        await read(page, 'impact', '[data-chart="impact"] [data-graph-node]')
        await expect(page.getByRole('tab', { name: '影响分析', selected: true })).toBeVisible()
        const graph = page.locator('[data-chart="impact"]')
        await expect(graph.locator('[data-graph-node]')).toHaveCount(4)
        await graph.locator('[data-graph-node="nodes"]').click()
        await expect(page.locator('.erp-model-detail .erp-archive-note')).toContainText('确认退供应商处置')
        await expect(page.locator('.erp-model-detail')).toContainText('确认退供应商处置')
        await expect(page.locator('.erp-model-detail')).toContainText('purchase_quality_disposition')
        assert.equal(new URL(page.url()).searchParams.get('review'), 'impact')
        const views = page.getByRole('tablist', { name: '客户配置视图' })
        await expect(views.getByRole('tab')).toHaveText(['配置差异与影响', '扩展与 SDK 边界'])
        await expect(page.getByRole('button', { name: '配置与发布' })).toHaveCount(0)
        const table = page.getByRole('table', { name: '配置差异与影响' })
        await expect(table.locator('tbody tr')).toHaveCount(11)
        await expect(graph).toContainText('影响与约束')
        await expect(graph).not.toContainText('主流程连接')
        const receiptChecks = page.getByRole('table', { name: '当前配置的联动检查' })
        await expect(receiptChecks).toHaveCount(0)
        await page.getByRole('button', { name: /^联动检查/u }).click()
        await expect(graph).toHaveCount(0)
        await expect(receiptChecks.locator('tbody tr')).toHaveCount(27)
        const rejection = receiptChecks.locator('tbody').filter({ hasText: '首次拒收退厂与补换交接' })
        await expect(rejection.locator('th[scope="rowgroup"]')).toHaveCount(1)
        await expect(rejection).toContainText('TestPurchaseRejectionDispositionPostsWithoutInventoryAndKeepsDraftReceipt')
        await expect(rejection).toContainText('TestPurchaseRejectionDispositionRejectsPostedReceiptSource')
        await expect(receiptChecks.locator('tbody tr td:last-child')).toHaveCount(27)
        await page.setViewportSize({ width: 1280, height: 720 })
        await expect.poll(() => table.evaluate((el) => el.scrollWidth <= el.parentElement.clientWidth)).toBe(true)
        await page.getByRole('button', { name: '影响关系', exact: true }).click()
        await graph.locator('[data-graph-node="tests"]').click()
        await expect(receiptChecks).toBeInViewport()
        await checkTableWheel(page, receiptChecks)
        await page.setViewportSize(settings.viewport)
        await table.getByText('仓库入库确认授权范围', { exact: true }).click()
        await page.getByRole('button', { name: /^联动检查/u }).click()
        await page.getByRole('button', { name: '推演仓库只读' }).click()
        const current = page.url()
        const detail = page.getByRole('region', { name: '当前选择详情' })
        const checks = detail.getByRole('table', { name: '当前配置的联动检查' })
        await expect(checks).toContainText('推演受阻')
        await expect(checks).toContainText('原始证据')
        await expect(detail.locator('a[href]')).toHaveCount(0)
        await expect(page).toHaveURL(current)
        await expect.poll(() => checks.locator('tbody tr').count()).toBeGreaterThan(6)
        await expect(table.locator('[aria-selected="true"]')).toContainText('仓库入库确认授权范围')
        await views.getByRole('tab', { name: '扩展与 SDK 边界', exact: true }).click()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(views.getByRole('tab', { name: '扩展与 SDK 边界', exact: true })).toHaveAttribute('aria-selected', 'true')
        await views.getByRole('tab', { name: '配置差异与影响' }).click()
        await expect(page).toHaveURL(current)
        await expect(table.locator('[aria-selected="true"]')).toContainText('仓库入库确认授权范围')
        await page.getByRole('button', { name: /^联动检查/u }).click()
        await page.getByRole('button', { name: '恢复基线' }).click()
        await expect(checks).not.toContainText('推演受阻')
        await tab(page, '整包校验')
        await expect(page.getByRole('region', { name: '配置预检与本地验证' })).toBeVisible()
        await page.getByRole('button', { name: '样本试跑', exact: true }).click()
        await expect(page.getByRole('region', { name: '样本试跑' })).toBeVisible()
        await expect(page.getByRole('button', { name: '配置影响', exact: true })).toHaveCount(0)
        await tab(page, '影响分析')
        await page.getByRole('button', { name: '候选配置影响图', exact: true }).click()
        await expect(page.getByRole('heading', { name: '候选配置影响图' })).toBeVisible()
        await expect(table.locator('[aria-selected="true"]')).toContainText('仓库入库确认授权范围')
        await tab(page, '扩展与 SDK 边界')
        await read(page, 'extensions', '[data-chart="sdk"] [data-graph-node]')
        const extension = page.locator('.erp-dev-customer-workspace')
        const original = page.url()
        await expect(extension.getByText('本包扩展登记', { exact: true })).toHaveCount(1)
        await page.getByRole('button', { name: '本包扩展登记', exact: true }).click()
        await expect(extension.getByText('暂无扩展登记', { exact: true }).or(extension.getByRole('table', { name: '客户包扩展登记' }))).toBeVisible()
        await expect(extension.locator('a[href]')).toHaveCount(0)
        await expect(page.getByText('查看本包扩展登记', { exact: true })).toHaveCount(0)
        await page.getByRole('button', { name: '外部接入图', exact: true }).click()
        const sdk = extension.locator('[data-chart="sdk"]')
        await expect(sdk.locator('[data-diagram-notation="c4Container"]')).toBeVisible()
        await expect(sdk).not.toContainText('主流程连接')
        await expect(sdk.locator('[data-graph-node]')).toHaveCount(5)
        const note = extension.locator('.erp-archive-note')
        for (const [key, detail] of [
          ['adapter', '外部编码和单位'],
          ['sdk', '不自动重试写操作'],
          ['gateway', '对象范围授权'],
          ['usecase', '唯一写入口'],
          ['ledgers', '受控事务'],
        ]) {
          const node = sdk.locator(`[data-graph-node="${key}"]`)
          await node.click()
          await expect(node).toHaveAttribute('aria-pressed', 'true')
          await expect(note).toContainText(detail)
        }
        const toggle = sdk.locator('[data-diagram-layout-action="toggle"]')
        await toggle.click()
        await expect(sdk.locator('.erp-dev-visualization__figure')).toHaveAttribute('data-direction', 'TB')
        await sdk.locator('path[data-connection-kind="exception"][role="button"]').press('Enter')
        await toggle.click()
        await expect(sdk.locator('.erp-dev-visualization__figure')).toHaveAttribute('data-direction', 'LR')
        await expect(note).toContainText('禁止越过 L4 直写核心表')
        await expect(page).toHaveURL(original)
        await page.getByRole('button', { name: '配置收窄边界', exact: true }).click()
        await expect(extension.getByRole('table', { name: '对内配置收窄边界' }).locator('tbody tr')).toHaveCount(4)
        await assertNoHorizontalOverflow(page, '本包扩展登记')
        await page.getByRole('button', { name: '接入合同', exact: true }).click()
        await expect(page.getByRole('table', { name: '扩展与 SDK 边界' })).toContainText('未联调')
        await menu(page, '质量门禁')
        await expect(page.getByRole('tab', { name: '门禁规则', selected: true })).toBeVisible()
      },
    },
    {
      ...settings,
      name: 'dev-model-review-gates',
      path: modelReviewURL('truth'),
      verify: async (page) => {
        await read(page, 'truth', '[data-graph-node]')
        await expect(page.locator('.erp-check-key button')).toHaveCount(9)
        await expect(page.locator('.erp-review-overview a[href]')).toHaveCount(0)
        await expect(page.getByRole('heading', { name: '285 项登记对象构成' })).toBeVisible()
        const parity = page.getByLabel('建模与 ERP 登记核对', { exact: true })
        await expect(parity).toContainText('业务链 11 / 11')
        await expect(parity).toContainText('标准动作 118 / 118')
        await expect(parity).toContainText('业务对象 69 / 69')
        await expect(parity).toContainText(/RPC (\d+) \/ \1权限码 (\d+) \/ \2/u)
        const entries = page.getByRole('group', { name: '建模目录登记位置' })
        for (const text of ['业务对象 69', '业务动作 87', '流程环节 129']) {
          await expect(entries).toContainText(text)
        }
        const summary = page.locator('.erp-check-summary')
        for (const text of ['标准动作 118', '可执行动作契约 132', '含协同任务 14',
          '只读对象与环节 153', '检查点引用', '163 / 163']) {
          await expect(summary).toContainText(text)
        }
        await tab(page, 'CI 与原型门禁')
        await read(page, 'ci', '[data-notation=bpmn]')
        await page.getByRole('button', { name: '正式 CI 门禁依据', exact: true }).click()
        await expect(page.getByRole('table', { name: '正式 CI 门禁依据' })).toContainText('计划与候选版本')
        await page.getByRole('button', { name: '检查指引', exact: true }).click()
        await page.locator('[data-graph-node="migration"]').press('Enter')
        await expect(page.locator('.erp-review-ci .erp-archive-note')).toContainText('存量升级')
        await expect(page.locator('.erp-review-ci a[href]')).toHaveCount(0)
        await expect(page.locator('[data-graph-node="migration"]')).toHaveAttribute('aria-pressed', 'true')
        await tab(page, '同源真源核对')
        const current = page.url()
        const actions = page.locator('.erp-check-key button').filter({ hasText: '业务动作' })
        await actions.press('Enter')
        await expect(actions).toHaveAttribute('aria-pressed', 'true')
        await expect(page.locator('.erp-review-overview .erp-archive-note')).toContainText('仓库确认本次合格行入库')
        await expect(page).toHaveURL(current)
        await actions.click()
        await expect(actions).toHaveAttribute('aria-pressed', 'false')
        await menu(page, '用例与覆盖')
        await expect(page.getByRole('tab', { name: '六类验证矩阵', selected: true })).toBeVisible()
      },
    },
  ]
}
