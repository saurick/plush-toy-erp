import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Splitter } from 'antd'
import { beginSplitResize } from './splitMeasure.mjs'
import './splitDivider.css'

const hint = '左右拖动或用方向键调宽，双击恢复默认'

function readPreference(key, min) {
  if (!key) return null
  try {
    const value = Number(window.localStorage.getItem(key))
    return Number.isFinite(value) && value >= min ? value : null
  } catch {
    return null
  }
}

// 只保存用户主动选择的宽度。窗口变窄时临时收限，放宽后沿用原偏好。
export function useSplitWidth({ storageKey, initial, min, max, step = 20, right = false }) {
  // 同一宿主会切换任务、办理和嵌套详情。切换时同步取对应偏好，保留内容实例和草稿。
  const stored = useMemo(() => readPreference(storageKey, min), [storageKey, min])
  const [changes, setChanges] = useState(() => new Map())
  const preference = changes.has(storageKey) ? changes.get(storageKey) : stored
  const limit = Math.max(min, max)
  const clamp = useCallback((value) => Math.min(limit, Math.max(min, value)), [limit, min])
  const value = clamp(preference ?? initial)
  const save = useCallback((width) => {
    setChanges((previous) => new Map(previous).set(storageKey, width))
    if (!storageKey) return
    try {
      if (width === null) window.localStorage.removeItem(storageKey)
      else window.localStorage.setItem(storageKey, String(width))
    } catch {
      // 禁用本地存储时仍可在当前页面调宽。
    }
  }, [storageKey])
  const commit = useCallback((width) => {
    if (Number.isFinite(width) && Math.abs(clamp(width) - value) >= 0.001) save(clamp(width))
  }, [clamp, save, value])
  const reset = useCallback(() => save(null), [save])
  const sign = right ? -1 : 1
  const keyDown = useCallback((event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return
    const widths = { ArrowLeft: value - sign * step, ArrowRight: value + sign * step, Home: min, End: limit }
    if (event.key === 'Enter') reset()
    else if (Object.hasOwn(widths, event.key)) commit(widths[event.key])
    else return
    event.preventDefault()
    event.stopPropagation()
  }, [commit, limit, min, reset, sign, step, value])
  return { value, min, max: limit, initial, sign, clamp, commit, reset, keyDown }
}

// 指针事件只更新目标值。每帧只写一次尺寸，松手补齐最后一次移动，再保存偏好。
function liveResize(size, handle, paint, format) {
  let frame = 0
  const resume = beginSplitResize(handle.parentElement)
  let latest = size.value
  let drawn = size.value
  const draw = () => {
    frame = 0
    if (latest === drawn) return
    drawn = latest
    paint(drawn)
    handle.setAttribute('aria-valuenow', String(drawn))
    handle.setAttribute('aria-valuetext', format(drawn))
  }
  handle.dataset.resizing = 'true'
  return {
    move(value) {
      latest = size.clamp(value)
      if (!frame && latest !== drawn) frame = requestAnimationFrame(draw)
    },
    finish(apply, value = latest) {
      cancelAnimationFrame(frame)
      latest = apply ? size.clamp(value) : size.value
      draw()
      delete handle.dataset.resizing
      resume()
      if (apply) size.commit(latest)
    },
  }
}

const pixels = (value) => `${Math.round(value)} 像素`
const percent = (value) => `左栏 ${Math.round(value)}%`

// 捕获指针后，浏览器可能把连续拖动也派发为双击。只有两次都在原处点击才复位。
function useDividerPointer(reset) {
  const pointer = useRef(null)
  const capture = useCallback((event) => {
    const { pointerId, clientX } = event
    pointer.current = { id: pointerId, x: clientX, moved: false, previousMoved: pointer.current?.moved }
    event.target.setPointerCapture(pointerId)
    event.currentTarget.focus({ preventScroll: true })
  }, [])
  const offset = useCallback((event) => {
    const { current } = pointer
    if (current?.id !== event.pointerId) return
    const dx = event.clientX - current.x
    if (dx !== 0) current.moved = true
    return dx
  }, [])
  const doubleClick = useCallback(() => {
    if (!pointer.current?.moved && !pointer.current?.previousMoved) reset()
  }, [reset])
  return { capture, offset, doubleClick }
}

export default function SplitDivider({ size, label, controls, className = '' }) {
  const drag = useRef(null)
  const { capture, offset, doubleClick } = useDividerPointer(size.reset)
  const end = useCallback((apply, value) => {
    const { current } = drag
    if (!current) return
    drag.current = null
    current.events.abort()
    current.resize.finish(apply, value)
    if (current.handle.hasPointerCapture(current.id)) current.handle.releasePointerCapture(current.id)
  }, [])
  useEffect(() => () => end(false), [end])
  const start = (event) => {
    if (!event.isPrimary || event.button !== 0 || drag.current) return
    event.preventDefault()
    const handle = event.currentTarget
    capture(event)
    const container = handle.parentElement
    const resize = liveResize(size, handle, (value) => {
      container.style.setProperty('--app-split-width', `${value}px`)
    }, pixels)
    const id = event.pointerId
    const events = new AbortController()
    drag.current = { handle, resize, id, events }
    // 捕获可能在松手前转移，继续跟踪同一指针，只有明确取消才还原起始宽度。
    const options = { capture: true, signal: events.signal }
    const position = (pointer) => size.value + size.sign * offset(pointer)
    window.addEventListener('pointermove', (pointer) => {
      if (pointer.pointerId !== id) return
      if (pointer.pointerType === 'mouse' && pointer.buttons === 0) {
        end(true)
        return
      }
      resize.move(position(pointer))
    }, options)
    window.addEventListener('pointerup', (pointer) => {
      if (pointer.pointerId === id) end(true, position(pointer))
    }, options)
    window.addEventListener('pointercancel', (pointer) => {
      if (pointer.pointerId === id) end(false)
    }, options)
    window.addEventListener('blur', () => end(false), { signal: events.signal })
  }
  const handleKey = (event) => {
    if (!drag.current) return size.keyDown(event)
    if (event.key !== 'Escape') return
    event.stopPropagation()
    event.preventDefault()
    end(false)
  }
  return (
    <div
      className={`app-split-divider ${className}`.trim()}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="horizontal"
      aria-controls={controls}
      aria-valuemin={size.min}
      aria-valuemax={size.max}
      aria-valuenow={size.value}
      aria-valuetext={pixels(size.value)}
      title={hint}
      onPointerDown={start}
      onDoubleClick={doubleClick}
      onKeyDown={handleKey}
    />
  )
}

export function useWorkspaceWidth(storageKey) {
  return useSplitWidth({ storageKey, initial: 50, min: 32, max: 68, step: 1 })
}

export function WorkspaceSplitter({ root, enabled, size, swapped = false, label = '调整工作区左栏宽度', className = '', ...props }) {
  const { keyDown, reset, value } = size
  const { capture, offset, doubleClick } = useDividerPointer(reset)
  const drag = useRef(null)
  const cancel = useCallback(() => {
    drag.current?.finish(false)
    drag.current = null
  }, [])
  // 保留 Ant 的指针边界、反向排列与浮层遮罩。分隔条未提供键盘属性入口。
  useEffect(() => {
    const bar = root.current?.querySelector(':scope > .ant-splitter > .ant-splitter-bar')
    if (!bar || !enabled) return undefined
    bar.tabIndex = 0
    bar.title = hint
    bar.setAttribute('aria-label', label)
    bar.setAttribute('aria-orientation', 'vertical')
    bar.setAttribute('aria-valuenow', String(Math.round(value)))
    bar.setAttribute('aria-valuetext', percent(value))
    let width
    const startPointer = (event) => {
      if (!event.isPrimary || event.button !== 0) return
      width = bar.parentElement.offsetWidth
      capture(event)
    }
    const trackPointer = (event) => {
      if (drag.current) offset(event)
    }
    const release = (event) => {
      if (!drag.current || !width) return
      const dx = offset(event)
      // Ant 在 mouseup / touchend 只结束拖动，末次移动可能被合并。偏好始终按屏幕左侧计算。
      if (dx !== undefined) drag.current.move(value + dx / width * 100)
    }
    const handleKey = (event) => {
      if (!drag.current) return keyDown(event)
      if (event.key === 'Escape') {
        cancel()
        event.preventDefault()
        event.stopPropagation()
      }
    }
    window.addEventListener('blur', cancel)
    bar.addEventListener('pointercancel', cancel)
    bar.addEventListener('pointerdown', startPointer)
    bar.addEventListener('pointermove', trackPointer)
    bar.addEventListener('pointerup', release)
    bar.addEventListener('keydown', handleKey)
    bar.addEventListener('dblclick', doubleClick)
    return () => {
      window.removeEventListener('blur', cancel)
      bar.removeEventListener('pointercancel', cancel)
      cancel()
      bar.removeAttribute('tabindex')
      bar.removeEventListener('pointerdown', startPointer)
      bar.removeEventListener('pointermove', trackPointer)
      bar.removeEventListener('pointerup', release)
      bar.removeEventListener('keydown', handleKey)
      bar.removeEventListener('dblclick', doubleClick)
    }
  }, [root, enabled, keyDown, capture, offset, doubleClick, swapped, value, cancel, label])

  const start = () => {
    if (!enabled || drag.current) return
    const bar = root.current.querySelector(':scope > .ant-splitter > .ant-splitter-bar')
    const first = bar.previousElementSibling
    const second = bar.nextElementSibling
    // 调宽期间直接改变两个面板的几何尺寸，避免每个位置都触发工作区上下文更新。
    drag.current = liveResize(size, bar, (left) => {
      first.style.flexBasis = `${swapped ? 100 - left : left}%`
      second.style.flexBasis = `${swapped ? left : 100 - left}%`
    }, percent)
  }
  const move = (values) => {
    const total = values[0] + values[1]
    if (drag.current && total > 0) drag.current.move(values[swapped ? 1 : 0] / total * 100)
  }
  const finish = () => {
    drag.current?.finish(enabled)
    drag.current = null
  }
  return (
    <Splitter
      {...props}
      className={`app-workspace-splitter ${className}`}
      onResizeStart={start}
      onResize={move}
      onResizeEnd={finish}
    />
  )
}
