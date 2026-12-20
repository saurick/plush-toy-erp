import assert from 'node:assert/strict'
import { expect } from 'playwright/test'

// Measure visible ink in the local SVG coordinate system even when zoomed.
export async function assertApprovalTracks(graph, direction) {
  const main = await assertStraightWires(graph.locator('[data-graph-wire]:not([data-flow-wire-role="condition"])'), direction, 2)
  assert(Math.abs(main[0].track - main[1].track) < 0.01 && main.every((line) => line.span > 0),
    '连续审批沿同一主线向前')
  const labels = await graph.locator('[data-graph-wire]').evaluateAll((paths, vertical) => paths.map((path) => {
    const svg = path.closest('svg')
    const label = [...svg.querySelectorAll('g.edgeLabel')].find((item) =>
      (item.dataset.id || item.querySelector('[data-id]')?.dataset.id) === path.dataset.id)
    const matrix = path.getScreenCTM().inverse().multiply(label.getScreenCTM())
    const box = label.getBBox()
    const a = new DOMPoint(box.x, box.y).matrixTransform(matrix)
    const b = new DOMPoint(box.x + box.width, box.y + box.height).matrixTransform(matrix)
    const marker = svg.querySelector(`marker[id="${path.getAttribute('marker-end').slice(5, -1)}"]`)
    const arrow = marker.refX.baseVal.value * marker.markerWidth.baseVal.value / marker.viewBox.baseVal.width
    const length = path.getTotalLength()
    const start = path.getPointAtLength(0)
    const end = path.getPointAtLength(length)
    const branch = path.dataset.flowWireRole === 'condition'
    const along = vertical && !branch ? 'y' : 'x'
    const across = along === 'x' ? 'y' : 'x'
    const track = branch && !vertical ? end[across] : start[across]
    const bend = path.getPointAtLength(vertical ? end.x - start.x : end.y - start.y)
    return {
      name: label.textContent.trim(),
      branch,
      before: a[along] - start[along],
      after: end[along] - b[along] - (branch && vertical ? 0 : arrow),
      offset: Math.abs((a[across] + b[across]) / 2 - track),
      track,
      bend: branch ? Math.hypot(bend.x - (vertical ? end.x : start.x), bend.y - (vertical ? start.y : end.y)) : 0,
    }
  }), direction === 'TB')
  assert.equal(labels.length, 4)
  const [first, second] = labels.filter((item) => !item.branch)
  assert(Math.abs(first.before - second.before) < 0.5, '两级审批采用统一留白')
  const branches = labels.filter((item) => item.branch)
  assert.equal(branches.length, 2)
  assert(Math.abs(branches[0].track - branches[1].track) > 27, '退回说明分开显示')
  for (const item of labels) {
    assert(item.before >= 12 && Math.abs(item.before - item.after) < 0.5 && item.offset < 0.5 && item.bend < 0.1,
      `${direction} 标签未在完整可见直段上居中 ${JSON.stringify(item)}`)
  }
  return labels
}

// Check the rendered centerline in SVG units. A short dogleg is easy to miss
// in a thumbnail, and comparing endpoints alone misses an out-and-back jog.
export async function assertStraightWires(paths, direction, count) {
  await expect(paths).toHaveCount(count)
  const geometry = await paths.evaluateAll((lines, vertical) => lines.map((line) => {
    const length = line.getTotalLength()
    const start = line.getPointAtLength(0)
    const end = line.getPointAtLength(length)
    const box = line.getBBox()
    return {
      id: line.dataset.id || line.dataset.from || line.closest('[data-design-edge]')?.getAttribute('aria-label'),
      d: line.getAttribute('d'),
      deviation: vertical ? box.width : box.height,
      span: vertical ? end.y - start.y : end.x - start.x,
      track: vertical ? start.x : start.y,
      length,
    }
  }), direction === 'TB')
  for (const wire of geometry) {
    assert(wire.length > 0 && wire.deviation < 0.01 && Math.abs(Math.abs(wire.span) - wire.length) < 0.01,
      `${direction} 可直连的路径存在折弯或回折 ${JSON.stringify(wire)}`)
  }
  return geometry
}
