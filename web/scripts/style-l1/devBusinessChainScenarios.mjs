import { readFile, writeFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { verifyReadingDivider } from './splitDividerAssertions.mjs'
import { assertBusinessMermaidGraph, assertHighlightedEdge, readEdgeLabelPaint } from './mermaidGraphAssertions.mjs'
import { DEV_FLOW_STATE_CATALOG as graphCatalog } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { assertFulfillmentChainClickTargets, assertFulfillmentChainGeometry, assertFulfillmentViewer, assertFulfillmentDetailGeometry, openFulfillmentExceptionDirectory } from './fulfillmentChainAssertions.mjs'
import { assertInactivePrintStylesDoNotHideApp } from './styleIsolationAssertions.mjs'

export function createDevBusinessChainScenarios({ assert, assertNoHorizontalOverflow, outputDir, path, observatoryPath, startNoWriteAudit }) {
  const verifyDiagram = async (page, diagrams) => {
    for (const graph of await diagrams.all()) await assertBusinessMermaidGraph(graph)
    const diagram = diagrams.first()
    const before = page.url()
    const node = diagram.locator('[data-graph-node][role="button"]').first()
    await node.focus()
    await node.press('Enter')
    await expect(node).toHaveAttribute('aria-pressed', 'true')
    assert.equal(new URL(page.url()).searchParams.get('view'), new URL(before).searchParams.get('view'), '节点点选不跳页')
    assert.equal(await diagram.locator('[data-diagram-fullscreen-action="open"]').count(), 1)
    await assertNoHorizontalOverflow(page, 'Mermaid 业务图')
  }
  const verifySelectionRecovery = async (page) => {
      for (const [view, id, key, detail, placeholder] of [
        ['states', 'dev-flow-state-select', 'flow', '[data-selected-flow]', '选择状态对象'],
        ['processes', 'dev-flow-process-select', 'process', '.erp-dev-flow-process-definition', '选择流程定义'],
        ['facts', 'dev-flow-fact-select', 'fact', '[data-selected-fact]', '选择事实定义'],
      ]) {
        await page.goto(new URL(`/__dev/status-flows?view=${view}`, page.url()).href)
        const control = page.locator(`#${id}`)
        const menu = page.getByRole('dialog', { name: placeholder, exact: true })
        if (view === 'facts') {
          await page.getByRole('table', { name: '业务事实目录', exact: true }).locator('tr[data-row-action]').first().click()
          await expect(page.locator(detail)).toBeVisible()
        }
        await control.click()
        await menu.getByRole('button', { name: '清空选择', exact: true }).click()
        await expect(menu).toBeHidden()
        await expect(control).toHaveText(placeholder)
        assert.equal(new URL(page.url()).searchParams.get(key), '')
        assert.equal(await page.locator(detail).count(), 0)
        await page.reload()
        await expect(control).toHaveText(placeholder)
        await control.click()
        await menu.locator('.erp-choice-popover__options button').first().click()
        await expect(menu).toBeHidden()
        await expect(control).not.toHaveText(placeholder)
        assert.notEqual(new URL(page.url()).searchParams.get(key), '')
      }
  }
  const workflowReads = new WeakMap()
  const writeRequestsByPage = new WeakMap()
  return [
    {
      name: 'dev-mermaid-print-readability',
      path: '/__dev/status-flows?view=chain&chain=all',
      viewport: { width: 1920, height: 1080 },
      beforeNavigate: (page) => page.addInitScript(() => { window.__flowPrintCount = 0; window.print = () => { window.__flowPrintCount += 1 } }),
      verify: async (page) => {
        const overview = page.locator('[data-fulfillment-chain]')
        await overview.locator('[data-chain-stage]').first().waitFor()
        await overview.getByRole('button', { name: '放大订单履约总图', exact: true }).click()
        const zoom = overview.locator('[data-diagram-zoom-label]')
        await expect(zoom).not.toHaveText('100%')
        const readingZoom = await zoom.innerText()
        await page.getByRole('button', { name: '导出', exact: true }).hover()
        await page.getByRole('menuitem', { name: '当前视图 · 打印 / 保存 PDF' }).click()
        await page.waitForFunction(() => window.__flowPrintCount === 1)
        await page.emulateMedia({ media: 'print' })
        await writeFile(path.join(outputDir, 'print-geometry.json'), JSON.stringify(await page.locator('[data-fulfillment-chain]').evaluate((root) => ({
          svg: root.querySelector('svg').getBoundingClientRect().toJSON(),
          nodes: [...root.querySelectorAll('[data-chain-stage]')].map((node) => ({ key: node.dataset.chainStage, box: node.getBoundingClientRect().toJSON() })),
          edges: [...root.querySelectorAll('[data-chain-wire]')].map((node) => ({ from: node.dataset.wireFrom, to: node.dataset.wireTo, d: node.getAttribute('d') })),
        })), null, 2))
        try { await assertFulfillmentChainGeometry(page.locator('[data-fulfillment-chain]')) }
        finally { await page.pdf({ path: path.join(outputDir, 'order-print-readable.pdf'), preferCSSPageSize: true, printBackground: true }) }
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
        await page.emulateMedia({ media: 'screen' })
        await expect(zoom).toHaveText(readingZoom)
        await expect(page.locator('[data-flow-print-part]')).toHaveCount(0)
        await expect(page.locator('[data-chain-stage]')).toHaveCount(17)
      },
    },
    {
      name: 'dev-mermaid-state-rule-coverage',
      path: '/__dev/business-rules?view=states',
      viewport: { width: 1920, height: 1080 },
      verify: async (page) => {
        const { origin } = new URL(page.url())
        const verified = []
        for (const flow of graphCatalog.flows) {
          await page.goto(`${origin}/__dev/business-rules?view=states&flow=${encodeURIComponent(flow.key)}`)
          const reader = page.locator('[data-selected-flow]')
          await expect(reader).toHaveAttribute('data-selected-flow', flow.key)
          const graph = reader.locator('[data-business-flow]')
          await assertBusinessMermaidGraph(graph)
          if (flow.key === 'fact.purchase_receipt') {
            await expect(graph.locator('[data-mermaid-detailed="true"]')).toHaveCount(0)
            await graph.locator('[data-graph-node="POSTED"]').click()
            await expect(reader.locator('.erp-dev-flow-selected-state')).toContainText(/进入 1.*离开 1.*状态不变 1/u)
            await expect(reader.locator('[data-transition-key="POSTED->POSTED"]')).toContainText('继续入库')
            await reader.getByRole('button', { name: '恢复全部', exact: true }).click()
          }
          if (flow.kind === 'taxonomy' && !flow.lifecycleRules.length && !['fact.finance_credit_note', 'fact.finance_allocation'].includes(flow.key)) await expect(graph.locator('[data-graph-wire]')).toHaveCount(0)
          if (flow.key === 'workflow.business_projection') {
            await expect(graph.locator('[data-graph-wire]')).toHaveCount(0)
            await expect(graph.locator('g.cluster')).toHaveCount(6)
            const levels = await graph.locator('[data-graph-node]').evaluateAll((nodes) => new Set(nodes.map((n) => Math.round(n.getBoundingClientRect().top))).size)
            assert(levels > 1, '业务进度按主题分组，各状态不挤在同一行')
            await page.screenshot({ path: path.join(outputDir, 'state-progress-groups.png') })
          }
          if (flow.lifecycleRules.length) {
            for (const rule of flow.lifecycleRules) {
              const select = reader.getByRole('button', { name: /^主数据对象：/u })
              await select.press('ArrowDown')
              await expect(select).toHaveAttribute('aria-expanded', 'true')
              await page.getByRole('dialog', { name: '选择主数据对象' }).getByRole('button', { name: rule.label, exact: true }).click()
              await assertBusinessMermaidGraph(graph)
              await expect(reader.getByRole('checkbox', { name: '完整规则' })).toHaveCount(0)
              await expect(reader).toContainText(rule.blocked)
              await expect(reader).toContainText('启用、停用')
            }
          }
          if (flow.transitions.length || flow.actionRules.length) {
            await reader.getByRole('tab', { name: '状态对照', exact: true }).click()
          }
          for (const definition of [flow, ...flow.dimensions]) {
            const name = definition === flow ? '状态对照' : definition.label
            const definitions = reader.getByRole('table', { name, exact: true })
            await expect(definitions).toBeVisible()
            const actual = await definitions.locator('[data-state-meaning]').evaluateAll((rows) => rows.map((row) => ({
              label: row.cells[0].innerText,
              meaning: row.cells[row.cells.length - 2].innerText,
              key: row.cells[row.cells.length - 1].innerText,
              top: row.getBoundingClientRect().top,
              left: row.cells[row.cells.length - 2].getBoundingClientRect().left,
            })))
            assert.deepEqual(actual.map(({ label, meaning, key }) => [key, label, meaning]), definition.states.map(({ key, label, summary }) => [key, label, summary]), name)
            assert(actual.every(({ top, left }, i) => left === actual[0].left && (!i || top > actual[i - 1].top)), `${name}逐行对齐`)
            await assertNoHorizontalOverflow(page, name)
          }
          await assertNoHorizontalOverflow(page, flow.label)
          verified.push({ key: flow.key, nodes: await graph.locator('[data-graph-node]').count(), edges: await graph.locator('[data-graph-wire]').count(), meanings: flow.states.length, dimensions: flow.dimensions.length })
        }
        await writeFile(path.join(outputDir, 'mermaid-state-coverage.json'), JSON.stringify(verified, null, 2))
      },
    },
    {
      name: 'dev-mermaid-definition-coverage',
      path: '/__dev/business-rules?view=processes',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const { origin } = new URL(page.url())
        const verified = []
        for (const definition of graphCatalog.processDefinitions) {
          await page.goto(`${origin}/__dev/business-rules?view=processes&process=${encodeURIComponent(definition.key)}`)
          const graph = page.locator('.erp-dev-flow-process-definition [data-business-flow]')
          await assertBusinessMermaidGraph(graph)
          await assertNoHorizontalOverflow(page, definition.label)
          await expect(graph).toHaveAttribute('data-notation', 'bpmn')
          await expect(graph.locator('[data-graph-node][role="button"]')).toHaveCount(definition.nodes.length)
          await expect(graph.locator('[data-node-kind="start"]')).toHaveCount(1)
          await expect(graph.locator('[data-node-kind="end"]')).toHaveCount(definition.nodes.filter((node) => node.type === 'end').length)
          const branches = definition.nodes.filter((node) => definition.edges.filter((edge) => edge.from === node.key).length > 1)
          await expect(graph.locator('svg.erp-task-pool [data-gateway="exclusive"]')).toHaveCount(branches.length)
          await expect(graph.locator('path[data-graph-edge][marker-end]')).toHaveCount(definition.edges.length + branches.length + 1)
          if (definition.key === 'sales_order_acceptance/approval_pmc') {
            await expect(graph.locator('[data-graph-node="submit_sales_order"]')).toHaveAttribute('data-node-kind', 'service')
            await expect(graph.locator('[data-graph-node="order_approval"]')).toHaveAttribute('data-node-kind', 'user')
            await expect(graph.locator('[data-route="exception"] text')).toHaveText('驳回')
            await page.screenshot({ path: path.join(outputDir, 'bpmn-process-4k.png') })
          }
          verified.push({ process: definition.key })
        }
        for (const fact of graphCatalog.factDefinitions) {
          await page.goto(`${origin}/__dev/business-rules?view=facts&fact=${encodeURIComponent(fact.factKey)}`)
          const reader = page.locator('[data-selected-fact]')
          await expect(reader).toHaveAttribute('data-selected-fact', fact.factKey)
          await assertBusinessMermaidGraph(reader.locator('[data-business-flow]'))
          await expect(reader).toContainText(fact.correction)
          await expect(reader.locator('[data-line-kind="correction"]')).toContainText('过账后纠正 1')
          await assertNoHorizontalOverflow(page, fact.label)
          if (fact.factKey === 'fact.finance_credit_note') {
            const detailed = reader.locator('[data-mermaid-detailed="true"]')
            await expect(detailed.locator('[data-graph-node="source"] .label-container')).toHaveCSS('fill', 'rgb(233, 242, 250)')
            await expect(detailed.locator('[data-graph-node="fact"] .label-container')).toHaveCSS('fill', 'rgb(234, 245, 238)')
            await expect(detailed.locator('g.node.diagramBranch .label-container')).toHaveCSS('stroke-dasharray', '6px, 4px')
            await page.screenshot({ path: path.join(outputDir, 'mermaid-detailed-fact-4k.png') })
          }
          verified.push({ fact: fact.factKey })
        }
        await writeFile(path.join(outputDir, 'mermaid-definition-coverage.json'), JSON.stringify(verified, null, 2))
      },
    },
    {
      name: 'dev-mermaid-business-interaction',
      path: '/__dev/business-rules?view=states&flow=source.engineering_material_request',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writeRequestsByPage),
      verify: async (page) => {
        const materials = graphCatalog.flows.find((item) => item.key === 'source.engineering_material_request')
        const reader = page.locator('[data-selected-flow="source.engineering_material_request"]')
        const graph = reader.locator('[data-business-flow]')
        const table = reader.getByRole('table', { name: '状态转换条件', exact: true })
        const rows = reader.locator('[data-transition-key]')
        await assertBusinessMermaidGraph(graph)
        const detailed = graph.locator('[data-mermaid-detailed="true"]')
        await expect(detailed.locator('[data-graph-node="BOSS_APPROVED"] .nodeLabel p')).toHaveCSS('font-weight', '600')
        await expect(detailed.locator('g.edgeLabel p').filter({ hasText: '财务退回用料' })).toHaveCSS('border-top-width', '1px')
        await expect(rows).toHaveCount(4)
        await expect(page.getByRole('button', { name: '关联审批', exact: true })).toHaveCount(0)
        await expect(graph.locator('[data-graph-node="APPROVED"]')).toContainText('按供应商生成采购单')
        await expect(graph.locator('[data-graph-node="REJECTED"]')).toContainText('工程修改后重提')
        const legend = graph.locator('[aria-label="画布图例"]')
        await expect(graph.getByRole('button', { name: '隐藏图例', exact: true })).toHaveAttribute('aria-pressed', 'true')
        await expect(legend).toBeVisible()
        await expect(legend.locator('[data-line-kind][aria-pressed="true"]')).toHaveCount(0)
        await expect(graph.locator('[data-line-kind="exception"]')).toContainText('退回或异常 2')
        const notation = graph.getByRole('button', { name: '查看图形规范', exact: true })
        await expect(notation).toHaveText('UML 状态机（参考）')
        await expect(graph.locator('.erp-diagram-view-controls__heading')).toContainText('4 个状态 · 4 条转换')
        await notation.click()
        await expect(page.locator('.erp-diagram-notation:visible')).toContainText('UML')
        await notation.press('Escape')
        await expect(notation).toHaveAttribute('aria-expanded', 'false')
        const arrows = graph.locator('path[data-graph-wire][marker-end]')
        await expect(arrows).toHaveCount(4)
        const inspect = (edges) => edges.every((edge) => {
          const marker = edge.getAttribute('marker-end').match(/#([^)"']+)/u)?.[1]
          const head = edge.ownerSVGElement?.getElementById(marker)?.querySelector('path')
          return edge.style.strokeDasharray === 'none' && head?.style.fill === 'none' && !/z/iu.test(head.getAttribute('d'))
        })
        assert(await arrows.evaluateAll(inspect), '状态转换只画实线开放箭头')
        await expect(graph.locator('[data-line-kind="exception"] svg > path')).toHaveCSS('stroke-dasharray', 'none')
        await expect(graph.locator('[data-line-kind="exception"] svg g path')).toHaveAttribute('fill', 'none')
        await expect(graph.locator('[data-line-kind="main"]')).toContainText('常规转换 2')
        await expect(graph.locator('[data-line-kind]')).toHaveCount(2)
        await expect(graph.locator('.erp-connections__other')).toHaveCount(0)
        await graph.locator('[data-line-kind="exception"]').click()
        await expect(graph.locator('path[data-graph-wire][data-connection-focus="lit"]')).toHaveCount(2)
        await graph.getByRole('button', { name: '清除', exact: true }).click()
        await graph.getByRole('button', { name: '隐藏图例', exact: true }).click()
        await expect(legend).toBeHidden()
        await expect(graph.getByRole('button', { name: '显示图例', exact: true })).toHaveAttribute('aria-pressed', 'false')
        await expect(reader).toContainText('库存与在途不自动抵扣')
        const help = reader.getByRole('button', { name: '查看工程用料审批说明', exact: true })
        await help.click()
        await expect(page.getByText(/老板、财务两级审核后按厂商/)).toBeVisible()
        await help.press('Escape')
        await expect(help).toHaveAttribute('aria-expanded', 'false')
        const codes = table.locator('code')
        const showCodes = reader.getByRole('checkbox', { name: '显示权限码' })
        await expect(codes.first()).toBeHidden()
        await showCodes.check()
        await expect(codes.first()).toBeVisible()
        await expect(codes).toHaveText(materials.transitions.flatMap((item) => item.permission))
        await showCodes.uncheck()
        await expect(codes.first()).toBeHidden()
        const headers = table.getByRole('columnheader')
        const grip = reader.getByRole('slider', { name: '调整表格宽度', exact: true })
        await expect(headers).toHaveText(['动作与去向', '前置条件与办理权限'])
        await expect(rows.first()).toContainText('待老板审核')
        await expect(rows.first()).toContainText('待财务审核')
        await expect(rows.last()).toContainText('财务填写退回原因')
        await expect(rows.last()).toContainText('审核批准工程采购')
        await grip.press('End')
        await expect(headers).toHaveText(['起始状态', '动作', '目标状态', '前置条件', '办理权限'])
        await expect(graph.locator('.erp-markdown-mermaid')).toHaveAttribute('data-mermaid-direction', 'TB')
        await grip.press('Enter')
        await expect(headers).toHaveText(['动作与去向', '前置条件与办理权限'])
        await expect(graph.locator('.erp-markdown-mermaid')).toHaveAttribute('data-mermaid-direction', 'LR')
        await assertBusinessMermaidGraph(graph)
        const geometry = await reader.evaluate((element) => {
          const bounds = (selector) => element.querySelector(selector).getBoundingClientRect().toJSON()
          const section = element.querySelector('.erp-dev-flow-state-rule')
          const style = getComputedStyle(section)
          const box = section.getBoundingClientRect()
          return {
            reader: element.getBoundingClientRect().toJSON(),
            section: box.toJSON(),
            contentLeft: box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
            contentRight: box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
            graph: bounds('.erp-markdown-mermaid'),
            drawing: bounds('.erp-markdown-mermaid__canvas > svg'),
            table: bounds('table'),
          }
        })
        assert(Math.abs(geometry.section.width - geometry.reader.width) <= 2, '状态规则区占满阅读栏')
        assert(Math.abs(geometry.graph.left - geometry.contentLeft) <= 2, '图对齐正文左缘')
        assert(Math.abs(geometry.table.right - geometry.contentRight) <= 2, '表对齐正文右缘')
        assert(geometry.graph.right < geometry.table.left && geometry.table.top < geometry.graph.bottom,
          '状态图和条件表首屏并排，不允许在图下重复铺表')
        assert(geometry.drawing.width > 700, '图内主路径和两条退回边有足够空间')
        assert(geometry.table.bottom < 1080, '首屏显示全部四条转换')
        await verifyReadingDivider(page, '调整表格宽度', { right: true })
        await reader.getByRole('button', { name: '收起表格' }).click()
        await expect(table).toBeHidden()
        await expect.poll(() => graph.evaluate((el) => el.clientWidth)).toBeGreaterThan(geometry.graph.width)
        await page.reload()
        await expect(reader.getByRole('button', { name: '展开表格' })).toBeVisible()
        await expect(table).toBeHidden()
        await reader.getByRole('button', { name: '展开表格' }).click()
        await expect(table).toBeVisible()
        await assertBusinessMermaidGraph(graph)
        await writeFile(path.join(outputDir, 'business-rules-geometry-1920.json'), JSON.stringify(geometry, null, 2))
        await page.screenshot({ path: path.join(outputDir, 'business-rules-engineering-unfiltered-4k.png') })

        const control = page.locator('#dev-flow-state-select')
        const popup = page.getByRole('dialog', { name: /^选择(状态对象|流程定义|事实定义)$/u })
        const options = popup.locator('.erp-choice-popover__options button')
        const search = popup.getByRole('searchbox', { name: '搜索对象名称或技术键', exact: true })
        await control.click()
        await expect(options).toHaveCount(graphCatalog.flows.length)
        assert.deepEqual((await options.allTextContents()).sort(), graphCatalog.flows.map(({ label }) => label).sort())
        await expect(popup.locator('.erp-choice-popover__options legend')).toHaveCount(10)
        await expect(search).toBeFocused()
        await search.fill('source.SALES_ORDER')
        await expect(options).toHaveText(['销售订单', '销售订单余量改期'])
        await search.fill('余量改期')
        await expect(options).toHaveText(['销售订单余量改期'])
        await expect(reader).toBeVisible()
        await popup.getByRole('button', { name: '协同任务', exact: true }).click()
        await expect(popup).toContainText('没有匹配的定义')
        await expect(reader).toBeVisible()
        await expect(popup.getByRole('status', { name: '候选结果' })).toContainText('当前：工程用料审批')
        await popup.getByRole('button', { name: '清除条件', exact: true }).click()
        await expect(options).toHaveCount(graphCatalog.flows.length)
        await search.fill('主数据')
        await expect(options.first()).toHaveText('主数据启停规则')
        await search.press('Escape')
        await expect(popup).toHaveCount(0)
        await expect(control).toBeFocused()
        await expect(reader).toBeVisible()

        const node = graph.locator('[data-graph-node]').nth(1)
        const key = await node.getAttribute('data-graph-node')
        await node.focus()
        await node.press('Enter')
        await expect(node).toHaveAttribute('aria-pressed', 'true')
        assert.equal(new URL(page.url()).searchParams.get('state'), key)
        await expect(rows).toHaveCount(3)
        await page.reload()
        await expect(graph.locator(`[data-graph-node="${key}"]`)).toHaveAttribute('aria-pressed', 'true')
        await page.screenshot({ path: path.join(outputDir, 'business-rules-engineering-detailed-selected-4k.png') })
        const diagram = graph.locator('.erp-markdown-mermaid')
        const inspection = diagram.getByRole('status', { name: '图形说明' })
        const canvasLayout = () => diagram.locator('.erp-markdown-mermaid__viewport').evaluate((element) =>
          [element.offsetLeft, element.offsetTop, element.offsetWidth, element.offsetHeight]
        )
        const readingLayout = () => diagram.evaluate((element) => {
          const bounds = (selector) => element.querySelector(selector).getBoundingClientRect()
          const toolbar = bounds('.erp-markdown-mermaid__toolbar')
          const viewport = bounds('.erp-markdown-mermaid__viewport')
          const note = bounds('.erp-markdown-mermaid__inline-inspection')
          return { toolbarGap: viewport.top - toolbar.bottom, noteGap: note.top - viewport.bottom, noteHeight: note.height }
        })
        await expect(inspection).toHaveText('')
        const idle = await readingLayout()
        assert(idle.toolbarGap <= 12 && idle.noteHeight === 0, '工具栏下紧接画布，空说明不占高度')
        const initialLayout = await canvasLayout()
        const edge = graph.locator('.edgeLabel[data-graph-edge]').first()
        const originalPaint = await readEdgeLabelPaint(edge)
        await edge.focus()
        await expect(inspection).toContainText('查看条件：老板批准用料')
        await expect(inspection).toContainText('当前样品和材料与提交资料一致')
        const reading = await readingLayout()
        assert(reading.noteGap >= 0 && reading.noteHeight > 0 && reading.toolbarGap === idle.toolbarGap, '画布下显示条件，工具栏间距不变')
        await expect(page.locator('.ant-popover').filter({ hasText: '当前样品和材料与提交资料一致' })).toHaveCount(0)
        assert.deepEqual(await canvasLayout(), initialLayout)
        await edge.press('Escape')
        await expect(edge).toBeFocused()
        await expect(inspection).toHaveText('')
        assert.equal((await readingLayout()).noteHeight, 0)
        assert.deepEqual(await canvasLayout(), initialLayout)
        await edge.hover()
        await expect(inspection).toContainText('当前样品和材料与提交资料一致')
        await edge.press('Enter')
        await expect(edge).toHaveAttribute('aria-pressed', 'true')
        await expect(rows).toHaveCount(1)
        await assertHighlightedEdge(edge, originalPaint)
        await expect(edge.locator('+ .erp-mermaid-interaction .erp-mermaid-focus-mark')).toBeVisible()
        assert.equal(new URL(page.url()).searchParams.get('transition'), 'SUBMITTED->BOSS_APPROVED')
        await edge.press('Enter')
        await expect(rows).toHaveCount(4)
        await edge.click()
        await expect(rows).toHaveCount(1)
        await assertHighlightedEdge(edge, originalPaint)
        await reader.getByRole('button', { name: '恢复全部', exact: true }).click()
        await expect(rows).toHaveCount(4)
        await expect.poll(() => readEdgeLabelPaint(edge)).toEqual(originalPaint)
        await reader.getByRole('tab', { name: '状态对照', exact: true }).click()
        const meanings = reader.getByRole('table', { name: '状态对照', exact: true })
        await expect(meanings).toBeVisible()
        const finance = meanings.locator('[data-state-meaning="BOSS_APPROVED"]')
        await expect(finance.getByRole('cell', { name: '待财务审核', exact: true })).toBeVisible()
        await finance.click()
        await expect(graph.locator('[data-graph-node="BOSS_APPROVED"]')).toHaveAttribute('aria-pressed', 'true')
        await expect(rows).toHaveCount(3)
        await expect(reader.locator('.erp-dev-flow-selected-state')).toContainText(/进入 1.*待财务审核.*离开 2/u)
        const meaning = materials.states.find(({ key }) => key === 'BOSS_APPROVED').summary
        assert.equal((await reader.innerText()).split(meaning).length - 1, 1, '对照表已说明的含义不再重复到选中区')
        await finance.click()
        await expect(rows).toHaveCount(4)
        await expect(reader.locator('[data-rule-disclosure="规则来源"], [data-source-reference]')).toHaveCount(0)
        await expect(reader).not.toContainText(/engineering_material_request(?:_repo)?\.go/u)
        await page.screenshot({ path: path.join(outputDir, 'state-lookup-4k.png') })
        await graph.locator('[data-diagram-layout-action]').click()
        await assertBusinessMermaidGraph(graph)
        await expect(inspection).toHaveText('')
        await graph.locator('[data-diagram-fullscreen-action="open"]').click()
        const fullscreen = graph.locator('[data-mermaid-fullscreen="true"]')
        await expect(fullscreen).toBeVisible()
        await notation.click()
        await expect(fullscreen.locator('.erp-diagram-notation:visible')).toContainText('UML')
        await notation.press('Escape')
        await expect(notation).toHaveAttribute('aria-expanded', 'false')
        await expect(fullscreen).toBeVisible()
        await graph.locator('[data-diagram-fullscreen-action="close"]').click()
        await expect(graph.locator('[data-diagram-fullscreen-action="open"]')).toBeFocused()
        const downloaded = page.waitForEvent('download')
        await graph.getByRole('button', { name: '导出 SVG', exact: true }).click()
        const exported = await readFile(await (await downloaded).path(), 'utf8')
        const exportedArrows = await page.evaluate((source) => {
          const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
          return [...doc.querySelectorAll('path[data-edge][marker-end]')].map((edge) => {
            const marker = edge.getAttribute('marker-end').match(/#([^)"']+)/u)?.[1]
            const head = doc.getElementById(marker)?.querySelector('path')
            return [edge.style.strokeDasharray, head?.style.fill]
          })
        }, exported)
        assert.deepEqual(exportedArrows, Array.from({ length: 4 }, () => ['none', 'none']))
        assert((await downloaded).suggestedFilename().endsWith('.svg'), '状态转换图保留 SVG 导出')
        await page.screenshot({ path: path.join(outputDir, 'mermaid-state-rules-4k.png') })

        await page.setViewportSize({ width: 390, height: 844 })
        await expect(grip).toBeHidden()
        await expect(graph).toBeVisible()
        await expect(meanings).toBeHidden()
        await reader.getByRole('button', { name: '查看表格' }).click()
        await expect(meanings).toBeVisible()
        await expect(graph).toBeHidden()
        await finance.click()
        await reader.getByRole('button', { name: '查看图形' }).click()
        await expect(graph.locator('[data-graph-node="BOSS_APPROVED"]')).toHaveAttribute('aria-pressed', 'true')
        await assertNoHorizontalOverflow(page, '状态流转窄屏')
        assert((await readingLayout()).toolbarGap <= 12, '窄屏工具栏换行后同样紧接画布')
        await control.click()
        await expect(search).toBeVisible()
        await assertNoHorizontalOverflow(page, '对象搜索窄屏')
        await search.press('Escape')
        await page.setViewportSize({ width: 1920, height: 1080 })

        await control.click()
        await expect(search).toBeFocused()
        await search.fill('source.sales_order')
        await search.press('ArrowDown')
        await expect(options.first()).toBeFocused()
        await page.keyboard.press('Enter')
        const sales = page.locator('[data-selected-flow="source.sales_order"]')
        await sales.locator('[data-graph-node="active"]').click()
        const salesUrl = page.url()
        const related = page.getByRole('button', { name: '关联审批', exact: true })
        const variants = graphCatalog.processDefinitions.filter(({ businessRefType }) => businessRefType === 'sales_order')
        for (const variant of variants) {
          await related.click()
          for (const { label } of variants) await expect(page.getByRole('menuitem', { name: label, exact: true })).toBeVisible()
          await page.getByRole('menuitem', { name: variant.label, exact: true }).click()
          const process = page.getByRole('region', { name: variant.label, exact: true }).filter({ has: page.locator('[data-business-flow]') })
          await expect(process.locator('[data-business-flow]')).toHaveAttribute('data-graph-status', 'rendered')
          await expect(process).toContainText('过账结果见所属领域的业务事实')
          await page.locator('#dev-flow-process-select').click()
          await expect(options).toHaveCount(7)
          const definitionsSearch = popup.getByRole('searchbox', { name: '搜索定义名称或技术键', exact: true })
          await definitionsSearch.fill(variant.key)
          await expect(options).toHaveCount(1)
          await expect(options.first()).toHaveText(variant.label)
          await definitionsSearch.press('Escape')
          await expect(process).toBeVisible()
          const definitionUrl = page.url()
          const processNode = process.locator('[data-graph-node][role="button"]').first()
          await processNode.click()
          await expect(processNode).toHaveAttribute('aria-pressed', 'true')
          const contracts = process.locator('.erp-dev-process-node-contracts')
          await expect(contracts).toBeVisible()
          const processViewer = process.locator('.erp-dev-visualization__figure')
          await processViewer.locator('[data-diagram-zoom-action="fit"]').click()
          await expect(processViewer.locator('[data-diagram-zoom-action="fit"]')).toHaveAttribute('aria-pressed', 'true')
          const processUrl = page.url()
          const stateRules = page.getByRole('button', { name: '查看状态规则', exact: true })
          await stateRules.click()
          await expect(sales).toBeVisible()
          await page.goBack()
          await expect.poll(() => page.url()).toBe(processUrl)
          await expect(processNode).toHaveAttribute('aria-pressed', 'true')
          const restored = contracts.getByRole('table', { name: '审批流程节点合同', exact: true })
          await expect(restored.locator('tr[aria-current="true"]')).toBeVisible()
          await expect(processViewer.locator('[data-diagram-zoom-action="fit"]')).toHaveAttribute('aria-pressed', 'true')
          await expect(stateRules).toBeFocused()
          await page.goBack()
          await expect.poll(() => page.url()).toBe(definitionUrl)
          await expect(processNode).toHaveAttribute('aria-pressed', 'false')
          await page.goBack()
          await expect.poll(() => page.url()).toBe(salesUrl)
          await expect(sales.locator('[data-graph-node="active"]')).toHaveAttribute('aria-pressed', 'true')
          await expect(related).toBeFocused()
        }
        await related.click()
        await page.getByRole('menuitem', { name: variants[0].label, exact: true }).click()
        await expect(page.getByRole('heading', { name: variants[0].label, exact: true })).toBeVisible()
        await expect(page.locator('.erp-dev-flow-process-definition [data-business-flow]')).toHaveAttribute('data-graph-status', 'rendered')
        await page.screenshot({ path: path.join(outputDir, 'business-rules-approval-4k.png') })
        await page.goBack()
        await expect.poll(() => page.url()).toBe(salesUrl)
        await expect(sales.locator('[data-graph-node="active"]')).toHaveAttribute('aria-pressed', 'true')
        await expect(related).toBeFocused()

        const filter = page.getByRole('button', { name: '关联筛选', exact: true })
        await expect(filter).toHaveCount(0)
        const scoped = new URL(salesUrl)
        scoped.searchParams.set('flow_object', 'fact.purchase_receipt')
        await page.goto(scoped.href)
        await expect(sales).toBeVisible()
        await expect(filter).toHaveCount(0)
        await expect(page.getByRole('button', { name: '移除状态对象筛选' })).toHaveText('采购入库')
        await control.click()
        await expect(options.getByText('采购入库', { exact: true })).toBeVisible()
        assert(await options.count() < graphCatalog.flows.length, '关联筛选按登记动作收窄候选')
        await search.press('Escape')
        await page.getByRole('button', { name: '移除状态对象筛选', exact: true }).click()
        await expect(sales).toBeVisible()
        await expect(page).toHaveURL(salesUrl)
        await expect(page.getByRole('region', { name: '当前规则范围' })).toHaveCount(0)

        await page.getByRole('tab', { name: '业务事实', exact: true }).click()
        const factDirectory = page.getByRole('table', { name: '业务事实目录', exact: true })
        await expect(factDirectory.locator('tr[data-row-action]')).toHaveCount(19)
        await page.locator('#dev-flow-fact-select').click()
        await expect(options).toHaveCount(19)
        await popup.getByRole('searchbox', { name: '搜索定义名称或技术键', exact: true }).fill('fact.purchase_receipt')
        const receipt = options.getByText('采购入库', { exact: true })
        await receipt.click()
        const fact = page.locator('[data-selected-fact="fact.purchase_receipt"]')
        await expect(fact.locator('[data-business-flow]')).toHaveAttribute('data-graph-status', 'rendered')
        await page.getByRole('button', { name: '查看状态规则', exact: true }).click()
        await expect(page.locator('[data-selected-flow="fact.purchase_receipt"]')).toBeVisible()
        await page.goBack()
        await expect(fact).toBeVisible()
        await page.goBack()
        await expect(factDirectory).toBeVisible()
        assert.deepEqual(writeRequestsByPage.get(page), [], '查图不写业务数据')
      },
    },
    {
    name: 'dev-business-chain-reading-and-export',
    path: observatoryPath,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      startNoWriteAudit(page, writeRequestsByPage)
      await page.addInitScript(() => { window.__flowPrintCount = 0; window.print = () => { window.__flowPrintCount += 1 } })
    },
    verify: async (page) => {
        await verifySelectionRecovery(page)
        await page.goto(new URL(observatoryPath, page.url()).href)
      await expect(page.getByRole('heading', { name: '建模工作台', level: 1, exact: true })).toBeVisible()
      const root = page.locator('[data-dev-flow-state-observatory]')
      const guide = page.locator('#task-fulfillment-guide')
      const views = guide.getByRole('tablist', { name: '流程视图', exact: true })
      const panel = page.getByRole('region', { name: '流程详情', exact: true })
      await expect(root).toBeVisible()
      await expect(page.locator('#dev-flow-task-search')).toHaveCount(0)
      await assertInactivePrintStylesDoNotHideApp(page)
      await assertFulfillmentChainGeometry(guide.locator('[data-fulfillment-chain]'))
      await page.screenshot({ path: path.join(outputDir, '订单全流程-4K.png'), fullPage: false })
      await assertFulfillmentChainClickTargets(guide.locator('[data-fulfillment-chain]'))
      await guide.getByRole('button', { name: '11 皮套检验', exact: true }).click()
      await expect(panel.locator('[data-stage-normal]')).toHaveAttribute('data-stage-normal', 'shell_quality')
      await verifyDiagram(page, panel.locator('.erp-dev-fulfillment-guide__subflow > [data-business-flow]'))
      await assertFulfillmentDetailGeometry(panel)
      await guide.locator('[data-stage-exception="cutting_quality"]').click()
      await panel.locator('[data-graph-status="rendered"]').first().waitFor()
      await panel.locator('[data-graph-node="original_rework"]').click()
      await panel.locator('[data-exception-plan="original_rework"] [data-graph-status="rendered"]').first().waitFor()
      await verifyDiagram(page, panel.locator('[data-business-flow]'))
      await assertFulfillmentChainGeometry(guide.locator('[data-fulfillment-chain]'))
      await assertFulfillmentDetailGeometry(panel)
      const related = panel.locator('[aria-label="关联业务链"]')
      await expect(related).toContainText('生产异常决策与执行')
      await expect(related.locator('a,button')).toHaveCount(0)
      await expect(panel.locator('[data-exception-plan="original_rework"]')).toBeVisible()
      await openFulfillmentExceptionDirectory(guide)
      await guide.getByRole('button', { name: /^异常类型：/u }).click()
      const types = page.getByRole('group', { name: '异常类型' })
      await expect(types.getByRole('button').filter({ hasNotText: '未指定类型' })).toHaveCount(6)
      await types.getByRole('button', { name: '裁片、皮套与成品不合格', exact: true }).click()
      await panel.locator('[data-graph-status="rendered"]').first().waitFor()
      await panel.locator('[data-graph-node="remake"]').click()
      await panel.locator('[data-exception-plan="remake"] [data-graph-status="rendered"]').first().waitFor()
      assert.equal(new URL(page.url()).searchParams.has('flow_exception_origin'), false)
      await panel.getByRole('button', { name: /^发生环节：/u }).click()
      const originOptions = page.getByRole('dialog', { name: '选择发生环节' })
      await originOptions.getByRole('button', { name: '皮套检验', exact: true }).click()
      await originOptions.waitFor({ state: 'hidden' })
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_decision') === 'remake'
        && url.searchParams.get('flow_exception_origin') === 'shell_quality')
      await panel.locator('[data-graph-status="rendered"]').first().waitFor()
      await panel.locator('[data-graph-node="end:original"]').click()
      await panel.locator('[data-selected-exception-node="end:original"]').waitFor()
      await assertFulfillmentDetailGeometry(panel)
      await expect(page.getByRole('button', { name: '搜索定义', exact: true })).toHaveCount(0)
      await expect(page.getByText('按单核对', { exact: true })).toHaveCount(0)
      const chainReadingURL = page.url()
      await page.getByRole('link', { name: '规则与事实', exact: true }).click()
      for (const [name, view] of [['审批流程', 'processes'], ['业务事实', 'facts'], ['状态流转', 'states']]) {
        await page.getByRole('tablist', { name: '规则与事实视图' }).getByRole('tab', { name, exact: true }).click()
        await expect(page).toHaveURL((url) => url.searchParams.get('view') === view)
        if (view === 'processes') await verifyDiagram(page, page.locator('.erp-dev-flow-process-definition [data-business-flow]'))
        if (view === 'states') await verifyDiagram(page, page.locator('[data-selected-flow] [data-business-flow]'))
      }
      await page.goto(chainReadingURL)
      await panel.locator('[data-exception-plan="remake"] [data-graph-status="rendered"]').first().waitFor()
      await page.getByRole('button', { name: '导出', exact: true }).hover()
      await page.getByRole('menuitem', { name: '当前视图 · 打印 / 保存 PDF' }).click()
      await page.waitForFunction(() => window.__flowPrintCount === 1)
      await page.emulateMedia({ media: 'print' })
      assert.equal(await root.getAttribute('data-flow-print-current'), 'true')
      assert.equal(await panel.locator('[data-graph-status="rendered"]').count(), await panel.locator('[data-business-flow]').count(), '打印保留当前范围的全部关系图')
      assert(await panel.locator('[data-graph-node]').evaluateAll((nodes) => nodes.length > 0 && nodes.every((node) => node.getBoundingClientRect().width > 0)), '打印必须保留 Mermaid 图节点')
      if (page.context().browser()?.browserType().name() === 'chromium') await page.pdf({ path: path.join(outputDir, 'exception-flow-current.pdf'), preferCSSPageSize: true, printBackground: true })
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
      await page.emulateMedia({ media: 'screen' })
      await views.getByRole('tab', { name: '订单全流程', exact: true }).click()
      await assertFulfillmentChainGeometry(guide.locator('[data-fulfillment-chain]'))
      const branchCount = await guide.locator('[data-stage-exception]').count()
      await page.getByRole('button', { name: '导出', exact: true }).hover()
      await page.getByRole('menuitem', { name: '当前视图 · 打印 / 保存 PDF' }).click()
      await page.waitForFunction(() => window.__flowPrintCount === 2)
      await page.emulateMedia({ media: 'print' })
      assert(branchCount > 0)
      assert.equal(await guide.locator('[data-stage-exception]:visible').count(), branchCount, '总图打印保留专项异常')
      for (const label of ['委外产品回货拒收', '生产超领材料']) {
        await expect(guide.getByRole('button', { name: label, exact: true })).toBeVisible()
      }
      await assertFulfillmentChainGeometry(guide.locator('[data-fulfillment-chain]'))
      if (page.context().browser()?.browserType().name() === 'chromium') await page.pdf({ path: path.join(outputDir, 'order-current-with-exceptions.pdf'), preferCSSPageSize: true, printBackground: true })
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
      await page.emulateMedia({ media: 'screen' })
      await page.getByRole('button', { name: '导出', exact: true }).hover()
      await page.getByRole('menuitem', { name: '客户校对稿…' }).click()
      const review = page.getByRole('dialog', { name: '客户校对稿' })
      await review.waitFor()
      await review.getByRole('button', { name: /取\s*消/u }).click()
      await review.waitFor({ state: 'hidden' })
      await assertNoHorizontalOverflow(page, 'flow-navigation-and-diagrams')
      await guide.getByRole('button', { name: '11 皮套检验', exact: true }).click()
      await verifyDiagram(page, panel.locator('[data-business-flow]'))
      await page.screenshot({ path: path.join(outputDir, 'business-chain-native-4k.png'), fullPage: true })
      await page.setViewportSize({ width: 1024, height: 768 })
      await verifyDiagram(page, panel.locator('[data-business-flow]'))
      await assertFulfillmentChainGeometry(guide.locator('[data-fulfillment-chain]'))
      await assertFulfillmentViewer(page, guide.locator('[data-fulfillment-chain]'))
      assert.deepEqual(writeRequestsByPage.get(page) || [], [], '结构观察不得发出业务写请求')
    },
  }, {
    name: 'dev-flow-state-invalid-links',
    path: '/__dev/status-flows?view=tracking&chain=all&task_id=21',
    viewport: { width: 1440, height: 900 },
    auth: 'admin',
    mockAdminRpc: true,
    beforeNavigate: async (page) => {
      const reads = []
      workflowReads.set(page, reads)
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.endsWith('/rpc/workflow')) reads.push(request.postDataJSON().method)
      })
    },
    verify: async (page) => {
      const original = new URL(page.url())
      for (const query of [null, 'view=tracking', 'view=runtime&task_id=21', 'view=workflow&task_id=21', 'view=chain&task_filter=pending', 'view=states&task_id=21']) {
        if (query) {
          original.search = query
          await page.goto(original.href)
        }
        await expect(page.getByText('无效或过期深链接，已按 fail closed 停止加载')).toBeVisible()
        await expect(page.getByPlaceholder('搜单号或任务')).toHaveCount(0)
        await expect(page.getByText('按单核对', { exact: true })).toHaveCount(0)
      }
      await page.getByRole('button', { name: '恢复到业务总图' }).click()
      await expect(page.locator('#task-fulfillment-guide')).toBeVisible()
      assert.deepEqual(workflowReads.get(page), [])
    },
  }]
}
