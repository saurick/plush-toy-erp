import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { chooseWorkbenchFilter } from './workbenchFilter.mjs'
import { BUSINESS_CONNECTION_RULES_PATH, readBusinessConnectionRules } from '../../src/dev-workbench/config/devBusinessConnectionRules.mjs'
import { assertFitCenter, verifyDiagramInventory } from './diagramGeometryScenario.mjs'
import { verifyArchiveLinks, verifyNodeSlice } from './modelWorkspaceMenu.mjs'
import { inspectDrawing } from './diagramGeometryChecks.mjs'
import { readExample } from './diagramMeasurements.mjs'
import { verifyLegendDivider } from './splitDividerAssertions.mjs'
import { assertReadingView, assertCompleteDiagramTools, zoomToReadable } from './diagramViewControlsAssertions.mjs'
import { assertReadableOnBackground } from './colorAssertions.mjs'
import { clickERPThemeOption } from './themeAssertions.mjs'
import { createMermaidSvgExportScenario } from './mermaidSvgExportScenario.mjs'

async function verifyFormalDirectory(page, assert, assertNoHorizontalOverflow) {
  const library = page.getByRole('navigation', { name: '图形目录', exact: true })
  const detail = page.locator('.erp-figure-detail')
  const find = page.getByRole('searchbox', { name: '搜索正式图形' })
  await expect(library.getByRole('button', { name: /^业务地图/u })).toHaveAttribute('aria-current', 'true')
  const groupBy = async (name) => {
    const radio = page.getByRole('radio', { name, exact: true })
    await radio.locator('..').click()
    await expect(radio).toBeChecked()
  }
  await expect(page.getByRole('radio', { name: '按图种', exact: true })).toBeChecked()
  await expect(library.getByRole('button', { name: /^关系图\s*\d+/u })).toBeVisible()
  await expect(detail).toContainText('关系图 · 业务结构')
  const divider = page.getByRole('slider', { name: '调整图形目录宽度' })
  await divider.press('ArrowRight')
  await library.getByRole('button', { name: /^采购链路图/u }).press('Enter')
  await expect(detail.getByRole('link', { name: '采购链路图' })).toHaveAttribute('href', '/__dev/flow-explorer?chain=purchase_to_inventory')
  await expect(detail).toContainText('BusinessChainDesigner.jsx:')
  await expect(detail).toContainText('dev-diagram-geometry')
  await expect(detail).toContainText('模块引用')
  await expect(detail.getByRole('region', { name: '关联规则示例' })).toBeVisible()
  await groupBy('按用途')
  await expect(library.getByRole('button', { name: /^业务结构\s*\d+/u })).toBeVisible()
  await expect(library.locator('[data-figure-id="purchase"]')).toHaveAttribute('aria-current', 'true')
  await expect(page).toHaveURL((url) => url.searchParams.get('group') === 'task' && url.searchParams.get('item') === 'purchase')
  await groupBy('按图种')
  await expect(library.locator('[data-figure-id="purchase"]')).toBeInViewport()
  await find.fill('决策图表')
  await expect(library.locator('[data-figure-id]')).toHaveCount(2)
  await library.locator('[data-figure-id="decisions"]').click()
  await groupBy('按用途')
  await expect(find).toHaveValue('决策图表')
  const decisionLink = detail.getByRole('link', { name: 'DMN 决策表与决策需求图', exact: true })
  await decisionLink.click()
  await expect(page.getByRole('tab', { name: '决策规则', selected: true })).toBeVisible()
  await page.goBack()
  await expect(decisionLink).toBeFocused()
  await expect(page.getByRole('radio', { name: '按用途', exact: true })).toBeChecked()
  await expect(find).toHaveValue('决策图表')
  await chooseWorkbenchFilter(page, '阅读任务', '测试与执行')
  await expect(library.locator('[data-figure-id]')).toHaveCount(1)
  await groupBy('按图种')
  await expect(library.locator('[data-figure-id="release"]')).toHaveAttribute('aria-current', 'true')
  await expect(page).toHaveURL((url) => !url.searchParams.has('group') && url.searchParams.get('task') === '测试与执行' && url.searchParams.get('q') === '决策图表')
  await page.getByRole('button', { name: '清除筛选', exact: true }).click()
  await find.fill('系统分层职责与扩展边界')
  await expect(detail.locator('figure[data-doc-diagram="architecture"]')).toBeVisible()
  await expect(detail.getByRole('link', { name: /six-layers/u })).toHaveAttribute('href', /#six-layers$/u)
  await find.fill('useBusinessStatistics')
  await expect(library.locator('button[data-figure-id]')).toHaveCount(3)
  await library.locator('[data-figure-id="share"]').click()
  await detail.getByRole('button', { name: /白熊 · 已交齐 80%/u }).click()
  await expect(detail.getByRole('status')).toContainText('已交齐 8 / 10 单')
  await library.getByRole('button', { name: /^客户应收账龄图/u }).click()
  await expect(detail).toContainText('业务汇总 › 应收账龄')
  await find.fill('')
  await chooseWorkbenchFilter(page, '引用检查', /^目录外使用/u)
  await expect(library.locator('[data-figure-id]')).toHaveCount(0)
  await chooseWorkbenchFilter(page, '引用检查', /^ERP 使用/u)
  await expect(library.getByRole('button', { name: /^列表交付进度/u })).toBeVisible()
  await find.fill('ProgressCompactContent.jsx')
  await chooseWorkbenchFilter(page, '引用检查', /^未发现引用/u)
  await expect(page.getByText('当前范围未发现孤立绘图文件')).toBeVisible()
  await find.fill('')
  await chooseWorkbenchFilter(page, '引用检查', /^仅演示/u)
  await expect(library.locator('[data-figure-id="share"], [data-figure-id="shortage"], [data-figure-id="batch"]')).toHaveCount(0)
  await chooseWorkbenchFilter(page, '引用检查', /^ERP 使用/u)
  await library.locator('[data-figure-id="document-topology"]').click()
  const topology = detail.locator('.erp-document-topology')
  const overview = topology.getByRole('button', { name: '适应单据血缘拓扑全图' })
  await assertReadingView(overview)
  await assertCompleteDiagramTools(page, '单据血缘拓扑')
  const rework = topology.locator('[data-graph-node="again"]')
  await rework.click()
  await expect(detail.locator('.erp-figure-sample > [role=status]')).toHaveText('返工 B')
  await expect(topology.locator('path[data-connection-kind="exception"]')).toHaveCSS('stroke-dasharray', /8.+3.+3.+3/u)
  await topology.getByRole('button', { name: '适配单据血缘拓扑宽度' }).click()
  await topology.getByRole('button', { name: '隐藏图例' }).click()
  await expect(topology.locator('[data-diagram-legend-target]')).toBeHidden()
  await expect(rework).toHaveAttribute('aria-pressed', 'true')
  await topology.getByRole('button', { name: '显示图例' }).click()
  await assertReadingView(overview)
  await library.locator('[data-figure-id="delivery-change"]').click()
  await expect(detail.getByRole('img', { name: /延期 5 天/u })).toBeVisible()
  await library.getByRole('button', { name: /^批次甘特图/u }).click()
  const listedIds = () => library.locator('[data-figure-id]').evaluateAll((items) => items.map((item) => item.dataset.figureId).sort())
  const erpFigures = await listedIds()
  await detail.getByRole('button', { name: 'B 批' }).click()
  await expect(detail.getByRole('status')).toHaveText('B 批 · 历时 3 天')
  await page.setViewportSize({ width: 390, height: 760 })
  await expect(divider).toHaveCount(0)
  await groupBy('按用途')
  await expect(detail.getByRole('status')).toHaveText('B 批 · 历时 3 天')
  await expect(library.getByRole('button', { name: /^进度与数量\s*7$/u })).toBeVisible()
  assert.deepEqual(await listedIds(), erpFigures, '换组保留全部 ERP 图形')
  await groupBy('按图种')
  await expect(detail.getByRole('status')).toHaveText('B 批 · 历时 3 天')
  assert.deepEqual(await listedIds(), erpFigures)
  await assertNoHorizontalOverflow(page, '图形目录窄屏')
  await library.getByRole('button', { name: /^物料缺口图/u }).click()
  await expect(detail.getByRole('region', { name: '物料齐套缺口图' })).toContainText('净缺口 600 颗')
  await page.setViewportSize({ width: 1280, height: 720 })
  await divider.press('Enter')
  await page.getByRole('button', { name: '用途速查' }).click()
  const directoryCount = 29
  const table = page.getByRole('table', { name: '正式控制台图形目录', exact: true })
  const questions = table.locator('th[scope="row"]')
  const rows = table.locator('tbody tr:has(th[scope="row"])')
  const bar = page.locator('[data-workbench-area="operations"] [data-workbench-toolbar]')
  const toolbar = bar.getByRole('group', { name: '图形目录筛选' })
  const count = toolbar.getByRole('status')
  const search = page.getByRole('searchbox', { name: '搜索正式图形', exact: true })
  const task = page.getByRole('button', { name: /^阅读任务：/u })
  const source = page.getByRole('link', { name: '规则源文档', exact: true })
  const viewTabs = bar.getByRole('tablist', { name: '可视化内容', exact: true })
  const figureLink = (name) => table.getByRole('link', { name, exact: true })
  const selectedTask = async (name) => {
    await task.press('ArrowDown')
    await page.getByRole('dialog', { name: '选择阅读任务' }).getByRole('button', { name, exact: true }).click()
  }
  const taskValue = task
  const assertTaskValue = async (name) => {
    await expect(taskValue).toHaveText(name)
    assert(await taskValue.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), `阅读任务「${name}」完整可读`)
  }
  const headings = table.getByRole('columnheader')
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(headings).toHaveText(['查看目的', '推荐可视化', '所在工具'])
  await expect(questions).toHaveCount(directoryCount)
  await expect(questions.first()).toHaveText('ERP 能力范围')
  await expect(count).toHaveText(`${directoryCount} 个查看目的`)
  await expect(toolbar.getByRole('link')).toHaveCount(0)
  await expect(table.locator('th[scope="rowgroup"]')).toHaveText([
    '业务结构10 项', '数据与架构7 项', '责任与治理4 项', '测试与执行7 项', '资源组织1 项',
  ])
  await expect(table.getByRole('link')).toHaveCount(directoryCount)
  await expect(table.locator('tr[data-row-action]')).toHaveCount(directoryCount)
  await expect(rows).toHaveCount(directoryCount)
  await expect(figureLink('公式体系')).toHaveAttribute('href', '/__dev/business-rules?view=formulas')
  await expect(figureLink('采购链路图')).toHaveAttribute('href', '/__dev/flow-explorer?chain=purchase_to_inventory')
  await expect(figureLink('发布条件分支图')).toHaveAttribute('href', '/__dev/version-center/guide#dev-version-guide-conditions-title')
  await expect(figureLink('发布记录分布条')).toHaveAttribute('href', '/__dev/version-center?view=history')
  await expect(figureLink('成套备份与隔离恢复核验闭环')).toHaveAttribute('href', '/__dev/drill-recovery')
  assert(await rows.evaluateAll((items) => items.every((row) =>
    row.cells[1].querySelectorAll('a[href="/__dev"], a[href^="/__dev/"]').length === 1 &&
    row.cells.length === 3 && row.matches('[tabindex="0"][aria-haspopup="dialog"]') && !row.querySelector('button')
  )), '图名保留真实地址，整行查阅规范')
  await expect(rows.locator('.erp-dev-visualization__form-label')).toHaveText([
    '结构化卡片式示意图 · 节点', '结构化卡片式示意图 · 分层',
  ])
  await expect(viewTabs.getByRole('tab')).toHaveText(['图形目录', '建模规范', '图例与交互'])
  await assertTaskValue('全部')
  await expect(bar).toHaveCount(1)
  const controls = await Promise.all([viewTabs, count, task, search].map((control) => control.boundingBox()))
  const centers = controls.map(({ y, height }) => y + height / 2)
  assert(Math.max(...centers) - Math.min(...centers) <= 1, '1280 宽屏的视图、阅读任务、结果数与搜索框同排')
  const geometry = await table.evaluate((element) => {
    const first = element.tBodies[0].rows[1]
    return {
      ratio: first.cells[0].getBoundingClientRect().width / element.getBoundingClientRect().width,
      shadow: getComputedStyle(first.cells[0]).boxShadow,
      header: element.tHead.getBoundingClientRect().height,
      headings: [...element.tHead.rows[0].cells].map((cell) => {
        const style = getComputedStyle(cell)
        const range = document.createRange()
        range.selectNodeContents(cell)
        return [style.fontSize, style.fontWeight, range.getClientRects().length]
      }),
      rows: [...element.querySelectorAll('tbody tr:has(th[scope="row"])')].map((row) => row.getBoundingClientRect().height),
      action: first.cells[2].getBoundingClientRect(),
      identity: first.cells[2].querySelector('span').getBoundingClientRect(),
    }
  })
  assert(geometry.ratio > 0.30 && geometry.ratio < 0.32, '查看目的占约三成宽度')
  assert.equal(geometry.header, 40, '查阅表共用 40px 表头')
  assert.deepEqual(geometry.headings, Array.from({ length: 3 }, () => ['12px', '650', 1]), '三个表头均为单行辅助文字')
  // 所在工具与视图各占一行，紧凑单元格上下各 4px，整表末行不画下边框。
  await expect(rows.first().locator('td').last()).toHaveCSS('line-height', '19.5px')
  await expect(rows.first().locator('td').last()).toHaveCSS('padding', '4px 11px')
  assert.deepEqual(geometry.rows, Array.from({ length: directoryCount }, (_, i) => i === directoryCount - 1 ? 47 : 48))
  assert(geometry.identity.width > 0 && geometry.identity.left >= geometry.action.left && geometry.identity.right <= geometry.action.right, '工具名称完整保留在查阅行内')
  assert.equal(geometry.shadow, 'rgb(220, 228, 223) -1px 0px 0px 0px inset', '目录首列沿用共享查阅表的网格列线')

  await page.setViewportSize({ width: 1166, height: 984 })
  await assertNoHorizontalOverflow(page, '正式图形目录 1166')
  for (const alias of ['卡片', '卡片式', '结构化卡片式示意图', 'Card-based Diagram']) {
    await search.fill(alias)
    await expect(questions).toHaveText(['采购入库办理入口', '系统分层职责与扩展边界'])
    await expect(count).toHaveText('2 个查看目的')
  }
  const searchBox = await search.boundingBox()
  await selectedTask('责任与治理')
  await expect(count).toHaveText('0 个查看目的')
  await expect(page.getByText('没有匹配的正式图形', { exact: true })).toBeVisible()
  const activeSearchBox = await search.boundingBox()
  assert(Math.abs(searchBox.x - activeSearchBox.x) <= 1 && Math.abs(searchBox.y - activeSearchBox.y) <= 1, '从有结果切换到空结果时搜索框位置稳定')
  await page.getByRole('button', { name: '清除查询', exact: true }).click()
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('')
  await expect(count).toHaveText('4 个查看目的')
  await assertTaskValue('责任与治理')
  await toolbar.getByRole('button', { name: '清除筛选', exact: true }).click()
  await expect(questions).toHaveCount(directoryCount)
  await search.fill('节点连接关系')
  const neighbors = figureLink('节点上下游关系图')
  await expect(neighbors).toHaveAttribute('href', '/__dev/flow-explorer?library=all&node=step%3Amaterial_request%3Acreates_source%3Agenerated_purchase_order')
  await neighbors.press('Enter')
  await expect(page.locator('[data-selected-node]')).toContainText('生成厂商采购单')
  const node = page.locator('[data-selected-node]')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await node.locator('[data-graph-node="output"]').click()
  await expect(node.locator('[data-contract-detail="output"]')).toContainText('按厂商生成的已批准采购单')
  await page.goBack()
  await expect(search).toHaveValue('节点连接关系')
  await expect(neighbors).toBeFocused()
  await search.fill('')

  await selectedTask('数据与架构')
  await assertTaskValue('数据与架构')
  await expect(count).toHaveText('7 个查看目的')
  await expect(questions).toHaveText(['系统分层职责与扩展边界', 'ERP 接口与数据流向', '数据表关联关系', '业务数据来源', '前后端请求路径', '网络与存储依赖', '部署结构'])
  await search.fill('不存在的图')
  await expect(count).toHaveText('0 个查看目的')
  await expect(page.getByText('没有匹配的正式图形', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '清除筛选', exact: true }).click()
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('')
  await expect(questions).toHaveCount(directoryCount)
  await expect(page).not.toHaveURL(/(?:task|q)=/u)

  await search.fill('迁移')
  const migration = figureLink('迁移事务与恢复图')
  await migration.press('Enter')
  await expect(page).toHaveURL(/#database-migration-recovery$/u)
  await expect(page.getByRole('region', { name: '数据库完整升级流程图画布', exact: true }).locator('svg.flowchart')).toBeVisible()
  await page.goBack()
  await expect(search).toHaveValue('迁移')
  await expect(migration).toBeFocused()

  await selectedTask('数据与架构')
  await search.fill('数据库说明 ＥＲＤ')
  await expect(questions).toHaveText(['数据表关联关系'])
  await expect(page).toHaveURL((url) => url.searchParams.get('task') === '数据与架构' && url.searchParams.get('q') === '数据库说明 ＥＲＤ')
  const directoryUrl = page.url()
  const specification = table.getByTitle('查看规范 · ERD 实体关系图', { exact: true })
  const openGraph = figureLink('ERD 实体关系图')
  const entityUrl = '/__dev/integration?view=architecture&architecture=entities&chain=purchase_to_inventory'
  const dialog = page.getByRole('dialog', { name: /^ERD 实体关系图/u })
  await expect(openGraph).toHaveAttribute('href', entityUrl)
  await openGraph.press('Enter')
  await expect(page).toHaveURL((url) => url.pathname + url.search === entityUrl)
  await expect(page.getByRole('button', { name: '链路图形：ERD 实体关系', exact: true })).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('[data-integration-diagram="entities"] [data-diagram-notation="entities"]')).toHaveText('ERD 实体关系图')
  await page.goBack()
  await expect(page).toHaveURL(directoryUrl)
  await expect(openGraph).toBeFocused()
  await expect(search).toHaveValue('数据库说明 ＥＲＤ')
  await assertTaskValue('数据与架构')

  await specification.press('Enter')
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(directoryUrl)
  await expect(dialog).toContainText('数据表关联关系')
  await expect(dialog).toContainText('选取的 8 张表')
  await expect(dialog.locator('dt')).toHaveText(['阅读方向', '图形语义', '交互', '验收'])
  const panel = page.locator('.app-side-target').filter({ has: dialog })
  assert.equal(Math.round((await panel.boundingBox()).width), 490, '桌面规范侧栏宽度')
  assert.equal((await dialog.boundingBox()).width, await panel.evaluate((element) => element.clientWidth), '规范占满侧栏内容区')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(specification).toBeFocused()

  await page.setViewportSize({ width: 390, height: 600 })
  await assertNoHorizontalOverflow(page, '正式图形目录 390')
  const tableViewport = page.getByRole('region', { name: '图形目录结果', exact: true })
  await specification.getByRole('cell').last().scrollIntoViewIfNeeded()
  const inline = await tableViewport.evaluate((element) => element.scrollLeft)
  assert(inline > 0, '窄屏图形表在自身容器中横向滚动查看规范')
  await specification.press('Enter')
  await expect(dialog).toBeVisible()
  await assertNoHorizontalOverflow(page, '规范侧栏 390')
  await expect(dialog.locator('a[href]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(directoryUrl)
  await expect(questions).toHaveText(['数据表关联关系'])
  await expect(specification).toBeFocused()
  assert.equal(await tableViewport.evaluate((element) => element.scrollLeft), inline, '返回时恢复表内横向位置')

  await page.setViewportSize({ width: 1166, height: 984 })
  await specification.getByRole('rowheader').click()
  await expect(dialog.getByRole('heading', { name: '依据与查证', exact: true })).toBeVisible()
  await expect(dialog).toContainText('外键及可空性来自 Ent 生成说明')
  await expect(dialog).toContainText('一对多和可选关联')
  await expect(dialog).toContainText('数据库说明')
  await expect(dialog.locator('a[href]')).toHaveCount(0)
  await dialog.getByRole('button', { name: '关闭规范' }).click()
  await expect(page).toHaveURL(directoryUrl)
  await expect(specification).toBeFocused()

  const guide = page.locator('.erp-dev-visualization article')
  await viewTabs.getByRole('tab', { name: '图例与交互', exact: true }).click()
  const diagrams = await verifyNotation(page, assert, assertNoHorizontalOverflow)
  await viewTabs.getByRole('tab', { name: '图形目录', exact: true }).click()
  await expect(questions).toHaveText(['数据表关联关系'])
  await source.press('Enter')
  await expect(page).toHaveURL(/#workbench-visualization-entries$/u)
  await expect(page.getByRole('heading', { name: /^正式控制台入口/u })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(directoryUrl)
  await expect(source).toBeFocused()
  await expect(search).toHaveValue('数据库说明 ＥＲＤ')

  await selectedTask('全部')
  const examples = [
    ['ERP 六层职责图', 'erp-layers', 'ERP 的六层职责', 'six-layers'],
    ['采购入库节点图', 'purchase-inbound', '采购入库确认的两个办理入口', 'node-input-execution-output'],
  ]
  for (const [label, figure, title, anchor] of examples) {
    await search.fill(label)
    await expect(page).toHaveURL((url) => url.searchParams.get('q') === label)
    const link = figureLink(label)
    const sourceUrl = page.url()
    await expect(link).toHaveAttribute('href', `/__dev/visualization?figure=${figure}`)
    await link.press('Enter')
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    const original = page.getByRole('link', { name: '查看原文', exact: true })
    await expect(original).toBeVisible()
    await expect(original).toHaveAttribute('href', new RegExp(`^/__dev/docs[?]path=.+#${anchor}$`, 'u'))
    await page.goBack()
    await expect(page).toHaveURL(sourceUrl)
    await expect(link).toBeFocused()
    await expect(search).toHaveValue(label)
    const trigger = table.getByTitle(`查看规范 · ${label}`, { exact: true })
    await trigger.press('Enter')
    const figureSpecification = page.getByRole('dialog', { name: new RegExp(label, 'u') })
    await expect(figureSpecification.getByRole('heading', { name: '依据与查证', exact: true })).toBeVisible()
    await expect(figureSpecification.locator('a[href]')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(sourceUrl)
    await expect(trigger).toBeFocused()
    await expect(search).toHaveValue(label)
  }

  await search.fill('Card-based Diagram')
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === 'Card-based Diagram')
  await selectedTask('业务结构')
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === 'Card-based Diagram' && url.searchParams.get('task') === '业务结构')
  await expect(questions).toHaveText(['采购入库办理入口'])
  const filteredUrl = page.url()
  await page.setViewportSize({ width: 1166, height: 600 })
  const inbound = figureLink('采购入库节点图')
  await inbound.press('Enter')
  await expect(page.getByRole('heading', { name: '采购入库确认的两个办理入口', exact: true })).toBeVisible()
  await expect(page.locator('.erp-dev-reference')).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(filteredUrl)
  await expect(inbound).toBeFocused()
  await expect(search).toHaveValue('Card-based Diagram')
  await assertTaskValue('业务结构')

  await toolbar.getByRole('button', { name: '清除筛选', exact: true }).click()
  const layers = figureLink('ERP 六层职责图')
  await layers.scrollIntoViewIfNeeded()
  await layers.focus()
  const catalogScroll = await page.evaluate(() => window.scrollY)
  assert(catalogScroll > 0, '在完整目录滚动后打开专题图')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'ERP 的六层职责', exact: true })).toBeVisible()
  await page.goBack()
  await expect(layers).toBeFocused()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(catalogScroll)

  await page.goto(new URL('/__dev/visualization?figure=purchase-inbound', page.url()).href)
  await expect(page.getByRole('heading', { name: '采购入库确认的两个办理入口', exact: true })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 760 })
  const documentFigure = page.locator('.erp-dev-visualization__figure')
  const captionSize = () => documentFigure.locator('.erp-dev-visualization__figure-sheet').evaluate((sheet) => {
    const label = sheet.querySelector('strong')
    return parseFloat(getComputedStyle(label).fontSize) * sheet.getBoundingClientRect().width / sheet.offsetWidth
  })
  await expect.poll(captionSize).toBeLessThan(12)
  await zoomToReadable(documentFigure.locator('[data-diagram-zoom-action="zoom-in"]'), captionSize)
  await expect.poll(captionSize).toBeGreaterThanOrEqual(12)
  await documentFigure.locator('[data-diagram-zoom-action="fit-all"]').click()
  await assertFitCenter(page, '采购入库文档图恢复全图', true)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await viewTabs.getByRole('tab', { name: '图例与交互', exact: true }).click()
  await expect(diagrams).toHaveCount(6)
  await expect(guide).toHaveCount(0)
  await expect(page).toHaveURL((url) => !url.searchParams.has('figure'))
}

async function installTopologyFixtures(page) {
  // 固定页面证据，避免把当前 Git 状态和个人覆盖报告当作图形用例的前提。
  const { installTestingFixtures } = await import('./devTestingOverviewAssertions.mjs')
  const { installDiagnosticPlan } = await import('./devQualityGateLayoutScenarios.mjs')
  const { createQualityGapFixture } = await import('./devQualityGateScenarios.mjs')
  await installTestingFixtures(page)
  const plan = { localGate: 'focused', writes: 0 }
  await installDiagnosticPlan(page, plan)
  await page.route('**/__dev/api/qa/quality-gates/gaps?*', (route) => route.fulfill({ json: createQualityGapFixture() }))
  await page.route('**/__dev/api/qa/business-chain-audit', (route) => route.fulfill({ json: { batches: [] } }))
  return plan
}

async function verifySpecialistLegend(page, chart, caption) {
  const legend = chart.getByRole('complementary', { name: '画布图例' })
  const drawing = chart.locator('svg.ia-svg')
  await expect(chart.locator('[data-diagram-legend-target]')).toHaveCount(1)
  await expect(chart.getByRole('button', { name: '节点与关系', exact: true })).toHaveCount(0)
  await expect(legend).toBeVisible()
  await expect(legend).toContainText(caption)
  await expect(legend).toHaveAttribute('id', await chart.locator('[data-diagram-legend-action]').getAttribute('aria-controls'))
  await assertCompleteDiagramTools(page, caption)
  const keys = legend.locator('[data-line-kind]')
  const lit = drawing.locator('[data-graph-edge][data-connection-focus="lit"]')
  const nodes = drawing.locator('[data-graph-node][data-connection-focus="lit"]')
  const total = await drawing.locator('[data-graph-edge]').count()
  let sum = 0
  for (const key of await keys.all()) {
    const kind = await key.getAttribute('data-line-kind')
    const wires = drawing.locator(`path[data-graph-edge-kind="${kind}"]`)
    const count = await wires.count()
    expect(count).toBeGreaterThan(0)
    sum += count
    await expect(key.locator('b')).toHaveText(String(count))
    const sample = key.locator('svg > path').first()
    // 水平笔画的几何高度为零，检查承载它的图标和实际笔画。
    await expect(key.locator('svg')).toBeVisible()
    expect(await sample.evaluate((el) => el.getTotalLength() > 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      getComputedStyle(el).stroke !== 'none' && parseFloat(getComputedStyle(el).strokeWidth) > 0)).toBe(true)
    const style = (line) => line.evaluate((el) => [getComputedStyle(el).stroke, getComputedStyle(el).strokeDasharray])
    expect(await style(sample)).toEqual(await style(wires.first()))
    await key.press('Enter')
  }
  expect(sum).toBe(total)
  await expect(lit).toHaveCount(total)
  await keys.first().press('ArrowRight')
  await expect(lit).toHaveCount(1)
  await expect(lit.locator('path[marker-end]')).toHaveCSS('stroke-width', '3px')
  await expect(nodes).toHaveCount(2)
  await keys.first().press('Escape')
  await expect(lit).toHaveCount(total)
  await chart.getByRole('button', { name: '隐藏图例' }).press('Enter')
  await expect(legend).toBeHidden()
  await expect(lit).toHaveCount(total)
  await chart.getByRole('button', { name: '显示图例' }).press('Enter')
  await expect(legend).toBeVisible()
  await legend.getByRole('button', { name: '清除' }).press('Enter')
  const symbol = legend.locator('[data-symbol-kind]').first()
  await expect(symbol.locator('svg')).toBeVisible()
  await symbol.press('Enter')
  await expect(lit).toHaveCount(0)
  await expect(nodes).toHaveCount(Number(await symbol.locator('b').innerText()))
  await symbol.press('Escape')
  await expect(nodes).toHaveCount(0)
}

export function createDevVisualizationScenarios({ assert, assertNoHorizontalOverflow, outputDir }) {
  return [{
    name: 'dev-specialist-diagram-legends',
    path: '/__dev/integration?view=architecture&architecture=entities&chain=purchase_to_inventory',
    viewport: { width: 1920, height: 1080 },
    verify: async (page) => {
      const url = new URL(page.url())
      for (const [kind, caption] of [['entities', 'PK'], ['sequence', '返回消息'], ['lineage', '引用']]) {
        url.searchParams.set('architecture', kind)
        if (kind !== 'entities') await page.goto(url.href)
        const chart = page.locator(`[data-integration-diagram="${kind}"]`)
        await chart.locator('.ia-svg').waitFor()
        await verifySpecialistLegend(page, chart, caption)
        const title = { entities: '实体关系', sequence: '消息交互', lineage: '数据与账据流' }[kind]
        await expect(chart.getByRole('group', { name: title, exact: true }).locator('strong')).toHaveText(title)
        const dataGroup = chart.getByRole('group', { name: '数据与账据流', exact: true })
        await expect(dataGroup).toHaveCount(kind === 'lineage' ? 1 : 0)
        if (kind === 'lineage') await expect(dataGroup.locator('[data-line-kind="reference"]')).toBeVisible()
        await expect(chart.getByRole('group', { name: '推进流', exact: true })).toHaveCount(0)
        if (kind === 'entities') {
          await expect(chart.locator('.erp-integration-diagram__marks')).toContainText('0..1')
          await verifyLegendDivider(page, chart)
          await page.setViewportSize({ width: 320, height: 568 })
          await expect(chart.locator('.erp-connections')).toHaveAttribute('data-split-layout', 'stack')
          await assertNoHorizontalOverflow(page, '最窄窗口中的链路页签和实体图例')
          await page.setViewportSize({ width: 1920, height: 1080 })
        }
      }
      await page.getByRole('tab', { name: '系统架构', exact: true }).click()
      const system = page.locator('[data-system-diagram="true"]')
      await expect(system.locator('[data-line-kind]')).toHaveCount(1)
      await expect(system.getByRole('group', { name: '系统交互' }).locator('[data-line-kind]')).toHaveCount(1)
      await chooseWorkbenchFilter(page, '架构层级', /业务边界/u)
      await expect(system.locator('[data-line-kind="condition"] b')).toHaveText('1')
      await verifySpecialistLegend(page, system, '按条件调用')
      await expect(system.locator('[data-symbol-kind="cylinder-inventory"] b')).toHaveText('1')
      await system.locator('[data-diagram-fullscreen-action="open"]').click()
      await expect(system.locator('[data-diagram-legend-target]')).toBeInViewport()
      await system.locator('[data-diagram-fullscreen-action="close"]').click()
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(system.locator('.erp-connections')).toHaveAttribute('data-split-layout', 'stack')
      await expect(system.getByRole('slider', { name: '调整图例宽度' })).toHaveCount(0)
      await assertNoHorizontalOverflow(page, '窄屏架构图例')
      await page.setViewportSize({ width: 1409, height: 906 })
      await page.goto(new URL('/__dev/flow-explorer?flow_stage=sewing_execute', page.url()).href)
      const sewing = page.locator('[data-business-flow]').filter({ has: page.locator('.erp-task-pool[aria-label*="车缝"]') })
      const legend = sewing.locator('[data-diagram-legend-target]')
      await expect(sewing.locator('.erp-connections')).toHaveAttribute('data-split-layout', 'stack')
      await expect(legend.getByRole('group').locator(':scope > strong')).toHaveText(['推进流', '路径含义', '节点符号'])
      await assertCompleteDiagramTools(page, '安排车缝下置图例')
    },
  }, {
    name: 'dev-node-archive-sections',
    path: '/__dev/flow-explorer?library=all&domain=engineering&node=step%3Aeffective_bom%3Acalls_domain_command%3Amaterial_request&page=1&pane=conditions',
    viewport: { width: 1920, height: 873 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const group = 'step:effective_bom:calls_domain_command:material_request'
      const reader = page.locator('[data-selected-node]')
      const tablist = reader.getByRole('tablist', { name: '节点内容' })
      const panel = reader.getByRole('tabpanel')
      const open = async (name, pane) => {
        const tab = tablist.getByRole('tab', { name, exact: true })
        await tab.click()
        await expect(tab).toHaveAttribute('aria-selected', 'true')
        await expect(panel).toHaveAccessibleName(name)
        await expect(page).toHaveURL(({ searchParams }) =>
          searchParams.get('pane') === pane && searchParams.get('node') === group &&
          searchParams.get('domain') === 'engineering' && searchParams.get('page') === '1')
        await verifyArchiveLinks(panel)
        if (pane === 'facts' || pane === 'uses') await expect(panel.getByRole('link')).toHaveCount(0)
        await assertNoHorizontalOverflow(page, name)
      }
      const capture = (name) => page.screenshot({ path: `${outputDir}/node-${name}.png`, animations: 'disabled' })
      await expect(reader).toHaveAttribute('data-selected-node', group)
      await expect(tablist.getByRole('tab')).toHaveText(['契约全貌', '准入规则 (1)', '状态跃迁 (2)', '协同分工', '账本事实', '验证依据 (9)'])
      await expect(tablist.getByRole('tab', { selected: true })).toHaveText('准入规则 (1)')
      await expect(panel.getByRole('table', { name: '工程用料何时自动送审决策表' })).toContainText('不重复送审')
      await expect(panel).toContainText('汇总用料并自动送审')
      await verifyNodeSlice(panel, '准入规则')
      await expect(panel.getByRole('table', { name: '阻断与恢复' }).locator('tbody tr')).toHaveCount(7)
      await expect(panel).toContainText('补齐工程资料')
      await expect(panel).toContainText('复核人与初审人相同')
      await expect(panel).toContainText('老板填写退回原因')
      await expect(panel).toContainText('财务填写退回原因')
      await expect(panel).toContainText('工程按退回原因修改后重提')
      assert(await tablist.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), '原视口六个页签同排完整可见')
      await capture('rules-and-exceptions')
      await open('状态跃迁 (2)', 'states')
      await expect(panel.locator('.erp-model-paths [data-current]')).toHaveCount(2)
      await panel.locator('.erp-model-trigger').last().press('Enter')
      await expect(panel.locator('.erp-model-guard')).toContainText('所属动作 · 财务批准采购')
      await expect(panel.getByRole('table', { name: '岗位与任务分工' })).toHaveCount(0)
      await open('协同分工', 'collaboration')
      const members = panel.getByRole('table', { name: '岗位与任务分工' }).locator('tbody tr')
      await expect(members).toHaveCount(3)
      await expect(members.nth(0)).toContainText('系统处理')
      await expect(members.nth(1)).toContainText('老板')
      await expect(members.nth(2)).toContainText('财务')
      await expect(panel.getByRole('table', { name: '岗位与任务分工' }).locator('code')).toHaveCount(0)
      await expect(panel).toContainText('办理权限见「准入规则」')
      await capture('collaboration')
      await tablist.getByRole('tab', { selected: true }).press('ArrowRight')
      await expect(tablist.getByRole('tab', { selected: true })).toHaveText('账本事实')
      await page.reload()
      await expect(panel).toContainText('工程用料申请单')
      await expect(panel).toContainText('未登记直接关联的业务事实')
      await expect(panel.locator('[data-chart="layers"]')).toHaveCount(0)
      await capture('facts')
      await open('验证依据 (9)', 'uses')
      await expect(panel.getByRole('table', { name: '关联具名验证用例' }).locator('tbody tr')).toHaveCount(9)
      await open('契约全貌', null)
      await panel.locator('[data-graph-node="guard"]').press('Enter')
      await expect(panel.locator('[data-contract-detail="guard"]')).toContainText('工程用料何时自动送审')
      await expect(panel.locator('[data-contract-detail="guard"]')).toContainText('财务批准采购')
      await expect(panel).toContainText('有效 BOM 版本')
      await expect(panel.getByRole('table', { name: '成员输入与交接' }).locator('tbody tr')).toHaveCount(3)
      await capture('overview-and-inputs')
      await panel.locator('[data-graph-node="execution"]').press('Enter')
      await expect(panel.locator('[data-contract-detail="execution"] [data-chart="layers"] [data-graph-node]')).toHaveCount(6)
      await capture('execution')
      await open('协同分工', 'collaboration')
      await reader.getByRole('button', { name: '下一节点' }).click()
      await expect(reader).not.toHaveAttribute('data-selected-node', group)
      await expect(tablist.getByRole('tab', { selected: true })).toHaveText(/^(协同分工|生命周期|协同引用)$/u)
      await expect(panel.locator('[data-member]')).toHaveCount(0)
      await reader.getByRole('button', { name: '上一节点' }).click()
      await expect(tablist.getByRole('tab', { selected: true })).toHaveText('协同分工')
      await expect(reader).toHaveAttribute('data-selected-node', group)
      for (const width of [1440, 1024, 390]) {
        await page.setViewportSize({ width, height: 844 })
        if (width === 1440) {
          await expect.poll(() => tablist.evaluate((element) => {
            const tabs = [...element.querySelectorAll('[role="tab"]')]
            return tabs.length === 6 && element.scrollWidth <= element.clientWidth + 1 &&
              tabs.every((tab) => tab.offsetTop === tabs[0].offsetTop && tab.offsetWidth > 0)
          }), { message: '1440px 六个页签同排完整可见' }).toBe(true)
        }
        await tablist.getByRole('tab', { selected: true }).press('End')
        await expect(tablist.getByRole('tab', { selected: true })).toHaveText('验证依据 (9)')
        await tablist.getByRole('tab', { selected: true }).press('Home')
        await expect(tablist.getByRole('tab', { selected: true })).toHaveText('契约全貌')
        await open('协同分工', 'collaboration')
        await expect(members).toHaveCount(3)
        await assertNoHorizontalOverflow(page, `节点档案 ${width}`)
      }
      await page.setViewportSize({ width: 1920, height: 873 })
      const count = 'step:purchase_approval:creates_fact_draft:purchase_receipt'
      const route = new URL('/__dev/flow-explorer', page.url())
      route.search = new URLSearchParams({ library: 'all', node: count, pane: 'states' }).toString()
      await page.goto(route.href)
      await expect(reader).toHaveAttribute('data-selected-node', count)
      await expect(tablist.getByRole('tab', { selected: true })).toHaveText('状态跃迁')
      await expect(panel).toContainText('另有 1 类关联事实')
      await tablist.getByRole('tab', { name: '账本事实 (1)' }).click()
      await expect(panel).toContainText('采购入库')
      await expect(panel).toContainText('核对凭据')
      await expect(panel.locator('.erp-model-paths')).toHaveCount(0)
      await expect(page).toHaveURL(({ searchParams }) => searchParams.get('pane') === 'facts' && searchParams.get('node') === count)
      await capture('zero-change-fact')
      const carrierRoute = new URL('/__dev/flow-explorer', page.url())
      carrierRoute.search = new URLSearchParams({ library: 'all', kind: 'carrier', node: 'node:purchase_receipt' }).toString()
      await page.goto(carrierRoute.href)
      await expect(tablist.getByRole('tab')).toHaveText(['对象全貌', '生命周期'])
      await expect(reader.locator('[data-chart="contract"]')).toHaveCount(0)
      await expect(reader.locator('[data-chart="carrier"] [data-graph-node]')).toHaveCount(3)
      await expect(reader.locator('[data-chart="carrier"]')).toContainText('产出与消费')
      await expect(panel.getByRole('region', { name: '载体边界' })).toBeVisible()
      const choose = (label) => chooseWorkbenchFilter(page, '建模分类', label)
      const checkTypes = async (expected) => {
        await page.getByRole('button', { name: /^类型/u }).click()
        const menu = page.getByRole('dialog', { name: '选择类型' })
        await expect(menu.locator('[aria-pressed]')).toHaveText(['全部类型', ...expected])
        await menu.getByRole('button', { name: '关闭类型面板' }).click()
      }
      await choose('业务对象 (69)')
      await checkTypes(['业务单据', '业务记录', '基础资料'])
      await expect(page.locator('[data-archive-id="node:purchase_rejected"]')).toHaveCount(0)
      await choose('流程环节 (129)')
      await checkTypes(['协同任务', '业务动作', '流程分组', '业务结果', '接入条件', '系统处理'])
      await page.locator('[data-archive-id="node:purchase_rejected"]').click()
      await expect(tablist.getByRole('tab')).toHaveText(['环节全貌', '协同引用'])
      await expect(panel.locator('[data-chart="contract"]')).toHaveCount(0)
      await choose('全部 (285)')
      await expect(page).toHaveURL(({ searchParams }) => !searchParams.has('kind'))
      await choose('标准动作 (118)')
      await checkTypes(['协同任务', '业务动作', '系统处理'])
      const query = page.getByRole('searchbox', { name: '搜索建模目录' })
      await query.fill('提交销售订单')
      await query.press('Enter')
      await expect(page.locator('tr[data-archive-id]')).toHaveCount(1)
      await reader.getByRole('button', { name: /^流程变体/u }).click()
      await page.getByRole('dialog', { name: '选择流程变体' }).getByText(/工程/u).click()
      await expect(reader).toHaveAttribute('data-selected-node', /approval_engineering_pmc:submit_sales_order$/u)
      await expect(reader).toContainText('默认单链画布中合并到')
      await reader.getByRole('link', { name: '在节点拓扑定位合并步骤' }).click()
      await expect(page.locator('[data-design-node$="approval_pmc:submit_sales_order"][data-selected]')).toBeVisible()
      await page.goBack()
      await expect(reader).toHaveAttribute('data-selected-node', /approval_engineering_pmc:submit_sales_order$/u)
      await expect(query).toHaveValue('提交销售订单')
      await expect(reader.getByRole('button', { name: /档案索引/u })).toHaveCount(0)
      await tablist.getByRole('tab', { name: /^状态跃迁/u }).click()
      await expect(panel).toContainText('业务事件与交接凭据')
      await expect(panel).toContainText('sales_order_submitted')
      const legacy = new URL(page.url())
      legacy.searchParams.set('pane', 'events')
      await page.goto(legacy.href)
      await expect(reader).toHaveAttribute('data-selected-node', /approval_engineering_pmc:submit_sales_order$/u)
      await expect(tablist.getByRole('tab', { selected: true })).toHaveText(/^状态跃迁/u)
      await expect(panel).toContainText('sales_order_submitted')
      await expect(query).toHaveValue('提交销售订单')
      await query.fill('提交收付款审批')
      await query.press('Enter')
      await expect(reader).toHaveAttribute('data-selected-node', /^action:payment_order:/u)
      await reader.getByRole('button', { name: /^适用流程/u }).click()
      const sources = page.getByRole('dialog', { name: '选择适用流程' })
      await expect(sources.locator('[aria-pressed]')).toHaveCount(3)
      await sources.getByText('可退余额另建退款单并重新审批', { exact: true }).click()
      await expect(reader).toHaveAttribute('data-selected-node', /^action:finance_payment:starts_process:/u)
      await expect(reader.locator('.erp-archive-role')).toContainText('引用动作 · 提交收付款审批')
      await expect(tablist.getByRole('tab')).toHaveCount(6)
      await expect(page.locator('tr[data-archive-id]')).toHaveCount(1)
    },
  }, {
    name: 'dev-modeling-node-diagrams',
    path: '/__dev/flow-explorer?library=all',
    viewport: { width: 1440, height: 900 },
    verify: async (page) => {
      const node = page.locator('[data-selected-node="step:purchase_accepted:posts_fact:purchase_lot"]')
      const overview = node.locator('[data-chart="contract"]')
      await expect(node.locator('svg.erp-model-plot')).toHaveCount(1)
      await expect(overview.locator('[data-diagram-notation="lineage"]')).toBeVisible()
      const legend = overview.getByRole('complementary', { name: '画布图例' })
      await expect(legend.locator('[data-line-kind]')).toHaveCount(1)
      await expect(legend.locator('[data-line-kind="main"] b')).toHaveText('6')
      await expect(legend).toContainText('契约流向')
      await expect(legend).not.toContainText(/主流程连接|异常分支|来源引用/u)
      await expect(overview.locator('path[data-connection-kind="main"]')).toHaveCount(6)
      await expect(overview.locator('svg.erp-model-plot path[marker-end]')).toHaveCount(6)
      await expect(overview.locator('[data-graph-node="input"]')).toHaveAttribute('aria-pressed', 'true')
      await overview.locator('path[data-graph-edge="input-guard"][role="button"]').press('Enter')
      await expect(node.locator('[data-contract-detail="guard"]')).toContainText('阻断与退回')
      await overview.locator('[data-graph-node="input"]').press('Enter')
      await expect(node.locator('[data-contract-detail="input"]')).toBeVisible()
      await node.getByRole('tab', { name: '状态跃迁 (2)' }).click()
      const states = node.locator('.erp-model-state-view')
      await expect(states.locator('[data-diagram-notation="state"]')).toBeVisible()
      await expect(states.locator('.erp-model-paths [data-current]')).toHaveCount(2)
      const tools = node.locator('.erp-diagram-view-controls')
      await expect(tools).toHaveCount(1)
      const original = page.url()
      await states.locator('.erp-model-trigger').last().press('Enter')
      const guard = await states.locator('.erp-model-guard').textContent()
      await expect(node).toContainText('业务事件与交接凭据')
      await expect(node).toContainText('完整生命周期请在')
      await verifyNodeSlice(node, '状态跃迁')
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(tools).toHaveCount(1)
      await assertNoHorizontalOverflow(page, '节点状态跃迁窄屏')
      await expect(states.locator('.erp-model-guard')).toHaveText(guard)
      await expect(page).toHaveURL(original)
      await page.setViewportSize({ width: 1440, height: 900 })
      await node.getByRole('tab', { name: '契约全貌' }).click()
      await overview.locator('[data-graph-node="execution"]').press('Enter')
      const layers = node.locator('[data-chart="layers"]')
      await expect(layers.locator('[data-diagram-notation="lineage"]')).toBeVisible()
      await expect(layers.locator('[data-graph-node]')).toHaveCount(6)
      await expect(tools).toHaveCount(2)
      await expect(overview.locator('[data-graph-node="execution"]')).toHaveAttribute('aria-pressed', 'true')
      await expect(tools).toHaveCount(2)
      await assertNoHorizontalOverflow(page, '标准节点的关系、状态和架构映射')
    },
  }, {
    name: 'dev-handoff-wire-legend',
    path: '/__dev/product-engineering',
    viewport: { width: 1440, height: 900 },
    verify: async (page) => {
      const area = page.locator('.erp-dev-handoffs')
      const legend = area.getByRole('complementary', { name: '画布图例' })
      const relations = area.locator('button[data-overview-relation]')
      await expect(legend).toBeVisible()
      const relationKeys = () => relations.evaluateAll((buttons) => buttons.map((button) => button.dataset.overviewRelation).sort())
      const purchaseRelations = await relationKeys()
      assert(purchaseRelations.length > 0)
      const counts = await legend.locator('[data-line-kind]').allTextContents()
      assert.equal(counts.reduce((sum, row) => sum + Number(row.match(/\d+$/u)[0]), 0), await relations.count())
      const group = legend.locator('[data-line-kind]').first()
      await group.press('ArrowRight')
      await expect(relations.and(area.locator('[data-connection-focus="lit"]'))).toHaveCount(1)
      await group.press('Escape')
      await expect(area.locator('[data-wire-selected]')).toHaveCount(0)
      await relations.first().click()
      await expect(relations.first()).toHaveAttribute('aria-pressed', 'true')
      await expect(area.locator('[data-wire-selected]')).toHaveCount(1)
      await expect(area.locator('.erp-model-guard')).toContainText('→')
      await expect(area.locator('a[href]')).toHaveCount(0)
      await page.setViewportSize({ width: 560, height: 860 })
      await area.getByRole('button', { name: '隐藏图例' }).click()
      await expect(legend).toBeHidden()
      await expect(area.locator('[data-wire-selected]')).toHaveCount(1)
      await area.getByRole('button', { name: '显示图例' }).click()
      await expect(legend).toBeVisible()
      await expect(area.locator('[data-wire-selected]')).toHaveCount(1)
      await relations.first().press('ArrowRight')
      await expect(area.locator('button[data-overview-relation][data-connection-focus="lit"]')).toBeFocused()
      const chain = page.getByRole('button', { name: /^业务链：/u })
      await chain.click()
      const choices = page.getByRole('dialog', { name: '选择业务链' })
      const next = choices.locator('button[aria-pressed="false"]').first()
      const label = await next.innerText()
      await next.click()
      await expect(chain).toContainText(label)
      await expect(area.locator('[data-wire-selected]')).toHaveCount(0)
      await assertNoHorizontalOverflow(page, '业务交接图例')

      // 旧书签和建模工作台直达同一条链路时应保留相同的交接对象与方向。
      await page.goto(new URL('/__dev/flow-explorer?workspace=handoffs&chain=purchase_to_inventory', page.url()).href)
      await expect(area.locator('[data-diagram-notation="dependency"]')).toBeVisible()
      await expect(legend).toBeVisible()
      await expect.poll(relationKeys).toEqual(purchaseRelations)
      await relations.first().press('Enter')
      await expect(relations.first()).toHaveAttribute('aria-pressed', 'true')
      const selection = page.locator('.erp-model-guard')
      await expect(selection).toContainText('→')
      await expect(selection.locator('a[href],button')).toHaveCount(0)
      await assertNoHorizontalOverflow(page, '建模工作台跨链交接')
    },
  }, {
    name: 'dev-infrastructure-desktop',
    path: '/__dev/infrastructure',
    viewport: { width: 1440, height: 900 },
    verify: async (page) => {
      const area = page.locator('.erp-infra')
      const tab = (name) => page.getByRole('tab', { name, exact: true })
      const expectLocalActions = async () => {
        const shortcuts = /^(环境核验|查看备份记录|总览|网络架构|存储架构|安全边界|备份与容灾)$/u
        await expect(area.getByRole('link', { name: shortcuts }).or(area.getByRole('button', { name: shortcuts }))).toHaveCount(0)
      }
      const edges = area.locator('.erp-infra-lines g')
      await expect(tab('网络架构')).toHaveAttribute('aria-selected', 'true')
      await expect(edges).toHaveCount(10)
      await expectLocalActions()
      const scenarios = area.getByRole('group', { name: '模拟场景' })
      const scenario = (name) => scenarios.getByRole('button', { name, exact: true })
      const impact = area.getByRole('region', { name: '故障影响推演' })
      const operations = area.locator('[data-workbench-area="operations"]')
      await expect(scenarios.getByRole('button')).toHaveText([
        '正常访问', '外网准入被拒', '加密隧道中断', '短信服务中断', '附件存储中断', '主数据库中断',
      ])
      await expect(scenario('正常访问')).toHaveAttribute('aria-pressed', 'true')
      await expect(operations.getByRole('combobox')).toHaveCount(0)
      const filters = await scenarios.boundingBox()
      const format = await area.getByText('路径表', { exact: true }).boundingBox()
      assert(Math.abs(filters.y + filters.height / 2 - format.y - format.height / 2) <= 2, '模拟场景与阅读方式同排')
      assert((await operations.boundingBox()).height <= 110, '操作区仅占筛选和节点信息两行')
      const wires = edges.locator('path[role="button"]')
      await expect(wires).toHaveCount(10)
      const caption = edges.nth(1).locator('text')
      const idleFill = await caption.evaluate((element) => getComputedStyle(element).fill)
      await expect(area.getByRole('complementary', { name: '画布图例' })).toBeVisible()
      await wires.first().press('ArrowRight')
      await expect(wires.nth(1)).toHaveCSS('stroke-width', '3px')
      await expect(wires.nth(1)).toHaveCSS('outline-style', 'none')
      await expect(caption).not.toHaveCSS('fill', idleFill)
      await expect(area.locator('[data-station][data-connection-focus="lit"]')).toHaveCount(2)
      await wires.nth(1).press('Escape')
      await expect(area.locator('[data-wire-selected]')).toHaveCount(0)
      await expect(area.getByRole('complementary', { name: '画布图例' })).toBeVisible()
      await expect(area.locator('[data-station]')).toHaveCount(12)
      const controls = area.locator('.erp-diagram-view-controls')
      await expect(controls).toHaveCount(1)
      await controls.locator('[data-diagram-zoom-action="zoom-in"]').click()
      await expect(controls.locator('[data-diagram-zoom-label]')).toHaveText('120%')
      await expect(area.getByRole('button', { name: /^(收起)?分栏$/u })).toHaveCount(0)
      await area.locator('[data-station="tunnel"]').click()
      const viewDetails = area.getByRole('button', { name: '查看详情', exact: true })
      await viewDetails.click()
      const dialog = page.getByRole('dialog', { name: '加密隧道', exact: true })
      await expect(dialog.locator('h3')).toHaveText('加密隧道')
      await expect(dialog.locator(':focus')).toHaveCount(1)
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(viewDetails).toBeFocused()
      await expect(area.locator('[data-station="tunnel"]')).toHaveAttribute('aria-pressed', 'true')
      await expect(controls.locator('[data-diagram-zoom-label]')).toHaveText('120%')
      await controls.locator('[data-diagram-zoom-action="reset"]').click()
      await expect(area.locator('.erp-workbench-object__name')).toHaveText('加密隧道')
      await scenario('短信服务中断').press('Enter')
      await expect(area.locator('[data-station="sms"]')).toHaveAttribute('aria-pressed', 'true')
      await expect(impact).toHaveCount(0)
      await area.getByText('故障影响', { exact: true }).click()
      await expect(edges).toHaveCount(0)
      await expect(impact.locator('tr[aria-current="true"]')).toContainText('短信服务中断')
      await impact.getByRole('row').filter({ hasText: '正常访问' }).click()
      await expect(scenario('正常访问')).toHaveAttribute('aria-pressed', 'true')
      await scenario('加密隧道中断').click()
      await expect(scenarios.getByRole('button', { pressed: true })).toHaveText('加密隧道中断')
      await expect(area.getByRole('heading', { name: '故障影响表' })).toBeVisible()
      await expect(area.locator('tbody tr')).toHaveCount(6)
      await area.getByText('拓扑图', { exact: true }).click()
      await expect(edges.locator('text')).toContainText(['中断', '停止', '接入', '直连'])
      await area.getByText('路径表', { exact: true }).click()
      await expect(controls).toHaveCount(0)
      await expect(area.locator('table').first().locator('tbody tr')).toHaveCount(10)
      await expectLocalActions()
      await page.goBack()
      await expect(edges).toHaveCount(10)
      await expect(scenario('加密隧道中断')).toHaveAttribute('aria-pressed', 'true')
      await page.goForward()
      await expect(area.locator('table')).toHaveCount(1)
      await tab('存储架构').click()
      await expect(edges).toHaveCount(8)
      await expectLocalActions()
      await page.setViewportSize({ width: 1024, height: 900 })
      await expect(area.locator('.erp-workbench-object__name')).toHaveText('附件存储')
      await expect(operations.getByRole('button', { name: /^视图：拓扑图/u })).toBeVisible()
      await expect.poll(async () => (await operations.boundingBox()).height, {
        message: '存储摘要换行时详情按钮仍与节点同排',
      }).toBeLessThanOrEqual(110)
      await page.setViewportSize({ width: 1440, height: 900 })
      await scenario('主数据库中断').click()
      await expect(area.locator('[data-station="postgres"]')).toHaveAttribute('aria-pressed', 'true')
      await area.locator('[data-station="web"]').click()
      await controls.locator('[data-diagram-layout-action]').click()
      const entrance = area.locator('[data-station="web"]')
      await expect(entrance).toHaveAttribute('aria-pressed', 'true')
      const app = area.locator('[data-station="application"]')
      const database = area.locator('[data-station="postgres"]')
      await expect.poll(async () => (await database.boundingBox()).y > (await app.boundingBox()).y).toBe(true)
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        controls.locator('[data-diagram-export-action]').click(),
      ])
      const file = await fs.readFile(await download.path(), 'utf8')
      assert.doesNotMatch(file, /erp-connections__hit|data-connection-focus|data-graph-edge/u)
      const result = await page.evaluate((text) => {
        const svg = new DOMParser().parseFromString(text, 'image/svg+xml')
        return [svg.documentElement.localName, svg.querySelectorAll('[data-station]').length,
          svg.querySelectorAll('.erp-infra-lines g text').length, svg.querySelector('[aria-pressed="true"]')?.getAttribute('data-station')]
      }, file)
      assert.deepEqual(result, ['svg', 8, 8, 'web'])
      await controls.locator('[data-diagram-layout-action]').click()
      await expect.poll(async () => (await database.boundingBox()).x > (await app.boundingBox()).x).toBe(true)
      await page.reload()
      await expect(tab('存储架构')).toHaveAttribute('aria-selected', 'true')
      await expect(scenario('主数据库中断')).toHaveAttribute('aria-pressed', 'true')
      await tab('安全边界（推演）').click()
      await expect(area.getByRole('link', { name: /查看目标环境实证/u })).toHaveAttribute('href', '/__dev/drill-recovery')
      await area.getByText('拒绝', { exact: true }).last().click()
      await expect(area.getByText(/拒绝，终止请求/u)).toBeVisible()
      await expectLocalActions()
      await tab('备份容灾（推演）').click()
      await expect(area.getByRole('link', { name: /查看目标环境实证/u })).toHaveAttribute('href', '/__dev/drill-recovery?view=backups')
      await area.getByText('回执齐全', { exact: true }).click()
      await expect(area.locator('td').getByText('通过', { exact: true })).toHaveCount(3)
      await expectLocalActions()
      await tab('全景总览').click()
      await expect(edges).toHaveCount(7)
      await expectLocalActions()
      await area.locator('[data-station="data"]').click()
      await expect(area.locator('.erp-workbench-object__name')).toHaveText('数据与附件')
      await expectLocalActions()
      await expect(page.getByRole('button', { name: /^返回/u })).toHaveCount(0)
      await expect(page.getByRole('link', { name: /^返回/u })).toHaveCount(0)
      await assertNoHorizontalOverflow(page)
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(area.locator('table')).toHaveCount(1)
      await scenario('附件存储中断').click()
      await area.getByText('故障影响', { exact: true }).click()
      await expect(impact.locator('tr[aria-current="true"]')).toContainText('附件存储中断')
      await expect(area.locator('.erp-workbench-object__name')).toHaveText('数据与附件')
      await assertNoHorizontalOverflow(page, '窄屏模拟场景')
      const plan = await installTopologyFixtures(page)
      for (const path of ['/__dev/quality', '/__dev/delivery']) {
        await page.goto(new URL(path, page.url()).href)
        const graph = page.locator('.erp-infra-graph[data-compact]').first()
        await expect(graph).toHaveAttribute('data-vertical', 'true')
        await expect(graph.locator('.erp-infra-lines text').first()).toBeVisible()
        await assertCompleteDiagramTools(page, path)
        await assertNoHorizontalOverflow(page, path)
      }
      assert.equal(plan.writes, 0)
    },
  }, {
    name: 'dev-diagram-geometry',
    path: '/__dev/ui-design?page=controls&control=diagram-viewer',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const plan = await installTopologyFixtures(page)
      await verifyDiagramInventory(page, outputDir)
      assert.equal(plan.writes, 0)
    },
  }, {
    name: 'dev-visualization-standards-desktop',
    path: '/__dev/visualization',
    viewport: { width: 1166, height: 984 },
    deviceScaleFactor: 2,
    verify: (page) => verifyFormalDirectory(page, assert, assertNoHorizontalOverflow),
  }, {
    name: 'dev-visualization-interactions',
    path: '/__dev/visualization?view=semantics',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: (page) => verifyInteractions(page, assert, assertNoHorizontalOverflow),
  }, createMermaidSvgExportScenario({ assert, assertNoHorizontalOverflow })]
}

async function verifyChainSymbols(page, assert) {
  const completeLegend = page.getByRole('region', { name: '链路图符号' })
  const destinations = completeLegend.getByRole('navigation', { name: '标准图例与实例' })
  for (const [label, target] of [
    ['BPMN 流程', '/__dev/task-handling?view=flow'],
    ['DMN 决策表', '/__dev/business-rules?view=decisions'],
    ['UML 状态', '/__dev/business-rules?view=states&flow=fact.purchase_receipt'],
    ['UML 时序', '/__dev/integration?view=architecture&architecture=sequence&chain=purchase_to_inventory'],
    ['ERD 实体关系', '/__dev/integration?view=architecture&architecture=entities&chain=purchase_to_inventory'],
  ]) {
    await expect(destinations.getByRole('link', { name: label, exact: true })).toHaveAttribute('href', target)
  }
  const routeKeys = completeLegend.locator('[data-legend-route]')
  await expect(routeKeys).toHaveCount(4)
  await page.evaluate(() => document.fonts.ready)
  const routeBoxes = () => routeKeys.evaluateAll((buttons) => buttons.map((button) => {
    const { width, height } = button.getBoundingClientRect()
    const count = getComputedStyle(button, '::after')
    return [button.offsetLeft, button.offsetTop, width, height, count.gridRowStart, button.scrollWidth <= button.clientWidth]
  }))
  const initial = await routeBoxes()
  assert(initial.every((box) => box[4] === '1' && box[5]), '路线计数固定在首行且按钮内容不溢出')
  for (const button of await routeKeys.all()) {
    await button.hover()
    await expect(button).toHaveAttribute('data-related', 'true')
    assert.deepEqual(await routeBoxes(), initial, '预览不改变路线按钮位置和尺寸')
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await destinations.hover()
    assert.deepEqual(await routeBoxes(), initial, '锁定后计数与选择标记不撑高按钮')
    await button.press('Escape')
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    assert.deepEqual(await routeBoxes(), initial, '清除不改变路线按钮位置和尺寸')
  }
  await expect(completeLegend.getByRole('link', { name: '三做四不做' })).toHaveAttribute('href', /#task-route-boundaries$/u)
  const exampleNodes = completeLegend.locator('[data-example-node][data-related="true"]')
  for (const selector of ['[data-legend-route="blocking_branch"]', '[data-legend-domain="production"]', '[data-type="record"]:not([data-end-sample])']) {
    const key = completeLegend.locator(selector)
    const count = Number(await key.getAttribute('data-count'))
    assert(count > 0)
    await key.hover()
    await expect(exampleNodes).toHaveCount(count)
    await expect(key).toHaveAttribute('aria-pressed', 'false')
    await key.click()
    await destinations.hover()
    await expect(exampleNodes).toHaveCount(count)
    await key.press('Escape')
    await expect(exampleNodes).toHaveCount(0)
  }
  const mapped = completeLegend.locator('.erp-chain-symbol-groups section').filter({ hasText: 'BPMN 对照' })
  await expect(mapped.locator('[data-notation-mark]')).toHaveCount(11)
  await expect(completeLegend.locator('[data-type="result"][data-end-sample] svg[data-icon="end"]')).toHaveCount(1)
  await expect(mapped.locator('[data-type="rule"] [data-notation-mark="annotation"]')).toHaveCount(1)
  await expect(completeLegend).not.toContainText('ERP 专用标记')
  await expect(completeLegend.locator('[data-legend-domain]')).toHaveCount(8)
  await expect(completeLegend.locator('[data-type]:not([data-end-sample])')).toHaveCount(9)
  const visual = await completeLegend.evaluate((legend) => {
    const icon = (element) => element.querySelector('[data-node-type-icon] svg')?.getAttribute('data-icon')
    const face = (element) => element.querySelector('.erp-chain-design__data-face')?.getAttribute('d')
    const types = [...legend.querySelectorAll('[data-type]:not([data-end-sample])')].map((item) => ({
      type: item.dataset.type,
      icon: icon(item),
      label: item.textContent.trim(),
    }))
    const outlines = [...legend.querySelectorAll('[data-type]:not([data-end-sample])[data-legend-outline]')].map((item) => {
      const swatch = item.querySelector('[data-node-outline]')
      const style = getComputedStyle(swatch)
      return [item.dataset.type, {
        outline: item.dataset.legendOutline,
        swatch: swatch.dataset.nodeOutline,
        radius: style.borderRadius,
        border: style.borderTopStyle,
        fold: / Z M .* V .* H /u.test(face(swatch)),
        store: / A /u.test(face(swatch)),
      }]
    })
    return { types, outlines }
  })
  assert(visual.types.every((type) => type.icon && type.label), '每种类型保留图标和中文说明')
  assert.deepEqual(Object.fromEntries(visual.types.map(({ type, icon }) => [type, icon])), {
    task: 'user',
    business_action: 'user',
    system: 'service',
    document: 'object',
    record: 'object',
    master: 'store',
    result: 'object',
    group: 'group',
    rule: 'annotation',
  }, '同一种 BPMN 对象共享记号，业务分类用文字区分')
  const expectedOutlines = [
    { outline: 'rectangular', types: ['group'], radius: '4px', border: 'solid' },
    { outline: 'rounded', types: ['business_action', 'system', 'task'], radius: '12.5% / 25%', border: 'solid' },
    { outline: 'object', types: ['document', 'record', 'result'], radius: '4px', border: 'none' },
    { outline: 'annotation', types: ['rule'], radius: '0px', border: 'none' },
    { outline: 'store', types: ['master'], radius: '4px', border: 'none' },
  ]
  const byType = Object.fromEntries(expectedOutlines.flatMap(({ types, ...sample }) =>
    types.map((type) => [type, { ...sample, swatch: sample.outline, fold: sample.outline === 'object', store: sample.outline === 'store' }])))
  assert.deepEqual(Object.fromEntries(visual.outlines), byType, '图例与各业务类型的任务、折角、存储轮廓一致')
  const end = completeLegend.locator('[data-node-outline="end"]')
  await expect(end.locator('[data-notation-mark="end"]')).toHaveAttribute('stroke-width', '3')
  const terminal = completeLegend.locator('[data-type="record"][data-end-sample]')
  await expect(terminal).toContainText('本次流程结束')
  await expect(terminal.locator('[data-notation-mark="object"]')).toHaveCount(1)
  await expect(terminal.locator('[data-notation-mark="end"]')).toHaveCount(0)
  await expect(completeLegend.locator('[data-line-kind]')).toHaveCount(0)
  await expect(completeLegend).not.toContainText(/附加标记|业务关系|连线条件|同号圆标/u)
}

async function chooseLegend(page, name) {
  const option = page.locator('.erp-legend-topics').getByRole('radio', { name, exact: true })
  await option.locator('..').click()
  await expect(option).toBeChecked()
  const topic = new URL(page.url()).searchParams.get('legend') || 'bpmn'
  await expect(page.locator('.erp-notation-guide')).toHaveAttribute('data-topic', topic)
}

async function verifyOutcomeColors(gallery, assert, process = true) {
  const expected = {
    sequence: ['text-muted'],
    branch: ['visual-success-text', 'visual-danger-text'],
    parallel: ['text-muted', 'text-muted'],
    join: ['text-muted', 'text-muted'],
    loop: ['visual-success-text', 'warning-text', 'visual-success-text'],
    'exception-return': ['visual-success-text', 'warning-text', 'visual-success-text', 'visual-danger-text'],
    supply: ['visual-closed-text'],
    reference: ['visual-closed-text'],
    correction: ['visual-closed-text'],
  }
  const kinds = Object.keys(expected).filter((key) => ['supply', 'reference', 'correction'].includes(key) !== process)
  const actual = await gallery.evaluate((container, roles) => {
    const style = getComputedStyle(container)
    const color = (key) => {
      const hex = style.getPropertyValue(`--erp-${key}`).trim()
      return `rgb(${hex.slice(1).match(/../gu).map((part) => parseInt(part, 16)).join(', ')})`
    }
    return [...container.querySelectorAll('svg[data-example]')].flatMap((svg) => {
      const kind = svg.dataset.example
      return [...svg.querySelectorAll('[data-wire]')].map((group, i) => {
        const line = getComputedStyle(group.querySelector('path[marker-end]'))
        const head = getComputedStyle(group.querySelector('marker path'))
        return { kind, expected: color(roles[kind][i]), line: line.stroke, arrow: head.fill === 'none' ? head.stroke : head.fill }
      })
    })
  }, expected)
  assert.equal(actual.length, kinds.flatMap((kind) => expected[kind]).length)
  for (const item of actual) {
    assert.equal(item.line, item.expected, `${item.kind} 连线颜色`)
    assert.equal(item.arrow, item.line, `${item.kind} 箭头随线同色`)
  }
}

async function verifyNotation(page, assert, assertNoHorizontalOverflow) {
  const guide = page.locator('.erp-dev-visualization article')
  const source = page.getByRole('link', { name: '规则源文档', exact: true })
  await chooseLegend(page, '血缘与关联')
  const legend = page.getByRole('region', { name: '基础线型' })
  await expect(legend.locator('header strong')).toHaveText('数据与账据流 · 基础线型 · 3 种')
  await expect(legend.getByRole('img')).toHaveCount(3)
  const samples = await legend.locator('[data-wire]').evaluateAll((items) => Object.fromEntries(items.map((item) => {
    const path = item.querySelector('svg > path')
    const { stroke, strokeDasharray } = getComputedStyle(path)
    const head = item.querySelector('svg > g > path')
    return [item.dataset.wire, {
      stroke,
      strokeDasharray,
      arrow: head ? (getComputedStyle(head).fill === 'none' ? 'open' : 'filled') : 'none',
    }]
  })))
  assert.deepEqual(Object.values(samples).map(({ arrow }) => arrow), [
    'filled', 'open', 'filled',
  ])
  assert.deepEqual(Object.keys(samples), ['supply', 'reference', 'correction'])
  assert.equal(new Set(Object.values(samples).map((sample) => sample.strokeDasharray)).size, 3)
  const rules = page.getByRole('region', { name: '连线规则', exact: true })
  const hint = page.locator('.erp-notation-hint')
  await expect(hint).toHaveText('关系图 · 数据与账据流 · 数据从哪里来、供谁使用、如何追溯与纠正？这些关联不直接派发任务。')
  await expect(rules.getByRole('heading', { name: '数据与账据流 · 数据血缘 · 3 类', exact: true })).toBeVisible()
  await expect(rules.locator('dl[aria-label="数据血缘"] [data-notation="lineage"]')).toHaveCount(3)
  for (const kind of ['supply', 'reference', 'correction']) {
    const relation = rules.locator(`[data-notation="lineage"][data-example="${kind}"] [data-wire="${kind}"]`)
    await expect(relation.locator(':scope > path[marker-end]')).toHaveCSS('stroke-dasharray', samples[kind].strokeDasharray)
    await expect(relation.locator(':scope > path[marker-end]')).toHaveCSS('stroke', samples[kind].stroke)
  }
  await verifyOutcomeColors(rules, assert, false)
  await expect(rules.locator('[data-notation="bpmn"]')).toHaveCount(0)
  await chooseLegend(page, 'BPMN 流程')
  await expect(legend).toHaveCount(0)
  await expect(hint).toHaveText('流程图 · 推进流 · 下一步由谁办理？在什么条件下继续、分支、汇合或回退？')
  await expect(rules.getByRole('heading', { name: '推进流 · BPMN 流程片段 · 6 类', exact: true })).toBeVisible()
  await expect(rules.locator('dl[aria-label="BPMN 流程片段"] [data-notation="bpmn"]')).toHaveCount(6)
  await verifyOutcomeColors(rules, assert)
  const flows = rules.locator('[data-notation="bpmn"]')
  await expect(flows).toHaveCount(6)
  await expect(flows.locator('[data-gateway="exclusive"]')).toHaveCount(4)
  await expect(flows.locator('[data-gateway="parallel"]')).toHaveCount(2)
  for (const flow of await flows.all()) {
    const sequence = flow.locator('[data-wire] > path[marker-end]')
    for (const line of await sequence.all()) {
      await expect(line).toHaveCSS('stroke-dasharray', 'none')
    }
    await expect(flow.locator('marker path[fill="none"]')).toHaveCount(0)
  }
  const recovery = rules.locator('[data-example="exception-return"]')
  assert.deepEqual(inspectDrawing(await recovery.evaluate(readExample)), [], '异常回接的条件、箭头与路径应互不遮挡')
  await expect(recovery.locator('[data-gateway="exclusive"]')).toHaveCount(2)
  await expect(recovery.locator('[data-endpoint="成品检验"]')).toHaveCount(1)
  await expect(recovery.locator('[data-to="原批终止"]')).toHaveAttribute('data-from', '异常处置')
  await expect(recovery.locator('[data-from="原批终止"]')).toHaveCount(0)
  await expect(recovery.locator('[data-endpoint="原批终止"] circle')).toHaveAttribute('stroke-width', '3')
  assert(await recovery.evaluate((svg) => {
    const task = svg.querySelector('[data-endpoint="成品检验"] rect').getBoundingClientRect()
    const path = svg.querySelector('[data-from="异常处置"][data-to="成品检验"] path[marker-end]')
    const length = path.getTotalLength()
    const point = (distance) => path.getPointAtLength(distance).matrixTransform(path.getScreenCTM())
    const tip = point(length)
    return tip.x < point(0).x && tip.y < point(length - 5).y &&
      task.left < tip.x && tip.x < task.right && Math.abs(tip.y - task.bottom) < 1
  }), '返工回线必须向左折返，箭头从下方接回原检验任务')
  await expect(rules.locator('[data-example="branch"] [data-wire="main"]')).toHaveCount(2)
  const diagrams = rules.locator('svg.erp-rule-example[role=group]')
  await expect(diagrams).toHaveCount(6)
  await expect(guide).toHaveCount(0)
  await expect(rules.locator('details')).toHaveCount(0)
  await expect(rules).not.toContainText('核对项')
  await expect(page.getByText('规则源文档', { exact: true })).toHaveCount(0)
  await expect(rules.getByRole('link', { name: '业务节点驱动规范' })).toHaveAttribute('href', /#node-connections$/u)
  await expect(rules.getByRole('link', { name: '汇合连接' })).toHaveAttribute('href', /#node-connection-join$/u)
  await page.setViewportSize({ width: 1920, height: 874 })
  await assertFitCenter(page, '连线规则桌面图例', true)
  const measureGrid = () => rules.locator('dl > div').evaluateAll((items) => items.map((item) => {
    const { left, top, bottom } = item.getBoundingClientRect()
    const diagram = item.querySelector('svg.erp-rule-example').getBoundingClientRect()
    return { left, top, bottom, middle: diagram.top + diagram.height / 2 }
  }))
  const grid = await measureGrid()
  assert.equal(new Set(grid.map(({ left }) => left)).size, 3)
  assert.equal(new Set(grid.map(({ top }) => top)).size, 2)
  assert(grid.every(({ middle, bottom }, index) =>
    Math.abs(middle - grid[index - index % 3].middle) < 1 && bottom <= 874), '同排图形居中，桌面首屏可看全六张流程图')
  const readShapes = () => diagrams.evaluateAll((items) => items.map((svg) => {
    const bounds = svg.getBoundingClientRect()
    const textNodes = [...svg.querySelectorAll('text')]
    const labels = textNodes.map((label) => label.getBoundingClientRect())
    const clear = labels.every((label, i) => label.width > 0 && label.height > 0 &&
      label.left >= bounds.left && label.right <= bounds.right && label.top >= bounds.top && label.bottom <= bounds.bottom &&
      labels.slice(i + 1).every((other) => other.right <= label.left || other.left >= label.right ||
        other.bottom <= label.top || other.top >= label.bottom))
    const wires = [...svg.querySelectorAll('[data-wire] > path[marker-end]')]
    const example = svg.getAttribute('aria-label').split(' · ')[1]
    const paths = example.split('。').filter(Boolean)
    const matchesSource = paths.length === wires.length && paths.every((sentence, index) => {
      const { from, to } = wires[index].parentElement.dataset
      return textNodes.some((item) => sentence === `${from}（${item.textContent}）→ ${to}`) &&
        [from, to].every((endpoint) => textNodes.some((item) => item.textContent === endpoint))
    })
    const directions = wires.map((wire) => {
      const start = wire.getPointAtLength(0)
      const end = wire.getPointAtLength(wire.getTotalLength())
      const marker = wire.getAttribute('marker-end')?.slice(5, -1)
      if (!marker || !svg.contains(document.getElementById(marker)) || getComputedStyle(wire).stroke === 'none') return 'missing'
      if (end.x > start.x) return 'forward'
      return end.y > start.y ? 'down-left' : 'back'
    })
    return [svg.dataset.example, clear && matchesSource, directions]
  }))
  const shapes = await readShapes()
  await chooseLegend(page, '血缘与关联')
  const erpGrid = await measureGrid()
  assert.equal(erpGrid.length, 3)
  assert(erpGrid.every(({ middle, bottom }) => Math.abs(middle - erpGrid[0].middle) < 1 && bottom <= 874))
  await expect(page.getByRole('button', { name: /^在查看器中打开/u })).toHaveCount(3)
  assert.deepEqual([...shapes, ...await readShapes()], [
    ['sequence', true, ['forward']], ['branch', true, ['forward', 'forward']],
    ['parallel', true, ['forward', 'forward']], ['join', true, ['forward', 'forward']],
    ['loop', true, ['forward', 'forward', 'back']], ['exception-return', true, ['forward', 'down-left', 'back', 'forward']],
    ['supply', true, ['forward']], ['reference', true, ['forward']], ['correction', true, ['forward']],
  ])
  await page.setViewportSize({ width: 390, height: 844 })
  await assertFitCenter(page, '血缘与关联窄屏图例', true)
  await assertNoHorizontalOverflow(page, '血缘与关联 390')
  await chooseLegend(page, 'BPMN 流程')
  await assertFitCenter(page, '连线规则窄屏图例', true)
  await assertNoHorizontalOverflow(page, '连线规则 390')
  assert.equal(await diagrams.evaluateAll((items) => new Set(items.map((item) => item.getBoundingClientRect().left)).size), 1)
  await page.setViewportSize({ width: 1166, height: 984 })
  await expect(rules).toBeVisible()
  await expect(guide).toHaveCount(0)
  await expect(source).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^在查看器中打开/u })).toHaveCount(6)
  return diagrams
}

async function verifyLegendTopics(page, assert, assertNoHorizontalOverflow) {
  const guide = page.locator('.erp-notation-guide')
  const pick = (key) => guide.locator(`[data-legend-key="${key}"]`)
  const example = guide.locator('.erp-legend-example')
  const conditions = guide.locator('.erp-legend-conditions button')
  await chooseLegend(page, '状态转换')
  await expect(page).toHaveURL(/legend=state/u)
  // 状态图量到有效宽度才创建箭头，刷新前先核对首次挂载。
  await expect(guide.locator('svg[aria-label="工程用料审批转换路径"] marker')).toHaveCount(2)
  await page.reload()
  await expect(guide).toHaveAttribute('data-topic', 'state')
  const exampleLabel = '[data-legend-purpose="example"]'
  const convention = '[data-legend-purpose="project"]'
  await expect(guide.getByRole('heading', { name: '状态图 · 状态转换' })).toBeVisible()
  await expect(guide.locator('.erp-legend-notation')).toHaveText('UML 状态机（参考）')
  await expect(guide.locator(convention)).toHaveText('项目约定 · 分类与配色')
  await expect(example.locator(exampleLabel)).toHaveText('业务示例')
  await expect(example.locator('.erp-legend-conditions h3')).toHaveText('示例转换条件 · 4 条')
  await expect(guide.locator('.erp-legend-keys strong')).toHaveText(['常规转换', '条件转换', '退回或异常', '恢复或重开', '纠正转换'])
  await expect(conditions).toHaveCount(4)
  await expect(guide.locator('.erp-legend-state')).toHaveCount(4)
  await expect(guide.locator('.erp-legend-action')).toHaveCount(4)
  const stateGraph = guide.locator('svg[aria-label="工程用料审批转换路径"]')
  const returnWire = stateGraph.getByRole('button', { name: '财务退回用料 · 不通过连线', exact: true })
  const filters = guide.locator('[data-state-filter]')
  await expect(filters).toHaveCount(5)
  const exception = guide.locator('[data-state-filter="exception"]')
  await exception.hover()
  await expect(stateGraph.locator('[data-lit="true"]')).toHaveCount(2)
  await expect(guide.locator('.erp-legend-state[data-lit="true"]')).toHaveCount(3)
  await expect(conditions).toHaveCount(2)
  await guide.locator('[data-state-filter="return"]').hover()
  await expect(example.locator('[data-sample="return"][data-related]')).toContainText('已结清')
  await guide.locator('.erp-legend-keys').locator('..').locator('header').hover()
  await expect(conditions).toHaveCount(4)
  await returnWire.press('Enter')
  await expect(returnWire).toHaveAttribute('aria-pressed', 'true')
  await expect(example.locator('.erp-legend-conditions h3')).toHaveText('示例转换条件 · 1 条')
  await expect(conditions).toHaveCount(1)
  await expect(conditions).toContainText('财务填写退回原因')
  await returnWire.press('Escape')
  await expect(returnWire).toHaveAttribute('aria-pressed', 'false')
  await expect(conditions).toHaveCount(4)
  await pick('exception').click()
  await expect(conditions).toHaveCount(2)
  const target = guide.locator('.erp-legend-action').filter({ hasText: '财务退回用料' })
  await target.press('Enter')
  await expect(conditions).toHaveCount(1)
  await expect(conditions).toContainText('财务填写退回原因')
  await target.press('Escape')
  await expect(conditions).toHaveCount(2)
  await target.click()
  await exception.click()
  await expect(conditions).toHaveCount(2)
  await expect(pick('exception')).toHaveAttribute('aria-pressed', 'true')
  await guide.locator('[data-state-filter="main"]').click()
  await expect(conditions).toHaveCount(4)
  await guide.locator('[data-state-key="BOSS_APPROVED"]').click()
  await expect(example.locator('.erp-legend-conditions h3')).toHaveText('示例转换条件 · 待财务审核 · 3 条')
  await expect(conditions).toHaveCount(3)
  await guide.getByRole('button', { name: '重置示例' }).click()
  await expect(conditions).toHaveCount(4)
  for (const width of [1440, 1024, 760, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => stateGraph.evaluate((svg) => {
      const paths = [...svg.querySelectorAll('path[marker-end]')]
      return paths.length === 4 && paths.every((path) => {
        const id = path.getAttribute('marker-end').slice(5, -1)
        return path.getTotalLength() > 0 && svg.contains(document.getElementById(id))
      })
    }), { message: `${width}px 下四条状态转换线均连接本图箭头` }).toBe(true)
    await expect.poll(() => guide.evaluate((root) => {
      const stage = root.querySelector('.erp-legend-plot__stage')
      const boxes = [...stage.querySelectorAll('button')].map((item) => item.getBoundingClientRect())
      const bounds = stage.getBoundingClientRect()
      return boxes.length === 8 && boxes.every((r, i) =>
        r.left >= bounds.left && r.right <= bounds.right && r.top >= bounds.top && r.bottom <= bounds.bottom &&
        boxes.slice(i + 1).every((s) => r.right <= s.left || r.left >= s.right || r.top >= s.bottom || r.bottom <= s.top))
    })).toBe(true)
    await assertNoHorizontalOverflow(page, `状态图例 ${width}`)
  }
  await page.setViewportSize({ width: 1166, height: 984 })
  for (const [key, detail] of [['condition', '返工'], ['return', '已结清'], ['correction', '已冲正']]) {
    await pick(key).click()
    await expect(example).toContainText(detail)
    await expect(example.locator(exampleLabel)).toHaveText('业务示例')
    await expect(conditions).toHaveCount(0)
    await example.getByRole('button', { name: '返回工程用料审批' }).click()
    await expect(pick(key)).toBeFocused()
  }
  for (const [label, key, exampleText] of [
    ['决策依赖', 'decision', '来料有效检验如何判定'],
    ['消息交互', 'message-8', '收到回执'],
    ['实体关系', 'finance_facts.source', '逻辑来源引用'],
    ['架构与拓扑', 'topology', '厂内网络'],
    ['链路标记', 'object', '工程用料申请'],
    ['血缘与关联', 'association', '计量单位'],
    ['BPMN 流程', 'message', '发货通知'],
  ]) {
    await chooseLegend(page, label)
    const button = pick(key)
    await button.hover()
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await expect(example).toHaveAttribute('data-preview', key)
    await expect(example).toContainText(exampleText)
    await expect(example.locator('.erp-legend-pair[data-related], .erp-legend-messages button[data-lit="true"]')).toHaveCount(1)
    await button.click()
    await expect(example).toContainText(exampleText)
    await expect(example.locator(exampleLabel)).toHaveText('业务示例')
    await expect(example.locator(convention)).toHaveCount(0)
    await expect(guide.locator(convention).first()).toBeVisible()
    if (label === 'BPMN 流程') {
      await expect(guide.locator('[data-legend-purpose="standard"]')).toHaveText('BPMN 2.0 标准图例')
      await expect(guide.locator('.erp-rule-guide').locator(convention)).toHaveText('项目约定 · 路径配色')
    }
    if (['血缘与关联', 'BPMN 流程'].includes(label)) {
      await expect(guide.locator('[data-gallery] > header').locator(exampleLabel)).toHaveText('业务示例')
    }
    await expect(pick(key)).toHaveAttribute('aria-pressed', 'true')
    if (label === '消息交互') {
      const arrows = await guide.locator('.erp-legend-messages path[data-connection-kind]').evaluateAll((lines) =>
        lines.map((line) => [line.getTotalLength(), getComputedStyle(line).strokeDasharray]))
      assert.equal(arrows.length, 2)
      assert(arrows.every(([length]) => length > 200))
      assert.deepEqual(arrows.map(([, dash]) => dash), ['none', '3px, 3px'])
    }
    const other = guide.locator('[data-legend-key][aria-pressed="false"]').first()
    await other.hover()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await guide.locator('header').first().hover()
    await expect(example).toHaveAttribute('data-example-key', key)
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await button.press('Enter')
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await button.press('Escape')
    await expect(guide.locator('[data-legend-key][aria-pressed="true"]')).toHaveCount(0)
  }
  await chooseLegend(page, '状态转换')
  await expect(conditions).toHaveCount(4)
  await expect(guide.locator('[aria-pressed="true"]')).toHaveCount(0)
  await chooseLegend(page, 'BPMN 流程')
  await expect(page).not.toHaveURL(/legend=/u)
}

async function verifyInteractions(page, assert, assertNoHorizontalOverflow) {
  await verifyNotation(page, assert, assertNoHorizontalOverflow)
  await verifyLegendTopics(page, assert, assertNoHorizontalOverflow)
  const modeling = page.getByRole('tab', { name: '建模规范', exact: true })
  await modeling.click()
  await expect(page.getByText('核对依据', { exact: true })).toBeVisible()
  await expect(page.getByRole('table', { name: '采购收货行决策' })).toHaveCount(0)
  const guide = page.locator('.erp-dev-visualization[data-view="modeling"]')
  for (const [label, method] of [
    ['流程与交接', 'BPMN 流程图'],
    ['状态与生命周期', 'UML 状态机'],
    ['岗位与权限', 'RBAC、权限矩阵'],
    ['数据关系与来源', 'ERD、数据血缘'],
    ['执行结果与追溯', '事实记录、事件轨迹'],
    ['条件与决策', 'DMN 决策表'],
  ]) {
    const button = guide.getByRole('button', { name: label, exact: true })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible()
    await expect(guide.getByText(method, { exact: true })).toBeVisible()
    for (const field of ['判定内容', '适用场景', '核对依据', '核对边界']) {
      await expect(guide.getByText(field, { exact: true })).toBeVisible()
    }
    const references = label === '条件与决策' ? ['建模分工', '决策表读法'] : ['建模分工']
    await expect(guide.getByRole('link')).toHaveText(references)
    await expect(guide.getByRole('region', { name: 'BPMN 标准图例' })).toHaveCount(0)
    await expect(guide.locator('[data-route-role], [data-legend-route], .erp-chain-route__guide')).toHaveCount(0)
  }
  for (const [name, heading] of [['建模分工', /Modeling Responsibilities/u], ['决策表读法', /Decision Tables/u]]) {
    const link = guide.getByRole('link', { name, exact: true })
    await link.click()
    await expect(page.getByRole('heading', { name: heading })).toBeInViewport()
    await page.goBack()
    await expect(modeling).toHaveAttribute('aria-selected', 'true')
    await expect(guide.getByRole('button', { name: '条件与决策' })).toHaveAttribute('aria-pressed', 'true')
    await expect(link).toBeFocused()
  }
  await page.getByRole('tab', { name: '图例与交互', exact: true }).click()
  await chooseLegend(page, '链路标记')
  await verifyChainSymbols(page, assert)
  const decisions = page.getByRole('navigation', { name: '标准图例与实例' }).getByRole('link', { name: 'DMN 决策表' })
  await decisions.click()
  await expect(page.getByRole('tab', { name: '决策规则', selected: true })).toBeVisible()
  await page.goBack()
  await expect(decisions).toBeFocused()
  await chooseLegend(page, 'BPMN 流程')
  for (const [label, heading] of [['建模范围', /BPMN Scope/u], ['画法规范', /BPMN Notation/u]]) {
    const link = page.getByRole('link', { name: label, exact: true })
    await link.click()
    await expect(page.getByRole('heading', { name: heading })).toBeInViewport()
    await page.goBack()
    await expect(link).toBeFocused()
  }
  const gallery = page.getByRole('region', { name: '连线规则', exact: true })
  const example = (name) => gallery.getByRole('region', { name, exact: true })
  const button = (area, name) => area.getByRole('button', { name, exact: true })
  const expectGrid = async (columns) => {
    const cells = gallery.locator('.erp-interaction-example')
    await expect(cells).toHaveCount(6)
    const notation = page.getByRole('region', { name: 'BPMN 标准图例' })
    await expect(notation.getByRole('group', { name: '推进流', exact: true }).locator('dt')).toHaveText(['顺序流', '条件顺序流'])
    await expect(notation.getByRole('group', { name: '消息与关联' }).locator('dt')).toHaveText(['消息流', '数据关联', '有向关联'])
    await expect(notation).not.toContainText('数据与账据流')
    await expect(notation.getByRole('img')).toHaveCount(24)
    for (const kind of ['object', 'store', 'dataassociation', 'association', 'conditional', 'annotation']) {
      const sample = notation.locator(`[data-bpmn="${kind}"]`)
      await expect(sample).toBeVisible()
      // 水平线的几何包围盒高度为零，按实际描边和路径长度核验。
      assert(await sample.locator('path').evaluateAll((paths) => paths.length > 0 && paths.every((path) =>
        path.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        path.getTotalLength() > 0 && getComputedStyle(path).stroke !== 'none')), kind)
    }
    await expect(notation.locator('[data-bpmn="inclusive"] [data-gateway] circle')).toHaveCount(1)
    await expect(notation.locator('[data-bpmn="boundary"] circle')).toHaveCount(2)
    await expect(notation.locator('[data-bpmn="message"] circle')).toHaveCount(1)
    await expect(notation.locator('[data-bpmn="message"] path[stroke-dasharray]')).toHaveCount(1)
    await expect(notation.getByRole('link', { name: 'ISO/IEC 19510:2013' })).toHaveAttribute('href', 'https://www.iso.org/standard/62652.html')
    await expect(notation.getByRole('link', { name: '建模范围' })).toHaveAttribute('href', /#bpmn-scope$/u)
    await expect(notation.getByRole('link', { name: '画法规范' })).toHaveAttribute('href', /#bpmn-notation$/u)
    const sections = page.locator('.erp-notation-guide > section:not(.erp-bpmn-legend)')
    const standard = await notation.boundingBox()
    const project = await sections.first().boundingBox()
    assert(standard.x + standard.width <= project.x || standard.y + standard.height <= project.y, '标准图例在 ERP 图例左侧或上方')
    await expect(sections).toHaveCount(1)
    const layout = await sections.evaluateAll((items) => items.map((item, index) => ({
      name: item.getAttribute('aria-label'),
      gap: index ? item.getBoundingClientRect().top - items[index - 1].getBoundingClientRect().bottom : null,
    })))
    assert.deepEqual(layout, [{ name: '连线规则', gap: null }], '流程视图不混入 ERP 线型和节点标记')
    const boxes = await cells.evaluateAll((items) => items.map((cell) => {
      const { x, y } = cell.getBoundingClientRect()
      return { x, y, fits: cell.scrollWidth <= cell.clientWidth + 1 }
    }))
    assert.equal(new Set(boxes.map((box) => box.x)).size, columns)
    assert.equal(new Set(boxes.map((box) => box.y)).size, Math.ceil(6 / columns))
    assert(boxes.every((box) => box.fits))
    await assertNoHorizontalOverflow(page, '交互示例')
  }
  await page.setViewportSize({ width: 1920, height: 874 })
  await expectGrid(3)
  await expect(example('异常回接')).toBeInViewport({ ratio: 1 })
  const stop = button(gallery, '拒收或终止')
  await stop.hover()
  await expect(gallery).toHaveAttribute('data-outcome-focus', 'danger')
  await expect(gallery.locator('[data-outcome="danger"] [data-wire] > path[marker-end]').first()).toHaveCSS('stroke-width', '3px')
  await stop.click()
  await expect(stop).toHaveAttribute('aria-pressed', 'true')
  await stop.press('Escape')
  await expect(stop).toHaveAttribute('aria-pressed', 'false')
  const nodes = example('顺序连接')
  const start = button(nodes, '登记采购到货')
  await start.press('Enter')
  await expect(start).toHaveAttribute('aria-pressed', 'true')
  await button(nodes, '逐行待检').click()
  await expect(start).toHaveAttribute('aria-pressed', 'false')
  await expect(nodes.getByRole('status')).toContainText('逐行待检')
  const wire = example('条件分支')
  await button(wire, '合格').press('Space')
  await expect(wire.getByRole('status')).toContainText('合格 → 待入库')
  await expect(button(wire, '合格')).toHaveCSS('outline-style', 'none')
  await expect(button(wire, '合格').locator('path[marker-end]')).toHaveCSS('stroke-width', '3px')
  const rejected = wire.locator('[data-endpoint="拒收处置"] rect')
  const before = await rejected.evaluate((rect) => getComputedStyle(rect).fill)
  await button(wire, '拒收').click()
  await expect(rejected).toHaveCSS('fill', before)
  await expect(rejected).toHaveCSS('stroke-width', '2.5px')
  await verifyOutcomeColors(gallery, assert)
  await expect(wire.getByRole('status')).toContainText('拒收 → 拒收处置')
  await button(gallery, '重置示例').click()
  await verifyOutcomeColors(gallery, assert)
  for (const [title, next, initial, alternative] of [
    ['条件分支', '拒收', '待入库', '拒收处置'],
    ['循环连接', '下游', '核对齐套', '领料'],
    ['异常回接', '报废', '成品检验', '原批终止'],
  ]) {
    const cell = example(title)
    const path = cell.locator('[data-wire][data-highlighted="true"]')
    await expect(path).toHaveAttribute('data-to', initial)
    await cell.getByRole('radio', { name: next, exact: true }).locator('..').click()
    await expect(path).toHaveAttribute('data-to', alternative)
    await expect(cell.locator('[data-endpoint][data-highlighted="true"]')).toHaveCount(2)
  }
  const join = example('汇合连接')
  await expect(join.locator('[data-endpoint]')).toHaveCount(3)
  await expect(join.getByRole('button', { name: /前置/u })).toHaveCount(0)

  await expect(page.getByRole('region', { name: '查看器操作', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '查看器操作', exact: true })).toHaveCount(0)
  await expect(page.locator('.erp-dev-visualization__figure')).toHaveCount(0)
  const openRule = async (name) => {
    const trigger = button(example(name), `在查看器中打开${name}`)
    await trigger.scrollIntoViewIfNeeded()
    const top = await page.evaluate(() => window.scrollY)
    await trigger.press('Enter')
    const modal = page.getByRole('dialog', { name, exact: true })
    await expect(modal).toBeVisible()
    await expect(modal.getByRole('region', { name: `${name}画布` })).toBeVisible()
    await expect(modal.locator('[data-legend-purpose="example"]')).toHaveText('业务示例')
    await assertReadingView(modal.locator('[data-diagram-zoom-action="fit-all"]'))
    await expect.poll(() => modal.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await assertFitCenter(page, name, true)
    return {
      modal,
      close: async () => {
        await page.keyboard.press('Escape')
        await expect(modal).toBeHidden()
        await expect(trigger).toBeFocused()
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top)
      },
    }
  }
  const recovery = example('异常回接')
  const active = recovery.locator('[data-wire][data-highlighted="true"]')
  for (const [label, from, to] of [
    ['合格', '成品检验', '待入库'],
    ['不合格', '成品检验', '异常处置'],
    ['报废', '异常处置', '原批终止'],
    ['返工后', '异常处置', '成品检验'],
  ]) {
    await button(recovery, label).press('Enter')
    await expect(recovery.getByRole('radio', { name: label, exact: true })).toBeChecked()
    await expect(active).toHaveAttribute('data-from', from)
    await expect(active).toHaveAttribute('data-to', to)
    await expect(recovery.getByRole('status')).toHaveText(`${from} · ${label} → ${to}`)
    await expect(recovery.locator('[data-endpoint][data-highlighted="true"]')).toHaveCount(2)
  }
  const returnExample = await openRule('异常回接')
  await expect(returnExample.modal.locator('[data-wire][data-highlighted=true]')).toHaveAttribute('data-to', '成品检验')
  await button(returnExample.modal, '导出 SVG').click()
  const previewReturn = page.getByRole('dialog', { name: /导出预览 · 异常回接/u })
  const [returnFile] = await Promise.all([page.waitForEvent('download'), button(previewReturn, '下载 SVG').click()])
  const exportedReturn = await fs.readFile(await returnFile.path(), 'utf8')
  const saved = await recovery.locator('svg[data-example]').evaluate((drawing, raw) => {
    const doc = new DOMParser().parseFromString(raw, 'image/svg+xml')
    const paths = (root) => [...root.querySelectorAll('[data-wire]')].map((group) => [
      group.dataset.from, group.querySelector('text').textContent, group.dataset.to,
      group.querySelector('path[marker-end]').getAttribute('d'),
    ])
    return {
      actual: paths(doc),
      original: paths(drawing),
      gateways: doc.querySelectorAll('[data-gateway="exclusive"]').length,
      ends: doc.querySelectorAll('[data-endpoint="原批终止"] circle').length,
    }
  }, exportedReturn)
  assert.equal(saved.gateways, 2)
  assert.equal(saved.ends, 1)
  assert.deepEqual(saved.actual, saved.original)
  assert.deepEqual(saved.actual.map(([, label]) => label), ['合格', '不合格', '返工后', '报废'])
  await expect(previewReturn).toBeHidden()
  await returnExample.close()
  await button(recovery, '返工后').press('Escape')
  await expect(active).toHaveCount(0)
  await button(gallery, '重置示例').click()
  await expect(active).toHaveAttribute('data-to', '成品检验')
  await expect(recovery.getByRole('status')).toHaveText('返工子批回到成品检验')
  await button(recovery, '成品检验').click()
  await expect(recovery.getByRole('status')).toHaveText('异常处置 → 成品检验 → 待入库、异常处置')
  await button(gallery, '重置示例').click()
  await wire.getByRole('radio', { name: '拒收' }).locator('..').click()
  const selected = await openRule('条件分支')
  await expect(selected.modal.locator('[data-wire][data-highlighted=true]')).toHaveAttribute('data-to', '拒收处置')
  const branchColors = await selected.modal.locator('[data-wire] > path[marker-end]').evaluateAll(
    (lines) => lines.map((line) => getComputedStyle(line).stroke)
  )
  await button(selected.modal, '导出 SVG').click()
  const branchPreview = page.getByRole('dialog', { name: '导出预览 · 条件分支' })
  await expect(branchPreview.locator('[data-legend-purpose="example"]')).toHaveText('业务示例')
  const [branchFile] = await Promise.all([page.waitForEvent('download'), button(branchPreview, '下载 SVG').click()])
  const branchSvg = await fs.readFile(await branchFile.path(), 'utf8')
  const exported = await page.evaluate((contents) => {
    const doc = new DOMParser().parseFromString(contents, 'image/svg+xml')
    return [...doc.querySelectorAll('[data-wire] > path[marker-end]')].map((line) => line.style.stroke)
  }, branchSvg)
  assert.deepEqual(exported, branchColors, '选中拒收时，导出仍呈现两条分支各自的语义色')
  await expect(branchPreview).toBeHidden()
  await selected.close()
  await expect(wire.locator('[data-wire][data-highlighted=true]')).toHaveAttribute('data-to', '拒收处置')
  const parallel = await openRule('并行连接')
  const preview = button(parallel.modal, '导出 SVG')
  await preview.click()
  const dialog = page.getByRole('dialog', { name: /导出预览/u })
  await expect(dialog.getByRole('img', { name: /^并行连接示例/u })).toBeVisible()
  await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(preview).toBeFocused()
  await preview.click()
  const [download] = await Promise.all([page.waitForEvent('download'), button(dialog, '下载 SVG').click()])
  const svg = await fs.readFile(await download.path(), 'utf8')
  assert.equal(download.suggestedFilename(), '并行连接.svg')
  assert.match(svg, /<text [^>]*>业务示例 · 并行连接<\/text>/u)
  assert.match(svg, /<desc>推进流 · 并行连接<\/desc>/u)
  const source = await fs.readFile(new URL(`../../../${BUSINESS_CONNECTION_RULES_PATH}`, import.meta.url), 'utf8')
  const { paths } = readBusinessConnectionRules(source).get('parallel')
  assert.equal(paths.length, 2)
  for (const text of [...paths.flatMap(({ from, label, to }) => [from, label, to]), 'marker-end', 'text-anchor: middle', 'data-gateway="parallel"', 'data-notation="bpmn"']) {
    assert(svg.includes(text), `并行连接导出缺少 ${text}`)
  }
  await expect(dialog).toBeHidden()
  await expect(preview).toBeFocused()
  await parallel.close()
  await chooseLegend(page, '血缘与关联')
  await expect(example('过账后纠正')).toBeInViewport({ ratio: 1 })
  const citation = page.locator('[data-legend-key="reference"]')
  await citation.hover()
  await expect(gallery.locator('[data-related] [data-example="reference"]')).toBeVisible()
  await citation.click()
  const reference = await openRule('引用关系')
  const zoom = reference.modal
  const zoomIn = zoom.locator('[data-diagram-zoom-action="zoom-in"]')
  const controlsTop = (await zoomIn.boundingBox()).y
  await zoomIn.click()
  const area = zoom.getByRole('region', { name: '引用关系画布' })
  const { x, y, width, height } = await area.boundingBox()
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width / 2 - 42, y + height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => area.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  for (let step = 0; step < 6; step++) await zoomIn.click()
  await expect(zoomIn).toBeDisabled()
  assert.equal((await zoomIn.boundingBox()).y, controlsTop, '放大过程中工具保持原位')
  await zoom.locator('[data-diagram-zoom-action="zoom-out"]').click()
  await expect(zoom.locator('[data-diagram-zoom-label]')).toHaveText('220%')
  await zoom.locator('[data-diagram-zoom-action="reset"]').click()
  await expect.poll(() => area.evaluate((el) => el.scrollLeft)).toBe(0)
  await reference.close()
  await expect(citation).toHaveAttribute('aria-pressed', 'true')
  await verifyArrowDirections(page)
  await expect(citation).toHaveAttribute('aria-pressed', 'true')
  await clickERPThemeOption(page, '暗色')
  await verifyArrowDirections(page)
  await verifyOutcomeColors(gallery, assert, false)
  await chooseLegend(page, 'BPMN 流程')
  await verifyOutcomeColors(gallery, assert)
  await page.setViewportSize({ width: 1024, height: 800 })
  await expectGrid(2)
  await page.setViewportSize({ width: 390, height: 844 })
  await expectGrid(1)
  const narrow = await openRule('循环连接')
  await assertNoHorizontalOverflow(page, '窄屏连线规则查看器')
  await narrow.close()
  await start.click()
  await expect(start).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await clickERPThemeOption(page, '浅色')
  await page.reload()
  await expectGrid(3)
  await expect(start).toHaveAttribute('aria-pressed', 'false')
}

async function verifyArrowDirections(page) {
  const directions = page.getByRole('region', { name: '箭头怎么读', exact: true })
  await expect(directions.locator('[data-legend-purpose="example"]')).toHaveText('业务示例')
  const items = directions.locator('.erp-direction__item')
  await expect(items).toHaveCount(5)
  const detail = directions.locator('.erp-direction__detail')
  const round = items.filter({ hasText: '往返分开画' })
  const checkContrast = async () => {
    const colors = await round.evaluate((el) => ({
      title: getComputedStyle(el.querySelector('strong')).color,
      hint: getComputedStyle(el.querySelector('.erp-direction__hint')).color,
      bg: getComputedStyle(el).backgroundColor,
    }))
    assertReadableOnBackground(colors.title, colors.bg, '往返方向标题')
    assertReadableOnBackground(colors.hint, colors.bg, '往返方向说明')
  }
  await round.hover()
  await expect(round).toHaveAttribute('aria-pressed', 'false')
  await expect(detail.locator('path[marker-end]')).toHaveCount(2)
  await checkContrast()
  await round.click()
  await expect(round).toHaveAttribute('aria-expanded', 'true')
  await checkContrast()
  await expect(detail).toContainText('退回')
  await expect(detail.locator('path[marker-end]')).toHaveCount(2)
  await items.filter({ hasText: '无向' }).hover()
  await expect(detail).toContainText('无箭头')
  await expect(detail.locator('[marker-end], [marker-start]')).toHaveCount(0)
  await directions.locator('header').hover()
  await expect(detail.locator('path[marker-end]')).toHaveCount(2)
  await items.filter({ hasText: '双向' }).press('Enter')
  await expect(detail.locator('path[marker-start][marker-end]')).toHaveCount(1)
  for (const title of ['无向', '待核对']) {
    await items.filter({ hasText: title }).press('Space')
    await expect(detail).toBeVisible()
    await expect(detail.locator('[marker-end], [marker-start]')).toHaveCount(0)
  }
  await items.filter({ hasText: '待核对' }).press('Escape')
  await expect(detail).toHaveCount(0)
}
