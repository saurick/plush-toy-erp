import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { DEV_PERMISSION_RELATIONSHIPS_API } from '../../src/dev-workbench/config/devPermissionRelationshipApi.mjs'
import { assertCompleteDiagramTools, zoomToReadable } from './diagramViewControlsAssertions.mjs'
import { inspectDrawing } from './diagramGeometryChecks.mjs'
import { readDrawing, readScene, readExample, readWorkbenchCanvas } from './diagramMeasurements.mjs'
import { chooseGranularity, chooseLayout, layoutTrigger } from './devFlowExplorerControls.mjs'
import { measureDiagramFit } from './diagramFitMeasurements.mjs'
import { verifyMermaidSelection, verifyProcessSelection } from './diagramSelectionAssertions.mjs'

// Wait for font loading, ResizeObserver and React to finish fitting the current view.
export async function assertFitCenter(page, name, required = false) {
  let readings
  await expect.poll(async () => {
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    readings = await page.evaluate(measureDiagramFit)
    if (required && !readings.length) return [{ error: '没有可测图形' }]
    return readings.filter((entry) => entry.error)
  }, { message: `${name} 图形内容应完整居中，允许偏差 1 CSS 像素` }).toEqual([])
  return readings
}

export async function assertVisibleDiagrams(page, name) {
  await assertFitCenter(page, name)
  await assertCompleteDiagramTools(page, name)
  for (const svg of await page.locator('.erp-infra-lines:visible').all()) {
    const drawing = await svg.evaluate(readWorkbenchCanvas, name)
    assert.deepEqual(inspectDrawing(drawing), [], name)
  }
  const charts = page.locator('.erp-markdown-mermaid[data-mermaid-workbench-flow="true"][data-mermaid-status="rendered"]:visible')
  for (const chart of await charts.all()) {
    const graph = await chart.evaluate(readDrawing, name)
    assert.deepEqual(inspectDrawing(graph), [], name)
  }
}

function readPool(svg) {
  const bounds = (element) => {
    const { x, y, width, height } = element.getBBox()
    const { e, f } = element.getCTM().translate(x, y)
    const origin = svg.getCTM().inverse()
    const top = new DOMPoint(e, f).matrixTransform(origin)
    return [top.x, top.y, top.x + width, top.y + height]
  }
  const edges = [...svg.querySelectorAll('[data-route]')].map((group) => {
    const path = group.querySelector('path[marker-end]')
    const plate = group.querySelector('rect')
    const line = group.querySelector('line')
    return {
      id: path.dataset.graphEdge,
      d: path.getAttribute('d'),
      hitD: group.querySelector('path.erp-connections__hit')?.getAttribute('d'),
      marker: [0, 10],
      placement: line ? 'callout' : 'inline',
      leader: line && ['x1', 'y1', 'x2', 'y2'].map((key) => Number(line.getAttribute(key))),
      label: plate && bounds(plate),
    }
  })
  return { nodes: [...svg.querySelectorAll('[data-graph-node]')].map(bounds), edges, labels: edges.filter((edge) => edge.label).length }
}

async function checkProductionPool(page, check) {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto(new URL('/__dev/flow-explorer?workspace=process&chain=production_to_inventory', page.url()).href)
  const viewer = page.locator('.erp-process-review .erp-dev-visualization__figure')
  const svg = viewer.locator('svg.erp-task-pool')
  const viewport = viewer.locator('.erp-dev-visualization__figure-viewport')
  const fullscreen = viewer.locator('[data-diagram-fullscreen-action]')
  const layout = viewer.locator('[data-diagram-layout-action]')
  const tasks = svg.locator('[data-step]')
  const insideCanvas = async (task) => {
    await expect.poll(() => task.evaluate((node) => {
      const rect = node.getBoundingClientRect()
      const view = node.closest('.erp-dev-visualization__figure-viewport').getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && rect.top >= view.top && rect.bottom <= view.bottom &&
        rect.left >= view.left && rect.right <= view.right
    })).toBe(true)
  }
  const zoomIn = viewer.locator('[data-diagram-zoom-action="zoom-in"]')
  const fitAll = viewer.locator('[data-diagram-zoom-action="fit-all"]')
  const font = () => svg.locator('text').evaluateAll((items) => Math.min(...items.map((t) =>
    parseFloat(getComputedStyle(t).fontSize) * t.getScreenCTM().d)))
  const record = async (key, minimum) => {
    await expect(viewer.locator('[data-diagram-mode]')).toHaveAttribute('data-diagram-mode', 'fit-all')
    const fit = await assertFitCenter(page, key, true)
    const drawing = await svg.evaluate(readPool)
    assert.equal(drawing.nodes.length, 17, key)
    assert.equal(drawing.edges.length, 16, key)
    const size = await font()
    assert(size >= minimum, `${key} 最小字号 ${size}px`)
    const clipped = await tasks.evaluateAll((nodes) => nodes.filter((n) => {
      const box = n.querySelector('rect').getBoundingClientRect()
      return [...n.querySelectorAll('text')].some((label) => {
        const r = label.getBoundingClientRect()
        return r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom
      })
    }).map((n) => n.ariaLabel))
    assert.deepEqual(clipped, [], key)
    check({ ...drawing, key, fit, reading: { font: size } })
  }
  await expect(tasks).toHaveCount(16)
  await record('production-pool/inline', 12)
  await fullscreen.click()
  await expect(fullscreen).toHaveAttribute('data-diagram-fullscreen-action', 'close')
  await expect(layout).toHaveAccessibleName(/为纵向布局$/u)
  await record('production-pool/horizontal', 14)
  await layout.click()
  await record('production-pool/vertical', 14)
  const legend = viewer.locator('[data-diagram-legend-action]')
  await legend.click()
  await record('production-pool/no-legend', 14)
  await legend.click()
  await fullscreen.click()
  await expect(fullscreen).toBeFocused()
  await page.setViewportSize({ width: 760, height: 700 })
  await fullscreen.click()
  await expect(fullscreen).toHaveAttribute('data-diagram-fullscreen-action', 'close')
  await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
  await expect(zoomIn).toBeVisible()
  await assertFitCenter(page, '生产流程窄屏总览', true)
  await zoomToReadable(zoomIn, font)
  await expect.poll(font).toBeGreaterThanOrEqual(12)
  await expect(viewport).toBeFocused()
  await viewer.locator('[data-diagram-zoom-action="reset"]').click()
  await expect.poll(() => viewport.evaluate((v) => v.scrollHeight - v.clientHeight)).toBeGreaterThan(0)
  await viewport.hover()
  await page.mouse.wheel(0, 1500)
  await expect.poll(() => viewport.evaluate((v) => v.scrollHeight - v.clientHeight - v.scrollTop)).toBeLessThanOrEqual(1)
  await insideCanvas(tasks.last())
  await tasks.last().click()
  await page.mouse.wheel(0, -1500)
  await insideCanvas(tasks.first())
  await fullscreen.click()
  await expect(fullscreen).toBeFocused()
  await expect(tasks.last()).toHaveAttribute('aria-pressed', 'true')
  await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
  await expect(zoomIn).toBeVisible()
  await zoomToReadable(zoomIn, font)
  await insideCanvas(tasks.last())
  await expect.poll(font).toBeGreaterThanOrEqual(12)
  await fitAll.click()
  await assertFitCenter(page, '生产流程恢复全图', true)
}

function readDutyLayout(viewer) {
  const svg = viewer.querySelector('.erp-markdown-mermaid__canvas > svg')
  const viewport = viewer.querySelector('.erp-markdown-mermaid__viewport')
  const cards = [...svg.querySelectorAll('g.node.diagramProcess[data-duty-action]')]
  const rect = svg.getBoundingClientRect()
  const titleSizes = cards.map((node) => parseFloat(getComputedStyle(node.querySelector('.nodeLabel')).fontSize))
  return {
    columns: new Set(cards.map((node) => Math.round(node.getBoundingClientRect().left))).size,
    font: Math.min(...titleSizes) * svg.getScreenCTM().a,
    width: rect.width,
    height: rect.height,
    available: viewport.clientWidth,
    overflow: Math.max(
      viewport.scrollWidth - viewport.clientWidth,
      viewport.scrollHeight - viewport.clientHeight,
      document.documentElement.scrollWidth - innerWidth,
    ),
    captions: Object.fromEntries(cards.map((node) => [
      node.dataset.dutyAction,
      node.querySelector('.label-icon') && node.querySelector('.erp-mermaid-node-caption')?.textContent,
    ])),
  }
}

async function checkDutyPages(page, check) {
  const { buildTaskResponsibilityView, getTaskResponsibilityRoleOptions } =
    await import('../../src/dev-workbench/config/devRoleResponsibilities.mjs')
  for (const { value } of getTaskResponsibilityRoleOptions()) {
    const { rows } = buildTaskResponsibilityView(value)
    const captions = Object.fromEntries(rows.map((row) => [row.key, row.group]))
    await page.setViewportSize({ width: 1920, height: 877 })
    await page.goto(new URL(`/__dev/permission-relationships?dutyRole=${value}&dutyView=graph`, page.url()).href)
    const viewer = page.locator('.erp-markdown-mermaid')
    for (const width of [1920, 1024, 760]) {
      const key = `duty-page/${value}/${width}`
      await page.setViewportSize({ width, height: 877 })
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      })
      await expect(viewer).toHaveAttribute('data-mermaid-status', 'rendered')
      await expect(viewer.locator('g.node[data-duty-action]')).toHaveCount(rows.length)
      const fit = await assertFitCenter(page, key, true)
      const { captions: actual, ...reading } = await viewer.evaluate(readDutyLayout)
      assert.deepEqual(actual, captions, key)
      assert(reading.overflow <= 1 && reading.width > reading.height && reading.font >= (width === 1920 ? 15 : 12),
        `${key} 首屏尺寸或字号异常 ${JSON.stringify(reading)}`)
      if (rows.length >= 6) assert(reading.columns > 1, `${key} 同级事项挤成一列`)
      const graph = await viewer.evaluate(readDrawing, key)
      assert.equal(graph.edges.length, rows.length, key)
      check({ ...graph, reading, fit, fanOut: true })
    }
  }
}

async function checkWorkbenchCanvases(page, check) {
  const { checkTopologies } = await import('../../src/dev-workbench/config/devWorkbenchTopology.mjs')
  const { infrastructureGraphs, infrastructureCases } = await import('../../src/dev-workbench/config/devInfrastructure.mjs')
  const { DEV_FLOW_STATE_CATALOG: catalog } = await import('../../src/dev-workbench/config/devFlowStateCatalog.mjs')
  const { businessChainHandoffs, groupBusinessChainHandoffs } = await import('../../src/dev-workbench/config/devBusinessChainReading.mjs')
  const measure = async (path, selector, count, name, graph) => {
    await page.setViewportSize({ width: 1920, height: 1080 })
    await page.goto(new URL(path, page.url()).href)
    const canvas = page.locator('.erp-dev-visualization__figure[data-layout="fluid"]')
    await expect(canvas.locator('.erp-diagram-view-controls')).toHaveCount(1)
    const svg = canvas.locator(selector)
    await expect(svg.locator(':scope > g text')).toHaveCount(count)
    const topology = Boolean(graph)
    for (const width of topology && !checkTopologies[path] ? [1920, 1024] : [1920, 1024, 390]) {
      await page.setViewportSize({ width, height: 1080 })
      // 手动切回横向会保留用户选择。窄屏重新进入，验证实际的自动方向。
      if (topology && width === 390) await page.reload()
      if (topology) await expect(canvas.locator('.erp-infra-graph')).toHaveAttribute('data-vertical', String(width === 390))
      await assertCompleteDiagramTools(page, name)
      const measureDirection = async (direction) => {
        const key = `${name}/${width}/${direction}`
        await expect(canvas.locator('[data-diagram-mode]')).toHaveAttribute('data-diagram-mode', 'fit-all')
        const fit = await assertFitCenter(page, key, true)
        if (!count || (!topology && direction === 'TB')) {
          check({ key, fit, fitOnly: true })
          return
        }
        const drawing = await svg.evaluate(readWorkbenchCanvas, key)
        assert.equal(drawing.edges.length, count, drawing.key)
        if (topology) {
          const relations = graph.edges.map(([from, to]) => JSON.stringify([from, to]))
          assert.deepEqual(drawing.edges.map((edge) => edge.id).sort(), relations.sort(), key)
          assert.deepEqual(await canvas.locator('[data-station]').evaluateAll((items) => items.map((el) => el.dataset.station)), graph.nodes, key)
        }
        check({ ...drawing, fit })
      }
      if (width === 390 && count && !topology) await expect(svg).toBeHidden()
      await measureDirection(width === 390 ? 'TB' : 'LR')
      if (width === 390 && name === 'handoff/sales_to_production') {
        await canvas.locator('[data-diagram-fullscreen-action="open"]').click()
        const exit = canvas.locator('[data-diagram-fullscreen-action="close"]')
        await expect(exit).toBeVisible()
        const key = `${name}/390/fullscreen`
        check({ key, fitOnly: true, fit: await assertFitCenter(page, key, true) })
        await exit.click()
        await expect(canvas.locator('[data-diagram-fullscreen-action="open"]')).toBeVisible()
      }
      if (width === 390 && count && !topology) {
        await canvas.locator('[data-diagram-layout-action]').click()
        await expect(svg).toBeVisible()
        await measureDirection('LR')
      }
      if (topology) {
        const toggle = canvas.locator('[data-diagram-layout-action]')
        await toggle.click()
        await expect(canvas.locator('.erp-infra-graph')).toHaveAttribute('data-vertical', String(width !== 390))
        await measureDirection(width === 390 ? 'LR' : 'TB')
        await toggle.click()
      }
    }
  }
  for (const [path, graph] of Object.entries(checkTopologies)) {
    await measure(path, '.erp-infra-lines', graph.edges.length, path, graph)
  }
  for (const [view, graph] of Object.entries(infrastructureGraphs)) {
    for (const { value } of infrastructureCases) {
      await measure(`/__dev/infrastructure?view=${view}&case=${value}`, '.erp-infra-lines', graph.edges.length, `infrastructure/${view}/${value}`, graph)
    }
  }
  for (const { key } of catalog.businessChains) {
    const relations = businessChainHandoffs(catalog, key)
    if (!relations.length) continue
    const { upstream, downstream } = groupBusinessChainHandoffs(relations, key)
    const count = upstream.length + downstream.length
    await measure(`/__dev/flow-explorer?workspace=handoffs&chain=${key}`, '.erp-chain-design__neighbor-lines', count, `handoff/${key}`)
  }
}

async function verifyOutsourcingReading(page, check) {
  await page.setViewportSize({ width: 1920, height: 873 })
  await page.goto(new URL('/__dev/flow-explorer?chain=outsourcing_to_inventory', page.url()).href)
  const editor = page.getByRole('region', { name: '流程探索', exact: true })
  const canvas = editor.locator('.erp-chain-design__viewport')
  const action = (name) => editor.getByRole('button', { name, exact: true })
  await chooseGranularity(editor, '节点明细')
  if (!(await layoutTrigger(editor).innerText()).includes('业务泳道')) await chooseLayout(editor, '业务泳道')
  const cards = canvas.locator('[data-design-node]')
  await expect(cards).toHaveCount(22)
  const first = cards.filter({ hasText: '链路入口' })
  const last = cards.filter({ hasText: '已过账委外应付' })
  const inside = (card) => expect.poll(() => card.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    const area = node.closest('.erp-chain-design__viewport').getBoundingClientRect()
    return rect.left >= area.left && rect.top >= area.top && rect.right <= area.right && rect.bottom <= area.bottom
  })).toBe(true)
  const font = () => canvas.locator('.erp-chain-design__surface').evaluate((layer) => {
    const scale = new DOMMatrix(getComputedStyle(layer).transform).a
    const sizes = [...layer.querySelectorAll('[data-design-node] strong, [data-design-node] small, .erp-chain-design__lane strong')]
      .map((el) => parseFloat(getComputedStyle(el).fontSize) * scale)
    for (const label of layer.querySelectorAll('svg text')) {
      if (label.getBoundingClientRect().width && label.checkVisibility({ visibilityProperty: true })) {
        sizes.push(parseFloat(getComputedStyle(label).fontSize) * label.getScreenCTM().d)
      }
    }
    return sizes.length ? Math.min(...sizes) : 0
  })
  const fitAll = action('适应画布全图')
  const zoomIn = action('放大画布')
  await expect(canvas).toHaveAttribute('data-direction', 'TB')
  for (const fullscreen of [false, true]) {
    if (fullscreen) await action('全屏探索').click()
    for (const direction of ['TB', 'LR']) {
      if (await canvas.getAttribute('data-direction') !== direction) await editor.locator('[data-diagram-layout-action]').click()
      await expect(canvas).toHaveAttribute('data-direction', direction)
      const key = `委外泳道 ${direction} ${fullscreen ? '全屏' : '行内'}`
      const opening = await assertFitCenter(page, key, true)
      const labels = opening.find((entry) => entry.layer === '.erp-chain-design__viewport/labels')
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
      assert(labels?.count >= 22 && labels.font > 0, key)
      await inside(first)
      await inside(last)
      await zoomToReadable(zoomIn, font)
      await expect.poll(font, { message: key }).toBeGreaterThanOrEqual(12)
      await inside(first)
      await canvas.hover()
      await page.mouse.wheel(8000, 8000)
      await inside(last)
      await fitAll.click()
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
      const overview = await assertFitCenter(page, key, true)
      await inside(first)
      await inside(last)
      await zoomToReadable(zoomIn, font)
      await expect(canvas).toBeFocused()
      await expect.poll(font).toBeGreaterThanOrEqual(12)
      await inside(last)
      check({ key, fit: [...opening, ...overview], fitOnly: true, reading: { font: labels.font, enlarged: await font() } })
      if (direction === 'TB') {
        // 等比放大会跨过 100%，五列同屏的原尺寸合同单独核对。
        await action('重置画布为 100%').click()
        await expect.poll(font).toBeGreaterThanOrEqual(12)
        assert.equal(await canvas.evaluate((area) => area.scrollWidth > area.clientWidth), false, '委外明细五列泳道原尺寸单屏宽度可见')
      }
      await fitAll.click()
    }
  }
  await action('退出全屏').click()
  await assertFitCenter(page, '委外泳道恢复行内阅读', true)
  await action('适配画布宽度').click()
  const width = await assertFitCenter(page, '委外泳道适配宽度', true)
  assert(width.some((entry) => entry.layer.endsWith('/labels') && entry.font > 0))
  await zoomToReadable(zoomIn, font)
  await expect.poll(font).toBeGreaterThanOrEqual(12)
  await canvas.hover()
  await page.mouse.wheel(8000, 8000)
  await inside(last)
  await last.locator('.erp-chain-design__node-body').click()
  await fitAll.click()
  await expect(last).toHaveAttribute('data-selected', 'true')
  await zoomToReadable(zoomIn, font)
  await expect.poll(font).toBeGreaterThanOrEqual(12)
  await inside(last)
  await fitAll.click()
  await assertFitCenter(page, '委外泳道保留选中节点', true)
}

async function checkChainPages(page, check) {
  const { DEV_FLOW_STATE_CATALOG: catalog } = await import('../../src/dev-workbench/config/devFlowStateCatalog.mjs')
  for (const chain of ['all', ...catalog.businessChains.map(({ key }) => key)]) {
    await page.setViewportSize({ width: 1920, height: 877 })
    await page.goto(new URL(`/__dev/flow-explorer?chain=${chain}`, page.url()).href)
    const canvas = page.locator('.erp-chain-design__viewport')
    await expect(canvas.locator('[data-design-node]').first()).toBeVisible()
    const toggle = page.locator('.erp-chain-design__workspace [data-diagram-layout-action]')
    for (const width of [1920, 1024, 390]) {
      await page.setViewportSize({ width, height: 877 })
      await page.mouse.move(1, 1)
      for (let i = 0; i < 2; i++) {
        const direction = await canvas.getAttribute('data-direction')
        const key = `chain-page/${chain}/${width}/${direction}`
        const fit = await assertFitCenter(page, key, true)
        assert(fit.some((item) => item.layer === '.erp-chain-design__viewport/content'), key)
        assert(fit.some((item) => item.layer === '.erp-chain-design__viewport/labels' && item.font > 0), `${key} 未检查实际字号`)
        check({ key, fit, fitOnly: true })
        if (i === 0) {
          await toggle.click()
          await expect(canvas).toHaveAttribute('data-direction', direction === 'LR' ? 'TB' : 'LR')
        }
      }
    }
  }
}

export async function verifyDiagramInventory(page, outputDir) {
  const { diagramCases } = await import('./diagramInventory.mjs')
  const { architectureCases, chainCases, projectCases } = await import('./diagramNativeInventory.mjs')
  await page.locator('.erp-markdown-mermaid[data-mermaid-status="rendered"]').first().waitFor()
  await verifyMermaidSelection(page)
  const report = []
  const check = (graph) => {
    const issues = graph.fitOnly ? [] : inspectDrawing(graph)
    if (graph.scopeEmpty) {
      assert(!graph.nodes.length && !graph.edges.length && !graph.labels, `${graph.key} 空视图含图形内容`)
    } else {
      if (!graph.fit?.some((r) => r.layer.endsWith('/content') || r.layer === 'handoff')) {
        issues.push({ error: '没有测到图形内容' })
      }
      issues.push(...(graph.fit ?? []).filter((item) => item.error))
    }
    report.push({
      key: graph.key,
      empty: graph.scopeEmpty,
      wires: graph.edges?.length,
      continuations: graph.edges?.filter((e) => e.continuation).length,
      crossings: issues.filter((e) => e.reason === 'wire crossing').length,
      overlaps: issues.filter((e) => e.reason === 'wire overlap').length,
      controls: graph.controls?.length,
      labels: graph.labels,
      reading: graph.reading,
      fit: graph.fit,
      leaders: graph.edges?.filter((edge) => edge.placement === 'callout').length,
      issues: issues.map((issue) => ({ ...issue, path: graph.edges?.find((edge) => edge.id === issue.id)?.d })),
    })
  }
  const cases = diagramCases()
  const architecture = architectureCases()
  const chains = chainCases()
  const projects = projectCases()
  for (const items of [cases, architecture, chains, projects]) assert(items.length, '图源清单不能为空')
  await checkBatches('viewer', cases)
  // The routing fixtures check paths in diagram units. Mount the actual canvases as well
  // so zoom, hidden captions, the splitter and CSS are covered in screen pixels.
  const views = [...projects, ...chains]
  console.log(`[diagram] 实测链路与项目关系画布 ${views.length} 项`)
  for (let i = 0; i < views.length; i += 6) {
    const batch = views.slice(i, i + 6)
    const fits = await page.evaluate(async (entries) => {
      const src = new URL('/scripts/style-l1/diagramNativeViewers.mjs', location.origin)
      return (await import(src.href)).measureNativeBatch(entries)
    }, batch.map(({ key, canvas, scopeEmpty }) => ({ key, canvas, scopeEmpty })))
    assert.equal(fits.length, batch.length)
    batch.forEach((item, index) => { item.fit = fits[index] })
  }
  for (const project of projects) check(project)
  await checkBatches('readArchitecture', architecture)
  await checkBatches('readChain', chains)

  async function checkBatches(mode, items) {
    console.log(`[diagram] ${mode} 几何检查 ${items.length} 项`)
    for (let i = 0; i < items.length; i += 10) {
      const batch = items.slice(i, i + 10)
      const data = await page.evaluate(async ({ mode, batch }) => {
        const src = new URL('/scripts/style-l1/', location.origin)
        if (mode === 'viewer') return (await import(new URL('diagramGeometryFixtures.mjs', src).href)).renderBatch(batch)
        const fixtures = await import(new URL('diagramNativeFixtures.mjs', src).href)
        return batch.map(fixtures[mode])
      }, { mode, batch })
      assert.deepEqual(data.map((g) => g.key), batch.map((g) => g.key))
      data.forEach((graph, i) => {
        const expected = batch[i].props?.interactiveEdges?.length ?? batch[i].props?.graph?.fanOut?.children.length
        if (expected !== undefined && !graph.error) assert.equal(graph.edges.length, expected, graph.key)
        check({ ...graph, fit: graph.fit ?? batch[i].fit, fanOut: Boolean(batch[i].props?.graph?.fanOut) })
      })
    }
  }
  await verifyProcessSelection(page, assertFitCenter)
  const { financeSalesOrderSnapshot, installPermissionRelationshipMock } = await import('./permissionRelationshipScenarios.mjs')
  await installPermissionRelationshipMock(page)
  for (const target of ['sales', 'finance']) {
    await page.goto(new URL(`/__dev/permission-relationships?tab=graph&target=${target}`, page.url()).href)
    const viewer = page.getByRole('region', { name: '权限生效关系图', exact: true }).locator('.erp-markdown-mermaid')
    for (const direction of ['LR', 'TB']) {
      if (direction === 'TB') await viewer.getByRole('button', { name: /切换权限生效关系图为.*布局/u }).click()
      await expect(viewer).toHaveAttribute('data-mermaid-direction', direction)
      await expect(viewer).toHaveAttribute('data-mermaid-status', 'rendered')
      const key = `permission/${target}/${direction}`
      const fit = await assertFitCenter(page, key, true)
      check({ ...await viewer.evaluate(readDrawing, key), fit })
    }
  }

  const url = '/__dev/permission-relationships?tab=graph&dutyRole=all&target=finance&pageKey=sales-orders&module=sales_order'
  const financeSales = (route) => route.fulfill({ json: financeSalesOrderSnapshot() })
  await page.route(`**${DEV_PERMISSION_RELATIONSHIPS_API}`, financeSales)
  await page.setViewportSize({ width: 1920, height: 817 })
  await page.goto(new URL(url, page.url()).href)
  const section = page.getByRole('region', { name: '权限生效关系图', exact: true })
  const viewer = section.locator('.erp-markdown-mermaid')
  for (const direction of ['LR', 'TB']) {
    if (direction === 'TB') await viewer.getByRole('button', { name: /切换权限生效关系图为.*布局/u }).click()
    await expect(viewer).toHaveAttribute('data-mermaid-direction', direction)
    await expect(viewer).toHaveAttribute('data-mermaid-status', 'rendered')
    await expect(viewer.locator('g.node')).toHaveCount(11)
    await expect(viewer).toContainText('不可进入')
    for (const width of [1920, 1024]) {
      await page.setViewportSize({ width, height: 817 })
      const key = `permission/finance/sales_order/${direction}/${width}`
      const fit = await assertFitCenter(page, key, true)
      const graph = await viewer.evaluate(readDrawing, key)
      assert.equal(graph.edges.length, 14, key)
      assert.equal(graph.edges.filter(({ text }) => text === '影响').length, 8, key)
      assert(graph.edges.every((edge) => !edge.continuation && edge.d === edge.hitD && edge.marker[1] > 0), key)
      check({ ...graph, fit })
      if (width === 1920) {
        const [file] = await Promise.all([page.waitForEvent('download'), viewer.getByRole('button', { name: '导出 SVG' }).click()])
        const svg = await readFile(await file.path(), 'utf8')
        const exported = await page.evaluate((text) => [...new DOMParser().parseFromString(text, 'image/svg+xml')
          .querySelectorAll('g.edgePaths path[data-edge]')].map((p) => [p.dataset.id, p.getAttribute('d')]), svg)
        assert.deepEqual(exported, graph.edges.map((edge) => [edge.id, edge.d]), key)
      }
    }
  }
  await page.setViewportSize({ width: 1920, height: 817 })
  const labels = viewer.locator('g.edgeLabel').filter({ hasText: '影响' })
  const selected = section.locator('.erp-workbench-facts')
  const names = new Set()
  for (const [i, label] of (await labels.all()).entries()) {
    const name = await label.getAttribute('aria-label')
    names.add(name)
    if (i % 2) await label.click()
    else await label.press('Enter')
    await expect(selected).toContainText(name)
  }
  assert.equal(names.size, 8)
  await expect(section.getByRole('button', { name: '查当前权限依据' })).toBeVisible()
  await page.unroute(`**${DEV_PERMISSION_RELATIONSHIPS_API}`, financeSales)

  console.log('[diagram] 核对拓扑、交接、链路、职责和场景路线页面')
  await checkWorkbenchCanvases(page, check)
  // 先查没有手选方向的首屏，再遍历会保存方向的各条链路。
  await verifyOutsourcingReading(page, check)
  await checkChainPages(page, check)
  await checkDutyPages(page, check)
  await checkProductionPool(page, check)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto(new URL('/__dev/visualization?view=semantics', page.url()).href)
  const examples = page.locator('.erp-connection-rule-list[data-gallery] svg.erp-rule-example')
  for (const [name, count] of [['BPMN 流程', 6], ['血缘与关联', 3]]) {
    await page.getByRole('radio', { name, exact: true }).locator('..').click()
    await expect(examples).toHaveCount(count)
    for (const width of [1920, 1024, 760, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await assertFitCenter(page, `图例/${width}`, true)
      for (const example of await examples.all()) {
        const graph = await example.evaluate(readExample)
        const fit = await example.evaluate(measureDiagramFit)
        assert.equal(fit.length, 2, `${graph.key} 应覆盖 SVG 和目录单元格`)
        check({ ...graph, key: width === 1920 ? graph.key : `${graph.key}/${width}`, fit })
      }
    }
  }

  await page.goto(new URL('/__dev/flow-explorer?scene=production_to_inventory&stage=pack&display=route', page.url()).href)
  const route = page.locator('.erp-scene__route')
  const toggle = page.locator('.erp-scene__drawing [data-diagram-layout-action]')
  for (const width of [1920, 1024, 760, 390]) {
    await page.setViewportSize({ width, height: 900 })
    // 显式定位到查货包装会打开详情。窄窗只保留当前一栏，先按正常入口回到阶段图。
    if (width === 1024) {
      await expect(route).toBeHidden()
      await page.getByRole('button', { name: '关闭环节详情' }).click()
    }
    await expect(route).toBeVisible()
    for (const vertical of [false, true]) {
      await expect(route).toHaveAttribute('data-vertical', String(vertical))
      await expect(route.locator('.erp-scene__label-leader')).toHaveCount(6)
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      })
      const key = `scene/${width}/${vertical ? 'TB' : 'LR'}`
      const fit = await assertFitCenter(page, key, true)
      assert(fit.some((item) => item.layer === '.erp-scene__canvas/labels' && item.font > 0), key)
      check({ ...await route.evaluate(readScene, key), fit })
      await toggle.click()
    }
  }
  await page.setViewportSize({ width: 1920, height: 900 })
  await page.goto(new URL('/__dev/flow-explorer?scene=production_to_inventory&stage=replan&display=route', page.url()).href)
  await page.getByRole('region', { name: '当前环节', exact: true }).getByText('岗位泳道', { exact: true }).click()
  const board = page.locator('[data-approval-stage="replan"]')
  const lanes = board.locator('svg.erp-task-pool')
  const widths = new Set()
  for (const width of [1920, 1024, 760, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const key = `lanes/${width}`
    await expect(lanes).toBeVisible()
    await expect(lanes.locator('[data-graph-node][role="button"]')).toHaveCount(4)
    await expect(lanes.locator('[data-gateway="exclusive"]')).toHaveCount(3)
    await expect(lanes.locator('[data-route] > text')).toHaveText(['提交审批', '申请人撤回', '驳回', '批准'])
    await expect(lanes.locator('path[marker-end]')).toHaveCount(7)
    await assertFitCenter(page, key, true)
    widths.add(await board.evaluate((el) => el.getBoundingClientRect().width))
    const fit = await board.evaluate(measureDiagramFit)
    const drawing = await lanes.evaluate(readPool)
    assert.equal(drawing.labels, 4, key)
    check({ ...drawing, key, fit })
  }
  const groups = await page.evaluate(async (sizes) => {
    const src = new URL('/scripts/style-l1/diagramNativeViewers.mjs', location.origin)
    return (await import(src.href)).measureLaneGroups(sizes)
  }, [...widths])
  assert.equal(widths.size, 4, '泳道须覆盖四种实际宽度')
  assert(groups.length > 0, '泳道动作分组不能为空')
  groups.forEach(check)
  const unique = new Set(report.map((item) => item.key))
  assert.equal(unique.size, report.length, '图源标识重复')
  const populated = new Set(report.filter((item) => item.wires).map((item) => item.key.replace(/\/\d+$/u, '')))
  for (const item of report.filter((row) => row.empty)) {
    assert(populated.has(item.key.replace(/\/1$/u, '')), `主线为空且完整视图缺失 ${item.key}`)
  }
  await writeFile(join(outputDir, 'diagram-geometry.json'), `${JSON.stringify(report, null, 2)}\n`)
  const errors = report.filter((item) => item.issues.length)
  assert.equal(errors.length, 0, `图形几何检查失败 ${JSON.stringify(errors.slice(0, 3)).slice(0, 1800)}`)
}
