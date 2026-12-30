import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import SplitDivider, { useSplitWidth } from './SplitDivider.jsx'
import './splitLayout.css'

const grip = 12

// 按内容盒计算可用空间，包含页边距或嵌在另一个工作区时也保留另一栏的最小宽度。
function useContentWidth(root, active) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    if (!active) return undefined
    const node = root.current
    const style = getComputedStyle(node)
    const measure = (next) => {
      // 切换查阅内容时，隐藏的容器会报零宽。保留原分栏，避免显示首帧误用窄栏布局重排画布。
      if (next > 0) setWidth(next)
    }
    const readWidth = () => measure(node.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0))
    readWidth()
    // 原生全屏改变容器宽度，画布取景前先确定分栏比例和是否堆叠。
    const onFullscreen = (event) => {
      if (event.target.contains(node)) flushSync(readWidth)
    }
    node.ownerDocument.addEventListener('fullscreenchange', onFullscreen, true)
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width))
    observer.observe(node)
    return () => {
      observer.disconnect()
      node.ownerDocument.removeEventListener('fullscreenchange', onFullscreen, true)
    }
  }, [root, active])
  return width
}

const AdjustableLayout = forwardRef(({
  as: Root, className, style, children, label, controls, active = true, onCapacityChange,
  storageKey, initial, initialRatio = 0.25, min = 160, max = Infinity, maxRatio = 1, minOther = 360, stackAt = 600, resizeRight = false,
  ...props
}, ref) => {
  const [left, right] = Array.isArray(children) ? children : [children]
  const root = useRef(null)
  useImperativeHandle(ref, () => root.current, [])
  const width = useContentWidth(root, (active || Boolean(onCapacityChange)) && Boolean(right))
  const limit = Math.min(max, Math.floor((width - grip) * maxRatio), width - grip - minOther)
  const size = useSplitWidth({
    storageKey,
    min,
    max: limit,
    right: resizeRight,
    initial: initial == null ? Math.round((width - grip) * initialRatio)
      : typeof initial === 'function' ? Math.round(initial(width)) : initial,
  })
  const fits = Boolean(right) && width > stackAt && limit > min
  // 即使手动收起也要继续感知容量，窄栏切换不应改写桌面偏好。
  useLayoutEffect(() => {
    if (width > 0) onCapacityChange?.(fits)
  }, [fits, width, onCapacityChange])
  const wide = active && fits
  return (
    <Root
      {...props}
      ref={root}
      className={className}
      data-split-layout={!active ? 'inactive' : wide ? (resizeRight ? 'right' : 'left') : 'stack'}
      style={{ ...style, '--app-split-width': `${size.value}px`, '--app-split-grip': `${grip}px` }}
    >
      {left}
      {wide && <SplitDivider size={size} label={label} controls={controls} />}
      {right}
    </Root>
  )
})

// 两个直接子项保留各自的语义和滚动容器。固定布局只使用 CSS，不安装观察器或读写偏好。
const SplitLayout = forwardRef(({
  as: Root = 'div', resizable = false, className = '', children, ...props
}, ref) => {
  const classes = `app-split-layout ${className}`.trim()
  if (resizable) {
    return <AdjustableLayout {...props} as={Root} className={classes} ref={ref}>{children}</AdjustableLayout>
  }
  return <Root {...props} className={classes} ref={ref} data-split-layout="fixed">{children}</Root>
})

export default SplitLayout
