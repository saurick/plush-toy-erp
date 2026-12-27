import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { expect } from 'playwright/test'
import { verifyReadingDivider } from './splitDividerAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { operationsForChain, operationDiagram } from '../../src/dev-workbench/config/devIntegrationOperations.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'

async function chooseChain(page, label) {
  const trigger = page.getByRole('button', { name: /^业务链路：/u })
  await trigger.click()
  const panel = page.getByRole('dialog', { name: '选择业务链路' })
  await panel.getByRole('button', { name: label, exact: true }).click()
  await expect(panel).toBeHidden()
  await expect(trigger).toHaveAccessibleName(`业务链路：${label}`)
  await expect(trigger).toBeFocused()
}

const views = [
  { key: 'sequence', tab: '关键操作时序', marks: 8, dimensions: [1080, 590] },
  { key: 'entities', tab: 'ERD 实体关系', marks: 74, dimensions: [1330, 1019] },
  { key: 'lineage', tab: '数据血缘', marks: 19 },
]

function plot(page, key) {
  return page.locator(`[data-integration-diagram="${key}"]`)
}

function control(diagram, action) {
  return diagram.locator(`[data-diagram-zoom-action="${action}"]`)
}

const snapshot = (viewport) => viewport.evaluate((element) => ({
  zoom: element.dataset.integrationZoom,
  direction: element.closest('[data-integration-diagram]').dataset.diagramDirection,
  x: element.scrollLeft,
  y: element.scrollTop,
}))

export async function verifyIntegrationSystemArchitecture(page) {
  const start = new URL('/__dev/integration?view=architecture', page.url())
  const tabs = page.getByRole('tablist', { name: '架构与数据', exact: true })
  const system = tabs.getByRole('tab', { name: '系统架构', exact: true })
  const business = tabs.getByRole('tab', { name: '业务链路', exact: true })
  const chartTabs = page.getByRole('tablist', { name: '链路图形', exact: true })
  const scope = page.locator('[data-integration-scope]')
  await page.setViewportSize({ width: 1040, height: 850 })
  await page.goto(start.href)
  await tabs.waitFor()
  await expect(tabs).toHaveClass(/erp-navigation-tabs--boxed/u)
  await expect(chartTabs).toHaveClass(/erp-navigation-tabs--boxed/u)
  await expect(business).toHaveAttribute('aria-selected', 'true')
  await expect(scope).toHaveAttribute('data-integration-chain', 'sales_to_production')
  await expect(plot(page, 'entities').getByRole('heading', { name: '销售受理到生产准备', exact: true })).toBeVisible()
  await expect(plot(page, 'entities').locator('[data-diagram-notation="entities"]')).toHaveText('ERD 实体关系图')
  await expect(chartTabs.getByRole('tab', { name: 'ERD 实体关系', exact: true })).toHaveAttribute('aria-selected', 'true')

  await system.click()
  const systemDiagram = plot(page, 'system')
  await expect(systemDiagram.locator('[data-diagram-notation="c4Container"]')).toHaveText('C4 容器图（参考）')
  await expect(systemDiagram.locator('svg [data-architecture-item="postgres"]')).toBeVisible()
  await expect(systemDiagram.locator('svg [data-architecture-item="web"]')).toBeVisible()
  await expect(systemDiagram.getByLabel('读图方式', { exact: true })).toHaveCount(0)
  await expect(systemDiagram.locator('.erp-diagram-view-controls__counts')).toContainText(/个节点 · \d+ 条关系/u)
  await expect(systemDiagram.locator('[data-diagram-layout-action]')).toBeDisabled()
  await systemDiagram.getByRole('button', { name: '图源说明', exact: true }).click()
  const systemSources = page.getByRole('dialog', { name: '图源说明', exact: true })
  await expect(systemSources).toContainText('正式前端入口')
  await expect(systemSources.getByRole('link')).toHaveCount(0)
  await verifyReadingDivider(page, '调整图中详情宽度', { right: true })
  await expect(systemSources).not.toContainText(/devSystemArchitecture\.mjs/u)
  await expect(systemSources.locator('[data-source-reference], .ant-typography-copy')).toHaveCount(0)
  await systemSources.getByRole('button', { name: '关闭图中详情', exact: true }).click()
  const layers = page.getByRole('tablist', { name: '架构层级', exact: true })
  const layer = (name) => layers.getByRole('tab', { name })
  const expectLocal = async () => {
    await expect(scope.locator('a, [role="link"], [href], [formaction]')).toHaveCount(0)
    await expect(scope.getByRole('radio')).toHaveCount(0)
    await expect(scope.getByText('按问题定位', { exact: true })).toHaveCount(0)
    await expect(scope.getByText('完整分区图', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '返回 系统架构', exact: true })).toHaveCount(0)
  }
  const layersInBounds = () => layers.evaluate((element) => {
    const parent = element.closest('[data-workbench-area="operations"]').getBoundingClientRect()
    return [...element.querySelectorAll('[role="tab"]')].every((tab) => {
      const { left, right } = tab.getBoundingClientRect()
      return left >= parent.left && right <= parent.right
    })
  })
  await expect(layers).toHaveClass(/erp-navigation-tabs--boxed/u)
  await expect(layers.getByRole('tab')).toHaveCount(6)
  await expect(layer(/系统总览/u)).toHaveAttribute('aria-selected', 'true')
  assert.equal(await layersInBounds(), true, '层级选择位于整页操作区')
  await expectLocal()

  const here = page.url()
  const go = systemDiagram.getByRole('button', { name: 'Go 业务服务，查看详情', exact: true })
  await go.press('Enter')
  const goDetails = systemDiagram.getByRole('dialog', { name: 'Go 业务服务', exact: true })
  await expect(goDetails.getByRole('region', { name: '节点依据' })).toContainText('后端分层')
  await expect(goDetails.getByRole('region', { name: '直接关系' })).toContainText('Web 入口 → Go 业务服务')
  await expect(goDetails.getByRole('button')).toHaveCount(1)
  await expectLocal()
  const startCanvas = systemDiagram.getByRole('region', { name: /画布$/u })
  await control(systemDiagram, 'reset').click()
  await startCanvas.evaluate((element) => { element.scrollLeft = 73 })
  const initialCanvas = await snapshot(startCanvas)
  assert(initialCanvas.x > 0, '以非零画布位置检查切层恢复')
  for (const back of [() => layer(/系统总览/u).click(), () => page.goBack()]) {
    await layer(/后端分层/u).click()
    const backend = plot(page, 'system-backend')
    await expect(backend.getByRole('heading', { name: '后端分层与访问控制' })).toBeVisible()
    await backend.getByRole('button', { name: '领域用例，查看详情', exact: true }).press('Enter')
    const detail = backend.getByRole('dialog', { name: '领域用例', exact: true })
    await expect(detail).toContainText('权限')
    await expectLocal()
    await detail.getByRole('button', { name: '关闭图中详情' }).click()
    await back()
    await expect(goDetails).toBeVisible()
    await expect(go).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => snapshot(startCanvas)).toEqual(initialCanvas)
    await expect(page).toHaveURL(here)
  }
  await goDetails.getByRole('button', { name: '关闭图中详情' }).click()
  await expect(go).toBeFocused()
  const relation = systemDiagram.getByRole('button', { name: 'Web 入口 → Go 业务服务 · 代理业务请求', exact: true })
  await relation.press('Enter')
  const edge = systemDiagram.getByRole('dialog', { name: /代理业务请求/u })
  await expect(edge).toContainText('提供电脑与手机')
  await expect(edge).toContainText('检查权限与业务条件')
  await expectLocal()
  await edge.getByRole('button', { name: '关闭图中详情' }).click()
  await expect(relation).toBeFocused()

  await layer(/业务边界/u).click()
  const boundary = plot(page, 'system-business')
  await expect(boundary.getByRole('button', { name: '节点与关系', exact: true })).toHaveCount(0)
  const beforeNode = await page.evaluate(() => [location.href, history.length])
  await boundary.getByRole('button', { name: '岗位协同，查看详情', exact: true }).click()
  const workflow = boundary.getByRole('dialog', { name: '岗位协同', exact: true })
  await expect(workflow).toBeVisible()
  await expectLocal()
  assert.deepEqual(await page.evaluate(() => [location.href, history.length]), beforeNode, '选中节点仅更新本图详情')
  const boundaryCanvas = boundary.getByRole('region', { name: /画布$/u })
  await control(boundary, 'reset').click()
  await boundaryCanvas.evaluate((element) => { element.scrollLeft = 81 })
  const boundaryReading = await snapshot(boundaryCanvas)
  await business.click()
  await expect(scope).toHaveAttribute('data-integration-chain', 'sales_to_production')
  await system.click()
  await expect(workflow).toBeVisible()
  await expect.poll(() => snapshot(boundaryCanvas)).toEqual(boundaryReading)
  await page.setViewportSize({ width: 390, height: 740 })
  await expect(boundary.getByRole('radio', { name: '卡片阅读' })).toHaveCount(0)
  await expect(boundaryCanvas).toBeVisible()
  await expect(boundaryCanvas.getByRole('button', { name: '库存事实，查看详情', exact: true })).toBeVisible()
  await expect(workflow).toBeVisible()
  await expect(control(boundary, 'fit-all')).toBeEnabled()
  // 工具栏提示浮层在窗口缩窄时退出，按动画结束后的实际页面宽度验收。
  await waitForFiniteAnimations(page)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  assert.equal(await layersInBounds(), true, '窄窗口架构入口换行且保持在操作区内')
  await page.setViewportSize({ width: 1040, height: 850 })
  await page.goto(new URL('?view=architecture&architectureTab=system&systemView=business&systemNode=workflow&systemReading=questions', start).href)
  await layers.waitFor()
  await expect(workflow).toBeVisible()
  await expect(layer(/业务边界/u)).toHaveAttribute('aria-selected', 'true')
  await expectLocal()
  await layer(/六层与内外扩展/u).click()
  await expect(page).toHaveURL((url) => !url.searchParams.has('systemNode'))
  const extensions = plot(page, 'system-extensions')
  for (const label of ['合作方只读（已有）', '外部适配（设计示例）', '外部执行（待实施）']) {
    const button = extensions.getByRole('button', { name: `${label}，查看详情`, exact: true })
    await button.press('Enter')
    const detail = page.getByRole('dialog', { name: label, exact: true })
    await expect(detail.getByRole('region', { name: '节点依据' })).toContainText('六层职责与接入范围')
    await expectLocal()
    await detail.getByRole('button', { name: '关闭图中详情' }).click()
    await expect(button).toBeFocused()
  }
  await layer(/部署拓扑/u).click()
  const topology = plot(page, 'system-deployment')
  await expect(topology.locator('[data-diagram-notation="c4Deployment"]')).toHaveText('C4 部署图（参考）')
  await expect(topology.getByText('单客户部署设计。实际入口、版本、健康与恢复点按登记目标核对。', { exact: true })).toBeVisible()
  await topology.getByRole('button', { name: '图源说明' }).click()
  await expect(systemSources).toContainText('安全与恢复')
  await expectLocal()
  await layer(/工程交付/u).click()
  const deliveryDiagram = plot(page, 'system-delivery')
  await expect(deliveryDiagram.getByRole('heading', { name: '工程交付与回读', exact: true })).toBeVisible()
  await expectLocal()
  await business.click()
  await expect(systemSources).toBeHidden()
}

export async function verifyIntegrationArchitectureRoundTrip(page) {
  const originalViewport = page.viewportSize()
  await verifyIntegrationSystemArchitecture(page)
  const start = new URL('/__dev/integration?view=architecture', page.url())
  const tabs = page.getByRole('tablist', { name: '架构与数据', exact: true })
  const system = tabs.getByRole('tab', { name: '系统架构', exact: true })
  const business = tabs.getByRole('tab', { name: '业务链路', exact: true })
  const chartTabs = page.getByRole('tablist', { name: '链路图形', exact: true })
  const scope = page.locator('[data-integration-scope]')
  const deliveryDiagram = plot(page, 'system-delivery')
  const restore = async (key, view, mark, before, title) => {
    const canvas = plot(page, view).getByRole('region', { name: /画布$/u })
    await expect(scope).toHaveAttribute('data-integration-chain', key)
    await expect(plot(page, view)).toBeVisible()
    await expect(mark).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('dialog', { name: title })).toBeVisible()
    await expect.poll(() => snapshot(canvas)).toEqual(before)
    assert.equal(new URL(page.url()).pathname, start.pathname)
  }
  const chainViews = views.filter(({ key }) => key !== 'sequence')

  const visited = []
  const operationsRead = new Set()
  const saved = new Map()
  for (const { key, label, nodes, edges } of DEV_FLOW_STATE_CATALOG.businessChains) {
    await chooseChain(page, label)
    for (const view of chainViews) {
      const tab = chartTabs.getByRole('tab', { name: view.tab, exact: true })
      await tab.click()
      const diagram = plot(page, view.key)
      const svg = diagram.locator('svg.ia-svg')
      const viewport = diagram.getByRole('region', { name: /画布$/u })
      const marks = view.key === 'entities'
        ? svg.locator('[data-architecture-entity] > [data-architecture-item]:first-child')
        : svg.locator('g[data-architecture-item]:not([data-architecture-relation])')
      await expect(svg).toBeVisible()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      if (view.key === 'lineage') {
        const stages = svg.locator('[data-architecture-group]')
        assert(await stages.count() >= 2, `${key} 按业务阶段分区`)
      }
      if (key === 'purchase_to_inventory') {
        await expect(svg.locator('[data-architecture-item]')).toHaveCount(view.marks)
        if (view.dimensions) await expect(svg).toHaveAttribute('viewBox', `0 0 ${view.dimensions.join(' ')}`)
      } else if (view.key === 'lineage') {
        await expect(marks).toHaveCount(nodes.length)
        await expect(svg.locator('[data-architecture-relation]')).toHaveCount(edges.length)
      } else {
        assert(await marks.count() > 2, `${key} 实体关系由真实表组成`)
      }

      const sourceButton = diagram.getByRole('button', { name: '图源说明', exact: true })
      await sourceButton.click()
      const source = page.getByRole('dialog', { name: '图源说明', exact: true })
      await expect(source).toContainText(view.key === 'entities' ? '生成字典' : key === 'purchase_to_inventory' ? '财务独立过账' : '业务链路登记')
      await expect(source).not.toContainText(/\.(?:mjs|md|go)\b/u)
      await expect(source.locator('[data-source-reference], .ant-typography-copy')).toHaveCount(0)
      await source.getByRole('button', { name: '关闭图中详情', exact: true }).press('Enter')
      await expect(source).toBeHidden()
      await expect(sourceButton).toBeFocused()

      const mark = marks.nth(1)
      await mark.press('Enter')
      await expect(mark).toHaveAttribute('aria-pressed', 'true')
      const detail = page.getByRole('dialog')
      if (key === 'purchase_to_inventory' && view.key === 'entities') {
        await expect(detail.getByRole('link', { name: /字段与约束$/u })).toHaveAttribute('href', /\/__dev\/docs\?path=server%2Fdocs%2Fdatabase/u)
      }
      await expect(detail.locator('[data-source-reference], .ant-typography-copy')).toHaveCount(0)
      await expect(detail).not.toContainText(/\.(?:mjs|md|go)\b/u)
      const title = await detail.getByRole('heading', { level: 3 }).first().textContent()
      await expect(detail.getByRole('button', { name: '关闭图中详情', exact: true })).toBeFocused()
      const direction = await diagram.getAttribute('data-diagram-direction')
      const opposite = direction === 'LR' ? 'TB' : 'LR'
      const viewBox = await svg.getAttribute('viewBox')
      const relations = await relationIds(svg)
      const switchDirection = diagram.locator('[data-diagram-layout-action="toggle"]')
      await expect(switchDirection).toHaveAccessibleName(opposite === 'LR' ? /横向布局$/u : /纵向布局$/u)
      await switchDirection.click()
      await expect(diagram).toHaveAttribute('data-diagram-direction', opposite)
      await expect(svg).not.toHaveAttribute('viewBox', viewBox)
      await expect(control(diagram, 'fit-all')).toHaveAttribute('aria-pressed', 'true')
      await expect(mark).toHaveAttribute('aria-pressed', 'true')
      await expect(detail.getByRole('heading', { name: title, exact: true })).toBeVisible()
      assert.deepEqual(await relationIds(svg), relations)
      await control(diagram, 'reset').click()
      await control(diagram, 'zoom-in').click()
      for (let step = 0; step < 6; step += 1) {
        const canPan = await viewport.evaluate((element) => (
          element.scrollWidth > element.clientWidth + 30 && element.scrollHeight > element.clientHeight + 30
        ))
        if (canPan) break
        await control(diagram, 'zoom-in').click()
      }
      await viewport.evaluate((element) => element.scrollTo(89, 113))
      const before = await snapshot(viewport)
      assert((before.x > 0 || before.y > 0) && Number(before.zoom) > 1, `${key} ${view.key} 画布可移动`)
      const graphState = { mark, before, title }
      saved.set(`${key}/${view.key}`, graphState)

      await system.click()
      await expect(deliveryDiagram).toBeVisible()
      await business.click()
      await restore(key, view.key, mark, before, title)
      visited.push(`${key}/${view.key}`)
    }

    const operations = operationsForChain(key)
    const sequenceTab = chartTabs.getByRole('tab', { name: '关键操作时序', exact: true })
    await expect(sequenceTab).toHaveCount(operations.length ? 1 : 0)
    if (operations.length) {
      await sequenceTab.click()
      const sequence = plot(page, 'sequence')
      const operationPicker = page.getByRole('group', { name: '关键操作', exact: true })
      await expect(operationPicker).toHaveCount(operations.length > 1 ? 1 : 0)
      for (const [index, operation] of operations.entries()) {
        if (index) await operationPicker.getByRole('button', { name: operation.label, exact: true }).click()
        if (operations.length > 1) await expect(operationPicker.getByRole('button', { name: operation.label, exact: true })).toHaveAttribute('aria-pressed', 'true')
        const diagram = operationDiagram(operation)
        await expect(sequence.getByRole('heading', { name: diagram.title, exact: true })).toBeVisible()
        await expect(page).toHaveURL((url) => url.searchParams.get('operation') === operation.rpc && url.searchParams.get('chain') === key)
        await expect(sequence.locator('[data-architecture-item]')).toHaveCount(8)
        for (const outcome of diagram.outcomes) await expect(sequence.getByText(outcome.copy, { exact: true })).toBeVisible()
        await expect.poll(async () => (await readGeometry(sequence)).fits).toBe(true)
        const geometry = await readGeometry(sequence)
        assert.equal(geometry.documentOverflow, 0, operation.rpc)
        assert.equal(geometry.outcomes, 2, operation.rpc)
        await sequence.locator('[data-architecture-item="message-1"]').click()
        const detail = page.getByRole('dialog', { name: diagram.messages[0].label, exact: true })
        const href = await detail.getByRole('link', { name: '查看方法合同' }).getAttribute('href')
        assert.equal(new URL(href, start).searchParams.get('rpc'), operation.rpc)
        await detail.getByRole('button', { name: '关闭图中详情' }).click()
        await expect(detail).toBeHidden()
        await readSVGExport(page, sequence, views.find((item) => item.key === 'sequence'), 8)
        operationsRead.add(operation.rpc)
      }
    }
    const savedEntity = saved.get(`${key}/entities`)
    await chartTabs.getByRole('tab', { name: 'ERD 实体关系', exact: true }).click()
    await restore(key, 'entities', savedEntity.mark, savedEntity.before, savedEntity.title)
  }
  assert.equal(visited.length, 22)
  assert.equal(operationsRead.size, 10)
  console.log('[integration-architecture] 10 项操作的消息、结果、合同和 SVG 导出通过')
  const purchase = DEV_FLOW_STATE_CATALOG.businessChains.find(({ key }) => key === 'purchase_to_inventory')
  await chooseChain(page, purchase.label)
  for (const view of chainViews) {
    await chartTabs.getByRole('tab', { name: view.tab, exact: true }).click()
    const state = saved.get(`${purchase.key}/${view.key}`)
    await restore(purchase.key, view.key, state.mark, state.before, state.title)
  }
  await page.goto(new URL('?view=architecture&chain=purchase_posting_corrections&architecture=sequence', start).href)
  await chartTabs.waitFor()
  await expect(plot(page, 'sequence')).toContainText('采购退货过账请求时序')
  await page.getByRole('group', { name: '关键操作' }).getByRole('button', { name: '已过账入库调整冲正' }).click()
  await page.reload()
  await chartTabs.waitFor()
  await expect(plot(page, 'sequence')).toContainText('引用原流水追加冲正')
  await expect(page).toHaveURL(/operation=purchase.cancel_purchase_receipt_adjustment/u)
  await chartTabs.getByRole('tab', { name: '数据血缘' }).click()
  await chartTabs.getByRole('tab', { name: '关键操作时序' }).click()
  await chooseChain(page, '成品出货到应收建立')
  await expect(plot(page, 'sequence')).toContainText('确认实际出货请求时序')
  await chooseChain(page, purchase.label)
  await expect(plot(page, 'sequence')).toContainText('采购入库请求时序')
  await expect(page).toHaveURL((url) => url.searchParams.get('operation') === 'purchase.post_purchase_receipt')
  await chooseChain(page, '生产异常决策与执行')
  await expect(page.getByText('该链路暂无关键操作时序，已显示数据血缘。', { exact: true })).toBeVisible()
  await expect(plot(page, 'lineage')).toBeVisible()
  await expect(page).toHaveURL((url) => !url.searchParams.has('operation') && !url.searchParams.has('sequenceFrom'))
  await page.goBack()
  await expect(plot(page, 'sequence')).toContainText('采购入库请求时序')
  await page.goto(new URL('?view=architecture&chain=production_to_inventory&architecture=sequence&operation=purchase.post_purchase_receipt', start).href)
  await chartTabs.waitFor()
  await expect(scope).toHaveAttribute('data-integration-chain', 'production_to_inventory')
  await expect(plot(page, 'entities')).toBeVisible()
  await chooseChain(page, purchase.label)
  await expect(scope).toHaveAttribute('data-integration-chain', purchase.key)
  await expect(plot(page, 'entities')).toBeVisible()
  await expect(page).toHaveURL((url) => url.searchParams.get('architecture') === 'entities')

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(new URL('?view=architecture&chain=production_to_inventory&architecture=lineage', start).href)
  await chartTabs.waitFor()
  const production = plot(page, 'lineage')
  const productionSvg = production.locator('svg.ia-svg')
  const productionViewport = production.getByRole('region', { name: /画布$/u })
  await expect(productionSvg).toBeVisible()
  await expect(control(production, 'fit-all')).toHaveAttribute('aria-pressed', 'true')
  const productionChain = DEV_FLOW_STATE_CATALOG.businessChains.find(({ key }) => key === 'production_to_inventory')
  await expect(productionSvg.locator('[data-architecture-item]')).toHaveCount(productionChain.nodes.length + productionChain.edges.length)
  const zoom = Number(await productionViewport.getAttribute('data-integration-zoom'))
  assert(zoom >= 0.55, '1280×720 生产链按阶段分区后全图缩放至少 55%')
  const onScreen = await productionViewport.evaluate((element) => {
    const canvas = element.getBoundingClientRect()
    const graph = element.querySelector('svg.ia-svg').getBoundingClientRect()
    return graph.left >= Math.max(0, canvas.left) - 1 && graph.right <= Math.min(window.innerWidth, canvas.right) + 1 &&
      graph.top >= Math.max(0, canvas.top) - 1 && graph.bottom <= Math.min(window.innerHeight, canvas.bottom) + 1
  })
  assert(onScreen, '生产血缘的四边均在首屏画布内')

  const salesUrl = new URL('?view=architecture&chain=sales_to_production&architecture=lineage', start).href
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto(salesUrl)
  await chartTabs.waitFor()
  const sales = plot(page, 'lineage')
  const salesCanvas = sales.getByRole('region', { name: /画布$/u })
  await expect(sales).toHaveAttribute('data-diagram-direction', 'LR')
  await expect(salesCanvas).toHaveClass(/erp-diagram-canvas/u)
  assert(Number(await salesCanvas.getAttribute('data-integration-zoom')) >= 0.95, '宽屏销售血缘适应全图时接近原始字号')
  await expect(sales.locator('[data-diagram-layout-action="toggle"]')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(sales).toHaveAttribute('data-diagram-direction', 'TB')
  await expect(sales.locator('[data-diagram-layout-action="toggle"]')).toBeVisible()
  assert.equal((await readGeometry(sales)).documentOverflow, 0)
  await sales.locator('[data-diagram-layout-action="toggle"]').click()
  await expect(sales).toHaveAttribute('data-diagram-direction', 'LR')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await expect(sales).toHaveAttribute('data-diagram-direction', 'LR')

  console.log('[integration-architecture] 22 个图形切换、图源和阅读状态恢复通过')
  await page.goto(new URL('?view=architecture&architecture=lineage&chain=purchase_to_inventory', start).href)
  await chartTabs.waitFor()
  const purchaseDiagram = plot(page, 'lineage')
  await purchaseDiagram.getByRole('button', { name: '正式入库确认，查看详情', exact: true }).press('Enter')
  const source = page.url()
  const handling = purchaseDiagram.getByRole('region', { name: '办理与交接' })
  await expect(handling).toContainText('仓库确认本次合格行入库')
  await expect(handling).toContainText('合格行待入库')
  await expect(handling).toContainText('已入库的合格批次')
  await expect(handling).toContainText('仅过账已检验通过')
  await expect(purchaseDiagram.locator('a[href*="/__dev/flow-explorer"]')).toHaveCount(0)
  await expect(page).toHaveURL(source)
  await expect(purchaseDiagram.getByRole('dialog', { name: '正式入库确认' })).toBeVisible()
  await purchaseDiagram.getByRole('button', { name: '关闭图中详情' }).click()
  await page.setViewportSize(originalViewport)
}

async function readGeometry(diagram) {
  return diagram.evaluate((root) => {
    const viewport = root.querySelector('.erp-integration-diagram__viewport')
    const bounds = viewport.getBoundingClientRect()
    const svg = root.querySelector('svg.ia-svg')
    const svgBounds = svg.getBoundingClientRect()
    return {
      viewport: [bounds.width, bounds.height],
      svg: [svgBounds.width, svgBounds.height],
      viewBox: [svg.viewBox.baseVal.width, svg.viewBox.baseVal.height],
      marks: svg.querySelectorAll('[data-architecture-item]').length,
      entities: svg.querySelectorAll('[data-architecture-entity]').length,
      groups: svg.querySelectorAll('[data-architecture-group]').length,
      outcomes: svg.querySelectorAll('[data-architecture-outcome]').length,
      documentOverflow: document.documentElement.scrollWidth - window.innerWidth,
      horizontalOverflow: viewport.scrollWidth - viewport.clientWidth,
      fits: viewport.scrollWidth <= viewport.clientWidth + 1 && viewport.scrollHeight <= viewport.clientHeight + 1,
    }
  })
}

async function readSVGExport(page, diagram, view, markCount) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    diagram.getByRole('button', { name: '导出 SVG', exact: true }).click(),
  ])
  const markup = await readFile(await download.path(), 'utf8')
  const result = await page.evaluate((source) => {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml')
    return {
      valid: !svg.querySelector('parsererror') && svg.documentElement.localName === 'svg',
      viewBox: svg.documentElement.getAttribute('viewBox'),
      marks: svg.querySelectorAll('[data-architecture-item]').length,
      fields: svg.querySelectorAll('[data-architecture-item^="field:"]').length,
      relationships: [...svg.querySelectorAll('[data-architecture-relation]')]
        .map((element) => element.getAttribute('data-architecture-relation')).sort(),
    }
  }, markup)
  assert.equal(result.valid, true)
  assert.equal(result.viewBox, `0 0 ${view.dimensions.join(' ')}`)
  assert.equal(result.marks, markCount)
  assert.match(download.suggestedFilename(), /\.svg$/u)
  if (view.key === 'entities') assert(result.fields >= 48)
  return result
}

function relationIds(scope) {
  return scope.locator('[data-architecture-relation]').evaluateAll((elements) => (
    elements.map((element) => element.dataset.architectureRelation).sort()
  ))
}

async function verifyDrawer(page, trigger, text, { keyboard = false } = {}) {
  if (keyboard) await trigger.press('Enter')
  else if (await trigger.getAttribute('data-architecture-relation')) await trigger.locator(':scope > text').click()
  else await trigger.click()
  const drawer = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: '关闭图中详情', exact: true }) })
  await expect(drawer.getByText(text, { exact: false })).toBeVisible()
  await drawer.getByRole('button', { name: '关闭图中详情', exact: true }).click()
  await expect(drawer).toBeHidden()
  await expect(trigger).toBeFocused()
}

export async function verifyIntegrationArchitecture(page, { diagramKeys = views.map(({ key }) => key), onCapture, onCheck } = {}) {
  const primary = page.getByRole('tablist', { name: '接口与数据视图', exact: true })
  await primary.getByRole('tab', { name: '架构与数据', exact: true }).click()
  await chooseChain(page, '采购下单到入库应付')
  const tabs = page.getByRole('tablist', { name: '链路图形', exact: true })
  for (const view of views.filter(({ key }) => diagramKeys.includes(key))) {
    await tabs.getByRole('tab', { name: view.tab, exact: true }).click()
    const diagram = plot(page, view.key)
    const viewport = diagram.locator('.erp-integration-diagram__viewport')
    await expect(diagram.locator('svg.ia-svg')).toBeVisible()
    await expect(control(diagram, 'fit-all')).toHaveAttribute('aria-pressed', 'true')
    await page.mouse.move(2, 2)
    const initial = await readGeometry(diagram)
    assert.equal(initial.fits, true, '首次打开时整张图在画布内')
    if (view.dimensions) assert.deepEqual(initial.viewBox, view.dimensions)
    assert.equal(initial.documentOverflow, 0)
    assert.equal(initial.marks, view.marks)
    const wire = diagram.locator('g[data-architecture-item]').filter({ has: page.locator('path.ia-line') }).first()
    await wire.hover()
    await expect(wire.locator('path.ia-line')).toHaveCSS('stroke-width', '3px')
    await page.mouse.move(2, 2)
    if (view.key === 'entities') assert.equal(initial.entities, 8)
    if (view.key === 'lineage') assert.equal(initial.groups, 3)
    if (view.key === 'sequence') assert.equal(initial.outcomes, 2)
    await onCapture?.(view.key)

    await control(diagram, 'reset').click()
    await expect(control(diagram, 'reset')).toHaveAttribute('aria-pressed', 'true')
    await expect(viewport).toHaveAttribute('data-integration-zoom', '1')
    const native = await readGeometry(diagram)
    assert.deepEqual(native.svg, initial.viewBox, '100% 还原原始阅读尺寸')
    assert.equal(native.documentOverflow, 0)
    if (view.key === 'entities') {
      const bounds = await viewport.boundingBox()
      await page.mouse.move(bounds.x + 14, bounds.y + 255)
      await page.mouse.down()
      await page.mouse.move(bounds.x + 14, bounds.y + 95, { steps: 5 })
      await page.mouse.up()
      await expect.poll(() => viewport.evaluate((node) => node.scrollTop)).toBeGreaterThan(90)
    }
    const scroll = () => viewport.evaluate((node) => [node.scrollLeft, node.scrollTop])
    const originalPosition = await scroll()
    const fullscreen = diagram.locator('[data-diagram-fullscreen-action="open"]')
    await fullscreen.click()
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.dataset.integrationDiagram)).toBe(view.key)
    await diagram.locator('[data-diagram-fullscreen-action="close"]').click()
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false)
    await expect(fullscreen).toBeFocused()
    await expect(control(diagram, 'reset')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(scroll).toEqual(originalPosition)
    await control(diagram, 'fit').click()
    await expect(control(diagram, 'fit')).toHaveAttribute('aria-pressed', 'true')
    assert((await readGeometry(diagram)).horizontalOverflow <= 1, '适配宽度收口图内横向滚动')
    await control(diagram, 'fit-all').click()
    await expect(control(diagram, 'fit-all')).toHaveAttribute('aria-pressed', 'true')
    const fitted = await readGeometry(diagram)
    assert.equal(fitted.fits, true)
    assert.deepEqual(fitted.svg, initial.svg, '重新适应全图回到初始尺寸')
    if (view.key === 'entities') {
      await page.mouse.move(2, 2)
      await onCapture?.('entities-fit')
    }
    const zoom = Number(await viewport.getAttribute('data-integration-zoom'))
    await control(diagram, 'zoom-in').click()
    const enlarged = Number(await viewport.getAttribute('data-integration-zoom'))
    assert(enlarged > zoom)
    const enlargedWidth = (await readGeometry(diagram)).svg[0]
    assert(enlargedWidth > fitted.svg[0])
    await control(diagram, 'zoom-out').click()
    await expect.poll(async () => Number(await viewport.getAttribute('data-integration-zoom'))).toBe(zoom)
    const exported = await readSVGExport(page, diagram, { ...view, dimensions: initial.viewBox }, native.marks)
    const visibleRelationships = await relationIds(diagram.locator('svg.ia-svg'))
    assert.deepEqual(exported.relationships, visibleRelationships)

    if (view.key === 'sequence') {
      await expect(diagram.locator('[data-diagram-layout-action]')).toBeDisabled()
      await verifyDrawer(page, diagram.locator('[data-architecture-item="message-4"]'), '已入库行不重复入库', { keyboard: true })
    } else if (view.key === 'entities') {
      await verifyDrawer(page, diagram.locator('[data-architecture-item="field:purchase_order_items.purchased_quantity"]'), 'numeric(20,6)')
      await expect(diagram.getByRole('button', { name: '节点与关系', exact: true })).toHaveCount(0)
      await expect(diagram.locator('svg.ia-svg [data-graph-node]')).toHaveCount(8)
      await expect(diagram.locator('svg.ia-svg [data-graph-edge]')).toHaveCount(10)
      const legend = diagram.getByRole('complementary', { name: '画布图例' })
      await expect(legend.locator('[data-line-kind="main"] b')).toHaveText('9')
      await expect(legend.locator('[data-line-kind="reference"] b')).toHaveText('1')
      await legend.locator('[data-line-kind="reference"]').press('ArrowRight')
      const logical = diagram.locator('svg [data-architecture-relation="finance_facts.source"]')
      await expect(logical).toHaveAttribute('data-connection-focus', 'lit')
      await logical.press('Enter')
      const relationship = page.getByRole('dialog', { name: /逻辑来源引用/u })
      await expect(relationship.getByText('source_type = PURCHASE_RECEIPT', { exact: false })).toBeVisible()
      await onCapture?.('entities-detail')
      await relationship.getByRole('button', { name: '关闭图中详情', exact: true }).click()
      await expect(logical).toBeFocused()
      await control(diagram, 'reset').click()
      await viewport.evaluate((element) => { element.scrollTop = element.scrollHeight })
      const loop = diagram.locator('svg [data-architecture-relation="inventory_txns.reversal_of_txn_id"]')
      const wire = await loop.locator('path.ia-line').getAttribute('d')
      assert.deepEqual(wire.match(/[ML]|-?[\d.]+/gu), ['M', '1245', '754', 'L', '1310', '754', 'L', '1310', '918', 'L', '1245', '918'])
      await onCapture?.('entities-reversal-native')
      await loop.getByText('0..1 : 0..1', { exact: true }).click()
      const reversal = page.getByRole('dialog', { name: /库存流水 → 库存流水/u })
      await expect(reversal.getByText('冲正流水引用原流水，不能引用同一条记录。', { exact: false })).toBeVisible()
      await onCapture?.('entities-reversal-detail')
      await reversal.getByRole('button', { name: '关闭图中详情', exact: true }).click()
      await expect(reversal).toBeHidden()
      await expect(loop).toBeFocused()
      const finance = diagram.getByRole('button', { name: '财务事实，查看详情', exact: true })
      await finance.click({ position: { x: 60, y: 12 } })
      const readingPosition = await scroll()
      await page.getByRole('link', { name: '查看业务财务事实字段与约束', exact: true }).click()
      await page.waitForURL((url) => url.pathname === '/__dev/docs' && url.hash === '#table-finance-facts')
      await page.locator('#table-finance-facts').waitFor({ state: 'attached' })
      await page.goBack()
      const restored = page.getByRole('dialog', { name: '财务事实', exact: true })
      await expect(restored).toBeVisible()
      // The open drawer temporarily hides the viewport from assistive technology.
      assert.equal(await control(diagram, 'reset').getAttribute('aria-pressed'), 'true')
      await expect.poll(scroll).toEqual(readingPosition)
      await restored.getByRole('button', { name: '关闭图中详情', exact: true }).click()
      await expect(finance).toBeFocused()
      await expect(finance).toHaveAttribute('aria-pressed', 'true')
      assert.equal(new URL(page.url()).searchParams.get('table'), 'finance_facts')
    } else {
      await verifyDrawer(page, diagram.getByRole('button', { name: '财务独立确认过账，查看详情', exact: true }), '财务核对草稿后经独立过账动作确认', { keyboard: true })
      await verifyDrawer(page, diagram.getByRole('button', { name: /逻辑来源引用/u }), '按已入库行及有效差额计算')
    }
    if (view.key !== 'sequence') {
      await diagram.locator('[data-diagram-layout-action="toggle"]').click()
      await expect(diagram).toHaveAttribute('data-diagram-direction', 'TB')
      await expect(control(diagram, 'fit-all')).toHaveAttribute('aria-pressed', 'true')
      const verticalGeometry = await readGeometry(diagram)
      assert.equal(verticalGeometry.fits, true)
      if (view.key === 'lineage') assert.equal(verticalGeometry.groups, 3)
      const verticalExport = await readSVGExport(page, diagram, { ...view, dimensions: verticalGeometry.viewBox }, native.marks)
      assert.deepEqual(verticalExport.relationships, visibleRelationships)
      await diagram.locator('[data-diagram-layout-action="toggle"]').click()
      await expect(diagram).toHaveAttribute('data-diagram-direction', 'LR')
    }
    await onCheck?.({ key: view.key, initial, native, fitted, enlarged, exported })
  }
}
