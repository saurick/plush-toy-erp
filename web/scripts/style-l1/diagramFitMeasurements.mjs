// This runs both in Playwright and in the browser inventory. Read the painted
// primitives independently of the renderer's layout and camera calculations.
export function measureDiagramFit(root = document, checkZoom = false) {
  const viewers = [
    ['.erp-document-topology', '.erp-document-topology__view', '.erp-document-topology__stage'],
    ['.erp-dev-visualization__figure', '.erp-dev-visualization__figure-viewport', '.erp-dev-visualization__figure-stage',
      '[data-station], [data-map-node], [data-map-hint], .erp-dev-chain__phase-heading, [data-stage-card], [data-stage-exception], .erp-dev-testing-process-map__context, .erp-dev-testing-process-map__detail, .erp-doc-diagram figcaption, .erp-doc-diagram__layer-order, .erp-doc-diagram__group, .erp-doc-diagram__side, .erp-doc-diagram__stage, .erp-doc-diagram__node, .erp-doc-diagram__related'],
    ['.erp-markdown-mermaid[data-mermaid-status="rendered"]', '.erp-markdown-mermaid__viewport', '.erp-markdown-mermaid__canvas > svg'],
    ['.erp-scene__drawing', '.erp-scene__canvas', '.erp-scene__sheet', '[data-stage], .erp-scene__wire-captions li'],
    ['.erp-integration-diagram', '.erp-integration-diagram__viewport', '.erp-integration-diagram__drawing > svg'],
    ['.erp-dev-relations-plot', '.erp-dev-relations-plot__viewport', '.erp-dev-relations-plot__content', '[data-graph-node]'],
    ['.erp-chain-design__workspace', '.erp-chain-design__viewport', null,
      '[data-design-node], .erp-chain-design__lane, [data-chain-section], [data-overview-band], [data-chain-stage-caption]'],
  ]
  if (root.matches?.('[data-diagram-zoom-action]')) {
    root = root.closest(viewers.map(([host]) => host).join(','))
    if (!root) return [{ layer: 'opening', error: '未登记的图形画布' }]
  }
  const results = []
  const visible = (node) => node instanceof Range || node.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  const textRange = (element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    return range
  }
  const graphics = 'path, rect, circle, ellipse, line, polyline, polygon, text, foreignObject, image, use'
  const ink = (svg) => [...svg.querySelectorAll(graphics)].filter((item) =>
    !item.closest('defs, marker, clipPath, mask, pattern, .erp-mermaid-interaction, .edge-thickness-invisible, .erp-rule-example__hit, .ia-edge-hit, .ia-hit, .erp-chain-design__edge-hit') &&
    !item.parentElement.closest('foreignObject'))
  const compare = (area, elements, layer, scrollable = false, reading = false) => {
    const boxes = [...elements].filter(visible).map((item) => {
      const box = item.getBoundingClientRect()
      const branch = item.closest?.('[data-map-branch]')
      if (!branch || branch.scrollHeight <= branch.clientHeight) return box
      const clip = branch.getBoundingClientRect()
      const top = Math.max(box.top, clip.top)
      const bottom = Math.min(box.bottom, clip.bottom)
      return bottom > top && { left: box.left, right: box.right, top, bottom, height: bottom - top }
    }).filter((box) => box && (box.width || box.height))
    if (!boxes.length) {
      results.push({ layer, error: '没有可测内容' })
      return
    }
    const frame = area instanceof DOMRect ? area : area.getBoundingClientRect()
    const extendX = reading && area.scrollWidth > area.clientWidth
    const extendY = reading && area.scrollHeight > area.clientHeight
    const x = frame.left + (scrollable ? area.clientLeft : 0) - (extendX ? area.scrollLeft : 0)
    const y = frame.top + (scrollable ? area.clientTop : 0) - (extendY ? area.scrollTop : 0)
    const left = Math.min(...boxes.map((box) => box.left)) - x
    const right = x + (extendX ? area.scrollWidth : scrollable ? area.clientWidth : frame.width) - Math.max(...boxes.map((box) => box.right))
    const top = Math.min(...boxes.map((box) => box.top)) - y
    const bottom = y + (extendY ? area.scrollHeight : scrollable ? area.clientHeight : frame.height) - Math.max(...boxes.map((box) => box.bottom))
    const dx = (left - right) / 2
    const dy = (top - bottom) / 2
    // 主动放大时每个溢出轴都须能在画布内滚到两端；适应全图仍逐轴检查可见区域和居中。
    const scroll = /^(auto|scroll)$/u
    const error = (extendX ? !scroll.test(getComputedStyle(area).overflowX) : Math.abs(dx) > 1) ||
      (extendY ? !scroll.test(getComputedStyle(area).overflowY) : Math.abs(dy) > 1) || Math.min(left, right, top, bottom) < -1
    results.push({ layer, dx, dy, left, right, top, bottom, count: boxes.length, error })
  }
  // Static figures have no zoom state. Include visible marks even in side panels,
  // and check the gallery cell independently of the SVG's own coordinate system.
  const legends = root.matches?.('svg.erp-rule-example') ? [root] : root.querySelectorAll('svg.erp-rule-example')
  for (const svg of legends) {
    if (!visible(svg)) continue
    const marks = ink(svg)
    if (svg.querySelectorAll('[data-endpoint]').length < 2 || !svg.querySelector('[data-wire]')) {
      results.push({ layer: 'legend', error: '图例缺少端点或连线' })
    }
    compare(svg, marks, `legend/${svg.dataset.example}/content`)
    const cell = svg.closest('.erp-connection-rule-list[data-gallery] dd')
    if (cell) compare(cell, marks, `legend/${svg.dataset.example}/cell`)
  }
  const boards = root.matches?.('.erp-lanes__board') ? [root] : root.querySelectorAll('.erp-lanes__board')
  for (const board of boards) {
    if (!visible(board)) continue
    const tracks = [...board.querySelectorAll('.erp-lanes__track')]
    const actions = [...board.querySelectorAll('.erp-lanes__action')].filter(visible)
    if (!tracks.length || !actions.length) {
      results.push({ layer: 'lanes/content', error: '泳道缺少动作' })
      continue
    }
    const laneArea = (first, last = first) => {
      const lane = first.parentElement
      const { top, right } = lane.getBoundingClientRect()
      const { bottom } = last.parentElement.getBoundingClientRect()
      const { right: left } = lane.querySelector('strong').getBoundingClientRect()
      return new DOMRect(left, top + lane.clientTop, right - left, bottom - top - lane.clientTop)
    }
    const expected = Number(board.dataset.connections || 0)
    if (expected) {
      const area = laneArea(tracks[0], tracks.at(-1))
      const svg = board.querySelector('svg.erp-scene__wires')
      const summary = board.querySelector('.erp-lanes__paths')
      if (summary && visible(summary)) {
        compare(summary, [textRange(summary)], 'lanes/summary')
        if (summary.textContent.split('→').length - 1 !== expected) {
          results.push({ layer: 'lanes/summary', error: '窄栏路径缺失' })
        }
      } else if (!svg || !visible(svg) ||
        ['[data-scene-wire]', 'text'].some((selector) => [...svg.querySelectorAll(selector)].filter(visible).length !== expected)) {
        results.push({ layer: 'lanes/paths', error: '缺少交接路径或文字' })
      }
      compare(area, [...actions, ...(svg ? ink(svg) : [])], 'lanes/content')
    } else {
      for (const track of tracks) {
        const nodes = [...track.querySelectorAll('.erp-lanes__node')]
        for (const node of nodes) {
          if (!visible(node.querySelector('.erp-lanes__action'))) {
            results.push({ layer: 'lanes/node', error: '缺少岗位动作' })
          }
        }
        compare(laneArea(track), nodes.flatMap((node) => [...node.children]), 'lanes/content')
      }
    }
  }
  const checkControls = (viewport, region) => {
    // 系统分层的外框包含多个节点，只有实体卡片、时序参与者和结果框占用节点位置。
    // 量可见文字和按钮本身，不能把包住整条连线的交互组当成按钮外框。
    const boxes = (selector) => [...viewport.querySelectorAll(selector)].filter(visible)
      .map((node) => node.getBoundingClientRect()).filter((box) => box.width && box.height)
    const nodeBoxes = boxes('g.node, [data-design-node], [data-station], [data-graph-node], [data-overview-relation], [data-neighbor-current], .ia-rect.ia-selectable, .ia-lane:not([data-architecture-group]) > .ia-rect')
    const controls = boxes([
      'g.edgeLabel', '[data-readable-label]', '[data-scene-label]', '.ia-badge', '[data-architecture-relation] text', '.ia-line[marker-end] + text',
      '[data-architecture-item] > .ia-hit:has(~ .ia-line[marker-end])',
      '.erp-dev-relations-line-label', '.erp-dev-relations-line-label-bg', '.erp-infra-lines text',
      'button[data-graph-edge]:not([data-overview-relation])', '[data-graph-edge] button', '[data-graph-edge] a',
    ].join(','))
    for (const control of controls) {
      const node = nodeBoxes.find((card) => card.left < control.right && card.right > control.left &&
        card.top < control.bottom && card.bottom > control.top)
      if (node) results.push({ layer: region, error: '连线文字或按钮覆盖节点', node: node.toJSON(), control: control.toJSON() })
    }
  }
  if (root.matches?.('svg:not(.erp-rule-example)')) {
    checkControls(root, 'svg')
    compare(root, ink(root), 'svg/content')
    return results
  }
  const activeFit = '[data-diagram-zoom-action="fit-all"][aria-pressed="true"]'
  // 仅对测试主动放大的图检查可滚动边界。普通手动缩放不等于自动适配。
  const enlarged = checkZoom ? ':is([data-diagram-mode="manual"], [data-diagram-mode="reading"]) [data-diagram-zoom-action="fit-all"]' : ':not(*)'
  const activeAuto = `${enlarged}, ${activeFit}, [data-diagram-zoom-action="fit"][aria-pressed="true"]`
  const fitting = (figure) => figure.querySelector(`${enlarged}, ${activeFit}`)
  const covered = new Set()
  for (const [host, region, sheet, nodes] of viewers) {
    for (const viewport of root.querySelectorAll(region)) {
      const figure = viewport.closest(host)
      const fit = figure?.querySelector(activeAuto)
      if (!viewport.clientWidth || !fit) continue
      const reading = fit.matches(enlarged)
      covered.add(fit)
      // 独立读取最终字框所在的缩放层。项目关系图逐卡缩放，阶段路线和拓扑缩放整个图层。
      const fonts = []
      const labels = document.createTreeWalker(viewport, NodeFilter.SHOW_TEXT)
      const seen = new Set()
      while (labels.nextNode()) {
        const node = labels.currentNode
        const el = node.parentElement
        if (!node.data.trim() || seen.has(el) || !visible(el) ||
          el.closest('defs, marker, clipPath, mask, title, desc, style, script, .erp-mermaid-interaction') ||
          !el.getBoundingClientRect().width) continue
        seen.add(el)
        const svg = el.closest('text, tspan, foreignObject')
        const card = el.closest('[data-graph-node].erp-dev-relations-plot__node, .erp-scene__route, .erp-chain-design__surface, .erp-dev-visualization__figure-sheet')
        const matrix = svg?.getScreenCTM()
        const scale = matrix ? Math.hypot(matrix.c, matrix.d) : card ? card.getBoundingClientRect().width / card.offsetWidth : 1
        fonts.push(parseFloat(getComputedStyle(el).fontSize) * scale)
      }
      const zoomIn = figure.querySelector('[data-diagram-zoom-action="zoom-in"]')
      const usable = zoomIn && visible(zoomIn) && !zoomIn.disabled && zoomIn.getBoundingClientRect().width > 0
      const font = Math.min(...fonts)
      if (!fit.disabled) {
        results.push({
          layer: `${region}/labels`,
          font,
          reading,
          count: fonts.length,
          error: !Number.isFinite(font) || font <= 0 ? '画布缺少可测字号'
            : reading && font < 12 ? '放大后字号低于 12 CSS px'
              : font < 12 && !usable ? '自动适配后文字低于 12px 且无法放大' : false,
        })
      }
      if (!fitting(figure)) continue
      checkControls(viewport, region)
      if (sheet) compare(viewport, viewport.querySelectorAll(sheet), `${region}/sheet`, true, reading)
      if (viewport.querySelector('.erp-chain-design__neighbors-content') && sheet) continue
      const svg = viewport.querySelectorAll('.erp-document-topology__sheet > svg, .erp-markdown-mermaid__canvas > svg, .erp-integration-diagram__drawing > svg, .erp-dev-relations-plot__content > svg, .erp-model-plot, .erp-scene__wires, .erp-dev-chain__wires, .erp-chain-design__lines:not(.erp-chain-design__neighbor-lines), .erp-infra-lines, .erp-task-pool, .erp-rule-example, .erp-dev-testing-process-map__connections, .erp-doc-diagram__exchange-connector')
      const cards = nodes ? [...viewport.querySelectorAll(nodes)] : []
      cards.push(...viewport.querySelectorAll('.erp-chain-design__neighbors'))
      // 公式画布由可见的数轴、分段、算例说明或步骤组成。单独核对这些内容，不能只量外层缩放容器。
      if (host === '.erp-dev-visualization__figure') {
        cards.push(...viewport.querySelectorAll([
          '.erp-business-formulas__chart > svg > g', '.erp-business-formulas__chart > p',
          '.erp-formula-limits > *', '.erp-formula-steps > li',
          '.erp-dev-finance-rules__node', '.erp-dev-finance-rules__time-stop',
          '.erp-dev-finance-rules__chart-caption', '.erp-dev-finance-rules__plot',
        ].join(',')))
      }
      const items = [...cards, ...[...svg].flatMap(ink)]
      if (!items.length && figure.querySelector('[data-diagram-zoom-action="fit-all"]:disabled')) continue
      compare(viewport, items, `${region}/content`, true, reading)
    }
  }
  for (const button of root.querySelectorAll(activeAuto)) {
    if (visible(button) && !button.disabled && !covered.has(button)) {
      results.push({ layer: button.ariaLabel, error: '自动适配缺少可测画布' })
    }
  }
  const handoffItems = [
    '[data-neighbor-current]', '[data-overview-relation]', '[data-neighbor-side] > strong',
    '[data-neighbor-wire] path', '[data-readable-label] rect, [data-neighbor-wire] line',
    '.erp-chain-design__neighbor-end', '.erp-chain-design__neighbor-exceptions > strong',
  ].join(',')
  for (const map of root.querySelectorAll('.erp-chain-design__neighbors-content')) {
    const figure = map.closest('.erp-dev-visualization__figure')
    if (!map.offsetWidth || (figure && !fitting(figure))) continue
    const viewport = figure?.querySelector('.erp-dev-visualization__figure-viewport') ?? map
    compare(viewport, map.querySelectorAll(handoffItems), 'handoff', Boolean(figure), Boolean(figure?.querySelector(enlarged)))
    // Exception rows can span the full width and mask a displaced main row.
    const graph = map.querySelector('.erp-chain-design__neighbor-graph')
    if (graph) compare(graph, graph.querySelectorAll(handoffItems), 'handoff/main')
  }
  return results
}

// 先量首屏，再逐级点击小字图的加号，最后回到全图。逐次保留结果，避免点击掩盖默认状态。
export async function measureOpeningAndOverview(host) {
  const items = [...host.children]
  const readings = items.map((item) => measureDiagramFit(item))
  const enlarged = new Set()
  const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  for (const [index, item] of items.entries()) {
    const fit = item.querySelector('[data-diagram-zoom-action="fit-all"]:not(:disabled)')
    if (!fit) continue
    if (fit.getAttribute('aria-pressed') !== 'true' || fit.closest('[data-diagram-mode]')?.dataset.diagramMode !== 'fit-all' ||
        !readings[index].some((entry) => entry.layer.endsWith('/content') && entry.count > 0)) {
      readings[index].push({ layer: 'opening', error: '首屏必须选中适应全图且完整测得图形' })
    }
    if (readings[index].some((entry) => entry.font < 12)) enlarged.add(index)
  }
  const remaining = new Set(enlarged)
  // 同批各图独立按实际字号停止，缩放无效或达到上限时仍保留失败证据。
  while (remaining.size) {
    for (const index of remaining) {
      items[index].querySelector('[data-diagram-zoom-action="zoom-in"]:not(:disabled)')?.click()
    }
    await settle()
    await settle()
    for (const index of remaining) {
      const measured = measureDiagramFit(items[index], true)
      const previous = readings[index].findLast((entry) => entry.font)?.font
      const size = measured.find((entry) => entry.reading)?.font
      if (size < 12 && size > previous) {
        readings[index].push({ layer: 'zoom-step', font: size })
        continue
      }
      if (!(size >= 12)) measured.push({ layer: 'reading', error: '加号无法将字号放大至 12 CSS px' })
      readings[index].push(...measured)
      remaining.delete(index)
    }
  }
  if (enlarged.size) {
    for (const index of enlarged) items[index].querySelector('[data-diagram-zoom-action="fit-all"]').click()
    await settle()
    await settle()
  }
  return items.map((item, index) => {
    const fit = item.querySelector('[data-diagram-zoom-action="fit-all"]:not(:disabled)')
    if (!fit) return readings[index]
    if (fit.getAttribute('aria-pressed') !== 'true') readings[index].push({ layer: 'overview', error: '未切换到完整总览' })
    return [...readings[index], ...measureDiagramFit(item)]
  })
}
