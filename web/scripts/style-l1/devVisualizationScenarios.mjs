import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { BUSINESS_CONNECTION_RULES_PATH, readBusinessConnectionRules } from '../../src/dev-workbench/config/devBusinessConnectionRules.mjs'
import { assertFitCenter, verifyDiagramInventory } from './diagramGeometryScenario.mjs'
import { assertCompleteDiagramTools } from './diagramViewControlsAssertions.mjs'
import { assertReadableOnBackground } from './colorAssertions.mjs'
import { clickERPThemeOption } from './themeAssertions.mjs'
import { createMermaidSvgExportScenario } from './mermaidSvgExportScenario.mjs'

async function verifyFormalDirectory(page, assert, assertNoHorizontalOverflow) {
  const directoryCount = 27
  const table = page.getByRole('table', { name: '正式控制台图形目录', exact: true })
  const questions = table.locator('th[scope="row"]')
  const rows = table.locator('tbody tr:has(th[scope="row"])')
  const toolbar = page.locator('.erp-dev-visualization__directory-toolbar')
  const count = toolbar.getByRole('status')
  const search = page.getByRole('searchbox', { name: '搜索正式图形', exact: true })
  const task = page.getByRole('button', { name: /^阅读任务：/u })
  const source = page.getByRole('link', { name: '规则源文档', exact: true })
  const viewTabs = page.getByRole('tablist', { name: '可视化内容', exact: true })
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
  await expect(questions.first()).toHaveText('整个 ERP 有哪些能力')
  await expect(count).toHaveText(`${directoryCount} 个查看目的`)
  await expect(toolbar.getByRole('link')).toHaveCount(0)
  await expect(table.locator('th[scope="rowgroup"]')).toHaveText([
    '业务结构8 项', '数据与架构7 项', '责任与治理4 项', '测试与执行7 项', '资源组织1 项',
  ])
  await expect(table.getByRole('link')).toHaveCount(directoryCount)
  await expect(table.locator('tr[data-row-action]')).toHaveCount(directoryCount)
  await expect(rows).toHaveCount(directoryCount)
  await expect(figureLink('采购链路图')).toHaveAttribute('href', '/__dev/flow-explorer?chain=purchase_to_inventory')
  await expect(figureLink('发布条件分支图')).toHaveAttribute('href', '/__dev/version-center/guide#dev-version-guide-conditions-title')
  await expect(figureLink('发布记录分布条')).toHaveAttribute('href', '/__dev/version-center?view=history')
  await expect(figureLink('恢复回执核对表')).toHaveAttribute('href', '/__dev/drill-recovery?view=drills')
  assert(await rows.evaluateAll((items) => items.every((row) =>
    row.cells[1].querySelectorAll('a[href="/__dev"], a[href^="/__dev/"]').length === 1 &&
    row.cells.length === 3 && row.matches('[tabindex="0"][aria-haspopup="dialog"]') && !row.querySelector('button')
  )), '图名保留真实地址，整行查阅规范')
  await expect(rows.locator('.erp-dev-visualization__form-label')).toHaveText([
    '结构化卡片式示意图 · 节点', '结构化卡片式示意图 · 分层',
  ])
  await expect(viewTabs.getByRole('tab')).toHaveText(['图形目录', '建模规范', '图例与交互'])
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
      action: first.cells[2].getBoundingClientRect(),
      identity: first.cells[2].querySelector('span').getBoundingClientRect(),
    }
  })
  assert(geometry.ratio > 0.30 && geometry.ratio < 0.32, '查看目的占约三成宽度')
  assert(geometry.header >= 33 && geometry.header <= 38, `表头约 35px，实测 ${geometry.header}`)
  assert(geometry.rows.every((height) => height >= 50 && height <= 56), `目录数据行高约 53px，实测 ${geometry.rows}`)
  assert(geometry.identity.width > 0 && geometry.identity.left >= geometry.action.left && geometry.identity.right <= geometry.action.right, '工具名称完整保留在查阅行内')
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
  const neighbors = figureLink('节点上下游关系图')
  await expect(neighbors).toHaveAttribute('href', '/__dev/flow-explorer?library=all&node=step%3Amaterial_request%3Acreates_source%3Agenerated_purchase_order')
  await neighbors.press('Enter')
  const node = page.getByRole('dialog', { name: '生成厂商采购单', exact: true })
  await expect(node.getByRole('group', { name: '输入、办理与结果' })).toBeVisible()
  const output = node.getByRole('region', { name: '输入、办理与结果', exact: true })
    .getByRole('button', { name: '按厂商生成的已批准采购单', exact: true })
  await expect(output).toBeVisible()
  await expect(output).toContainText(/按厂商生成的\s*已批准采购单/u)
  await page.goBack()
  await expect(search).toHaveValue('节点如何连接')
  await expect(neighbors).toBeFocused()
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
  const specification = table.getByTitle('查看规范 · ERD 实体关系图', { exact: true })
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
  await specification.getByRole('rowheader').click()
  await expect(dialog.getByRole('heading', { name: '依据与查证', exact: true })).toBeVisible()
  await expect(dialog).toContainText('外键及可空性来自 Ent 生成说明')
  await expect(dialog).toContainText('一对多和可选关联')
  await dialog.getByRole('link', { name: '数据库说明', exact: true }).click()
  await expect(page.getByRole('heading', { name: /数据库表数据字典/u })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(directoryUrl)
  await expect(specification).toBeFocused()

  const guide = page.locator('.erp-dev-visualization article')
  await viewTabs.getByRole('tab', { name: '图例与交互', exact: true }).click()
  const diagrams = await verifyNotation(page, assert, assertNoHorizontalOverflow)
  await viewTabs.getByRole('tab', { name: '图形目录', exact: true }).click()
  await expect(questions).toHaveText(['数据表如何关联'])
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
    await expect(page.getByRole('link', { name: '查看原文', exact: true })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(sourceUrl)
    await expect(link).toBeFocused()
    await expect(search).toHaveValue(label)
    const trigger = table.getByTitle(`查看规范 · ${label}`, { exact: true })
    await trigger.press('Enter')
    const figureSpecification = page.getByRole('dialog', { name: new RegExp(label, 'u') })
    await expect(figureSpecification.getByRole('heading', { name: '依据与查证', exact: true })).toBeVisible()
    const original = figureSpecification.getByRole('link', { name: '查看正式原文', exact: true })
    await expect(original).toHaveAttribute('href', new RegExp(`^/__dev/docs[?]path=.+#${anchor}$`, 'u'))
    await original.click()
    await expect(page).toHaveURL((url) => url.pathname === '/__dev/docs' && url.hash === `#${anchor}`)
    await page.goBack()
    await expect(trigger).toBeFocused()
    await expect(search).toHaveValue(label)
  }

  await search.fill('Card-based Diagram')
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === 'Card-based Diagram')
  await selectedTask('业务结构')
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === 'Card-based Diagram' && url.searchParams.get('task') === '业务结构')
  await expect(questions).toHaveText(['采购入库有哪些办理入口'])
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

export function createDevVisualizationScenarios({ assert, assertNoHorizontalOverflow, outputDir }) {
  return [{
    name: 'dev-specialist-diagram-legends',
    path: '/__dev/integration?view=architecture&architecture=entities&chain=purchase_to_inventory',
    viewport: { width: 1440, height: 900 },
    verify: async (page) => {
      const url = new URL(page.url())
      for (const [kind, caption] of [['entities', 'PK'], ['sequence', '返回消息'], ['lineage', '引用']]) {
        url.searchParams.set('architecture', kind)
        if (kind !== 'entities') await page.goto(url.href)
        const chart = page.locator(`[data-integration-diagram="${kind}"]`)
        await expect(chart.locator('.erp-integration-diagram__legend')).toContainText(caption)
        await expect(chart.locator('.erp-connections__legend')).toHaveCount(0)
        await chart.getByRole('button', { name: '隐藏图例' }).press('Enter')
        await expect(chart.locator('.erp-integration-diagram__legend')).toBeHidden()
        await chart.getByRole('button', { name: '显示图例' }).press('Enter')
        await expect(chart.locator('.erp-integration-diagram__legend')).toBeVisible()
      }
      await page.getByRole('tab', { name: '系统架构', exact: true }).click()
      const system = page.locator('[data-system-diagram="true"]')
      await expect(system.locator('.erp-integration-diagram__legend')).toBeVisible()
      await system.getByRole('button', { name: '隐藏图例' }).click()
      await expect(system.locator('.erp-integration-diagram__legend')).toBeHidden()
      await system.getByRole('button', { name: '显示图例' }).click()
      await expect(system.locator('.erp-integration-diagram__legend')).toBeVisible()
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
      await page.setViewportSize({ width: 560, height: 860 })
      await area.getByRole('button', { name: '隐藏图例' }).click()
      await expect(legend).toBeHidden()
      await expect(area.locator('[data-wire-selected]')).toHaveCount(1)
      await area.getByRole('button', { name: '显示图例' }).click()
      await expect(legend).toBeVisible()
      await expect(area.locator('[data-wire-selected]')).toHaveCount(1)
      await relations.first().press('ArrowRight')
      await expect(area.locator('button[data-overview-relation][data-connection-focus="lit"]')).toBeFocused()
      const chain = area.getByRole('button', { name: /^业务链路：/u })
      await chain.click()
      const choices = page.getByRole('dialog', { name: '选择业务链路' })
      const next = choices.locator('button[aria-pressed="false"]').first()
      const label = await next.innerText()
      await next.click()
      await expect(chain).toContainText(label)
      await expect(area.locator('[data-wire-selected]')).toHaveCount(0)
      await assertNoHorizontalOverflow(page, '业务交接图例')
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
      await expect(impact.locator('tr[aria-current="true"]')).toContainText('短信服务中断')
      await impact.getByRole('row').filter({ hasText: '正常访问' }).click()
      await expect(scenario('正常访问')).toHaveAttribute('aria-pressed', 'true')
      await scenario('加密隧道中断').click()
      await expect(scenarios.getByRole('button', { pressed: true })).toHaveText('加密隧道中断')
      await expect(edges.locator('text')).toContainText(['中断', '停止', '接入', '直连'])
      await expect(area.getByRole('heading', { name: '故障影响表' })).toBeVisible()
      await expect(area.locator('tbody tr')).toHaveCount(6)
      await area.getByText('路径表', { exact: true }).click()
      await expect(controls).toHaveCount(0)
      await expect(area.locator('table').first().locator('tbody tr')).toHaveCount(10)
      await expectLocalActions()
      await page.goBack()
      await expect(edges).toHaveCount(10)
      await expect(scenario('加密隧道中断')).toHaveAttribute('aria-pressed', 'true')
      await page.goForward()
      await expect(area.locator('table')).toHaveCount(2)
      await tab('存储架构').click()
      await expect(edges).toHaveCount(8)
      await expectLocalActions()
      await page.setViewportSize({ width: 1024, height: 900 })
      await expect(area.locator('.erp-workbench-object__name')).toHaveText('附件存储')
      assert((await operations.boundingBox()).height <= 110, '存储摘要换行时详情按钮仍与节点同排')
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
      await tab('安全边界').click()
      await area.getByText('拒绝', { exact: true }).last().click()
      await expect(area.getByText(/拒绝，终止请求/u)).toBeVisible()
      await expectLocalActions()
      await tab('备份与容灾').click()
      await area.getByText('回执齐全', { exact: true }).click()
      await expect(area.locator('td').getByText('通过', { exact: true })).toHaveCount(3)
      await expectLocalActions()
      await tab('总览').click()
      await expect(edges).toHaveCount(7)
      await expectLocalActions()
      await area.locator('[data-station="data"]').click()
      await expect(area.locator('.erp-workbench-object__name')).toHaveText('数据与附件')
      await expectLocalActions()
      await expect(page.getByRole('button', { name: /^返回/u })).toHaveCount(0)
      await expect(page.getByRole('link', { name: /^返回/u })).toHaveCount(0)
      await assertNoHorizontalOverflow(page)
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(area.locator('table')).toHaveCount(2)
      await scenario('附件存储中断').click()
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
  const mapped = completeLegend.locator('.erp-chain-symbol-groups section').filter({ hasText: 'BPMN 对照' })
  await expect(mapped.locator('[data-notation-mark]')).toHaveCount(7)
  await expect(completeLegend.locator('[data-type="result"][data-end-sample] svg[data-icon="end"]')).toHaveCount(1)
  const business = completeLegend.locator('.erp-chain-symbol-groups section').filter({ hasText: 'ERP 专用标记' })
  await expect(business.locator('[data-type]')).toHaveCount(4)
  await expect(business.locator('[data-notation-mark]')).toHaveCount(0)
  await expect(completeLegend.locator('[data-legend-domain]')).toHaveCount(8)
  await expect(completeLegend.locator('[data-type]:not([data-end-sample])')).toHaveCount(9)
  const visual = await completeLegend.evaluate((legend) => {
    const icon = (element) => element.querySelector('[data-node-type-icon] svg')?.getAttribute('data-icon')
    const systemFace = (element) => element.querySelector('.erp-chain-design__system-face')
    const cutCorners = (face) => {
      const path = face?.getAttribute('d')
      return path ? (path.match(/ L /gu)?.length || 0) + Number(path.endsWith(' Z')) : 0
    }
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
        cutCorners: cutCorners(systemFace(swatch)),
      }]
    })
    return { types, outlines }
  })
  assert(visual.types.every((type) => type.icon && type.label), '每种类型保留图标和中文说明')
  assert.equal(new Set(visual.types.map((type) => type.icon)).size, 9, '不同类型使用可区分的图标')
  const expectedOutlines = [
    { outline: 'rectangular', types: ['task', 'document', 'master', 'group', 'result', 'rule'], radius: '1px', border: 'solid', cutCorners: 0 },
    { outline: 'rounded', types: ['business_action'], radius: '12.5% / 25%', border: 'solid', cutCorners: 0 },
    { outline: 'double', types: ['record'], radius: '1px', border: 'double', cutCorners: 0 },
    { outline: 'shallow-cut', types: ['system'], radius: '4px', border: 'none', cutCorners: 4 },
  ]
  const byType = Object.fromEntries(expectedOutlines.flatMap(({ types, ...sample }) =>
    types.map((type) => [type, { ...sample, swatch: sample.outline }])))
  assert.deepEqual(Object.fromEntries(visual.outlines), byType, '完整图例的四种实际样框对应正确的节点类型')
  await expect(completeLegend.locator('[data-node-outline="capsule"]')).toHaveCSS('border-radius', '999px')
  const terminal = completeLegend.locator('[data-terminal-record]')
  await expect(terminal).toHaveCSS('border-style', 'double')
  await expect(terminal.locator('svg > circle')).toHaveCount(2)
  const centered = await terminal.evaluate((frame) => {
    const box = frame.getBoundingClientRect()
    const border = parseFloat(getComputedStyle(frame).borderTopWidth)
    return [...frame.querySelectorAll('circle')].every((circle) => {
      const { x, y, width, height } = circle.getBoundingClientRect()
      const stroke = getComputedStyle(circle).stroke === 'none' ? 0 : parseFloat(getComputedStyle(circle).strokeWidth)
      return width > 0 && width === height && height + stroke <= box.height - 2 * (border + 2) &&
        Math.abs(x + width / 2 - box.x - box.width / 2) < 0.1 &&
        Math.abs(y + height / 2 - box.y - box.height / 2) < 0.1
    })
  })
  assert(centered, '终止记录的圆环和圆心均居中，描边与内框至少留出 2px')
  await expect(completeLegend.locator('[data-line-kind]')).toHaveCount(0)
  await expect(completeLegend).not.toContainText(/附加标记|业务关系|连线条件|同号圆标/u)
}

async function chooseLegend(page, name) {
  const option = page.getByRole('radio', { name, exact: true })
  await option.locator('..').click()
  await expect(option).toBeChecked()
}

async function verifyOutcomeColors(gallery, assert, process = true) {
  const expected = {
    sequence: ['text-muted'],
    branch: ['visual-success-text', 'visual-danger-text'],
    parallel: ['text-muted', 'text-muted'],
    join: ['text-muted', 'text-muted'],
    loop: ['visual-success-text', 'warning-text', 'visual-success-text'],
    'exception-return': ['visual-success-text', 'visual-danger-text'],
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
  await expect(rules.getByRole('heading', { name: '数据血缘 · 3 类' })).toBeVisible()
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
  await expect(rules.getByRole('heading', { name: 'BPMN 流程片段 · 6 类' })).toBeVisible()
  await expect(rules.locator('dl[aria-label="BPMN 流程片段"] [data-notation="bpmn"]')).toHaveCount(6)
  await verifyOutcomeColors(rules, assert)
  const flows = rules.locator('[data-notation="bpmn"]')
  await expect(flows).toHaveCount(6)
  await expect(flows.locator('[data-gateway="exclusive"]')).toHaveCount(3)
  await expect(flows.locator('[data-gateway="parallel"]')).toHaveCount(2)
  for (const flow of await flows.all()) {
    const sequence = flow.locator('[data-wire] > path[marker-end]')
    for (const line of await sequence.all()) {
      await expect(line).toHaveCSS('stroke-dasharray', 'none')
    }
    await expect(flow.locator('marker path[fill="none"]')).toHaveCount(0)
  }
  const termination = rules.locator('[data-example="exception-return"] [data-wire="main"]').last()
  await expect(termination).toHaveAttribute('data-to', '原批终止')
  await expect(rules.locator('[data-endpoint="原批终止"] circle')).toHaveAttribute('stroke-width', '3')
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
      return end.x > start.x ? 'forward' : 'back'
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
    ['loop', true, ['forward', 'forward', 'back']], ['exception-return', true, ['forward', 'forward']],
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

async function verifyInteractions(page, assert, assertNoHorizontalOverflow) {
  await verifyNotation(page, assert, assertNoHorizontalOverflow)
  const modeling = page.getByRole('tab', { name: '建模规范', exact: true })
  await modeling.click()
  await expect(page.getByText('核对依据', { exact: true })).toBeVisible()
  await expect(page.getByRole('table', { name: '采购收货行决策' })).toHaveCount(0)
  for (const label of ['BPMN 流程图', '状态机', 'RBAC 权限', '数据关系与血缘', '事实与轨迹', 'DMN 决策表']) {
    const button = page.getByRole('button', { name: label, exact: true })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible()
  }
  await page.getByRole('link', { name: '查看决策规则' }).click()
  await expect(page.getByRole('tab', { name: '决策规则', selected: true })).toBeVisible()
  await page.goBack()
  await expect(modeling).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: '图例与交互', exact: true }).click()
  await chooseLegend(page, '链路标记')
  await verifyChainSymbols(page, assert)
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
    await expect(notation.getByRole('img')).toHaveCount(18)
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
    ['异常回接', '报废', '重新检验', '原批终止'],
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
    await expect(modal.locator('[data-diagram-zoom-action="fit-all"]')).toHaveAttribute('aria-pressed', 'true')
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
  const selected = await openRule('条件分支')
  await expect(selected.modal.locator('[data-wire][data-highlighted=true]')).toHaveAttribute('data-to', '拒收处置')
  const branchColors = await selected.modal.locator('[data-wire] > path[marker-end]').evaluateAll(
    (lines) => lines.map((line) => getComputedStyle(line).stroke)
  )
  await button(selected.modal, '导出 SVG').click()
  const branchPreview = page.getByRole('dialog', { name: '导出预览 · 条件分支' })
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
  await verifyArrowDirections(page)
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
  const items = directions.locator('.erp-direction__item')
  await expect(items).toHaveCount(5)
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
  await checkContrast()
  await round.click()
  await expect(round).toHaveAttribute('aria-expanded', 'true')
  await checkContrast()
  const detail = directions.locator('.erp-direction__detail')
  await expect(detail).toContainText('退回')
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
