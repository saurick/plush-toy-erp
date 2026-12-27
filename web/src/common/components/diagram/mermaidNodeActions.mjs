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
  { edges = [], onInspect, selectableWires = false, endpoints = [] } = {}
) {
  if (!canvas || (!nodes?.length && !selectableWires)) {
    return () => {}
  }
  const allowed = new Map(nodes?.map((node) => [node.id, node]))
  const endpointKeys = new Map(endpoints.map((node) => [node.id, node.key]))
  const canSelect = typeof onSelect === 'function'
  const cleanups = []
  const bind = (element, node, selectId, pressed, interactive = true) => {
    const pendingTabStop = focusedTabStops.get(element)
    if (pendingTabStop) {
      element.removeEventListener('blur', pendingTabStop.restore)
      focusedTabStops.delete(element)
    }
    const wire = selectableWires && node.data?.['graph-wire']
    const attributes = {
      ...(interactive
        ? { role: 'button', tabindex: '0', 'aria-label': node.label }
        : wire
          ? { role: 'button', tabindex: '0', 'aria-label': `高亮连线：${node.accessibleLabel || node.label}` }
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
  const sourceIds = new Map(endpoints.filter((node) => node.domId).map((node) => [node.domId, node.id]))
  for (const element of canvas.querySelectorAll('g.node[id], g.cluster[id]')) {
    // Mermaid 在文档内用所属 SVG 的标识限定节点，解析时的 domId 不带这一前缀。
    const prefix = `${element.ownerSVGElement.id}-`
    const domId = element.id.startsWith(prefix) ? element.id.slice(prefix.length) : element.id
    const id = sourceIds.get(domId) ?? /(?:^|-)(?:flowchart|entity|state)-(.+)-\d+$/u.exec(domId)?.[1]
      ?? (element.matches('g.cluster') ? domId : undefined)
    const node = allowed.get(id)
    const endpoint = endpointKeys.get(id)
    if (!node) {
      // 目录根和岗位标题可随连线高亮，不开放节点操作。
      if (endpoint) bind(element, { data: { 'graph-node': endpoint } }, undefined, undefined, false)
      continue
    }
    bind(
      element,
      { ...node, data: { 'graph-node': endpoint, ...node.data, 'mermaid-node-id': id } },
      id,
      canSelect ? id === selectedId : undefined,
      canSelect
    )
    const highlighted =
      id === selectedId ||
      node.data?.['role-match']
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
        subtle: id !== selectedId,
      }))
    }
  }
  const labels = [...canvas.querySelectorAll('.edgeLabel')]
  const continuations = Map.groupBy([...canvas.querySelectorAll('[data-wire-continuation]')], (mark) => mark.dataset.wireContinuation)
  const paths = new Map(Array.from(canvas.querySelectorAll('path[data-id]'), (path) => [path.dataset.id, path]))
  for (const edge of edges) {
    const path = paths.get(edge.id)
    const pressed = canSelect && edge.selectId === edge.id ? edge.id === selectedId : undefined
    // 选中的转换和已走过的路线共用强调样式，只有可切换的转换声明按下状态。
    const data = {
      ...edge.data,
      'edge-active': pressed || edge.active || undefined,
      'graph-edge': selectableWires ? edge.key : undefined,
    }
    if (path) {
      // 命中区与真实路径一致，接续两端和条件文字都能选中同一条关系。
      if (selectableWires && path.hasAttribute('d')) {
        const hit = svgPart(path.parentNode, 'path', {
          class: 'erp-connections__hit',
          'aria-hidden': 'true',
          'data-graph-edge': edge.key,
          d: path.getAttribute('d'),
        })
        if (path.hasAttribute('transform')) hit.setAttribute('transform', path.getAttribute('transform'))
        path.parentNode.prepend(hit)
        cleanups.push(() => hit.remove())
      }
      bind(
        path,
        { ...edge, data: { ...data, 'graph-wire': edge.key } },
        undefined,
        undefined,
        false
      )
    }
    for (const mark of continuations.get(edge.id) || []) {
      bind(mark, { ...edge, data }, edge.selectId, pressed, false)
      if (canSelect && edge.selectId === edge.id) {
        const selectWire = () => onSelect(edge.selectId, edge, mark)
        mark.addEventListener('click', selectWire)
        cleanups.push(() => mark.removeEventListener('click', selectWire))
      }
    }
    const label = labels.find(
      (element) =>
        element.getAttribute('data-id') === edge.id ||
        element.querySelector('[data-id]')?.getAttribute('data-id') === edge.id
    )
    if (!label) continue
    // 用业务关系键执行独立选路时，标签只跟随图例高亮。其余标签默认与路径共同选线。
    if (selectableWires && canSelect && edge.description && edge.selectId === edge.key && edge.key !== edge.id) {
      delete data['graph-edge']
      data['connection-label'] = edge.key
    }
    if (canSelect && edge.description) {
      bind(label, { ...edge, data }, edge.selectId, pressed)
      cleanups.push(decorateMermaidItem(label, label, { selected: false }))
    } else if (selectableWires) {
      bind(label, { ...edge, data }, undefined, undefined, false)
    }
  }
  return () => cleanups.forEach((cleanup) => cleanup())
}
