import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ConfigProvider } from 'antd'

export function useDiagramPopupContainer() {
  const { getPopupContainer } = useContext(ConfigProvider.ConfigContext)
  // 原生全屏和手动弹出层都位于顶层，挂在 body 下的提示会被遮住。
  return useCallback((trigger) => {
    const doc = trigger.ownerDocument
    const viewer = trigger.closest('[data-mermaid-fullscreen="true"][popover]')
    if (viewer) return viewer
    return doc.fullscreenElement?.contains(trigger)
      ? doc.fullscreenElement
      : getPopupContainer?.(trigger) ?? doc.body
  }, [getPopupContainer])
}

// 浏览器可能自行退出。只接受本图的全屏变化，不能让同页其他图跟着切换。
export default function useDiagramFullscreen(target, options = {}) {
  const callbacks = useRef(options)
  callbacks.current = options
  const [mode, setMode] = useState(null)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const current = useRef(null)
  const update = useCallback((next) => {
    if (current.current === next) return
    current.current = next
    setError('')
    setMode(next)
    const { onChange, button } = callbacks.current
    onChange?.(Boolean(next))
    if (!button) return
    requestAnimationFrame(() => {
      const root = target.current
      if (root && (document.activeElement === document.body || root.contains(document.activeElement))) {
        button.current?.focus({ preventScroll: true })
      }
    })
  }, [target])

  const sync = useCallback(() => {
    if (current.current === 'pane') return
    const root = target.current
    const next = root && root.ownerDocument.fullscreenElement === root ? 'native' : null
    // 浏览器已改变顶层元素，同一帧提交工具栏与取景，避免新尺寸先显示旧布局。
    if (next === current.current) return
    flushSync(() => update(next))
    if (next === 'native') callbacks.current.afterEnter?.()
  }, [target, update])

  useLayoutEffect(() => {
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [sync])

  const change = useCallback(async (open) => {
    const root = target.current
    if (!root || pending.current || open === Boolean(current.current)) return
    const doc = root.ownerDocument
    if (open) callbacks.current.beforeEnter?.()
    pending.current = true
    setError('')
    // 分栏展开只作用于本栏，收放工作区时也不会升级为浏览器全屏。
    if (open ? callbacks.current.pane : current.current === 'pane') {
      pending.current = false
      update(open ? 'pane' : null)
      return
    }
    try {
      if (open) await root.requestFullscreen()
      else if (doc.fullscreenElement === root) await doc.exitFullscreen()
    } catch {
      sync()
      if (open) callbacks.current.onRejected?.()
      setError(open ? '浏览器未能进入全屏，请检查全屏权限后重试。' : '未能退出全屏，请按 Esc 重试。')
      return
    } finally {
      pending.current = false
    }
  }, [sync, target, update])

  const exit = useCallback(() => change(false), [change])
  const toggle = useCallback(() => change(!current.current), [change])
  return { active: Boolean(mode), pane: mode ? mode === 'pane' : Boolean(options.pane), toggle, exit, error }
}
