import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { assertReadingView } from './diagramViewControlsAssertions.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { chooseChainScope, chooseGranularity, chooseLayout } from './devFlowExplorerControls.mjs'
import { assertReadableOnBackground } from './colorAssertions.mjs'

const readingKey = 'plush-workbench:business-chain-design:reading'
const draft = {
  nodes: [
    { id: 'node:sales_order', x: -220, y: -80, manual: true },
    { id: 'node:purchase_order', x: 420, y: 1440, manual: true },
    { id: 'node:purchase_lot', x: 900, y: 80, manual: true },
  ],
  edges: [{ from: 'node:sales_order', to: 'node:purchase_lot', kind: 'unknown' }],
  presentation: { mode: 'all', highlightedRoles: ['sales', 'warehouse', 'boss', 'engineering', 'pmc'], layout: 'lanes' },
}

export function createFlowExplorerExportScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-export-desktop',
    path: '/__dev/flow-explorer?chain=all',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      startNoWriteAudit(page, writes)
    },
    verify: async (page) => {
      const tools = page.getByRole('group', { name: '画布视图操作', exact: true })
      const exportButton = tools.getByRole('button', { name: '导出当前范围', exact: true })
      await expect(exportButton).toBeEnabled()
      await expect(exportButton).toHaveAttribute('data-diagram-export-action', 'options')
      await expect(exportButton).toHaveAttribute('aria-haspopup', 'dialog')
      // The read-only viewport can restore off-screen nodes without an editing workspace.
      await expect(page.locator('[data-design-node^="map:"]')).toHaveCount(11)
      await page.evaluate(({ readingKey, draft }) => sessionStorage.setItem(readingKey, JSON.stringify(draft)), { readingKey, draft })
      await page.reload()
      await expect(page.locator('[data-design-node]')).toHaveCount(3)
      await assertReadingView(page.getByRole('button', { name: '适应画布全图', exact: true }))
      await page.getByRole('button', { name: '重置画布为 100%', exact: true }).click()
      const before = await page.evaluate((key) => ({
        working: sessionStorage.getItem(key),
        surface: document.querySelector('.erp-chain-design__surface').style.transform,
        nodes: [...document.querySelectorAll('[data-design-node]')].map((node) => [node.dataset.designNode, node.style.left, node.style.top]),
      }), readingKey)
      const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
      const openExport = async () => {
        await exportButton.click()
        await expect(dialog.getByRole('checkbox', { name: '附带图例', exact: true })).toBeFocused()
      }
      const exportFile = async (format) => {
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          dialog.getByRole('button', { name: `导出 ${format}`, exact: true }).click(),
        ])
        await expect(dialog).toBeHidden()
        await expect(exportButton).toBeFocused()
        return fs.readFile(await download.path())
      }
      await openExport()
      await expect(page.getByRole('checkbox', { name: '附带图例', exact: true })).toBeChecked()
      await expect(page.getByRole('checkbox', { name: '附带操作说明', exact: true })).toBeChecked()
      const svg = (await exportFile('SVG')).toString()
      assert(svg.includes('操作说明（在流程探索页面使用）'))
      assert(svg.includes('图例'))
      assert(svg.includes('业务全流程地图'))
      assert.doesNotMatch(svg, /高亮岗位：|共同 · 业务、仓库/u)
      assert.match(svg, /data-export-node="node:sales_order"/u)
      assert.match(svg, /data-export-node="node:purchase_order"/u)
      assert.equal((svg.match(/data-export-node=/gu) || []).length, 3)
      const laneStyles = await page.locator('.erp-chain-design__lane').evaluateAll((lanes) => lanes.map((lane) => ({ domain: lane.dataset.domain, fill: getComputedStyle(lane).backgroundColor, border: getComputedStyle(lane).borderTopColor })))
      assert.equal((svg.match(/data-export-lane=/gu) || []).length, laneStyles.length)
      for (const lane of laneStyles) {
        assert(svg.includes(`data-export-lane="${lane.domain}"`))
        assert(svg.includes(`fill="${lane.fill}" stroke="${lane.border}"`), '导出沿用屏幕泳道的底色和边框')
      }
      assert(!svg.includes('foreignObject'))
      assert.match(svg, /data-export-edge="pending"[^]*?<text[^>]*>待核对关系<\/text>/u)
      const dimensions = svg.match(/<svg[^>]+width="(\d+)" height="(\d+)"/u)
      assert(dimensions)
      assert(Number(dimensions[2]) > 1528, '包含屏幕外节点以及页尾说明')
      await openExport()
      const png = await exportFile('PNG')
      assert.equal(png.subarray(1, 4).toString(), 'PNG')
      assert.equal(png.readUInt32BE(16), Number(dimensions[1]) * 2)
      assert.equal(png.readUInt32BE(20), Number(dimensions[2]) * 2)
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/flow-explorer-export.svg`, svg)
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/flow-explorer-export.png`, png)
      }
      const after = await page.evaluate((key) => ({
        working: sessionStorage.getItem(key),
        surface: document.querySelector('.erp-chain-design__surface').style.transform,
        nodes: [...document.querySelectorAll('[data-design-node]')].map((node) => [node.dataset.designNode, node.style.left, node.style.top]),
      }), readingKey)
      assert.deepEqual(after, before, '导出不改动阅读范围、排布与镜头')
      await openExport()
      await page.getByRole('checkbox', { name: '附带图例', exact: true }).uncheck()
      await page.getByRole('checkbox', { name: '附带操作说明', exact: true }).uncheck()
      const plain = (await exportFile('SVG')).toString()
      assert(!plain.includes('操作说明（在流程探索页面使用）'))
      assert(!plain.includes('>图例<'))
      assert.equal((plain.match(/data-export-node=/gu) || []).length, 3)

      // Moving one node well outside the viewport exercises the bounded PNG path
      // without asking the browser to allocate an oversized bitmap.
      await page.evaluate((key) => {
        const value = JSON.parse(sessionStorage.getItem(key))
        value.nodes[1].y = 20000
        sessionStorage.setItem(key, JSON.stringify(value))
      }, readingKey)
      await page.reload()
      await expect(page.locator('[data-design-node]')).toHaveCount(3)
      await openExport()
      await page.getByRole('button', { name: '导出 PNG', exact: true }).click()
      await expect(page.getByRole('alert').filter({ hasText: '当前图过大' })).toBeVisible()
      const largeSvg = (await exportFile('SVG')).toString()
      assert(Number(largeSvg.match(/<svg[^>]+width="(\d+)" height="(\d+)"/u)[2]) > 20000)
      await openExport()
      await page.getByRole('checkbox', { name: '附带图例', exact: true }).press('Escape')
      await expect(page.getByRole('dialog', { name: '导出当前范围', exact: true })).toBeHidden()
      await expect(exportButton).toBeFocused()
      await page.goto(new URL('/__dev/flow-explorer?chain=all', page.url()).href)
      await chooseChainScope(page, '销售受理到生产准备')
      await chooseLayout(page, '业务泳道')
      await chooseGranularity(page, '含异常步骤')
      await expect(page.locator('.erp-chain-design__lane').first()).toBeVisible()
      const count = await page.locator('[data-design-node]').count()
      await openExport()
      const salesSvg = (await exportFile('SVG')).toString()
      assert.equal((salesSvg.match(/data-export-node=/gu) || []).length, count)
      await openExport()
      const salesPng = await exportFile('PNG')
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/sales-lanes-export.svg`, salesSvg)
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/sales-lanes-export.png`, salesPng)
      }
      await chooseGranularity(page, '节点明细')
      const frames = [
        ['驳回销售订单', 'solid'],
        ['销售订单审批驳回结束', 'none'],
        ['订单审批', 'solid'],
        ['生效销售订单', 'solid'],
      ]
      await openExport()
      const branchSvg = (await exportFile('SVG')).toString()
      const exportBorders = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        return Object.fromEntries([...doc.querySelectorAll('[data-export-node]')].map((node) => {
          const outline = node.querySelector(':scope > rect, :scope > path')
          return [node.getAttribute('data-export-node'), {
            type: outline?.localName ?? null,
            dashed: outline?.hasAttribute('stroke-dasharray') ?? false,
            mark: node.querySelector(':scope > svg')?.getAttribute('data-notation-mark'),
            icons: node.querySelectorAll(':scope > svg').length,
          }]
        }))
      }, branchSvg)
      for (const [label, border] of frames) {
        const body = page.getByRole('button', { name: `查看节点：${label}`, exact: true }).first()
        const element = body.locator('..')
        const id = await element.getAttribute('data-design-node')
        await expect(body).toHaveCSS('border-top-style', border)
        const mark = await body.locator('[data-notation-mark]').getAttribute('data-notation-mark')
        assert.deepEqual(exportBorders[id], { type: border === 'none' ? null : 'rect', dashed: false, mark, icons: 1 }, id)
      }
      await chooseChainScope(page, '首款、结算与退款')
      await chooseGranularity(page, '含异常步骤')
      const legend = page.getByRole('complementary', { name: '画布图例', exact: true })
      await expect(legend.getByRole('group', { name: '推进流' }).locator('[data-line-kind="main"]')).toBeVisible()
      await expect(legend.getByRole('group', { name: '数据与账据流' }).locator('[data-path-meaning="correction"]')).toBeVisible()
      for (const [kind, example, label, wire, dash] of [
        ['correction', '冲正后恢复未结余额', '过账后纠正', 'directedAssociation', '1px, 4px'],
        ['exception', '驳回收付款', '异常分支', 'main', 'none'],
      ]) {
        const sample = legend.locator(`[data-current-legend] [data-path-meaning="${kind}"]`)
        await expect(sample).toContainText(label)
        await expect(sample.locator('.erp-chain-design__legend-swatch')).toHaveCount(0)
        const color = await sample.locator('svg > path').first().evaluate((el) => getComputedStyle(el).stroke)
        const edge = page.locator(`[data-design-edge="${kind}"][data-path-kind="${kind}"]`).filter({ hasText: example }).first()
        await expect(edge).toHaveAttribute('data-wire-kind', wire)
        const path = edge.locator('.erp-chain-design__edge')
        await expect(path).toHaveCSS('stroke-dasharray', dash)
        await expect(path).toHaveCSS('stroke', color)
        await expect(legend.locator(`[data-line-kind="${wire}"] svg > path`)).toHaveCSS('stroke-dasharray', dash)
        const arrow = await path.evaluate((el) => {
          const id = el.getAttribute('marker-end').slice(5, -1)
          const style = getComputedStyle(document.getElementById(id).querySelector('path'))
          return [style.fill, style.stroke]
        })
        assert.deepEqual(arrow, wire === 'main' ? [color, 'none'] : ['none', color])
        await expect(edge.locator('text[data-route]')).toHaveCSS('fill', color)
      }
      await openExport()
      const financeSvg = (await exportFile('SVG')).toString()
      for (const title of ['推进流', '数据与账据流']) assert(financeSvg.includes(`>${title}</text>`))
      const pairs = await page.locator('[data-design-edge][data-continuation]').count()
      assert(pairs > 0)
      assert.equal(financeSvg.match(/<circle [^>]*r="11"/gu)?.length, pairs * 2)
      await expect(legend).not.toContainText(/同号圆标|连线条件/u)
      assert.doesNotMatch(financeSvg, /同号圆标|连线条件|点选任一端/u)
      for (const number of await page.locator('[data-design-edge][data-continuation]').evaluateAll((items) => items.map((item) => item.dataset.continuation))) {
        assert(financeSvg.includes(`>${number}</text>`), '接续编号仍然随线导出')
      }
      const corrections = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        return [...doc.querySelectorAll('[data-export-meaning="correction"], [data-export-meaning="exception"]')].map((item) => {
          const path = item.querySelector('path')
          return [item.getAttribute('data-export-meaning'), item.getAttribute('data-export-edge'),
            path.getAttribute('stroke-dasharray'), path.getAttribute('marker-end')]
        })
      }, financeSvg)
      assert(corrections.some(([kind]) => kind === 'correction') && corrections.some(([kind]) => kind === 'exception'))
      for (const [kind, ...line] of corrections) {
        assert.deepEqual(line, kind === 'correction'
          ? ['directedAssociation', '1 4', 'url(#export-arrow-directedAssociation-correction)']
          : ['main', 'none', 'url(#export-arrow-main-exception)'])
      }
      assert(financeSvg.includes('>过账后纠正</text>'))
      const exported = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        return [...doc.querySelectorAll('[data-export-meaning-key]')].map((group) => {
          const kind = group.getAttribute('data-export-meaning-key')
          const shapes = (paths) => [...paths].map((path) => ['stroke', 'stroke-dasharray', 'marker-start', 'marker-end']
            .map((name) => path.getAttribute(name)).join('/'))
          return {
            actual: shapes(group.querySelectorAll('path')).sort(),
            expected: [...new Set(shapes(doc.querySelectorAll(`[data-export-meaning="${kind}"] > path`)))].sort(),
          }
        })
      }, financeSvg)
      assert(exported.length >= 2)
      for (const { actual, expected } of exported) assert.deepEqual(actual, expected)
      const expectStrokes = async (selector) => {
        const paths = page.locator(`${selector} .erp-chain-design__edge`)
        // 纯水平或垂直的线组有一维为零。逐条核对真实的可见描边、长度和箭头。
        assert(await paths.evaluateAll((lines) => lines.length > 0 && lines.every((line) => {
          const style = getComputedStyle(line)
          return line.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && line.getTotalLength() > 0 &&
            style.stroke !== 'none' && parseFloat(style.strokeWidth) > 0 && line.hasAttribute('marker-end')
        })), selector)
      }
      await expectStrokes('[data-design-edge="correction"]')
      await expectStrokes('[data-design-edge="exception"]')
      await chooseChainScope(page, '采购下单到入库应付')
      await expectStrokes('[data-path-kind="reference"]')
      await expectStrokes('[data-wire-kind="main"]')
      await openExport()
      const impactSvg = (await exportFile('SVG')).toString()
      assert(impactSvg.includes('本链上下游（7）'))
      assert(impactSvg.includes('上游 盘点、调拨与库存调整：横切修正采购库存') && !impactSvg.includes('NaN') && !impactSvg.includes('Infinity'))
      await openExport()
      const handoffSvg = (await exportFile('SVG')).toString()
      assert(handoffSvg.includes('本链上下游（7）'))
      assert(handoffSvg.includes('下游 采购拒收处置：质检拒绝进入处置'))
      assert(handoffSvg.includes('上游 采购拒收处置：补换待收重新进入收货与检验'))
      assert.equal((handoffSvg.match(/data-export-relation=/gu) || []).length, 7)
      await chooseGranularity(page, '链路概览')
      await expect(page.locator('[data-design-node]')).toHaveCount(1)
      await openExport()
      const singleOverviewSvg = (await exportFile('SVG')).toString()
      assert(singleOverviewSvg.includes('本链上下游（7）'))
      assert.equal((singleOverviewSvg.match(/data-export-relation=/gu) || []).length, 7)
      assert(singleOverviewSvg.includes('上游 销售受理到生产准备：用料批准后按厂商生成采购单'))
      await page.getByRole('button', { name: '全屏探索', exact: true }).click()
      await openExport()
      await expect.poll(() => page.getByRole('dialog', { name: '导出当前范围', exact: true })
        .evaluate((dialog) => document.fullscreenElement?.contains(dialog))).toBe(true)
      await page.getByRole('checkbox', { name: '附带图例', exact: true }).press('Escape')
      await expect(page.getByRole('dialog', { name: '导出当前范围', exact: true })).toBeHidden()
      await expect(page.getByRole('dialog', { name: '流程探索全屏', exact: true })).toBeVisible()
      await expect(exportButton).toBeFocused()
      await page.getByRole('button', { name: '退出全屏', exact: true }).click()
      await expect(page.getByRole('button', { name: '全屏探索', exact: true })).toBeFocused()
      await chooseChainScope(page, '业务全流程地图')
      await expect(page.locator('[data-design-node^="map:"]')).toHaveCount(11)
      await openExport()
      const overviewSvg = (await exportFile('SVG')).toString()
      assert.equal((overviewSvg.match(/data-export-node="map:/gu) || []).length, 11)
      assert.equal((overviewSvg.match(/data-export-edge=/gu) || []).length, 2)
      assert.doesNotMatch(overviewSvg, /<polygon points=/u, '概览导出使用平面分组')
      const chainLabels = new Map(DEV_FLOW_STATE_CATALOG.businessChains.map(({ key, label }) => [key, label]))
      const expectedRelations = DEV_FLOW_STATE_CATALOG.businessChainOverview.relations.map(({ key, fromChainKey, toChainKey, label }) =>
        [key, `${chainLabels.get(fromChainKey)} → ${chainLabels.get(toChainKey)}：${label}`]
      )
      const exportedRelations = (source) => page.evaluate((svgSource) => {
        const doc = new DOMParser().parseFromString(svgSource, 'image/svg+xml')
        const section = doc.querySelector('[data-export-related]')
        return {
          title: section?.querySelector(':scope > text')?.textContent,
          rows: [...doc.querySelectorAll('[data-export-related] > [data-export-relation]')].map((row) => [
            row.getAttribute('data-export-relation'),
            [...row.querySelectorAll('text')].map((line) => line.textContent).join(''),
          ]),
        }
      }, source)
      const expectedOverview = { title: `全图上下游（${expectedRelations.length}）`, rows: expectedRelations }
      assert.deepEqual(await exportedRelations(overviewSvg), expectedOverview, '概览的导出逐条保留目录中的来源、去向和说明')
      const overviewDimensions = overviewSvg.match(/<svg[^>]+width="(\d+)" height="(\d+)"/u)
      assert(overviewDimensions)
      await openExport()
      const overviewPng = await exportFile('PNG')
      assert.equal(overviewPng.subarray(1, 4).toString(), 'PNG')
      assert.equal(overviewPng.readUInt32BE(16), Number(overviewDimensions[1]) * 2)
      assert.equal(overviewPng.readUInt32BE(20), Number(overviewDimensions[2]) * 2)
      await page.getByRole('button', { name: '查看上下游（7）：生产执行、成品入库与包装', exact: true }).click()
      const panel = page.getByRole('region', { name: '生产执行、成品入库与包装的上下游', exact: true })
      await page.emulateMedia({ colorScheme: 'dark' })
      await expect(page.locator('html')).toHaveAttribute('data-erp-theme', 'dark')
      const darkFill = await panel.locator('[data-neighbor-wire] [data-readable-label] rect').first().evaluate((rect) => getComputedStyle(rect).fill)
      await panel.getByRole('button', { name: /合格材料供应生产/u }).press('Enter')
      await expect(panel.locator('[data-neighbor-selection]')).toContainText('合格材料供应生产')
      await openExport()
      const neighborsSvg = (await exportFile('SVG')).toString()
      assert.match(neighborsSvg, /data-export-neighbors="true"[^]*?合格材料供应生产/u)
      assert.equal((neighborsSvg.match(/data-export-edge=/gu) || []).length, 2)
      const localGeometry = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        return [...doc.querySelectorAll('[data-export-neighbor-edge]')].map((edge) => {
          const rect = edge.querySelector('[data-export-label] rect')
          return {
            kind: edge.getAttribute('data-export-neighbor-edge'),
            format: edge.querySelector('path')?.getAttribute('d'),
            label: edge.querySelector('[data-export-label] text')?.textContent,
            fill: rect.getAttribute('fill'),
            ink: edge.querySelector('[data-export-label] text').getAttribute('fill'),
            border: rect.getAttribute('stroke'),
            line: [edge.querySelector('path').getAttribute('stroke'), edge.querySelector('path').getAttribute('stroke-width')],
            rounded: Math.abs(Number(rect.getAttribute('rx')) * 2 - Number(rect.getAttribute('height'))) <= 0.002,
          }
        })
      }, neighborsSvg)
      assert.equal(localGeometry.length, 7)
      assert.equal(localGeometry.filter(({ kind }) => kind === 'exception').length, 1)
      assert.equal(localGeometry.filter(({ kind }) => kind === 'return').length, 1)
      assert(localGeometry.every(({ format, label, rounded }) => format.startsWith('M ') && label && rounded))
      assert(localGeometry.some(({ kind, fill }) => kind === 'main' && fill === 'white' && fill !== darkFill))
      for (const { label, fill, ink } of localGeometry) {
        assertReadableOnBackground(ink, fill === 'white' ? '#ffffff' : fill, `浅色导出「${label}」`)
      }
      const supplies = localGeometry.filter(({ kind }) => kind === 'supply').map(({ fill, ink, border, line }) => [fill, ink, border, line])
      assert.equal(supplies.length, 2)
      assert.deepEqual(supplies[0], supplies[1], '导出保留供给关系语义色，两个出口不受临时选中影响')
      if (process.env.STYLE_L1_OUTPUT_DIR) await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/flow-explorer-neighbors-export.svg`, neighborsSvg)
      assert.deepEqual(await exportedRelations(neighborsSvg), expectedOverview, '打开单张卡片的面板后仍导出全部跨链关系')
      await page.emulateMedia({ colorScheme: 'light' })
      await chooseGranularity(page, '含异常步骤')
      await openExport()
      const stepsSvg = (await exportFile('SVG')).toString()
      assert.deepEqual(await exportedRelations(stepsSvg), expectedOverview, '全图业务步骤保留所有跨链交接')
      await openExport()
      await assertNoHorizontalOverflow(page)
      assert.deepEqual(writes.get(page), [], '导出只生成本地文件，不调用业务写接口')
    },
  }
}
