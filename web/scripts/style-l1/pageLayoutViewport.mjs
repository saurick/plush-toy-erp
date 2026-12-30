import assert from 'node:assert/strict'

// 仅设横向滚动也会得到 overflow-y: auto，按实际纵向溢出判断是否多了一层滚动或裁剪。
export async function assertNoNestedVerticalScroll(item, label) {
  const nested = await item.evaluate((node) => {
    const reader = node.closest('.app-panel-body') || document.scrollingElement
    for (let el = node.parentElement; el && el !== reader; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== 'visible') {
        return { element: el.className || el.tagName, height: el.clientHeight, content: el.scrollHeight }
      }
    }
    return null
  })
  assert.equal(nested, null, `${label} 应随正文滚动 ${JSON.stringify(nested)}`)
}

// 直接读初始盒模型。点击和 trial click 都可能替用户滚动，不能用于首屏判定。
export async function inspectViewport(node, initial = false) {
  const { boundingClientRect: rect, intersectionRect: visible } = await new Promise(resolve => {
    const observer = new IntersectionObserver(([entry]) => {
      observer.disconnect()
      resolve(entry)
    })
    observer.observe(node)
  })
  const bounds = [rect.left, rect.top, rect.right, rect.bottom].map(Math.round)
  const result = reason => ({ reason, bounds, viewport: [innerWidth, innerHeight] })
  if (!rect.width || !rect.height || getComputedStyle(node).visibility !== 'visible') return result('不可见')
  if (rect.top < -1 || rect.left < -1 || rect.bottom > innerHeight + 1 || rect.right > innerWidth + 1) return result('超出视口')
  for (let parent = node; parent; parent = parent.parentElement) {
    const css = getComputedStyle(parent)
    if (Number(css.opacity) === 0 || parent.hidden) return result('不可见')
    if (parent === node) continue
    if (initial && (parent.scrollTop > 1 || Math.abs(parent.scrollLeft) > 1)) return result('已经滚动')
  }
  // 使用浏览器的实际裁剪交集，避免把 body 的溢出传播和无盒祖先当成裁剪边界。
  if (visible.width < rect.width - 1 || visible.height < rect.height - 1) {
    return { ...result('祖先裁剪'), visible: [visible.left, visible.top, visible.width, visible.height] }
  }
  for (const fraction of [0.2, 0.5, 0.8]) {
    const hit = document.elementFromPoint(rect.left + rect.width * fraction, rect.top + rect.height / 2)
    if (!node.contains(hit)) return result('被遮挡')
  }
  return result(null)
}

export async function assertInViewport(locator, label, { count = 1, initial = false } = {}) {
  assert.equal(await locator.count(), count, `${label} 入口数量`)
  for (let index = 0; index < count; index++) {
    const reading = await locator.nth(index).evaluate(inspectViewport, initial)
    assert.equal(reading.reason, null, `${label} ${JSON.stringify(reading)}`)
  }
}
