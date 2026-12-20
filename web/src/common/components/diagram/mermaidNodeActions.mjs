// Click actions come from the caller, never from Mermaid source or global callbacks.
const focusedTabStops = new WeakMap()
const selectionGap = 5

function svgPart(parent, name, attributes) {
  const part = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', name)
  for (const [key, value] of Object.entries(attributes)) part.setAttribute(key, value)
  parent.append(part)
  return part
}

function addSelectionRing(layer, shape, box, { terminal, subtle }) {
  const { x, y, width, height } = box
  const geometry = shape.matches('path, polygon, circle, ellipse')
    ? shape
    : shape.querySelector(':scope > :is(path, polygon, circle, ellipse)')
  const ring = { class: 'erp-mermaid-selection-ring', 'data-subtle': String(subtle) }

  if (geometry && !terminal) {
    const attributes = Object.fromEntries(
      ['d', 'points', 'cx', 'cy', 'r', 'rx', 'ry']
        .filter((name) => geometry.hasAttribute(name))
        .map((name) => [name, geometry.getAttribute(name)])
    )
    if (geometry !== shape && geometry.hasAttribute('transform')) {
      attributes.transform = geometry.getAttribute('transform')
    }
    const scaleX = 1 + 2 * selectionGap / width
    const scaleY = 1 + 2 * selectionGap / height
    const expanded = svgPart(layer, 'g', {
      transform: `matrix(${scaleX} 0 0 ${scaleY} ${x - selectionGap - x * scaleX} ${y - selectionGap - y * scaleY})`,
    })
    svgPart(expanded, geometry.localName, { ...attributes, ...ring })
    return
  }

  const radius = terminal ? height / 2 : Number(shape.getAttribute('rx')) || 3
  svgPart(layer, 'rect', {
    ...ring,
    x: x - selectionGap,
    y: y - selectionGap,
    width: width + 2 * selectionGap,
    height: height + 2 * selectionGap,
    rx: radius + selectionGap,
  })
}

function decorateMermaidItem(element, shape, { selected, terminal = false, subtle = false }) {
  const box = shape.getBBox?.()
  if (!box?.width || !box.height) return () => {}

  // Keep viewer decorations outside Mermaid's node classes and authored geometry.
  const layer = element.ownerDocument.createElementNS(element.namespaceURI, 'g')
  layer.setAttribute('class', 'erp-mermaid-interaction')
  layer.setAttribute('aria-hidden', 'true')
  // getBBox() 使用形状的局部坐标。让选框和焦点共用该坐标系，避免放大菱形自身的平移。
  const transforms = [element.getAttribute('transform')]
  if (shape !== element) transforms.push(shape.getAttribute('transform'))
  layer.setAttribute('transform', transforms.filter(Boolean).join(' '))
  if (selected) addSelectionRing(layer, shape, box, { terminal, subtle })

  const center = box.x + box.width / 2
  const focusY = box.y - 26
  const focus = svgPart(layer, 'g', { class: 'erp-mermaid-focus-mark' })
  svgPart(focus, 'rect', { x: center - 15, y: focusY, width: 30, height: 16, rx: 4 })
  svgPart(focus, 'text', { x: center, y: focusY + 8 }).textContent = '焦点'
  element.after(layer)
  return () => layer.remove()
}

export function bindMermaidNodeActions(
  canvas,
  nodes,
  onSelect,
  selectedId,
  { edges = [], onInspect, selectableWires = false } = {}
) {
  if (!canvas || !nodes?.length) {
    return () => {}
  }
  const allowed = new Map(nodes.map((node) => [node.id, node]))
  const canSelect = typeof onSelect === 'function'
  const cleanups = []
  const bind = (element, node, selectId, pressed, interactive = true) => {
    const pendingTabStop = focusedTabStops.get(element)
    if (pendingTabStop) {
      element.removeEventListener('blur', pendingTabStop.restore)
      focusedTabStops.delete(element)
    }
    const attributes = {
      ...(interactive
        ? { role: 'button', tabindex: '0', 'aria-label': node.label }
        : {}),
      ...(pressed !== undefined ? { 'aria-pressed': String(pressed) } : {}),
      ...(node.expanded !== undefined
        ? { 'aria-expanded': String(node.expanded) }
        : {}),
      ...(node.controls ? { 'aria-controls': node.controls } : {}),
      ...Object.fromEntries(
        Object.entries(node.data || {})
          .filter(
            ([key, value]) =>
              /^[a-z][a-z0-9-]*$/u.test(key) &&
              value !== undefined &&
              value !== null
          )
          .map(([key, value]) => [`data-${key}`, String(value)])
      ),
    }
    const previous = new Map(
      Object.keys(attributes).map((name) => [name, element.getAttribute(name)])
    )
    if (pendingTabStop) previous.set('tabindex', null)
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, value)
    }
    const inspect = (input) => onInspect?.(node, element, input)
    const activate = (input) => {
      inspect(input)
      if (selectId) onSelect(selectId, node, element)
    }
    const click = (event) => activate(event.pointerType === 'touch' ? 'touch' : event.detail > 0 ? 'click' : 'keyboard')
    const hover = (event) => {
      if (event.pointerType !== 'touch') inspect('hover')
    }
    const focus = () => inspect('focus')
    const keydown = (event) => {
      if (event.key === 'Escape') {
        onInspect?.(null)
        event.stopPropagation()
        return
      }
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      if (!event.repeat) activate('keyboard')
    }
    if (interactive) {
      element.addEventListener('click', click)
      element.addEventListener('keydown', keydown)
      element.addEventListener('pointerenter', hover)
      element.addEventListener('focus', focus)
    }
    cleanups.push(() => {
      element.removeEventListener('click', click)
      element.removeEventListener('keydown', keydown)
      element.removeEventListener('pointerenter', hover)
      element.removeEventListener('focus', focus)
      for (const [name, value] of previous) {
        // Removing the active SVG tab stop blurs it during React's cleanup/rebind.
        // Keep it until the next binding or until focus actually leaves the node.
        if (
          name === 'tabindex' &&
          value === null &&
          element.isConnected &&
          element.ownerDocument.activeElement === element
        ) {
          const restore = () => {
            element.removeAttribute('tabindex')
            focusedTabStops.delete(element)
          }
          focusedTabStops.set(element, { restore })
          element.addEventListener('blur', restore, { once: true })
          continue
        }
        if (value === null) element.removeAttribute(name)
        else element.setAttribute(name, value)
      }
    })
  }
  for (const element of canvas.querySelectorAll('g.node[id]')) {
    const id = /(?:^|-)(?:flowchart|entity)-([A-Za-z][A-Za-z0-9_]*)-\d+$/u.exec(
      element.id
    )?.[1]
    const node = allowed.get(id)
    if (!node) continue
    bind(
      element,
      { ...node, data: { ...node.data, 'mermaid-node-id': id } },
      id,
      canSelect ? id === selectedId : undefined,
      canSelect
    )
    const highlighted =
      id === selectedId ||
      node.data?.['role-match'] ||
      node.data?.['runtime-current']
    if (canSelect) {
      const shape = element.querySelector('.label-container')
      const fill = node.selectionStyle === 'fill'
      if (shape && fill && highlighted) {
        const previousStyle = shape.getAttribute('style')
        shape.style.fill = 'var(--erp-primary-soft)'
        shape.style.stroke = 'var(--erp-primary)'
        cleanups.push(() => {
          if (previousStyle === null) shape.removeAttribute('style')
          else shape.setAttribute('style', previousStyle)
        })
      }
      cleanups.push(decorateMermaidItem(element, shape || element, {
        selected: highlighted && !fill,
        terminal: node.terminal || node.kind === 'terminal',
        subtle: id !== selectedId && !node.data?.['runtime-current'],
      }))
    }
  }
  const labels = [...canvas.querySelectorAll('.edgeLabel')]
  for (const edge of edges) {
    const path = [...canvas.querySelectorAll('path[data-id]')].find(
      (element) => element.getAttribute('data-id') === edge.id
    )
    if (path) {
      bind(
        path,
        { ...edge, data: { ...edge.data, 'graph-wire': edge.key } },
        undefined,
        undefined,
        selectableWires && !edge.description
      )
    }
    const label = labels.find(
      (element) =>
        element.getAttribute('data-id') === edge.id ||
        element.querySelector('[data-id]')?.getAttribute('data-id') === edge.id
    )
    if (selectableWires && label && !edge.description) bind(label, edge, undefined, undefined, false)
    if (canSelect && label && edge.description) {
      const pressed = edge.selectId === edge.id ? edge.id === selectedId : undefined
      bind(label, edge, edge.selectId, pressed)
      cleanups.push(decorateMermaidItem(label, label, { selected: pressed }))
    }
  }
  return () => cleanups.forEach((cleanup) => cleanup())
}
