// Reveal the item without scrolling its ancestors or changing focus.
export function revealChildInScrollContainer(container, item) {
  const viewport = container.getBoundingClientRect()
  const bounds = item.getBoundingClientRect()
  if (bounds.top < viewport.top) {
    container.scrollTop += bounds.top - viewport.top
  } else if (bounds.bottom > viewport.bottom) {
    container.scrollTop += bounds.bottom - viewport.bottom
  }
}
