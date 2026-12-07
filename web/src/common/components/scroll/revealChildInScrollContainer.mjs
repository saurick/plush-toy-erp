// Reveal the item without scrolling its ancestors or changing focus.
export function revealChildInScrollContainer(container, item, axis = 'block') {
  const viewport = container.getBoundingClientRect()
  const bounds = item.getBoundingClientRect()
  if (axis === 'inline') {
    if (bounds.left < viewport.left) {
      container.scrollLeft += bounds.left - viewport.left
    } else if (bounds.right > viewport.right) {
      container.scrollLeft += bounds.right - viewport.right
    }
    return
  }
  if (bounds.top < viewport.top) {
    container.scrollTop += bounds.top - viewport.top
  } else if (bounds.bottom > viewport.bottom) {
    container.scrollTop += bounds.bottom - viewport.bottom
  }
}
