// 画布和导出的 SVG 使用绝对坐标。曲线按控制点离弦距离自适应细分，断开的子路径不补线。
export function wireSegments(d, [sx, sy, tx, ty] = [1, 1, 0, 0]) {
  const segments = []
  let cursor
  let length = 0
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  function trace(points, depth = 0) {
    const start = points[0]
    const end = points.at(-1)
    const span = Math.hypot(end.x - start.x, end.y - start.y)
    if (points.length > 2 && depth < 12 && points.slice(1, -1).some(({ x, y }) =>
      Math.abs((end.x - start.x) * (y - start.y) - (end.y - start.y) * (x - start.x)) > span * 0.1 ||
      Math.hypot(x - start.x, y - start.y) + Math.hypot(end.x - x, end.y - y) > span + 0.2)) {
      const left = [start]
      const right = [end]
      let row = points
      while (row.length > 1) {
        const level = row
        row = level.slice(1).map((p, i) => mid(level[i], p))
        left.push(row[0])
        right.unshift(row.at(-1))
      }
      trace(left, depth + 1)
      trace(right, depth + 1)
    } else if (span > 1e-6) {
      segments.push({ start, end, from: length, to: length + span })
      length += span
    }
  }
  for (const [, op, raw] of d.matchAll(/([a-df-z])([^a-df-z]*)/giu)) {
    const n = raw.trim().split(/[\s,]+/u).map(Number)
    const count = { M: 2, H: 1, V: 1, L: 2, Q: 4, C: 6 }[op]
    if (!count || n.length % count || !n.every(Number.isFinite) || (!cursor && op !== 'M')) throw new Error(`无法核对连线指令 ${op}`)
    for (let i = 0; i < n.length; i += count) {
      const points = []
      if (op === 'H') points.push({ x: n[i] * sx + tx, y: cursor.y })
      else if (op === 'V') points.push({ x: cursor.x, y: n[i] * sy + ty })
      else for (let j = i; j < i + count; j += 2) points.push({ x: n[j] * sx + tx, y: n[j + 1] * sy + ty })
      if (op !== 'M' || i) trace([cursor, ...points])
      cursor = points.at(-1)
    }
  }
  return segments
}

function contact(a, b) {
  const dx = a.end.x - a.start.x
  const dy = a.end.y - a.start.y
  const ex = b.end.x - b.start.x
  const ey = b.end.y - b.start.y
  const u = b.start.x - a.start.x
  const v = b.start.y - a.start.y
  const det = dx * ey - dy * ex
  if (Math.abs(det) < 1e-7) {
    const span = a.to - a.from
    if (Math.abs(u * dy - v * dx) > span * 1e-5) return
    const first = (u * dx + v * dy) / span
    const last = first + (ex * dx + ey * dy) / span
    const l = Math.max(0, Math.min(first, last))
    const r = Math.min(span, Math.max(first, last))
    if (r - l > 1e-5) return { overlap: true, l, r, first, last }
    return
  }
  const t = (u * ey - v * ex) / det
  const s = (u * dy - v * dx) / det
  if (Math.min(t, s) < -1e-7 || Math.max(t, s) > 1.0000001) return
  return { t, s, x: a.start.x + t * dx, y: a.start.y + t * dy }
}

export function wireConflicts(paths) {
  const hits = []
  const parts = paths.flatMap((path, index) => path.map((part) => ({
    ...part,
    index,
    left: Math.min(part.start.x, part.end.x),
    right: Math.max(part.start.x, part.end.x),
    top: Math.min(part.start.y, part.end.y),
    bottom: Math.max(part.start.y, part.end.y),
  }))).sort((a, b) => a.left - b.left)
  for (const [k, a] of parts.entries()) {
    for (let n = k + 1; n < parts.length; n++) {
      const b = parts[n]
      if (b.left > a.right + 1e-6) break
      if (a.index === b.index || a.top > b.bottom + 1e-6 || b.top > a.bottom + 1e-6) continue
      const hit = contact(a, b)
      if (!hit) continue
      if (!hit.overlap) {
        const port = (p, t) => p.from + t * (p.to - p.from) < 0.01 ||
          paths[p.index].at(-1).to - (p.from + t * (p.to - p.from)) < 0.01
        if (port(a, hit.t) && port(b, hit.s)) continue
      }
      hits.push({ a, b, ...hit })
    }
  }
  return hits
}
