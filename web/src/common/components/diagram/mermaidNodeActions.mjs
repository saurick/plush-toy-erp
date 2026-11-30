// Click actions come from the caller, never from Mermaid source or global callbacks.
const focusedTabStops = new WeakMap()

export function bindMermaidNodeActions(
  canvas,
  nodes,
  onSelect,
  selectedId,
  { edges = [], inspectSequenceMessages = false, onInspect } = {}
) {
  if (!canvas || (!nodes?.length && !inspectSequenceMessages)) {
    return () => {}
  }
  const allowed = new Map((nodes ?? []).map((node) => [node.id, node]))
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
      if (selectId) onSelect(selectId)
    }
    const click = (event) => activate(event.pointerType === 'touch' ? 'touch' : event.detail > 0 ? 'click' : 'focus')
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
      if (!event.repeat) activate('focus')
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
    const shape =
      canSelect && highlighted
        ? element.querySelector('.label-container')
        : null
    const previousStyle = shape?.getAttribute('style')
    if (shape) {
      // Selection surrounds the node; it must not replace its type/risk border.
      shape.style.outlineColor = 'var(--erp-primary)'
      shape.style.outlineStyle = 'solid'
      shape.style.outlineWidth = `${id === selectedId || node.data?.['runtime-current'] ? 3 : 2}px`
      shape.style.outlineOffset = '3px'
    }
    cleanups.push(() => {
      if (shape) {
        if (previousStyle === null) shape.removeAttribute('style')
        else shape.setAttribute('style', previousStyle)
      }
    })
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
        false
      )
    }
    const label = labels.find(
      (element) =>
        element.getAttribute('data-id') === edge.id ||
        element.querySelector('[data-id]')?.getAttribute('data-id') === edge.id
    )
    if (canSelect && label && edge.description) {
      const pressed = edge.selectId === edge.id ? edge.id === selectedId : undefined
      bind(label, edge, edge.selectId, pressed)
    }
  }
  if (inspectSequenceMessages) {
    const signals = [...canvas.querySelectorAll('[data-et="message"][data-from][data-to]')]
    const labels = [...canvas.querySelectorAll('.messageText')]
    const participants = new Map(
      [...canvas.querySelectorAll('[data-et="participant"][data-id]')].map((element) =>
        [element.dataset.id, element.querySelector('text')?.textContent.trim()]
      )
    )
    if (signals.length === labels.length) {
      labels.forEach((element, index) => {
        const { id, from, to } = signals[index].dataset
        const parties = [from, to].map((key) => participants.get(key) || key).join(' → ')
        const label = `${parties}：${element.textContent.trim()}`
        bind(element, { id, label, description: label })
      })
    }
  }
  return () => cleanups.forEach((cleanup) => cleanup())
}
