import React, { useLayoutEffect, useRef } from 'react'
import './toolbarGroups.css'

// 搜索框取可收缩的基准宽度。扩展后的宽度含本行余量，不能据此决定能否恢复单行。
function shouldWrapQuick(row, groups) {
  const style = getComputedStyle(row)
  if (style.flexDirection !== 'row') return false
  const available = row.getBoundingClientRect().width
    - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth)
  const gap = parseFloat(style.columnGap) || 0
  let required = 0
  let quick = 0
  let tools = 0
  let search = 0
  for (const item of groups) {
    const { width } = item.getBoundingClientRect()
    if (!width) continue
    const kind = item.dataset.toolbarGroup
    const itemStyle = getComputedStyle(item)
    if (kind === 'search') search = parseFloat(itemStyle.flexBasis) || width
    const size = (kind === 'search' ? search : width) + (parseFloat(itemStyle.marginInlineEnd) || 0)
    if (kind === 'quick') quick = size + gap
    if (kind === 'tools') tools = size + gap
    required += (required ? gap : 0) + size
  }
  // 工具必须另排且查询仍能同行时，保留原序，避免挤出第三行。
  const keepQuery = search && required - quick > available && required - tools <= available
  return quick > 0 && required > available && !keepQuery
}

function observeGroups(row, dividerBefore) {
  let groups
  let hasQuick
  const measure = () => {
    if (hasQuick) row.toggleAttribute('data-wrap-quick', shouldWrapQuick(row, groups))
    if (!dividerBefore) return
    // 先按换行后的真实位置读取全部盒子，再写标记。自动外边距、空组和隐藏组不占分隔。
    const boxes = groups.map((item) => item.getBoundingClientRect())
    groups.forEach((item, index) => {
      const box = boxes[index]
      const center = box.top + box.height / 2
      const divided = box.width > 0 && item.matches(dividerBefore) && boxes.some((other) =>
        other.width > 0 && other.right < box.left && other.top <= center && center <= other.bottom
      )
      item.toggleAttribute('data-toolbar-divider', divided)
    })
  }
  // 换行会改变被观察组的宽高，尺寸通知中只调度，避免在同一轮布局中反复触发。
  let frame = null
  const resize = new ResizeObserver(() => {
    if (frame !== null) return
    frame = window.requestAnimationFrame(() => {
      frame = null
      measure()
    })
  })
  const changes = new MutationObserver(bind)
  function disconnect() {
    if (frame !== null) window.cancelAnimationFrame(frame)
    frame = null
    resize.disconnect()
    changes.disconnect()
  }
  function bind() {
    disconnect()
    changes.observe(row, { childList: true })
    // 只展开声明为 display: contents 的挂载点，不进入组内按钮或嵌套工具栏。
    groups = [...row.children].flatMap((node) => {
      if (!node.hasAttribute('data-toolbar-host')) return [node]
      changes.observe(node, { childList: true })
      return [...node.children]
    })
    hasQuick = groups.some((item) => item.dataset.toolbarGroup === 'quick')
    if (!hasQuick) row.removeAttribute('data-wrap-quick')
    if (!hasQuick && (!dividerBefore || !groups.some((item) => item.matches(dividerBefore)))) return
    resize.observe(row)
    groups.forEach((item) => resize.observe(item))
    measure()
  }
  bind()
  return {
    sync() {
      if (changes.takeRecords().length) bind()
    },
    disconnect,
  }
}

export default function ToolbarGroups({ as: Element = 'div', dividerBefore, children, ...props }) {
  const row = useRef(null)
  const observer = useRef(null)
  useLayoutEffect(() => {
    observer.current = observeGroups(row.current, dividerBefore)
    return () => observer.current.disconnect()
  }, [Element, dividerBefore])
  // 页签切换会替换挂载点内的组。先完成换行再让同一次提交中的吸顶表头读取高度。
  useLayoutEffect(() => { observer.current.sync() })
  return <Element {...props} ref={row} data-toolbar-groups="">{children}</Element>
}
