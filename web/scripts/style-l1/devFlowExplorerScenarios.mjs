import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { expectCanvasFits } from './devBusinessChainDesignViewportScenarios.mjs'
import { layoutTrigger, grainControl, chooseChainScope, chooseGranularity, chooseLayout, searchWholeLibrary } from './devFlowExplorerControls.mjs'
import { createFlowExplorerExportScenario } from './devFlowExplorerExportScenario.mjs'
import { expectDiagramControlTooltip, verifyDiagramControlTooltips } from './diagramViewControlsAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertReadableOnBackground } from './colorAssertions.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'

const workingKey = 'plush-workbench:business-chain-design:working'
const readingKey = 'plush-workbench:business-chain-design:reading'
const recentDraft = {
  nodes: [{ id: 'node:purchase_order', x: 96, y: 80, manual: true }],
  edges: [],
  ideas: [{ text: '保留原来的阅读备注' }],
  presentation: { mode: 'all', highlightedRoles: [] },
}

export function createDevFlowExplorerScenarios({
  assert,
  assertNoHorizontalOverflow,
  startNoWriteAudit,
}) {
  const writes = new WeakMap()
  return [
    createFlowExplorerExportScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerReadingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerOverviewLanesScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerProductionRoutingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createFlowExplorerDenseFitScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    createSingleChainLayerFocusScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    {
      name: 'dev-flow-explorer-required-handoffs',
      path: '/__dev/flow-explorer',
      viewport: { width: 1280, height: 900 },
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const steps = DEV_FLOW_STATE_CATALOG.businessChains.flatMap((chain) =>
          chain.steps.filter(({ ports }) => ports.outcomeKind === 'requires').map((step) => ({ chain, step }))
        )
        assert(steps.length > 0)
        const dialog = page.getByRole('dialog', { name: '规则与验证', exact: true })
        for (const { chain, step } of steps) {
          const url = new URL('/__dev/flow-explorer', page.url())
          url.search = new URLSearchParams({ chain: chain.key, step: step.key, panel: 'rules' })
          await page.goto(url.href)
          const rules = dialog.getByRole('tab', { name: '办理规则', exact: true })
          await expect(rules).toHaveAttribute('aria-selected', 'true')
          const facts = dialog.locator('.erp-workbench-facts').first()
          const handoff = facts.locator(':scope > div').filter({ has: page.getByText('交接对象', { exact: true }) })
          const label = chain.nodes.find(({ key }) => key === step.toNodeKey).label
          await expect(handoff.locator('dd')).toContainText(label)
          await expect(facts.getByText('必需输入', { exact: true })).toBeVisible()
          await expect(facts.getByText('业务产出', { exact: true })).toHaveCount(0)
          assert.equal(await facts.locator('dd').evaluateAll((values, name) => values.filter((node) => node.textContent.trim().endsWith(name)).length, label), 1)
          if (step.key === 'sales_acceptance:requires:effective_bom') {
            await dialog.getByRole('tab', { name: '上下游与来源', exact: true }).click()
            const downstream = dialog.getByRole('heading', { name: '下游动作', exact: true }).locator('..')
            await expect(downstream).toContainText('没有可按已登记状态直接衔接的动作。')
            await downstream.getByText('同对象相关动作（2）', { exact: true }).click()
            await expect(downstream.getByRole('link', { name: '自动汇总用料并完成两级审核', exact: true })).toBeVisible()
            await expect(downstream.getByRole('link', { name: 'PMC 建单并显式发布，冻结 BOM 与路线', exact: true })).toBeVisible()
          }
        }
        assert.deepEqual(writes.get(page), [], '查阅交接对象只读取已登记数据')
      },
    },
    {
      name: 'dev-flow-explorer-navigation-desktop',
      path: '/__dev/flow-explorer',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        startNoWriteAudit(page, writes)
        await page.addInitScript(
          ({ key, draft }) => {
            if (!localStorage.getItem(key)) {
              localStorage.setItem(key, JSON.stringify({ draft }))
            }
          },
          { key: workingKey, draft: recentDraft }
        )
      },
      verify: async (page) => {
        const editor = page.getByRole('region', {
          name: '流程探索',
          exact: true,
        })
        const readWorking = () =>
          page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), workingKey)
        const tabs = editor.getByRole('tablist', { name: '流程探索视图', exact: true })
        const browse = tabs.getByRole('tab', { name: '业务地图', exact: true })
        const edit = tabs.getByRole('tab', { name: '设计草稿', exact: true })
        await expect(browse).toHaveAttribute('aria-selected', 'true')
        await expect(editor.locator('[data-design-node^="map:"]')).toHaveCount(11)
        await expect(
          editor.locator('header.erp-dev-page-header').getByRole('heading', { name: '流程探索', level: 1 })
        ).toBeVisible()
        await expect(
          page.getByRole('link', { name: '流程探索', exact: true })
        ).toHaveAttribute('aria-current', 'page')
        const labels = await page
          .getByRole('group', { name: '业务梳理工作入口', exact: true })
          .getByRole('link')
          .allTextContents()
        assert.deepEqual(labels, ['能力与变更', '流程探索', '规则与事实', '岗位与任务'])
        await expect(editor.getByRole('combobox', { name: '选择收藏视图' })).toHaveCount(0)
        await assertCompactExplorerLayout(page, editor, assert, assertNoHorizontalOverflow)
        const search = editor.getByRole('textbox', { name: '搜索链路或业务节点', exact: true })
        await search.fill('销售')
        await search.press('Enter')
        await expect(editor.getByRole('group', { name: '匹配链路' })).toContainText('销售受理到生产准备')
        await expect(editor.getByRole('button', { name: /^加入：/u })).toHaveCount(0)
        const readingSurface = editor.locator('.erp-chain-design__surface')
        await editor.getByRole('button', { name: '缩小画布', exact: true }).click()
        const readingCamera = await readingSurface.evaluate((element) => element.style.transform)
        const reading = await page.evaluate((key) => sessionStorage.getItem(key), readingKey)
        await search.fill('销售订单')
        await browse.press('End')
        await expect(edit).toBeFocused()
        await expect(edit).toHaveAttribute('aria-selected', 'true')
        await expect(layoutTrigger(editor)).toContainText('业务泳道')
        await expect(editor.locator('.erp-chain-design__lane[data-domain="purchase"]')).toBeVisible()
        await expect(
          editor.getByRole('button', {
            name: '查看节点：采购订单',
            exact: true,
          })
        ).toBeVisible()
        await searchWholeLibrary(editor)
        await editor
          .getByRole('button', { name: '加入：预留现有成品', exact: true })
          .click()
        await editor
          .getByRole('button', { name: '关闭画布说明', exact: true })
          .click()
        const workingBefore = await readWorking()
        await browse.click()
        await expect(search).toHaveValue('销售订单')
        await expect(editor.getByRole('group', { name: '匹配链路' })).toContainText('销售受理到生产准备')
        assert.equal(await readingSurface.evaluate((element) => element.style.transform), readingCamera)
        await expect(editor.getByRole('button', { name: '撤销', exact: true })).toHaveCount(0)
        await expect(editor.getByRole('button', { name: /^从.+拖出连线$/u })).toHaveCount(0)
        await editor.getByRole('button', { name: '平移画布，使用方向键移动视图' }).press('Control+z')
        assert.deepEqual(await readWorking(), workingBefore)
        assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), readingKey), reading)
        const orderResult = editor.getByRole('complementary', { name: '业务节点查找结果' }).getByRole('button', { name: '查看：销售订单', exact: true })
        await orderResult.click()
        await edit.click()
        await browse.click()
        await editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
        await expect(orderResult).toBeFocused()
        await edit.click()
        await expect(editor.getByRole('button', { name: '撤销', exact: true })).toBeEnabled()
        assert.deepEqual(await readWorking(), workingBefore)
        await browse.click()
        await page.getByLabel('业务地图视图', { exact: true }).getByText('订单履约', { exact: true }).click()
        await expect(page.getByRole('tab', { name: '订单全流程', exact: true })).toHaveAttribute('aria-selected', 'true')
        await page.getByLabel('业务地图视图', { exact: true }).getByText('链路图', { exact: true }).click()
        await expect(
          editor.getByRole('status', { name: '视图保存状态' })
        ).toHaveCount(0)
        assert.deepEqual(await readWorking(), workingBefore)
        await page.reload()
        await expect(editor).toBeVisible()
        assert.deepEqual(await readWorking(), workingBefore)

        await page.goto(new URL(
          '/__dev/status-flows?view=chain&chain=all&flow_stage=incoming_quality&flow_role=purchase',
          page.url()
        ).href)
        const opener = page.getByRole('link', { name: '在流程探索中查看链路', exact: true })
        await expect(opener).toHaveAttribute('href', '/__dev/flow-explorer?chain=purchase_to_inventory')
        await opener.scrollIntoViewIfNeeded()
        const source = new URL(page.url())
        await opener.click()
        const purchaseScope = editor.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })
        await expect(purchaseScope).toBeVisible()
        await chooseLayout(editor, '业务泳道')
        await expect(layoutTrigger(editor)).toContainText('业务泳道')
        await expect(editor.locator('.erp-chain-design__lane[data-domain="purchase"]')).toBeVisible()
        await expect(page).toHaveURL(/\/__dev\/flow-explorer$/u)
        const overviewShortcut = editor.getByRole('heading', { name: '流程探索', level: 1 })
          .getByRole('button', { name: '流程探索，返回业务全流程地图', exact: true })
        const overviewScope = editor.getByRole('button', { name: '流程范围：业务全流程地图', exact: true })
        const overviewGrain = grainControl(editor).getByRole('radio', { name: '链路概览', exact: true })
        await overviewShortcut.focus()
        await expect(page.getByRole('tooltip', { name: '返回业务全流程地图' })).toBeVisible()
        await overviewShortcut.press('Enter')
        await expect(overviewScope).toBeVisible()
        await expect(overviewGrain).toBeChecked()
        await expect(overviewShortcut).toBeFocused()
        await overviewShortcut.click()
        await editor.getByRole('button', { name: '返回来处', exact: true }).click()
        await expect(purchaseScope).toBeVisible()
        await page.getByRole('button', { name: '返回 订单全流程', exact: true }).click()
        await expect(page).toHaveURL(source.href)
        await expect(opener).toBeFocused()
        await opener.click()
        await expect(editor).toBeVisible()
        await expect.poll(() => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)).map.scope, readingKey)).toBe('whole')
        const restored = (await readWorking()).draft
        assert.deepEqual(restored.nodes.find((node) => node.id === 'node:purchase_order'), recentDraft.nodes[0])
        assert.equal(Object.hasOwn(restored, 'ideas'), false, '旧备注随恢复后的视图移除')

        await page.goto(new URL('/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_receipt', page.url()).href)
        const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
        const lanes = canvas.locator('.erp-chain-design__lane')
        const focusPositions = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)).map.focusPositions, readingKey)
        await expect(page).toHaveURL(/\/__dev\/flow-explorer$/u)
        await expect(canvas).toHaveAttribute('data-map-scope', 'local')
        await expect(layoutTrigger(editor)).toContainText('业务泳道')
        await expect(lanes).toHaveCount(3)

        await chooseLayout(editor, '阶段排布')
        await expect(lanes).toHaveCount(0)
        const stagePositions = await focusPositions()
        await page.reload()
        await expect(layoutTrigger(editor)).toContainText('阶段排布')
        assert.deepEqual(await focusPositions(), stagePositions)

        await page.evaluate((key) => {
          const draft = JSON.parse(sessionStorage.getItem(key))
          delete draft.presentation.layout
          sessionStorage.setItem(key, JSON.stringify(draft))
        }, readingKey)
        await page.reload()
        await expect(layoutTrigger(editor)).toContainText('业务泳道')
        await expect(lanes).toHaveCount(3)
        await expect.poll(focusPositions).not.toEqual(stagePositions)
        await assertNoHorizontalOverflow(page)
        assert.deepEqual(writes.get(page), [], '探索与保存只使用浏览器视图存储')
      },
    },
  ]
}

function createSingleChainLayerFocusScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-single-chain-layer-focus',
    path: '/__dev/flow-explorer',
    viewport: { width: 1920, height: 960 },
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const canvas = page.getByRole('region', { name: '流程探索画布', exact: true })
      const nodes = canvas.locator('[data-design-node]')
      const edges = canvas.locator('[data-design-edge]')
      const direct = canvas.locator('[data-direct-relation]')
      const surface = canvas.locator('.erp-chain-design__surface')
      const transform = () => surface.evaluate((element) => element.style.transform)
      const scale = () => surface.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)
      const showAll = page.getByRole('button', { name: '显示全部关系', exact: true })
      const back = page.getByRole('button', { name: '返回原位置', exact: true })
      const legendTrigger = page.getByRole('button', { name: '图例与操作说明', exact: true })
      const legend = page.getByRole('dialog', { name: '画布图例', exact: true })
      const current = legend.locator('[data-current-legend]')
      const openLegend = () => legendTrigger.click()
      const closeLegend = async () => {
        await legend.press('Escape')
        await expect(legendTrigger).toBeFocused()
      }
      const legendKeys = () => current.evaluate((element) => Object.fromEntries(
        ['domain', 'outline', 'marker', 'edge', 'caption'].map((key) => [key,
          [...new Set([...element.querySelectorAll(`[data-legend-${key}]`)].map((item) => item.getAttribute(`data-legend-${key}`) || 'true'))].sort(),
        ]),
      ))
      const exportLegend = async (expected) => {
        await page.getByRole('button', { name: '导出当前范围', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          dialog.getByRole('button', { name: '导出 SVG', exact: true }).click(),
        ])
        const svg = await fs.readFile(await download.path(), 'utf8')
        for (const [key, values] of Object.entries(expected)) {
          const exported = [...svg.matchAll(new RegExp(`data-export-legend-${key}="([^"]+)"`, 'gu'))].map((match) => match[1]).sort()
          assert.deepEqual(exported, values, `当前图例和导出图例的 ${key} 一致`)
        }
        await dialog.press('Escape')
        return svg
      }

      for (const width of [1920, 1280]) {
        await page.setViewportSize({ width, height: 960 })
        await page.evaluate((key) => sessionStorage.removeItem(key), readingKey)
        if (width === 1920) {
          await canvas.getByRole('button', { name: '查看步骤：首款、结算与退款', exact: true }).click()
        } else {
          await page.goto(new URL('/__dev/flow-explorer?chain=finance_payment_and_reversal', page.url()).href)
        }
        await expect(canvas).toHaveAttribute('data-view-mode', 'all')
        await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline')
        await expect(layoutTrigger(page)).toContainText('阶段排布')
        await expect(nodes).toHaveCount(16)
        await expect(edges).toHaveCount(18)
        await expectCanvasFits(page)
        await expect(canvas).toHaveAttribute('data-direction', width === 1920 ? 'TB' : 'LR')
        if (width === 1920) await expect.poll(scale).toBeGreaterThan(0.8)
        const fitWidth = page.getByRole('button', { name: '适配画布宽度', exact: true })
        await fitWidth.click()
        await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(scale).toBeGreaterThan(0.75)
        await page.getByRole('button', { name: '适应画布全图', exact: true }).click()
        await expectCanvasFits(page)
        await openLegend()
        await expect(current.locator('[data-legend-edge]')).toHaveCount(1)
        await expect(current.locator('[data-legend-edge="known"]')).toBeVisible()
        await expect(current.locator('[data-legend-domain="finance"]')).toBeVisible()
        await expect(current.locator('[data-legend-domain]')).toHaveCount(1)
        const mainLegend = await legendKeys()
        await legend.getByText('查看完整图例', { exact: true }).click()
        const complete = legend.locator('[data-complete-legend]')
        await expect(complete.locator('[data-legend-domain]')).toHaveCount(8)
        await expect(complete.locator('[data-legend-edge="unknown"]')).toBeVisible()
        assert.deepEqual(await legendKeys(), mainLegend, '展开完整图例不改变当前图例')
        await closeLegend()

        const payment = canvas.getByRole('button', { name: '查看节点：收付款单', exact: true })
        const paymentId = 'node:finance_payment'
        const readingScale = await scale()
        if (width === 1920) await payment.click()
        else await payment.press('Enter')
        await expect(payment).toHaveAttribute('aria-pressed', 'true')
        const nodeDetails = page.getByRole('dialog', { name: '收付款单', exact: true })
        await expect(nodeDetails).toBeVisible()
        await expect(nodeDetails).toContainText('画布直接连线 · 上游 2 条 · 下游 4 条')
        await expect(direct).toHaveCount(6)
        assert.deepEqual((await direct.evaluateAll((relations, id) => relations.map((edge) => ({
          direction: edge.dataset.edgeTo === id ? 'upstream' : 'downstream',
          label: edge.getAttribute('aria-label'),
        })), paymentId)).sort((a, b) => a.label.localeCompare(b.label)), [
          { direction: 'upstream', label: '查看连线：过账并核销收付款 → 收付款单' },
          { direction: 'upstream', label: '查看连线：撤销首款抵扣 → 收付款单' },
          { direction: 'downstream', label: '查看连线：收付款单 → 登记余额退款' },
          { direction: 'downstream', label: '查看连线：收付款单 → 结算款核销结果' },
          { direction: 'downstream', label: '查看连线：收付款单 → 抵扣订单首款' },
          { direction: 'downstream', label: '查看连线：收付款单 → 冲正收付款' },
        ].sort((a, b) => a.label.localeCompare(b.label)))
        await expect(canvas.locator('[data-reading-neighbor]')).toHaveCount(6)
        assert(await canvas.locator('[data-design-edge][data-muted]').count() > 0)
        assert.equal(await scale(), readingScale, '展开节点详情保留读图比例')

        const correctionControl = canvas.getByRole('button', { name: '查看连线：收付款单 → 冲正收付款', exact: true })
        await correctionControl.press('Enter')
        const edgeDetails = page.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(edgeDetails).toContainText('冲正收付款')
        await expect(direct).toHaveCount(6)
        await edgeDetails.press('Escape')
        await expect(nodeDetails).toBeVisible()

        await page.getByRole('button', { name: '放大画布', exact: true }).click()
        const pan = canvas.getByRole('button', { name: '平移画布，使用方向键移动视图', exact: true })
        await pan.press('ArrowRight')
        await pan.press('ArrowDown')
        const originalTransform = await transform()
        await showAll.press('Enter')
        await expect(nodes).toHaveCount(23)
        await expect(edges).toHaveCount(30)
        await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline exception correction')
        await expect(nodeDetails).toHaveCount(0)
        await expect.poll(transform).not.toBe(originalTransform)
        await openLegend()
        await expect(current.locator('[data-legend-edge="exception"]')).toBeVisible()
        await expect(current.locator('[data-legend-edge="correction"]')).toBeVisible()
        await expect(current.locator('[data-legend-edge="unknown"]')).toHaveCount(0)
        await expect(current.locator('[data-legend-marker="exception"]')).toBeVisible()
        const allLegend = await legendKeys()
        await closeLegend()
        if (width === 1920) await exportLegend(allLegend)
        const creditNote = canvas.getByRole('button', { name: '查看节点：红冲单', exact: true })
        await creditNote.press('Enter')
        const creditNoteDetails = page.getByRole('dialog', { name: '红冲单', exact: true })
        await expect(creditNoteDetails).toContainText('画布直接连线 · 上游 1 条 · 下游 3 条')
        for (const target of ['余额结清结果', '撤销账款红冲', '未结应收 / 应付']) {
          const relation = canvas.getByRole('button', { name: `查看连线：红冲单 → ${target}`, exact: true })
          await expect(relation).toHaveAttribute('data-direct-relation', 'true')
        }
        const branches = await direct.evaluateAll((relations) => relations.filter((edge) => edge.dataset.edgeFrom === 'node:finance_credit_note').map((edge) => {
          const p = edge.querySelector('.erp-chain-design__edge-hit').getPointAtLength(0)
          return `${p.x},${p.y}`
        }))
        assert.equal(new Set(branches).size, 3, '红冲单三个出口各自从独立接点出发')
        await creditNoteDetails.press('Escape')
        await back.press('Enter')
        await expect(payment).toHaveAttribute('aria-pressed', 'true')
        await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline')
        await expect(direct).toHaveCount(6)
        await expect.poll(transform).toBe(originalTransform)
        await nodeDetails.press('Escape')
        await expect(payment).toBeFocused()
        await expect(direct).toHaveCount(0)
        await expect(edges).toHaveCount(18)
        await openLegend()
        assert.deepEqual(await legendKeys(), mainLegend, '返回后的筛选和镜头对应原图例')
        await closeLegend()

        await showAll.click()
        await chooseChainScope(page, '采购拒收处置')
        await expect(nodes).toHaveCount(9)
        await expect(edges).toHaveCount(8)
        await expect(canvas).toHaveAttribute('data-view-mode', 'all')
        await expect(canvas).toHaveAttribute('data-reading-layers', 'exception')
        await expect(showAll).toBeDisabled()
        await expectCanvasFits(page)
        await expect.poll(scale).toBeGreaterThan(0.78)
        await assertNoHorizontalOverflow(page)
      }
      await chooseChainScope(page, '采购下单到入库应付')
      await chooseGranularity(page, '节点明细')
      const purchaseLink = (source, target) => canvas.getByRole('button', { name: `查看连线：${source} → ${target}`, exact: true })
      const reference = purchaseLink('来料检验记录', 'IQC 确认本行检验通过')
      const update = purchaseLink('IQC 确认本行检验通过', '合格行待入库')
      const handoff = purchaseLink('合格行待入库', '仓库确认本次合格行入库')
      const post = purchaseLink('仓库确认本次合格行入库', '已入库的合格批次')
      await expect(reference).toHaveAttribute('data-relation-cue', 'reference')
      await expect(update).toHaveAttribute('data-relation-cue', 'continuation')
      await expect(handoff).toHaveAttribute('data-relation-cue', 'handoff')
      await expect(post).toHaveAttribute('data-relation-cue', 'continuation')
      for (const [line, cue, detail] of [
        [reference, '引用', '前置条件'],
        [update, '接续 · 更新仓库待办', '库存由仓库另行确认'],
        [handoff, '接手 · 仓库确认入库', '必须由仓库确认才写库存'],
        [post, '接续 · 写入库存流水', '写入逐行 IN 流水'],
      ]) {
        await expect(line.locator('text[data-route]')).toHaveText(cue)
        await line.press('Enter')
        const dialog = page.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(dialog.getByRole('region', { name: '连线含义' })).toContainText(detail)
        await dialog.press('Escape')
      }
      await openLegend()
      for (const cue of ['reference', 'handoff', 'continuation']) {
        await expect(current.locator(`[data-legend-edge="${cue}"]`)).toBeVisible()
      }
      const purchaseLegend = await legendKeys()
      await closeLegend()
      const svg = await exportLegend(purchaseLegend)
      for (const cue of ['reference', 'handoff', 'continuation']) assert(svg.includes(`data-export-edge="${cue}"`), cue)
      await chooseGranularity(page, '业务步骤')
      await openLegend()
      const renderedKinds = await edges.evaluateAll((items) => [...new Set(items.map((item) => item.dataset.edgeTone))].sort())
      assert.deepEqual((await legendKeys()).edge, renderedKinds, '切换粒度后图例取自实际连线')
      await closeLegend()
      await chooseChainScope(page, '首款、结算与退款')
      await chooseGranularity(page, '业务步骤')
      await chooseLayout(page, '业务泳道')
      const exceptions = page.getByRole('checkbox', { name: '异常与回接', exact: true })
      if (!(await exceptions.isVisible())) await page.locator('[data-picker="layers"]').click()
      await exceptions.check()
      await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline exception')
      await page.reload()
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline exception')
      await expect(layoutTrigger(page)).toContainText('业务泳道')
      assert.deepEqual(writes.get(page), [], '关系层、详情和返回只读取流程目录')
    },
  }
}

function createFlowExplorerProductionRoutingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-production-routing',
    path: '/__dev/flow-explorer?chain=production_to_inventory',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      await chooseGranularity(editor, '业务步骤')
      await chooseLayout(editor, '业务泳道')
      const canvas = page.getByRole('region', { name: '流程探索画布', exact: true })
      const fit = editor.getByRole('button', { name: '适应画布全图', exact: true })
      const exception = editor.getByRole('checkbox', { name: '异常与回接', exact: true })
      const forward = canvas.getByRole('button', { name: '查看连线：调整数量或换料 → 复查物料齐套', exact: true })
      const back = canvas.getByRole('button', { name: '查看连线：复查物料齐套 → 调整数量或换料', exact: true })
      const close = editor.getByRole('button', { name: '关闭画布说明', exact: true })
      const detail = editor.getByRole('dialog', { name: '接入条件', exact: true })
      const readEdge = (edge) => edge.evaluate((group) => {
        const path = group.querySelector('.erp-chain-design__edge')
        const hit = group.querySelector('.erp-chain-design__edge-hit')
        const leader = group.querySelector('.erp-chain-design__outlet-leader')
        const label = group.querySelector('.erp-chain-design__edge-label')
        const text = label.querySelector('text')
        const rect = label.getBoundingClientRect()
        const viewport = group.closest('.erp-chain-design__viewport').getBoundingClientRect()
        const transform = hit.getScreenCTM()
        const center = new DOMPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).matrixTransform(transform.inverse())
        const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
        const surface = group.closest('.erp-chain-design__surface')
        const cards = [...surface.querySelectorAll('[data-design-node]')].map((node) => node.getBoundingClientRect())
        const otherLabels = [...surface.querySelectorAll('[data-readable-label]')].filter((other) => other !== label).map((other) => other.getBoundingClientRect())
        const leaderAnchor = new DOMPoint(leader.x1.baseVal.value, leader.y1.baseVal.value)
        const leaderTip = new DOMPoint(leader.x2.baseVal.value, leader.y2.baseVal.value)
        const samples = Array.from({ length: 12 }, (_, index) => {
          const t = index / 11
          return new DOMPoint(leaderAnchor.x + (leaderTip.x - leaderAnchor.x) * t, leaderAnchor.y + (leaderTip.y - leaderAnchor.y) * t).matrixTransform(transform)
        })
        return {
          d: path.getAttribute('d'),
          caption: text.textContent,
          mode: label.dataset.labelPlacement,
          onLine: hit.isPointInStroke(center),
          leaderOnLine: Math.hypot(leaderAnchor.x - leaderTip.x, leaderAnchor.y - leaderTip.y) > 0 && hit.isPointInStroke(leaderAnchor),
          leaderClear: cards.every((card) => samples.every(({ x, y }) => x <= card.left || x >= card.right || y <= card.top || y >= card.bottom)),
          pixels: transform.a * parseFloat(getComputedStyle(text).fontSize),
          scale: transform.a,
          height: rect.height,
          radius: label.querySelector('rect').rx.baseVal.value * transform.a,
          border: getComputedStyle(label.querySelector('rect')).stroke,
          visible: rect.width > 0 && rect.left >= viewport.left - 1 && rect.right <= viewport.right + 1 &&
            rect.top >= viewport.top - 1 && rect.bottom <= viewport.bottom + 1,
          clear: [...cards, ...otherLabels].every((other) => !intersects(rect, other)),
          color: getComputedStyle(text).fill,
          background: getComputedStyle(label.querySelector('rect')).fill,
        }
      })
      const verifyLabels = async ({ inline = true } = {}) => {
        const pair = await Promise.all([readEdge(forward), readEdge(back)])
        assert.deepEqual(pair.map(({ caption }) => caption), ['按新计划重查', '仍需调整'])
        for (const edge of pair) {
          assert(edge.visible && edge.clear && Math.abs(edge.pixels - 12 * edge.scale) < 0.1, JSON.stringify(edge))
          assert(Math.abs(edge.height - 28 * edge.scale) < 0.2 && Math.abs(edge.radius - 14 * edge.scale) < 0.2 && edge.border !== 'none', JSON.stringify(edge))
          if (inline || edge.mode === 'inline') assert(edge.mode === 'inline' && edge.onLine, JSON.stringify(edge))
          else assert(edge.mode === 'callout' && edge.leaderOnLine && edge.leaderClear, JSON.stringify(edge))
          assertReadableOnBackground(edge.color, edge.background, edge.caption)
        }
        return pair
      }
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await exception.check()
      await fit.click()
      await verifyLabels({ inline: false })
      await chooseGranularity(editor, '节点明细')
      await editor.getByRole('button', { name: '显示全部关系', exact: true }).click()
      await fit.click()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(25)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(27)
      await expect(canvas.getByRole('button', { name: '查看连线：复查物料齐套 → 物料齐套结果', exact: true })).toHaveAttribute('data-design-edge', 'exception')
      const directScale = await canvas.locator('.erp-chain-design__surface').evaluate((element) =>
        new DOMMatrix(getComputedStyle(element).transform).a)
      assert(directScale > 0.30, `生产单链直达节点明细的适应比例 ${directScale}`)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-routing-direct-nodes.png` })
      await chooseGranularity(editor, '业务步骤')
      await editor.getByRole('checkbox', { name: '过账后纠正', exact: true }).uncheck()
      await chooseLayout(editor, '阶段排布')
      const direction = editor.locator('[data-diagram-layout-action="toggle"]')
      if (await canvas.getAttribute('data-direction') === 'TB') await direction.click()
      await expect(canvas).toHaveAttribute('data-direction', 'LR')
      await fit.click()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(13)
      const stage = await verifyLabels()
      await expect(canvas.locator('[data-chain-stage-caption]')).toHaveText(['物料齐套与计划调整', '生产执行与入库'])
      const auxiliary = await canvas.locator('[data-readable-label]').allTextContents()
      assert.deepEqual(auxiliary.sort(), ['仍需调整', '按新计划重查', '有余料', '检验合格'].sort())
      await expect(canvas.locator('[data-readable-label][data-label-placement="inline"]')).toHaveCount(4)
      assert.match(stage[0].d, /^M .+ H [^ ]+$/u)
      assert.equal(stage[1].d.match(/ Q /gu)?.length, 2)
      assert.equal(await canvas.locator('[data-design-edge] .erp-chain-design__edge').evaluateAll(
        (paths) => paths.filter((path) => path.getAttribute('d').includes(' Q ')).length
      ), 1)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-routing-desktop.png` })

      await forward.locator('text').click()
      await expect(detail).toContainText('调整成功后按当前生产单版本重读有效材料与可见库存')
      await close.click()
      await back.focus()
      await back.press('Enter')
      await expect(detail).toContainText('生产行未分派、未开工且无委外承诺')
      await close.click()

      await direction.click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      const vertical = await verifyLabels()
      assert.match(vertical[0].d, /^M .+ V [^ ]+$/u)
      await direction.click()
      await expect(canvas).toHaveAttribute('data-direction', 'LR')
      assert.deepEqual((await verifyLabels()).map(({ d }) => d), stage.map(({ d }) => d))

      const exportImage = async (format) => {
        await editor.getByRole('button', { name: '导出当前范围', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          dialog.getByRole('button', { name: `导出 ${format}`, exact: true }).click(),
        ])
        await expect(dialog).toBeHidden()
        return fs.readFile(await download.path())
      }
      const svg = (await exportImage('SVG')).toString()
      for (const { caption, d } of stage) {
        assert(svg.includes(`d="${d}"`), '导出保留当前画布的同一路径')
        assert(svg.includes(`>${caption}</text>`), '导出保留对应方向的标签')
      }
      assert(svg.includes('>物料齐套与计划调整</text>') && svg.includes('>生产执行与入库</text>'))
      assert(svg.includes('>有余料</text>') && svg.includes('>检验合格</text>'))
      const png = await exportImage('PNG')
      const dimensions = svg.match(/<svg[^>]+width="(\d+)" height="(\d+)"/u)
      assert(dimensions)
      assert.equal(png.readUInt32BE(16), Number(dimensions[1]) * 2)
      assert.equal(png.readUInt32BE(20), Number(dimensions[2]) * 2)
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/production-routing.svg`, svg)
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/production-routing.png`, png)
      }

      await page.emulateMedia({ colorScheme: 'dark' })
      await expect(page.locator('html')).toHaveAttribute('data-erp-theme', 'dark')
      await page.setViewportSize({ width: 480, height: 900 })
      await fit.click()
      await verifyLabels({ inline: false })
      await assertNoHorizontalOverflow(page)
      if (process.env.STYLE_L1_OUTPUT_DIR) await canvas.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/production-routing-narrow-dark.png` })
      assert.deepEqual(writes.get(page), [], '浏览和适应全图只改变本地视图')
    },
  }
}

function createFlowExplorerDenseFitScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-dense-fit',
    path: '/__dev/flow-explorer',
    viewport: { width: 1920, height: 874 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
      const fit = editor.getByRole('button', { name: '适应画布全图', exact: true })
      const width = editor.getByRole('button', { name: '适配画布宽度', exact: true })
      const surface = canvas.locator('.erp-chain-design__surface')
      const sectionLinks = canvas.getByRole('button', { name: /^查看单链：/u })
      const measure = () => surface.evaluate((element) => {
        const scale = new DOMMatrix(getComputedStyle(element).transform).a
        const area = element.parentElement.getBoundingClientRect()
        const frames = [...element.querySelectorAll('[data-chain-section]')].map((frame) => frame.getBoundingClientRect())
        const cards = [...element.querySelectorAll('[data-design-node]')].map((card) => card.getBoundingClientRect())
        const routes = [...element.querySelectorAll('[data-design-edge]')].map((edge) => edge.getBoundingClientRect())
        const names = [...element.querySelectorAll('[data-chain-section-trigger] strong')].map((name) => {
          const title = name.parentElement.getBoundingClientRect()
          return {
            pixels: parseFloat(getComputedStyle(name).fontSize) * scale,
            full: name.scrollWidth <= name.clientWidth + 1,
            clear: cards.every((card) => title.right <= card.left || title.left >= card.right || title.bottom <= card.top || title.top >= card.bottom),
          }
        })
        const visible = (selector) => [...element.querySelectorAll(selector)]
          .filter((node) => getComputedStyle(node).visibility === 'visible' && getComputedStyle(node).display !== 'none').length
        return {
          scale,
          transform: element.style.transform,
          detail: element.dataset.edgeLabelDetail,
          nodes: element.querySelectorAll('[data-design-node]').length,
          routes: routes.length,
          labels: visible('[data-readable-label]'),
          leaders: visible('.erp-chain-design__outlet-leader'),
          frames: frames.length,
          names,
          inView: [...frames, ...cards, ...routes].every((box) => box.left >= area.left - 1 && box.right <= area.right + 1 && box.top >= area.top - 1 && box.bottom <= area.bottom + 1),
          widthUse: (Math.max(...frames.map((frame) => frame.right)) - Math.min(...frames.map((frame) => frame.left))) / area.width,
        }
      })
      await expect(canvas.locator('[data-design-node]')).toHaveCount(11)
      await chooseGranularity(editor, '节点明细')
      await chooseLayout(editor, '业务泳道')
      const financePaymentPrefix = 'process:finance_payment_and_reversal:finance_payment_approval/approval_post:'
      const paymentRoute = (from, to) => canvas.locator(`[data-edge-from="${financePaymentPrefix}${from}"][data-edge-to="${financePaymentPrefix}${to}"]`)
      const assertPaymentRoutes = async () => {
        const approved = paymentRoute('approve_finance_payment', 'finance_payment_execution')
        const executed = paymentRoute('finance_payment_execution', 'post_finance_payment')
        await expect(approved).toHaveCount(1)
        await expect(executed).toHaveCount(1)
        await expect(approved).toHaveAccessibleName('查看连线：批准收付款 → 收付款执行')
        await expect(executed).toHaveAccessibleName('查看连线：收付款执行 → 过账并核销收付款')
        await expect(paymentRoute('approve_finance_payment', 'post_finance_payment')).toHaveCount(0)
      }
      const defaultView = await measure()
      assert.equal(defaultView.nodes, 123)
      assert.equal(defaultView.routes, 123)
      await assertPaymentRoutes()
      const handoffs = editor.getByRole('button', { name: '链路交接', exact: true })
      const direct = () => editor.getByRole('dialog', { name: '链路交接', exact: true }).getByRole('region', { name: '直接交接', exact: true })
      const closeDetails = editor.getByRole('button', { name: '关闭画布说明', exact: true })
      await handoffs.click()
      await expect(direct().getByRole('button')).toHaveCount(6)
      await expect(direct()).not.toContainText('合格材料供应生产')
      await expect.poll(async () => (await measure()).transform).toBe(defaultView.transform)
      await direct().getByRole('button').first().click()
      await expect(editor.getByRole('dialog', { name: '链路衔接', exact: true })).toBeVisible()
      await expect.poll(async () => (await measure()).transform).toBe(defaultView.transform)
      await closeDetails.click()
      await closeDetails.click()
      await expect.poll(async () => (await measure()).transform).toBe(defaultView.transform)
      const showAll = editor.getByRole('button', { name: '显示全部关系', exact: true })
      await showAll.click()
      await expect(showAll).toBeDisabled()
      const supply = editor.getByRole('checkbox', { name: '供给', exact: true })
      if (!await supply.isVisible()) await editor.locator('[data-picker="layers"]').click()
      await expect(supply).toBeChecked()
      const closeLayers = page.getByRole('button', { name: '关闭显示内容', exact: true })
      if (await closeLayers.isVisible()) await closeLayers.click()
      await handoffs.click()
      await expect(direct().getByRole('button')).toHaveCount(18)
      await expect(direct()).toContainText('合格材料供应生产')
      await closeDetails.click()
      await expect(sectionLinks).toHaveCount(11)
      const initial = await measure()
      assert.equal(initial.nodes, 198)
      assert.equal(initial.routes, 206)
      await assertPaymentRoutes()
      assert.equal(initial.detail, 'structure')
      assert(initial.inView && initial.widthUse > 0.62 && initial.scale > 0.13, JSON.stringify(initial))
      assert(initial.names.every(({ pixels, full, clear }) => Math.abs(pixels - 13) < 0.1 && full && clear), JSON.stringify(initial.names))
      for (let i = 0; i < 4; i++) {
        await fit.click()
        const view = await measure()
        assert.equal(view.transform, initial.transform, '反复适应全图不会缩小已取景的节点与路径')
        assert.equal(view.labels + view.leaders, 0)
      }
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await page.mouse.move(0, 0)
        await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/dense-details-fit.png` })
      }

      await width.click()
      assert((await measure()).scale >= initial.scale)
      await fit.click()
      assert.equal((await measure()).transform, initial.transform)
      const zoom = editor.getByRole('button', { name: '放大画布', exact: true })
      for (let i = 0; i < 9 && (await measure()).detail === 'structure'; i++) await zoom.click()
      const zoomed = await measure()
      assert.equal(zoomed.detail, 'inline')
      assert(zoomed.labels > 0 && zoomed.leaders === 0, JSON.stringify(zoomed))
      await editor.getByRole('button', { name: '重置画布为 100%', exact: true }).click()
      assert.equal((await measure()).detail, 'full')
      await fit.click()
      assert.equal((await measure()).transform, initial.transform)

      const production = sectionLinks.filter({ hasText: '生产执行、成品入库与包装' })
      await production.press('Enter')
      await expect(editor.getByRole('button', { name: '流程范围：生产执行、成品入库与包装', exact: true })).toBeVisible()
      await expect(canvas).toHaveAttribute('data-view-mode', 'all')
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await expect(surface).toHaveAttribute('data-edge-label-detail', 'full')
      await editor.getByRole('button', { name: '返回来处', exact: true }).click()
      await expect(production).toBeFocused()
      assert.equal((await measure()).transform, initial.transform)

      await editor.getByRole('button', { name: '导出当前范围', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('button', { name: '导出 SVG', exact: true }).click(),
      ])
      const svg = await fs.readFile(await download.path(), 'utf8')
      const content = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        const capsules = [...doc.querySelectorAll('[data-export-label] rect')]
        return {
          nodes: doc.querySelectorAll('[data-export-node]').length,
          edges: doc.querySelectorAll('[data-export-edge]').length,
          sections: doc.querySelectorAll('[data-export-chain-section]').length,
          labels: capsules.length,
          registeredHandoffs: doc.querySelectorAll('[data-export-relation]').length,
          returnLabels: [...doc.querySelectorAll('[data-export-label] text')].filter(({ textContent }) => textContent === '仍需调整').length,
          paymentRoutes: [...doc.querySelectorAll('[data-export-edge] > title')].map(({ textContent }) => textContent)
            .filter((title) => /^(批准收付款|收付款执行) → /u.test(title)).sort(),
          logicalSize: capsules.every((rect) => +rect.getAttribute('height') <= 32 && +rect.getAttribute('stroke-width') <= 1.01),
        }
      }, svg)
      assert.deepEqual(content, {
        nodes: 198, edges: 206, sections: 11, labels: 54, registeredHandoffs: 18, returnLabels: 1, logicalSize: true,
        paymentRoutes: ['批准收付款 → 收付款执行', '收付款执行 → 过账并核销收付款'],
      })
      assert.equal((await measure()).transform, initial.transform, '导出不调整当前镜头')
      if (process.env.STYLE_L1_OUTPUT_DIR) await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/dense-details.svg`, svg)

      await editor.locator('[data-diagram-layout-action="toggle"]').click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await fit.click()
      const vertical = await measure()
      assert(vertical.inView && vertical.nodes === 198 && vertical.frames === 11)
      assert(vertical.names.every(({ clear }) => clear), JSON.stringify(vertical.names))
      await fit.click()
      assert.equal((await measure()).transform, vertical.transform)
      await chooseGranularity(editor, '业务步骤')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      assert((await measure()).nodes < 198)
      await page.setViewportSize({ width: 520, height: 900 })
      await fit.click()
      await expect(sectionLinks).toHaveCount(11)
      const narrow = await measure()
      assert(narrow.inView && narrow.detail === 'structure' && narrow.scale > 0.04, JSON.stringify(narrow))
      assert(narrow.names.every(({ pixels }) => Math.abs(pixels - 13) < 0.1))
      await assertNoHorizontalOverflow(page)

      await page.setViewportSize({ width: 1280, height: 720 })
      await chooseChainScope(page, '首款、结算与退款')
      await chooseGranularity(editor, '节点明细')
      await chooseLayout(editor, '业务泳道')
      if (await showAll.isEnabled()) await showAll.click()
      await fit.click()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(23)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(30)
      const approvalNode = canvas.getByRole('button', { name: '查看节点：收付款审批', exact: true })
      const originalWidth = (await canvas.boundingBox()).width
      const originalCamera = (await measure()).transform
      await approvalNode.click()
      const approval = editor.getByRole('dialog', { name: '收付款审批', exact: true })
      await expect.poll(() => approvalNode.evaluate((node) => {
        const bounds = node.closest('.erp-chain-design__viewport').getBoundingClientRect()
        const box = node.getBoundingClientRect()
        return box.left >= bounds.left - 1 && box.right <= bounds.right + 1 && box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1
      })).toBe(true)
      await expect(approval.locator('[aria-label="节点办理总览"]')).toContainText('启动时登记的来源单据（收付款单）')
      await expect(approval.locator('[aria-label="节点办理总览"]')).toContainText('老板')
      const branches = approval.getByRole('region', { name: '审批分支', exact: true })
      for (const [decision, target, state, guard, successor] of [
        ['通过', '批准收付款', '待审批 → 已批准待入账', '审批人不得为创建人，流程节点、原因和 version 必须匹配。', '收付款执行'],
        ['驳回', '驳回收付款', '待审批 → 已退回', '审批人不得为创建人，必须提供退回原因并匹配当前 version。', '驳回结束'],
      ]) {
        const branch = branches.getByRole('button', { name: decision, exact: true })
        await expect(branch).toBeInViewport({ ratio: 1 })
        await branch.click()
        const relation = editor.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(relation).toContainText(target)
        await expect(relation.getByText(state, { exact: true })).toBeVisible()
        await expect(relation.getByRole('region', { name: '登记条件', exact: true })).toContainText(guard)
        await expect(relation.getByRole('region', { name: '后续登记结果', exact: true })).toContainText(successor)
        await expect(paymentRoute('finance_payment_approval', decision === '通过' ? 'approve_finance_payment' : 'reject_finance_payment')).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(async () => (await measure()).transform).toBe(originalCamera)
        await relation.getByRole('button', { name: '返回原节点', exact: true }).click()
      }
      const rules = approval.getByRole('button', { name: '规则与验证', exact: true })
      await expect(rules).toBeInViewport({ ratio: 1 })
      await rules.click()
      await page.getByRole('menuitem', { name: '创建收付款并审批', exact: true }).click()
      const verification = page.getByRole('dialog', { name: '规则与验证', exact: true })
      await expect(verification.getByRole('tab', { name: '办理规则', exact: true })).toBeVisible()
      await verification.press('Escape')
      await expect(verification).toBeHidden()
      await expect(rules).toBeFocused()
      await expect(approvalNode).toHaveAttribute('aria-pressed', 'true')
      assert((await canvas.boundingBox()).width < originalWidth, '侧栏打开后缩小可见区域')
      assert.equal((await measure()).transform, originalCamera, '侧栏打开时保留原图取景')

      const focusHere = approval.getByRole('button', { name: '聚焦此处', exact: true })
      await focusHere.click()
      await expect(canvas).toHaveAttribute('data-map-scope', 'local')
      const focusView = await measure()
      await approval.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(approvalNode).toBeFocused()
      await expect.poll(async () => (await measure()).scale).toBeCloseTo(focusView.scale, 5)
      const closedFocus = await measure()
      const approvedNode = canvas.getByRole('button', { name: '查看节点：批准收付款', exact: true })
      await approvedNode.press('Enter')
      const approved = editor.getByRole('dialog', { name: '批准收付款', exact: true })
      await expect(approved).toBeVisible()
      await expect.poll(async () => (await measure()).scale).toBeCloseTo(focusView.scale, 5)
      await approved.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(approvedNode).toBeFocused()
      await expect.poll(async () => (await measure()).transform).toBe(closedFocus.transform)
      await editor.getByRole('button', { name: '返回来处', exact: true }).click()
      await expect(approvalNode).toHaveAttribute('aria-pressed', 'true')
      await expect(focusHere).toBeFocused()
      await expect.poll(async () => (await measure()).transform).toBe(originalCamera)
      await approval.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(approvalNode).toBeFocused()
      await expect.poll(async () => (await canvas.boundingBox()).width).toBe(originalWidth)
      await expect.poll(async () => (await measure()).transform).toBe(originalCamera)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(30)

      const postingNode = canvas.getByRole('button', { name: '查看节点：过账并核销收付款', exact: true })
      const nodeDialog = (name) => editor.getByRole('dialog', { name, exact: true })
      const localPath = (dialog) => dialog.getByRole('region', { name: '节点上下游图', exact: true })
      const posting = nodeDialog('过账并核销收付款')
      await postingNode.click()
      const postingFacts = posting.locator('[aria-label="节点办理总览"]')
      await expect(postingFacts).toContainText('财务办理任务后由系统处理')
      await expect(postingFacts).toContainText('已批准待入账')
      await expect(postingFacts).toContainText('往来方、币种、金额、核销目标和 version 必须一致。')
      const postingPath = localPath(posting)
      const input = postingPath.getByRole('region', { name: '上游与输入', exact: true })
      const outputs = postingPath.getByRole('region', { name: '下游与产出', exact: true })
      const executionLink = input.getByRole('button', { name: /^收付款执行/u })
      const documentLink = outputs.getByRole('button', { name: /^收付款单/u })
      const endLink = outputs.getByRole('button', { name: /^收付款审批完成/u })
      await expect(postingPath.locator('[aria-current="true"]')).toHaveText('过账并核销收付款')
      await expect(input.getByRole('button')).toHaveCount(1)
      await expect(outputs.getByRole('button')).toHaveCount(2)
      await expect(documentLink).toContainText('业务单据')
      await expect(endLink).toContainText('业务结果')
      await expect.poll(() => outputs.evaluate((group) => {
        const cards = [...group.querySelectorAll('button')]
        const views = cards.map((button) => button.getBoundingClientRect())
        const panel = group.closest('.erp-chain-design__card-body').getBoundingClientRect()
        return {
          sameRow: views.length === 2 && Math.abs(views[0].top - views[1].top) < 1,
          labelsFit: cards.every((button) => {
            const title = button.querySelector('strong').getBoundingClientRect()
            const type = button.querySelector('small').getBoundingClientRect()
            return Math.max(title.top, type.top) < Math.min(title.bottom, type.bottom)
          }),
          belowPanel: Math.max(0, ...views.map((box) => Math.round(box.bottom - panel.bottom))),
        }
      })).toEqual({ sameRow: true, labelsFit: true, belowPanel: 0 })

      await executionLink.click()
      const execution = nodeDialog('收付款执行')
      await expect(localPath(execution).getByRole('region', { name: '上游与输入' })).toContainText('批准收付款')
      await expect(localPath(execution).getByRole('region', { name: '下游与产出' })).toContainText('过账并核销收付款')
      await execution.getByRole('button', { name: '返回原节点', exact: true }).click()
      await expect(executionLink).toBeFocused()

      await endLink.click()
      const completed = nodeDialog('收付款审批完成')
      await expect(localPath(completed)).toContainText('本次办理在此结束')
      await expect(localPath(completed).getByRole('region', { name: '下游与产出' })).toHaveCount(0)
      await completed.getByRole('button', { name: '返回原节点', exact: true }).click()
      await expect(endLink).toBeFocused()

      await documentLink.click()
      const payment = nodeDialog('收付款单')
      await localPath(payment).getByRole('button', { name: /^查看下游与产出/u }).click()
      const registeredOutputs = payment.getByRole('region', { name: '已登记下游' })
      await expect(registeredOutputs).toBeFocused()
      await expect(registeredOutputs).toContainText('冲正收付款')
      await expect(registeredOutputs.getByRole('button', { name: '显示直接关系：冲正收付款', exact: true })).toBeVisible()
      await payment.getByRole('button', { name: '返回原节点', exact: true }).click()
      await expect(documentLink).toBeFocused()

      await posting.getByRole('tab', { name: '接入规则', exact: true }).click()
      await expect(posting).toContainText('依据：首款、结算与退款 · 过账并核销收付款')
      await posting.getByRole('button', { name: '关闭画布说明', exact: true }).click()
      await expect(postingNode).toBeFocused()
      await expect.poll(async () => (await measure()).transform).toBe(originalCamera)

      await page.setViewportSize({ width: 520, height: 900 })
      await postingNode.press('Enter')
      await expect(localPath(posting).getByRole('region', { name: '下游与产出', exact: true }).getByRole('button')).toHaveCount(2)
      await assertNoHorizontalOverflow(page)
      await posting.press('Escape')
      await expect(posting).toBeHidden()
      await expect(postingNode).toBeFocused()
      await approvalNode.press('Enter')
      await expect(approval).toBeVisible()
      await expect(branches.getByRole('button', { name: '驳回', exact: true })).toBeVisible()
      await approval.press('Escape')
      await expect(approval).toBeHidden()
      await expect(approvalNode).toBeFocused()
      await assertNoHorizontalOverflow(page)

      await chooseChainScope(page, '销售受理到生产准备')
      await chooseGranularity(editor, '节点明细')
      await canvas.getByRole('button', { name: '查看节点：有效 BOM 版本', exact: true }).press('Enter')
      const requiredBOM = localPath(nodeDialog('有效 BOM 版本'))
      await expect(requiredBOM.getByRole('region', { name: '上游与输入' })).toHaveCount(0)
      await expect(requiredBOM.getByRole('region', { name: '引用此节点的动作' })).toContainText('完成订单工程资料')
      assert.deepEqual(writes.get(page), [], '取景、缩放与展开图仅改变本地阅读视图')
    },
  }
}

function createFlowExplorerOverviewLanesScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-overview-lanes-desktop',
    path: '/__dev/flow-explorer',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
      const nodePositions = () => canvas.locator('[data-design-node]').evaluateAll((nodes) => nodes.map((node) => ({ id: node.dataset.designNode, x: node.style.left, y: node.style.top })))
      const click = (name) => editor.getByRole('button', { name, exact: true }).click()
      const switchLayout = editor.locator('[data-diagram-layout-action="toggle"]')
      const fitAll = editor.getByRole('button', { name: '适应画布全图', exact: true })
      const controls = editor.getByRole('group', { name: '画布视图操作', exact: true })
      const edgePaths = () => canvas.locator('[data-design-edge] .erp-chain-design__edge').evaluateAll((paths) => paths.map((path) => path.getAttribute('d')))
      await page.setViewportSize({ width: 1280, height: 720 })
      await click('查看步骤：采购拒收处置')
      await click('查看节点：创建采购拒收处置')
      const nodeDetails = editor.getByRole('dialog', { name: '创建采购拒收处置', exact: true })
      const fixedActions = nodeDetails.locator('.erp-chain-design__card-actions')
      await expect(fixedActions.getByRole('button', { name: /查看.+的规则与验证/u })).toBeInViewport({ ratio: 1 })
      await click('显示直接下游')
      await click('返回来处')
      await editor.getByLabel('业务地图关系', { exact: true }).getByText(/^全部跨链关系/u).click()
      const visibleOverview = () => canvas.evaluate((area) => {
        const bounds = area.getBoundingClientRect()
        const contains = ({ left, right, top, bottom }) =>
          left >= bounds.left && top >= bounds.top && right <= bounds.right && bottom <= bounds.bottom
        const visible = (selector) => [...area.querySelectorAll(selector)].filter((element) =>
          getComputedStyle(element).visibility === 'visible' && contains(element.getBoundingClientRect())).length
        const marker = area.querySelector('[data-design-arrow]')
        const arrowBox = marker.querySelector('path').getBBox()
        const { width, height } = marker.viewBox.baseVal
        const markerScale = Math.min(marker.markerWidth.baseVal.value / width, marker.markerHeight.baseVal.value / height)
        const xOffsets = [arrowBox.x, arrowBox.x + arrowBox.width].map((x) => (x - marker.refX.baseVal.value) * markerScale)
        const yOffsets = [arrowBox.y, arrowBox.y + arrowBox.height].map((y) => (y - marker.refY.baseVal.value) * markerScale)
        const arrows = [...area.querySelectorAll('[data-design-edge] > path[marker-end]')].filter((path) => {
          const length = path.getTotalLength()
          const end = path.getPointAtLength(length)
          const before = path.getPointAtLength(Math.max(0, length - 1))
          const angle = Math.atan2(end.y - before.y, end.x - before.x)
          const stroke = Number.parseFloat(getComputedStyle(path).strokeWidth)
          const matrix = path.getScreenCTM()
          return xOffsets.every((x) => yOffsets.every((y) => {
            const point = new DOMPoint(end.x + stroke * (x * Math.cos(angle) - y * Math.sin(angle)),
              end.y + stroke * (x * Math.sin(angle) + y * Math.cos(angle))).matrixTransform(matrix)
            return contains({ left: point.x, right: point.x, top: point.y, bottom: point.y })
          }))
        }).length
        return { cards: visible('[data-design-node^="map:"]'), labels: visible('[data-readable-label]'), arrows }
      })
      for (const width of [1280, 640]) {
        if (width !== 1280) await page.setViewportSize({ width, height: 720 })
        await expect.poll(visibleOverview, { message: `${width}px 自动取景适配全部关系内容` }).toEqual({ cards: 11, labels: 18, arrows: 18 })
        await assertNoHorizontalOverflow(page)
        console.info(`[workbench-camera] ${width}x720 ${JSON.stringify(await visibleOverview())}`)
        if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/all-relations-fit-${width}.png` })
      }
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(18)
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
      await editor.getByLabel('业务地图关系', { exact: true }).getByText('主业务流', { exact: true }).click()
      await page.setViewportSize({ width: 1920, height: 1080 })
      await assertOverviewNeighbors(page, editor, assert, assertNoHorizontalOverflow)
      const mapPositions = await nodePositions()
      const mapEdges = await edgePaths()
      await verifyDiagramControlTooltips(page, controls, '切换为纵向布局', { exportOptions: true })
      await switchLayout.press('Enter')
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(switchLayout).toBeFocused()
      await expectDiagramControlTooltip(controls, '切换为横向布局')
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
      const verticalMap = await nodePositions()
      const position = (items, id) => items.find((node) => node.id === `map:${id}`)
      assert(parseFloat(position(mapPositions, 'sales_to_production').y) < parseFloat(position(mapPositions, 'purchase_to_inventory').y))
      assert(parseFloat(position(verticalMap, 'sales_to_production').x) < parseFloat(position(verticalMap, 'purchase_to_inventory').x))
      assert.deepEqual(verticalMap.map((node) => node.id), mapPositions.map((node) => node.id), '方向切换保留全部链路卡片')
      const verticalEdges = await edgePaths()
      assert.equal(verticalEdges.length, mapEdges.length)
      assert.notDeepEqual(verticalEdges, mapEdges, '连线跟随节点重新定位')
      await switchLayout.click()
      await expect(canvas).toHaveAttribute('data-direction', 'LR')
      assert.deepEqual(await nodePositions(), mapPositions, '切回横向恢复原坐标')
      await click('查看步骤：销售受理到生产准备')
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备' })).toBeVisible()
      await chooseLayout(editor, '业务泳道')
      await chooseGranularity(editor, '业务步骤')
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await click('用途与交接')
      await expect(editor.locator('.erp-chain-design__card')).toContainText('用途与交接')
      await click('关闭画布说明')
      await expect(switchLayout).toBeEnabled()
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      const mainlinePositions = await nodePositions()
      const savedMap = () => page.evaluate((key) => {
        const { nodes, edges, map } = JSON.parse(sessionStorage.getItem(key))
        return { nodes, edges, map }
      }, readingKey)
      const beforeDisplay = await savedMap()
      const grain = grainControl(editor)
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('业务步骤')
      await chooseGranularity(editor, '节点明细')
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('节点明细')
      assert((await nodePositions()).length > mainlinePositions.length, '细档显示已载入的单据和记录')
      const mainline = editor.getByRole('checkbox', { name: '主线', exact: true })
      const exceptions = editor.getByRole('checkbox', { name: '异常与回接', exact: true })
      const rejectedEnds = canvas.locator('[data-design-node$=":sales_order_rejected_end"]')
      await expect(mainline).toBeChecked()
      await expect(rejectedEnds).toHaveCount(0)
      const laneGaps = () => canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => {
        const boxes = lanes.map((lane) => lane.getBoundingClientRect()).sort((a, b) => a.top - b.top)
        return boxes.slice(1).map((box, index) => box.top - boxes[index].bottom)
      })
      const compactPositions = await nodePositions()
      const gaps = await laneGaps()
      assert.equal(gaps.length, 5)
      assert(gaps.every((gap) => gap > 0 && Math.abs(gap - gaps[0]) < 1), `隐藏异常后六条泳道间距应一致，实际为 ${gaps.join(', ')}`)
      await exceptions.check()
      await expect(rejectedEnds).toHaveCount(1)
      const expandedPositions = await nodePositions()
      await exceptions.uncheck()
      assert.deepEqual(await nodePositions(), compactPositions, '收起分支恢复紧凑坐标')
      await exceptions.check()
      assert.deepEqual(await nodePositions(), expandedPositions, '重新显示分支恢复展开坐标')
      const approval = canvas.getByRole('button', { name: '查看节点：订单审批', exact: true })
      await expect(approval).toHaveCount(1)
      const rejection = canvas.locator('[data-design-edge="exception"][data-edge-to$=":sales_order_rejected_end"]')
      await expect(rejection).toHaveCount(1)
      await approval.click()
      const details = editor.getByRole('dialog', { name: '订单审批', exact: true })
      const direct = '销售订单受理（审批 + PMC）'
      const engineering = '先办工程资料'
      await details.getByRole('button', { name: direct, exact: true }).click()
      await expect(canvas.locator('[data-design-node$=":engineering_data"]')).toHaveCount(0)
      await click('关闭画布说明')
      const variant = editor.locator('button[data-picker="sales-variant"]')
      const chooseVariant = async (label) => {
        await variant.click()
        await page.getByRole('dialog', { name: '选择受理流程' }).getByRole('button', { name: label, exact: true }).click()
      }
      await chooseVariant(engineering)
      await expect(canvas.locator('[data-design-node$=":engineering_data"]')).toHaveCount(1)
      await expect(canvas.locator('[data-edge-from$=":activate_sales_order"][data-edge-to$=":order_review"]')).toHaveCount(0)
      await page.reload()
      await expect(variant).toContainText(engineering)
      await chooseVariant('合并共同步骤')
      await expect(canvas.locator('[data-edge-from$=":activate_sales_order"][data-edge-to$=":order_review"]')).toHaveCount(1)
      await mainline.uncheck()
      await expect(canvas.locator('[data-design-node$=":activate_sales_order"]')).toHaveCount(0)
      await chooseGranularity(editor, '业务步骤')
      await chooseGranularity(editor, '节点明细')
      await expect(exceptions).toBeChecked()
      await expect(mainline).not.toBeChecked()
      await exceptions.uncheck()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(0)
      await mainline.check()
      assert.deepEqual(await savedMap(), beforeDisplay, '切换颗粒度保留范围、节点、坐标和关系')
      await chooseLayout(editor, '阶段排布')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      await chooseLayout(editor, '业务泳道')
      await chooseGranularity(editor, '链路概览')
      const trigger = layoutTrigger(editor)
      await expect(trigger).toHaveCount(0)
      await expect(canvas.locator('[data-design-node]')).toHaveCount(1)
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      const salesNeighbors = canvas.getByRole('button', { name: '查看上下游（2）：销售受理到生产准备', exact: true })
      await salesNeighbors.click()
      const scopedNeighbors = canvas.getByRole('region', { name: '销售受理到生产准备的上下游', exact: true })
      const downstream = scopedNeighbors.getByRole('region', { name: '下游', exact: true })
      await expect(downstream.getByRole('button')).toHaveCount(2)
      await expect(downstream.getByRole('button', { name: /销售受理到生产准备 → 生产执行、成品入库与包装/u })).toBeVisible()
      const purchaseHandoff = downstream.getByRole('button', { name: /销售受理到生产准备 → 采购下单到入库应付/u })
      await purchaseHandoff.click()
      await expect(canvas.locator('[data-design-node]')).toHaveCount(1)
      await expect(canvas.locator('[data-design-edge]')).toHaveCount(0)
      const scopedPeerSteps = scopedNeighbors.getByRole('button', { name: '查看对方步骤', exact: true })
      await scopedPeerSteps.click()
      await expect(editor.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await click('返回来处')
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备', exact: true })).toBeVisible()
      await expect(canvas).toHaveAttribute('data-view-mode', 'overview')
      await expect(purchaseHandoff).toHaveAttribute('aria-pressed', 'true')
      await expect(scopedPeerSteps).toBeFocused()
      await scopedPeerSteps.press('Escape')
      await expect(scopedNeighbors).toBeHidden()
      await expect(salesNeighbors).toBeFocused()
      await click('查看步骤：销售受理到生产准备')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await trigger.press('Enter')
      const panel = page.getByRole('dialog', { name: '布局', exact: true })
      await expect(panel.getByRole('radio', { name: '业务泳道' })).toBeChecked()
      await panel.getByRole('radio', { name: '业务泳道' }).press('Escape')
      await expect(trigger).toBeFocused()
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      const stepPositions = await nodePositions()
      for (const previous of mainlinePositions) assert.deepEqual(stepPositions.find((node) => node.id === previous.id), previous, '从卡片进入业务步骤时沿用原位置')
      const assertSingleChainFit = async () => {
        await expect(canvas.locator('[data-design-node^="map:"]')).toHaveCount(0)
        await expect.poll(() => canvas.evaluate((area) => {
          const viewport = area.getBoundingClientRect()
          const boxes = [...area.querySelectorAll('.erp-chain-design__lane,[data-design-node],[data-design-edge]')].map((el) => el.getBoundingClientRect())
          const top = Math.min(...boxes.map((box) => box.top))
          return top >= viewport.top - 1 &&
            boxes.every((box) => box.left >= viewport.left - 1 && box.right <= viewport.right + 1 && box.bottom <= viewport.bottom + 1)
        }), { message: '适应全图包含当前步骤、泳道和连线' }).toBe(true)
      }
      await click('适应画布全图')
      await assertSingleChainFit()
      await click('适配画布宽度')
      await expect.poll(() => canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => {
        const boxes = lanes.map((lane) => lane.getBoundingClientRect()).sort((a, b) => a.top - b.top)
        return boxes.every((box, index) => box.width > 0 && box.height > 0 && (!index || boxes[index - 1].bottom <= box.top))
      }), { message: '单链的领域泳道具有独立且不重叠的可见分区' }).toBe(true)
      if (process.env.STYLE_L1_OUTPUT_DIR) await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/swimlane-from-overview.png` })
      await chooseLayout(editor, '阶段排布')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).check()
      await click('查看节点：完成订单工程资料')
      const readDraft = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), readingKey)
      const beforeDirection = await readDraft()
      const stagePositions = await nodePositions()
      await switchLayout.click()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(editor.locator('.erp-chain-design__card')).toContainText('完成订单工程资料')
      await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
      assert.notDeepEqual(await nodePositions(), stagePositions, '阶段排布按新方向展示节点')
      const afterDirection = await readDraft()
      assert.deepEqual(afterDirection.map, beforeDirection.map, '切换方向保留范围和展开状态')
      assert.deepEqual(afterDirection.nodes, beforeDirection.nodes, '切换方向保留保存的节点坐标')
      assert.deepEqual(afterDirection.edges, beforeDirection.edges, '切换方向保留原有连线')
      await click('关闭画布说明')
      await page.reload()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(editor.getByRole('checkbox', { name: '异常与回接', exact: true })).toBeChecked()
      await switchLayout.click()
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).uncheck()
      await chooseLayout(editor, '业务泳道')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      const rearrangedSteps = await nodePositions()
      await chooseGranularity(editor, '链路概览')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
      await expect(canvas.locator('[data-design-node]:not([data-design-node^="map:"])')).toHaveCount(0)
      await expect(canvas.locator('[data-design-node^="map:"]')).toHaveCount(1)
      await click('查看步骤：销售受理到生产准备')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      assert.deepEqual(await nodePositions(), rearrangedSteps, '概览与步骤往返保留泳道内的步骤坐标')
      await page.addInitScript((key) => {
        const saved = JSON.parse(sessionStorage.getItem(key))
        if (!saved) return
        saved.map.summaries.find((item) => item.id === saved.map.chainKey).y = -800
        saved.presentation.viewport = { mode: 'manual', scale: 1, x: 80, y: 350 }
        sessionStorage.setItem(key, JSON.stringify(saved))
      }, readingKey)
      await page.reload()
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      await assertSingleChainFit()
      assert.deepEqual(await nodePositions(), rearrangedSteps, '刷新恢复泳道布局与步骤坐标')
      await chooseGranularity(editor, '业务步骤')
      await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(6)
      await assertNoHorizontalOverflow(page)
      await chooseChainScope(page, '业务全流程地图')
      await chooseGranularity(editor, '业务步骤')
      await editor.getByRole('checkbox', { name: '过账后纠正' }).check()
      await click('重置画布为 100%')
      const balances = canvas.locator('[data-design-edge]').filter({
        has: page.locator('desc', { hasText: /^撤销抵扣恢复可用余额$/u }),
      })
      const trackCenters = await balances.evaluateAll((relations) => relations.flatMap((relation) => {
        const tag = relation.querySelector('.erp-chain-design__edge-label')
        const label = tag.getBoundingClientRect()
        if (!label.width) return []
        const path = relation.querySelector('.erp-chain-design__edge-hit')
        const leader = relation.querySelector('.erp-chain-design__outlet-leader')
        const point = tag.dataset.labelPlacement === 'inline'
          ? new DOMPoint(label.x + label.width / 2, label.y + label.height / 2).matrixTransform(path.getScreenCTM().inverse())
          : new DOMPoint(leader.x1.baseVal.value, leader.y1.baseVal.value)
        return [{ onOwnLine: path.isPointInStroke(point), y: point.y }]
      }))
      assert(trackCenters.length >= 2 && trackCenters.every(({ onOwnLine }) => onOwnLine), '每条余额说明均落在自己的可点击连线上')
      assert.equal(new Set(trackCenters.map(({ y }) => Math.round(y))).size, trackCenters.length, '密集财务回线分别占用可辨识的横线')
      await chooseGranularity(editor, '节点明细')
      await editor.getByRole('checkbox', { name: '横切影响' }).check()
      for (const zoom of ['适配画布宽度', '重置画布为 100%']) {
        for (const documentName of ['采购退货', '采购入库调整']) {
          await click(zoom)
          const reversal = `冲正${documentName}`
          const short = canvas.getByRole('button', { name: `查看连线：${documentName} → ${reversal}`, exact: true })
          const back = canvas.getByRole('button', { name: `查看连线：${reversal} → 已过账采购入库`, exact: true })
          await expect(short.locator('text')).toHaveText('正式冲正恢复原影响')
          await expect(short.locator('[data-readable-label]')).toHaveAttribute('data-label-placement', /^(?:inline|callout)$/u)
          await expect(short.locator('.erp-chain-design__edge')).toHaveAttribute('marker-end', /url/u)
          if (zoom === '重置画布为 100%') {
            await expect(short.locator('text')).toBeVisible()
            await expect(back.locator('text')).toBeVisible()
          } else {
            await expect(back.locator('text')).toBeAttached()
          }
          assert(await back.locator('text').evaluate((label) => {
            const box = label.getBoundingClientRect()
            const surface = label.closest('.erp-chain-design__surface')
            return [...surface.querySelectorAll('[data-design-node], .erp-chain-design__port')].every((element) => {
              const node = element.getBoundingClientRect()
              return box.right <= node.left || box.left >= node.right || box.bottom <= node.top || box.top >= node.bottom
            })
          }), `${documentName}的回线说明避开所有节点和连接圆点`)
          await short.focus()
          await expect(editor.locator('.erp-chain-design__canvas-status')).toContainText('正式冲正恢复原影响')
          await short.press('Enter')
          await expect(editor.getByRole('dialog', { name: '接入条件' })).toContainText('正式冲正恢复原影响')
          await click('关闭画布说明')
        }
      }
      await page.setViewportSize({ width: 1280, height: 720 })
      await chooseChainScope(page, '生产异常决策与执行')
      await chooseGranularity(editor, '业务步骤')
      await click('查看节点：生产异常决策审批')
      const approvalDetails = editor.getByRole('dialog', { name: '生产异常决策审批', exact: true })
      const approvalRules = approvalDetails.locator('.erp-chain-design__card-actions').getByRole('button', { name: '规则与验证', exact: true })
      await expect(approvalRules).toBeInViewport({ ratio: 1 })
      await approvalRules.press('Enter')
      const ruleMenu = page.getByRole('menu')
      await expect(ruleMenu.getByRole('menuitem')).toHaveText(['提交后启动审批', '创建异常审批任务'])
      await ruleMenu.getByRole('menuitem', { name: '创建异常审批任务', exact: true }).click()
      await expect(page).toHaveURL(/step=production_exception_process%3Acreates_task%3Aproduction_exception_task/u)
      const ruleDrawer = page.getByRole('dialog', { name: '规则与验证', exact: true })
      await ruleDrawer.press('Escape')
      await expect(ruleDrawer).toBeHidden()
      await expect(approvalRules).toBeFocused()
      assert.deepEqual(writes.get(page), [], '布局切换和规则查阅不调用业务写入口')
    },
  }
}

function createFlowExplorerReadingScenario({ assert, assertNoHorizontalOverflow, startNoWriteAudit }) {
  const writes = new WeakMap()
  return {
    name: 'dev-flow-explorer-reading-desktop',
    path: '/__dev/flow-explorer',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const editor = page.getByRole('region', { name: '流程探索', exact: true })
      const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
      const card = editor.locator('.erp-chain-design__card')
      const surface = editor.locator('.erp-chain-design__surface')
      const camera = () => surface.evaluate((element) => element.style.transform)
      const nodePositions = () => editor.locator('[data-design-node]').evaluateAll((nodes) => nodes.map((node) => ({ id: node.dataset.designNode, x: node.style.left, y: node.style.top })))
      const choose = async (label, value) => {
        await editor.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: label, exact: true }) }).locator('.ant-select-selector').click()
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option').getByText(value, { exact: true }).click()
      }
      const click = (name) => editor.getByRole('button', { name, exact: true }).click()
      const search = editor.getByRole('textbox', { name: '搜索链路或业务节点', exact: true })
      const crossChain = editor.getByRole('button', { name: '跨链关系', exact: true })
      const crossChainEdges = canvas.locator('[data-design-edge][data-relation-kind]')
      const normalRelations = editor.getByRole('checkbox', { name: '主线', exact: true })
      const assertFullMapCanvas = async () => {
        await expect(editor.getByText(/^全图上下游/u)).toHaveCount(0)
        await expect.poll(() => canvas.evaluate((viewport) => {
          const area = viewport.closest('.erp-chain-design__canvas-area')
          return Math.abs(area.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom)
        }), { message: '全图明细的画布占满底部空间' }).toBeLessThanOrEqual(1)
      }
      await expect(editor.locator('[data-design-node^="map:"]')).toHaveCount(11)
      const grain = grainControl(editor)
      const assertGrainCards = async () => {
        for (const [name, description] of [
          ['链路概览', '每条链路一张卡'],
          ['业务步骤', '看办理顺序和参与岗位'],
          ['节点明细', '进一步显示单据、记录和结果'],
        ]) {
          const radio = grain.getByRole('radio', { name, exact: true })
          await expect(radio).toHaveAccessibleDescription(description)
          const card = radio.locator('xpath=ancestor::label[1]')
          const caption = card.getByText(description, { exact: true })
          await expect(caption).toBeVisible()
          const bounds = await card.boundingBox()
          const text = await caption.boundingBox()
          assert(text.x >= bounds.x && text.y + text.height <= bounds.y + bounds.height && text.x + text.width <= bounds.x + bounds.width + 1, '说明完整显示在对应卡片内')
        }
      }
      await assertGrainCards()
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await grain.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/granularity-cards.png` })
      }
      await expect(grain.getByRole('radio', { checked: true })).toHaveAccessibleName('链路概览')
      await chooseGranularity(editor, '业务步骤')
      await assertFullMapCanvas()
      const fullStepCount = await canvas.locator('[data-design-node]').count()
      const sections = canvas.locator('[data-chain-section]')
      const stepSections = await sections.evaluateAll((items) => items.map((item) => item.dataset.chainSection))
      assert(stepSections.includes('sales_to_production') && stepSections.includes('purchase_to_inventory'))
      await expect(editor.locator('[data-picker="sales-variant"]')).toHaveCount(0)
      await expect(canvas.locator('[data-design-node$=":order_approval"]')).toHaveCount(1)
      await chooseGranularity(editor, '节点明细')
      assert(await canvas.locator('[data-design-node]').count() > fullStepCount, '全流程细档补充各链单据与结果')
      await expect(canvas.locator('[data-design-node$=":purchase_order_approval"]')).toHaveCount(1)
      await expect(canvas.locator('[data-design-node$=":order_approval"]')).toHaveCount(1)
      await page.setViewportSize({ width: 1280, height: 900 })
      await assertFullMapCanvas()
      const detailedCount = editor.getByRole('status', { name: '当前探索范围', exact: true })
      await expect(detailedCount).toHaveText(/^\d{3} 个节点$/u)
      await expect.poll(() => detailedCount.evaluate((summary) => {
        const box = summary.getBoundingClientRect()
        const role = summary.parentElement.querySelector('[data-picker="role"]').closest('.erp-chain-design__role-filter').getBoundingClientRect()
        return box.top < role.bottom && box.bottom > role.top
      }), { message: '1280px 全图节点明细的三位数摘要仍在阅读设置行' }).toBe(true)
      await page.setViewportSize({ width: 1920, height: 1080 })
      await page.reload()
      await expect.poll(() => sections.evaluateAll((items) => items.map((item) => item.dataset.chainSection))).toEqual(stepSections)
      await assertFullMapCanvas()
      const globalImpact = editor.getByRole('checkbox', { name: '横切影响', exact: true })
      const exceptionLayer = editor.getByRole('checkbox', { name: '异常与回接', exact: true })
      const rejectedOrder = canvas.locator('[data-design-node$=":reject_sales_order"]')
      await expect(rejectedOrder).toHaveCount(0)
      await exceptionLayer.check()
      await expect(rejectedOrder).toHaveCount(1)
      await assertFullMapCanvas()
      const horizontalNodes = await nodePositions()
      const lanes = canvas.locator('.erp-chain-design__lane')
      const edgePaths = () => canvas.locator('[data-design-edge] .erp-chain-design__edge').evaluateAll((edges) => edges.map((edge) => edge.getAttribute('d')))
      const horizontalEdges = await edgePaths()
      await click('切换画布为纵向布局')
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(editor.getByRole('button', { name: '适应画布全图' })).toHaveAttribute('aria-pressed', 'true')
      for (const key of await sections.evaluateAll((items) => items.map((item) => item.dataset.chainSection))) {
        const columns = await lanes.evaluateAll((items, key) => items.filter((item) => item.dataset.laneChain === key).map((item) => item.getBoundingClientRect().toJSON()).sort((a, b) => a.left - b.left), key)
        assert(columns.length && columns.every((column, index) => !index || column.left >= columns[index - 1].right - 0.01), `${key} 纵向泳道按领域分列`)
      }
      const verticalNodes = await nodePositions()
      assert.deepEqual(verticalNodes.map(({ id }) => id), horizontalNodes.map(({ id }) => id))
      assert.notDeepEqual(verticalNodes, horizontalNodes)
      assert.notDeepEqual(await edgePaths(), horizontalEdges)
      await page.reload()
      await expect(canvas).toHaveAttribute('data-direction', 'TB')
      await expect(exceptionLayer).toBeChecked()
      await click('切换画布为横向布局')
      assert.deepEqual(await nodePositions(), horizontalNodes)
      assert.deepEqual(await edgePaths(), horizontalEdges)
      await exceptionLayer.uncheck()
      await expect(rejectedOrder).toHaveCount(0)
      await globalImpact.check()
      await expect(globalImpact).toBeChecked()
      await assertFullMapCanvas()
      await globalImpact.uncheck()
      await chooseGranularity(editor, '链路概览')
      await expect(canvas.locator('[data-design-node^="map:"]')).toHaveCount(11)
      const scopeSummary = editor.getByRole('status', { name: '当前探索范围', exact: true })
      await expect(scopeSummary).toHaveText('11 条链路')
      await expect(crossChain).toHaveCount(0)
      await expect(editor.getByRole('group', { name: '显示内容', exact: true })).toHaveCount(0)
      const roleTrigger = editor.getByRole('button', { name: /^岗位高亮：/u })
      const rolePanel = page.getByRole('dialog', { name: '选择高亮岗位', exact: true })
      const clearRole = rolePanel.getByRole('button', { name: '全链路视角', exact: true })
      const pickRoles = async (...names) => {
        await roleTrigger.click()
        await clearRole.click()
        for (const name of names) await rolePanel.getByRole('checkbox', { name, exact: true }).check()
        await page.keyboard.press('Escape')
        await expect(rolePanel).toBeHidden()
        await expect(roleTrigger).toBeFocused()
      }
      await roleTrigger.press('ArrowDown')
      await expect(clearRole).toBeFocused()
      await expect(rolePanel.getByRole('group', { name: '本图有节点' })).toHaveCount(0)
      await expect(rolePanel.getByRole('group', { name: '本图暂无节点' }).getByRole('checkbox', { name: '品质' })).toBeVisible()
      await expect(rolePanel).toContainText('进入业务步骤或节点明细后，可查看办理岗位。')
      await clearRole.press('Escape')
      await expect(roleTrigger).toBeFocused()
      const legend = editor.getByRole('dialog', { name: '画布图例', exact: true })
      await click('图例与操作说明')
      await expect(legend.locator('[data-legend-edge]')).toHaveCount(1)
      await expect(legend.locator('[data-legend-edge="known"]')).toBeVisible()
      await expect(legend.getByText('拖线提示', { exact: true })).toHaveCount(0)
      await legend.press('Escape')
      await editor.getByRole('tab', { name: '设计草稿', exact: true }).click()
      await click('图例与操作说明')
      await expect(legend.getByText('从节点圆点拖到目标，或先点圆点再点目标，查看衔接规则。', { exact: true })).toBeVisible()
      await expect(legend.getByText('连接规则待核对', { exact: true })).toHaveCount(0)
      await legend.press('Escape')
      await editor.getByRole('tab', { name: '业务地图', exact: true }).click()
      await expect(crossChainEdges).toHaveCount(2)
      await click('查看步骤：销售受理到生产准备')
      await click('用途与交接')
      await expect(card).toContainText('用途与交接')
      await expect(card).toContainText('从什么开始')
      await expect(card).toContainText('交出什么结果')
      await click('关闭画布说明')
      await click('返回来处')
      const scopeTrigger = editor.getByRole('button', { name: '流程范围：业务全流程地图', exact: true })
      const picker = page.getByRole('dialog', { name: '选择流程范围', exact: true })
      await scopeTrigger.press('ArrowDown')
      const selectedScope = picker.getByRole('button', { pressed: true })
      await expect(selectedScope).toBeFocused()
      await expect(selectedScope).toHaveText('业务全流程地图')
      await expect(picker.getByRole('group')).toHaveCount(4)
      await expect(picker.getByRole('group').getByRole('button')).toHaveCount(11)
      assert(await picker.locator('.erp-chain-design__picker-options').evaluate((list) => list.scrollHeight <= list.clientHeight + 1), '桌面无需滚动即可看到所有范围')
      await selectedScope.press('End')
      const lastScope = picker.getByRole('button', { name: '采购入库的退货、调整与冲正', exact: true })
      await expect(lastScope).toBeFocused()
      await lastScope.press('Escape')
      await expect(picker).toBeHidden()
      await expect(scopeTrigger).toBeFocused()
      await scopeTrigger.click()
      await expect(selectedScope).toBeFocused()
      await selectedScope.press('ArrowRight')
      const salesScope = picker.getByRole('button', { name: '销售受理到生产准备', exact: true })
      await expect(salesScope).toBeFocused()
      await salesScope.press('Enter')
      await expect(picker).toBeHidden()
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备', exact: true })).toBeFocused()
      await expect(crossChain).toHaveCount(0)
      await expect(layoutTrigger(editor)).toBeEnabled()
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(0)
      await expect(editor.locator('.erp-chain-design__lane')).toHaveCount(6)
      const laneStyles = await editor.locator('.erp-chain-design__lane').evaluateAll((lanes) => lanes.map((lane) => {
        const style = getComputedStyle(lane)
        return { background: style.backgroundColor, border: style.borderTopColor, borderWidth: parseFloat(style.borderTopWidth), labelColor: getComputedStyle(lane.querySelector('strong')).color }
      }))
      assert.equal(new Set(laneStyles.map((lane) => lane.background)).size, 6, '各领域泳道使用各自底色')
      assert(laneStyles.every((lane) => lane.borderWidth >= 1 && lane.background !== lane.border && lane.labelColor !== lane.background), '底色、边界与标题保持可区分的层次')
      await expect(editor.getByRole('button', { name: '适应画布全图', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(editor.getByRole('button', { name: '重置画布为 100%', exact: true })).toHaveAttribute('aria-pressed', 'false')
      await expect.poll(() => canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => lanes.every((lane) => {
        const area = lane.closest('.erp-chain-design__viewport').getBoundingClientRect()
        const box = lane.getBoundingClientRect()
        return box.left >= area.left && box.right <= area.right + 1 && box.top >= area.top && box.bottom <= area.bottom + 1
      })), { message: '适应全图包含完整泳道标题和边框' }).toBe(true)
      const assertLaneGaps = async () => {
        const gaps = await canvas.locator('.erp-chain-design__lane').evaluateAll((lanes) => {
          const scale = lanes[0].getBoundingClientRect().height / lanes[0].offsetHeight
          const boxes = lanes.map((lane) => lane.getBoundingClientRect()).sort((a, b) => a.top - b.top)
          return boxes.slice(1).map((box, i) => (box.top - boxes[i].bottom) / scale)
        })
        assert.equal(gaps.length, 5)
        assert(gaps.every((gap) => Math.abs(gap - 32) < 1), `相邻泳道净距应为 32，实际为 ${gaps.join('、')}`)
      }
      await assertLaneGaps()
      const mainlinePositions = await nodePositions()
      if (process.env.STYLE_L1_OUTPUT_DIR) {
        await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/swimlane-mainline.png` })
        await fs.writeFile(`${process.env.STYLE_L1_OUTPUT_DIR}/swimlane-styles.json`, JSON.stringify(laneStyles, null, 2))
      }
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).check()
      await expect(editor.getByRole('checkbox', { name: '过账后纠正', exact: true })).toHaveCount(0)
      await expect(editor.getByRole('checkbox', { name: '横切影响', exact: true })).toHaveCount(0)
      await page.setViewportSize({ width: 390, height: 844 })
      await assertGrainCards()
      for (const radio of await grain.getByRole('radio').all()) {
        const box = await radio.locator('xpath=ancestor::label[1]').boundingBox()
        assert(box && box.x >= 0 && box.x + box.width <= 391, '窄屏每档颗粒度均可直接点击')
      }
      const layerPicker = editor.locator('button[data-picker="layers"]')
      await expect(layerPicker).toHaveText('显示内容（已选 2 项）')
      await layerPicker.click()
      const layerDialog = page.getByRole('dialog', { name: '显示内容', exact: true })
      await expect(layerDialog.getByRole('checkbox')).toHaveCount(2)
      const narrowNormal = layerDialog.getByRole('checkbox', { name: '主线' })
      await narrowNormal.uncheck()
      await expect(layerPicker).toHaveText('显示内容（已选 1 项）')
      await narrowNormal.check()
      await narrowNormal.press('Escape')
      await expect(layerDialog).toBeHidden()
      await expect(layerPicker).toBeFocused()
      await page.setViewportSize({ width: 1920, height: 1080 })
      await expect(layerPicker).toHaveCount(0)
      await expect(editor.getByRole('checkbox', { name: '异常与回接', exact: true })).toBeChecked()
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(1)
      await assertLaneGaps()
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).uncheck()
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(0)
      assert.deepEqual(await nodePositions(), mainlinePositions, '展开收起分支不改变主线节点位置')
      await search.fill('入库应付')
      await search.press('Enter')
      await editor.getByRole('group', { name: '匹配链路' }).getByRole('button', { name: '采购下单到入库应付', exact: true }).click()
      await expect(editor.getByRole('complementary', { name: '业务节点查找结果' })).toBeHidden()
      const roleMatches = canvas.locator('[data-role-highlighted]')
      const present = rolePanel.getByRole('group', { name: '本图有节点', exact: true })
      const absent = rolePanel.getByRole('group', { name: '本图暂无节点', exact: true })
      const roleGeometry = () => canvas.evaluate((el) => ({
        camera: el.querySelector('.erp-chain-design__surface').style.transform,
        nodes: [...el.querySelectorAll('[data-design-node]')].map((n) => [n.dataset.designNode, n.style.left, n.style.top]),
        edges: [...el.querySelectorAll('[data-design-edge]')].map((edge) => [edge.dataset.edgeFrom, edge.dataset.edgeTo, edge.querySelector('.erp-chain-design__edge').getAttribute('d')]),
      }))
      await expect(editor.getByRole('group', { name: '显示内容', exact: true }).getByRole('checkbox')).toHaveCount(5)
      await expect(editor.getByRole('button', { name: '上下游关系图', exact: true })).toHaveCount(0)
      await click('图例与操作说明')
      await expect(legend.locator('[data-current-legend] [data-legend-edge]')).not.toHaveCount(0)
      await expect(legend.locator('[data-legend-edge="unknown"]')).toHaveCount(0)
      await legend.press('Escape')
      await click('用途与交接')
      const direct = card.getByRole('region', { name: '直接交接', exact: true })
      await expect(direct.getByRole('button')).toHaveCount(7)
      await direct.getByRole('button', { name: '交接至 采购入库的退货、调整与冲正', exact: true }).press('Enter')
      await expect(card).toContainText('过账后退货或调整')
      await click('查看对方步骤')
      await expect(canvas.getByRole('button', { name: '查看节点：冲正采购退货', exact: true })).toBeVisible()
      await click('返回来处')
      await expect(card).toContainText('过账后退货或调整')
      await click('关闭画布说明')
      await click('用途与交接')
      await direct.getByRole('button', { name: '来自 销售受理到生产准备', exact: true }).press('Enter')
      await expect(card).toContainText('销售受理到生产准备 → 采购下单到入库应付')
      await expect(card).toContainText('对方交接节点')
      await click('查看对方步骤')
      await expect(editor.getByRole('button', { name: '流程范围：销售受理到生产准备', exact: true })).toBeVisible()
      await expect(canvas).toHaveAttribute('data-map-scope', 'local')
      await click('返回来处')
      await expect(editor.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()
      await expect(card).toContainText('用料批准后按厂商生成采购单')
      await click('关闭画布说明')
      const exceptions = editor.getByRole('checkbox', { name: '异常与回接', exact: true })
      await exceptions.check()
      await normalRelations.uncheck()
      await expect(canvas.locator('[data-design-node$=":reject_purchase_order"]')).toHaveCount(1)
      await expect(canvas.locator('[data-design-node$=":approve_purchase_order"]')).toHaveCount(0)
      await expect(exceptions).toBeChecked()
      await expect(normalRelations).not.toBeChecked()
      await exceptions.uncheck()
      await normalRelations.check()
      const beforeRole = await roleGeometry()
      await roleTrigger.click()
      const quality = present.getByRole('checkbox', { name: '品质', exact: true })
      const warehouse = present.getByRole('checkbox', { name: '仓库', exact: true })
      const financeRelease = absent.getByRole('checkbox', { name: '记录财务放行分工', exact: true })
      await expect(quality).toHaveAccessibleDescription('当前画布有 1 个相关节点')
      await expect(warehouse).toHaveAccessibleDescription('当前画布有 3 个相关节点')
      await expect(financeRelease).toBeEnabled()
      await quality.check()
      await expect(roleMatches).toHaveCount(1)
      await warehouse.check()
      await expect(roleMatches).toHaveCount(4)
      await expect(rolePanel).toBeVisible()
      await quality.uncheck()
      await expect(roleMatches).toHaveCount(3)
      await warehouse.uncheck()
      await financeRelease.check()
      await expect(roleMatches).toHaveCount(0)
      await expect(roleTrigger).toContainText('记录财务放行分工 · 0 个节点')
      await clearRole.click()
      await expect(rolePanel.getByRole('checkbox', { checked: true })).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(canvas.locator('[data-dimmed]')).toHaveCount(0)
      assert.deepEqual(await roleGeometry(), beforeRole, '岗位选择和清除保留节点、连线及镜头')
      await chooseGranularity(editor, '节点明细')
      await pickRoles('品质', '仓库')
      const sharedNode = canvas.getByRole('button', { name: '查看节点：合格行待入库', exact: true })
      await expect(sharedNode.locator('[data-role-label]')).toHaveText('共同 · 仓库、品质')
      await expect(sharedNode.locator('.erp-chain-design__node-type-name')).toHaveText('业务记录 ·')
      await expect(sharedNode).toHaveAccessibleDescription(/高亮岗位：共同 · 仓库、品质/u)
      const inspectionNode = canvas.getByRole('button', { name: '查看节点：IQC 确认本行检验通过', exact: true })
      await expect(inspectionNode.locator('[data-role-label]')).toHaveText('品质')
      await expect(inspectionNode.locator('.erp-chain-design__node-type-name')).toHaveText('业务动作 ·')
      await expect(canvas.getByRole('button', { name: '查看节点：仓库确认本次合格行入库', exact: true }).locator('[data-role-label]')).toHaveText('仓库')
      await sharedNode.click()
      await expect(card).toContainText('共同 · 仓库、品质')
      await click('关闭画布说明')
      await chooseGranularity(editor, '业务步骤')
      await pickRoles('品质')
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).check()
      const expandedRoleCount = await roleMatches.count()
      assert(expandedRoleCount > 1, '分支包含更多品质节点')
      await roleTrigger.click()
      await expect(quality).toHaveAccessibleDescription(`当前画布有 ${expandedRoleCount} 个相关节点`)
      await clearRole.click()
      await page.keyboard.press('Escape')
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).uncheck()
      const rejectEdge = canvas.locator('[data-design-edge][data-edge-to$=":reject_purchase_order"]')
      await chooseGranularity(editor, '链路概览')
      await expect(rejectEdge).toHaveCount(0)
      await click('查看步骤：采购下单到入库应付')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(crossChain).toHaveCount(0)
      await expect(rejectEdge).toHaveCount(0)
      const beforeBranches = await nodePositions()
      await exceptions.focus()
      await exceptions.press('Space')
      await expect(exceptions).toBeFocused()
      await expect(rejectEdge).toHaveCount(1)
      await exceptions.uncheck()
      await expect(rejectEdge).toHaveCount(0)
      assert.deepEqual(await nodePositions(), beforeBranches, '切换分支不移动主线步骤')
      await chooseGranularity(editor, '业务步骤')
      await click('适应画布全图')
      const normalPositions = await nodePositions()
      await click('查看节点：自动建立逐行待检 IQC')
      await expectCanvasFits(editor)
      const selectedPositions = await nodePositions()
      for (const previous of normalPositions) assert.deepEqual(selectedPositions.find((node) => node.id === previous.id), previous, '原位查看不移动原节点')
      await expect(card.getByLabel('已登记上游', { exact: true })).toContainText('上游 · 2')
      await expect(card.getByLabel('已登记下游', { exact: true })).toContainText('下游 · 2')
      await card.getByRole('tab', { name: '状态', exact: true }).click()
      await expect(card.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: '查看状态对象', exact: true }) })).toContainText('质量检验')
      await expect(card.locator('[data-business-flow]')).toHaveAttribute('data-graph-status', 'rendered')
      await click('关闭画布说明')
      await click('放大画布')
      const beforeFocus = await camera()
      const iqc = canvas.getByRole('button', { name: '查看节点：自动建立逐行待检 IQC', exact: true })
      await iqc.press('Enter')
      assert.equal(await camera(), beforeFocus, '点选节点时保留手动镜头')
      await click('聚焦此处')
      await expect(editor.getByRole('button', { name: '回到整体', exact: true })).toBeVisible()
      await click('回到整体')
      await expect(exceptions).not.toBeChecked()
      await click('关闭画布说明')
      assert.equal(await camera(), beforeFocus, '聚焦后返回恢复整体镜头与筛选')
      await expect(iqc).toBeFocused()
      await search.fill('创建来料纠正检验')
      await search.press('Enter')
      await expect(editor.getByRole('complementary', { name: '业务节点查找结果' })).toBeVisible()
      await click('适应画布全图')
      const correctionResult = editor.getByRole('button', { name: '查看：创建来料纠正检验', exact: true })
      await correctionResult.press('Enter')
      await expect(card).toBeFocused()
      await card.press('Escape')
      await expect(card).toBeHidden()
      await expect(correctionResult).toBeFocused()
      await correctionResult.press('Enter')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await expect(canvas.getByRole('button', { name: '查看节点：创建来料纠正检验', exact: true })).toHaveCount(0)
      await expectCanvasFits(editor)
      await card.getByRole('button', { name: '展开此节点', exact: true }).click()
      await expect(canvas.getByRole('button', { name: '查看节点：创建来料纠正检验', exact: true })).toBeVisible()
      await click('关闭画布说明')
      await click('查看节点：提交采购订单')
      await card.getByRole('tab', { name: '审批', exact: true }).click()
      await card.getByRole('tab', { name: '查看驳回采购订单路径', exact: true }).click()
      await expect(card.locator('[data-business-flow]')).toHaveAttribute('data-graph-status', 'rendered')
      await expect(editor.locator('[data-design-edge][data-highlighted][data-edge-to$=":reject_purchase_order"]')).toHaveCount(1)
      await expect(editor.locator('[data-design-edge][data-highlighted][data-edge-to$=":approve_purchase_order"]')).toHaveCount(0)
      assert(await editor.locator('[data-design-edge][data-highlighted] .erp-chain-design__edge').evaluateAll((lines) => lines.every((line) => {
        const markerId = /^url\(#(.+)\)$/.exec(line.getAttribute('marker-end'))?.[1]
        const arrow = document.getElementById(markerId)?.querySelector('path')
        return arrow && getComputedStyle(arrow).fill === getComputedStyle(line).stroke
      })), '所选审批路径的线条与箭头使用同一高亮色')
      await click('关闭画布说明')
      await search.fill('IQC')
      await search.press('Enter')
      await click('查看节点：自动建立逐行待检 IQC')
      await choose('查看一条链路交接', '质检拒绝进入处置')
      await card.getByRole('button', { name: '查看对方步骤', exact: true }).click()
      await expect(editor.locator('.erp-chain-design__toolbar')).toContainText('采购拒收处置')
      await search.fill('补换')
      await search.press('Enter')
      await click('返回来处')
      await expect(search).toHaveValue('IQC')
      await expectCanvasFits(editor)
      await expect(card).toContainText('质检拒绝进入处置')
      await click('关闭画布说明')
      await pickRoles('品质', '仓库')
      await click('缩小画布')
      await page.reload()
      await expect(editor).toBeVisible()
      await expect(roleTrigger).toHaveAccessibleName('岗位高亮：已选 2 个岗位')
      await expectCanvasFits(editor)
      await chooseLayout(editor, '业务泳道')
      await pickRoles('仓库')
      await click('适应画布全图')
      const editTab = editor.getByRole('tab', { name: '设计草稿', exact: true })
      await editTab.click()
      await chooseChainScope(page, '采购下单到入库应付')
      await chooseGranularity(editor, '业务步骤')
      await searchWholeLibrary(editor)
      const librarySearch = editor.getByRole('textbox', { name: '搜索节点库', exact: true })
      await librarySearch.fill('采购')
      await librarySearch.press('Enter')
      await click('查看节点：自动建立逐行待检 IQC')
      const list = editor.getByLabel('可加入的节点', { exact: true })
      await list.evaluate((element) => { element.scrollTop = 120 })
      const readWorking = () => readDraftStorage(page)
      await expectCanvasFits(editor)
      const beforeBlank = { working: await readWorking(), recent: await readDraftStorage(page, 'localStorage'), camera: await camera(), scroll: await list.evaluate((element) => element.scrollTop), nodes: await nodePositions() }
      assert(beforeBlank.scroll > 0, '使用已滚动的节点库验证原页不变')
      const pageCount = page.context().pages().length
      const drafts = editor.getByRole('tablist', { name: '草稿页签', exact: true })
      const originalDraft = drafts.getByRole('tab', { name: '草稿 1', exact: true })
      const newestDraft = drafts.getByRole('tab').last()
      const newView = editor.getByRole('button', { name: '新建空白视图', exact: true })
      const openBlankTab = async (keyboard = false) => {
        await expect(newView).toBeInViewport()
        if (keyboard) await newView.press('Enter')
        else await newView.click()
        await expect(newestDraft).toHaveAttribute('aria-selected', 'true')
        await expect(editor.getByLabel('当前探索范围', { exact: true })).toHaveText('尚未加载链路')
        assert.equal(page.context().pages().length, pageCount, '新建草稿留在当前页面')
      }

      await openBlankTab()
      await chooseGranularity(editor, '节点明细')
      await originalDraft.click()
      assert.deepEqual((await readWorking()).draft, beforeBlank.working.draft)
      assert.deepEqual(await nodePositions(), beforeBlank.nodes)
      await expect(card).toContainText('自动建立逐行待检 IQC')
      await expect(librarySearch).toHaveValue('采购')
      assert.equal(await list.evaluate((element) => element.scrollTop), beforeBlank.scroll)
      await newestDraft.click()
      await expect(grainControl(editor).getByRole('radio', { name: '节点明细', exact: true })).toBeChecked()
      await click('关闭当前草稿页签')
      await expect(drafts).toHaveCount(0)
      assert.deepEqual(await readWorking(), beforeBlank.working, '关闭空白页签恢复原草稿')
      assert.deepEqual(await readDraftStorage(page, 'localStorage'), beforeBlank.recent, '空白页签切换粒度及关闭都保留最近草稿')
      await expect.poll(camera).toBe(beforeBlank.camera)

      await openBlankTab(true)
      await expect(editor.getByRole('button', { name: '撤销', exact: true })).toBeDisabled()
      await expect(editor.getByRole('button', { name: '重做', exact: true })).toBeDisabled()
      await assertFirstEditPersistence(page, editor, beforeBlank.recent, assert)
      const recentAfterFirstEdit = await readDraftStorage(page, 'localStorage')
      await editor.getByRole('tab', { name: '业务地图', exact: true }).click()
      await click('流程探索，返回业务全流程地图')
      await assertOverviewReading(page, editor, assert, assertNoHorizontalOverflow)
      await page.setViewportSize({ width: 1920, height: 1080 })
      await editTab.click()
      await expect(newestDraft).toHaveAttribute('aria-selected', 'true')
      await expect(canvas.locator('[data-design-node^="map:"]')).toHaveCount(11)
      assert.deepEqual((await readWorking()).otherDrafts, [{ id: 1, ...beforeBlank.working }])
      const confirmClose = page.getByRole('dialog', { name: '关闭草稿页签？', exact: true })
      await click('关闭当前草稿页签')
      await expect(confirmClose).toBeVisible()
      await confirmClose.getByRole('button', { name: '继续编辑', exact: true }).click()
      await expect(newestDraft).toHaveAttribute('aria-selected', 'true')
      await click('关闭当前草稿页签')
      await confirmClose.getByRole('button', { name: '关闭页签', exact: true }).click()
      await expect(drafts).toHaveCount(0)
      assert.deepEqual(await readWorking(), beforeBlank.working, '刷新后仍能恢复另一个草稿')
      assert.deepEqual(await readDraftStorage(page, 'localStorage'), recentAfterFirstEdit, '切换和关闭页签不重排最近草稿')
      await chooseChainScope(page, '业务全流程地图')
      await expect(editor.getByRole('group', { name: '显示内容', exact: true })).toHaveCount(0)
      await click('查看步骤：销售受理到生产准备')
      await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
      await assertNoHorizontalOverflow(page)
      await expect(layoutTrigger(editor)).toContainText('业务泳道')
      await chooseLayout(editor, '阶段排布')
      await editor.getByRole('checkbox', { name: '异常与回接', exact: true }).check()
      const beforeReload = await readWorking()
      await page.reload()
      await editTab.click()
      await expect(layoutTrigger(editor)).toContainText('阶段排布')
      await expect(editor.getByRole('checkbox', { name: '异常与回接', exact: true })).toBeChecked()
      await expect(canvas.locator('[data-design-node$=":reject_sales_order"]')).toHaveCount(1)
      assert.deepEqual(await readWorking(), beforeReload, '刷新恢复本页的流程范围、排布和分支')
      assert.deepEqual(writes.get(page), [], '流程阅读和模拟示例不调用业务写接口')
    },
  }
}

async function assertOverviewNeighbors(page, editor, assert, assertNoHorizontalOverflow) {
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  const camera = () => canvas.locator('.erp-chain-design__surface').evaluate((element) => element.style.transform)
  const readDraft = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), readingKey)
  const bringIntoCanvas = (control) => expect.poll(async () => {
    const [area, box] = await Promise.all([canvas.boundingBox(), control.boundingBox()])
    if (!area || !box) return false
    if (box.y >= area.y + 8 && box.y + box.height <= area.y + area.height - 8) return true
    const dy = box.y + box.height / 2 - (area.y + area.height / 2)
    await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
    await page.mouse.wheel(0, dy)
    return false
  }, { message: `滚动画布可完整看到 ${control}` }).toBe(true)

  const production = '生产执行、成品入库与包装'
  const productionControl = canvas.getByRole('button', { name: `查看上下游（7）：${production}`, exact: true })
  await expect(canvas.locator('[data-overview-band]')).toHaveCount(4)
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  await expect(canvas.locator('[data-design-edge] [data-readable-label]')).toHaveCount(0)
  await expect(canvas.locator('[data-neighbor-wire]')).toHaveCount(0)
  await expect(productionControl).toBeVisible()
  const before = await readDraft()
  const overviewCamera = await camera()
  await productionControl.press('Enter')
  const panel = canvas.getByRole('region', { name: `${production}的上下游`, exact: true })
  await expect(panel).toBeVisible()
  await expect(productionControl).toHaveAttribute('aria-expanded', 'true')
  await expect(panel.getByRole('region', { name: '上游', exact: true }).getByRole('button')).toHaveCount(4)
  await expect(panel.getByRole('region', { name: '下游', exact: true }).getByRole('button')).toHaveCount(1)
  await expect(panel.locator('[data-overview-relation]')).toHaveCount(7)
  await expect(panel.locator('[data-neighbor-wire]')).toHaveCount(5)
  await expect(panel.locator('[data-neighbor-wire] [data-label-placement="inline"]')).toHaveCount(5)
  assert(await panel.evaluate((element) => {
    const current = element.querySelector('[data-neighbor-current]').getBoundingClientRect()
    const ports = new Map([...element.querySelectorAll('[data-overview-relation]')].map((port) => [port.dataset.overviewRelation, port]))
    return [...element.querySelectorAll('[data-neighbor-wire]')].every((wire) => {
      const port = ports.get(wire.dataset.neighborWire)
      const peer = port.getBoundingClientRect()
      const incoming = port.closest('[data-neighbor-side]').dataset.neighborSide === 'upstream'
      const path = wire.querySelector('.erp-chain-design__edge')
      const matrix = path.getScreenCTM()
      const start = path.getPointAtLength(0).matrixTransform(matrix)
      const end = path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix)
      const source = incoming ? peer : current
      const target = incoming ? current : peer
      const frame = wire.querySelector('.erp-chain-design__edge-label rect')
      return !path.getAttribute('d').includes(' C ') && Math.abs(frame.getBoundingClientRect().height / matrix.a - 28) < 0.2 &&
        Math.abs(frame.rx.baseVal.value - 14) < 0.2 &&
        Math.abs(start.x - source.right) < 2 && Math.abs(end.x - target.left) < 3 &&
        start.y > source.top && start.y < source.bottom && end.y > target.top && end.y < target.bottom &&
        end.x > start.x && path.getAttribute('marker-end')
    })
  }), '普通连线按业务方向连接两侧的链路和中心卡片')
  assert(await panel.evaluate((element) => {
    const band = element.parentElement.querySelector('[data-overview-band="primary"]').getBoundingClientRect()
    return element.getBoundingClientRect().top > band.bottom
  }), '上下游面板在当前业务分组下展开')
  const details = panel.locator('[data-neighbor-selection]')
  const supply = panel.getByRole('button', { name: /合格材料供应生产/u })
  await bringIntoCanvas(supply)
  const supplyWire = panel.locator(`[data-neighbor-wire="${await supply.getAttribute('data-overview-relation')}"]`)
  await supplyWire.locator('.erp-chain-design__edge-label').click()
  await expect(supply).toHaveAttribute('aria-pressed', 'true')
  await expect(details).toContainText('合格材料供应生产')
  const exceptionTrack = panel.getByRole('region', { name: '生产异常决策与执行的异常与回接', exact: true })
  await expect(exceptionTrack.locator('[data-direction="downstream"]')).toHaveText('在制异常')
  const condition = exceptionTrack.getByRole('button', { name: /生产异常决策与执行 → 生产执行、成品入库与包装/u })
  await expect(condition).toHaveAttribute('data-direction', 'upstream')
  await bringIntoCanvas(condition)
  await condition.click()
  await expect(details).toContainText('让步原批或返工重做新批按条件继续；报废原批终止')
  await expect(canvas.locator('[data-overview-endpoint]')).toHaveCount(2)
  await expect(canvas.locator('[data-design-node="map:production_exception"]')).toHaveAttribute('data-overview-endpoint', 'true')
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  assert.deepEqual(await readDraft(), before, '阅读上下游不改草稿')
  const otherSteps = panel.getByRole('button', { name: '查看对方步骤', exact: true })
  await bringIntoCanvas(otherSteps)
  if (process.env.STYLE_L1_OUTPUT_DIR) {
    await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/flow-explorer-local-relations.png`, animations: 'disabled' })
  }
  const panelCamera = await camera()
  await otherSteps.click()
  await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
  await expect(editor.getByRole('button', { name: '流程范围：生产异常决策与执行', exact: true })).toBeVisible()
  await editor.getByRole('button', { name: '返回来处', exact: true }).click()
  await expect(condition).toHaveAttribute('aria-pressed', 'true')
  await expect(otherSteps).toBeFocused()
  await expect.poll(camera).toBe(panelCamera)
  await otherSteps.press('Escape')
  await expect(panel).toBeHidden()
  await expect(productionControl).toBeFocused()
  await expect.poll(camera).toBe(overviewCamera)
  assert.deepEqual(await readDraft(), before, '返回与收起保留原草稿')

  await productionControl.press('Enter')
  await condition.press('Enter')
  const switchLayout = editor.locator('[data-diagram-layout-action="toggle"]')
  for (const direction of ['TB', 'LR']) {
    await switchLayout.press('Enter')
    await expect(canvas).toHaveAttribute('data-direction', direction)
    await expect(productionControl).toHaveAttribute('aria-expanded', 'true')
    await expect(condition).toHaveAttribute('aria-pressed', 'true')
    await expect(details).toBeInViewport({ ratio: 0.9 })
    await expect(switchLayout).toBeFocused()
    await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  }
  await otherSteps.press('Escape')
  await expect(panel).toBeHidden()
  await expect(productionControl).toBeFocused()
  await expect(editor.getByRole('button', { name: '适应画布全图', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await page.setViewportSize({ width: 705, height: 985 })
  const fitWidth = editor.getByRole('button', { name: '适配画布宽度', exact: true })
  await fitWidth.click()
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
  const purchase = canvas.getByRole('button', { name: '查看上下游（7）：采购下单到入库应付', exact: true })
  await bringIntoCanvas(purchase)
  await purchase.click()
  const purchasePanel = canvas.getByRole('region', { name: '采购下单到入库应付的上下游', exact: true })
  const replacement = purchasePanel.getByRole('button', { name: /采购拒收处置 → 采购下单到入库应付/u })
  await bringIntoCanvas(replacement)
  await replacement.click()
  await expect(purchasePanel.locator('[data-neighbor-selection]')).toContainText('补换待收重新进入收货与检验')
  await bringIntoCanvas(purchasePanel.getByRole('button', { name: '查看对方步骤', exact: true }))
  await assertNoHorizontalOverflow(page)
  await page.setViewportSize({ width: 465, height: 985 })
  await expect(purchasePanel.locator('.erp-chain-design__neighbor-lines')).toBeHidden()
  assert(await purchasePanel.evaluate((element) => {
    const upstream = element.querySelector('[data-neighbor-side="upstream"]').getBoundingClientRect()
    const current = element.querySelector('[data-neighbor-current]').getBoundingClientRect()
    const downstream = element.querySelector('[data-neighbor-side="downstream"]').getBoundingClientRect()
    return upstream.bottom < current.top && current.bottom < downstream.top && element.scrollWidth <= element.clientWidth + 1
  }), '窄屏纵向列出上游、当前链路和下游')
  await page.setViewportSize({ width: 705, height: 985 })
  await replacement.press('Escape')
  await expect(purchase).toBeFocused()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await editor.getByRole('button', { name: '适应画布全图', exact: true }).click()
  const fullCamera = await camera()
  await editor.getByRole('button', { name: '放大画布', exact: true }).click()
  await expect.poll(camera).not.toBe(fullCamera)
  const zoomedCamera = await camera()
  const productionSteps = canvas.getByRole('button', { name: `查看步骤：${production}`, exact: true })
  await productionSteps.click()
  await expect(canvas).toHaveAttribute('data-view-mode', 'all')
  await expect(canvas).toHaveAttribute('data-reading-layers', 'mainline')
  await editor.getByRole('button', { name: '返回来处', exact: true }).click()
  await expect(productionSteps).toBeFocused()
  await expect.poll(camera).toBe(zoomedCamera)
  await editor.getByRole('button', { name: '适应画布全图', exact: true }).click()
}

async function assertOverviewReading(page, editor, assert, assertNoHorizontalOverflow) {
  await page.setViewportSize({ width: 1280, height: 720 })
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  const purchase = '采购下单到入库应付'
  const purchaseCard = canvas.getByRole('button', { name: `查看步骤：${purchase}`, exact: true })
  const cards = canvas.locator('[data-overview-card]')
  await expect(cards).toHaveCount(11)
  await page.evaluate((key) => {
    const saved = JSON.parse(sessionStorage.getItem(key))
    saved.presentation.layers = ['mainline', 'supply', 'exception', 'correction', 'impact']
    saved.map.expandedChains = ['purchase_to_inventory', 'purchase_quality_disposition', 'production_to_inventory']
    sessionStorage.setItem(key, JSON.stringify(saved))
  }, readingKey)
  await page.reload()
  await expect(canvas.locator('[data-design-node]')).toHaveCount(11)
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  await expect(canvas.locator('.erp-chain-design__lane')).toHaveCount(0)
  await expect(canvas.getByRole('button', { name: /^(展开|收起)步骤：/u })).toHaveCount(0)
  await expect(editor.getByRole('group', { name: '显示内容', exact: true })).toHaveCount(0)
  await expect(editor.getByRole('group', { name: '展开一步', exact: true })).toHaveCount(0)
  const band = canvas.locator('[data-overview-band]')
  await expect(band).toHaveCount(4)
  assert(await band.evaluateAll((bands) => bands.every((node) => {
    return getComputedStyle(node).boxShadow === 'none' &&
      ['::before', '::after'].every((part) => ['none', 'normal'].includes(getComputedStyle(node, part).content))
  })), '分组使用平面底色和边框')
  assert(await cards.evaluateAll((cards) => cards.every((card) => {
    const label = card.querySelector('.erp-chain-design__node-body')
    const title = label.querySelector('strong').getBoundingClientRect()
    const body = label.getBoundingClientRect()
    const bounds = card.getBoundingClientRect()
    const trigger = card.querySelector('[data-overview-neighbors-trigger]')
    const related = trigger.getBoundingClientRect()
    return Math.abs(body.right - related.left) < 1 && Math.abs(body.top - related.top) < 1 &&
      Math.abs(body.height - related.height) < 1 && title.right < related.left &&
      related.right <= bounds.right && related.bottom <= bounds.bottom &&
      parseFloat(getComputedStyle(trigger).borderInlineStartWidth) > 0
  })), '卡片左侧进入链路，右侧是等高的上下游点击区')
  if (process.env.STYLE_L1_OUTPUT_DIR) {
    await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/overview-main-lines.png`, animations: 'disabled' })
  }

  await purchaseCard.click()
  await expect(canvas).toHaveAttribute('data-view-mode', 'mainline')
  await expect(editor.getByRole('button', { name: `流程范围：${purchase}`, exact: true })).toBeVisible()
  await expect(canvas.getByRole('button', { name: '查看节点：登记采购到货实点', exact: true })).toHaveCount(1)
  await expect(canvas.getByRole('button', { name: '查看节点：创建采购拒收处置', exact: true })).toHaveCount(0)
  await expect(band).toHaveCount(0)
  await expect(cards).toHaveCount(0)
  await editor.getByRole('button', { name: '返回来处', exact: true }).click()
  await expect(purchaseCard).toBeFocused()
  await expect(canvas.locator('[data-design-edge]')).toHaveCount(2)
  await assertNoHorizontalOverflow(page)
}

function readDraftStorage(page, area = 'sessionStorage') {
  return page.evaluate(({ key, area }) => JSON.parse(window[area].getItem(key)), { key: workingKey, area })
}

async function assertFirstEditPersistence(page, editor, previous, assert) {
  const blank = await readDraftStorage(page)
  assert.deepEqual(blank.draft.nodes, [])
  assert.equal(blank.sessionOnly, true)
  assert.deepEqual(await readDraftStorage(page, 'localStorage'), previous)
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem
    window.__restoreFlowViewStorage = () => {
      Storage.prototype.setItem = original
      delete window.__restoreFlowViewStorage
    }
    Storage.prototype.setItem = function failViewStorage(storageKey, value) {
      if (this === localStorage && storageKey === key) throw new DOMException('Test storage limit', 'QuotaExceededError')
      return original.call(this, storageKey, value)
    }
  }, workingKey)
  const retry = editor.getByRole('button', { name: '重试自动保留', exact: true })
  try {
    await editor.getByRole('button', { name: '加载业务全流程地图', exact: true }).click()
    await expect(editor.locator('[data-design-node^="map:"]')).toHaveCount(11)
    await expect(retry).toBeVisible()
    assert.deepEqual(await readDraftStorage(page), blank, '首次编辑保存失败时回滚标签页缓存')
    assert.deepEqual(await readDraftStorage(page, 'localStorage'), previous, '首次编辑保存失败时仍能恢复上一次草稿')
  } finally {
    await page.evaluate(() => window.__restoreFlowViewStorage?.())
  }
  await retry.click()
  await expect(retry).toHaveCount(0)
  const saved = await readDraftStorage(page)
  assert(saved.draft.nodes.length > 0)
  assert.equal(Object.hasOwn(saved, 'sessionOnly'), false)
  assert.deepEqual(await readDraftStorage(page, 'localStorage'), { draft: saved.draft }, '首次编辑保存成功后成为最近草稿')
}

async function assertCompactExplorerLayout(page, editor, assert, assertNoHorizontalOverflow) {
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  const canvasGeometry = () => canvas.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { x: box.x + scrollX, y: box.y + scrollY, width: box.width, height: box.height }
  })
  const search = editor.getByRole('textbox', { name: '搜索链路或业务节点', exact: true })
  const list = editor.getByLabel('匹配节点', { exact: true })
  const readViews = () => page.evaluate((key) => ({
    durable: localStorage.getItem(key), working: sessionStorage.getItem(key),
  }), workingKey)
  const original = await readViews()
  for (const width of [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 816 })
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
    await waitForFiniteAnimations(page, { selector: '.erp-chain-design__canvas-bar' })
    const rows = await editor.evaluate((root) => {
      const box = (selector) => root.querySelector(selector).getBoundingClientRect()
      const header = box('.erp-dev-page-header')
      const tools = box('[aria-label="链路探索工具"]')
      const search = box('[aria-label="链路探索工具"] .erp-search-input')
      const scope = box('[data-picker="scope"].erp-chain-design__picker-trigger')
      const display = box('.erp-chain-design__granularity')
      const displayElement = root.querySelector('.erp-chain-design__grain-card small')
      const role = box('[data-picker="role"].erp-chain-design__picker-trigger')
      const actions = box('.erp-chain-design__canvas-actions')
      const graph = box('.erp-chain-design__viewport')
      const actionRow = root.querySelector('[aria-label="显示内容与画布操作"]')
      const actionBounds = actionRow.getBoundingClientRect()
      const controls = [...actionRow.children].map((item) => item.getBoundingClientRect())
      return {
        pickersFit: [...root.querySelectorAll('.erp-chain-design__picker-trigger')].every((button) =>
          button.getBoundingClientRect().right <= button.parentElement.getBoundingClientRect().right + 1
        ),
        searchInContentToolbar: header.bottom <= tools.top && search.top >= tools.top &&
          search.bottom <= tools.bottom && search.left >= tools.left && search.right <= tools.right,
        sharedViewRow: scope.top < display.bottom && role.top < scope.bottom && display.top < role.bottom,
        sharedActionRow: controls.every((item, index) =>
          Math.abs((item.top + item.bottom) - (actions.top + actions.bottom)) <= 2 &&
          item.left >= actionBounds.left && item.right <= actionBounds.right + 1 &&
          (index === 0 || controls[index - 1].right <= item.left)
        ),
        actionsAboveGraph: actions.bottom <= graph.top + 1,
        actionsBelowSettings: actions.top >= Math.max(scope.bottom, display.bottom, role.bottom),
        lastControlGap: graph.top - actions.bottom,
        diagramControlsHeight: graph.top - tools.bottom,
        canvasHeight: graph.height,
        captionLine: parseFloat(getComputedStyle(displayElement).lineHeight),
      }
    })
    assert(rows.pickersFit, `${width}px 范围和岗位按钮不压住相邻控件`)
    assert(rows.searchInContentToolbar, `${width}px 链路搜索在页头下方的正文工具栏完整显示`)
    assert(rows.sharedViewRow, `${width}px 范围、展示粒度及岗位高亮同排可用`)
    assert(rows.sharedActionRow, `${width}px 显示内容、用途与画布操作同排且互不遮挡`)
    assert(rows.actionsAboveGraph && rows.lastControlGap <= 8, `${width}px 画布操作紧贴图的上边界`)
    assert(rows.actionsBelowSettings, '画布操作位于阅读设置下方')
    assert(rows.diagramControlsHeight <= 95 + rows.captionLine && rows.canvasHeight >= 500,
      `${width}px 看图设置保持紧凑，首屏留出至少 500px 画布，实测 ${JSON.stringify(rows)}`)
  }
  await page.setViewportSize({ width: 1920, height: 816 })
  await expect(editor.getByRole('complementary', { name: '业务节点查找结果' })).toBeHidden()
  await expect(search).toBeVisible()
  const usedWidth = () => canvas.evaluate((element) => ({
    canvas: element.getBoundingClientRect().width,
    workspace: element.closest('.erp-chain-design__workspace').clientWidth,
  }))
  await expect.poll(async () => {
    const { canvas, workspace } = await usedWidth()
    return Math.abs(canvas - workspace)
  }, { message: '初始画布占满工作区' }).toBeLessThanOrEqual(2)
  await search.press('Enter')
  await expect(list).toBeVisible()
  await expect.poll(async () => {
    const { canvas, workspace } = await usedWidth()
    return workspace - canvas
  }, { message: '打开节点库后为右侧结果留出空间' }).toBeGreaterThan(250)
  const initial = await canvas.boundingBox()
  assert(initial.height >= 560, '常见桌面窗口保留至少 560px 画布，容纳入口及范围两行页头')
  const libraryBox = await editor.getByRole('complementary', { name: '业务节点查找结果', exact: true }).boundingBox()
  const libraryWidth = libraryBox.width
  assert(libraryBox.x >= initial.x + initial.width - 1, '搜索结果在画布右侧展开')
  const visibleItems = await list.evaluate((element) => {
    const area = element.getBoundingClientRect()
    return [...element.children].filter((node) => {
      const box = node.getBoundingClientRect()
      return box.top >= area.top && box.bottom <= area.bottom
    }).length
  })
  assert(visibleItems >= 5, '节点库首屏完整展示至少五项，并保留原字号和搜索筛选')
  await search.fill('采购')
  await search.press('Enter')
  await list.evaluate((element) => { element.scrollTop = 160 })
  const scrollTop = await list.evaluate((element) => element.scrollTop)
  await editor.getByRole('button', { name: '收起查找结果', exact: true }).click()
  await expect(search).toBeVisible()
  await expect(list).toBeHidden()
  await expect.poll(async () => (await canvas.boundingBox()).width,
    { message: '收起节点库把横向空间交还画布' }).toBeGreaterThanOrEqual(initial.width + libraryWidth - 1)
  await search.press('Enter')
  await expect(search).toHaveValue('采购')
  assert.equal(await list.evaluate((element) => element.scrollTop), scrollTop, '展开后保留节点库滚动位置')
  await search.fill('')
  await search.press('Enter')
  await list.evaluate((element) => { element.scrollTop = 0 })
  for (const size of [
    { width: 1920, height: 816 },
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(size)
    await assertNoHorizontalOverflow(page)
    await expect(editor.getByRole('button', { name: '导出当前范围', exact: true })).toBeInViewport()
    const beforeLegend = await canvasGeometry()
    const trigger = editor.getByRole('button', { name: '图例与操作说明', exact: true })
    await trigger.click()
    const legend = editor.getByRole('dialog', { name: '画布图例', exact: true })
    await expect(legend).toBeVisible()
    await expect(legend.locator('[data-current-legend] [data-type]')).not.toHaveCount(0)
    await legend.getByText('查看完整图例', { exact: true }).click()
    await expect(legend.locator('[data-complete-legend] [data-type]')).toHaveCount(9)
    const bounds = await legend.boundingBox()
    assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= size.width && bounds.y + bounds.height <= size.height, '图例一键可看且不超出窗口')
    assert.deepEqual(await canvasGeometry(), beforeLegend, '打开图例不挤动画布；短窗口滚动不改变文档内布局')
    await legend.press('Escape')
    await expect(legend).toBeHidden()
    await expect(trigger).toBeFocused()
  }
  assert.deepEqual(await readViews(), original, '布局收起、搜索、图例和窗口变化保留当前探索记录')
  await page.setViewportSize({ width: 1920, height: 1080 })
}
