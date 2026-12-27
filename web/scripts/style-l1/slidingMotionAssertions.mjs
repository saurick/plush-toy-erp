import { waitForFiniteAnimations } from './browserReadiness.mjs'

// 只用于同一对象、权限和可用宽度下的同级入口。合法路由和下级工具不要求相同。
export async function checkSiblingTabs(strip, assert, labels) {
  const snapshot = () => strip.evaluate((list) => {
    const bounds = list.getBoundingClientRect()
    return Array.from(list.querySelectorAll(':scope > [role="tab"]'), (tab) => {
      const box = tab.getBoundingClientRect()
      return {
        label: tab.getAttribute('aria-label') || tab.innerText.trim(),
        visible: tab.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
          box.width > 0 && box.height > 0 && box.left >= bounds.left - 1 && box.right <= bounds.right + 1 &&
          tab.scrollWidth <= tab.clientWidth + 1,
        selected: tab.getAttribute('aria-selected') === 'true',
        linked: document.getElementById(tab.getAttribute('aria-controls'))?.getAttribute('aria-labelledby') === tab.id,
        box: [box.x, box.y, box.width, box.height],
      }
    })
  })
  const initial = await snapshot()
  return async (selected) => {
    const tabs = await snapshot()
    assert.deepEqual(tabs.map((tab) => tab.label), labels)
    assert.deepEqual(tabs.filter((tab) => tab.selected && tab.linked).map((tab) => tab.label), [selected])
    assert(tabs.every((tab, i) => tab.visible && tab.box.every((n, j) => Math.abs(n - initial[i].box[j]) <= 1)),
      JSON.stringify({ initial, tabs }))
  }
}

export async function verifyMobileNavigationMotion(
  page,
  assert,
  selector,
  targetIndex,
  reduced = false
) {
  await page.emulateMedia({
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  })
  await waitForFiniteAnimations(page)
  const control = page.locator(selector)
  await control
    .locator('.ant-segmented-item, [role="tab"]')
    .nth(targetIndex)
    .click({ trial: true })
  const result = await control.evaluate(async (root, index) => {
    const segmented = root.querySelector('.ant-segmented-group')
    const group = segmented || root.querySelector('.ant-tabs-nav-list') || root
    const antdTabs = group.matches('.ant-tabs-nav-list')
    const target = group.querySelectorAll(
      segmented
        ? '.ant-segmented-item'
        : antdTabs
          ? '.ant-tabs-tab'
          : '[role="tab"]'
    )[index]
    const surface = antdTabs ? group : root
    const scrollParents = []
    for (let parent = surface.parentElement; parent; parent = parent.parentElement) scrollParents.push(parent)
    const before = surface.getBoundingClientRect()
    const read = () => {
      const style = getComputedStyle(group, '::before')
      const rect = surface.getBoundingClientRect()
      return {
        x: new DOMMatrixReadOnly(
          style.transform === 'none' ? undefined : style.transform
        ).m41,
        duration: style.transitionDuration,
        selected: segmented
          ? target.classList.contains('erp-segmented-item-selected')
          : antdTabs
            ? target.classList.contains('ant-tabs-tab-active')
            : target.getAttribute('aria-selected') === 'true',
        mounted: root.isConnected && group.isConnected,
        box: [rect.x, rect.y, rect.width, rect.height],
        scrollY: window.scrollY,
        pageHeight: document.documentElement.scrollHeight,
        scrollers: scrollParents.filter((node) => node.scrollTop || node.scrollHeight > node.clientHeight + 1).map((node) => ({ class: node.className, top: node.scrollTop, height: node.clientHeight, total: node.scrollHeight })),
      }
    }
    const start = read().x
    const frames = []
    target.click()
    let settledFrames = 0
    await new Promise((resolve) => {
      let animationFrame
      const finish = () => {
        clearTimeout(deadline)
        cancelAnimationFrame(animationFrame)
        resolve()
      }
      const deadline = setTimeout(finish, 5000)
      const tick = () => {
        const previous = frames.at(-1)
        const frame = read()
        frames.push(frame)
        const settled = frame.selected && Math.abs(frame.x - target.offsetLeft) < 1.5 &&
          previous && Math.abs(frame.x - previous.x) < 0.1
        settledFrames = settled ? settledFrames + 1 : 0
        if (settledFrames >= 2) finish()
        else animationFrame = requestAnimationFrame(tick)
      }
      animationFrame = requestAnimationFrame(tick)
    })
    const after = surface.getBoundingClientRect()
    return {
      start,
      before: [before.x, before.y, before.width, before.height],
      target: target.offsetLeft,
      frames,
      settled: settledFrames >= 2,
      mounted: root.isConnected && group.isConnected,
      widthDelta: after.width - before.width,
      heightDelta: after.height - before.height,
      selected: segmented
        ? target.querySelector('input').checked
        : antdTabs
          ? target.classList.contains('ant-tabs-tab-active')
          : target.getAttribute('aria-selected') === 'true',
    }
  }, targetIndex)
  assert(result.mounted && result.selected && result.settled, JSON.stringify(result))
  const selectedFrame = result.frames.findIndex((frame) => frame.selected)
  assert(selectedFrame >= 0, '切换必须实际选中目标页签')
  assert(
    result.frames.slice(selectedFrame).every((frame) => frame.selected),
    `选中目标后不能被旧状态拉回: ${JSON.stringify(result)}`
  )
  assert(
    result.frames.every((frame) => frame.mounted),
    `切换期间保留同一个页签条: ${JSON.stringify(result)}`
  )
  for (let dimension = 0; dimension < 4; dimension += 1) {
    // 同步重排可能在第一次动画帧之前完成，点击前的布局也要纳入采样。
    const positions = [result.before[dimension], ...result.frames.map((frame) => frame.box[dimension])]
    assert(
      Math.max(...positions) - Math.min(...positions) < 1,
      `页签条位置和尺寸不能随切换抖动: ${JSON.stringify(result)}`
    )
  }
  assert(
    Math.abs(result.widthDelta) < 1 && Math.abs(result.heightDelta) < 1,
    JSON.stringify(result)
  )
  assert(
    Math.abs(result.frames.at(-1).x - result.target) < 1.5,
    JSON.stringify(result)
  )
  if (reduced) {
    assert(
      result.frames.every((frame) =>
        frame.duration.split(',').every((value) => parseFloat(value) === 0)
      ),
      JSON.stringify(result)
    )
  } else {
    const direction = Math.sign(result.target - result.start)
    assert(
      result.frames.every(
        (frame, index, frames) =>
          index === 0 || direction * (frame.x - frames[index - 1].x) >= -1
      ),
      `单次切换的指示条不能反向回跳: ${JSON.stringify(result)}`
    )
    assert(
      result.frames.some(
        (frame) =>
          frame.x > Math.min(result.start, result.target) + 2 &&
          frame.x < Math.max(result.start, result.target) - 2
      ),
      JSON.stringify(result)
    )
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  return result
}
