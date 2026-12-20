import { writeFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { assertBusinessMermaidGraph } from './mermaidGraphAssertions.mjs'
import { DEV_FLOW_STATE_CATALOG as graphCatalog } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { assertFulfillmentChainClickTargets, assertFulfillmentChainGeometry, assertFulfillmentDetailGeometry, openFulfillmentExceptionDirectory } from './fulfillmentChainAssertions.mjs'
import { assertInactivePrintStylesDoNotHideApp } from './styleIsolationAssertions.mjs'

export function createDevBusinessChainScenarios({ assert, assertNoHorizontalOverflow, expectText, outputDir, path, observatoryPath, startNoWriteAudit }) {
  const verifyDiagram = async (page, diagrams) => {
    for (const graph of await diagrams.all()) await assertBusinessMermaidGraph(graph)
    const diagram = diagrams.first()
    const before = page.url()
    const node = diagram.locator('[data-graph-node]').first()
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
        const control = page.locator('.ant-select').filter({ has: page.locator(`#${id}`) })
        if (view === 'facts') {
          await page.getByRole('region', { name: '业务事实目录' }).getByRole('button', { name: /^查看.+规则$/u }).first().click()
          await expect(page.locator(detail)).toBeVisible()
        }
        await control.locator('.ant-select-clear').click()
        await expect(control.locator('.ant-select-selection-placeholder')).toHaveText(placeholder)
        assert.equal(new URL(page.url()).searchParams.get(key), '')
        assert.equal(await page.locator(detail).count(), 0)
        await page.reload()
        await expect(control.locator('.ant-select-selection-placeholder')).toHaveText(placeholder)
        await control.locator('.ant-select-selector').click()
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option').first().click()
        await page.locator('.ant-select-dropdown:visible').waitFor({ state: 'hidden' })
        await control.locator('.ant-select-selection-item').waitFor()
        assert.notEqual(new URL(page.url()).searchParams.get(key), '')
      }

  }
  const instanceFixtures = [
    { id: 21, task_status_key: 'ready', discovery: { stage_key: 'shell_quality' } },
    { id: 22, task_status_key: 'done', discovery: { stage_key: 'shell_quality' } },
    { id: 23, task_status_key: 'blocked', exception_id: 4, discovery: { stage_key: 'sewing_exception' } },
    { id: 24, task_status_key: 'ready', discovery: { stage_key: 'not_registered' } },
  ].map((item) => ({ version: 1, task_name: `模拟关联任务 ${item.id}`, task_group: item.exception_id ? 'production_exception' : 'quality', owner_role_key: 'quality', source_type: 'production_wip_batch', source_no: 'QA-DEMO-001', ...item }))
  const instanceReads = new WeakMap()
  const writeRequestsByPage = new WeakMap()
  return [
    {
      name: 'dev-mermaid-print-readability',
      path: '/__dev/status-flows?view=chain&chain=all',
      viewport: { width: 1920, height: 1080 },
      beforeNavigate: (page) => page.addInitScript(() => { window.__flowPrintCount = 0; window.print = () => { window.__flowPrintCount += 1 } }),
      verify: async (page) => {
        await page.locator('[data-fulfillment-chain] [data-chain-stage]').first().waitFor()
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
              const select = reader.getByRole('combobox', { name: '主数据对象', exact: true })
              await select.press('ArrowDown')
              await expect(select).toHaveAttribute('aria-expanded', 'true')
              await page.locator('.ant-select-dropdown:visible').getByText(rule.label, { exact: true }).click()
              await assertBusinessMermaidGraph(graph)
              await expect(reader).toContainText(rule.pathLabels.blocked)
              await reader.getByRole('checkbox', { name: '完整规则' }).check()
              await expect(reader).toContainText(rule.blocked)
              await reader.getByRole('checkbox', { name: '完整规则' }).uncheck()
              await expect(reader).toContainText('启用、停用')
            }
          }
          for (const definition of [flow, ...flow.dimensions]) {
            const name = definition === flow ? '状态对照' : definition.label
            const block = reader.locator(`[data-rule-disclosure="${name}"]`)
            await expect(block).not.toHaveAttribute('open')
            await block.locator('summary').click()
            const definitions = block.getByRole('table', { name, exact: true })
            await expect(definitions).toBeVisible()
            const actual = await definitions.locator('[data-state-meaning]').evaluateAll((rows) => rows.map((row) => ({
              label: row.cells[0].innerText, meaning: row.cells[row.cells.length - 2].innerText, key: row.cells[row.cells.length - 1].innerText,
              top: row.getBoundingClientRect().top, left: row.cells[row.cells.length - 2].getBoundingClientRect().left,
            })))
            assert.deepEqual(actual.map(({ label, meaning, key }) => [key, label, meaning]), definition.states.map(({ key, label, summary }) => [key, label, summary]), name)
            assert(actual.every(({ top, left }, i) => left === actual[0].left && (!i || top > actual[i - 1].top)), `${name}逐行对齐`)
            await assertNoHorizontalOverflow(page, name)
            await block.locator('summary').click()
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
          if (definition.key === 'sales_order_acceptance/approval_pmc') {
            const detailed = graph.locator('[data-mermaid-detailed="true"]')
            await expect(detailed.locator('.nodeLabel p').first()).toHaveCSS('font-weight', '600')
            await expect(detailed.locator('.erp-mermaid-node-caption').first()).toHaveCSS('font-size', '13px')
            await expect(detailed.locator('[data-graph-node="submit_sales_order"] .nodeLabel p > br')).toHaveCount(1)
            await expect(detailed.locator('g.edgeLabel p').first()).toHaveCSS('border-top-width', '1px')
            await page.screenshot({ path: path.join(outputDir, 'mermaid-detailed-process-4k.png') })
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
        await expect(graph.locator('[data-line-kind="exception"]')).toContainText('异常分支 2')
        await expect(graph.locator('[data-line-kind="main"]')).toContainText('主流程连接 2')
        await graph.locator('[data-line-kind="exception"]').click()
        await expect(graph.locator('path[data-graph-wire][data-connection-focus="lit"]')).toHaveCount(2)
        await graph.getByRole('button', { name: '清除', exact: true }).click()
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
        assert.deepEqual(await table.getByRole('columnheader').allTextContents(), ['起始状态', '动作', '目标状态', '前置条件', '办理权限'])
        const geometry = await reader.evaluate((element) => {
          const bounds = (selector) => element.querySelector(selector).getBoundingClientRect().toJSON()
          return { reader: element.getBoundingClientRect().toJSON(), graph: bounds('.erp-markdown-mermaid'), drawing: bounds('.erp-markdown-mermaid__canvas > svg'), table: bounds('table') }
        })
        assert(Math.abs(geometry.graph.width - geometry.table.width) <= 2, '转换图与规则表占满同一正文列')
        assert(geometry.graph.width >= geometry.reader.width - 2, '转换图使用正文全宽')
        assert(geometry.drawing.width > 700, '图内主路径和两条退回边有足够空间')
        assert(geometry.graph.bottom <= geometry.table.top && geometry.table.top < 1080, '1920px 首屏先见完整画布再见转换表')
        await writeFile(path.join(outputDir, 'business-rules-geometry-1920.json'), JSON.stringify(geometry, null, 2))
        await page.screenshot({ path: path.join(outputDir, 'business-rules-engineering-unfiltered-4k.png') })

        const input = page.getByRole('combobox', { name: '选择状态对象', exact: true })
        const control = page.locator('.ant-select').filter({ has: input }).locator('.ant-select-selector')
        const popup = page.locator('.erp-dev-flow-definition-select-popup:visible')
        const options = popup.locator('.ant-select-item-option')
        const search = popup.getByRole('searchbox', { name: '搜索对象名称或技术键', exact: true })
        await control.click()
        await expect(options).toHaveCount(graphCatalog.flows.length)
        assert.deepEqual((await options.allTextContents()).sort(), graphCatalog.flows.map(({ label }) => label).sort())
        await expect(popup.locator('.ant-select-item-group')).toHaveCount(10)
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
        await expect(input).toBeFocused()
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
        assert.equal(new URL(page.url()).searchParams.get('transition'), 'SUBMITTED->BOSS_APPROVED')
        await edge.press('Enter')
        await expect(rows).toHaveCount(4)
        await edge.click()
        await expect(rows).toHaveCount(1)
        await reader.getByRole('button', { name: '恢复全部', exact: true }).click()
        await expect(rows).toHaveCount(4)
        const meanings = reader.locator('[data-rule-disclosure="状态对照"]')
        await expect(meanings).not.toHaveAttribute('open')
        await meanings.locator('summary').click()
        const finance = meanings.getByRole('button', { name: '待财务审核', exact: true })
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
        await expect(graph.locator('[data-mermaid-fullscreen="true"]')).toBeVisible()
        await graph.locator('[data-diagram-fullscreen-action="close"]').click()
        await expect(graph.locator('[data-diagram-fullscreen-action="open"]')).toBeFocused()
        const downloaded = page.waitForEvent('download')
        await graph.getByRole('button', { name: '导出 SVG', exact: true }).click()
        assert((await downloaded).suggestedFilename().endsWith('.svg'), '状态转换图保留 SVG 导出')
        await page.screenshot({ path: path.join(outputDir, 'mermaid-state-rules-4k.png') })

        await page.setViewportSize({ width: 390, height: 844 })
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
        await expect(input).toBeFocused()
        await input.press('Enter')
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
          const processInput = page.getByRole('combobox', { name: '选择流程定义', exact: true })
          await page.locator('.ant-select').filter({ has: processInput }).locator('.ant-select-selector').click()
          await expect(options).toHaveCount(7)
          const definitionsSearch = popup.getByRole('searchbox', { name: '搜索定义名称或技术键', exact: true })
          await definitionsSearch.fill(variant.key)
          await expect(options).toHaveCount(1)
          await expect(options.first()).toHaveText(variant.label)
          await definitionsSearch.press('Escape')
          await expect(process).toBeVisible()
          const definitionUrl = page.url()
          const processNode = process.locator('[data-graph-node]').first()
          await processNode.click()
          await expect(processNode).toHaveAttribute('aria-pressed', 'true')
          const contracts = process.locator('[data-rule-disclosure="节点合同"]')
          await contracts.locator('summary').click()
          const processViewer = process.locator('.erp-markdown-mermaid')
          await processViewer.locator('[data-diagram-zoom-action="fit"]').click()
          await expect(processViewer).toHaveAttribute('data-mermaid-zoom-mode', 'fit-width')
          const processUrl = page.url()
          const stateRules = page.getByRole('button', { name: '查看状态规则', exact: true })
          await stateRules.click()
          await expect(sales).toBeVisible()
          await page.goBack()
          await expect.poll(() => page.url()).toBe(processUrl)
          await expect(processNode).toHaveAttribute('aria-pressed', 'true')
          await expect(contracts).toHaveAttribute('open')
          await expect(processViewer).toHaveAttribute('data-mermaid-zoom-mode', 'fit-width')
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
        const relationDialog = page.getByRole('dialog', { name: '关联筛选条件', exact: true })
        await filter.click()
        await relationDialog.getByRole('group', { name: '状态对象', exact: true }).getByRole('button', { name: /^采购入库\s*\d+$/u }).click()
        await expect(page).toHaveURL(/flow_object=fact\.purchase_receipt/u)
        await expect(sales).toBeVisible()
        await relationDialog.press('Escape')
        await control.click()
        await expect(options.getByText('采购入库', { exact: true })).toBeVisible()
        assert(await options.count() < graphCatalog.flows.length, '关联筛选按登记动作收窄候选')
        await search.press('Escape')
        await page.getByRole('button', { name: '移除状态对象筛选', exact: true }).click()
        await expect(sales).toBeVisible()

        await page.getByRole('tab', { name: '业务事实', exact: true }).click()
        const factDirectory = page.getByRole('table', { name: '业务事实目录', exact: true })
        await expect(factDirectory.getByRole('button', { name: /^查看.+规则$/u })).toHaveCount(19)
        const factInput = page.getByRole('combobox', { name: '选择事实定义', exact: true })
        await page.locator('.ant-select').filter({ has: factInput }).locator('.ant-select-selector').click()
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
      const panel = guide.locator('[aria-label="流程详情"]')
      await expect(root).toBeVisible()
      await expect(page.locator('#dev-flow-task-search')).toHaveCount(0)
      await assertInactivePrintStylesDoNotHideApp(page)
      await assertFulfillmentChainGeometry(guide.locator('[data-fulfillment-chain]'))
      await page.screenshot({ path: path.join(outputDir, '订单全流程-4K.png'), fullPage: false })
      await assertFulfillmentChainClickTargets(guide.locator('[data-fulfillment-chain]'))
      await guide.getByRole('button', { name: '11 皮套检验', exact: true }).click()
      await verifyDiagram(page, panel.locator('.erp-dev-fulfillment-guide__subflow > [data-business-flow]'))
      await assertFulfillmentDetailGeometry(panel)
      await guide.locator('[data-stage-exception="cutting_quality"]').click()
      await panel.locator('[data-graph-status="rendered"]').first().waitFor()
      await panel.locator('[data-graph-node="original_rework"]').click()
      await panel.locator('[data-exception-plan="original_rework"] [data-graph-status="rendered"]').first().waitFor()
      await verifyDiagram(page, panel.locator('[data-business-flow]'))
      await assertFulfillmentChainGeometry(guide.locator('[data-fulfillment-chain]'))
      await assertFulfillmentDetailGeometry(panel)
      const exploreException = panel.getByRole('link', { name: '在流程探索中查看链路', exact: true })
      await expect(exploreException).toHaveAttribute('href', '/__dev/flow-explorer?chain=production_exception')
      await exploreException.click()
      await expect(page.getByRole('button', { name: '流程范围：生产异常决策与执行' })).toBeVisible()
      await page.goBack()
      await expect(exploreException).toBeFocused()
      await expect(panel.locator('[data-exception-plan="original_rework"]')).toBeVisible()
      await openFulfillmentExceptionDirectory(guide)
      await guide.getByRole('combobox', { name: '异常类型', exact: true }).click()
      await expect(page.locator('.ant-select-dropdown:visible .ant-select-item-option')).toHaveCount(6)
      await page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: '裁片、皮套与成品不合格' }).click()
      await panel.locator('[data-graph-status="rendered"]').first().waitFor()
      await panel.locator('[data-graph-node="remake"]').click()
      await panel.locator('[data-exception-plan="remake"] [data-graph-status="rendered"]').first().waitFor()
      assert.equal(new URL(page.url()).searchParams.has('flow_exception_origin'), false)
      await panel.locator('.ant-select')
        .filter({ has: page.getByRole('combobox', { name: '发生环节', exact: true }) })
        .locator('.ant-select-selector').click()
      const originOptions = page.locator('.ant-select-dropdown:visible')
      await originOptions.getByRole('option', { name: '皮套检验', exact: true }).click()
      await originOptions.waitFor({ state: 'hidden' })
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_decision') === 'remake'
        && url.searchParams.get('flow_exception_origin') === 'shell_quality')
      await panel.locator('[data-graph-status="rendered"]').first().waitFor()
      await panel.locator('[data-graph-node="end:original"]').click()
      await panel.locator('[data-selected-exception-node="end:original"]').waitFor()
      await assertFulfillmentDetailGeometry(panel)
      await page.getByRole('button', { name: '搜索定义', exact: true }).click()
      const search = page.getByRole('dialog', { name: '搜索定义' })
      await search.waitFor()
      await search.locator('.ant-drawer-close').click()
      await search.waitFor({ state: 'hidden' })
      await page.getByRole('button', { name: '按单核对', exact: true }).click()
      await expect(page.getByPlaceholder('搜单号或任务')).toBeVisible()
      const taskSearch = page.locator('#dev-flow-task-search')
      const inputError = page.locator('#dev-flow-task-input-error')
      const taskFinder = page.locator('.erp-dev-flow-task-finder')
      for (const empty of ['', '   ']) {
        await taskSearch.fill(empty)
        await taskFinder.getByRole('button', { name: '搜索', exact: true }).click()
        await expect(inputError).toHaveText('请输入来源单号、任务名称或编号')
        await expect(taskSearch).toHaveAttribute('aria-invalid', 'true')
        await expect(taskSearch).toBeFocused()
        assert.equal(await taskFinder.locator('.ant-alert-error').count(), 0)
      }
      const inputBox = await taskSearch.boundingBox()
      const errorBox = await inputError.boundingBox()
      assert(errorBox.y >= inputBox.y + inputBox.height, '校验提示应位于输入框下方')
      await taskSearch.fill('来源单号')
      await expect(inputError).toHaveCount(0)
      assert.equal(await taskSearch.getAttribute('aria-invalid'), null)
      await page.goBack()
      await expect(taskSearch).toHaveCount(0)
      await panel.locator('[data-exception-plan="remake"] [data-graph-status="rendered"]').first().waitFor()
      const chainReadingURL = page.url()
      await page.getByRole('link', { name: '规则与事实', exact: true }).click()
      for (const [name, view] of [['审批流程', 'processes'], ['业务事实', 'facts'], ['状态流转', 'states']]) {
        await page.getByRole('tablist', { name: '规则与事实视图' }).getByRole('tab', { name, exact: true }).click()
        await expect(page).toHaveURL((url) => url.searchParams.get('view') === view)
        await expect(taskSearch).toHaveCount(0)
        if (view === 'processes') await verifyDiagram(page, page.locator('.erp-dev-flow-process-definition [data-business-flow]'))
        if (view === 'states') await verifyDiagram(page, page.locator('[data-selected-flow] [data-business-flow]'))
      }
      await page.goto(chainReadingURL)
      await page.getByRole('button', { name: '按单核对', exact: true }).click()
      await expect(taskSearch).toHaveValue('')
      await expect(inputError).toHaveCount(0)
      await taskSearch.fill('')
      await page.goBack()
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
      assert.deepEqual(writeRequestsByPage.get(page) || [], [], '结构观察不得发出业务写请求')
    },
  }, {
    name: 'dev-flow-state-observatory-instance',
    path: '/__dev/status-flows?view=tracking&chain=all&task_id=21',
    viewport: { width: 1440, height: 900 },
    auth: 'admin',
    mockAdminRpc: true,
    beforeNavigate: async (page) => {
      const reads = { denied: false, requests: [] }
      instanceReads.set(page, reads)
      await page.route('**/rpc/workflow', async (route) => {
        const rpc = route.request().postDataJSON()
        if (!['get_task', 'get_task_handling_chain'].includes(rpc.method)) return route.fallback()
        reads.requests.push(rpc)
        await route.fulfill({ json: { jsonrpc: '2.0', id: rpc.id, result: reads.denied ? { code: 1, message: '当前账号不能查看该任务链' } : { code: 0, data: rpc.method === 'get_task' ? { task: instanceFixtures.find((item) => item.id === rpc.params.task_id) } : { items: instanceFixtures, truncated: true } } } })
      })
    },
    verify: async (page) => {
      const instance = page.locator('[data-instance-task="21"]')
      await expect(instance).toBeVisible()
      await expect(instance.locator('[data-task-record]')).toHaveCount(4)
      const overview = instance.getByRole('list', { name: '已读取任务分布' })
      await expect(overview).toContainText('1 项受阻')
      await expect(overview).toContainText('生产加工 · 2')
      await expect(overview).not.toContainText('放行与发货')
      await expect(instance.getByText('环节待核对', { exact: true })).toBeVisible()
      assert((await instance.innerText()).includes('最多展示 100 项'))
      assert.equal(await instance.locator('time').count(), 0, '接口未提供事件时间，不画模拟时间')
      await instance.getByRole('button', { name: /待处理/ }).first().click()
      await expect(instance.locator('[data-task-record]')).toHaveCount(3)
      await expect(page.getByRole('tablist', { name: '流程探索视图' })).toHaveCount(0)
      const tabs = page.getByRole('tablist', { name: '关联信息类型' })
      await expect(tabs.getByRole('tab')).toHaveText(['流程轨迹', '关联任务', '协同记录'])
      await expect(page.getByRole('link', { name: '在 ERP 查看任务链' })).toHaveAttribute('href', '/task-link/21')
      const instanceReadingURL = page.url()
      await page.getByRole('link', { name: '规则与事实', exact: true }).click()
      await expect(page.getByRole('button', { name: /^返回 / })).toHaveCount(0)
      await page.goBack()
      await expect(page).toHaveURL(instanceReadingURL)
      await expect(instance).toBeVisible()
      await page.getByRole('link', { name: '建模工作台', exact: true }).click()
      await expect(page.getByRole('group', { name: '生产主线和条件分支' })).toBeVisible()
      await page.locator('.erp-scene__stage').filter({ hasText: '返工与复检' }).click()
      const sceneLocation = await page.evaluate(() => ({ url: location.href, index: history.state.idx }))
      await page.getByRole('link', { name: '按单核对', exact: true }).click()
      assert.equal(new URL(page.url()).searchParams.has('task_id'), false)
      await expect(tabs).toHaveCount(0)
      await page.getByRole('button', { name: '继续上次核对', exact: true }).click()
      await expect(instance.locator('[data-task-record]')).toHaveCount(3)
      assert.equal(new URL(page.url()).searchParams.get('task_filter'), 'pending')
      assert.equal(new URL(page.url()).searchParams.get('task_id'), '21')
      await expect(page.getByRole('button', { name: '返回 业务地图', exact: true })).toHaveCount(0)
      const strip = await tabs.elementHandle()
      const initialBox = await tabs.boundingBox()
      await page.getByRole('tab', { name: '协同记录', exact: true }).click()
      await expect(tabs.getByRole('tab', { selected: true })).toHaveText('协同记录')
      const nextBox = await tabs.boundingBox()
      assert(await strip.evaluate((node) => node.isConnected), '核对同一任务时保留页签条')
      assert(Math.abs(initialBox.x - nextBox.x) < 1 && Math.abs(initialBox.width - nextBox.width) < 1, '切换核对结果时导航位置稳定')
      await page.getByRole('tab', { name: '关联任务', exact: true }).click()
      await expect(instance.locator('[data-task-record]')).toHaveCount(3)
      assert.equal(new URL(page.url()).searchParams.get('task_filter'), 'pending')
      await expect(instance.getByRole('button', { name: '查看对应办理流程', exact: true })).toHaveCount(0)
      const stage = instance.getByRole('combobox', { name: '选择业务环节或异常分支', exact: true })
      await stage.click()
      await expect(stage).not.toBeEditable()
      await page.locator('.ant-select-dropdown:visible').getByText('皮套检验', { exact: true }).click()
      await expect(instance.locator('[data-task-record]')).toHaveCount(2)
      assert.equal(new URL(page.url()).searchParams.get('task_stage'), 'shell_quality')
      await page.reload()
      await expect(instance.locator('[data-task-record]')).toHaveCount(2)
      await instance.getByRole('button', { name: /待处理/ }).first().click()
      await expect(instance.locator('[data-task-record]')).toHaveCount(3)
      instanceReads.get(page).denied = true
      await page.reload()
      await page.getByText('关联任务读取失败', { exact: true }).waitFor()
      assert.equal(await page.locator('[data-task-record]').count(), 0)
      instanceReads.get(page).denied = false
      await page.getByRole('button', { name: '重新读取', exact: true }).click()
      await expect(instance.locator('[data-task-record]')).toHaveCount(3)
      await page.setViewportSize({ width: 1024, height: 768 })
      await assertNoHorizontalOverflow(page, '实例任务窄窗口')
      await page.screenshot({ path: path.join(outputDir, 'business-chain-instance-fixture.png') })
      const distance = await page.evaluate((index) => history.state.idx - index, sceneLocation.index)
      assert(distance > 0)
      await page.evaluate((count) => history.go(-count), distance)
      await expect(page).toHaveURL(sceneLocation.url)
      await expect(page.getByRole('link', { name: '按单核对', exact: true })).toBeVisible()
      await page.evaluate(() => {
        localStorage.removeItem('admin_access_token')
        window.dispatchEvent(new Event('plush:auth-session-changed'))
      })
      await page.getByRole('link', { name: '按单核对', exact: true }).click()
      await expect(page.getByPlaceholder('搜单号或任务')).toHaveValue('')
      await expect(page.getByRole('button', { name: '继续上次核对', exact: true })).toHaveCount(0)
      await expect(tabs).toHaveCount(0)
      assert(!new URL(page.url()).searchParams.has('task_id'), '换账号不保留上次核对的任务')
    },
  }]
}
