import { expect } from 'playwright/test'
import { createFlowExplorerApprovalScenario } from './devFlowExplorerApprovalScenario.mjs'
import { grainControl, chooseChainScope, chooseGranularity, chooseLayout } from './devFlowExplorerControls.mjs'
import { chooseDiagramOverview, expectDiagramControlTooltip } from './diagramViewControlsAssertions.mjs'

export async function expectCanvasFits(editor) {
  await chooseDiagramOverview(editor.getByRole('button', { name: '适应画布全图', exact: true }))
  await expect(editor.getByRole('button', { name: '重置画布为 100%', exact: true })).toHaveAttribute('aria-pressed', 'false')
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  await expect.poll(() => canvas.evaluate((area) => {
    const frame = area.getBoundingClientRect()
    const items = [...area.querySelectorAll('[data-design-node], [data-design-edge], .erp-chain-design__lane, [data-chain-section]')]
    return items.length > 0 && items.every((item) => {
      const box = item.getBoundingClientRect()
      return box.left >= frame.left - 1 && box.top >= frame.top - 1 &&
        box.right <= frame.right + 1 && box.bottom <= frame.bottom + 1
    })
  }), { message: '当前范围的节点、连线、泳道和分段标题完整显示' }).toBe(true)
}

export function createDevBusinessChainDesignViewportScenarios({
  assert,
  startNoWriteAudit,
}) {
  const writes = new WeakMap()
  return [
    createFlowExplorerApprovalScenario({ assert }),
    {
      name: 'dev-business-chain-map-fit-width-desktop',
      path: '/__dev/flow-explorer?chain=all',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        await assertChainFitWidth(page, assert)
        assert.deepEqual(writes.get(page), [], '适配展开链路不调用业务写接口')
      },
    },
    {
      name: 'dev-business-chain-design-viewport-desktop',
      path: '/__dev/flow-explorer?chain=all',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const editor = page.getByRole('region', {
          name: '流程探索',
          exact: true,
        })
        const controls = editor.getByRole('group', { name: '画布视图操作', exact: true })
        await expectCanvasFits(editor)
        await assertChainDesignNavigation(page, editor, assert)
        await chooseChainScope(page, '业务全流程地图')
        await assertChainDesignPageHeight(page, editor, assert)
        const normalBounds = await editor.boundingBox()
        await editor
          .getByRole('button', { name: '全屏探索', exact: true })
          .click()
        const exitFullscreen = controls.getByRole('button', { name: '退出全屏', exact: true })
        await exitFullscreen.hover()
        await expectDiagramControlTooltip(controls, '退出全屏')
        const legendButton = controls.locator('[data-diagram-legend-action]')
        const legend = editor.getByRole('complementary', { name: '画布图例', exact: true })
        await expect(legend).toBeVisible()
        await expect(controls.getByRole('button', { name: '隐藏图例' })).toHaveAttribute('aria-pressed', 'true')
        await expect(legend).toBeInViewport({ ratio: 0.99 })
        await legendButton.press('Enter')
        await expect(legend).toBeHidden()
        await expect(legendButton).toBeFocused()
        await expect(legendButton).toHaveAccessibleName('显示图例')
        await legendButton.press('Space')
        await expect(legend).toBeVisible()
        await expect(exitFullscreen).toBeVisible()
        await editor
          .getByRole('button', { name: '适应画布全图', exact: true })
          .click()
        await exitFullscreen.click()
        await expect(controls.getByRole('button', { name: '全屏探索', exact: true })).toBeFocused()
        assert.deepEqual(await editor.boundingBox(), normalBounds, '退出全屏恢复占满页面的布局')
        assert.deepEqual(
          writes.get(page),
          [],
          '缩放、滚动和适应画布不调用业务写接口'
        )
      },
    },
  ]
}

async function assertChainFitWidth(page, assert) {
  const editor = page.getByRole('region', { name: '流程探索', exact: true })
  const action = (name) => editor.getByRole('button', { name, exact: true })
  const canvas = editor.getByRole('region', { name: '流程探索画布', exact: true })
  const fitWidth = action('适配画布宽度')
  const fitAll = action('适应画布全图')
  const working = () => page.evaluate(() => sessionStorage.getItem('plush-workbench:business-chain-design:reading'))
  const detail = (name) => chooseGranularity(editor, name)
  const stepIds = () => editor.locator('[data-design-node]:not([data-design-node^="map:"])').evaluateAll((nodes) => nodes.map((node) => node.dataset.designNode))
  const assertReadable = async (ids, label) => {
    await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => canvas.evaluate((area, ids) => {
      const viewport = area.getBoundingClientRect()
      const nodes = [...area.querySelectorAll('[data-design-node]')].filter((node) => ids.includes(node.dataset.designNode))
      const boxes = nodes.map((node) => node.getBoundingClientRect())
      const edges = [...area.querySelectorAll('[data-design-edge]')].filter((edge) =>
        ids.includes(edge.dataset.edgeFrom) && ids.includes(edge.dataset.edgeTo)
      ).map((edge) => edge.getBoundingClientRect())
      const left = Math.min(...boxes.map((box) => box.left))
      const right = Math.max(...boxes.map((box) => box.right))
      const top = Math.min(...boxes.map((box) => box.top))
      const scale = (boxes[0]?.width ?? 0) / 176
      return boxes.length === ids.length && boxes.length > 1 &&
        left >= viewport.left && right <= viewport.right + 1 &&
        top >= viewport.top && top < viewport.top + 80 &&
        edges.every((edge) => edge.left >= viewport.left && edge.right <= viewport.right + 1 && edge.top >= viewport.top) &&
        (scale >= 0.99 || (right - left) / viewport.width > 0.9)
    }, ids), { message: `${label}：链内步骤和连线从画布顶部开始并适配宽度` }).toBe(true)
  }
  await expectCanvasFits(editor)
  await page.setViewportSize({ width: 1024, height: 900 })
  await expect(fitAll).toHaveAttribute('aria-pressed', 'true')
  await expectCanvasFits(editor)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await chooseChainScope(page, '采购下单到入库应付')
  await detail('链路概览')
  await action('查看步骤：采购下单到入库应付').click()
  await expectCanvasFits(editor)
  const purchaseIds = await stepIds()
  assert(purchaseIds.length > 10, '复现有多行步骤的采购链路')
  await fitWidth.click()
  await assertReadable(purchaseIds, '采购链路')
  await assertNodeAndEdgeVisualSemantics(editor, assert)
  await fitAll.click()
  await detail('链路概览')
  await expectCanvasFits(editor)
  await expect(editor.locator('[data-diagram-zoom-label]')).toHaveText('100%')
  await action('重置画布为 100%').click()
  await action('查看步骤：采购下单到入库应付').click()
  await expectCanvasFits(editor)
  await detail('链路概览')
  await fitWidth.click()
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
  const readCamera = () => canvas.locator('.erp-chain-design__surface').evaluate((element) => element.style.transform)
  const overviewCamera = await readCamera()
  await action('查看步骤：采购下单到入库应付').click()
  await expectCanvasFits(editor)
  await fitWidth.click()
  const beforeFit = await working()
  for (const width of [1280, 1440, 1600, 1024, 1920]) {
    await page.setViewportSize({ width, height: 1080 })
    await assertReadable(purchaseIds, `${width}px 窗口`)
    if (width >= 1280) {
      const toolbar = editor.getByRole('group', { name: '图形显示', exact: true })
      await expect(toolbar.getByRole('radio')).toHaveCount(4)
      await expect.poll(() => toolbar.evaluate((row) => {
        const bounds = row.getBoundingClientRect()
        const controls = [...row.querySelectorAll('label, button, [data-diagram-zoom-label], .erp-chain-design__scope-count')]
          .filter((item) => item.offsetWidth && item.getAttribute('aria-hidden') !== 'true')
        const middle = (bounds.top + bounds.bottom) / 2
        return row.scrollWidth <= row.clientWidth + 1 && controls.every((item) => {
          const box = item.getBoundingClientRect()
          return box.top < middle && box.bottom > middle && box.left >= bounds.left - 1 && box.right <= bounds.right + 1
        })
      }), { message: `${width}px 粒度、布局、计数和视图操作保持单排` }).toBe(true)
    }
  }
  const inline = await canvas.boundingBox()
  await action('全屏探索').click()
  await expect(action('退出全屏')).toBeVisible()
  await expectCanvasFits(editor)
  const fullscreen = await canvas.boundingBox()
  assert(fullscreen.height > inline.height, '全屏自动取景使用更高的实际画布')
  await action('重置画布为 100%').click()
  await action('退出全屏').click()
  await expect(action('全屏探索')).toBeFocused()
  await expectCanvasFits(editor)
  const returned = await canvas.boundingBox()
  assert(returned.height < fullscreen.height, '退出后重新使用原位画布取景')
  console.info(`[chain-fit-width] inline=${inline.width}x${inline.height} fullscreen=${fullscreen.width}x${fullscreen.height} returned=${returned.width}x${returned.height}`)
  assert.deepEqual(await working(), beforeFit, '宽度适配和窗口变化只更新镜头，不改范围、节点或布局')

  await detail('含异常步骤')
  await expectCanvasFits(editor)
  await assertNodeAndEdgeVisualSemantics(editor, assert)
  await detail('链路概览')
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(readCamera).toBe(overviewCamera)
  await expect(canvas.locator('[data-design-node]')).toHaveCount(1)
  await expect(canvas.locator('[data-design-node="map:purchase_to_inventory"]')).toBeInViewport({ ratio: 1 })
  await fitAll.click()
  await expectCanvasFits(editor)
  await chooseChainScope(page, '业务全流程地图')
  await action('查看明细：委外发料到回货应付').click()
  const outsourceIds = await stepIds()
  assert(outsourceIds.every((id) => !purchaseIds.includes(id)), '进入委外时仅显示委外步骤')
  await fitWidth.click()
  await assertReadable(outsourceIds, '委外链路')
  await fitAll.click()
  await page.goBack()
  await action('查看明细：采购下单到入库应付').click()
  await expect(canvas).toHaveAttribute('data-view-mode', 'all')
  await expect(canvas.locator('[data-design-node$=":reject_purchase_order"]')).toHaveCount(1)
  await expectCanvasFits(editor)
  const mainlinePurchaseIds = await stepIds()
  assert(mainlinePurchaseIds.length > 10 && mainlinePurchaseIds.every((id) => !outsourceIds.includes(id)),
    '由总图重新打开采购链路时显示采购节点明细')
  await fitWidth.click()
  await assertReadable(mainlinePurchaseIds, '由总图重新进入采购链路')
  await action('放大画布').click()
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'false')
  await fitWidth.click()
  await assertReadable(mainlinePurchaseIds, '手动放大后重新适配仍对准正在查看的链路')
  await page.goBack()
  await fitAll.click()
  const bounds = await canvas.boundingBox()
  assert(await editor.locator('[data-design-node], [data-design-edge]').evaluateAll((items, bounds) => items.every((item) => {
    const rect = item.getBoundingClientRect()
    return rect.left >= bounds.x && rect.top >= bounds.y && rect.right <= bounds.x + bounds.width + 1 && rect.bottom <= bounds.y + bounds.height + 1
  }), bounds), '适应全图仍包含全部概览卡片和两条主干')
  await expect(canvas.locator('[data-design-node]')).toHaveCount(11)
  await action('查看明细：采购下单到入库应付').click()
  assert.deepEqual(await stepIds(), mainlinePurchaseIds)
  await fitWidth.click()
  await assertReadable(mainlinePurchaseIds, '全图返回采购链路阅读')
  await fitAll.click()
  await expectCanvasFits(editor)
}

async function assertNodeAndEdgeVisualSemantics(editor, assert) {
  const legendPanel = editor.getByRole('complementary', { name: '画布图例', exact: true })
  await expect(legendPanel).toBeVisible()
  const currentLegend = legendPanel.locator('[data-current-legend]')
  await expect(currentLegend.locator('[data-path-meaning="exception"]')).toBeVisible()
  await expect(currentLegend.locator('[data-line-kind="pending"]')).toHaveCount(0)
  await expect(legendPanel.locator('[data-complete-legend]')).toHaveCount(0)
  const visual = await editor.evaluate((root) => {
    const legend = root.querySelector('[data-current-legend]')
    const icon = (element) => element.querySelector('[data-node-type-icon] svg')?.getAttribute('data-icon')
    const dataFace = (element) => element.querySelector('.erp-chain-design__data-face')
    const types = [...legend.querySelectorAll('[data-type]')].map((item) => ({
      type: item.dataset.type,
      icon: icon(item),
      terminal: item.dataset.legendOutline === 'end',
      label: item.textContent.trim(),
    }))
    const outlines = [...legend.querySelectorAll('[data-type]')].map((item) => [item.dataset.type, item.dataset.legendOutline])
    const iconsByType = {
      task: 'user',
      business_action: 'user',
      document: 'object',
      record: 'object',
      master: 'store',
      group: 'group',
      result: 'object',
      rule: 'annotation',
      system: 'service',
    }
    const expectedIcon = (type, terminal) => type === 'result' && terminal ? 'end' : iconsByType[type]
    const matchesLegend = (element) => {
      const icons = element.querySelectorAll('[data-node-type-icon]')
      return icons.length === 1 && icons[0].getAttribute('aria-hidden') === 'true' &&
        icon(element) === expectedIcon(icons[0].dataset.nodeTypeIcon, element.hasAttribute('data-terminal') || element.hasAttribute('data-terminal-result'))
    }
    const edge = (element) => {
      const line = element.querySelector('.erp-chain-design__edge, svg > path')
      const marker = /^url\(#(.+)\)$/.exec(line.getAttribute('marker-end') || '')?.[1]
      const label = element.querySelector('text')
      const isLegend = element.hasAttribute('data-line-kind')
      return {
        name: element.getAttribute('aria-label'),
        color: getComputedStyle(line).stroke,
        dash: getComputedStyle(line).strokeDasharray,
        arrow: marker ? getComputedStyle(document.getElementById(marker).querySelector('path'))[element.dataset.wireKind === 'main' ? 'fill' : 'stroke'] : null,
        kind: element.dataset.wireKind,
        labelColor: label ? getComputedStyle(label).fill : isLegend ? getComputedStyle(element).color : null,
        label: label?.textContent.trim() || (isLegend ? element.querySelector('span').textContent.trim() : null),
      }
    }
    return {
      types: types.map((entry) => ({ ...entry, expected: expectedIcon(entry.type, entry.terminal) })),
      outlines,
      nodes: [...root.querySelectorAll('[data-design-node]')].map((node) => {
        const face = dataFace(node)
        const faceStyle = face && getComputedStyle(face)
        return {
          matches: matchesLegend(node),
          typeMatches: node.dataset.type === node.querySelector('[data-node-type-icon]')?.dataset.nodeTypeIcon,
          type: node.dataset.type,
          outline: node.dataset.nodeOutline,
          terminal: node.hasAttribute('data-terminal'),
          title: node.querySelector('strong').textContent.trim(),
          background: faceStyle?.fill || getComputedStyle(node.querySelector('.erp-chain-design__node-body')).backgroundColor,
          domain: node.dataset.domain,
          iconFill: getComputedStyle(node.querySelector('[data-node-type-icon]')).backgroundColor,
          fold: / Z M .* V .* H /u.test(face?.getAttribute('d')),
          exception: node.hasAttribute('data-exception-node'),
          border: getComputedStyle(node.querySelector('.erp-chain-design__node-body')).borderTopStyle,
          stroke: faceStyle?.stroke || (node.dataset.nodeOutline === 'end'
            ? getComputedStyle(node.querySelector('[data-notation-mark="end"]')).stroke
            : getComputedStyle(node.querySelector('.erp-chain-design__node-body')).borderTopColor),
        }
      }),
      libraryMatches: [...root.querySelectorAll('.erp-chain-design__library-item')].every(matchesLegend),
      exceptions: [...root.querySelectorAll('[data-design-edge="exception"]')].map(edge),
      normal: edge(root.querySelector('[data-wire-kind="main"]')),
      legendException: getComputedStyle(legend.querySelector('[data-path-meaning="exception"] svg > path')).stroke,
      pathSamples: [...legend.querySelectorAll('[data-path-meaning]')].map((item) => {
        const paths = [...root.querySelectorAll(`[data-path-kind="${item.dataset.pathMeaning}"] .erp-chain-design__edge`)]
        const sample = (line, head, conditional) => [
          getComputedStyle(line).stroke, getComputedStyle(line).strokeDasharray, getComputedStyle(head).fill === 'none', conditional,
        ].join('/')
        const actual = [...item.querySelectorAll('svg')].map((svg) => sample(
          svg.querySelector('path'), svg.querySelector('g path'), svg.querySelectorAll(':scope > path').length > 1,
        ))
        const expected = paths.map((line) => sample(line,
          document.getElementById(line.getAttribute('marker-end').slice(5, -1)).querySelector('path'),
          line.hasAttribute('marker-start')))
        return { actual: actual.sort(), expected: [...new Set(expected)].sort(), count: Number(item.dataset.count), lines: paths.length }
      }),
    }
  })
  assert(visual.types.every((type) => type.icon && type.icon === type.expected && type.label), '每种类型保留图标和中文说明')
  assert(visual.nodes.every((node) => node.matches && node.typeMatches && node.title), '画布节点与图例共用类型图标并保留步骤名称')
  assert(visual.libraryMatches, '节点库和分支入口使用同一套类型图标')
  const cards = visual.nodes.filter(({ outline }) => !['end', 'annotation'].includes(outline))
  const domains = Map.groupBy(cards, (node) => node.domain)
  assert(domains.size > 1)
  assert.equal(new Set(cards.map((node) => node.background)).size, 1, '不同领域的卡片主体共用中性底色')
  assert.equal(new Set(cards.filter((node) => !node.exception).map((node) => node.stroke)).size, 1, '普通卡片不按领域染框')
  assert.equal(new Set(cards.map((node) => node.iconFill)).size, domains.size, '图标底色区分领域')
  for (const group of domains.values()) assert.equal(new Set(group.map((node) => node.iconFill)).size, 1)
  assert(visual.exceptions.length > 0, '采购链路包含可核对的异常分支')
  for (const { actual, expected, count, lines } of visual.pathSamples) {
    assert(lines > 0)
    assert.equal(count, lines)
    assert.deepEqual(actual, expected, '路径图例按实际颜色、线型、箭头和条件标记去重')
  }
  const exceptionColor = visual.legendException
  for (const node of visual.nodes.filter((item) => item.exception && item.outline !== 'annotation')) {
    assert.equal(node.stroke, exceptionColor, `${node.title} 的异常轮廓与连线同色`)
  }
  const shown = visual.outlines
  const expected = visual.nodes.map(({ type, outline }) => [type, outline])
  assert.deepEqual(shown.map((pair) => pair.join()).sort(), [...new Set(expected.map((pair) => pair.join()))].sort(), '逐一匹配画布类型与轮廓且无重复')
  await expect(currentLegend.locator('[data-legend-outline="end"] [data-notation-mark="end"]')).toHaveAttribute('stroke-width', '3')
  assert(visual.nodes.every((node) => node.fold === (node.outline === 'object')), '数据对象显示折角')
  const systemNodes = visual.nodes.filter((node) => node.type === 'system')
  assert(systemNodes.every((node) => node.border === 'solid' && node.outline === 'rounded'))
  assert(systemNodes.some((node) => node.exception) && systemNodes.some((node) => !node.exception))
  assert(new Set(systemNodes.map((node) => node.stroke)).size > 1, '拒绝和普通命令保持相同活动轮廓，颜色辅助区分')
  const rejection = '查看连线：采购订单审批 → 驳回采购订单'
  const rejectedProcess = '查看连线：驳回采购订单 → 采购订单审批驳回结束'
  const rejectedOrder = '查看连线：驳回采购订单 → 采购审批拒绝 · 本次结束'
  assert.deepEqual(visual.exceptions.map(({ name, label }) => [name, label]), [
    [rejection, '驳回 · 接续'], [rejectedProcess, '引用'], [rejectedOrder, '接续'],
  ], '驳回出口保留条件标签，登记终点按实际关系标注引用与接续')
  assert(visual.exceptions.every((edge) => edge.color === exceptionColor && edge.arrow === exceptionColor), '每条异常线路及箭头与图例同色')
  assert.equal(visual.exceptions.find(({ name }) => name === rejection).labelColor, exceptionColor, '驳回出口胶囊文字与图例同色')
  await expect(currentLegend.locator('[data-path-meaning="exception"]')).toContainText('异常分支')
  assert.notEqual(exceptionColor, visual.normal.color, '异常线路颜色与正常线路区分')
  assert.deepEqual(visual.exceptions.map(({ kind, dash }) => [kind, dash]), [
    ['main', 'none'], ['main', 'none'], ['directedAssociation', '1px, 4px'],
  ], '驳回按登记顺序终止，关联的业务结果不触发另一条顺序流')
  await expect(editor.getByRole('button', { name: rejection }).locator('.erp-chain-design__edge')).toHaveAttribute('marker-start', /-conditional/u)
  assert.equal(visual.normal.dash, 'none', '正常线路保留实线')
  assert.equal(visual.normal.arrow, visual.normal.color, '正常箭头不被异常配色污染')
  for (const name of [rejectedProcess, rejectedOrder]) {
    await editor.getByRole('button', { name, exact: true }).press('Enter')
    await expect(editor.getByRole('dialog', { name: '接入条件', exact: true })).toContainText(/本次结束|审批驳回结束/u)
    await editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
  }
}

async function assertChainDesignPageHeight(page, editor, assert) {
  const readDrafts = () => page.evaluate(() => ({
    saved: localStorage.getItem('plush-workbench:business-chain-design:reading'),
    working: sessionStorage.getItem('plush-workbench:business-chain-design:reading'),
  }))
  const before = await readDrafts()
  const heights = []
  for (const viewport of [
    { width: 1920, height: 861 },
    { width: 1920, height: 1080 },
    { width: 1920, height: 1440 },
    { width: 1440, height: 900 },
  ]) {
    if (viewport.width === 1440) {
      const controls = editor.getByRole('group', { name: '画布视图操作', exact: true })
      await controls.getByRole('button', { name: '全屏探索', exact: true }).hover()
      await expectDiagramControlTooltip(controls, '进入全屏')
    }
    await page.setViewportSize(viewport)
    await expect(editor.locator('.erp-chain-design__drawing')).toHaveAttribute('data-split-layout', 'right')
    await page.evaluate(() => window.scrollTo(0, 0))
    const layout = await page.evaluate(() => {
      const rect = (selector) => {
        const box = document.querySelector(selector).getBoundingClientRect()
        return { top: box.top, bottom: box.bottom, height: box.height }
      }
      return {
        main: rect('.erp-dev-flow-explorer-page > main'),
        canvas: rect('.erp-chain-design__viewport'),
        footer: rect('.erp-chain-design__footer'),
        pageHeight: document.documentElement.scrollHeight,
        pageWidth: document.documentElement.scrollWidth,
        bottomPadding: parseFloat(getComputedStyle(document.querySelector('.erp-dev-flow-explorer-page')).paddingBottom),
      }
    })
    assert(Math.abs(viewport.height - layout.main.bottom - layout.bottomPadding) <= 1, '独立页面填满视口，只保留页边距')
    assert(layout.pageHeight <= viewport.height + 1, '足够高的窗口无需整页滚动')
    assert(layout.pageWidth <= viewport.width, '流程探索没有页面级横向溢出')
    assert(layout.canvas.bottom <= layout.footer.top, '简短状态栏排在画布下方')
    assert(layout.footer.bottom <= viewport.height, '底部状态在当前窗口内可见')
    assert(layout.footer.height <= 40, '图例不常驻占用纵向空间')
    heights.push(layout.canvas.height)
    console.log(`[chain-design-page-height] ${viewport.width}x${viewport.height} ${JSON.stringify(layout)}`)
  }
  assert(Math.abs(heights[1] - heights[0] - 219) <= 1, '窗口增高的空间全部用于画布')
  assert(Math.abs(heights[2] - heights[1] - 360) <= 1, '高窗口不再受旧画布高度上限限制')

  await page.setViewportSize({ width: 1280, height: 600 })
  assert((await editor.locator('.erp-chain-design__workspace').boundingBox()).height >= 520, '短窗口保留可阅读的画布高度')
  assert(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight), '短窗口允许页面纵向滚动')
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(editor.locator('.erp-diagram-view-controls').getByRole('button', { name: '隐藏图例', exact: true })).toBeInViewport()
  await editor.locator('.erp-chain-design__footer').scrollIntoViewIfNeeded()
  await expect(editor.locator('.erp-chain-design__footer')).toBeInViewport()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '短窗口换行后仍无横向溢出')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.evaluate(() => window.scrollTo(0, 0))
  assert.deepEqual(await readDrafts(), before, '调整窗口尺寸不改写本地和标签页的探索记录')
}

async function assertChainDesignNavigation(page, editor, assert) {
  const canvas = editor.getByRole('region', {
    name: '流程探索画布',
    exact: true,
  })
  const nodes = editor.locator('[data-design-node]')
  const first = nodes.first()
  const zoom = editor.locator('[data-diagram-zoom-label]')
  const reset = editor.getByRole('button', {
    name: '重置画布为 100%',
    exact: true,
  })
  const fitWidth = editor.getByRole('button', {
    name: '适配画布宽度',
    exact: true,
  })
  const fit = editor.getByRole('button', { name: '适应画布全图', exact: true })
  const controls = editor.getByRole('group', {
    name: '画布视图操作',
    exact: true,
  })
  assert.deepEqual(
    await controls
      .locator('button')
      .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))),
    ['查看图形规范', '切换画布为纵向布局', '适应画布全图', '适配画布宽度', '缩小画布', '放大画布', '重置画布为 100%', '隐藏图例', '导出当前范围', '全屏探索'],
    '画布沿用 Mermaid 的工具顺序，比例为独立显示'
  )
  const controlSize = await fit.boundingBox()
  assert.equal(controlSize.width, 32)
  assert.equal(controlSize.height, 32)
  const positions = () =>
    nodes.evaluateAll((items) =>
      items.map((item) => item.getAttribute('style'))
    )
  const original = await positions()
  const stored = await page.evaluate(() =>
    sessionStorage.getItem('plush-workbench:business-chain-design:reading')
  )
  await fit.click()
  const fittedZoom = parseFloat(await zoom.textContent())
  const enlarge = controls.getByRole('button', { name: '放大画布', exact: true })
  await expect(enlarge).toHaveCount(1)
  await enlarge.press('Enter')
  await expect(enlarge).toBeFocused()
  await enlarge.press('Space')
  await expect(enlarge).toBeFocused()
  assert(Math.abs(parseFloat(await zoom.textContent()) - fittedZoom * 1.44) <= 1.25, '加号按当前比例连续放大，不跳到另一缩放模式')
  await fit.click()
  await expect.poll(async () => parseFloat(await zoom.textContent())).toBe(fittedZoom)
  await editor.getByRole('button', { name: '缩小画布', exact: true }).click()
  await editor.getByRole('button', { name: '缩小画布', exact: true }).click()
  const reducedZoom = await zoom.textContent()
  assert(Math.abs(parseFloat(reducedZoom) - fittedZoom / 1.44) <= 1, '缩小两次按当前适应比例连续缩放')
  const area = await canvas.boundingBox()
  const beforeDrag = await first.boundingBox()
  await page.mouse.move(area.x + area.width - 32, area.y + area.height - 24)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width - 97, area.y + area.height - 59, {
    steps: 6,
  })
  await page.mouse.up()
  assert.deepEqual(await first.boundingBox(), beforeDrag, '拖动空白处不会移动图形')
  assert.deepEqual(await canvas.evaluate((el) => [
    getComputedStyle(el).backgroundImage, getComputedStyle(el).cursor,
    el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight,
  ]), ['none', 'auto', 0, 0], '图形放得下时使用纯色背景，无额外滚动区')
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
  await page.mouse.wheel(36, 72)
  await expect(zoom).toHaveText(reducedZoom)
  assert.deepEqual(await first.boundingBox(), beforeDrag, '全图可见时滚轮不移走内容')
  assert.deepEqual(
    await positions(),
    original,
    '缩放、滚动、适应画布不改变节点坐标'
  )
  assert.deepEqual(
    await page.evaluate(() =>
      sessionStorage.getItem('plush-workbench:business-chain-design:reading')
    ),
    stored,
    '缩放和滚动不改业务范围'
  )

  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -10000)
  await page.keyboard.up('Control')
  await expect(zoom).toHaveText('200%')
  await expect(
    editor.getByRole('button', { name: '放大画布', exact: true })
  ).toBeDisabled()
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, 10000)
  await page.keyboard.up('Control')
  await expect(zoom).toHaveText('5%')
  await expect(
    editor.getByRole('button', { name: '缩小画布', exact: true })
  ).toBeDisabled()
  await reset.click()
  await expect(zoom).toHaveText('100%')
  await chooseChainScope(page, '销售受理到生产准备')
  await chooseGranularity(editor, '节点明细')
  await expect(grainControl(editor).getByRole('radio', { name: '节点明细' })).toBeChecked()
  assert((await nodes.count()) > 10, '使用完整业务链路验证多个节点的总览')
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    await fit.click()
    const viewport = await canvas.boundingBox()
    const allVisible = await editor
      .locator('[data-design-node], [data-design-edge]')
      .evaluateAll(
        (items, bounds) =>
          items.every((item) => {
            const rect = item.getBoundingClientRect()
            return (
              rect.left >= bounds.x &&
              rect.top >= bounds.y &&
              rect.right <= bounds.x + bounds.width + 1 &&
              rect.bottom <= bounds.y + bounds.height + 1
            )
          }),
        viewport
      )
    assert(allVisible, `宽度 ${width} 下适应画布能看全全部节点和连线`)
    await expect(fit).toBeInViewport()
  }
  await reset.click()
  await assertNativeScroll(page, canvas, zoom, assert)
  await fit.click()
  await expectCanvasFits(editor)
  await page.setViewportSize({ width: 1920, height: 874 })
  await chooseLayout(editor, '业务泳道')
  await fit.click()
  await expectCanvasFits(editor)
  const direction = await canvas.getAttribute('data-direction')
  const toggle = controls.locator('[data-diagram-layout-action="toggle"]')
  if (direction !== 'TB') await toggle.click()
  await expect(canvas).toHaveAttribute('data-direction', 'TB')
  await expectCanvasFits(editor)
  const approval = canvas.getByRole('button', { name: '查看节点：老板批准用料', exact: true })
  await approval.click()
  await expect(approval).toHaveAttribute('aria-pressed', 'true')
  await expect(canvas.locator('[data-design-node]')).toHaveCount(23)
  if (process.env.STYLE_L1_OUTPUT_DIR) {
    await page.mouse.move(0, 0)
    await page.screenshot({ path: `${process.env.STYLE_L1_OUTPUT_DIR}/sales-topology.png`, animations: 'disabled' })
  }
  await editor.getByRole('button', { name: '放大画布', exact: true }).click()
  await expect(canvas).toBeFocused()
  await expect(approval).toBeInViewport({ ratio: 1 })
  await expect(approval).toHaveAttribute('aria-pressed', 'true')
  await canvas.press('Escape')
  await expect(approval).toHaveAttribute('aria-pressed', 'false')
  await canvas.evaluate((el) => el.scrollTo(0, 0))
  const last = canvas.getByRole('button', { name: '查看节点：财务批准采购', exact: true })
  await expect(last).not.toBeInViewport()
  await last.press('Enter')
  await expect(last).toBeInViewport({ ratio: 1 })
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  await canvas.press('Escape')
  if (direction !== 'TB') await toggle.click()
  await fit.click()
  await expectCanvasFits(editor)
  await page.setViewportSize({ width: 1920, height: 720 })
  await editor.getByRole('button', { name: '全屏探索', exact: true }).click()
  await chooseLayout(editor, '业务泳道')
  await fit.click()
  const beforeFitWidth = await positions()
  const fitAllScale = parseFloat(await zoom.textContent())
  await fitWidth.click()
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
  await expect(fit).toHaveAttribute('aria-pressed', 'false')
  assert(
    parseFloat(await zoom.textContent()) >= fitAllScale,
    '适配宽度不受整图高度限制，便于阅读节点'
  )
  const widthBounds = await canvas.boundingBox()
  assert(
    await editor.locator('[data-design-node], [data-design-edge]').evaluateAll(
      (items, bounds) =>
        items.every((item) => {
          const rect = item.getBoundingClientRect()
          return (
            rect.left >= bounds.x &&
            rect.right <= bounds.x + bounds.width + 1 &&
            rect.top >= bounds.y
          )
        }),
      widthBounds
    ),
    '适配宽度完整保留横向内容，纵向从图的顶部开始'
  )
  // 原生全屏时窗口尺寸由浏览器管理。只收窄图内工作区，保留这次适配与滚动。
  const widthScale = await zoom.textContent()
  const originalHeight = await editor.evaluate((node) => {
    const previous = node.style.height
    node.style.height = '600px'
    return previous
  })
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
  await expect(zoom).toHaveText(widthScale)
  const shortBounds = await canvas.boundingBox()
  assert(shortBounds.height < widthBounds.height)
  assert(
    await nodes.evaluateAll(
      (items, bounds) =>
        items.some(
          (item) =>
            item.getBoundingClientRect().bottom > bounds.y + bounds.height
        ),
      shortBounds
    ),
    '长图按宽度适配时允许纵向超出视口'
  )
  const beforeScroll = await first.boundingBox()
  await canvas.press('ArrowDown')
  await expect.poll(() => canvas.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect.poll(async () => (await first.boundingBox()).y).toBeLessThan(beforeScroll.y)
  await canvas.press('End')
  await expect.poll(() => canvas.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(1)
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'true')
  assert.deepEqual(
    await positions(),
    beforeFitWidth,
    '两种适配只改变查看范围，节点位置不变'
  )
  await reset.click()
  await expect(zoom).toHaveText('100%')
  await expect(reset).toHaveAttribute('aria-pressed', 'true')
  await expect(fitWidth).toHaveAttribute('aria-pressed', 'false')
  await editor.evaluate((node, height) => { node.style.height = height }, originalHeight)
  await editor.getByRole('button', { name: '退出全屏', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await page.setViewportSize({ width: 1024, height: 900 })
  await fit.click()
  const scene = await editor
    .locator('.erp-chain-design__surface')
    .getAttribute('style')
  await editor.getByRole('button', { name: '全屏探索', exact: true }).click()
  await editor.getByRole('button', { name: '退出全屏', exact: true }).click()
  await expect(editor.getByRole('button', { name: '全屏探索', exact: true })).toBeFocused()
  await expect(editor.locator('.erp-chain-design__surface'), '进入和退出全屏保留缩放与滚动位置').toHaveAttribute('style', scene)
}

async function assertNativeScroll(page, canvas, zoom, assert) {
  const bounds = await canvas.boundingBox()
  const position = () => canvas.evaluate((el) => [el.scrollLeft, el.scrollTop])
  const surface = canvas.locator('.erp-chain-design__surface')
  const transform = () => surface.evaluate((el) => el.style.transform)
  const original = await transform()
  await canvas.evaluate((el) => el.scrollTo(0, 0))
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.wheel(120, 80)
  await expect.poll(position).toEqual([120, 80])
  await page.mouse.wheel(-120, -80)
  await expect.poll(position).toEqual([0, 0])
  assert.equal(await transform(), original, '原生滚动不改图纸的缩放和坐标')
  await expect(zoom).toHaveText('100%')
  const anchor = () => surface.evaluate((el) => {
    const frame = el.closest('[role="region"]').getBoundingClientRect()
    const box = el.getBoundingClientRect()
    const scale = new DOMMatrix(getComputedStyle(el).transform).a
    return [(frame.x + 160 - box.x) / scale, (frame.y + 120 - box.y) / scale]
  })
  const before = await anchor()
  await page.mouse.move(bounds.x + 160, bounds.y + 120)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -120)
  await page.keyboard.up('Control')
  await expect(zoom).not.toHaveText('100%')
  const after = await anchor()
  assert(after.every((coordinate, index) => Math.abs(coordinate - before[index]) < 1), '放大围绕鼠标指向位置')
}
