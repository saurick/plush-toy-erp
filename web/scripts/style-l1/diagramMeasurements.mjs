export function readDrawing(element, key) {
  const svg = element.querySelector('.erp-markdown-mermaid__canvas > svg')
  if (!svg) return { key, error: element.querySelector('[role="alert"]')?.textContent || '缺少画布' }
  const inverse = svg.getScreenCTM().inverse()
  const bounds = (node) => {
    const rect = node.getBoundingClientRect()
    const a = new DOMPoint(rect.left, rect.top).matrixTransform(inverse)
    const b = new DOMPoint(rect.right, rect.bottom).matrixTransform(inverse)
    return [a.x, a.y, b.x, b.y]
  }
  const nodes = [...svg.querySelectorAll('g.node, g.cluster-label')].map(bounds)
  const labels = [...svg.querySelectorAll('g.edgeLabel')].filter((n) => n.textContent.trim())
  const edges = [...svg.querySelectorAll('g.edgePaths path[data-edge]:not(.edge-thickness-invisible)')].map((path) => {
    const { id } = path.dataset
    const label = labels.find((n) => (n.dataset.id || n.querySelector('[data-id]')?.dataset.id) === id)
    const line = label?.previousElementSibling
    const leader = line?.localName === 'line' && ['1', '2'].flatMap((n) => {
      const p = new DOMPoint(line[`x${n}`].baseVal.value, line[`y${n}`].baseVal.value)
        .matrixTransform(inverse.multiply(line.getScreenCTM()))
      return [p.x, p.y]
    })
    const attached = () => {
      // Ignore gaps in dashed strokes without changing the displayed path.
      const probe = document.createElement('canvas').getContext('2d')
      const point = new DOMPoint(...leader.slice(0, 2)).matrixTransform(matrix.inverse())
      return probe.isPointInStroke(new Path2D(path.getAttribute('d')), point.x, point.y)
    }
    const marker = (attr) => {
      const ref = path.getAttribute(attr)?.match(/#([^)]+)\)/u)?.[1]
      const item = ref && svg.querySelector(`marker[id="${CSS.escape(ref)}"]`)
      if (!item) return 0
      const frame = item.viewBox.baseVal
      const box = frame.width ? frame : item.querySelector('path').getBBox()
      const inset = item.refX.baseVal.value - box.x
      return (attr === 'marker-start' ? box.width - inset : inset) * (frame.width ? item.markerWidth.baseVal.value / frame.width : 1)
    }
    const matrix = inverse.multiply(path.getScreenCTM())
    const marks = [...svg.querySelectorAll('g[data-wire-continuation]')].filter((mark) => mark.dataset.wireContinuation === id)
    const ports = marks.map((mark) => {
      const circle = mark.querySelector('circle')
      if (marks.length !== 2 || !circle || circle.r.baseVal.value !== 11 || !circle.getClientRects().length ||
        !circle.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
        mark.querySelector('text')?.textContent !== path.dataset.continuation) return null
      const { x, y } = new DOMPoint(circle.cx.baseVal.value, circle.cy.baseVal.value).matrixTransform(inverse.multiply(circle.getScreenCTM()))
      return { x, y }
    }).filter(Boolean)
    const hit = path.dataset.graphEdge && svg.querySelector(`path.erp-connections__hit[data-graph-edge="${CSS.escape(path.dataset.graphEdge)}"]`)
    const sameTransform = hit && ['a', 'b', 'c', 'd', 'e', 'f'].every((field) =>
      Math.abs(hit.getScreenCTM()[field] - path.getScreenCTM()[field]) < 0.001)
    return {
      continuation: marks.length || path.dataset.continuation ? { number: Number(path.dataset.continuation), ports } : undefined,
      hitD: path.dataset.graphEdge ? (sameTransform ? hit.getAttribute('d') : '') : undefined,
      id,
      d: path.dataset.wireRoute || path.getAttribute('d'),
      paintD: path.getAttribute('d'),
      transform: [matrix.a, matrix.d, matrix.e, matrix.f],
      marker: [marker('marker-start'), marker('marker-end')],
      label: label && bounds(label),
      text: label?.textContent.trim(),
      placement: label?.dataset.flowLabelPlacement,
      leader,
      attached: leader && attached(),
    }
  })
  const messages = [...svg.querySelectorAll('.messageText')]
  const lines = [...svg.querySelectorAll('[data-et="message"]')]
  for (const [index, line] of lines.entries()) {
    const text = messages[index]
    if (line.localName === 'path') {
      const start = line.getPointAtLength(0)
      const end = line.getPointAtLength(line.getTotalLength())
      edges.push({
        id: line.dataset.id,
        d: line.getAttribute('d'),
        label: text && bounds(text),
        placement: 'self',
        port: [start.x, start.y, end.x, end.y],
      })
      continue
    }
    edges.push({
      id: line.dataset.id,
      d: `M${line.x1.baseVal.value} ${line.y1.baseVal.value} H${line.x2.baseVal.value}`,
      marker: [0, 0],
      placement: 'above',
      label: text && bounds(text),
      text: text?.textContent,
    })
  }
  const stems = [...svg.querySelectorAll('[data-tree-trunk]')].map((stem) => {
    const matrix = inverse.multiply(stem.getScreenCTM())
    return { d: stem.getAttribute('d'), transform: [matrix.a, matrix.d, matrix.e, matrix.f] }
  })
  const controls = [...element.querySelectorAll('g.edgeLabel, [data-graph-edge]:is(button,a), .edgeLabel [role="button"]')]
    .filter((node) => node.textContent.trim() && node.getClientRects().length)
    .map((node) => ({ id: node.dataset.id || node.textContent.trim(), box: bounds(node) }))
  return { key, nodes, edges, stems, controls, labels: labels.length + messages.length }
}

export function readScene(root, key) {
  const svg = root.querySelector('svg.erp-scene__wires')
  const inverse = svg.getScreenCTM().inverse()
  const bounds = (element) => {
    const rect = element.getBoundingClientRect()
    const start = new DOMPoint(rect.left, rect.top).matrixTransform(inverse)
    const end = new DOMPoint(rect.right, rect.bottom).matrixTransform(inverse)
    return [start.x, start.y, end.x, end.y]
  }
  const nodes = [...root.querySelectorAll('[data-stage]')].map(bounds)
  const texts = [...svg.querySelectorAll('[data-scene-label]')]
  const edges = [...svg.querySelectorAll('[data-scene-wire]')].map((path) => {
    const { from, to, sceneWire } = path.dataset
    const text = texts.find((t) => t.parentElement.parentElement.dataset.kind === sceneWire &&
      t.dataset.sceneLabel === (sceneWire === 'resume' ? from : to))
    const line = text?.parentElement.previousElementSibling
    return {
      id: `${from}/${to}`,
      d: path.getAttribute('d'),
      marker: [0, 8],
      main: sceneWire === 'main',
      label: text && bounds(text.parentElement.querySelector('rect')),
      placement: text && 'callout',
      centeredLeader: true,
      leader: line && ['x1', 'y1', 'x2', 'y2'].map((attr) => line[attr].baseVal.value),
    }
  })
  return { key, nodes, edges, labels: texts.length }
}

export function readExample(svg) {
  const edges = [...svg.querySelectorAll('[data-wire]')].map((group) => {
    const text = group.querySelector('text')
    const box = text?.getBBox()
    return {
      id: `${group.dataset.from}/${group.dataset.to}`,
      d: group.querySelector(':scope > path').getAttribute('d'),
      marker: [0, group.querySelector('marker').markerWidth.baseVal.value],
      label: box && [box.x, box.y, box.x + box.width, box.y + box.height],
      placement: 'above',
    }
  })
  const shared = svg.querySelector(':scope > text')?.getBBox()
  if (shared) {
    const label = [shared.x, shared.y, shared.x + shared.width, shared.y + shared.height]
    if (svg.dataset.example === 'join') {
      const stem = svg.querySelector('.erp-rule-example__stem')
      const arrow = stem.nextElementSibling.getBBox()
      edges.push({ id: 'join', d: stem.getAttribute('d'), marker: [0, arrow.width], label, placement: 'above' })
    } else {
      edges[0].label = label
      edges[0].placement = 'between'
    }
  }
  const nodes = [...svg.querySelectorAll('[data-endpoint] rect, [data-endpoint] circle, [data-gateway] path:first-child')].map((rect) => {
    const box = rect.getBBox()
    const matrix = svg.getScreenCTM().inverse().multiply(rect.getScreenCTM())
    return [box.x + matrix.e, box.y + matrix.f, box.x + matrix.e + box.width, box.y + matrix.f + box.height]
  })
  return { key: `legend/${svg.dataset.example}`, edges, nodes, labels: svg.querySelectorAll('[data-wire] text, :scope > text').length }
}

// Convert the rendered label and card boxes back to the native path coordinates.
export function readWorkbenchCanvas(svg, key) {
  const inverse = svg.getScreenCTM().inverse()
  const bounds = (node) => {
    const rect = node.getBoundingClientRect()
    const first = new DOMPoint(rect.left, rect.top).matrixTransform(inverse)
    const last = new DOMPoint(rect.right, rect.bottom).matrixTransform(inverse)
    return [first.x, first.y, last.x, last.y]
  }
  const orthogonal = svg.classList.contains('erp-infra-lines')
  const nodes = [...svg.parentElement.querySelectorAll('[data-station], [data-neighbor-current], [data-overview-relation]')].map(bounds)
  const edges = [...svg.querySelectorAll(':scope > g')].map((group, index) => {
    const marker = svg.querySelector('marker')
    const line = group.querySelector('line')
    const caption = group.querySelector('rect, text')
    return {
      id: group.dataset.graphEdge || group.dataset.neighborWire || String(index),
      d: group.querySelector(orthogonal ? 'path[role="button"]' : 'path').getAttribute('d'),
      paintD: group.querySelector('path:not(.erp-connections__hit, .erp-chain-design__edge-hit)').getAttribute('d'),
      marker: [0, marker ? marker.markerWidth.baseVal.value * marker.refX.baseVal.value / marker.viewBox.baseVal.width : 8],
      label: caption && bounds(caption),
      placement: group.querySelector('[data-label-placement]')?.dataset.labelPlacement,
      leader: line && line.style.display !== 'none' && ['x1', 'y1', 'x2', 'y2'].map((attr) => line[attr].baseVal.value),
    }
  })
  const controls = [...svg.parentElement.querySelectorAll('button[data-graph-edge]:not([data-overview-relation]), [data-readable-label], .erp-infra-lines text')]
    .map((el) => ({ id: el.dataset.graphEdge || el.textContent, box: bounds(el) }))
  return { key, orthogonal, nodes, edges, controls, labels: svg.querySelectorAll('text').length }
}
