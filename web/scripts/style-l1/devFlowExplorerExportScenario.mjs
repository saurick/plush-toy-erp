import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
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
      await expect(page.getByRole('button', { name: '适应画布全图', exact: true })).toHaveAttribute('aria-pressed', 'true')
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
      assert(svg.includes('高亮岗位：业务、仓库、老板、工程、PMC'))
      assert.match(svg, /data-export-node="node:sales_order"><title>共同 · 业务、仓库、老板、工程、PMC<\/title>(?:(?!<\/g>)[\s\S])*…<\/text>/u)
      assert.match(svg, /data-export-node="node:purchase_order"><title>仓库<\/title>/u)
      assert.equal((svg.match(/data-export-node=/gu) || []).length, 3)
      const laneStyles = await page.locator('.erp-chain-design__lane').evaluateAll((lanes) => lanes.map((lane) => ({ domain: lane.dataset.domain, fill: getComputedStyle(lane).backgroundColor, border: getComputedStyle(lane).borderTopColor })))
      assert.equal((svg.match(/data-export-lane=/gu) || []).length, laneStyles.length)
      for (const lane of laneStyles) {
        assert(svg.includes(`data-export-lane="${lane.domain}"`))
        assert(svg.includes(`fill="${lane.fill}" stroke="${lane.border}"`), '导出沿用屏幕泳道的底色和边框')
      }
      assert(!svg.includes('foreignObject'))
      assert.match(svg, /data-export-edge="unknown"[^]*?<text[^>]*>待核对的参考线<\/text>/u)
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
      await page.goto(new URL('/__dev/flow-explorer?chain=all', page.url()).href)
      await chooseChainScope(page, '销售受理到生产准备')
      await chooseLayout(page, '业务泳道')
      await chooseGranularity(page, '业务步骤')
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
      const exceptions = page.getByRole('checkbox', { name: '异常与回接', exact: true })
      await exceptions.check()
      const frames = [
        ['驳回销售订单', 'dashed'],
        ['销售订单审批驳回结束', 'dashed'],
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
            type: outline.localName,
            dashed: outline.hasAttribute('stroke-dasharray'),
            icons: node.querySelectorAll(':scope > svg').length,
          }]
        }))
      }, branchSvg)
      for (const [label, border] of frames) {
        const body = page.getByRole('button', { name: `查看节点：${label}`, exact: true }).first()
        const element = body.locator('..')
        const id = await element.getAttribute('data-design-node')
        const system = (await element.getAttribute('data-type')) === 'system'
        if (system) {
          await expect(body.locator('.erp-chain-design__system-face')).toHaveCSS('stroke-dasharray', border === 'dashed' ? '9px, 6px' : 'none')
        } else {
          await expect(body).toHaveCSS('border-top-style', border)
        }
        assert.deepEqual(exportBorders[id], { type: system ? 'path' : 'rect', dashed: border === 'dashed', icons: 1 }, id)
      }
      await exceptions.uncheck()
      await chooseGranularity(page, '业务步骤')
      await chooseChainScope(page, '首款、结算与退款')
      await exceptions.check()
      const corrections = page.getByRole('checkbox', { name: '过账后纠正', exact: true })
      await corrections.check()
      await page.getByRole('button', { name: '图例与操作说明', exact: true }).click()
      const legend = page.getByRole('dialog', { name: '画布图例', exact: true })
      for (const [kind, example, label, dash] of [
        ['correction', '冲正后恢复未结余额', '过账后纠正', '9px, 4px, 2px, 4px'],
        ['exception', '驳回收付款', '异常分支', '8px, 5px'],
      ]) {
        const sample = legend.locator(`[data-legend-edge="${kind}"]`)
        await expect(sample).toHaveText(label)
        const color = await sample.evaluate((el) => getComputedStyle(el).color)
        const edge = page.locator(`[data-design-edge="${kind}"]`).filter({ hasText: example }).first()
        for (const group of [edge, sample]) {
          const path = group.locator('.erp-chain-design__edge')
          await expect(path).toHaveCSS('stroke-dasharray', dash)
          await expect(path).toHaveCSS('stroke', color)
          const fill = await path.evaluate((el) => {
            const id = el.getAttribute('marker-end').slice(5, -1)
            return getComputedStyle(document.getElementById(id).querySelector('path')).fill
          })
          assert.equal(fill, color)
        }
        await expect(edge.locator('text[data-route]')).toHaveCSS('fill', color)
      }
      await legend.press('Escape')
      await openExport()
      const financeSvg = (await exportFile('SVG')).toString()
      const pairs = await page.locator('[data-design-edge][data-continuation]').count()
      assert(pairs > 0)
      assert.equal(financeSvg.match(/<circle [^>]*r="11"/gu)?.length, pairs * 2)
      assert(financeSvg.includes('同号圆标'))
      assert.match(financeSvg, /data-export-edge="correction"[^]*?stroke-dasharray="9 4 2 4" marker-end="url\(#export-arrow-correction\)"/u)
      assert(financeSvg.includes('>过账后纠正</text>'))
      await corrections.uncheck()
      await expect(page.locator('[data-design-edge="correction"]')).toHaveCount(0)
      await expect(page.locator('[data-design-edge="exception"]').first()).toBeVisible()
      await exceptions.uncheck()
      await chooseChainScope(page, '采购下单到入库应付')
      const impact = page.getByRole('checkbox', { name: '横切影响', exact: true })
      await impact.check()
      await page.getByRole('checkbox', { name: '主线' }).uncheck()
      await expect(page.locator('[data-design-node]')).toHaveCount(0)
      await openExport()
      const impactSvg = (await exportFile('SVG')).toString()
      assert(impactSvg.includes('本链上下游（1）'))
      assert(impactSvg.includes('上游 盘点、调拨与库存调整：横切修正采购库存') && !impactSvg.includes('NaN') && !impactSvg.includes('Infinity'))
      await impact.uncheck()
      await expect(page.getByRole('button', { name: '上下游关系图', exact: true })).toHaveCount(0)
      await page.getByRole('checkbox', { name: '异常与回接' }).check()
      await openExport()
      const handoffSvg = (await exportFile('SVG')).toString()
      assert(handoffSvg.includes('本链上下游（2）'))
      assert(handoffSvg.includes('下游 采购拒收处置：质检拒绝进入处置'))
      assert(handoffSvg.includes('上游 采购拒收处置：补换待收重新进入收货与检验'))
      assert(!handoffSvg.includes('用料批准后按厂商生成采购单'))
      await chooseGranularity(page, '链路概览')
      await expect(page.locator('[data-design-node]')).toHaveCount(1)
      await openExport()
      const singleOverviewSvg = (await exportFile('SVG')).toString()
      assert(singleOverviewSvg.includes('本链上下游（7）'))
      assert.equal((singleOverviewSvg.match(/data-export-relation=/gu) || []).length, 7)
      assert(singleOverviewSvg.includes('上游 销售受理到生产准备：用料批准后按厂商生成采购单'))
      await page.getByRole('button', { name: '全屏探索', exact: true }).click()
      await openExport()
      await page.getByRole('checkbox', { name: '附带图例', exact: true }).press('Escape')
      await expect(page.getByRole('dialog', { name: '导出当前范围', exact: true })).toBeHidden()
      await expect(page.getByRole('dialog', { name: '流程探索全屏', exact: true })).toBeVisible()
      await page.getByRole('button', { name: '退出全屏', exact: true }).click()
      await chooseChainScope(page, '业务全流程地图')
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
      assert.equal(localGeometry.filter(({ kind }) => kind === 'exception').length, 2)
      assert(localGeometry.every(({ format, label, rounded }) => format.startsWith('M ') && label && rounded))
      assert(localGeometry.some(({ kind, fill }) => kind === 'known' && fill === 'white' && fill !== darkFill))
      for (const { label, fill, ink } of localGeometry) {
        assertReadableOnBackground(ink, fill === 'white' ? '#ffffff' : fill, `浅色导出「${label}」`)
      }
      const supplies = localGeometry.filter(({ kind }) => kind === 'supplies').map(({ fill, ink, border, line }) => [fill, ink, border, line])
      assert.equal(supplies.length, 2)
      assert.deepEqual(supplies[0], supplies[1], '导出保留供给关系语义色，两个出口不受临时选中影响')
      if (process.env.STYLE_L1_OUTPUT_DIR) await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/flow-explorer-neighbors-export.svg`, neighborsSvg)
      assert.deepEqual(await exportedRelations(neighborsSvg), expectedOverview, '打开单张卡片的面板后仍导出全部跨链关系')
      await page.emulateMedia({ colorScheme: 'light' })
      await chooseGranularity(page, '业务步骤')
      await page.getByRole('checkbox', { name: '主线', exact: true }).check()
      await page.getByRole('checkbox', { name: '异常与回接', exact: true }).uncheck()
      const normalRelations = new Set(DEV_FLOW_STATE_CATALOG.businessChainOverview.relations
        .filter(({ kind }) => kind === 'continues').map(({ key }) => key))
      const normalRows = expectedRelations.filter(([key]) => normalRelations.has(key))
      await openExport()
      const stepsSvg = (await exportFile('SVG')).toString()
      assert.deepEqual(await exportedRelations(stepsSvg), { title: `全图上下游（${normalRows.length}）`, rows: normalRows }, '全图业务步骤导出当前分类的跨链关系')
      await openExport()
      await assertNoHorizontalOverflow(page)
      assert.deepEqual(writes.get(page), [], '导出只生成本地文件，不调用业务写接口')
    },
  }
}
