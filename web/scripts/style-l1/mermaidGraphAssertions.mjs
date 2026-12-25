import assert from 'node:assert/strict'
import { expect } from 'playwright/test'
import { assertApprovalTracks } from './diagramRoutingAssertions.mjs'
import { assertReadableOnBackground } from './colorAssertions.mjs'

export async function readEdgeLabelPaint(label) {
  return label.evaluate((element) => {
    const paragraph = element.querySelector('p')
    const text = getComputedStyle(paragraph || element.querySelector('text'))
    const plate = getComputedStyle(paragraph || element.querySelector('rect.background'))
    return {
      text: paragraph ? text.color : text.fill,
      background: paragraph ? plate.backgroundColor : plate.fill,
      border: paragraph ? plate.borderColor : plate.stroke,
    }
  })
}

export async function assertHighlightedEdge(label, original) {
  const paint = await readEdgeLabelPaint(label)
  assert.notEqual(paint.text, original.text, '连线标签文字突出')
  assert.notEqual(paint.background, original.background, '连线标签底色突出')
  assert.equal(paint.border, original.border, '保留分支描边')
  assertReadableOnBackground(paint.text, paint.background, '选中连线标签')
  const wire = await label.evaluate((element) => {
    const key = element.dataset.graphEdge || element.dataset.connectionLabel
    const path = [...element.ownerSVGElement.querySelectorAll('path[data-graph-wire]')]
      .find((item) => item.dataset.graphWire === key)
    return getComputedStyle(path).strokeWidth
  })
  assert.equal(wire, '3px')
  await expect(label.locator('+ .erp-mermaid-interaction .erp-mermaid-selection-ring')).toHaveCount(0)
}

export async function assertBusinessMermaidGraph(diagram) {
  await expect(diagram).toHaveAttribute('data-graph-status', 'rendered')
  for (const viewer of await diagram.locator('.erp-markdown-mermaid').all()) await expect(viewer).toHaveAttribute('data-mermaid-status', 'rendered')
  const expectedNodes = Number(await diagram.getAttribute('data-flow-node-count'))
  const expectedEdges = Number(await diagram.getAttribute('data-flow-edge-count'))
  await expect(diagram.locator('[data-graph-node]')).toHaveCount(expectedNodes)
  await expect(diagram.locator('[data-graph-wire], .erp-task-pool path[data-graph-edge][role="button"]')).toHaveCount(expectedEdges)
  const geometry = await diagram.evaluate((root) => {
    const nodes = [...root.querySelectorAll('[data-graph-node]')].map((node) => ({
      key: node.dataset.graphNode,
      svg: node.closest('svg'),
      rect: node.getBoundingClientRect(),
      flat: Boolean(node.querySelector(':scope > rect.label-container')),
    }))
    const collisions = []
    const unnecessaryBends = []
    const labels = [...root.querySelectorAll('[data-mermaid-workbench-flow] g.edgeLabel, .erp-task-pool [data-route] text')]
      .filter((label) => label.textContent.trim())
      .map((label) => ({ key: label.textContent.trim(), svg: label.closest('svg'), rect: label.getBoundingClientRect() }))
    const intersects = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
    const overlaps = labels.flatMap(({ key, svg, rect }, i) =>
      [...nodes, ...labels.slice(i + 1)].filter((other) => other.svg === svg && intersects(rect, other.rect))
        .map((other) => [key, other.key]))
    for (const viewer of root.querySelectorAll('[data-mermaid-workbench-flow]')) {
      const references = viewer.querySelectorAll('.erp-markdown-mermaid__references > *')
      const numbers = viewer.querySelectorAll('[data-flow-label-placement="numbered"]')
      if (references.length !== numbers.length) overlaps.push(['编号与说明数量不符', references.length, numbers.length])
    }
    const wires = [...root.querySelectorAll('[data-graph-wire], .erp-task-pool path[data-graph-edge][role="button"]')]
    for (const path of wires) {
      const matrix = path.getScreenCTM()
      const length = path.getTotalLength()
      // Check clear corridors independently of the router. A curved port,
      // another track or an intervening card can justify a detour.
      const svg = path.closest('svg')
      const box = path.getBBox()
      const drift = Math.min(box.width, box.height)
      if (path.closest('[data-mermaid-workbench-flow]') && drift >= 0.01 && drift <= 4 &&
        Math.max(box.width, box.height) > 4) {
        const horizontal = box.width > box.height
        const scale = Math.hypot(matrix.a, matrix.b)
        const source = path.getPointAtLength(0).matrixTransform(matrix)
        const target = path.getPointAtLength(length).matrixTransform(matrix)
        const along = horizontal ? 'x' : 'y'
        const across = horizontal ? 'y' : 'x'
        const faces = horizontal ? ['left', 'right'] : ['top', 'bottom']
        const sides = horizontal ? ['top', 'bottom'] : ['left', 'right']
        if (target[along] < source[along]) faces.reverse()
        const local = nodes.filter((node) => node.svg === svg)
        const flatPort = (key, point, face) => local.some((node) =>
          node.key === key && node.flat && Math.abs(node.rect[face] - point[along]) <= 6 * scale &&
          point[across] > node.rect[sides[0]] + 7 * scale && point[across] < node.rect[sides[1]] - 7 * scale)
        const { from, to } = path.dataset
        if (flatPort(from, source, faces[1]) && flatPort(to, target, faces[0])) {
          const rect = path.getBoundingClientRect()
          const pad = 5 * scale
          const nearby = (r) => r.right > rect.left - pad && r.left < rect.right + pad &&
            r.bottom > rect.top - pad && r.top < rect.bottom + pad
          if (!local.some((n) => n.key !== from && n.key !== to && nearby(n.rect)) &&
            !wires.some((peer) => peer !== path && peer.closest('svg') === svg && nearby(peer.getBoundingClientRect()))) {
            unnecessaryBends.push({ from, to, drift, d: path.getAttribute('d') })
          }
        }
      }
      for (let sample = 1; sample < 60; sample += 1) {
        const p = path.getPointAtLength(length * sample / 60).matrixTransform(matrix)
        for (const { key, svg, rect } of nodes) {
          if (svg !== path.closest('svg')) continue
          if ([path.dataset.from, path.dataset.to].includes(key)) continue
          if (p.x > rect.left + 2 && p.x < rect.right - 2 && p.y > rect.top + 2 && p.y < rect.bottom - 2) collisions.push(`${path.dataset.graphWire || path.dataset.graphEdge}:${key}`)
        }
      }
    }
    const viewers = [...root.querySelectorAll('.erp-markdown-mermaid')].map((node) => node.getBoundingClientRect())
    const overlappingParts = []
    for (let i = 0; i < viewers.length; i += 1) {
      for (let j = i + 1; j < viewers.length; j += 1) {
        if (intersects(viewers[i], viewers[j])) overlappingParts.push([i, j])
      }
    }
    // Exercise the same geometry contract in both the directory sweep and
    // the interactive layout switch, independently of the renderer selected.
    const decisions = wires.filter((path) => path.dataset.flowWireRole === 'condition')
    const sharedExit = nodes.length === 4 && wires.length === 4 && decisions.length === 2 &&
      decisions[0].dataset.to === decisions[1].dataset.to && decisions[0].dataset.from !== decisions[1].dataset.from &&
      decisions.every((edge) => wires.some((other) => other !== edge && other.dataset.from === edge.dataset.from)) &&
      wires.some((edge) => decisions.some((branch) => branch.dataset.from === edge.dataset.to))
    return {
      decisionDirection: sharedExit && root.querySelector('[data-mermaid-workbench-flow]')?.dataset.mermaidDirection,
      width: root.clientWidth,
      scrollWidth: root.scrollWidth,
      collisions: [...new Set(collisions)],
      unnecessaryBends,
      overlappingParts,
      overlaps,
      invisible: nodes.filter(({ rect }) => rect.width <= 0 || rect.height <= 0).map(({ key }) => key),
      clippedLabels: [...root.querySelectorAll('foreignObject')].filter((node) => node.firstElementChild && node.firstElementChild.getBoundingClientRect().height > node.getBoundingClientRect().height + 2).map((node) => node.textContent),
      printFontPoints: [...root.querySelectorAll('[data-flow-print-part] svg text')].filter((node) => node.textContent.trim()).map((node) => parseFloat(getComputedStyle(node).fontSize) * Math.hypot(node.getScreenCTM().a, node.getScreenCTM().b) * 0.75),
    }
  })
  assert(geometry.scrollWidth <= geometry.width + 1, 'Mermaid 图不得撑宽页面')
  assert.deepEqual(geometry.invisible, [], '全部节点可见')
  assert.deepEqual(geometry.clippedLabels, [], '节点和条件文字完整')
  assert.deepEqual(geometry.collisions, [], '关系线不得穿过无关节点')
  assert.deepEqual(geometry.unnecessaryBends, [], '无遮挡的相对直边之间不允许微小折弯')
  if (geometry.decisionDirection) await assertApprovalTracks(diagram, geometry.decisionDirection)
  assert.deepEqual(geometry.overlaps, [], '连线标签须避开其他条件和节点，编号逐一对应完整说明')
  assert.deepEqual(geometry.overlappingParts, [], '分段图之间不得重叠')
  assert(geometry.printFontPoints.every((points) => points >= 9), '纸面图中文字不得小于 9pt')
}
