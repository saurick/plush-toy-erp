import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

// 只用于同一工具内部没有独立 URL 的阅读层级。元素引用和画布状态留在当前组件，
// 浏览器只负责历史条目的顺序。卸载时随组件释放，不持久化表单或业务数据。
export function useDevReadingHistory(capture, restore) {
  const location = useLocation()
  const navigate = useNavigate()
  const frames = useRef(new Map())
  const current = useRef(location.key)
  useLayoutEffect(() => {
    current.current = location.key
  }, [location.key])

  // 同一地址的连续下钻可能在路由提交渲染前就被用户撤回，按浏览器实际切换的条目恢复。
  useLayoutEffect(() => {
    const restoreEntry = (event) => {
      const key = event.state?.key ?? 'default'
      const source = current.current
      current.current = key
      const saved = frames.current
      if (!saved.has(key) || source === key) return
      const target = saved.get(key)
      saved.delete(key)
      saved.set(source, capture())
      restore(target)
    }
    window.addEventListener('popstate', restoreEntry)
    return () => window.removeEventListener('popstate', restoreEntry)
  }, [capture, restore])

  return (extra, { navigates = false } = {}) => {
    const saved = frames.current
    saved.set(current.current, { ...capture(), ...extra })
    if (saved.size > 32) saved.delete(saved.keys().next().value)
    if (navigates) return
    const { pathname, search, hash, state } = location
    navigate({ pathname, search, hash }, { state, preventScrollReset: true })
    current.current = window.history.state?.key ?? location.key
  }
}
