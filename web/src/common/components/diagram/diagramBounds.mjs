// Preserve the drawing's coordinate system while allowing unequal layout margins.
// Include translated labels, self-loops and sequence text. Definitions and hit
// targets do not belong to the visible drawing.
export function diagramBounds(boxes) {
  const left = Math.min(...boxes.map((box) => box.left))
  const right = Math.max(...boxes.map((box) => box.right))
  const top = Math.min(...boxes.map((box) => box.top))
  const bottom = Math.max(...boxes.map((box) => box.bottom))
  return { left, top, right, bottom }
}

export function diagramCenterOffset(boxes, width, height) {
  const { left, top, right, bottom } = diagramBounds(boxes)
  return { x: (width - left - right) / 2, y: (height - top - bottom) / 2 }
}

// SVG 的 middle 和 central 对齐字体度量，实际字框可能因字形边距而偏移。
// 以当前坐标计算增量，重复测量和字体加载时都不会累积平移。
export function centerSvgCaption(label, x, y) {
  const box = label.getBBox()
  if (!box.width || !box.height) return
  const localX = Number(label.getAttribute('x'))
  label.setAttribute('x', String(localX + x - (box.x + box.width / 2)))
  if (y !== undefined) {
    const localY = Number(label.getAttribute('y'))
    label.setAttribute('y', String(localY + y - (box.y + box.height / 2)))
  }
}

export function centerDiagramSvg(svg, { padding = 16, content, beforeMeasure } = {}) {
  const frame = svg.viewBox.baseVal
  if (!frame?.width || !frame.height) return
  const mount = document.createElement('div')
  mount.style.cssText = `position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none;width:${frame.width}px`
  mount.inert = true
  mount.append(svg)
  document.body.append(mount)
  try {
    beforeMeasure?.()
    const inverse = svg.getScreenCTM().inverse()
    const marks = svg.querySelectorAll('path, rect, circle, ellipse, line, polygon, polyline, text, foreignObject, image, use')
    const boxes = []
    for (const mark of marks) {
      if (mark.closest('defs, marker, mask, clipPath, pattern, .edge-thickness-invisible, .ia-hit, .ia-edge-hit') ||
        mark.parentElement.closest('foreignObject') || !mark.checkVisibility({ visibilityProperty: true })) continue
      const rect = mark.getBoundingClientRect()
      if (!rect.width && !rect.height) continue
      const start = new DOMPoint(rect.left, rect.top).matrixTransform(inverse)
      const end = new DOMPoint(rect.right, rect.bottom).matrixTransform(inverse)
      boxes.push({ left: start.x, top: start.y, right: end.x, bottom: end.y })
    }
    if (!boxes.length) return
    if (content) {
      const { x, y } = diagramCenterOffset(boxes, frame.width, frame.height)
      content.setAttribute('transform', `translate(${x} ${y})`)
    } else {
      const { left, top, right, bottom } = diagramBounds(boxes)
      svg.setAttribute('viewBox', [left - padding, top - padding, right - left + 2 * padding, bottom - top + 2 * padding].join(' '))
    }
  } finally {
    mount.remove()
  }
}
