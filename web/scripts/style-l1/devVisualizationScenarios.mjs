import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { assertFitCenter } from './diagramGeometryScenario.mjs'
import { assertCompleteDiagramTools } from './diagramViewControlsAssertions.mjs'
import { clickERPThemeOption } from './themeAssertions.mjs'
import { createMermaidSvgExportScenario } from './mermaidSvgExportScenario.mjs'

async function verifyFormalDirectory(page, assert, assertNoHorizontalOverflow) {
  const directoryCount = 27
  const table = page.getByRole('table', { name: '正式工作台图形目录', exact: true })
  const questions = table.locator('th[scope="row"]')
  const rows = table.locator('tbody tr:has(th[scope="row"])')
  const toolbar = page.locator('.erp-dev-visualization__directory-toolbar')
  const count = toolbar.getByRole('status')
  const search = page.getByRole('searchbox', { name: '搜索正式图形', exact: true })
  const task = page.getByRole('combobox', { name: '阅读任务', exact: true })
  const source = page.getByRole('link', { name: '规则源文档', exact: true })
  const viewTabs = page.getByRole('tablist', { name: '可视化内容', exact: true })
  const figureLink = (name) => table.getByRole('link', { name, exact: true })
  const selectedTask = async (name) => {
    await task.press('ArrowDown')
    await page.getByRole('option', { name, exact: true }).click()
  }
  const taskValue = page.locator('.erp-dev-visualization__reading-task .ant-select-selection-item')
  const assertTaskValue = async (name) => {
    await expect(taskValue).toHaveText(name)
    assert(await taskValue.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), `阅读任务「${name}」完整可读`)
  }
  const headings = table.getByRole('columnheader')
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(headings).toHaveText(['查看目的', '推荐可视化', '所在工作台'])
  await expect(questions).toHaveCount(directoryCount)
  await expect(questions.first()).toHaveText('整个 ERP 有哪些能力')
  await expect(count).toHaveText(`${directoryCount} 个查看目的`)
  await expect(toolbar.getByRole('link')).toHaveCount(0)
  await expect(table.locator('th[scope="rowgroup"]')).toHaveText([
    '业务结构8 项', '数据与架构7 项', '责任与治理4 项', '测试与执行7 项', '资源组织1 项',
  ])
  await expect(table.getByRole('link')).toHaveCount(directoryCount)
  await expect(table.getByRole('button', { name: /^规范 /u })).toHaveCount(directoryCount)
  await expect(rows).toHaveCount(directoryCount)
  await expect(figureLink('组合路径与连线契约')).toHaveAttribute('href', '/__dev/flow-explorer?model=purchase_to_inventory')
  await expect(figureLink('发布条件分支图')).toHaveAttribute('href', '/__dev/version-center/guide#dev-version-guide-conditions-title')
  await expect(figureLink('发布记录分布条')).toHaveAttribute('href', '/__dev/version-center?view=history')
  await expect(figureLink('恢复回执核对表')).toHaveAttribute('href', '/__dev/drill-recovery?view=drills')
  assert(await rows.evaluateAll((items) => items.every((row) =>
    row.cells[1].querySelectorAll('a[href="/__dev"], a[href^="/__dev/"]').length === 1 &&
    row.cells.length === 3 && row.cells[2].querySelectorAll('button[aria-haspopup="dialog"]').length === 1
  )), '每行只从图名进入工作台，所在工作台可打开规范')
  await expect(rows.locator('.erp-dev-visualization__form-label')).toHaveText([
    '结构化卡片式示意图 · 节点', '结构化卡片式示意图 · 分层',
  ])
  await expect(viewTabs.getByRole('tab')).toHaveText(['图形目录', '语义与样式', '交互示例'])
  await assertTaskValue('全部')
  const controls = await Promise.all([count, task, search].map((control) => control.boundingBox()))
  const centers = controls.map(({ y, height }) => y + height / 2)
  assert(Math.max(...centers) - Math.min(...centers) <= 1, '1280 宽屏的阅读任务、结果数与搜索框同排')
  const geometry = await table.evaluate((element) => {
    const first = element.tBodies[0].rows[1]
    return {
      ratio: first.cells[0].getBoundingClientRect().width / element.getBoundingClientRect().width,
      shadow: getComputedStyle(first.cells[0]).boxShadow,
      header: element.tHead.getBoundingClientRect().height,
      rows: [...element.querySelectorAll('tbody tr:has(th[scope="row"])')].map((row) => row.getBoundingClientRect().height),
      action: first.cells[2].querySelector('button').getBoundingClientRect(),
      identity: first.cells[2].querySelector('span:not(.ant-btn > span)').getBoundingClientRect(),
    }
  })
  assert(geometry.ratio > 0.30 && geometry.ratio < 0.32, '查看目的占约三成宽度')
  assert(geometry.header >= 33 && geometry.header <= 38, `表头约 35px，实测 ${geometry.header}`)
  assert(geometry.rows.every((height) => height >= 50 && height <= 56), `目录数据行高约 53px，实测 ${geometry.rows}`)
  assert(geometry.action.width > 0 && geometry.action.left >= geometry.identity.left + 72, '规范入口与工作台名称分开')
  assert.equal(geometry.shadow, 'none', '目录用水平行线分隔')

  await page.setViewportSize({ width: 1166, height: 984 })
  await assertNoHorizontalOverflow(page, '正式图形目录 1166')
  for (const alias of ['卡片', '卡片式', '结构化卡片式示意图', 'Card-based Diagram']) {
    await search.fill(alias)
    await expect(questions).toHaveText(['采购入库有哪些办理入口', '系统各层负责什么'])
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
  await search.fill('节点如何连接')
  const ports = figureLink('输入输出端口关系图')
  await expect(ports).toHaveAttribute('href', '/__dev/status-flows?view=chain&flow_tab=ports')
  await ports.press('Enter')
  await expect(page.getByRole('tab', { name: '输入输出端口', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.goBack()
  await expect(search).toHaveValue('节点如何连接')
  await expect(ports).toBeFocused()
  await search.fill('')

  await selectedTask('数据与架构')
  await assertTaskValue('数据与架构')
  await expect(count).toHaveText('7 个查看目的')
  await expect(questions).toHaveText(['系统各层负责什么', 'ERP 的接口和数据如何贯通', '数据表如何关联', '数据从哪里产生', '请求如何经过前后端', '内外网和存储有哪些依赖', '如何部署'])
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
  await expect(questions).toHaveText(['数据表如何关联'])
  await expect(page).toHaveURL((url) => url.searchParams.get('task') === '数据与架构' && url.searchParams.get('q') === '数据库说明 ＥＲＤ')
  const directoryUrl = page.url()
  const specification = table.getByRole('button', { name: '规范 ERD 实体关系图', exact: true })
  const openGraph = figureLink('ERD 实体关系图')
  const entityUrl = '/__dev/integration?view=architecture&architecture=entities&chain=purchase_to_inventory'
  const dialog = page.getByRole('dialog', { name: /^ERD 实体关系图/u })
  await expect(openGraph).toHaveAttribute('href', entityUrl)
  await openGraph.press('Enter')
  await expect(page).toHaveURL((url) => url.pathname + url.search === entityUrl)
  await expect(page.getByRole('tab', { name: 'ERD 实体关系', exact: true })).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 })
  await page.goBack()
  await expect(page).toHaveURL(directoryUrl)
  await expect(openGraph).toBeFocused()
  await expect(search).toHaveValue('数据库说明 ＥＲＤ')
  await assertTaskValue('数据与架构')

  await specification.press('Enter')
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(directoryUrl)
  await expect(dialog).toContainText('数据表如何关联')
  await expect(dialog).toContainText('选取的 8 张表')
  await expect(dialog.locator('dt')).toHaveText(['阅读方向', '图形语义', '交互', '验收'])
  assert.equal(Math.round((await dialog.boundingBox()).width), 490, '桌面规范侧栏宽度')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(specification).toBeFocused()

  await page.setViewportSize({ width: 390, height: 600 })
  await assertNoHorizontalOverflow(page, '正式图形目录 390')
  const tableViewport = page.getByRole('region', { name: '图形目录结果', exact: true })
  await specification.scrollIntoViewIfNeeded()
  const inline = await tableViewport.evaluate((element) => element.scrollLeft)
  assert(inline > 0, '窄屏图形表在自身容器中横向滚动查看规范')
  await specification.press('Enter')
  await expect(dialog).toBeVisible()
  await assertNoHorizontalOverflow(page, '规范侧栏 390')
  await dialog.getByRole('link', { name: '打开实际图形', exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname + url.search === entityUrl)
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('tab', { name: 'ERD 实体关系', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.goBack()
  await expect(page).toHaveURL(directoryUrl)
  await expect(questions).toHaveText(['数据表如何关联'])
  await expect(specification).toBeFocused()
  assert.equal(await tableViewport.evaluate((element) => element.scrollLeft), inline, '返回时恢复表内横向位置')

  await page.setViewportSize({ width: 1166, height: 984 })
  await specification.click()
  await dialog.getByText('依据与查证', { exact: true }).click()
  await expect(dialog).toContainText('外键及可空性来自 Ent 生成说明')
  await expect(dialog).toContainText('一对多和可选关联')
  await dialog.getByRole('link', { name: '数据库说明', exact: true }).click()
  await expect(page.getByRole('heading', { name: /数据库表数据字典/u })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(directoryUrl)
  await expect(specification).toBeFocused()

  const guide = page.locator('.erp-dev-visualization article')
  await viewTabs.getByRole('tab', { name: '语义与样式', exact: true }).click()
  const legend = page.getByRole('region', { name: '基础线型' })
  await expect(legend.getByRole('img')).toHaveCount(10)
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
    'filled', 'filled', 'filled', 'filled', 'open', 'filled', 'open', 'filled', 'none', 'none',
  ])
  assert.notEqual(samples.exception.stroke, samples.condition.stroke)
  assert.notEqual(samples.exception.strokeDasharray, samples.condition.strokeDasharray)
  assert.equal(samples.association.strokeDasharray, 'none')
  assert.notEqual(samples.pending.strokeDasharray, 'none')
  const rules = page.getByRole('region', { name: '连线规则', exact: true })
  const termination = rules.locator('[data-example="exception-return"] [data-wire="exception"]')
  await expect(termination).toHaveAttribute('data-to', '原批终止')
  await expect(termination.locator(':scope > path')).toHaveCSS('stroke', samples.exception.stroke)
  await expect(termination.locator(':scope > path')).toHaveCSS('stroke-dasharray', samples.exception.strokeDasharray)
  await expect(rules.locator('[data-example="branch"] [data-wire="condition"]')).toHaveCount(2)
  const diagrams = rules.getByRole('img')
  await expect(diagrams).toHaveCount(9)
  await expect(guide).toHaveCount(0)
  await expect(rules.locator('details')).toHaveCount(0)
  await expect(rules).not.toContainText('核对项')
  await expect(page.getByText('规则源文档', { exact: true })).toHaveCount(0)
  await expect(rules.getByRole('link', { name: '业务节点驱动规范' })).toHaveAttribute('href', /#node-connections$/u)
  await expect(rules.getByRole('link', { name: '汇合连接' })).toHaveAttribute('href', /#node-connection-join$/u)
  await page.setViewportSize({ width: 1920, height: 874 })
  await assertFitCenter(page, '连线规则桌面图例', true)
  const grid = await rules.locator('dl > div').evaluateAll((items) => items.map((item) => {
    const { left, top, bottom } = item.getBoundingClientRect()
    const diagram = item.querySelector('svg').getBoundingClientRect()
    return { left, top, bottom, middle: diagram.top + diagram.height / 2 }
  }))
  assert.equal(new Set(grid.map(({ left }) => left)).size, 3)
  assert.equal(new Set(grid.map(({ top }) => top)).size, 3)
  assert(grid.every(({ middle, bottom }, index) =>
    Math.abs(middle - grid[index - index % 3].middle) < 1 && bottom <= 874), '同排图形居中，桌面首屏可看全九图')
  const shapes = await diagrams.evaluateAll((items) => items.map((svg) => {
    const bounds = svg.getBoundingClientRect()
    const textNodes = [...svg.querySelectorAll('text')]
    const labels = textNodes.map((label) => label.getBoundingClientRect())
    const clear = labels.every((label, i) => label.width > 0 && label.height > 0 &&
      label.left >= bounds.left && label.right <= bounds.right && label.top >= bounds.top && label.bottom <= bounds.bottom &&
      labels.slice(i + 1).every((other) => other.right <= label.left || other.left >= label.right ||
        other.bottom <= label.top || other.top >= label.bottom))
    const wires = [...svg.querySelectorAll('[data-wire] > path')]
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
      return end.x > start.x ? 'forward' : 'back'
    })
    return [svg.dataset.example, clear && matchesSource, directions]
  }))
  assert.deepEqual(shapes, [
    ['sequence', true, ['forward']], ['branch', true, ['forward', 'forward']],
    ['parallel', true, ['forward', 'forward']], ['join', true, ['forward', 'forward']],
    ['loop', true, ['forward', 'forward', 'back']], ['exception-return', true, ['forward', 'forward']],
    ['supply', true, ['forward']], ['reference', true, ['forward']], ['correction', true, ['forward']],
  ])
  await page.setViewportSize({ width: 390, height: 844 })
  await assertFitCenter(page, '连线规则窄屏图例', true)
  await assertNoHorizontalOverflow(page, '连线规则 390')
  assert.equal(await diagrams.evaluateAll((items) => new Set(items.map((item) => item.getBoundingClientRect().left)).size), 1)
  await page.setViewportSize({ width: 1166, height: 984 })
  await viewTabs.getByRole('tab', { name: '交互示例', exact: true }).click()
  await expect(rules).toHaveCount(0)
  await expect(guide).toHaveCount(0)
  await expect(source).toHaveCount(0)
  await expect(page.getByRole('region', { name: '交互示例' })).toBeVisible()
  await viewTabs.getByRole('tab', { name: '图形目录', exact: true }).click()
  await expect(questions).toHaveText(['数据表如何关联'])
  await source.press('Enter')
  await expect(page).toHaveURL(/#workbench-visualization-entries$/u)
  await expect(page.getByRole('heading', { name: /^正式工作台入口/u })).toBeVisible()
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
    await expect(page.getByRole('link', { name: '查看原文', exact: true })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(sourceUrl)
    await expect(link).toBeFocused()
    await expect(search).toHaveValue(label)
    const trigger = table.getByRole('button', { name: `规范 ${label}`, exact: true })
    await trigger.press('Enter')
    const figureSpecification = page.getByRole('dialog', { name: new RegExp(label, 'u') })
    await figureSpecification.getByText('依据与查证', { exact: true }).click()
    const original = figureSpecification.getByRole('link', { name: '查看正式原文', exact: true })
    await expect(original).toHaveAttribute('href', new RegExp(`^/__dev/docs[?]path=.+#${anchor}$`, 'u'))
    await original.click()
    await expect(page).toHaveURL((url) => url.pathname === '/__dev/docs' && url.hash === `#${anchor}`)
    await page.goBack()
    await expect(trigger).toBeFocused()
    await expect(search).toHaveValue(label)
  }

  await search.fill('Card-based Diagram')
  await selectedTask('业务结构')
  await expect(questions).toHaveText(['采购入库有哪些办理入口'])
  const filteredUrl = page.url()
  await page.setViewportSize({ width: 1166, height: 600 })
  const inbound = figureLink('采购入库节点图')
  await inbound.press('Enter')
  await expect(page.getByRole('heading', { name: '采购入库确认的两个办理入口', exact: true })).toBeVisible()
  await viewTabs.getByRole('tab', { name: '图形目录', exact: true }).click()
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
  await page.setViewportSize({ width: 1920, height: 1080 })
  await viewTabs.getByRole('tab', { name: '语义与样式', exact: true }).click()
  await expect(diagrams).toHaveCount(9)
  await expect(guide).toHaveCount(0)
  await expect(page).toHaveURL((url) => !url.searchParams.has('figure'))
}

export function createDevVisualizationScenarios({ assert, assertNoHorizontalOverflow, outputDir }) {
  return [{
    name: 'dev-infrastructure-desktop',
    path: '/__dev/infrastructure',
    viewport: { width: 1440, height: 900 },
    verify: async (page) => {
      const area = page.locator('.erp-infra')
      const tab = (name) => page.getByRole('tab', { name, exact: true })
      const edges = area.locator('.erp-infra-lines g')
      await expect(tab('网络架构')).toHaveAttribute('aria-selected', 'true')
      await expect(edges).toHaveCount(10)
      await expect(area.locator('[data-station]')).toHaveCount(12)
      const controls = area.locator('.erp-diagram-view-controls')
      await expect(controls).toHaveCount(1)
      await controls.locator('[data-diagram-zoom-action="zoom-in"]').click()
      await expect(controls.locator('[data-diagram-zoom-label]')).toHaveText('120%')
      await area.getByRole('button', { name: '分栏', exact: true }).click()
      const divider = area.getByRole('slider', { name: '调整当前对象详情宽度' })
      const details = area.getByRole('complementary', { name: '当前对象详情' })
      const width = (await details.boundingBox()).width
      await divider.press('ArrowLeft')
      await expect.poll(async () => (await details.boundingBox()).width).toBeCloseTo(width + 20, 0)
      await divider.press('Enter')
      await area.getByRole('button', { name: '收起分栏', exact: true }).click()
      await expect(divider).toHaveCount(0)
      await expect(controls.locator('[data-diagram-zoom-label]')).toHaveText('120%')
      await controls.locator('[data-diagram-zoom-action="reset"]').click()
      await area.locator('[data-station="tunnel"]').click()
      await expect(area.locator('.erp-workbench-object__name')).toHaveText('加密隧道')
      await area.getByRole('combobox', { name: '模拟场景' }).press('ArrowDown')
      await page.locator('.ant-select-dropdown:visible').getByText('加密隧道中断', { exact: true }).click()
      await expect(edges.locator('text')).toContainText(['中断', '停止', '接入', '直连'])
      await area.getByRole('button', { name: '故障影响表' }).click()
      await expect(area.locator('tbody tr')).toHaveCount(6)
      await area.getByText('路径表', { exact: true }).click()
      await expect(controls).toHaveCount(0)
      await expect(area.locator('table').first().locator('tbody tr')).toHaveCount(10)
      await page.goBack()
      await expect(edges).toHaveCount(10)
      await page.goForward()
      await expect(area.locator('table')).toHaveCount(2)
      await tab('存储架构').click()
      await expect(edges).toHaveCount(8)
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
      await tab('安全边界').click()
      await area.getByText('拒绝', { exact: true }).last().click()
      await expect(area.getByText(/拒绝，终止请求/u)).toBeVisible()
      await tab('备份与容灾').click()
      await area.getByText('回执齐全', { exact: true }).click()
      await expect(area.locator('td').getByText('通过', { exact: true })).toHaveCount(3)
      await tab('总览').click()
      await expect(edges).toHaveCount(7)
      await expect(page.getByRole('button', { name: /^返回/u })).toHaveCount(0)
      await expect(page.getByRole('link', { name: /^返回/u })).toHaveCount(0)
      await assertNoHorizontalOverflow(page)
      await page.setViewportSize({ width: 390, height: 844 })
      for (const path of ['/__dev/quality', '/__dev/delivery']) {
        await page.goto(new URL(path, page.url()).href)
        const graph = page.locator('.erp-infra-graph[data-compact]').first()
        await expect(graph).toHaveAttribute('data-vertical', 'true')
        await expect(graph.locator('.erp-infra-lines text').first()).toBeVisible()
        await assertCompleteDiagramTools(page, path)
        await assertNoHorizontalOverflow(page, path)
      }
    },
  }, {
    name: 'dev-diagram-geometry',
    path: '/__dev/ui-design?page=controls&control=diagram-viewer',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => (await import('./diagramGeometryScenario.mjs')).verifyDiagramInventory(page, outputDir),
  }, {
    name: 'dev-visualization-standards-desktop',
    path: '/__dev/visualization',
    viewport: { width: 1166, height: 984 },
    deviceScaleFactor: 2,
    verify: (page) => verifyFormalDirectory(page, assert, assertNoHorizontalOverflow),
  }, {
    name: 'dev-visualization-interactions',
    path: '/__dev/visualization?view=interactions',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: (page) => verifyInteractions(page, assert, assertNoHorizontalOverflow),
  }, createMermaidSvgExportScenario({ assert, assertNoHorizontalOverflow })]
}

async function verifyInteractions(page, assert, assertNoHorizontalOverflow) {
  const gallery = page.getByRole('region', { name: '交互示例', exact: true })
  const example = (name) => gallery.getByRole('region', { name, exact: true })
  const button = (area, name) => area.getByRole('button', { name, exact: true })
  const expectGrid = async (columns) => {
    const cells = gallery.locator('.erp-interaction-example')
    await expect(cells).toHaveCount(9)
    const boxes = await cells.evaluateAll((items) => items.map((cell) => {
      const { x, y } = cell.getBoundingClientRect()
      return { x, y, fits: cell.scrollWidth <= cell.clientWidth + 1 }
    }))
    assert.equal(new Set(boxes.map((box) => box.x)).size, columns)
    assert.equal(new Set(boxes.map((box) => box.y)).size, Math.ceil(9 / columns))
    assert(boxes.every((box) => box.fits))
    await assertNoHorizontalOverflow(page, '交互示例')
  }
  await page.setViewportSize({ width: 1920, height: 874 })
  await expectGrid(3)
  await expect(example('图形导出')).toBeInViewport({ ratio: 1 })
  const nodes = example('节点选择')
  const start = button(nodes, '登记采购到货')
  await start.press('Enter')
  await expect(start).toHaveAttribute('aria-pressed', 'true')
  await button(nodes, '逐行待检').click()
  await expect(start).toHaveAttribute('aria-pressed', 'false')
  await expect(nodes.getByRole('status')).toContainText('逐行待检')
  const wire = example('连线查看')
  await button(wire, '合格').press('Space')
  await expect(wire.getByRole('status')).toContainText('合格 → 待入库')
  await button(wire, '拒收').click()
  await expect(wire.getByRole('status')).toContainText('拒收 → 拒收处置')
  for (const [title, next, initial, alternative] of [
    ['条件分支', '拒收', '待入库', '拒收处置'],
    ['上下游追踪', '下游', '核对齐套', '领料'],
    ['异常回接', '报废', '重新检验', '原批终止'],
  ]) {
    const cell = example(title)
    const path = cell.locator('[data-wire][data-highlighted="true"]')
    await expect(path).toHaveAttribute('data-to', initial)
    await cell.getByRole('radio', { name: next, exact: true }).locator('..').click()
    await expect(path).toHaveAttribute('data-to', alternative)
    await expect(cell.locator('[data-endpoint][data-highlighted="true"]')).toHaveCount(2)
  }
  const join = example('展开与收起')
  await expect(join.locator('[data-wire="handoff"]')).toHaveCount(1)
  await button(join, '展开前置').click()
  await expect(join.locator('[data-endpoint]')).toHaveCount(3)
  await button(join, '收起前置').click()
  await expect(join.locator('[data-endpoint]')).toHaveCount(2)
  await expect(join.locator('[data-wire="handoff"]')).toHaveCount(1)

  const zoom = example('缩放与平移')
  const zoomIn = zoom.locator('[data-diagram-zoom-action="zoom-in"]')
  const controlsTop = (await zoomIn.boundingBox()).y
  await zoomIn.click()
  const area = zoom.getByRole('region', { name: '缩放与平移画布' })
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
  const locate = example('定位与复位')
  const focus = button(locate, '定位原采购订单')
  await focus.press('Enter')
  const frame = locate.getByRole('group', { name: '节点定位' })
  await expect.poll(() => frame.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  await button(locate, '复位图形').press('Enter')
  await expect(focus).toBeFocused()
  await expect.poll(() => frame.evaluate((el) => el.scrollLeft)).toBe(0)

  const preview = button(example('图形导出'), '预览导出')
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
  for (const text of ['手工完工', '成品收仓', '品质检验', 'marker-end', 'text-anchor: middle']) assert(svg.includes(text))
  await expect(dialog).toBeHidden()
  await clickERPThemeOption(page, '暗色')
  await page.setViewportSize({ width: 1024, height: 800 })
  await expectGrid(2)
  await page.setViewportSize({ width: 390, height: 844 })
  await expectGrid(1)
  await start.click()
  await expect(start).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await clickERPThemeOption(page, '浅色')
  await page.reload()
  await expectGrid(3)
  await expect(start).toHaveAttribute('aria-pressed', 'false')
}
