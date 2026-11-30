import { expect } from 'playwright/test'

const edges = ['top', 'right', 'bottom', 'left']
const overlayShells = '.ant-modal, .ant-popover, .ant-select-dropdown, .ant-picker-dropdown, .ant-drawer-content-wrapper, .ant-image-preview'

async function readSettledPaint({ selector, target, overlay }) {
  const read = () => {
    const targets = (target ? [target] : [...document.querySelectorAll(selector)])
      .filter((node) => node.getClientRects().length && getComputedStyle(node).visibility === 'visible')
    for (const node of targets) {
      for (let layer = node; layer; layer = layer.parentElement) {
        if (!layer.matches(overlay)) continue
        const style = getComputedStyle(layer)
        const transform = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform)
        if (transform.a !== 1 || transform.d !== 1 || Number(style.opacity) !== 1 ||
            /-(?:appear|enter|leave)(?:-(?:active|prepare|start))?(?:\s|$)/u.test(layer.className)) return null
      }
    }
    return targets.flatMap((node) => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x, y, width, height]
    })
  }
  const before = read()
  if (!before?.length) return false
  await new Promise((resolve) => requestAnimationFrame(resolve))
  const after = read()
  if (after?.length !== before.length || !after.every((value, index) => Math.abs(value - before[index]) <= 0.25)) return false
  return target ? after : true
}

export async function waitForSampleOutlineGeometry(page, selector) {
  await page.waitForFunction(readSettledPaint, { selector, overlay: overlayShells }, { timeout: 5000 })
}

async function readOutline(target) {
  return target.evaluate((element, overlay) => {
    const style = getComputedStyle(element)
    const { x, y, width, height } = element.getBoundingClientRect()
    const scrollableClips = []
    let overlayMoving = false
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const parentStyle = getComputedStyle(parent)
      if (parent.matches(overlay)) {
        const matrix = new DOMMatrixReadOnly(parentStyle.transform === 'none' ? undefined : parentStyle.transform)
        overlayMoving ||= matrix.a !== 1 || matrix.d !== 1 || Number(parentStyle.opacity) !== 1 ||
          /-(?:appear|enter|leave)(?:-(?:active|prepare|start))?(?:\s|$)/u.test(parent.className)
      }
      const bounds = parent.getBoundingClientRect()
      const left = bounds.left + parent.clientLeft
      const top = bounds.top + parent.clientTop
      const scrollsX = /^(auto|scroll)$/u.test(parentStyle.overflowX) && parent.scrollWidth > parent.clientWidth
      const scrollsY = /^(auto|scroll)$/u.test(parentStyle.overflowY) && parent.scrollHeight > parent.clientHeight
      if (scrollsX || scrollsY) {
        scrollableClips.push({ left, top, right: left + parent.clientWidth, bottom: top + parent.clientHeight, scrollsX, scrollsY })
      }
    }
    return {
      bounds: { x, y, width, height },
      viewport: { width: innerWidth, height: innerHeight },
      scrollableClips,
      offset: parseFloat(style.outlineOffset),
      lineWidth: parseFloat(style.outlineWidth),
      kind: style.outlineStyle,
      color: style.outlineColor,
      radius: style.borderRadius,
      overlayMoving,
      focused: element.matches(':focus-visible'),
      target: `${element.tagName}.${[...element.classList].join('.')}`,
    }
  }, overlayShells)
}

async function readStableOutline(page, target) {
  let geometry
  await expect.poll(async () => {
    await page.waitForFunction(readSettledPaint, { target, overlay: overlayShells }, { timeout: 5000 })
    geometry = await readOutline(target)
    return !geometry.overlayMoving
  }).toBe(true)
  return geometry
}

function sampleBands({ bounds, viewport, offset, lineWidth }) {
  const outset = offset + lineWidth
  const left = bounds.x - outset
  const right = bounds.x + bounds.width + outset
  const top = bounds.y - outset
  const bottom = bounds.y + bounds.height + outset
  const band = (start, end, near, far, mainLimit, crossLimit, vertical) => {
    const corners = Math.min(12, Math.floor((end - start) / 5))
    return {
      start: Math.max(0, Math.ceil(start + corners)),
      end: Math.min(mainLimit, Math.floor(end - corners)),
      near: Math.max(0, Math.floor(near - 0.5)),
      far: Math.min(crossLimit, Math.ceil(far + 0.5)),
      withinViewport: near >= -0.5 && far <= crossLimit + 0.5,
      vertical,
    }
  }
  return {
    top: band(left, right, top, top + lineWidth, viewport.width, viewport.height, false),
    right: band(top, bottom, right - lineWidth, right, viewport.height, viewport.width, true),
    bottom: band(left, right, bottom - lineWidth, bottom, viewport.width, viewport.height, false),
    left: band(top, bottom, left, left + lineWidth, viewport.height, viewport.width, true),
  }
}

async function sampleInk(page, target, geometry) {
  const bands = sampleBands(geometry)
  const visible = Object.entries(bands).filter(([, band]) => band.withinViewport && band.end > band.start && band.far > band.near)
  if (visible.length === 0) return {}

  const rectangles = visible.map(([, { start, end, near, far, vertical }]) => vertical
    ? { left: near, top: start, right: far, bottom: end }
    : { left: start, top: near, right: end, bottom: far })
  const x = Math.min(...rectangles.map((rect) => rect.left))
  const y = Math.min(...rectangles.map((rect) => rect.top))
  const clip = {
    x,
    y,
    width: Math.max(...rectangles.map((rect) => rect.right)) - x,
    height: Math.max(...rectangles.map((rect) => rect.bottom)) - y,
  }
  const screenshot = () => page.screenshot({ clip, scale: 'css' })
  const painted = await screenshot()
  const previous = await target.evaluate((element) => {
    const current = [element.style.getPropertyValue('outline-style'), element.style.getPropertyPriority('outline-style')]
    // Shared controls can interpolate colors. Changing the outline style removes its paint immediately.
    element.style.setProperty('outline-style', 'none', 'important')
    return current
  })
  let neutral
  try {
    neutral = await screenshot()
  } finally {
    await target.evaluate((element, [value, priority]) => {
      if (value) element.style.setProperty('outline-style', value, priority)
      else element.style.removeProperty('outline-style')
    }, previous)
  }
  const scan = async ({ first, second, visible, x, y, maxDashGap, reference, inkBox }) => {
    const decode = async (data) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      return context.getImageData(0, 0, canvas.width, canvas.height)
    }
    const [on, off] = await Promise.all([decode(first), decode(second)])
    if (on.width !== off.width || on.height !== off.height) throw new Error('标注绘制前后截图尺寸不一致')
    const differs = (column, row) => {
      if (column < 0 || column >= on.width || row < 0 || row >= on.height) return false
      const pixel = (row * on.width + column) * 4
      return Math.abs(on.data[pixel] - off.data[pixel]) +
        Math.abs(on.data[pixel + 1] - off.data[pixel + 1]) + Math.abs(on.data[pixel + 2] - off.data[pixel + 2]) >= 36
    }
    if (reference) {
      const mask = await decode(reference.data)
      const neutral = reference.background
      const samples = Object.fromEntries(visible.map(([side]) => [side, { ink: [0], sizes: [0], reference: true }]))
      for (let row = 0; row < mask.height; row++) {
        for (let column = 0; column < mask.width; column++) {
          const pixel = (row * mask.width + column) * 4
          const mismatch = Math.abs(mask.data[pixel] - neutral) + Math.abs(mask.data[pixel + 1] - neutral) + Math.abs(mask.data[pixel + 2] - neutral)
          if (mismatch < 36) continue
          const dx = (column + x + 0.5 - inkBox.x) / inkBox.width - 0.5
          const dy = (row + y + 0.5 - inkBox.y) / inkBox.height - 0.5
          const side = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'top' : 'bottom')
          samples[side].sizes[0]++
          if ([-1, 0, 1].some((offsetX) => [-1, 0, 1].some((offsetY) => differs(column + offsetX, row + offsetY)))) samples[side].ink[0]++
        }
      }
      const hasReferenceInk = Object.values(samples).some(({ sizes }) => sizes[0] > 0)
      for (const side of Object.values(samples)) side.painted = hasReferenceInk && side.ink[0] >= Math.ceil(side.sizes[0] * 0.72)
      return samples
    }
    return Object.fromEntries(visible.map(([name, { start, end, near, far, vertical }]) => {
      const length = end - start
      const sections = Math.max(1, Math.min(4, Math.floor(length / 15)))
      const ink = Array(sections).fill(0)
      const sizes = Array(sections).fill(0)
      let blank = 0
      let longestGap = 0
      for (let major = start; major < end; major++) {
        const section = Math.min(sections - 1, Math.floor((major - start) * sections / length))
        sizes[section]++
        let painted = false
        for (let minor = near; minor < far; minor++) {
          const column = (vertical ? minor : major) - x
          const row = (vertical ? major : minor) - y
          if (differs(column, row)) {
            ink[section]++
            painted = true
            break
          }
        }
        blank = painted ? 0 : blank + 1
        longestGap = Math.max(longestGap, blank)
      }
      const enoughInk = ink.every((value, index) => value >= Math.max(1, Math.floor(sizes[index] * 0.18)))
      return [name, { ink, sizes, longestGap, painted: enoughInk && longestGap <= maxDashGap }]
    }))
  }
  const input = { first: painted.toString('base64'), second: neutral.toString('base64'), visible, x, y, maxDashGap: Math.ceil(geometry.lineWidth * 6 + 2) }
  const strokes = await page.evaluate(scan, input)
  const minSize = Math.min(geometry.bounds.width, geometry.bounds.height)
  const tightlyRounded = geometry.radius.includes('%') || parseFloat(geometry.radius) >= minSize / 2 - 2
  if (visible.length !== edges.length || (minSize >= 26 && !tightlyRounded) ||
      Object.values(strokes).every((stroke) => stroke.painted)) return strokes

  // The browser's rounded corners and dash phase can leave the center of a short edge blank.
  const reference = await page.evaluateHandle(({ bounds, offset, lineWidth, color, radius }) => {
    const backdrop = document.createElement('div')
    const lightInk = (color.match(/\d+/gu) ?? []).slice(0, 3).reduce((sum, value) => sum + Number(value), 0) >= 420
    backdrop.style.cssText = `position:fixed; inset:0; z-index:2147483647; pointer-events:none; background:${lightInk ? '#000' : '#fff'}`
    const outline = document.createElement('div')
    Object.assign(outline.style, {
      position: 'absolute',
      boxSizing: 'border-box',
      left: `${bounds.x}px`,
      top: `${bounds.y}px`,
      width: `${bounds.width}px`,
      height: `${bounds.height}px`,
      borderRadius: radius,
      outline: `${lineWidth}px dashed ${color}`,
      outlineOffset: `${offset}px`,
    })
    backdrop.append(outline)
    document.body.append(backdrop)
    return backdrop
  }, geometry)
  let referenceImage
  let background
  try {
    background = await reference.evaluate((element) => element.style.backgroundColor.includes('255') ? 255 : 0)
    referenceImage = await screenshot()
  } finally {
    await reference.evaluate((element) => element.remove())
    await reference.dispose()
  }
  return page.evaluate(scan, { ...input, reference: { data: referenceImage.toString('base64'), background }, inkBox: geometry.bounds })
}

async function sampleStableInk(page, target, initial) {
  let geometry = initial
  let sides
  await expect.poll(async () => {
    sides = await sampleInk(page, target, geometry)
    const next = await readOutline(target)
    const moved = Object.entries(next.bounds).some(([key, value]) => Math.abs(value - geometry.bounds[key]) > 0.25)
    if (!moved && !next.overlayMoving) return true
    geometry = await readStableOutline(page, target)
    return false
  }).toBe(true)
  return { geometry, sides }
}

export async function measureSampleOutline(page, target) {
  let geometry = await readStableOutline(page, target)
  const { target: name, focused } = geometry
  if (focused || geometry.kind !== 'dashed') return { target: name, focused, sides: {} }
  const { x, y, width, height } = geometry.bounds
  const outset = Math.max(0, geometry.offset + geometry.lineWidth)
  if (geometry.scrollableClips.some((clip) => (
    (clip.scrollsX && (x - outset < clip.left - 0.5 || x + width + outset > clip.right + 0.5)) ||
    (clip.scrollsY && (y - outset < clip.top - 0.5 || y + height + outset > clip.bottom + 0.5))
  ))) {
    await target.evaluate((element) => element.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
    geometry = await readStableOutline(page, target)
  }
  const first = await sampleStableInk(page, target, geometry)
  const { sides } = first
  geometry = first.geometry
  for (const edge of edges) {
    if (sides[edge]) continue
    await target.evaluate((element, side) => element.scrollIntoView({
      block: side === 'top' ? 'start' : side === 'bottom' ? 'end' : 'nearest',
      inline: side === 'left' ? 'start' : side === 'right' ? 'end' : 'nearest',
    }), edge)
    const more = await sampleStableInk(page, target, await readStableOutline(page, target))
    Object.entries(more.sides).forEach(([key, value]) => { if (!sides[key]) sides[key] = value })
  }
  return { target: name, focused, bounds: geometry.bounds, offset: geometry.offset, sides }
}

export function missingOutlineEdges(measurement) {
  return measurement.focused ? [] : edges.filter((edge) => !measurement.sides[edge]?.painted)
}
